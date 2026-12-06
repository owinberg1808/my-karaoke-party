/* eslint-disable */
"use client";

import {
  useFullscreen,
  useHotkeys,
} from "@mantine/hooks";
import type { Party } from "@prisma/client";
import { decode } from "html-entities";
import {
  ChevronLeft,
  ChevronRight,
  ListPlus,
  Maximize,
  Minimize,
  MoveDown,
  Pause,
  Play,
  Shuffle,
  SkipForward,
  X,
} from "lucide-react";
import Image from "next/image";
import type { Message, KaraokeParty } from "party";
import usePartySocket from "partysocket/react";
import { useEffect, useState, useRef } from "react";
import { toast } from "sonner";
import useSound from "use-sound";
import { EmptyPlayer } from "~/components/empty-player";
import { Player, type PlaybackControl } from "~/components/player";
import { Participants } from "~/components/participants";
import { SongSearch } from "~/components/song-search";
import { Button } from "~/components/ui/ui/button";
import { env } from "~/env";
import { cn } from "~/lib/utils";
import { moveInQueue } from "~/utils/playlist";
import { getUrl } from "~/utils/url";

type Props = {
  party: Party;
  initialPlaylist: KaraokeParty;
};

export default function PlayerScene({ party, initialPlaylist }: Props) {
  const [playlist, setPlaylist] = useState<KaraokeParty["playlist"]>(
    initialPlaylist.playlist ?? [],
  );

  const [names, setNames] = useState<string[] | null>();
  const [fairQueue, setFairQueue] = useState(
    initialPlaylist.settings?.orderByFairness ?? true,
  );

  // Ids of the song being dragged and of the slot it is hovering over, so the
  // strip can show where it would land.
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [playHorn] = useSound("/sounds/buzzer.mp3");
  const [playMeow] = useSound("/sounds/meow.mp3");
  const [playback, setPlayback] = useState<PlaybackControl | null>(null);
  const [guestControl, setGuestControl] = useState<boolean | null>(null);
  const fairButton = useRef<HTMLButtonElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);

  const socket = usePartySocket({
    host: env.NEXT_PUBLIC_PARTYKIT_URL,
    room: party.hash ?? "",
    query: { mobileModes: "1" },
    onClose() { setNames(null); setGuestControl(null); },
    onMessage(event) {
      // TODO: Improve type safety
      const eventData = JSON.parse(event.data);
      if (eventData.type === "room-modes") setGuestControl(eventData.allowed === true);
      if (eventData.type === "guest-transport" && guestControl === true && control?.videoId === eventData.videoId && (eventData.action === "play" || eventData.action === "pause")) {
        control?.remote?.(eventData.action);
      }
      if (eventData.type === "participants") setNames(eventData.names);

      if (eventData.type === "horn") {
        playHorn();
        toast.success("Tut!");
      } else if (eventData.type === "meow") {
        playMeow();
        toast.success("Mjau!");
      }

      if (eventData.type === "settings") {
        setFairQueue(Boolean(eventData.settings?.orderByFairness));
      }

      if (Array.isArray(eventData)) {
        setPlaylist(eventData as KaraokeParty["playlist"]);
      }
    },
  });

  const { ref, toggle, fullscreen } = useFullscreen();

  const currentVideo = playlist.find((video) => !video.playedAt);
  const control = currentVideo && playback?.videoId === currentVideo.id ? playback : null;
  const connected = guestControl !== null;
  useEffect(() => {
    if (!connected || !control) return;
    const active = control;
    let last = "";
    function report() {
      if (socket.readyState !== WebSocket.OPEN) return;
      const sample = active.snapshot();
      const message = JSON.stringify({ type: "host-playback", ...sample });
      if (message !== last || sample.status === "playing") socket.send(message);
      last = message;
    }
    report();
    const timer = window.setInterval(report, 4000);
    return () => window.clearInterval(timer);
  }, [socket, control, connected]);
  const playLabel = control?.label ?? (currentVideo ? "Laddar…" : "Spela");
  const nextVideos = playlist.filter((video) => !video.playedAt);

  const addSong = (videoId: string, title: string, coverUrl: string) => {
    socket.send(
      JSON.stringify({
        type: "add-video",
        id: videoId,
        title,
        singerName: "Host",
        coverUrl,
      } satisfies Message),
    );
  };

  const removeSong = (videoId: string) => {
    socket.send(
      JSON.stringify({
        type: "remove-video",
        id: videoId,
      } satisfies Message),
    );
  };

  const markAsPlayed = () => {
    if (currentVideo) {
      // setShowOpenInYouTubeButton(false);

      socket.send(
        JSON.stringify({
          type: "mark-as-played",
          id: currentVideo.id,
        } satisfies Message),
      );
    }
  };

  const postponeSong = () => {
    if (currentVideo) {
      socket.send(
        JSON.stringify({
          type: "postpone-video",
          id: currentVideo.id,
        } satisfies Message),
      );
    }
  };

  /** Moves an upcoming song to `toIndex` in the queue (0 is the song playing now). */
  const moveSong = (videoId: string, toIndex: number) => {
    const reordered = moveInQueue(playlist, videoId, toIndex);

    if (reordered === playlist) return;

    // Show the new order right away; the server broadcast confirms it.
    setPlaylist(reordered);

    socket.send(
      JSON.stringify({
        type: "move-video",
        id: videoId,
        toIndex,
      } satisfies Message),
    );

    if (fairQueue) {
      // The server turns fair ordering off so the next added song doesn't
      // undo this move. Say so, instead of letting it change silently.
      setFairQueue(false);
      toast.info("Fair queue paused - the playlist is now sorted manually.");
    }
  };

  const toggleFairQueue = () => {
    const enabled = !fairQueue;

    setFairQueue(enabled);

    socket.send(
      JSON.stringify({
        type: "set-fair-queue",
        enabled,
      } satisfies Message),
    );

    toast.info(
      enabled
        ? "Fair queue on - songs are spread out between singers again."
        : "Fair queue off - songs stay in the order you set.",
    );
  };

  // Add keyboard shortcuts
  // f - fullscreen toggle, space - play/pause, right arrow - skip video
  useHotkeys([
    ["f", toggle],
    ["Space", () => control?.activate()],
    [
      "ArrowRight",
      () => {
        if (currentVideo) {
          markAsPlayed();
        }
      },
    ],
  ]);

  const joinPartyUrl = getUrl(`/join/${party.hash}`);

  return (
    <div className="flex h-screen w-full flex-row flex-nowrap">
      <div className="grow-0 basis-1/3 overflow-y-auto border-r border-slate-500 px-4">
        <div className="py-4 text-center">
          <h1 className="text-outline scroll-m-20 text-3xl font-extrabold tracking-tight lg:text-4xl">
            {party.name}
          </h1>
        </div>
        {guestControl !== null && (
          <button type="button" role="switch" aria-label="Tillåt gäststyrning" aria-checked={guestControl}
            className="guest-control-switch" onKeyDown={e => { if (e.key === " " || e.key.startsWith("Arrow")) e.stopPropagation(); }}
            onClick={() => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "set-guest-control", enabled: !guestControl })); }}>
            <span>Tillåt gäststyrning</span><strong aria-hidden>{guestControl ? "På" : "Av"}</strong>
            <span aria-hidden className="switch-track"><i /></span>
          </button>
        )}
        <Participants names={names} />
        <SongSearch
          key={party.hash}
          playlist={playlist}
          onVideoAdded={addSong}
        />
      </div>
      <div className="grow-0 basis-2/3 overflow-auto">
        <div className="flex h-full flex-col">
          <div className="relative h-5/6" ref={ref}>
            <Button
              onClick={toggle}
              variant="ghost"
              size="icon"
              className="absolute bottom-0 right-3 z-10"
            >
              {fullscreen ? <Minimize /> : <Maximize />}
            </Button>
            {currentVideo ? (
              <Player
                key={currentVideo.id}
                video={currentVideo}
                joinPartyUrl={joinPartyUrl}
                isFullscreen={fullscreen}
                onPlayerEnd={() => {
                  markAsPlayed();
                }}
                onControlChange={setPlayback}
              />
            ) : (
              <EmptyPlayer
                joinPartyUrl={joinPartyUrl}
                className={fullscreen ? "bg-gradient" : ""}
              />
            )}
          </div>
          <div className="flex h-1/6 min-h-[150px] flex-row space-x-3 border-t border-slate-500 p-4">
            <div
              className="flex shrink-0 flex-col items-center justify-center"
              onKeyDown={event => {
                if (event.key === "ArrowDown" && event.target === fairButton.current && control) {
                  event.preventDefault();
                  playButton.current?.focus();
                } else if (event.key === "ArrowUp" && event.target === playButton.current) {
                  event.preventDefault();
                  fairButton.current?.focus();
                }
                // Let the TV navigate horizontally and native buttons handle Space.
                if (event.key.startsWith("Arrow") || event.key === " ") event.stopPropagation();
              }}
            >
              <Button
                ref={fairButton}
                variant="ghost"
                size="icon"
                title={
                  fairQueue
                    ? "Fair queue on - click to sort the playlist manually"
                    : "Manual order - click to spread songs between singers again"
                }
                onClick={toggleFairQueue}
              >
                <Shuffle
                  className={fairQueue ? "text-emerald-400" : "text-slate-400"}
                />
              </Button>
              <span className="text-[10px] uppercase tracking-wide text-slate-400">
                {fairQueue ? "Fair" : "Manual"}
              </span>
              <Button
                ref={playButton}
                type="button"
                disabled={!control}
                onClick={() => control?.activate()}
                className="mt-2 min-h-11 min-w-24 gap-2 bg-amber-300 px-3 font-bold text-black hover:bg-amber-200 focus:outline focus:outline-4 focus:outline-offset-2 focus:outline-white"
              >
                {control?.label === "Pausa" ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden />}
                {playLabel}
              </Button>
            </div>
            {nextVideos.length > 0 ? (
              <>
                <div className="no-scrollbar flex h-full grow flex-row space-x-2 overflow-x-scroll">
                  {nextVideos.map((v, i) => {
                    // The first one is on screen right now: it stays put.
                    const isPlaying = i === 0;
                    const isDragging = draggedId === v.id;

                    return (
                      <div
                        key={v.id}
                        title={decode(v.title) + " · Föreslagen av " + v.singerName}
                        draggable={!isPlaying}
                        onDragStart={(e) => {
                          // Firefox only starts a drag once some data is set.
                          e.dataTransfer.setData("text/plain", v.id);
                          e.dataTransfer.effectAllowed = "move";
                          setDraggedId(v.id);
                        }}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverIndex(null);
                        }}
                        onDragOver={(e) => {
                          if (!draggedId || isPlaying) return;

                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          setDragOverIndex(i);
                        }}
                        onDragLeave={() => {
                          setDragOverIndex((current) =>
                            current === i ? null : current,
                          );
                        }}
                        onDrop={(e) => {
                          e.preventDefault();

                          if (draggedId && !isPlaying) {
                            moveSong(draggedId, i);
                          }

                          setDraggedId(null);
                          setDragOverIndex(null);
                        }}
                        className={cn(
                          "relative flex aspect-[4/3] h-full items-center justify-center rounded-lg bg-slate-200 p-3 text-center text-primary-foreground animate-in slide-in-from-bottom first:border-2 first:border-amber-500",
                          !isPlaying && "cursor-grab active:cursor-grabbing",
                          isDragging && "opacity-40",
                          dragOverIndex === i &&
                            !isDragging &&
                            "ring-2 ring-amber-400",
                        )}
                      >
                        <Image
                          src={v.coverUrl}
                          fill={true}
                          className="pointer-events-none rounded-lg hover:opacity-50"
                          alt="Cover"
                        />

                        <span className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 bg-black/80 px-1 py-0.5 text-xs leading-tight text-white">
                          <span className="block truncate">{decode(v.title)}</span>
                          <span className="block truncate">Föreslagen av {v.singerName}</span>
                        </span>
                        <Button
                          variant="link"
                          size="icon"
                          className="absolute right-0 top-0 z-10 hover:bg-gray-400"
                          onClick={() => {
                            removeSong(v.id);
                          }}
                        >
                          <X color="red" />
                        </Button>

                        {isPlaying && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="absolute bottom-0 right-0 z-10 rounded text-yellow-300 hover:bg-gray-400"
                            onClick={() => {
                              markAsPlayed();
                            }}
                          >
                            <SkipForward />
                          </Button>
                        )}

                        {isPlaying && nextVideos.length > 1 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="absolute bottom-0 left-0 z-10 rounded text-yellow-300 hover:bg-gray-400"
                            title="Postpone (move back one spot)"
                            onClick={() => {
                              postponeSong();
                            }}
                          >
                            <MoveDown />
                          </Button>
                        )}

                        {!isPlaying && i > 1 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="absolute bottom-0 left-0 z-10 rounded text-yellow-300 hover:bg-gray-400"
                            title="Move up one spot"
                            onClick={() => {
                              moveSong(v.id, i - 1);
                            }}
                          >
                            <ChevronLeft />
                          </Button>
                        )}

                        {!isPlaying && i < nextVideos.length - 1 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="absolute bottom-0 right-0 z-10 rounded text-yellow-300 hover:bg-gray-400"
                            title="Move back one spot"
                            onClick={() => {
                              moveSong(v.id, i + 1);
                            }}
                          >
                            <ChevronRight />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="flex aspect-[4/3] h-full items-center justify-center rounded-lg border-2 border-dashed border-slate-500 bg-slate-200 p-3 text-center text-slate-500">
                <ListPlus
                  size={32}
                  strokeWidth={1.5}
                  className="animate-bounce"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
