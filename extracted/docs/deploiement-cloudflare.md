# Mettre DZ-rami en ligne sur Cloudflare (gratuit)

Ce guide met en ligne **le site** et **le multijoueur en ligne** sur ton
domaine, avec le plan gratuit de Cloudflare. Rien n'est payant : pas de carte
bancaire à ajouter, pas de R2, pas de KV payant. Le seul coût reste le domaine
que tu possèdes déjà.

Ce qui est déployé : un **Worker** `dz-rami` (dossier `worker/`) qui sert le
site statique (`out/`) et un **Durable Object** `RamiServer` qui fait tourner
les tables en ligne (WebSocket sur `/ws`).

## 0. Ce qu'il te faut

- Le compte Cloudflare où ton domaine est déjà géré (DNS chez Cloudflare).
- Node.js **22.12 ou plus** (wrangler l'exige), puis, une seule fois :

```bash
npm install                 # dépendances du jeu
npm --prefix worker install # dépendances du Worker (wrangler)
```

## 1. Se connecter à Cloudflare depuis le terminal

```bash
npm --prefix worker exec wrangler login
```

Une page s'ouvre dans le navigateur : accepte l'accès pour ton compte.
`npm --prefix worker exec wrangler whoami` doit ensuite afficher ton compte.

## 2. Choisir l'adresse du jeu

Prends un sous-domaine, par exemple `rami.ton-domaine.com`. Dans
`worker/wrangler.jsonc` :

```jsonc
"vars": {
  "PUBLIC_HOST": "rami.ton-domaine.com",
  "DEV_ORIGINS": ""
},
"routes": [
  { "pattern": "rami.ton-domaine.com", "custom_domain": true }
]
```

- `PUBLIC_HOST` : seule origine web autorisée à ouvrir le WebSocket (en plus de
  l'app Android, déjà autorisée). Ouvrir le jeu depuis une autre adresse (par
  exemple `*.workers.dev`) laisse le mode en ligne en « Reconnexion… » : utilise
  toujours l'adresse de `PUBLIC_HOST`.
- `custom_domain: true` : Cloudflare crée lui-même l'enregistrement DNS et le
  certificat HTTPS. Le sous-domaine **ne doit pas** déjà exister dans tes DNS.
- Laisse `DEV_ORIGINS` vide en production.

## 3. Construire et déployer

```bash
npm run build          # export statique du site dans out/
npm run worker:deploy  # envoie le Worker, le Durable Object et out/
```

La première fois, Cloudflare peut te demander de choisir un sous-domaine
`*.workers.dev` : accepte, c'est gratuit.

## 4. Vérifier

```bash
curl https://rami.ton-domaine.com/healthz   # doit répondre : ok
curl https://rami.ton-domaine.com/api/stats # pubs et joueurs (JSON)
```

La page **`/stats`** (non référencée) affiche les pubs qui auraient été
affichées, jour par jour, et le revenu estimé selon un prix pour 1000 pubs que
tu ajustes dans la page.

Depuis la 1.5.0, l'app et le site envoient une fois par jour un
`POST /api/hello` avec un identifiant d'appareil anonyme (aléatoire, rien
d'autre) ; le pays vient de l'en-tête Cloudflare. `/stats` en tire les joueurs
uniques du jour, de la semaine et du mois, les joueurs en ligne et les pays.
Les visites de plus de 31 jours sont effacées. `/api/hello` doit rester dans
`run_worker_first` de `wrangler.jsonc`.

Ouvre ensuite `https://rami.ton-domaine.com` dans deux navigateurs (ou un
navigateur et une fenêtre privée) → **Multijoueur** : l'en-tête doit afficher
« Connecté en temps réel ». Crée une table d'un côté, rejoins-la de l'autre.

### Liste des joueurs inscrits (1.8.2)

`/stats` affiche aussi le pseudo, le pays et la plateforme (APK ou web) de
chaque joueur, derrière un mot de passe de 12 caractères au moins. Dans
`worker/`, tape-le toi-même :

```bash
npx wrangler secret put STATS_PASSWORD
```

Sans ce secret, la liste reste fermée. `/api/stats/players` doit rester dans
`run_worker_first`. Cinq essais par minute et par adresse au maximum.

## 5. Brancher l'app Android sur ce serveur

```bash
npm run android:sync -- --api-base https://rami.ton-domaine.com
```

Voir `docs/android.md` pour compiler et signer l'APK.

## 6. Mettre à jour

Après chaque changement : `npm run build && npm run worker:deploy`. Les tables
et les parties en cours sont conservées (elles vivent dans le stockage du
Durable Object, pas dans le code).

Si tu changes le protocole réseau (`PROTOCOL_VERSION` dans
`src/game/online/wire.ts`), les anciens APK affichent « Mets à jour
l'application. » : publie le nouvel APK en même temps.

## Voix en ligne : relais TURN Cloudflare (une seule fois)

La voix passe d'un téléphone à l'autre directement quand c'est possible. Sinon
(fréquent en 4G), elle passe par le relais TURN de Cloudflare Realtime :
gratuit jusqu'à 1 000 Go par mois, avec son propre quota (il ne touche pas
au forfait Workers).

1. Tableau de bord Cloudflare → **Realtime** → **TURN** → créer une clé.
2. Note l'**ID de la clé** et son **jeton d'API** (affiché une seule fois).
3. Dans `worker/`, tape toi-même :

   ```bash
   npx wrangler secret put TURN_KEY_ID
   npx wrangler secret put TURN_KEY_API_TOKEN
   ```

Sans ces secrets, `/api/turn` ne renvoie que le STUN : la voix marche
seulement quand les deux téléphones peuvent se joindre directement.

`GET /api/turn` (en-tête `Authorization: Bearer <session>`) n'est accordé qu'à
un joueur assis à une table en ligne démarrée ; les identifiants durent 1 h.

## 7. Surveiller les quotas gratuits

Tableau de bord Cloudflare → **Workers & Pages** → `dz-rami` → **Metrics**.
Limites du plan gratuit (par jour) :

| Ressource | Limite gratuite |
|---|---|
| Requêtes Worker / Durable Object | 100 000 |
| Durée Durable Object | 13 000 Go-s |
| Lignes écrites (stockage) | 100 000 |
| Stockage | 5 Go |

Ordre de grandeur : chaque action écrit 3 lignes (la table, ta session, un
compteur) et chaque table active 3 lignes de plus par minute, soit environ
30 000 actions par jour, de l'ordre de **150 manches à 4 joueurs**. Un joueur
connecté envoie un signal de présence toutes les 5 s (environ 860 requêtes s'il
reste connecté toute la journée). C'est largement assez entre amis.

Depuis la 1.2.0, **toutes les parties** (solo comprise) gardent cette connexion
ouverte : internet est obligatoire pour jouer. Le compteur de pubs, lui, coûte
au plus **un envoi par appareil toutes les 5 minutes**, soit une écriture.

Si une limite est atteinte, les joueurs voient « Serveur saturé, réessaie plus
tard. » jusqu'au lendemain (remise à zéro à 00:00 UTC), et rien n'est facturé :
le plan gratuit refuse, il ne facture pas.

## Développement local

```bash
npm run build       # out/ doit exister
npm run worker:dev  # site + /ws sur http://localhost:8787
```

> Le script `worker:dev` passe `--local-upstream localhost:8787`, nécessaire depuis que le Worker est rattaché à
> `rami.livereon.com` : sans lui, `wrangler dev` réécrit les requêtes vers ce
> domaine et refuse le WebSocket local (403).

`worker/.dev.vars` autorise `http://localhost:3000`, `http://localhost:8787` et
`http://127.0.0.1:8787`. Pour jouer à deux sur le même PC, ouvre un onglet sur
`localhost:8787` et l'autre sur `127.0.0.1:8787` : chaque adresse garde sa
propre session.

Pour travailler l'interface avec le rechargement à chaud de Next.js :
`NEXT_PUBLIC_API_BASE=http://localhost:8787 npm run dev` (dans un second
terminal), puis ouvre `http://localhost:3000`.

Tests du Worker (dans le vrai runtime Cloudflare, en local) :
`npm run build && npm run worker:test`.
