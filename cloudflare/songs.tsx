import { useRef, useState } from "react";
import { decode } from "html-entities";
import { Button } from "~/components/ui/ui/button";
import { Input } from "~/components/ui/ui/input";
import type { KaraokeParty } from "../party";

import { SongDiscovery } from "./discovery";

type Song = { id: string; title: string; coverUrl: string };
type Props = {
  onVideoAdded: (id: string, title: string, coverUrl: string) => void;
  playlist: KaraokeParty["playlist"];
};

function videoId(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase();
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1);
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else id = /^\/(?:shorts|embed|live)\/([^/]+)$/.exec(url.pathname)?.[1] ?? null;
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export function SongSearch({ onVideoAdded, playlist }: Props) {
  const [query, setQuery] = useState("");
  const [songs, setSongs] = useState<Song[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState(false);
  const searchNumber = useRef(0);
  const searchEnabled = document.documentElement.dataset.search === "on";
  const externalUrl = "https://www.youtube.com/results?search_query=" + encodeURIComponent((query + " karaoke").trim());

  async function find(value: string) {
    const current = ++searchNumber.current;
    const term = value.trim();
    const id = videoId(term);
    setSuggestions(false);
    setSongs([]); setMessage(""); setBusy(true);
    try {
      if (id) {
        const response = await fetch("/api/video/" + id);
        if (!response.ok) throw new Error("Videon kunde inte hämtas. Kontrollera länken och prova igen.");
        const result: Song = await response.json();
        if (searchNumber.current === current) setSongs([result]);
      } else if (searchEnabled && !/^https?:/i.test(term)) {
        const response = await fetch("/api/search?q=" + encodeURIComponent(term));
        if (!response.ok) throw new Error("Sökningen är tillfälligt otillgänglig. Du kan klistra in en YouTube-länk.");
        const results: Song[] = await response.json();
        if (searchNumber.current !== current) return;
        setSongs(results);
        if (!results.length) setMessage("Inga träffar. Prova en annan artist eller låt.");
      } else {
        setMessage("Öppna YouTube, välj Dela och kopiera videolänken hit.");
      }
    } catch (error) {
      if (searchNumber.current === current) setMessage(error instanceof Error ? error.message : "Försök igen.");
    } finally { if (searchNumber.current === current) setBusy(false); }
  }

  return <section className="song-picker">
    <form onSubmit={e => { e.preventDefault(); void find(query); }}>
      <label htmlFor="song-query">{searchEnabled ? "Sök en låt eller klistra in en YouTube-länk" : "Klistra in en YouTube-länk"}</label>
      <Input id="song-query" value={query} maxLength={1024} required placeholder={searchEnabled ? "Artist, låt eller länk" : "https://youtu.be/…"}
        onKeyDown={e => { if (e.key === "Escape") setSuggestions(false); }}
        onChange={e => {
          searchNumber.current++;
          setBusy(false); setQuery(e.target.value); setSongs([]); setMessage(""); setSuggestions(true);
        }} />
      <Button disabled={busy || !query.trim()} type="submit">{busy ? "Hämtar…" : (searchEnabled ? "Sök" : "Hämta låt")}</Button>
      <SongDiscovery term={suggestions ? query : ""} onBrowse={() => setSuggestions(false)} onPick={value => {
        setQuery(value);
        void find(value);
      }} />
      <a href={externalUrl} target="_blank" rel="noreferrer">Sök karaoke på YouTube ↗</a>
    </form>
    <p role="status">{message || (songs.length ? songs.length + (songs.length === 1 ? " träff" : " träffar") : "")}</p>
    {songs.map(song => {
      const queued = playlist.some(v => v.id === song.id && !v.playedAt);
      return <article key={song.id}><img src={song.coverUrl} loading="lazy" alt="" />
        <label>Låttitel<Input aria-label="Låttitel" value={decode(song.title)} maxLength={200} placeholder="Skriv låtens namn" onChange={e => setSongs(rows => rows.map(v => v.id === song.id ? {...v, title:e.target.value} : v))} /></label>
        <Button type="button" disabled={queued || !song.title.trim()} onClick={() => onVideoAdded(song.id, song.title, song.coverUrl)}>
          {queued ? "I kön ✓" : "Lägg i kön"}</Button></article>;
    })}
  </section>;
}
