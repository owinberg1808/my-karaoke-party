import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Toaster } from "sonner";
import { PartyScene } from "../src/app/party/[hash]/party-scene";
import PlayerScene from "../src/app/player/[hash]/player-scene";
import { Input } from "~/components/ui/ui/input";
import { Button } from "~/components/ui/ui/button";

function Start({ code = "", joining = false }: { code?: string; joining?: boolean }) {
  const [room, setRoom] = useState(code);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (joining) {
        const hash = room.trim().toLowerCase();
        if (!/^[a-f0-9]{12}$/.test(hash)) throw new Error("Festkoden består av 12 tecken.");
        if (name.trim().toLowerCase() === "host") throw new Error("Host är festens värd. Välj ett annat namn.");
        const response = await fetch("/api/rooms/" + hash);
        if (!response.ok) throw new Error("Festen hittades inte. Kontrollera koden.");
        sessionStorage.setItem("guest-name-" + hash, name.trim());
        localStorage.setItem("guest-name-" + hash, name.trim());
        localStorage.setItem("name", JSON.stringify(name.trim()));
        window.location.assign("/party/" + hash);
      } else {
        const response = await fetch("/api/rooms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({name: name.trim()}) });
        if (!response.ok) throw new Error("Festen kunde inte skapas. Försök igen.");
        const result = await response.json();
        window.location.assign("/player/" + result.hash);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Försök igen."); setBusy(false); }
  }
  return <main className="start-screen"><div className="start-card">
    <img className="start-logo" src="/logo.png" alt="My Karaoke Party" />
    <h1>{joining ? "Gå med i festen" : "Starta en karaokefest"}</h1>
    <p>{joining ? "Välj namnet som ska synas i låtkön." : "Öppna på skärmen där ni vill sjunga. Gästerna lägger till låtar från sina mobiler."}</p>
    <form onSubmit={submit}>
      {joining && <label>Festkod<Input name="code" value={room} onChange={e=>setRoom(e.target.value)} required maxLength={12} autoCapitalize="none" /></label>}
      <label>{joining ? "Ditt namn" : "Festens namn"}<Input name="name" value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={joining ? 32 : 64} required /></label>
      <Button disabled={busy || name.trim().length < 2}>{joining ? "Gå med" : "Starta festen"}</Button>
      <p role="alert">{error}</p>
    </form>
    <a href={joining ? "/" : "/join"}>{joining ? "Starta en egen fest" : "Har du en festkod? Gå med"}</a>
  </div></main>;
}

const root = createRoot(document.getElementById("app")!);
async function start() {
  const [, view, hash] = location.pathname.split("/");
  if (!view || view === "join") return root.render(<Start code={hash} joining={view === "join"} />);
  const response = await fetch("/api/rooms/" + hash);
  if (!response.ok) throw new Error(response.status === 404 ? "Festen hittades inte." : "Kunde inte hämta festen.");
  const {party, state, host} = await response.json();
  if (view === "player" && !host) return location.replace("/join/" + hash);
  let guestName: string | undefined;
  if (view === "party") {
    const key = "guest-name-" + hash;
    const saved = sessionStorage.getItem(key) ?? localStorage.getItem(key);
    let name = saved;
    if (!name) {
      // Rooms joined before per-room names were introduced.
      try { name = JSON.parse(localStorage.getItem("name") ?? "null"); } catch { /* ask the guest to join */ }
    }
    if (typeof name !== "string" || !name.trim() || name.trim().toLowerCase() === "host") return location.replace("/join/" + hash);
    guestName = name.trim().slice(0, 32);
    sessionStorage.setItem(key, guestName);
  }
  root.render(<>{view === "player" ? <PlayerScene party={party} initialPlaylist={state}/> : <PartyScene party={party} initialPlaylist={state} guestName={guestName}/>}<Toaster/></>);
}
start().catch(e => root.render(<main className="start-screen"><div className="start-card"><h1>{e.message}</h1><a href="/">Till startsidan</a></div></main>));
