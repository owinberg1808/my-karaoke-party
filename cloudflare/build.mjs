import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const modules = resolve(here,"node_modules");
const generated = resolve(here,"generated");
await mkdir(generated,{recursive:true});
await mkdir(resolve(here,"dist"),{recursive:true});

const common = {bundle:true, legalComments:"inline", minify:true, absWorkingDir:root, nodePaths:[modules], logLevel:"info", tsconfig:"tsconfig.json"};
await build({...common, entryPoints:["cloudflare/main.tsx"], outfile:"cloudflare/generated/app.js",
  jsx:"automatic", target:"es2020", define:{"process.env.NODE_ENV":JSON.stringify("production")},
  alias:{
    "next/image":"./cloudflare/browser.tsx", "next/navigation":"./cloudflare/browser.tsx",
    "~/env":"./cloudflare/browser.tsx", "~/utils/url":"./cloudflare/browser.tsx",
    "~/components/song-search":"./cloudflare/songs.tsx"
  },
  plugins:[{name:"karaoke-logo",setup(b){b.onResolve({filter:/my-karaoke-party-logo\.png$/},()=>({path:"logo",namespace:"logo"}));b.onLoad({filter:/.*/,namespace:"logo"},()=>({contents:'export default "/logo.png"'}));}}]
});
execFileSync(process.execPath,[resolve(modules,"tailwindcss/lib/cli.js"),"-c","tailwind.config.ts","-i","src/styles/globals.css","-o","cloudflare/generated/base.css","--minify"],{cwd:root,env:{...process.env,NODE_PATH:modules},stdio:"inherit"});
const css = await readFile(resolve(generated,"base.css"),"utf8") + "\n" + await readFile(resolve(here,"style.css"),"utf8");
await writeFile(resolve(generated,"app.css"),css);
const revision = execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim();
await writeFile(resolve(generated,"song-catalog.txt"), await readFile(resolve(here,"song-catalog.json")));
const index = [
  'import catalog from "./song-catalog.txt";',
  'import js from "./app.js.txt";', 'import css from "./app.css";',
  'import logo from "../../public/my-karaoke-party-logo.png";', 'import icon from "../../public/android-chrome-192x192.png";',
  'import horn from "../../public/sounds/buzzer.mp3";',
  // Cat recording by Kerzoven (CC0), https://opengameart.org/content/cat-purr-meow
  'import meow from "../../public/sounds/meow.mp3";',
  'export const assets = {"/song-catalog.json":{mime:"application/json; charset=utf-8",body:catalog},"/app.js":{mime:"text/javascript; charset=utf-8",body:js},"/app.css":{mime:"text/css; charset=utf-8",body:css},"/logo.png":{mime:"image/png",body:logo},"/icon.png":{mime:"image/png",body:icon},"/sounds/buzzer.mp3":{mime:"audio/mpeg",body:horn},"/sounds/meow.mp3":{mime:"audio/mpeg",body:meow}};',
  'export const sourceURL = ' + JSON.stringify("https://github.com/owinberg1808/my-karaoke-party/tree/" + revision) + ';'
];
await writeFile(resolve(generated,"app.js.txt"),await readFile(resolve(generated,"app.js")));
await writeFile(resolve(generated,"assets.js"),index.join("\n"));
await build({...common,platform:"neutral", format:"esm", conditions:["worker","browser"],target:"es2022",entryPoints:["cloudflare/worker.js"],outfile:"cloudflare/dist/worker.mjs",external:["cloudflare:workers"],loader:{".png":"binary",".mp3":"binary",".css":"text",".txt":"text"}});
