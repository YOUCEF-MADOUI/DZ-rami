# Multijoueur en ligne — DZ-rami

Le bouton **Multijoueur** de l'accueil ouvre `OnlineLobby` : créer une table
(publique ou privée), la rejoindre par la liste, par son code ou par son nom,
ou la suivre en spectateur. « Mode local existant » garde le multijoueur sur un
seul appareil. Solo et 2 contre 2 contre IA ne touchent jamais au réseau.

L'historique des corrections successives (cookies, long-poll, aperçus) est dans
l'historique git ; ce document décrit l'état actuel.

## Architecture

```
App / site (React)                     Cloudflare (plan gratuit)
  OnlineLobby / OnlineGameScreen        Worker dz-rami (worker/)
  useOnlineConnection                     ├─ sert le site statique (out/)
  OnlineChannel  ── wss://…/ws ─────────► └─ /ws → Durable Object RamiServer
                                               OnlineHub → OnlineService
                                               stockage SQLite du DO
```

| Fichier | Rôle |
|---|---|
| `src/game/online/server.ts` | `OnlineService` : sessions, tables, sièges, spectateurs, remplacement, révisions, actions de jeu via le moteur. Aucune dépendance Node. |
| `src/game/online/store.ts` | Forme de l'état, `OnlinePersistence`, `diffStore` (écriture des seules entrées modifiées), `MemoryPersistence`. |
| `src/game/online/platform.ts` | Aléa (`crypto.getRandomValues`), sha256 et scrypt en pur JavaScript (`@noble/hashes`). |
| `src/game/online/wire.ts` | Messages WebSocket, `PROTOCOL_VERSION`, limites. |
| `src/game/online/hub.ts` | `OnlineHub` : messages → `OnlineService`, instantané privé poussé à chaque connexion. |
| `src/game/online/channel.ts` | `OnlineChannel` (client) : poignée de main, reconnexion, requêtes, instantanés. |
| `src/game/online/client.ts` | Jeton et identité de l'appareil, `onlineRequest()`, textes d'erreur. |
| `src/game/hooks/useOnlineConnection.ts` | Ouvre le canal pour les écrans en ligne et traduit son état en texte. |
| `worker/` | Worker, Durable Object, persistance SQLite, tests dans workerd. |

## Protocole

1. Le client ouvre `wss://<serveur>/ws` et envoie
   `{ t: "hello", v: PROTOCOL_VERSION, token?, identity? }`.
2. Le serveur répond `{ t: "welcome", token, snapshot }` (nouvelle session si le
   jeton est absent ou expiré). Le client garde le jeton.
3. Commandes : `{ t: "req", id, body }`, où `body` est une commande (`create`,
   `join`, `watch`, `ready`, `start`, `action`, `leave`, `close`, `setOptions`,
   `replace`, `claimHost`, `stopWatching`, `heartbeat`, et depuis la 1.6.0
   `moveSeat`, `shuffleSeats`, `readyNext`, `replaceAbsent`, `voteAbsent`). Réponse
   `{ t: "res", id, ok: true, snapshot, message }` ou
   `{ t: "res", id, ok: false, status, code, error }`.
4. Après chaque changement, chaque connexion reçoit `{ t: "snap", snapshot }`,
   **sa propre** vue.
5. Erreurs fatales `{ t: "fatal", code }` : `update_required` (« Mets à jour
   l'application. », fermeture 4001), `unauthorized`, `too_large`,
   `bad_message`.

`PROTOCOL_VERSION` vaut 2 depuis la 1.6.0 (les clients 1.5.x ne savent pas
appuyer sur « Prêt » entre deux manches : ils reçoivent `update_required`).

Le client envoie un `heartbeat` toutes les 5 s : c'est la preuve de présence,
et sa réponse rafraîchit les indicateurs « connecté ».

## Garanties

- **Mains privées** : chaque joueur ne reçoit que sa main, son brouillon et les
  informations publiques. Les actions possibles ne sont calculées que pour le
  joueur qui reçoit la vue. Un spectateur ne reçoit jamais de main.
- **Identité** : elle vient toujours de la session (jeton opaque de 256 bits,
  stocké côté serveur sous son sha256). Un `playerId`, un `viewerId` ou un siège
  envoyés par le client sont ignorés.
- **Aucune action en double** : le `requestId` d'une commande sert d'`id` de
  message. Après une coupure, le client renvoie la même requête avec le même
  identifiant ; le serveur la reconnaît (« Action déjà reçue. »). Les révisions
  optimistes refusent une action fondée sur une vue périmée (409).
- **Intégrité** : chaque action passe par le moteur et par l'audit des 108
  cartes avant d'être enregistrée.
- **Mots de passe** de table privée : scrypt (sel de 128 bits), comparaison à
  temps constant, jamais renvoyés.
- **Limites** : messages de 16 Kio maximum, 4 connexions par jeton, limites de
  fréquence par session, 5 000 sessions au plus.
- **Origines** autorisées pour le WebSocket : `https://${PUBLIC_HOST}`,
  `https://localhost` (app Android), `capacitor://localhost` (iOS, plus tard),
  et `DEV_ORIGINS` en développement.

## Sessions, absences, départs

- Le jeton et l'identité de l'appareil sont dans `localStorage` : **un
  appareil (ou un navigateur) = un joueur**. Ils survivent à la fermeture de
  l'app.
- Le siège est lié à l'**identité** de l'appareil : même si la session est
  perdue, rejoindre la même table depuis le même appareil rend le siège, la
  main et ses cartes. Personne ne peut prendre le siège d'un autre avec son nom.
- Coupure réseau (4G qui coupe) : le client se reconnecte seul (1 s, 2 s, 4 s…
  jusqu'à 10 s) et retrouve l'état courant.
- Après environ 15 s sans signe de vie, un joueur apparaît absent. Sa main et
  son tour restent en place : pas de bot, pas de saut de tour.
- En salle d'attente, « Quitter » libère le siège ; si l'hôte part, le rôle
  passe à un autre membre. Après 30 s d'absence de l'hôte, un membre peut
  reprendre le rôle.
- Pendant une partie, « Quitter » réserve le siège à son propriétaire, sauf si
  l'option **remplacement** de la table est active : un spectateur peut alors
  prendre le siège et la même main.
- 1.6.0 — **joueur absent** : quand son délai (0 à 5 min, choisi à la
  création) arrive à zéro, rien ne se passe seul. Selon le réglage
  « Remplacement d'un joueur absent » : **par l'hôte** (bouton « Remplacer »),
  ou **par vote** (tous les joueurs présents, sauf l'absent, doivent voter ;
  le vote est recalculé en direct, un votant qui part ne compte plus, un seul
  joueur restant décide seul). Si l'absent est l'hôte, les autres votent.
  Ensuite un robot joue la place ; un spectateur peut la prendre si le
  remplacement est permis. S'il rejoue avant la décision, le délai et les
  votes repartent de zéro.
- 1.6.0 — **entre deux manches** : la suivante démarre quand chaque joueur a
  appuyé sur « Prêt » (`readyNext`). Robots, joueurs partis et places
  remplacées comptent comme prêts. Le délai d'absence court aussi pendant
  cette attente pour ceux qui ne sont pas prêts. Une faute signalée après le
  rami compte dans la manche terminée ; si un total atteint le score cible,
  la partie se termine au lieu d'une nouvelle manche.
- 1.6.0 — **salle d'attente** : `moveSeat` (une place libre, avant le début),
  `shuffleSeats` (hôte, avant le début ; les robots reçoivent `bot:<place>`).
- Une table vide disparaît ; une salle d'attente sans personne de connecté
  disparaît après 90 s ; une partie expire après 24 h sans activité.

## Joueurs, amis et invitations (depuis la 1.7.0)

- **Pseudo** demandé au premier lancement : 3 à 20 caractères, unique (sans
  tenir compte des majuscules ni des accents), ne commence pas par « robot ».
  Modifiable dans Paramètres → Profil. Le pseudo remplace le nom saisi pour les
  tables en ligne.
- Le bouton **« Amis et joueurs en ligne »** (menu principal) ouvre le volet
  joueurs (1.8.0, voir plus bas). Une demande d'ami doit être acceptée ; deux demandes
  croisées deviennent amis directement (20 demandes par jour au plus).
- **Invitations** : il faut être assis à une table en salle d'attente avec une
  place libre. Une invitation dure 5 minutes ; la même personne au plus une fois
  toutes les 2 minutes, 10 invitations par minute. Un joueur en partie (🔴) n'est
  pas invitable ; « Accepter les invitations » se coupe dans le profil. Accepter
  ouvre la table, même privée, pendant 5 minutes.
- Profils : une ligne par profil dans le stockage du Durable Object
  (`profile:<id>`), identité gardée sous forme de hachage, profils inactifs
  supprimés après 180 jours.

### Volet joueurs, indicatif, chat (depuis la 1.8.0)

- **Nom#indicatif** : à la création, le nom (3 à 20 caractères) va avec un
  indicatif de 4 chiffres (0001 à 9999) proposé par le serveur (🎲 pour en tirer
  un autre). C'est le couple nom#indicatif qui est unique ; les profils créés
  avant la 1.8.0 ont reçu un indicatif libre automatiquement.
- **Avatar** : 12 avatars dessinés au choix, ou une **photo** prise avec la
  caméra ou choisie dans la galerie, recadrée en 128×128 (WebP, ou JPEG) et
  limitée à 24 000 caractères. La photo n'est visible que des amis ; les autres
  voient l'avatar.
- **Volet joueurs** sur le menu, l'écran local, les paramètres et le salon en
  ligne (jamais en partie). Replié : une pastille avec mon avatar, le nombre
  d'amis en ligne (vert) et d'inconnus en ligne (jaune), les messages non lus.
  Ouvert (colonne à droite sur grand écran, plein écran sur téléphone) : liste
  (amis d'abord, section repliable, puis joueurs en ligne avec « + »), messages,
  ajout par nom#indicatif et demandes reçues/envoyées. Le menu ⋯ d'un joueur :
  écrire, inviter, retirer l'ami, signaler, bloquer.
- **Chat** ouvert à tous (amis et joueurs en ligne) : 500 caractères, 10
  messages par minute, 50 non lus au plus par expéditeur. Un message est
  **supprimé du serveur dès qu'il est lu** (ou après 7 jours) ; l'appli garde
  le fil en mémoire jusqu'à sa fermeture, rien dans le stockage local.
  L'expéditeur voit « Lu ». Les grossièretés courantes (français, darija,
  anglais) sont remplacées par `***`.
- **Protection** : bloquer retire l'amitié et les demandes, efface les messages
  entre les deux et empêche messages et invitations. Un signalement est gardé
  30 jours ; trois personnes différentes en 24 h coupent pour 24 h les messages
  de ce joueur vers les inconnus.
- **Tables** : assis à une table pas commencée avec une place libre, le salon
  liste les amis en ligne puis les inconnus invitables (« Inviter »). La fenêtre
  d'invitation montre nom#indicatif, le mode, les places et toutes les règles
  avant « Rejoindre ». En partie, un « + » à droite du nom d'un adversaire
  humain qui n'est pas encore ami envoie une demande.

### Notifications quand l'application est fermée (amis seulement)

Sans clés, tout fonctionne sauf les notifications (le bouton n'apparaît pas).
Gratuit : Web Push et Firebase Cloud Messaging ne coûtent rien.

**Site (Web Push)** — une seule fois :

1. `npm run push:keys` (dans `extracted`) : crée la paire VAPID, envoie la clé
   privée directement à `wrangler secret put VAPID_PRIVATE_KEY` (elle ne
   s'affiche pas) et écrit la clé publique dans `worker/wrangler.jsonc`.
2. `npm run build && npm run worker:deploy`.

**APK (Firebase Cloud Messaging)** — par le propriétaire :

1. Créer un projet sur console.firebase.google.com (gratuit), ajouter une
   application Android `dz.rami.app`, télécharger `google-services.json` et le
   poser dans `android/app/`. Sans ce fichier, l'APK n'affiche pas le bouton de
   notifications (le plugin ferait planter l'application).
2. Paramètres du projet → Comptes de service → « Générer une nouvelle clé
   privée » (fichier JSON). L'envoyer au Worker sans l'afficher :
   `Get-Content chemin\vers\cle.json -Raw | npx wrangler secret put FCM_SERVICE_ACCOUNT`
   (depuis `extracted/worker`), puis supprimer le fichier.
3. Recompiler l'APK (`npm run android:sync -- --api-base …` affiche
   « google-services.json trouvé »).

## Quotas et saturation

Le Durable Object écrit une ligne par entrée modifiée (table, session,
compteur). Si Cloudflare refuse la connexion (quota du jour atteint) ou ferme
avec 1013/4290, l'écran affiche « Serveur saturé, réessaie plus tard. ». Hors
réseau, il affiche « Reconnexion… ». Détails et chiffres :
`docs/deploiement-cloudflare.md`.

## Tests

| Commande | Ce qui est couvert |
|---|---|
| `npm test` | Règles du service (`online-tests`, `online-rules-tests`, `online-seat-tests`, ces deux derniers via le hub), formulaire, hub, canal client, persistance, crypto. |
| `npm run build && npm run worker:test` | Le Worker dans le vrai runtime : site statique, origines, partie à deux, rechargement après éviction du Durable Object. |
| `npm run worker:dev` | Essai manuel : site + `/ws` sur `http://localhost:8787` (second joueur sur `http://127.0.0.1:8787`). |
