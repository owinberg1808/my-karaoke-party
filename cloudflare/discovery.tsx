import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Music2, Search, Sparkles, X } from "lucide-react";

type CatalogSong = {
  title: string;
  artist: string;
  tags: string[];
  query?: string;
  alias?: string;
  billboard90sRank?: number;
};

type Catalog = { popular: CatalogSong[]; local: CatalogSong[]; billboard90s?: CatalogSong[] };
type Props = { term: string; onPick: (query: string) => void; onBrowse: () => void };
const categories = [
  ["popular", "Populärt"], ["billboard90s", "Billboard 90-tal"], ["xmas", "xmas"], ["disney", "Disney"], ["musical", "Musikal"], ["rock", "Rock"],
  ["pop", "Pop"], ["schlager", "Schlager"], ["swedish", "Svenska hits"], ["duets", "Duetter"],
  ["singalong", "Alla kan refrängen"], ["country", "Country"], ["dance", "Disco & dans"],
] as const;
const pageSize = 6;
let catalogRequest: Promise<Catalog> | undefined;
function loadCatalog() {
  catalogRequest ??= fetch("/song-catalog.json").then(async response => {
    if (!response.ok) throw new Error("Kunde inte hämta låtförslagen.");
    return await response.json() as Catalog;
  }).catch(error => {
    catalogRequest = undefined;
    throw error;
  });
  return catalogRequest;
}

function categorySongs(catalog: Catalog, category: string) {
  if (category === "popular") return [...catalog.popular, ...catalog.local, ...(catalog.billboard90s ?? [])];
  const chartSongs = [...catalog.popular, ...(catalog.billboard90s ?? [])];
  if (category === "billboard90s") {
    return [...chartSongs, ...catalog.local].filter(song => song.billboard90sRank !== undefined)
      .sort((a, b) => a.billboard90sRank! - b.billboard90sRank!);
  }
  const local = catalog.local.filter(song => song.tags.includes(category));
  const chart = chartSongs.filter(song => song.tags.includes(category));
  if (category === "disney") {
    const versions: CatalogSong[] = [];
    for (let i = 0; i < Math.max(local.length, chart.length); i++) {
      if (local[i]) versions.push(local[i]!);
      if (chart[i]) versions.push(chart[i]!);
    }
    return versions;
  }
  return category === "schlager" || category === "swedish" ? [...local, ...chart] : [...chart, ...local];
}

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function matches(catalog: Catalog, term: string) {
  const words = normalize(term).split(/\s+/);
  const songs = [...catalog.local, ...catalog.popular, ...(catalog.billboard90s ?? [])];
  const scored = songs.map(song => {
    const title = normalize(song.title);
    const artist = normalize(song.artist);
    const terms = title + " " + artist + " " + normalize(song.alias ?? "");
    const score = words.every(word => terms.includes(word))
      ? (title === normalize(term) ? 4 : title.startsWith(words[0]!) ? 3 : artist.startsWith(words[0]!) ? 2 : 1)
      : 0;
    return { song, score };
  });
  return scored.filter(hit => hit.score > 0).sort((a,b) => b.score - a.score).slice(0,4).map(hit => hit.song);
}

function SongButton({ song, onPick }: { song: CatalogSong; onPick: (song: CatalogSong) => void }) {
  return <button type="button" className="discovery-song" onClick={() => onPick(song)}>
    <span><strong>{song.title}</strong><small>{song.artist}</small></span><Search size={16} aria-hidden="true" />
  </button>;
}

export function SongDiscovery({ term, onPick, onBrowse }: Props) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState("popular");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const suggest = term.trim().length >= 2 && !/^https?:/i.test(term.trim());
  useEffect(() => {
    if ((!open && !suggest) || catalog) return;
    let active = true;
    setFailed(false);
    loadCatalog().then(data => { if (active) setCatalog(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [open, suggest, attempt, catalog]);

  function pick(song: CatalogSong) {
    if (dialog.current?.open) dialog.current.close();
    onPick(song.query ?? song.title + " " + song.artist);
  }

  function browse() {
    onBrowse();
    setOpen(true);
    dialog.current?.showModal();
  }

  const songs = catalog && open ? categorySongs(catalog, category) : [];
  const first = page * pageSize;
  const last = Math.min(first + pageSize, songs.length);
  const quick = catalog && suggest && !open ? matches(catalog, term) : [];
  function changePage(next: number) {
    setPage(next);
    list.current?.scrollTo(0, 0);
  }

  return <>
    {quick.length > 0 && <div className="discovery-quick" aria-label="Låtförslag">
      {quick.map(song => <SongButton key={song.title + "|" + song.artist} song={song} onPick={pick} />)}
    </div>}
    <button type="button" className="discovery-launch" onClick={browse} aria-haspopup="dialog">
      <Sparkles size={17} aria-hidden="true" /> Hitta en låt
    </button>
    <dialog ref={dialog} className="discovery-dialog" onClose={() => setOpen(false)} aria-labelledby="discovery-title">
      <div className="discovery-inner">
        <header><h2 id="discovery-title"><Music2 aria-hidden="true" size={21} /> Hitta en låt</h2>
          <button type="button" aria-label="Stäng låtförslagen" onClick={() => dialog.current?.close()}><X size={20} /></button></header>
        <div className="discovery-scroll" ref={list}>
          <div className="discovery-categories" aria-label="Låtkategorier">
            {categories.map(([id,label]) => <button key={id} type="button" aria-pressed={category === id}
              onClick={() => {setCategory(id); changePage(0);}}>{label}</button>)}
          </div>
          <h3>{category === "popular" ? "Populärt på karaoke" : categories.find(([id]) => id === category)?.[1]}</h3>
          {!catalog && (failed ? <p role="alert">Kunde inte hämta låtförslagen. <button type="button" onClick={() => setAttempt(n => n + 1)}>Försök igen</button></p>
            : <p role="status">Hämtar låtar…</p>)}
          {songs.slice(first, last).map(song => <SongButton key={song.title + "|" + song.artist} song={song} onPick={pick} />)}
        </div>
        {songs.length > 0 && <footer><span aria-live="polite">{first + 1}–{last} av {songs.length.toLocaleString("sv-SE")}</span>
          <button type="button" disabled={page === 0} onClick={() => changePage(page - 1)} aria-label="Föregående låtförslag"><ChevronLeft size={17} /></button>
          <button type="button" disabled={last === songs.length} onClick={() => changePage(page + 1)}>Visa fler <ChevronRight size={16} /></button>
        </footer>}
      </div>
    </dialog>
  </>;
}
