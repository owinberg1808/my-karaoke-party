/* eslint-disable */
"use client";

import type { Party } from "@prisma/client";
import type { Message, KaraokeParty } from "party";
import usePartySocket from "partysocket/react";
import { useEffect, useState } from "react";
import { env } from "~/env";
import { readLocalStorageValue, useLocalStorage } from "@mantine/hooks";
import { Participants } from "~/components/participants";
import { SongSearch } from "~/components/song-search";
import { Cat, Headphones, ListMusic, Megaphone, Pause, Play, Search, SkipForward, SlidersHorizontal } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/components/ui/ui/accordion";
import { decode } from "html-entities";
import { useRouter } from "next/navigation";

import { ListenPlayer } from "~/components/listen-player";
import type { RoomModes } from "~/utils/room-playback";

type Mode = "Search" | "Control" | "Listen";
type Sound = "horn" | "meow";

function SoundButtons({ availableAt, onSend }: {
  availableAt: number | null;
  onSend: (sound: Sound) => void;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!availableAt || availableAt <= Date.now()) return;
    const timer = window.setInterval(() => {
      setTick(n => n + 1);
      if (Date.now() >= availableAt) window.clearInterval(timer);
    }, 500);
    return () => window.clearInterval(timer);
  }, [availableAt]);
  const seconds = Math.max(0, Math.ceil(((availableAt ?? 0) - Date.now()) / 1000));
  const disabled = availableAt === null || seconds > 0;
  const style = "rounded-full bg-yellow-200 p-2 text-black shadow-lg enabled:hover:bg-yellow-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-60";
  return (
    <div role="group" aria-label="Festljud" className="fixed bottom-16 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-1">
      {seconds > 0 && <span id="sound-wait" role="timer" className="whitespace-nowrap rounded-full bg-black/85 px-3 py-1 text-xs tabular-nums text-white">
        Nästa ljud om {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </span>}
      <div className="flex gap-2">
        <button type="button" className={style} disabled={disabled} aria-label="Tuta" title="Tuta" aria-describedby={seconds ? "sound-wait" : undefined} onClick={() => onSend("horn")}><Megaphone size={32} aria-hidden /></button>
        <button type="button" className={style} disabled={disabled} aria-label="Mjaua" title="Mjaua" aria-describedby={seconds ? "sound-wait" : undefined} onClick={() => onSend("meow")}><Cat size={32} aria-hidden /></button>
      </div>
    </div>
  );
}

export function PartyScene({
  party,
  initialPlaylist,
  guestName,
}: {
  party: Party;
  initialPlaylist?: KaraokeParty;
  guestName?: string;
}) {
  const [storedName] = useLocalStorage<string>({ key: "name" });
  const name = guestName ?? storedName;
  const [names, setNames] = useState<string[] | null>();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("Search");
  const [modes, setModes] = useState<(RoomModes & { receivedAt: number }) | null>(null);
  const [fair, setFair] = useState(initialPlaylist?.settings?.orderByFairness ?? true);
  const [soundAvailableAt, setSoundAvailableAt] = useState<number | null>(null);


  const [playlist, setPlaylist] = useState<KaraokeParty["playlist"]>(
    initialPlaylist?.playlist ?? [],
  );

  useEffect(() => {
    const value = readLocalStorageValue({ key: "name" });

    if (!guestName && !value) {
      router.push(`/join/${party.hash}`);
    }
  }, [router, party.hash, guestName]);

  const socket = usePartySocket({
    host: env.NEXT_PUBLIC_PARTYKIT_URL,
    room: party.hash ?? "",
    query: () => {
      if (guestName) return { view: "guest" };
      // Standalone PartyKit has no guest cookie. Keep one key across this browser's tabs.
      let id = localStorage.getItem("karaoke-sound-member");
      if (!id) {
        id = crypto.randomUUID();
        localStorage.setItem("karaoke-sound-member", id);
      }
      return { view: "guest", soundMember: id };
    },
    onOpen() {
      if (guestName) socket.send(JSON.stringify({ type: "join", name: guestName }));
    },
    onClose() {
      setNames(null);
      setModes(current => current && { ...current, allowed: false, hostOnline: false, playback: null });
      setMode(current => current === "Control" ? "Search" : current);
      setSoundAvailableAt(null);
    },
    onMessage(event) {
      try {
        const eventData = JSON.parse(event.data);

        if (eventData.type === "room-modes") {
          setModes({ ...eventData, receivedAt: performance.now() });
          if (!eventData.allowed) setMode(current => current === "Control" ? "Search" : current);
        }
        if (eventData.type === "settings") setFair(Boolean(eventData.settings?.orderByFairness));
        if (eventData.type === "participants") setNames(eventData.names);

        if (eventData.type === "sound-cooldown" && Number.isFinite(eventData.remainingMs)) {
          setSoundAvailableAt(Date.now() + eventData.remainingMs);
        }

        // If it's an array, it's the playlist update
        if (Array.isArray(eventData)) {
          setPlaylist(eventData);
        }
      } catch (error) {
        console.error("Error parsing message:", error);
      }
    },
  });

  const addSong = async (videoId: string, title: string, coverUrl: string) => {
    socket.send(
      JSON.stringify({
        type: "add-video",
        id: videoId,
        title,
        singerName: name,
        coverUrl,
      } satisfies Message),
    );
  };

  const sendSound = (type: Sound) => {
    if (socket.readyState !== WebSocket.OPEN || soundAvailableAt === null || soundAvailableAt > Date.now()) return;
    setSoundAvailableAt(null);
    socket.send(JSON.stringify({ type } satisfies Message));
  };

  const nextVideos = playlist.filter((video) => !video.playedAt);
  const nextVideo = nextVideos[0] ?? null;
  const playback = modes?.playback && modes.playback.videoId === nextVideo?.id ? modes.playback : null;
  const playing = playback?.status === "playing";
  const sendCommand = (action: "play" | "pause" | "next" | "fair") => {
    if (socket.readyState !== WebSocket.OPEN || !modes?.allowed || !modes.hostOnline) return;
    socket.send(JSON.stringify({ type: "guest-command", action, videoId: nextVideo?.id, enabled: !fair }));
  };

  return (
    <div className={modes ? "guest-modes" : undefined}>
      <div className="container mx-auto p-6 pb-16 text-center">
        <div>
          <h1 className="text-outline scroll-m-20 text-3xl font-extrabold tracking-tight lg:text-4xl">
            {party.name}
          </h1>
        </div>

        <Participants names={names} />
        <div className="mt-5" hidden={mode !== "Search"}>
          <SongSearch onVideoAdded={addSong} playlist={playlist} />
        </div>
        {mode !== "Search" && <section className="mobile-party-panel" aria-label={mode}>
          {nextVideo && <h2>{decode(nextVideo.title)}</h2>}
          {!modes?.hostOnline ? <p role="status">Väntar på värdskärmen.</p> : !nextVideo ? <p>Låtkön är tom.</p> : null}
          {mode === "Control" && <div className="remote-actions">
            <button type="button" disabled={!modes?.hostOnline || !playback || playback.status === "unavailable"}
              onClick={() => sendCommand(playing ? "pause" : "play")}>
              {playing ? <Pause /> : <Play />}{playing ? "Pausa på TV:n" : "Spela på TV:n"}
            </button>
            <button type="button" disabled={!modes?.hostOnline || !nextVideo} onClick={() => sendCommand("next")}><SkipForward />Nästa låt</button>
            <button type="button" role="switch" aria-label="Fair mode" aria-checked={fair} disabled={!modes?.hostOnline} className="guest-control-switch" onClick={() => sendCommand("fair")}>
              <span>Fair mode</span><strong aria-hidden>{fair ? "På" : "Av"}</strong><span aria-hidden className="switch-track"><i /></span>
            </button>
          </div>}
          {mode === "Listen" && playback && playback.status !== "unavailable" && nextVideo && modes &&
            <ListenPlayer key={nextVideo.id} playback={{ ...playback, receivedAt: modes.receivedAt }} title={decode(nextVideo.title)} />}
          {modes?.hostOnline && nextVideo && !playback && <p role="status">Väntar på videon på TV:n.</p>}
          {playback?.status === "unavailable" && <p role="status">Mobilstyrning av videon och Listen kräver att låten spelas i appen på TV:n.</p>}
        </section>}
      </div>

      <div hidden={mode !== "Search"}>
      <SoundButtons availableAt={soundAvailableAt} onSend={sendSound} />

      <div className="guest-queue fixed bottom-0 z-50 flex flex-col w-full items-center bg-primary p-2 text-primary-foreground text-white">
        <Accordion type="single" collapsible className="max-h-screen w-full">
          <AccordionItem value="item-1" className="border-0">
            <AccordionTrigger disabled={nextVideos.length < 2}>
              <div className="flex flex-row">
                <ListMusic className="mr-3" />
                {nextVideo ? <span className="text-left">{decode(nextVideo.title)}<small className="block">Föreslagen av {nextVideo.singerName}</small></span> : "Låtkön är tom"}
              </div>
            </AccordionTrigger>
            <AccordionContent>
              <ul className="divide-y divide-accent-foreground">
                {nextVideos.slice(1).map((video) => (
                  <li key={video.id} className="p-2 first:pt-0 last:pb-0">
                    {decode(video.title)}
                    <small className="block">Föreslagen av {video.singerName}</small>
                  </li>
                ))}
              </ul>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
      </div>
      {modes && <nav aria-label="Mobilläge" className="mode-nav">
        {(["Search", ...(modes.allowed ? ["Control"] : []), "Listen"] as Mode[]).map(item => {
          const Icon = item === "Search" ? Search : item === "Control" ? SlidersHorizontal : Headphones;
          return <button type="button" key={item} aria-current={mode === item ? "page" : undefined} onClick={() => setMode(item)}><Icon aria-hidden />{item}</button>;
        })}
      </nav>}
    </div>
  );
}
