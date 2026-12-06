# Karaoke på Cloudflare

Publik webbapp: https://karaoke-party.techx-ab.workers.dev

## Första festen

1. Öppna webbappen på datorn som är ansluten till TV:n. Ge festen ett namn och välj **Starta festen**.
2. Gästerna skannar QR-koden med sina mobilkameror eller öppnar **Gå med** och skriver festkoden. Varje gäst anger sitt sångarnamn.
3. Välj **Sök karaoke på YouTube**, kopiera videolänken via **Dela** och klistra in länken i festen. Välj **Hämta låt**, kontrollera titeln och välj **Lägg i kön**.
4. Spela upp låten från värdens skärm. Värden kan byta låt, skjuta upp en sångare och ändra ordningen. Håll kvar värdens webbläsarkakor för att behålla värdrollen.

## Låtförslag

**Hitta en låt** visar sex låtar åt gången. Ett låtval startar en sökning efter karaokeversioner. Fritextfältet ger också lokala förslag på titel, artist och film. Gästens val av inspelning avgör vad som hamnar i kön.

Registrets 1 000 huvudposter kommer från [KaraFuns Most popular-katalog](https://www.karafun.com/karaoke-song-list.html) från 6 december 2026. De första 50 följer PDF-listans topp 50. Övriga 950 är från samma PDF, ordnade efter placeringen i KaraFuns CSV-katalog. Genre och duettuppgifter kommer från CSV-filen. Disney, allsång och svenska schlager har även redaktionella taggar. Svenska hits och dubbade Disneyversioner ligger separat i `local` och räknas inte in i topp 1 000. Registret hämtas från appen när låtförslagen behövs. Att bläddra eller skriva ett låtnamn använder inga YouTube-anrop.

## Utveckla lokalt

Installera Node.js 22 eller 24 med npm och klona repot. Följande kommandon körs från projektroten.

```sh
cd cloudflare
npm ci
npm run build
npx wrangler@4 dev
```

Kontrollera hela köflödet med `npm run smoke -- http://localhost:8787` i en andra terminal. Det skapar en testfest och ansluter en värd och en gäst. Öppna adressen som Wrangler skriver ut. Använd två webbläsarprofiler för att testa värd och gäst separat. Lokala festdata lagras i Wranglers lokala miljö. Testa mot den publika adressen när gästerna ska ansluta från sitt mobilnät.

## Arkitektur

En Worker serverar webbappen och hanterar anrop till YouTube. Varje fest har ett eget SQLite-baserat Durable Object som lagrar namn, kö, värdbehörighet och inställningar. WebSockets uppdaterar alla anslutna skärmar. Festen löper ut efter 30 dagars inaktivitet. Källkodslänken på sidan pekar på den Git-version som byggdes.

Värd- och gästvyer, spelare, QR-kod och köregler återanvänds från originalprojektets `src/` och `party/`. Cloudflare-versionens start- och sökflöde finns i `cloudflare/main.tsx` och `cloudflare/songs.tsx`. `cloudflare/worker.js` hanterar rum, behörigheter och nätverk. `cloudflare/build.mjs` bygger webbläsarkoden och paketerar den med Workern. Originalets Next.js-installation finns kvar i roten för jämförelse och uppdateringar från upstream.

## Publicera en ändring

1. Skapa en arbetsgren och gör ändringen. Kör det lokala testet ovan med två separata profiler.
2. Öppna en pull request mot ditt eget repos `main`. Kontrollera ändringen, slå ihop den och hämta senaste `main` före bygget. Då pekar källkodslänken på rätt version.
3. Kör nedan från `cloudflare/`. Välj **TechX AB** i inloggningen och kontrollera att Workern heter **karaoke-party**. Wrangler kör projektets byggkommando vid publicering.

```sh
npx wrangler@4 login
npx wrangler@4 whoami
npx wrangler@4 deploy
```

Öppna den publika adressen. Skapa en fest, anslut med en separat mobil, lägg till två låtar och växla till nästa. Ladda om mobilen och kontrollera kön. Om en publicering behöver backas, välj den föregående fungerande versionen under **Workers & Pages → karaoke-party → Deployments**. För framtida automatisering kan Cloudflare Workers Builds kopplas till `main` med `cloudflare` som rot. GitHub Actions kan bygga och köra kötestet på push eller pull request när Actions är aktiverat i forken.

## Aktivera YouTube-sökning i appen

1. Skapa eller välj ett Google Cloud-projekt för karaoke och aktivera [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
2. Skapa en API-nyckel begränsad till YouTube Data API v3. Sätt ett lämpligt kvottak i Google Cloud.
3. Lägg nyckeln i Worker-projektets hemligheter. Kör från `cloudflare/` och skriv in värdet vid prompten.

```sh
npx wrangler@4 secret put YOUTUBE_API_KEY
```

Ladda om festen och sök på ett låtnamn. Worker-konfigurationen innehåller en gräns på sex okachade sökningar per minut och klient-IP, och svar cachas i en timme. Nyckeln används bara på servern. För lokala tester kan den anges i den ignorerade filen `.dev.vars`.

## Vidareutveckling i rekommenderad ordning

1. Prova en riktig kväll med TV, iPhone och Android. Kontrollera framför allt hur första videon startar, hur nästa sångare ser sin plats och hur en blockerad inbäddning hanteras.
2. Aktivera sökning direkt i appen och kontrollera användningen av YouTube-kvoten efter en kväll.
3. Prioritera nästa ändring utifrån festen. Ett litet första steg är att visa **Du sjunger som nummer 3** på gästens mobil.

[Originalprojektet](https://github.com/empz/my-karaoke-party) · [Licens](../LICENSE) · [Cloudflare Durable Objects](https://developers.cloudflare.com/durable-objects/) · [YouTube Data API](https://developers.google.com/youtube/v3/getting-started)
