import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket from "ws";

const base = new URL(process.argv[2] || "http://localhost:8787");
const sockets = [];
async function connect(room, cookie) {
  const url = new URL("/party/" + room, base);
  url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url, {origin:base.origin, headers:cookie ? {Cookie:cookie} : {}});
  const messages = [];
  socket.on("message", bytes => messages.push(JSON.parse(bytes.toString())));
  sockets.push(socket);
  await once(socket,"open", {signal:AbortSignal.timeout(12000)});
  return {socket, messages};
}
async function waitFor(client, check) {
  const deadline = Date.now()+12000;
  while (!client.messages.some(check)) {
    if (Date.now()>deadline) throw new Error("Timed out waiting for a queue update");
    await new Promise(resolve=>setTimeout(resolve,80));
  }
}
try {
  assert.equal((await fetch(base)).status,200);
  const catalogResponse = await fetch(new URL("/song-catalog.json", base));
  assert.equal(catalogResponse.status, 200);
  const {popular, local} = await catalogResponse.json();
  assert.equal(popular.length, 1000);
  const songs = [...popular, ...local];
  assert.equal(new Set(songs.map(song => JSON.stringify([song.title, song.artist]))).size, songs.length);
  for (const tag of ["disney", "musical", "rock", "pop", "swedish", "schlager", "duets", "singalong"]) {
    assert.ok(songs.filter(song => song.tags.includes(tag)).length > 6, tag);
  }
  assert.match(local.find(song => song.title === "Slå dig fri").query, /Frost svenska/);
  assert.match(popular.find(song => song.title === "Let It Go" && song.artist === "Frozen").query, /Frozen English/);
  const created = await fetch(new URL("/api/rooms",base),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"Ljudcheck"})});
  assert.equal(created.status,201);
  const cookie = created.headers.get("set-cookie").split(";")[0];
  const {hash} = await created.json();
  const url = new URL("/api/rooms/"+hash,base);
  const state = async headers => (await fetch(url,{headers})).json();
  assert.equal((await state({Cookie:cookie})).host,true);
  assert.equal((await state({})).host,false);
  for (const screen of ["/player/", "/join/", "/party/"]) {
    assert.match((await fetch(new URL(screen+hash,base))).headers.get("Content-Type"), /text\/html/);
  }
  const guest = await connect(hash);
  const host = await connect(hash,cookie);
  const id = "M7lc1UVf-VE";
  const add = {type:"add-video",id,title:"Ljudcheck",singerName:"Gäst",coverUrl:""};
  guest.socket.send(JSON.stringify(add));
  const queued = m => Array.isArray(m) && m.some(s => s.id===id && !s.playedAt);
  await Promise.all([waitFor(guest,queued), waitFor(host,queued)]);
  assert.equal((await state({})).state.playlist.length,1);
  host.socket.send(JSON.stringify({type:"mark-as-played",id}));
  const played = m => Array.isArray(m) && m.some(s => s.id===id && s.playedAt);
  await Promise.all([waitFor(guest,played),waitFor(host,played)]);
  const reconnected = await connect(hash);
  await waitFor(reconnected,played);
  assert.ok((await state({})).state.playlist[0].playedAt);
  console.log("PASS: host and guest roles, three screens, guest add, both live queues, host advance and reconnect.");
} finally {
  for (const socket of sockets) socket.terminate();
}
