import { DurableObject } from "cloudflare:workers";
import PartyQueue from "../party/index.ts";
import { assets, sourceURL } from "./generated/assets.js";

const DAY = 86_400_000;
const ROOM = "[a-f0-9]{12}";
const apiRoom = new RegExp("^/api/rooms/(" + ROOM + ")$");
const socketRoom = new RegExp("^/(?:party|parties/main)/(" + ROOM + ")$");
const screen = new RegExp("^/(player|party|join)/" + ROOM + "$");
const json = (body, status = 200, headers = {}) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", ...headers }
});
function room(env, code) { return env.ROOMS.get(env.ROOMS.idFromName(code)); }
function cookieName(code) { return "karaoke_host_" + code; }

// The browser id only deduplicates guest tabs. Host authority comes from the room cookie.
function browserId(request) {
  return /(?:^|;\s*)karaoke_guest=([a-f0-9-]{36})(?:;|$)/.exec(request.headers.get("Cookie") ?? "")?.[1];
}

function guestName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && name.length <= 32 && name.toLowerCase() !== "host" ? name : null;
}

export class KaraokeRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.queue = new PartyQueue({
      storage: ctx.storage,
      broadcast: message => {
        for (const ws of ctx.getWebSockets()) {
          try { ws.send(message); } catch { /* disconnected during broadcast */ }
        }
      }
    });
    ctx.blockConcurrencyWhile(async () => {
      this.info = await ctx.storage.get("room");
      await this.queue.onStart();
    });
  }

  participant(ws) {
    let member = ws.deserializeAttachment();
    if (!member) {
      // Sockets opened before this release have role tags but no saved participant.
      const host = this.ctx.getTags(ws).includes("host");
      member = { id: host ? "host" : crypto.randomUUID(), name: host ? "Host" : null };
      ws.serializeAttachment(member);
    }
    return member;
  }

  broadcastParticipants(leaving) {
    const sockets = this.ctx.getWebSockets().filter(ws => ws !== leaving && ws.readyState === WebSocket.OPEN);
    const members = new Map();
    for (const ws of sockets) {
      const member = this.participant(ws);
      // A joined guest can use the same name as another guest on a different device.
      if (member.awaitingName && !member.name) continue;
      const key = JSON.stringify([member.id, member.name]);
      members.set(key, member.name ?? "Gäst");
    }
    const names = [...members.values()].sort((a,b) => a.localeCompare(b, "sv"));
    const host = names.indexOf("Host");
    if (host > 0) names.unshift(...names.splice(host, 1));
    const message = JSON.stringify({ type: "participants", names });
    for (const ws of sockets) {
      try { ws.send(message); } catch { /* socket closed during broadcast */ }
    }
  }

  playbackHost(leaving) {
    // Only one screen receives transport commands if the host opens two tabs.
    return this.ctx.getWebSockets("host").filter(ws => ws !== leaving && ws.readyState === WebSocket.OPEN && this.participant(ws).screenId)
      .sort((a,b) => this.participant(a).screenId.localeCompare(this.participant(b).screenId))[0];
  }

  publishModes({ to, leaving } = {}) {
    const host = this.playbackHost(leaving);
    const snapshot = host && this.participant(host).playback;
    const song = this.queue.karaokeParty?.playlist.find(v => !v.playedAt);
    let playback = null;
    if (snapshot && snapshot.videoId === song?.id) {
      const elapsed = snapshot.status === "playing" ? Math.max(0, Date.now() - snapshot.at) / 1000 : 0;
      playback = { videoId: snapshot.videoId, status: snapshot.status, position: snapshot.position + elapsed };
    }
    const message = JSON.stringify({ type: "room-modes", allowed: this.info?.guestControl === true, hostOnline: Boolean(host), playback });
    for (const ws of to ? [to] : this.ctx.getWebSockets()) {
      if (ws !== leaving && ws.readyState === WebSocket.OPEN) {
        try { ws.send(message); } catch { /* socket closed during delivery */ }
      }
    }
  }

  async guestCommand(ws, data) {
    const host = this.playbackHost();
    if (!this.info.guestControl || !host || !this.participant(ws).name) {
      this.publishModes({ to: ws });
      return;
    }
    if (data.action === "fair" && typeof data.enabled === "boolean") {
      await this.queue.onMessage(JSON.stringify({ type: "set-fair-queue", enabled: data.enabled }), ws);
      return;
    }
    const song = this.queue.karaokeParty?.playlist.find(v => !v.playedAt);
    if (!song || data.videoId !== song.id) return;
    if (data.action === "next") {
      await this.queue.onMessage(JSON.stringify({ type: "mark-as-played", id: song.id }), ws);
    } else if (data.action === "play" || data.action === "pause") {
      host.send(JSON.stringify({ type: "guest-transport", action: data.action, videoId: song.id }));
    }
  }

  webSocketClose(ws) {
    try { ws.close(); } finally { this.broadcastParticipants(ws); if (this.participant(ws).screenId) this.publishModes({ leaving: ws }); }
  }

  webSocketError(ws) {
    try { ws.close(1011, "Connection error"); } finally { this.broadcastParticipants(ws); if (this.participant(ws).screenId) this.publishModes({ leaving: ws }); }
  }

  async fetch(request) {
    const code = new URL(request.url).pathname.split("/").pop();
    if (request.method === "POST") {
      if (this.info) return json({error: "Room exists"}, 409);
      const { name } = await request.json();
      const token = crypto.randomUUID();
      await this.ctx.blockConcurrencyWhile(async () => {
        this.info = { hash: code, name, token };
        await this.ctx.storage.put("room", this.info);
        await this.queue.onRequest(request);
        await this.ctx.storage.setAlarm(Date.now() + 30 * DAY);
      });
      return json({hash: code}, 201, {"Set-Cookie": cookieName(code) + "=" + token + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"});
    }
    if (!this.info || !this.queue.karaokeParty) return json({error: "Room not found"}, 404);
    const host = (request.headers.get("Cookie") ?? "").split(/;\s*/).includes(cookieName(code) + "=" + this.info.token);
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const pair = new WebSocketPair();
      // Joining through the guest view on the host computer still creates a guest.
      const asHost = host && new URL(request.url).searchParams.get("view") !== "guest";
      const guestId = browserId(request);
      this.ctx.acceptWebSocket(pair[1], [asHost ? "host" : "guest"]);
      pair[1].serializeAttachment({
        id: asHost ? "host" : (guestId ?? crypto.randomUUID()),
        screenId: asHost && new URL(request.url).searchParams.get("mobileModes") === "1" ? Date.now() + "/" + crypto.randomUUID() : null,
        soundEnabled: asHost || Boolean(guestId),
        name: asHost ? "Host" : null,
        awaitingName: new URL(request.url).searchParams.get("view") === "guest",
      });
      pair[1].send(JSON.stringify(this.queue.karaokeParty.playlist));
      pair[1].send(JSON.stringify({type:"settings",settings:this.queue.karaokeParty.settings}));
      if (asHost || guestId) pair[1].send(await this.queue.currentSoundStatus(this.participant(pair[1]).id));
      this.broadcastParticipants();
      this.publishModes(asHost ? {} : { to: pair[1] });
      await this.ctx.storage.setAlarm(Date.now() + 30 * DAY);
      return new Response(null, {status:101, webSocket:pair[0]});
    }
    const headers = browserId(request) ? {} : {
      "Set-Cookie": "karaoke_guest=" + crypto.randomUUID() + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"
    };
    return json({party:{name:this.info.name,hash:code}, state:this.queue.karaokeParty, host}, 200, headers);
  }

  async webSocketMessage(ws, message) {
    if (!this.info || typeof message !== "string" || message.length > 2400) return;
    let data;
    try { data = JSON.parse(message); } catch { return; }
    if (!data || typeof data !== "object") return;
    const member = this.participant(ws);
    if (data.type === "set-guest-control") {
      if (member.id !== "host" || typeof data.enabled !== "boolean") return;
      await this.ctx.blockConcurrencyWhile(async () => {
        const info = { ...this.info, guestControl: data.enabled };
        await this.ctx.storage.put("room", info);
        this.info = info;
        this.publishModes();
      });
      return;
    }
    if (data.type === "host-playback") {
      if (member.id !== "host" || !member.screenId) return;
      const song = this.queue.karaokeParty?.playlist.find(v => !v.playedAt);
      if (!song || data.videoId !== song.id || !["playing","paused","buffering","unavailable"].includes(data.status) || !Number.isFinite(data.position) || data.position < 0) return;
      ws.serializeAttachment({ ...member, playback: { videoId: song.id, status: data.status, position: data.position, at: Date.now() } });
      const host = this.playbackHost();
      if (host && this.participant(host).screenId === member.screenId) this.publishModes();
      return;
    }
    if (data.type === "guest-command") {
      await this.ctx.blockConcurrencyWhile(() => this.guestCommand(ws, data));
      return;
    }
    if (data.type === "join") {
      const name = guestName(data.name);
      if (member.id !== "host" && !member.name && name) {
        ws.serializeAttachment({ ...member, name });
        this.broadcastParticipants();
      }
      return;
    }
    if (data.type === "horn" || data.type === "meow") {
      if (member.soundEnabled === false) return;
      const status = await this.queue.playSound(data.type, member.id);
      for (const peer of this.ctx.getWebSockets()) {
        if (this.participant(peer).id !== member.id) continue;
        try { peer.send(status); } catch { /* disconnected during delivery */ }
      }
      return;
    }
    if (member.id !== "host" && data.type !== "add-video") return;
    if (data.type === "add-video") {
      if (typeof data.id !== "string" || !/^[\w-]{11}$/.test(data.id) ||
        typeof data.title !== "string" || !data.title.trim() || data.title.length > 220) return;
      if (!member.name) {
        // Older clients first identify themselves when adding a song.
        const name = guestName(data.singerName) ?? "Gäst";
        member.name = name;
        ws.serializeAttachment(member);
        this.broadcastParticipants();
      }
      data.singerName = member.name;
      data.coverUrl = "https://i.ytimg.com/vi/" + data.id + "/hqdefault.jpg";
    }
    await this.ctx.blockConcurrencyWhile(async () => {
      const list = this.queue.karaokeParty?.playlist;
      if (!list) return;
      if (data.type === "add-video") {
        if (list.filter(v => !v.playedAt).length >= 100) return;
        // Bound stored history while retaining recent turns for fair ordering.
        if (list.length >= 180) this.queue.karaokeParty.playlist = list.filter(v => v.playedAt).slice(-60).concat(list.filter(v => !v.playedAt));
      }
      await this.queue.onMessage(JSON.stringify(data), ws);
    });
  }

  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, "Room expired");
    await this.queue.onAlarm();
    this.queue.karaokeParty = undefined;
    this.info = undefined;
  }
}

async function videoInfo(id) {
  const watch = "https://www.youtube.com/watch?v=" + id;
  let title = "";
  try {
    const response = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(watch), {signal: AbortSignal.timeout(4500)});
    if (response.ok) title = (await response.json()).title || "";
  } catch { /* The guest can enter a title if metadata is unavailable. */ }
  return json({id, title, coverUrl:"https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"});
}

async function search(url, env, ctx, request) {
  if (!env.YOUTUBE_API_KEY) return json({error:"Search unavailable"}, 503);
  const q = (url.searchParams.get("q") || "").trim();
  if (q.length < 2 || q.length > 120) return json({error:"Invalid query"}, 400);
  const key = new Request(url.origin + "/api/search?q=" + encodeURIComponent(q.toLowerCase()));
  const cached = await caches.default.match(key);
  if (cached) return cached;
  if (!env.SEARCH_LIMIT || !(await env.SEARCH_LIMIT.limit({key:request.headers.get("CF-Connecting-IP") || "unknown"})).success) return json({error:"Search limit reached"}, 429);
  const params = new URLSearchParams({part:"snippet", type:"video",videoEmbeddable:"true",q:q+" karaoke",maxResults:"12",key:env.YOUTUBE_API_KEY});
  const response = await fetch("https://www.googleapis.com/youtube/v3/search?" + params);
  if (!response.ok) return json({error:"Search unavailable"}, 503);
  const {items} = await response.json();
  const result = Response.json(items.map(v => ({id:v.id.videoId,title:v.snippet.title,coverUrl:v.snippet.thumbnails.high.url})), {headers:{"Cache-Control":"public, max-age=3600"}});
  ctx.waitUntil(caches.default.put(key, result.clone()));
  return result;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if ((request.method === "POST" || request.headers.has("Upgrade")) && request.headers.has("Origin") && request.headers.get("Origin") !== url.origin) return json({error:"Invalid origin"},403);
    if (path === "/api/rooms" && request.method === "POST") {
      if (!request.headers.get("Content-Type")?.startsWith("application/json")) return json({error:"JSON required"},415);
      let body;
      try { body = await request.json(); } catch { return json({error:"Invalid request"},400); }
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (name.length < 2 || name.length > 64) return json({error:"Invalid room name"},400);
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = crypto.randomUUID().replaceAll("-","").slice(0,12);
        const response = await room(env,code).fetch(url.origin + "/internal/" + code, {method:"POST",body:JSON.stringify({name})});
        if (response.status !== 409) return response;
      }
      return json({error:"Try again"},503);
    }
    if (request.method !== "GET" && request.method !== "HEAD") return json({error:"Method not allowed"},405);
    const roomMatch = apiRoom.exec(path) || (request.headers.get("Upgrade")?.toLowerCase() === "websocket" && socketRoom.exec(path));
    if (roomMatch) return room(env,roomMatch[1]).fetch(request);
    if (/^\/api\/video\/[\w-]{11}$/.test(path)) return videoInfo(path.split("/").pop());
    if (path === "/api/search") return search(url,env,ctx,request);
    const asset = Object.hasOwn(assets,path) && assets[path];
    if (asset) return new Response(request.method === "HEAD" ? null : asset.body,{headers:{"Content-Type":asset.mime,"Cache-Control":"public, max-age=0, must-revalidate","X-Content-Type-Options":"nosniff"}});
    if (path !== "/" && path !== "/join" && !screen.test(path)) return json({error:"Not found"},404);
    const html = '<!doctype html><html lang="sv" class="theme-custom" data-search="' + (env.YOUTUBE_API_KEY && env.SEARCH_LIMIT ? "on" : "off") + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><title>My Karaoke Party</title><link rel="icon" href="/icon.png"><link rel="stylesheet" href="/app.css"></head><body class="bg-gradient"><div id="app"></div><footer><a class="source-link" href="' + sourceURL + '">Källkod · AGPL · My Karaoke Party av EMPZ</a></footer><script defer src="/app.js"></script></body></html>';
    return new Response(request.method === "HEAD" ? null : html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  }
};
