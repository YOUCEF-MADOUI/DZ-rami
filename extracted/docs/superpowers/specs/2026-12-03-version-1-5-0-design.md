# DZ-rami 1.5.0: Wi-Fi tutorial, camera, robots online, absent-player timer, stats by country

Asked by the owner on 2026-12-03 (six points, then "sur 1.5 ajoute la camera"
and a start-up tutorial about Wi-Fi for voice and camera).

## Why

- Players don't know why voice fails on 4G (carrier CGNAT blocks direct
  connections; no TURN relay, by choice, to stay free). They must be told.
- Friends want to play online together against robots (2 vs 2, 2 vs 3…).
- Online games get stuck when a player disappears; dead tables pile up.
- The owner wants to know how many people play and from which countries.
- Landscape home screen hides "Paramètres" and "Partager le jeu".
- Face-to-face feeling: optional cameras at the top of the screen.

## Constraints

- Free apart from the domain: no TURN relay (STUN only), no paid service.
  Video and voice go phone to phone (WebRTC), never through Cloudflare.
- Game rules unchanged: robots use the existing solo AI; the timer only
  hands the seat to a robot or a spectator. No "forfait" rule is invented
  (owner gave none): no elimination, no penalty.
- Privacy: stats store no IP and no name, only a random device id and the
  country Cloudflare gives (`request.cf.country`).
- `check:rules` will flag `OnlineService.command` (server) changes: each
  change is listed for the owner and the baseline is moved deliberately.

## Design

### 1. Start-up tutorial (app and web)
- Shown once per device on first launch (key `dz-rami:tutorial-seen`),
  3 short cards with "Suivant" / "Passer":
  1. Bienvenue — solo, 2 contre 2, multijoueur.
  2. **Voix et caméra : connecte-toi en Wi-Fi.** "En 4G, la voix et la caméra
     ne passent généralement pas : les joueurs en 4G ne pourront pas
     entendre ni être entendus, ni voir ni être vus. Le jeu, lui, marche en
     Wi-Fi comme en 4G." Plus a data note for the camera.
  3. ⓘ en partie donne les infos et astuces.
- "Revoir le tutoriel" in Paramètres.
- Reminder in the online lobby and at the table when the browser reports a
  cellular connection (`navigator.connection.type === 'cellular'`, Android),
  same Wi-Fi message, dismissible.

### 2. Camera (online games)
- 📷 button in the top bar next to 🎤, **off by default**; tap to turn on,
  tap again to turn off; turns off in background or when leaving.
- Small video: 160×120, 15 fps, front camera; nothing recorded.
- Thumbnails side by side horizontally along the top of the screen, each
  with the player's name; a player without camera shows the initial.
  Own preview included (mirrored). Portrait and landscape both, checked
  with `scripts/layout-audit.js` at every size of 1.4.1.
- Same peer connections as voice: a video transceiver is added when the
  connection is created, the camera track is attached with `replaceTrack`
  (no renegotiation). Not available with a player → his thumbnail shows
  "Vidéo indisponible (Wi-Fi conseillé)".
- Android: add `CAMERA` permission; `verify-android` check updated.
- Data note in the tutorial and next to 📷 the first time: about 1 MB per
  minute per visible camera.

### 3. Robots in online games
- In the waiting room, the host sees "+ Robot" on each free seat, picks the
  difficulty (Facile / Moyen / Difficile); seat = team in 2 contre 2. The
  host can remove a robot before the start.
- Robots are always "connected and ready"; humans still must be ready.
- A robot plays on the server with the solo AI, one action step about every
  1.2 s (Durable Object alarm), so humans can follow.
- Per-robot difficulty: the AI reads the difficulty of the player it plays
  for (default: the table setting), instead of one value per game.
- Robots are shown "🤖" with their difficulty; no voice/camera for them.

### 4. Absent-player timer
- Table option at creation: "Temps pour jouer quand un joueur est absent":
  Off / 1 / 2 / 3 / 5 minutes (default 2).
- During a human's turn, if he is offline or plays nothing, a countdown is
  shown to everyone on his seat.
- At zero: a robot (Moyen) plays his seat until he comes back; when he is
  back he gets his seat at his next turn. If the table allows replacement,
  a spectator can take the seat (existing flow, now also for timed-out
  seats).

### 5. Dead tables
- A table (started or not) whose human players are all offline for
  5 minutes is deleted. Robots don't count as present.

### 6. Stats: players and countries
- The app/site sends once per day per device `POST /api/hello`
  `{ device }` (random id kept locally). The server records the day,
  the device and `cf.country`; data older than 31 days is deleted.
- `/stats` adds: unique players today / 7 days / 30 days, players online
  now (open game connections), and a table by country (flag + name +
  count) for today and 30 days.

### 7. Landscape home screen
- Logo on the left, buttons on the right (or scrolling), so Paramètres
  and Partager le jeu are always visible; audit at every size.

## Release
APK 1.5.0 (versionCode 8), mandatory update from 1.4.1.

## Approaches considered
- Video through the PC or Cloudflare: refused (cost, home upload, exposed
  address). Direct WebRTC chosen; works on Wi-Fi, not 4G+4G, stated in the
  tutorial.
- Robots driven by a client (host's phone): refused, the game would stop
  when the host leaves; server alarm chosen.
- Timer elimination ("forfait"): not built, no rule given; robot or
  spectator takes over instead.

## Left to the builder
Exact copy of the tutorial cards, icons, thumbnail size per screen, how the
alarm schedule is stored, the country-name list.
