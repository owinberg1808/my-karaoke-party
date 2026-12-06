/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */

import { useEffect, useRef, useState } from "react";
import YouTube, { type YouTubeProps, type YouTubePlayer } from "react-youtube";
import { QrCode } from "./qr-code";
import { type VideoInPlaylist } from "party";
import { decode } from "html-entities";
import { cn } from "~/lib/utils";
import { Button } from "./ui/ui/button";
import { MicVocal, SkipForward, Youtube } from "lucide-react";
import { Spinner } from "./ui/ui/spinner";

import type { PlaybackSnapshot } from "~/utils/room-playback";

export type PlaybackControl = {
  videoId: string;
  label: "Spela" | "Pausa" | "Spela i YouTube";
  activate: () => void;
  snapshot: () => PlaybackSnapshot;
  remote?: (action: "play" | "pause") => void;
};

type Props = {
  joinPartyUrl: string;
  video: VideoInPlaylist;
  isFullscreen: boolean;
  onPlayerEnd: () => void;
  onControlChange: (control: PlaybackControl | null) => void;
};

export function Player({
  joinPartyUrl,
  video,
  isFullscreen = false,
  onPlayerEnd,
  onControlChange,
}: Props) {
  const playerRef = useRef<YouTubePlayer>(null);

  const [isReady, setIsReady] = useState(false);
  const [showOpenInYouTubeButton, setShowOpenInYouTubeButton] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const [startRequested, setStartRequested] = useState(false);
  const [offerExternal, setOfferExternal] = useState(false);
  const watchUrl = "https://www.youtube.com/watch?v=" + video.id;

  // A TV browser can stall before ready or block an embedded play request.
  // Keep the iframe mounted to allow a late ready/playing event to recover.
  useEffect(() => {
    if (showOpenInYouTubeButton || isPlaying || (isReady && !startRequested)) return;
    const timer = window.setTimeout(() => setOfferExternal(true), 12000);
    return () => window.clearTimeout(timer);
  }, [isReady, isPlaying, startRequested, showOpenInYouTubeButton]);

  useEffect(() => {
    const player = playerRef.current;
    if (showOpenInYouTubeButton || offerExternal) {
      onControlChange({
        videoId: video.id, label: "Spela i YouTube",
        snapshot: () => ({ videoId: video.id, status: "unavailable", position: 0 }),
        activate: () => { window.open(watchUrl, "_blank", "noopener"); },
      });
    } else if (isReady && player) {
      const remote = (action: "play" | "pause") => {
        if (action === "pause") player.pauseVideo();
        else {
          player.playVideo();
          setStartRequested(true);
        }
      };
      onControlChange({
        videoId: video.id, label: isPlaying ? "Pausa" : "Spela",
        activate: () => remote(isPlaying ? "pause" : "play"),
        remote,
        snapshot: () => {
          const state = player.getPlayerState();
          return { videoId: video.id, position: player.getCurrentTime() || 0,
            status: state === 1 ? "playing" : state === 3 ? "buffering" : "paused" };
        },
      });
    }
    return () => onControlChange(null);
  }, [isReady, isPlaying, showOpenInYouTubeButton, offerExternal, video.id, watchUrl, onControlChange]);

  const opts: YouTubeProps["opts"] = {
    playerVars: {
      // https://developers.google.com/youtube/player_parameters
      start: 0,
      autoplay: 0,
      playsinline: 1,
      rel: 0,
      controls: 1,
    },
  };

  const onPlayerReady: YouTubeProps["onReady"] = (event) => {
    console.log("Player ready", { event });
    // access to player in all event handlers via event.target
    playerRef.current = event.target;

    // YouTube can signal ready before the first user gesture starts playback.
    setOfferExternal(false);
    setIsReady(true);
  };

  const onPlayerPlay: YouTubeProps["onPlay"] = (_event) => {
    console.log("handlePlay");
    setOfferExternal(false);
    setStartRequested(false);
    setIsPlaying(true);
  };

  const onPlayerPause: YouTubeProps["onPause"] = (_event) => {
    console.log("handlePause");
    setStartRequested(false);
    setIsPlaying(false);
  };

  const onPlayerError: YouTubeProps["onError"] = (_event) => {
    setShowOpenInYouTubeButton(true);
  };

  if (showOpenInYouTubeButton) {
    return (
      <div
        className={cn(
          "mx-auto flex h-full w-full flex-col items-center justify-between space-y-6 p-4 pb-1 text-center",
          isFullscreen && "bg-gradient"
        )}
      >
        <div>
          <h1 className="text-outline scroll-m-20 text-4xl font-extrabold tracking-tight lg:text-5xl">
            {decode(video.title)}
          </h1>
          <h2 className="text-outline scroll-m-20 text-3xl font-bold tracking-tight lg:text-4xl">
            <span className="block text-sm font-medium">Föreslagen av</span>
            <MicVocal className="mr-2 inline text-primary" size={32} />
            {video.singerName}
            <MicVocal
              className="ml-2 inline scale-x-[-1] transform text-primary"
              size={32}
            />
          </h2>
        </div>

        <div>
          <h3 className="mb-2 scroll-m-20 text-2xl font-semibold tracking-tight animate-in fade-in zoom-in">
            This video cannot be embedded. Click the button to open a new tab in
            YouTube.
          </h3>
          <Button
            type="button"
            className="w-fit self-center animate-in fade-in zoom-in"
            onClick={() => window.open(watchUrl, "_blank", "noopener")}
          >
            Play in YouTube
            <Youtube className="ml-2" />
          </Button>
          <div className="mt-2">
            <Button
              className="animate-in fade-in zoom-in"
              variant={"secondary"}
              type="button"
              onClick={() => {
                onPlayerEnd();
              }}
            >
              <SkipForward className="mr-2 h-5 w-5" />
              Skip
            </Button>
          </div>
        </div>

        <div className="relative flex w-full basis-1/4 items-end text-center">
          <QrCode url={joinPartyUrl} />
          <a
            href={joinPartyUrl}
            target="_blank"
            className="font-mono text-xl text-white pl-4"
          >
            {joinPartyUrl.split("//")[1]}
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="relative z-0 h-full">
      <YouTube
        key={video.id}
        loading="eager"
        // className={`h-full w-full`}
        className={`h-full w-full animate-in fade-in ${
          isReady ? "visible" : "invisible"
        }`}
        iframeClassName="w-full h-full"
        // iframeClassName="p2 fixed bottom-0 right-0 h-auto min-h-full w-auto min-w-full"
        videoId={video.id}
        opts={opts}
        onPlay={onPlayerPlay}
        onReady={onPlayerReady}
        onPause={onPlayerPause}
        onError={onPlayerError}
        onEnd={() => {
          onPlayerEnd();
        }}
      />
      <div
        className={cn(
          "pointer-events-none absolute top-0 w-full text-center animate-in fade-in zoom-in",
          isPlaying ? "hidden" : "block"
        )}
      >
        <div
          className={`flex w-full flex-col items-center justify-center bg-black p-4 ${
            isReady ? "bg-opacity-80" : "bg-opacity-0"
          }`}
        >
          <h1 className="text-outline scroll-m-20 text-4xl font-extrabold tracking-tight lg:text-5xl">
            {decode(video.title)}
          </h1>
          <h2 className="text-outline scroll-m-20 text-3xl font-bold tracking-tight lg:text-4xl">
            <span className="block text-sm font-medium">Föreslagen av</span>
            <MicVocal className="mr-2 inline text-primary" size={32} />
            {video.singerName}
            <MicVocal
              className="ml-2 inline scale-x-[-1] transform text-primary"
              size={32}
            />
          </h2>
        </div>

        {!isReady && (
          <div>
            <Spinner size={"large"} />
          </div>
        )}
      </div>

      <div className="absolute bottom-12 left-0 z-10 flex w-full flex-row justify-between px-4">
        <QrCode url={joinPartyUrl} />

        <div
          className={`self-end p-2 ${
            isPlaying && isFullscreen ? "hidden" : "block"
          }`}
        >
          <Button
            // className="bg-yellow-300"
            variant={"secondary"}
            type="button"
            onClick={() => {
              onPlayerEnd();
            }}
          >
            <SkipForward className="mr-2 h-5 w-5" />
            Skip
          </Button>
          {/* <a
            href={joinPartyUrl}
            target="_blank"
            className="font-mono text-xl text-white"
          >
            {joinPartyUrl.split("//")[1]}
          </a> */}
        </div>
      </div>
    </div>
  );
}
