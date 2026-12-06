"use client";

import { useEffect, useState } from "react";
import YouTube, { type YouTubePlayer, type YouTubeProps } from "react-youtube";
import { Volume2, VolumeX } from "lucide-react";
import type { PlaybackSnapshot } from "~/utils/room-playback";

type TimedPlayback = PlaybackSnapshot & { receivedAt: number };
const options: YouTubeProps["opts"] = { playerVars: { autoplay: 0, playsinline: 1, controls: 0, rel: 0 } };

function follow(player: YouTubePlayer, playback: TimedPlayback) {
  const playing = playback.status === "playing";
  const position = playback.position + (playing ? (performance.now() - playback.receivedAt) / 1000 : 0);
  const state = player.getPlayerState();
  const drift = Math.abs(player.getCurrentTime() - position);
  if (drift > (playing ? 1.5 : 0.6)) player.seekTo(position, true);
  if (playing && state !== 1 && state !== 3) player.playVideo();
  if (!playing && (state === 1 || state === 3 || drift > 0.6)) player.pauseVideo();
}

export function ListenPlayer({ playback, title }: { playback: TimedPlayback; title: string }) {
  const [player, setPlayer] = useState<YouTubePlayer | null>(null);
  const [muted, setMuted] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (player && !failed) follow(player, playback);
  }, [player, playback, failed]);

  if (failed) return <p role="status">Videon kan inte spelas på den här mobilen.</p>;
  return <>
    <YouTube videoId={playback.videoId} title={title} opts={options} iframeClassName="listen-video"
      onReady={event => { event.target.mute(); setPlayer(event.target); }} onError={() => setFailed(true)} />
    <div className="listen-actions">
      <button type="button" disabled={!player} aria-label="Ljud på mobilen" aria-pressed={!muted} onClick={() => {
        if (muted) player.unMute(); else player.mute();
        setMuted(!muted);
        follow(player, playback);
      }}>{muted ? <VolumeX /> : <Volume2 />}{muted ? "Ljud av" : "Ljud på"}</button>
      <button type="button" disabled={!player} onClick={() => follow(player, playback)}>Synka med TV:n</button>
    </div>
  </>;
}
