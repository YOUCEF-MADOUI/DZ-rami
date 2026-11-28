# DZ-rami — Multijoueur réseau (internet + sans internet) et applications mobiles

*Document de conception — 28 novembre 2026*

## 1. Intention

Youcef veut que des amis jouent au rami algérien ensemble **chacun sur son
téléphone**, dans deux situations :

1. **Avec internet** (Wi-Fi ou données mobiles) : n'importe où, via son nom de
   domaine déjà acheté chez Cloudflare.
2. **Sans internet** : réunis au même endroit, sur le même Wi-Fi sans accès
   internet ou sur le partage de connexion d'un téléphone. Bluetooth viendra
   **plus tard**.

Puis publier l'application sur **Android**, et **plus tard sur iOS**.

**Contrainte ferme : tout doit rester gratuit**, hormis le domaine déjà payé.

Youcef a délégué les choix techniques (« je te laisse prendre les décisions que
tu juges meilleures ») : toutes les décisions marquées *[choix]* ci-dessous sont
les miennes et peuvent être corrigées.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Une partie en ligne à 2–5 joueurs (classique ou 2 contre 2) jouable depuis
  le web et l'app Android, hébergée gratuitement sur Cloudflare.
- Une partie sans internet entre téléphones (Android ↔ Android, plus tard
  Android ↔ iPhone) : un téléphone **hôte**, les autres rejoignent par QR code.
- Le même écran de jeu en ligne (`OnlineLobby`, `OnlineGameScreen`) pour les
  deux modes ; seul le « tuyau » réseau change.
- Un APK Android installable, puis une app iOS.

**Non-objectifs (pour cette version)**
- Bluetooth (prévu ensuite, via Nearby Connections, Android seulement).
- Migration d'hôte : si le téléphone hôte quitte, la partie sans internet
  s'arrête (les joueurs peuvent en recréer une).
- Joueurs IA dans les salons en ligne (ce n'est pas le cas aujourd'hui).
- Comptes utilisateurs, classement, chat.
- Jouer sans internet depuis un navigateur web (mode réservé à l'app).

**Anti-objectifs (échec même si « ça marche »)**
- Une facture : tout dépassement du plan gratuit doit **échouer proprement**
  (message « serveur saturé, réessaie plus tard »), jamais coûter de l'argent.
  Le plan Workers Free ne facture pas : il refuse au-delà des quotas.
- Une triche facile : le client ne doit jamais recevoir les mains adverses ni
  pouvoir forger des cartes ; le serveur (ou l'hôte) reste la seule autorité.
- Casser le solo, le 2 contre 2 contre IA ou le multijoueur local sur un seul
  appareil (hot-seat), qui fonctionnent hors-ligne aujourd'hui.

## 3. Constat de départ (code actuel)

- Moteur de jeu pur TypeScript (`src/game/core`), sans DOM ni Node : réutilisable
  partout. Projection privée par joueur : `projectPlayerView`.
- Serveur en ligne `src/game/online/server.ts` (`OnlineService`, ~1 000 lignes) :
  sessions, salons, sièges, spectateurs, remplacement, mots de passe, révisions,
  idempotence, actions de jeu. API **synchrone** `command(token, input)` /
  `snapshot(token)` et horloge injectable — bonne base pour l'extraction.
  Mais il dépend de **Node** : `fs` (état dans `.multiplayer/state.json`),
  `node:crypto` (scrypt, sha256), état en mémoire d'un **unique processus**.
  → impossible à héberger tel quel sur Cloudflare Workers.
- Transport : `POST /api/multiplayer` (commandes) + long-poll `watch` 2,5 s +
  heartbeat 5 s (`client.ts`). SSE en option.
- **Aucun CORS** : `requireOrigin` refuse l'origine de l'app Capacitor
  (`https://localhost`). L'app Android ne peut donc pas joindre le serveur.
- Android : projet Capacitor 7 complet (`android/`), export statique
  (`npm run build:mobile`), base d'API configurable (`NEXT_PUBLIC_API_BASE`).
  Reste : compiler (JDK 17 + SDK 35) et distribuer. iOS : non ajouté.
- `/api/health` + Postgres/Drizzle : inutilisés par le jeu.

## 4. Approches envisagées

| | Approche | Coût | Pour | Contre |
|---|---|---|---|---|
| A | Serveur loué (VPS) + Cloudflare devant | ~5 €/mois | Aucune réécriture | **Payant** → exclu |
| A' | VM Oracle Cloud « Always Free » + Cloudflare Tunnel | 0 € | Aucune réécriture | Carte bancaire exigée, VM récupérable si inactive, administration Linux |
| C | PC personnel + Cloudflare Tunnel | 0 € | En ligne en une heure | Ne marche que PC allumé : inadapté à une app publiée |
| **B** | **Cloudflare Workers + Durable Objects** | **0 €** | Rien à administrer, temps réel WebSocket, quotas gratuits largement suffisants, s'arrête au lieu de facturer | Réécrire stockage + transport du serveur |

**Retenue : B** *[choix délégué]*. Raison décisive en plus du coût : le travail
d'extraction d'un **cœur de salon** indépendant de Node sert **deux fois** — dans
le Durable Object en ligne et sur le téléphone hôte sans internet.

Pour le mode sans internet : Wi-Fi local / partage de connexion d'abord
(**choisi par Youcef**), Bluetooth ensuite. Écartés pour la v1 : Bluetooth LE pur
(lent, code natif lourd des deux côtés, fragile entre Android et iPhone),
Nearby Connections / MultipeerConnectivity (propres à chaque système).

Quotas gratuits Cloudflare vérifiés le 28/11/2026 (docs Durable Objects) :
100 000 requêtes/jour, 13 000 Go·s/jour, 5 Go de stockage, objets SQLite
uniquement ; un message WebSocket entrant compte 1/20 de requête, les sortants
ne comptent pas ; l'API d'hibernation évite de payer la durée d'un salon inactif.
Une manche à 4 joueurs ≈ quelques centaines de messages ≈ quelques dizaines de
requêtes → des milliers de parties par jour.

## 5. Architecture cible

```
                ┌──────────── Cœur de salon (TypeScript pur) ────────────┐
                │ RoomCore : sièges, prêt, démarrage, actions → moteur,   │
                │ projection par joueur, révisions, idempotence          │
                └───────────────┬─────────────────────────┬──────────────┘
                                │                         │
         EN LIGNE (Cloudflare)  │                         │  SANS INTERNET (LAN)
  ┌─────────────────────────────┴───┐        ┌────────────┴──────────────────────┐
  │ Worker  rami.<domaine>          │        │ Téléphone HÔTE (app)               │
  │  • sert le site statique        │        │  • RoomCore dans la WebView        │
  │  • /ws/lobby → DO Lobby         │        │  • plugin natif « LanSocket » :    │
  │  • /ws/room/:id → DO Room(id)   │        │    serveur WebSocket sur le Wi-Fi  │
  │ DO Room = RoomCore + stockage   │        │  • affiche un QR code              │
  │   SQLite + WebSocket hibernés   │        └────────────▲──────────────────────┘
  └──────────────▲──────────────────┘                     │ ws://IP:port (LAN)
                 │ wss://                                  │
        ┌────────┴─────────────────────────────────────────┴────────┐
        │ Client : interface RoomConnection                          │
        │  CloudConnection (WebSocket navigateur)                    │
        │  LanConnection   (WebSocket natif via plugin)              │
        │  (plus tard) NearbyConnection (Bluetooth, Android)         │
        │ → OnlineLobby / OnlineGameScreen inchangés côté rendu       │
        └────────────────────────────────────────────────────────────┘
```

### 5.1 Cœur de salon (`src/game/room/`)

Extraire d'`OnlineService` tout ce qui concerne **un salon** dans une classe
`RoomCore` sans dépendance Node ni stockage :

- entrée : `(playerId, commande)` déjà authentifié → résultat + nouvel état ;
- sortie : `viewFor(playerId)` (la `RoomView` actuelle) ;
- horloge et aléa injectés (déjà le cas pour l'horloge ; aléa via `withDeckRandom`) ;
- état sérialisable en JSON (`toJSON` / `fromJSON`, avec `restoreReferences` et
  `assertDeckIntegrity` comme aujourd'hui) ;
- conserve : sièges, prêt, hôte et reprise d'hôte, spectateurs, remplacement,
  révision optimiste, 128 derniers `requestId`, toutes les actions de jeu.

Ce qui relevait de **plusieurs salons** (liste des tables, sessions globales,
nettoyage) sort du cœur et va dans le Lobby (en ligne) ou disparaît (LAN : un
seul salon par hôte).

**Identité d'appareil et reprise de siège** *[choix]* : on conserve l'identité
persistante actuelle (`dz-rami:player-identity:v1`, passée en `localStorage`).
Le jeton signé la contient ; `RoomCore` rattache les membres à cette identité,
pour qu'un joueur récupère son siège même après avoir perdu son jeton (table
pleine ou partie lancée), comme aujourd'hui.

Les tests `online-*-tests.ts` existants sont **portés** et doivent repasser :
c'est la garantie de non-régression des règles en ligne. Répartition
*[choix]* : les tests d'un salon (sièges, prêt, hôte, spectateurs,
remplacement, actions, révisions, idempotence) visent `RoomCore` ; les tests
multi-salons (liste des tables, une table à la fois par joueur, recherche par
nom, plafonds de sessions/tables, nettoyage) visent le **Lobby** ; les tests de
présence par heartbeat sont **réécrits** pour la présence par WebSocket
(ouverture/fermeture), avec le même sens : un joueur déconnecté apparaît
déconnecté, puis libère sa place selon les mêmes délais.

### 5.2 Protocole WebSocket

Messages JSON, un format pour tous les transports *[choix]* :

- client → serveur : `{ id, command, ...payload }` (les commandes actuelles :
  `join`, `leave`, `ready`, `start`, `action`, `takeHost`, …, avec `revision`) ;
- serveur → client : `{ re: id, ok, error? }` (accusé) et
  `{ snapshot: RoomView, serial }` (poussé à chaque changement).

Le serveur pousse un instantané **propre à chaque joueur** (projection privée)
à chaque changement : plus de long-poll ni de heartbeat applicatif. La présence
vient de l'ouverture/fermeture du WebSocket ; les pings utilisent la
réponse automatique de Cloudflare (sans réveiller l'objet).

### 5.3 En ligne : Worker + Durable Objects

- **Un seul Worker** sur `rami.<domaine>` *[choix du sous-domaine : à confirmer
  par Youcef]* :
  - sert l'export statique du site (assets statiques du Worker, gratuit) ;
  - `POST /api/session` : délivre un jeton ;
  - `GET /ws/lobby` → DO **Lobby** (singleton) : liste des tables publiques,
    création de salon ;
  - `GET /ws/room/:id` → DO **Room** (un par salon) : `RoomCore` + stockage
    SQLite du DO + WebSockets en hibernation.
- **Lobby ↔ Room** *[choix]* : le DO Lobby tient l'index des salons (id, nom —
  privés compris —, résumé `RoomSummary`) et la table `identité → salon`.
  Il impose « une table à la fois par joueur », résout un `join` par **nom**,
  et dit à un client rechargé dans quel salon il était. Chaque DO Room envoie
  son résumé (nombre, statut, spectateurs) au Lobby à chaque changement.
  Côté client : un WebSocket vers le Lobby tant qu'on parcourt les tables, puis
  un WebSocket vers le salon une fois dedans (le Lobby est alors fermé ;
  `tables` vaut `[]`). `OnlineSnapshot` garde sa forme : `OnlineLobby` ne voit
  pas la différence.
- **Version du protocole** *[choix]* : chaque connexion annonce
  `protocolVersion` ; en cas d'écart, le serveur (ou l'hôte LAN) répond
  « Mets à jour l'application » avec le lien de téléchargement. Les APK
  installés à la main ne se mettent pas à jour seuls : ce garde-fou existe dès
  la v1.
- **Sessions** *[choix]* : jeton signé HMAC-SHA256 (secret du Worker)
  contenant `playerId`, nom, expiration — vérifiable par n'importe quel DO sans
  base de sessions. Conservé dans `localStorage` dans l'app (survit à un
  redémarrage), `sessionStorage` sur le web comme aujourd'hui.
- **Mots de passe de salon** *[choix]* : PBKDF2-SHA256 via WebCrypto (sel 128
  bits, ≥100 000 itérations), comparaison à temps constant — disponible à la
  fois dans Workers et dans la WebView (LAN).
- **Origine / CORS** : autoriser `https://rami.<domaine>`, `https://localhost`
  (Capacitor Android) et `capacitor://localhost` (iOS) ; refuser le reste à
  l'ouverture du WebSocket.
- **Nettoyage** : alarme du DO Room → suppression après 24 h d'inactivité
  (comme `MULTIPLAYER_RETENTION_MINUTES` aujourd'hui).
- **Quotas** : quand Cloudflare refuse (quota dépassé), le client affiche
  « Serveur saturé, réessaie plus tard ». Limites de taille de message (16 Kio)
  et de fréquence conservées dans le DO.
- **Déploiement** : `wrangler deploy`, configuration dans `wrangler.toml`, DNS
  sur le domaine Cloudflare existant. Développement local : `wrangler dev`.

### 5.4 Sans internet : téléphone hôte

- **Créer** : l'hôte choisit « Partie sans internet » → l'app démarre
  `RoomCore` dans sa WebView et le plugin natif `LanSocket` ouvre un serveur
  WebSocket sur un port fixe *[choix : 4821, repli sur un port libre]*.
- **Rejoindre** : l'hôte affiche un **QR code** `dzrami://lan?h=IP&p=port&c=code`
  et le même texte en clair (« 192.168.43.1 : 4821 — code 7KQ2 ») pour une
  saisie manuelle. Les invités scannent ou tapent.
- **Plugin `LanSocket`** (Capacitor, à écrire) :
  - Android (Kotlin) : serveur et client WebSocket (bibliothèque
    `org.java-websocket`), adresse IP Wi-Fi/partage de connexion ;
  - iOS (Swift, phase iOS) : `Network.framework` (`NWListener` / `NWConnection`
    avec WebSocket), clé `NSLocalNetworkUsageDescription`.
  - Les invités utilisent aussi le **client natif** du plugin *[choix]* : la
    WebView (`https://localhost`) bloquerait un `ws://` en clair (contenu mixte).
- **Sécurité LAN** : le code à 4 caractères du QR sert de mot de passe du salon ;
  l'hôte émet des jetons en mémoire. L'hôte voit l'état complet (il détient le
  moteur) : accepté et documenté, comme pour tout jeu en réseau local sans
  serveur tiers.
- **Fin** : l'hôte quitte ou perd le Wi-Fi → les invités voient « L'hôte a
  quitté la partie ». Un invité déconnecté peut revenir avec son jeton.
- **Écran actif** : l'hôte garde l'écran allumé (déjà le cas) ; si l'app passe en
  arrière-plan, Android peut couper le serveur → message d'avertissement
  « Garde l'application ouverte pendant la partie ».

### 5.5 Client : `RoomConnection`

Remplacer `onlineRequest` + `watchLoop` par une interface :

```ts
interface RoomConnection {
  send(command: string, payload?: object): Promise<Reply>;
  onSnapshot(cb: (s: OnlineSnapshot) => void): () => void;
  onStatus(cb: (s: 'connecting'|'open'|'closed'|'saturated') => void): () => void;
  close(): void;
}
```

Implémentations : `CloudConnection`, `LanConnection`. `useOnlineConnection` et
les écrans en ligne consomment l'interface ; leur rendu ne change pas.
Reconnexion automatique avec back-off (1 s → 10 s).

### 5.6 Ce qui est retiré

- Routes Next.js `/api/multiplayer`, `/api/multiplayer/events`, `/api/health`,
  le stockage fichier, `pg`/`drizzle` *[choix]*. Le site web devient lui aussi
  un **export statique** (même build que l'app), servi par le Worker.
- Les scripts navigateur `scripts/test-online-*.cjs` sont adaptés ou remplacés
  par des tests sur `wrangler dev`.

## 6. Applications mobiles

### Android
- Compiler l'APK (JDK 17 + Android SDK 35) avec `--api-base https://rami.<domaine>`.
- **Distribution gratuite** *[choix]* : APK signé publié en **GitHub Releases**
  (gratuit, sans limite gênante de taille), avec une page
  `rami.<domaine>/android` qui pointe vers la dernière version. Les fichiers
  statiques d'un Worker sont limités à 25 Mio, trop juste pour un APK avec
  scanner de QR. Si le dépôt `DZ-rami` est privé, les APK vont dans un petit
  dépôt public dédié aux versions.
- **Décidé par Youcef (28/11)** : on commence par l'APK Android téléchargé et
  installé **sans Google Play**. Google Play (25 $) et iOS (Mac + 99 $/an)
  sont reportés ; l'app reste prête pour Play (signature, `versionCode`).
- Permissions ajoutées pour le LAN : `ACCESS_WIFI_STATE` ; caméra pour le QR
  (plugin de scan gratuit, ex. `@capacitor-mlkit/barcode-scanning`).

### iOS (phase ultérieure)
- `npx cap add ios`, plugin `LanSocket` côté Swift, autorisation réseau local.
- ⚠️ **Coûts et matériel imposés par Apple** : un **Mac** (ou un runner macOS de
  GitHub Actions) pour compiler ; **App Store et TestFlight exigent le compte
  Apple Developer à 99 $/an**. Gratuitement, on ne peut installer l'app que sur
  ses propres appareils, pour 7 jours, depuis Xcode. Donc iOS « public » n'est
  pas gratuit — décision à prendre au moment de cette phase.

## 7. Découpage et ordre

1. **Cœur de salon** : extraire `RoomCore`, porter les tests en ligne (tous verts).
2. **Protocole + `RoomConnection`** côté client, branché d'abord sur un
   adaptateur de test en mémoire.
3. **Cloudflare** : Worker, DO Lobby/Room, sessions signées, CORS/origines,
   site statique, `wrangler dev` puis déploiement sur le domaine.
4. **Android en ligne** : APK pointant vers le Worker, essai sur 2 téléphones
   (Wi-Fi et 4G).
5. **Sans internet** : plugin `LanSocket` Android, hôte + QR + saisie manuelle,
   essai sur partage de connexion sans données.
6. **iOS** (plus tard) puis **Bluetooth Nearby** (plus tard).

Chaque étape est livrable seule ; les étapes 1–4 donnent déjà un multijoueur
internet complet.

## 8. Vérification

- Tous les tests existants (moteur, IA, équipes, UI, en ligne portés sur
  `RoomCore`) passent ; typecheck et lint propres.
- Tests du DO avec `@cloudflare/vitest-pool-workers` (gratuit, local).
- Test de bout en bout : 4 clients WebSocket simulés jouent une manche complète
  contre `wrangler dev`, intégrité du paquet de 108 cartes vérifiée à chaque état.
- Essais réels : 2+ téléphones Android, en Wi-Fi, en 4G, et en partage de
  connexion sans données.

## 9. Laissé au constructeur

- Noms exacts des fichiers et des commandes du protocole (en gardant les
  commandes actuelles comme base).
- Choix de la bibliothèque de QR code (génération et scan), tant qu'elle est
  gratuite et maintenue.
- Paramètres de back-off, taille exacte des limites de fréquence.
