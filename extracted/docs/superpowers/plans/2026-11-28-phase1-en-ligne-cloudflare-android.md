# Phase 1 — Multijoueur en ligne sur Cloudflare + APK Android — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Héberger gratuitement le multijoueur en ligne existant sur Cloudflare (Worker + un Durable Object, WebSocket) et produire un APK Android qui s'y connecte, installé hors Google Play.

**Architecture:** `OnlineService` (règles des salons, déjà testé) devient indépendant de Node : crypto pure-JS (`@noble/hashes` + `crypto.getRandomValues`) et persistance injectée. Un `OnlineHub` neutre traduit des messages WebSocket en appels `OnlineService` et pousse à chaque connexion son instantané privé. Un **seul** Durable Object `RamiServer` héberge `OnlineService` + `OnlineHub` ; le Worker sert aussi le site statique. Le client remplace HTTP + long-poll par un canal WebSocket, sans changer les écrans.

**Tech Stack:** TypeScript 5.9, Next.js 16 (export statique), React 19, Vitest 3, `@noble/hashes`, Cloudflare Workers + Durable Objects (SQLite, API d'hibernation), `wrangler`, `@cloudflare/vitest-pool-workers`, Capacitor 7 Android.

**Spec:** `docs/superpowers/specs/2026-11-28-multijoueur-reseau-mobile-design.md` — §5.3 révisé par ce plan (voir « Écart assumé »).

Tous les chemins sont relatifs à `extracted/`. Les commandes se lancent depuis `extracted/`.

## Écart assumé par rapport au spec

Le spec prévoyait un DO Lobby + un DO par salon, des jetons HMAC et PBKDF2. Après lecture de `server.ts`, ce plan retient **un seul DO** qui héberge l'`OnlineService` existant tel quel :
- les tests en ligne actuels (60 tests) restent valables **sans réécriture** ; la cohérence lobby/salon, « une table à la fois », la recherche par nom et la reprise de siège par identité sont conservées gratuitement ;
- un DO tient ~1 000 requêtes/s, très au-delà d'un usage entre amis ;
- sessions : jetons opaques actuels (sha256 en stockage) ; mots de passe : **scrypt conservé** via `@noble/hashes` (même format `sel:clé`).
Le spec §5.3 est mis à jour dans la Task 7.

## Global Constraints

- Coût : **0 €**. Plan Workers Free uniquement ; aucune ressource payante (pas de R2, pas de KV payant). Un dépassement de quota doit afficher « Serveur saturé, réessaie plus tard. ».
- Le client ne reçoit jamais les mains adverses ni `getAvailableActions` d'un autre joueur (règles actuelles de `snapshot`).
- Solo, 2 contre 2 contre IA et hot-seat restent 100 % hors-ligne et inchangés.
- Origines autorisées pour le WebSocket : `https://${PUBLIC_HOST}`, `https://localhost` (Capacitor Android), `capacitor://localhost` (iOS, plus tard), et `http://localhost:3000` en développement uniquement.
- Domaine : variable `PUBLIC_HOST` (ex. `rami.example.com`), jamais codée en dur. Valeur réelle fournie par Youcef avant la Task 8.
- `PROTOCOL_VERSION = 1`. Écart → erreur `code: "update_required"`, message « Mets à jour l'application. ».
- Messages entrants ≤ 16 384 octets (comme aujourd'hui).
- `npm test`, `npm run typecheck`, `npm run lint` restent verts après chaque tâche.
- Textes visibles en français.

## Review Focus

1. **Le DO est évincé de la mémoire puis réveillé** (inactivité, redéploiement) → les salons, sessions et parties en cours sont rechargés depuis le stockage à l'identique ; un joueur reconnecté retrouve sa main. Testé en Task 5 (`reloads rooms after eviction`).
2. **Perte de réseau en pleine partie (4G qui coupe)** → le client se reconnecte seul (1 s → 10 s), renvoie son jeton, reçoit l'instantané courant ; une action envoyée juste avant la coupure n'est jamais appliquée deux fois (`requestId`). Testé en Task 4 (`reconnects and replays nothing`).
3. **Deux onglets / deux appareils avec le même jeton** → les deux reçoivent les instantanés ; aucune action dupliquée. Testé en Task 3 (`same token on two sockets`).
4. **Quota gratuit dépassé ou Worker indisponible** → message « Serveur saturé, réessaie plus tard. » au lieu d'un écran figé. Testé en Task 4 (`maps 429/503 close codes to saturated`).
5. **Écritures de stockage** (100 000 lignes/jour gratuites) → seule l'entrée modifiée (salon, session) est réécrite, jamais tout le magasin. Testé en Task 2 (`writes only changed entries`).

---

## File Structure

| Fichier | Responsabilité |
|---|---|
| `src/game/online/platform.ts` (créé) | `randomHex`, `randomUnit`, `sha256Hex`, `hashPassword`, `verifyPassword`, `safeEqual` — pur JS, partout |
| `src/game/online/store.ts` (créé) | Type `Store` exporté + interface `OnlinePersistence` + `MemoryPersistence` + `diffStore` |
| `src/game/online/file-store.ts` (créé) | `FilePersistence` (Node, tests et dev) — seul fichier avec `fs` |
| `src/game/online/server.ts` (modifié) | `OnlineService` sans `node:*` ; constructeur `(persistence, now, options)` |
| `src/game/online/hub.ts` (créé) | `OnlineHub` : connexions, messages, diffusion des instantanés, version |
| `src/game/online/wire.ts` (créé) | Types des messages WebSocket + `PROTOCOL_VERSION` |
| `src/game/online/channel.ts` (créé) | `OnlineChannel` client WebSocket (reconnexion, requêtes, instantanés) |
| `src/game/online/client.ts` (modifié) | `onlineRequest` délègue au canal ; suppression HTTP/long-poll |
| `src/game/hooks/useOnlineConnection.ts` (modifié) | Ouvre le canal au lieu de `bootstrapSession`/`watchLoop` |
| `worker/wrangler.jsonc`, `worker/src/index.ts`, `worker/src/rami-server.ts`, `worker/src/do-persistence.ts`, `worker/test/*.test.ts`, `worker/vitest.config.ts`, `worker/package.json`, `worker/tsconfig.json` (créés) | Worker + DO + tests workerd |
| `src/app/api/**`, `src/db/**`, `drizzle.config.json`, `src/game/online/http.ts`, `scripts/test-online-*.cjs`, `scripts/check-preview-session.cjs` (supprimés) | Ancien serveur Next.js |
| `next.config.ts`, `scripts/build-mobile.mjs`, `package.json` (modifiés) | Export statique unique web + app |
| `docs/online-multiplayer.md`, `docs/android.md`, `docs/deploiement-cloudflare.md` (créé) | Doc à jour |

---

### Task 1: Crypto portable (`platform.ts`)

**Files:**
- Create: `src/game/online/platform.ts`
- Modify: `src/game/online/server.ts:1-30,117-127,324,511,571` (imports et appels `node:crypto`)
- Modify: `package.json` (dépendance `@noble/hashes`)
- Test: `src/game/tests/online-platform.test.ts`

**Interfaces:**
- Produces:
  - `randomHex(bytes: number): string` (hex minuscule, `crypto.getRandomValues`)
  - `randomUnit(): number` dans `[0, 1)` (32 bits aléatoires / 2^32)
  - `sha256Hex(text: string): string`
  - `hashPassword(password: string): string` → `"<sel 32 hex>:<clé 64 hex>"`, scrypt N=16384, r=8, p=1, dkLen=32 (paramètres par défaut de Node `scryptSync`)
  - `verifyPassword(password: string, stored: string): boolean` (comparaison à temps constant)

- [ ] **Step 1: Write the failing test** `online-platform.test.ts`

```ts
import { createHash, scryptSync } from "node:crypto";
import { describe, it, expect } from "vitest";
import { randomHex, randomUnit, sha256Hex, hashPassword, verifyPassword } from "../online/platform";

describe("platform", () => {
  it("randomHex has the requested length", () => {
    expect(randomHex(32)).toMatch(/^[0-9a-f]{64}$/);
    expect(randomHex(6)).toMatch(/^[0-9a-f]{12}$/);
  });
  it("randomUnit stays in [0,1)", () => {
    for (let i = 0; i < 1000; i++) { const v = randomUnit(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
  it("sha256Hex matches node", () => {
    expect(sha256Hex("abc")).toBe(createHash("sha256").update("abc").digest("hex"));
  });
  it("verifies a password hashed by the OLD node scrypt format", () => {
    const salt = "00112233445566778899aabbccddeeff";
    const old = `${salt}:${scryptSync("motdepasse1", salt, 32).toString("hex")}`;
    expect(verifyPassword("motdepasse1", old)).toBe(true);
    expect(verifyPassword("mauvais-mdp", old)).toBe(false);
  });
  it("round-trips its own hashes", () => {
    const h = hashPassword("motdepasse1");
    expect(h).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/);
    expect(verifyPassword("motdepasse1", h)).toBe(true);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/game/tests/online-platform.test.ts` — Expected: FAIL (module introuvable).
- [ ] **Step 3: Install** `npm install @noble/hashes@^1` et implémenter `platform.ts` (`scrypt` et `sha256` de `@noble/hashes`, sel = 16 octets passés **comme chaîne hex** au scrypt, comme le faisait Node).
- [ ] **Step 4: Replace in `server.ts`** : `randomBytes(n).toString("hex")` → `randomHex(n)`, `randomInt(0x100000000)/0x100000000` → `randomUnit()`, `sessionKey` → `sha256Hex`, `hashPassword`/`verifyPassword` locaux supprimés au profit de `platform.ts`. Plus aucun import `node:crypto` dans `server.ts`.
- [ ] **Step 5: Run** `npx vitest run src/game/tests/online-platform.test.ts && npm test` — Expected: tout PASS (dont les 60 tests en ligne).
- [ ] **Step 6: Commit** `git add -A src/game/online src/game/tests/online-platform.test.ts package.json package-lock.json && git commit -m "refactor(online): crypto portable sans node:crypto"`

---

### Task 2: Persistance injectée (`store.ts`, `file-store.ts`)

**Files:**
- Create: `src/game/online/store.ts`, `src/game/online/file-store.ts`
- Modify: `src/game/online/server.ts:12-24,81-86,212-253,982-994`
- Modify: tous les `new OnlineService(file, clock)` dans `src/game/tests/online-*.ts`
- Test: `src/game/tests/online-store.test.ts`

**Interfaces:**
- Produces:
  - `export interface Store` (déplacé tel quel depuis `server.ts`, avec `Session`, `Member`, `Spectator`, `Room` exportés)
  - `export interface OnlinePersistence { load(): Store | null; write(changes: StoreChanges): void }`
  - `export interface StoreChanges { sequence: number; put: Record<string, string>; remove: string[] }` — clés `"meta"`, `"room:<id>"`, `"session:<sha256>"`, valeurs JSON
  - `export function diffStore(prev: Store, next: Store): StoreChanges` — compare entrée par entrée (`JSON.stringify`) ; `meta` = `{version, sequence}`
  - `export function storeFromEntries(entries: Iterable<[string, string]>): Store | null`
  - `export class MemoryPersistence implements OnlinePersistence` (expose `entries: Map<string,string>` et `writes: number` pour les tests)
  - `export class FilePersistence implements OnlinePersistence` (`constructor(file: string)`, garde le format fichier actuel : un JSON complet, écriture atomique `.tmp` + `rename`)
  - `new OnlineService(persistence: OnlinePersistence, now?: () => number, options?: { retentionMinutes?: number })`
  - `export function nodeOnlineService(): OnlineService` dans `file-store.ts` (remplace `onlineService()`, lit `MULTIPLAYER_STORE_PATH` / `MULTIPLAYER_RETENTION_MINUTES`) — utilisé seulement jusqu'à la Task 6.

- [ ] **Step 1: Write the failing test** `online-store.test.ts`

```ts
it("writes only changed entries", () => {
  const p = new MemoryPersistence();
  const svc = new OnlineService(p, () => 1_700_000_000_000);
  const a = svc.session().token, b = svc.session().token;
  svc.command(a, { command: "create", requestId: "r1", name: "Ali", tableName: "T1", private: false, config: { playerCount: 2 } });
  const before = p.writes;
  svc.command(a, { command: "ready", requestId: "r2", ready: true, revision: svc.snapshot(a).room!.revision });
  const changes = p.lastChanges!;
  expect(Object.keys(changes.put).filter(k => k.startsWith("room:"))).toHaveLength(1);
  expect(Object.keys(changes.put).filter(k => k.startsWith("session:"))).toHaveLength(1); // seule la session de a
  expect(p.writes).toBe(before + 1);
  void b;
});
it("reloads an identical service from entries", () => {
  const p = new MemoryPersistence();
  const svc = new OnlineService(p, () => 1_700_000_000_000);
  const a = svc.session().token;
  svc.command(a, { command: "create", requestId: "r1", name: "Ali", tableName: "T1", private: true, password: "motdepasse1", config: { playerCount: 2 } });
  const again = new OnlineService(p, () => 1_700_000_000_000);
  expect(again.snapshot(a).room?.name).toBe("T1");
});
it("deleting a table removes its key", () => { /* create puis close → changes.remove contient "room:<id>" */ });
```

(`MemoryPersistence` garde `lastChanges: StoreChanges | null` pour ces assertions.)

- [ ] **Step 2: Run** `npx vitest run src/game/tests/online-store.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `store.ts` et `file-store.ts`. Dans `OnlineService.save(next)` : calculer `diffStore(this.data, next)` et appeler `persistence.write(changes)` seulement si `put`/`remove` non vides. Le constructeur appelle `persistence.load()` puis applique les migrations actuelles (`restoreReferences`, `spectators ??= []`, `allowReplacement ??= false`). Plus aucun import `node:fs`/`node:path`/`process.env` dans `server.ts`.
- [ ] **Step 4: Adapt tests** : `new OnlineService(file, clock)` → `new OnlineService(new FilePersistence(file), clock)` ; `null` → `new MemoryPersistence()`. Adapter `src/app/api/multiplayer/*.ts` à `nodeOnlineService()`.
- [ ] **Step 5: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 6: Commit** `git commit -am "refactor(online): persistance injectée, écriture par entrée modifiée"` (ajouter les nouveaux fichiers).

---

### Task 3: Protocole WebSocket côté serveur (`wire.ts`, `hub.ts`)

**Files:**
- Create: `src/game/online/wire.ts`, `src/game/online/hub.ts`
- Test: `src/game/tests/online-hub.test.ts`

**Interfaces:**
- Consumes: `OnlineService` (`session`, `touch`, `snapshot`, `command`, `rate`), `OnlineError`.
- Produces (`wire.ts`):
  ```ts
  export const PROTOCOL_VERSION = 1;
  export type ClientMessage =
    | { t: "hello"; v: number; token?: string; identity?: string }
    | { t: "req"; id: string; body: Record<string, unknown> }   // body = commande actuelle (create, join, action, …, heartbeat)
  export type ServerMessage =
    | { t: "welcome"; token: string; snapshot: OnlineSnapshot }
    | { t: "res"; id: string; ok: true; snapshot: OnlineSnapshot; message: string }
    | { t: "res"; id: string; ok: false; status: number; code: string; error: string }
    | { t: "snap"; snapshot: OnlineSnapshot }
    | { t: "fatal"; code: "update_required" | "unauthorized" | "too_large" | "bad_message"; error: string };
  ```
- Produces (`hub.ts`):
  ```ts
  export interface HubSocket { send(data: string): void; close(code: number, reason: string): void; token?: string; lastSerial?: number }
  export class OnlineHub {
    constructor(service: OnlineService, sockets: () => Iterable<HubSocket>);
    message(socket: HubSocket, raw: string): void;   // gère hello/req, puis broadcast()
    closed(socket: HubSocket): void;                  // rien à persister ; la présence expire comme aujourd'hui
    broadcast(): void;                                 // envoie {t:"snap"} à chaque socket authentifiée dont snapshot.serial > lastSerial
  }
  ```
  Règles : `hello` d'abord (sinon `fatal bad_message`) ; `v !== PROTOCOL_VERSION` → `fatal update_required` puis `close(4001)` ; `hello` crée ou réutilise la session (`service.session(token, identity)`), `touch`, répond `welcome` (le jeton est renvoyé : le client le garde). `req` avec `body.command === "heartbeat"` → `touch` + `res`. Autres → `service.command(token, {...body, requestId: body.requestId ?? id})`. `OnlineError` → `res ok:false` (status, code, message). Message > 16 384 octets → `fatal too_large`. Le hub limite à 4 sockets par jeton (comme `stream`).

- [ ] **Step 1: Write the failing tests** `online-hub.test.ts` avec un faux socket (`sent: ServerMessage[]`) :
  - `rejects an old protocol version` → `fatal update_required`, `close(4001, …)`.
  - `hello issues a token then reuses it` → 2ᵉ `hello` avec ce jeton : même `snapshot.name`.
  - `create then join pushes snapshots to both players` → après `join` de B, A a reçu un `snap` avec `room.count === 2`.
  - `opponent never receives my hand` → partie 2 joueurs démarrée ; dans chaque `snap` reçu par B, `room.game.actions === null` quand ce n'est pas son tour, et aucune carte de la main de A (ids) n'apparaît dans `JSON.stringify(snap)` de B.
  - `same token on two sockets` → les deux sockets reçoivent le `snap` ; une `req` répétée avec le même `id` → 2ᵉ réponse `message: "Action déjà reçue."`.
  - `rule refusal becomes ok:false` → action `draw` hors de son tour → `{ ok:false, status:403 }`.
  - `too large message` → `fatal too_large`.
- [ ] **Step 2: Run** `npx vitest run src/game/tests/online-hub.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `wire.ts` puis `hub.ts`.
- [ ] **Step 4: Run** `npx vitest run src/game/tests/online-hub.test.ts && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(online): hub WebSocket indépendant de la plateforme"` (fichiers ajoutés).

---

### Task 4: Canal client WebSocket (`channel.ts`) et branchement des écrans

**Files:**
- Create: `src/game/online/channel.ts`
- Modify: `src/game/online/client.ts` (garder `OnlineRequestError`, `playerIdentity`, `connectionFailure`, `creationIssues` ; `onlineRequest(body)` délègue au canal actif ; supprimer `bootstrapSession`, `watchLoop`, cookies/en-têtes ; jeton en `localStorage` sous `dz-rami:online-token:v1`)
- Modify: `src/game/online/api-base.ts` (ajouter `wsUrl(): string` → `wss://<base>/ws`, ou `ws(s)://<location.host>/ws` si base vide)
- Modify: `src/game/hooks/useOnlineConnection.ts`
- Modify: `src/components/online/OnlineLobby.tsx:139-160` uniquement si l'appel `heartbeat` manuel doit passer par le canal (il passe déjà par `onlineRequest`)
- Test: `src/game/tests/online-channel.test.ts`, mise à jour de `src/game/tests/api-base.test.ts`

**Interfaces:**
- Consumes: `ClientMessage`, `ServerMessage`, `PROTOCOL_VERSION` (Task 3).
- Produces:
  ```ts
  export type ChannelStatus = "connecting" | "open" | "reconnecting" | "saturated" | "update_required" | "closed";
  export class OnlineChannel {
    constructor(url: string, opts?: { WebSocketImpl?: typeof WebSocket; backoffMs?: (attempt: number) => number; timeoutMs?: number });
    start(): void;
    request(body: Record<string, unknown>): Promise<OnlineReply>;  // rejette OnlineRequestError(message, status, "WS", "/ws", code)
    onSnapshot(cb: (s: OnlineSnapshot) => void): () => void;
    onStatus(cb: (s: ChannelStatus) => void): () => void;
    close(): void;
  }
  export function activeChannel(): OnlineChannel | null;
  export function setActiveChannel(c: OnlineChannel | null): void;
  ```
  Comportement : à l'ouverture, envoie `hello` (jeton + identité) ; `welcome` → mémorise le jeton, émet le snapshot, statut `open`, renvoie les requêtes en attente. Heartbeat `req {command:"heartbeat"}` toutes les 5 s. Fermeture inattendue → `reconnecting`, back-off par défaut `min(10000, 1000 * 2 ** (attempt-1))`. Codes de fermeture 1013/4290 ou échec répété de l'ouverture après 5 tentatives → `saturated`. `fatal update_required` → `update_required`, pas de reconnexion. Requête sans réponse après 12 s → rejet « Le serveur ne répond pas… » (texte actuel).

- [ ] **Step 1: Write the failing tests** `online-channel.test.ts` avec un faux `WebSocket` piloté (classe `FakeSocket` : `onopen/onmessage/onclose`, `sent: string[]`) et `backoffMs: () => 0` :
  - `sends hello with stored token and identity`.
  - `resolves request on matching res` / `rejects ok:false as OnlineRequestError with status and code`.
  - `reconnects and replays nothing` → fermeture pendant une requête en attente : après reconnexion, la requête est renvoyée **avec le même `id`** (le serveur la dédoublonne) et la promesse se résout une seule fois.
  - `maps 429/503 close codes to saturated` → `close(1013)` → statut `saturated` ; l'écran affiche « Serveur saturé, réessaie plus tard. ».
  - `update_required stops reconnecting`.
  - `api-base`: `wsUrl()` → `wss://rami.example.com/ws` quand `NEXT_PUBLIC_API_BASE=https://rami.example.com`.
- [ ] **Step 2: Run** `npx vitest run src/game/tests/online-channel.test.ts src/game/tests/api-base.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `channel.ts`, `wsUrl()`, puis réécrire `useOnlineConnection` : crée `OnlineChannel(wsUrl())`, `setActiveChannel`, `onSnapshot → accept`, statut → `ConnectionState` (`detail` : « Connecté en temps réel. » / « Reconnexion… » / « Serveur saturé, réessaie plus tard. » / « Mets à jour l'application. »). `reconnect()` ferme et recrée le canal. `onlineRequest` lève `OnlineRequestError("Connexion au serveur en cours…")` si aucun canal actif.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS. Les tests `online-*-tests.ts` (service) ne changent pas ; les tests d'UI en ligne qui simulaient `fetch` sont adaptés au faux canal.
- [ ] **Step 5: Commit** `git commit -m "feat(online): client WebSocket avec reconnexion"` (fichiers ajoutés).

---

### Task 5: Worker Cloudflare + Durable Object `RamiServer`

**Files:**
- Create: `worker/package.json` (dev: `wrangler`, `@cloudflare/vitest-pool-workers`, `@cloudflare/workers-types`, `vitest`), `worker/tsconfig.json`, `worker/wrangler.jsonc`, `worker/src/index.ts`, `worker/src/rami-server.ts`, `worker/src/do-persistence.ts`, `worker/vitest.config.ts`, `worker/test/rami-server.test.ts`
- Modify: `package.json` (scripts `worker:dev`, `worker:test`, `worker:deploy`), `.github/workflows/ci.yml` (étape `npm --prefix worker ci && npm --prefix worker test`)

**Interfaces:**
- Consumes: `OnlineService`, `OnlineHub`, `HubSocket`, `StoreChanges`, `storeFromEntries` (Tasks 2–3), code importé depuis `../src/game/...` (le moteur est pur TS).
- Produces:
  - `wrangler.jsonc` : `name: "dz-rami"`, `main: "src/index.ts"`, `compatibility_date: "2026-11-01"`, `assets: { directory: "../out", not_found_handling: "single-page-application" }`, `durable_objects.bindings: [{ name: "RAMI", class_name: "RamiServer" }]`, `migrations: [{ tag: "v1", new_sqlite_classes: ["RamiServer"] }]`, `vars: { PUBLIC_HOST: "" }`, `routes` ajoutées en Task 8.
  - `index.ts` (`fetch`) : `GET /ws` avec `Upgrade: websocket` → vérifie `Origin` (Global Constraints ; refus = 403) → `env.RAMI.get(env.RAMI.idFromName("main")).fetch(request)`. Tout le reste → assets statiques (automatique). `GET /healthz` → `200 "ok"`.
  - `RamiServer extends DurableObject` :
    - constructeur : `ctx.blockConcurrencyWhile` → `new OnlineService(new DoPersistence(ctx.storage), Date.now)` puis `new OnlineHub(service, () => ctx.getWebSockets().map(wrap))`.
    - `fetch` : `new WebSocketPair()`, `ctx.acceptWebSocket(server)` (hibernation), retourne `101`.
    - `webSocketMessage(ws, msg)` → `hub.message(wrap(ws), msg)` ; le jeton et `lastSerial` vivent dans `ws.serializeAttachment({ token, lastSerial })` pour survivre à l'hibernation.
    - `webSocketClose/webSocketError` → `hub.closed(...)`.
  - `DoPersistence implements OnlinePersistence` : `load()` = `storeFromEntries(ctx.storage.kv.list())` ; `write(changes)` = `kv.put` pour chaque `put`, `kv.delete` pour chaque `remove` (API KV **synchrone** des DO SQLite).

- [ ] **Step 1: Write the failing tests** `worker/test/rami-server.test.ts` (pool workers, `SELF.fetch` avec `Upgrade: websocket`) :
  - `serves index.html` → `GET /` 200 (nécessite `npm run build` avant : le test lit `../out`) ; `GET /healthz` → `ok`.
  - `refuses a foreign origin` → `Origin: https://evil.example` → 403.
  - `accepts capacitor origin` → `Origin: https://localhost` → 101.
  - `two clients play a full round` → deux WebSockets, `hello`, `create`/`join`/`ready`/`start`, puis boucle d'actions `draw`/`discard` jusqu'à ce qu'un `snap` indique `turnPhase` changé pour l'autre joueur ; `assertDeckIntegrity` n'échoue jamais (le DO lèverait).
  - `reloads rooms after eviction` → créer une table, puis `runInDurableObject` : instancier un **nouveau** `OnlineService(new DoPersistence(state.storage))` et vérifier que la table et la partie existent.
- [ ] **Step 2: Run** `npm --prefix worker test` — Expected: FAIL.
- [ ] **Step 3: Implement** les fichiers du Worker. `worker/tsconfig.json` déclare l'alias `"@/*": ["../src/*"]` (même alias que l'app) — nécessaire : `src/components/presentation/table-motion.ts`, importé par `server.ts`, l'utilise ; activer `compatibility_flags: ["nodejs_compat"]` uniquement si un import transitif l'exige (vérifier avec `wrangler deploy --dry-run`).
- [ ] **Step 4: Run** `npm run build:mobile && npm --prefix worker test` — Expected: PASS.
- [ ] **Step 5: Manual check** `npm run worker:dev` puis `npm run dev` avec `.env.development.local` contenant `NEXT_PUBLIC_API_BASE=http://localhost:8787` : deux onglets créent/rejoignent une table et jouent un tour.
- [ ] **Step 6: Commit** `git commit -m "feat(worker): Worker Cloudflare + Durable Object RamiServer"` (fichiers ajoutés, sauf `worker/node_modules`).

---

### Task 6: Retrait de l'ancien serveur Next.js, build statique unique

**Files:**
- Delete: `src/app/api/` (multiplayer, events, health), `src/db/`, `drizzle.config.json`, `.env.example` (entrée `DATABASE_URL`), `src/game/online/http.ts`, `src/game/online/file-store.ts` (garder `FilePersistence` **uniquement** s'il sert encore aux tests ; sinon les tests passent à `MemoryPersistence`), `scripts/test-online-*.cjs`, `scripts/check-preview-session.cjs`
- Modify: `package.json` (retirer `pg`, `drizzle-orm`, `dotenv`, `drizzle-kit`, `@types/pg`, scripts `test:online-*-browser`/`ui-parity`), `next.config.ts` (`output: "export"`, `trailingSlash: true`, `images.unoptimized` **toujours** ; garder `tsconfig.mobile.json` seulement si encore utile), `scripts/build-mobile.mjs` (plus besoin de déplacer `src/app/api`), `.github/workflows/ci.yml` (retirer `DATABASE_URL`)
- Test: suite existante

- [ ] **Step 1: Delete and edit** comme ci-dessus.
- [ ] **Step 2: Run** `npm install && npm run typecheck && npm run lint && npm test && npm run build` — Expected: PASS ; `out/index.html` existe.
- [ ] **Step 3: Run** `grep -rn "api/multiplayer\|onlineService()\|drizzle\|DATABASE_URL" src scripts next.config.ts` — Expected: aucune occurrence.
- [ ] **Step 4: Commit** `git commit -am "chore: retire le serveur Next.js et Postgres, export statique unique"`.

---

### Task 7: Documentation et mise à jour du spec

**Files:**
- Create: `docs/deploiement-cloudflare.md`
- Modify: `docs/online-multiplayer.md`, `docs/android.md`, `docs/superpowers/specs/2026-11-28-multijoueur-reseau-mobile-design.md` (§5.3 : un seul DO, jetons opaques, scrypt via `@noble/hashes`, raison)

`deploiement-cloudflare.md` décrit, pour un débutant : créer le compte Cloudflare gratuit (domaine déjà présent), `npx wrangler login`, renseigner `PUBLIC_HOST`, `npm run build && npm run worker:deploy`, ajouter la route `rami.<domaine>/*` (ou domaine personnalisé du Worker), vérifier `https://rami.<domaine>/healthz`, consulter les quotas dans le tableau de bord. Aucune étape payante.

- [ ] **Step 1: Write** les documents.
- [ ] **Step 2: Run** `grep -n "Lobby\|HMAC\|PBKDF2" docs/superpowers/specs/2026-11-28-multijoueur-reseau-mobile-design.md` — Expected: seulement dans la section « Approches écartées / historique ».
- [ ] **Step 3: Commit** `git commit -am "docs: déploiement Cloudflare, multijoueur WebSocket"` (fichier créé ajouté).

---

### Task 8: Mise en ligne et APK Android signé

Requiert le nom de domaine réel (Global Constraints) et un poste avec JDK 17 + Android SDK 35.

**Files:**
- Modify: `worker/wrangler.jsonc` (`vars.PUBLIC_HOST`, `routes: [{ pattern: "rami.<domaine>", custom_domain: true }]`), `android/app/build.gradle` (`versionCode 2`, `versionName "1.1.0"`), `docs/android.md` (section « Installer l'APK sans Google Play »)
- Create: `src/app/android/page.tsx` — page simple « Télécharger DZ-rami pour Android » : bouton vers la dernière version GitHub Releases, étapes d'installation (autoriser l'installation depuis le navigateur), version actuelle.

- [ ] **Step 1: Deploy** `npm run build && npm run worker:deploy` — Expected: `curl https://rami.<domaine>/healthz` → `ok` ; le site s'ouvre en HTTPS.
- [ ] **Step 2: Build APK** `npm run android:sync -- --api-base https://rami.<domaine>` puis `cd android && ./gradlew assembleRelease` avec les variables de signature — Expected: `app/build/outputs/apk/release/app-release.apk` signé (`apksigner verify` OK).
- [ ] **Step 3: Real test** : 2 téléphones Android, l'un en Wi-Fi, l'autre en 4G : créer une table, rejoindre, jouer une manche complète ; couper la 4G 10 s en pleine manche → reconnexion automatique, la main est intacte.
- [ ] **Step 4: Publish** l'APK comme asset d'une release GitHub `v1.1.0` (dépôt public, ou dépôt public dédié si `DZ-rami` est privé) ; mettre l'URL dans `src/app/android/page.tsx`, redéployer.
- [ ] **Step 5: Commit** `git commit -am "release: v1.1.0 en ligne sur Cloudflare + APK Android"` (page ajoutée).
