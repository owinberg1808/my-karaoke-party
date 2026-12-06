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
import { ListMusic, Megaphone } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/components/ui/ui/accordion";
import { decode } from "html-entities";
import { useRouter } from "next/navigation";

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
    query: { view: "guest" },
    onOpen() {
      if (guestName) socket.send(JSON.stringify({ type: "join", name: guestName }));
    },
    onClose() { setNames(null); },
    onMessage(event) {
      try {
        const eventData = JSON.parse(event.data);

        if (eventData.type === "participants") setNames(eventData.names);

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

  const sendHorn = async () => {
    socket.send(
      JSON.stringify({
        type: "horn",
      } satisfies Message)
    );
  }

  const nextVideos = playlist.filter((video) => !video.playedAt);
  const nextVideo = nextVideos[0] ?? null;

  return (
    <>
      <div className="container mx-auto p-6 pb-16 text-center">
        <div>
          <h1 className="text-outline scroll-m-20 text-3xl font-extrabold tracking-tight lg:text-4xl">
            {party.name}
          </h1>
        </div>

        <Participants names={names} />
        <div className="mt-5">
          <SongSearch onVideoAdded={addSong} playlist={playlist} />
        </div>
      </div>

      <div className="fixed bottom-16 left-1/2 transform -translate-x-1/2 z-[100]">
        <button
          type="button"
          className="rounded-full bg-yellow-200 p-2 text-black hover:text-white hover:bg-red-700 shadow-lg"
          onClick={sendHorn}
        >
          <Megaphone size={32} />
        </button>
      </div>

      <div className="fixed bottom-0 z-50 flex flex-col w-full items-center bg-primary p-2 text-primary-foreground text-white">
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
    </>
  );
}
