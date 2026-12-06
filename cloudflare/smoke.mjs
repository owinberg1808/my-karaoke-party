import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket from "ws";

const base = new URL(process.argv[2] || "http://localhost:8787");
const sockets = [];
async function connect(room, cookie, view) {
  const url = new URL("/party/" + room, base);
  if (view) url.searchParams.set("view", view);
  if (view === "player") url.searchParams.set("mobileModes", "1");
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
  const {popular, local, billboard90s} = await catalogResponse.json();
  assert.equal(popular.length, 1000);
  const songs = [...popular, ...local, ...billboard90s];
  assert.equal(billboard90s.length, 81);
  const ranked = songs.filter(song => Number.isInteger(song.billboard90sRank));
  assert.equal(ranked.length, 104);
  assert.deepEqual([...new Set(ranked.map(song => song.billboard90sRank))].sort((a,b) => a-b), Array.from({length:100}, (_,i) => i+1));
  assert.equal(ranked.find(song => song.billboard90sRank === 1)?.title, "One Sweet Day");
  assert.ok(ranked.some(song => song.title === "Creep" && song.artist === "TLC"));
  assert.ok(songs.some(song => song.title === "Creep" && song.artist === "Radiohead" && !song.billboard90sRank));
  assert.ok(popular.find(song => song.title === "Last Christmas")?.tags.includes("xmas"));
  assert.ok(!popular.find(song => song.title === "Smooth")?.tags.includes("xmas"));
  assert.equal(new Set(songs.map(song => JSON.stringify([song.title, song.artist]))).size, songs.length);
  for (const tag of ["disney", "musical", "rock", "pop", "swedish", "schlager", "duets", "singalong", "xmas"]) {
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
  const guestCookie = async () => (await fetch(url)).headers.get("set-cookie").split(";")[0];
  const browser = await guestCookie();
  const host = await connect(hash, cookie, "player");
  const namesAre = (...names) => m => m.type === "participants" && JSON.stringify(m.names) === JSON.stringify(names);
  await waitFor(host, namesAre("Host"));
  const join = async (browserCookie, name) => {
    const client = await connect(hash, browserCookie, "guest");
    client.socket.send(JSON.stringify({type:"join", name}));
    return client;
  };
  const guest = await join(browser, "Anna");
  await waitFor(host, namesAre("Host","Anna"));
  const secondTab = await join(browser, "Anna");
  await waitFor(secondTab, namesAre("Host","Anna"));
  const otherGuest = await join(await guestCookie(), "Anna");
  await waitFor(host, namesAre("Host","Anna","Anna"));
  host.messages.length = 0;
  const cooldown = m => m.type === "sound-cooldown" && m.remainingMs > 0;
  const sound = m => m.type === "horn" || m.type === "meow";
  const sendSound = (client, type) => client.socket.send(JSON.stringify({type}));
  const catAudio = await fetch(new URL("/sounds/meow.mp3", base));
  assert.equal(catAudio.headers.get("content-type"), "audio/mpeg");
  assert.ok((await catAudio.arrayBuffer()).byteLength > 1000);
  guest.messages.length = secondTab.messages.length = 0;
  sendSound(guest, "meow");
  await Promise.all([waitFor(host, m => m.type === "meow"), waitFor(secondTab, cooldown)]);
  const firstWait = secondTab.messages.find(cooldown).remainingMs;
  assert.ok(firstWait > 295000 && firstWait <= 300000);
  secondTab.messages.length = 0;
  sendSound(secondTab, "horn");
  await waitFor(secondTab, cooldown);
  const reload = await join(browser, "Anna");
  await waitFor(reload, cooldown);
  sendSound(otherGuest, "horn");
  sendSound(otherGuest, "meow");
  await waitFor(host, m => m.type === "horn");
  await waitFor(otherGuest, () => otherGuest.messages.filter(cooldown).length === 2);
  reload.socket.close();
  assert.deepEqual(host.messages.filter(sound).map(m => m.type), ["meow", "horn"]);
  console.log("PASS: meow audio, host delivery, shared five-minute cooldown across sounds, tabs and reconnects, and independent guests.");
  otherGuest.socket.close();
  await waitFor(host, namesAre("Host","Anna"));
  host.messages.length = 0;
  secondTab.socket.close();
  await waitFor(host, namesAre("Host","Anna"));
  const id = "M7lc1UVf-VE";
  const add = {type:"add-video",id,title:"Ljudcheck",singerName:"Fel namn",coverUrl:""};
  guest.socket.send(JSON.stringify(add));
  const queued = m => Array.isArray(m) && m.some(s => s.id===id && !s.playedAt);
  await Promise.all([waitFor(guest,queued), waitFor(host,queued)]);
  const guestEntry = (await state({})).state.playlist;
  assert.equal(guestEntry.length,1);
  assert.equal(guestEntry[0].singerName,"Anna");
  const hostId = "abcdefghijk";
  host.socket.send(JSON.stringify({...add,id:hostId,title:"Värdens låt"}));
  await waitFor(guest, m => Array.isArray(m) && m.some(s => s.id===hostId && s.singerName==="Host"));
  host.messages.length = 0;
  guest.socket.close();
  await waitFor(host, namesAre("Host"));
  host.socket.send(JSON.stringify({type:"mark-as-played",id}));
  const played = m => Array.isArray(m) && m.some(s => s.id===id && s.playedAt);
  await waitFor(host,played);
  const reconnected = await join(browser,"Anna");
  await waitFor(reconnected,namesAre("Host","Anna"));
  await waitFor(reconnected,played);
  assert.ok((await state({})).state.playlist[0].playedAt);
  const returned = (await state({})).state.playlist;
  assert.equal(returned.find(song => song.id === id).singerName, "Anna");
  const legacy = await connect(hash);
  legacy.socket.send(JSON.stringify({...add,id:"12345678901",singerName:"Äldre gäst"}));
  await waitFor(host, m => Array.isArray(m) && m.some(s => s.singerName === "Äldre gäst"));
  const send = (client, command) => client.socket.send(JSON.stringify(command));
  const setControl = enabled => send(host, {type:"set-guest-control",enabled});
  const permission = allowed => m => m.type === "room-modes" && m.allowed === allowed && m.hostOnline;
  const activeSong = async () => (await state({})).state.playlist.find(v => !v.playedAt)?.id;
  const videoId = await activeSong();
  const remote = (action, extra = {}) => send(reconnected, {type:"guest-command", action, videoId, ...extra});
  await waitFor(reconnected, permission(false));
  reconnected.messages.length = 0;
  send(reconnected, {type:"set-guest-control",enabled:true});
  remote("next");
  await waitFor(reconnected, permission(false));
  assert.equal(await activeSong(), videoId);
  setControl(true);
  await waitFor(reconnected, permission(true));
  const listener = await join(await guestCookie(), "Lyssnare");
  await waitFor(listener, permission(true));
  send(host, {type:"host-playback",videoId,status:"playing",position:35});
  await waitFor(listener, m => m.playback?.videoId === videoId && m.playback.status === "playing" && m.playback.position >= 35);
  const late = await join(await guestCookie(), "Sen lyssnare");
  await waitFor(late, m => m.playback?.videoId === videoId && m.playback.position >= 35);
  for (const action of ["play","pause"]) {
    remote(action);
    await waitFor(host, m => m.type === "guest-transport" && m.action === action && m.videoId === videoId);
  }
  remote("fair", {enabled:false});
  await waitFor(listener, m => m.type==="settings" && m.settings.orderByFairness===false);
  remote("next", {videoId:id}); // A stale skip must never advance a different song.
  reconnected.messages.length = 0;
  setControl(false);
  await waitFor(reconnected, permission(false));
  assert.equal(await activeSong(), videoId);
  reconnected.messages.length = host.messages.length = 0;
  remote("play");
  await waitFor(reconnected, permission(false));
  assert.ok(!host.messages.some(m => m.type === "guest-transport"));
  reconnected.messages.length = 0;
  setControl(true);
  await waitFor(reconnected, permission(true));
  remote("next");
  await waitFor(listener, m => Array.isArray(m) && m.some(song => song.id === videoId && song.playedAt));
  console.log("PASS: host-only guest control switch, default off, live revocation, play/pause, Fair, current-song skip and late listener position.");
  console.log("PASS: live attendance, duplicate tabs, duplicate names, leave/reconnect, attribution and old clients.");
  console.log("PASS: host and guest roles, three screens, guest add, both live queues, host advance and reconnect.");
} finally {
  for (const socket of sockets) socket.terminate();
}
