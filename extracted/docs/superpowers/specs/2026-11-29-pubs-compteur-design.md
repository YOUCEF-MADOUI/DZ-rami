# Emplacements de pub, compteur et internet obligatoire — conception

Date : 2026-11-29 · Statut : à valider

## Pourquoi

Le but est de financer DZ-rami par la publicité, sans dépenser avant de savoir
si c'est rentable.

- **AdMob** ne sert presque pas de vraies pubs à une app qui n'est publiée sur
  aucune boutique reconnue. Il faut donc publier sur Google Play (25 $, à payer
  une fois).
- On commence par **compter les pubs qui auraient été affichées**.
- Le propriétaire paie les 25 $ et active AdMob quand les chiffres le
  justifient.
- Le site (navigateur) passera à **AdSense**, qui est gratuit.

## Objectifs

1. **Emplacements de pub visibles dès maintenant**, remplis par une promo
   maison (choix A) :
   - **Bandeau** de 50 px en bas de l'écran, **en portrait uniquement**, sur
     tous les écrans de l'app et du site.
   - **Écran plein écran** (« interstitiel ») :
     - au lancement d'une partie, juste avant la donne de la 1ʳᵉ manche ;
     - à chaque passage à la manche suivante ;
     - jamais en fin de partie.
2. **Compteur côté serveur** des pubs qui auraient été affichées, ventilé :
   - par jour (UTC) ;
   - par plateforme : `android` ou `web` ;
   - par format : `banner` ou `interstitial`.
3. **Page `/stats`** :
   - les compteurs ;
   - une estimation de revenus selon un prix aux 1000 pubs (eCPM) ajustable ;
   - le nombre de jours pour rembourser les 25 $.
4. **Internet obligatoire** pour tous les modes (solo, 2 contre 2, plusieurs sur
   un appareil, en ligne). Sans connexion au serveur, on ne lance pas de partie
   et on ne passe pas à la manche suivante.
5. **Un interrupteur unique** (`NEXT_PUBLIC_ADS` = `house` | `admob` | `adsense`)
   pour brancher plus tard les vraies régies, sans retoucher l'interface.
6. **Détecteur de bloqueur de pub**, en deux temps (décision du propriétaire) :
   - **maintenant** (`house`) : il détecte et compte, **sans bloquer**, et
     `/stats` montre la part de joueurs avec un bloqueur ;
   - **à l'activation** (`admob` / `adsense`) : il bloque le jeu avec le message
     « Un bloqueur de publicité empêche le jeu de fonctionner. Désactive-le
     pour DZ-rami, puis appuie sur Réessayer. ».

7. **Effets sonores**, dans la même version 1.2.0 :

| Moment | Quand il sonne |
|---|---|
| Distribution | au début de la donne de chaque manche |
| Tirage | chaque carte prise à la pioche ou à la défausse, par n'importe quel joueur (plus doux pour l'IA et les autres) |
| Défausse | chaque carte défaussée, par n'importe quel joueur (plus doux pour l'IA et les autres) |
| C'est ton tour | quand ton tour commence ; en mode même appareil, quand l'appareil passe au joueur suivant |
| Nouvelle manche | à l'ouverture de chaque manche, après l'écran « Publicité » |
| Victoire | quand tu gagnes la manche ou la partie (ou ton équipe en 2 contre 2) ; rien quand un autre gagne |

- **Source** : packs Kenney sous licence CC0 (Casino Audio, Interface Sounds,
  Music Jingles), récupérés sur OpenGameArt. La licence est copiée avec les
  sons dans `public/sounds/LICENSE-Kenney.txt`.
- **Choix des sons** (faits par le propriétaire sur la page d'écoute :
  `D1 · T1 · F2 · C5 · M1 · V3`), déjà copiés dans `public/sounds/`, 88 Ko
  au total :

  | Fichier | Moment | Son Kenney d'origine |
  |---|---|---|
  | `deal.ogg` | Distribution | Casino Audio `card-shuffle` |
  | `draw.ogg` | Tirage | Casino Audio `card-slide-1` |
  | `discard.ogg` | Défausse | Casino Audio `card-place-2` |
  | `turn.ogg` | C'est ton tour | Interface Sounds `bong_001` |
  | `round.ogg` | Nouvelle manche | Music Jingles `jingles_STEEL00` |
  | `victory.ogg` | Victoire | Music Jingles `jingles_PIZZA06` |
- **Format** : OGG Vorbis (lu par Android et Chrome). Une version MP3 de
  secours pour Safari peut venir plus tard si le site doit marcher sur iPhone.
- **Lecture** : un petit module `src/game/audio/`.
  - Les sons sont préchargés et joués avec l'API Web Audio.
  - Il se débloque au premier appui du joueur (règle des navigateurs).
  - Il est silencieux pendant l'écran « Publicité ».
- **Déclenchement par différence d'état** (local et en ligne) : on compare
  l'état précédent au nouveau (nombre de cartes de chaque joueur, défausse,
  joueur actif, phase, numéro de manche). Le moteur du jeu n'est pas modifié.
- **Bouton « Son activé / coupé »** dans les paramètres, gardé dans
  `localStorage`. Il est activé par défaut.

8. **Écran de jeu : barre du haut et vrai mode paysage**, en local comme en
   ligne.

**Problème constaté.** Sur un téléphone en paysage (environ 780×340 utiles),
l'écran de jeu empile verticalement, dans cet ordre :
- la table ;
- la défausse (80 à 140 px) ;
- les boutons d'action ;
- la barre de tri ;
- la main ;
- la barre d'infos ;
- le résumé du joueur.

Les blocs fixes prennent toute la hauteur, et la table (`flex-1`) tombe à
0 px : on ne voit plus ni les adversaires ni les combinaisons posées
(reproduit à 780×340 et sur la capture du propriétaire).

**Partout (portrait et paysage) : une seule barre en haut.**
- Elle fusionne la barre d'infos et le résumé du joueur, sur une ligne :
  `← Menu` à gauche, `📊` à droite, et au centre « VIERGE · SUITE · TOTAL ·
  Manche N · Pioche N · Ouvert / Non ouvert · Score ».
- Elle fait 28 px environ, avec des textes courts. Ce qui ne tient pas passe
  dans `📊`.
- En portrait, le bas de l'écran est ainsi libre pour le bandeau publicitaire
  de 50 px.

**Paysage sur téléphone** (`orientation: landscape` et hauteur ≤ 500 px) :
nouvelle grille. Les tablettes et les ordinateurs gardent la disposition
actuelle.

```
┌ ← Menu │ VIERGE 91 · SUITE 91 · TOTAL 0 · M1 · Pioche 51 · Non ouvert · 0 │ 📊 ┐ 28 px
├──────────────────────────────────────────────┬─────────────────┤
│ Karim 14 🂠   Yacine 14 🂠   Amine 14 🂠      │  🂠 51   [2♦]    │
│                                              │  Pioche Défausse│
│        TABLE : combinaisons posées           │  [📥 Piocher]   │
│                                              │  [✋ CHOP]      │
├──────────────────────────────────────────────┴─────────────────┤
│ ⇅ │ K♥ K♣ Q♠ J♠ J♦ 10♠ 10♣ 9♥ 9♦ 7♠ 6♠ 6♦ 5♣   (main)              │ ~100 px
└────────────────────────────────────────────────────────────────┘
```

- **Colonne de droite** (environ 150 px, sous le pouce droit) :
  - la pioche, la défausse et la base, empilées ;
  - les boutons d'action (Piocher / Défausser, CHOP, Poser, Valider
    l'ouverture…), en colonne et défilants s'ils sont nombreux.
- **Adversaires** : une bande compacte (nom, nombre de cartes, ✓ ouvert,
  bouton zoom) au lieu des éventails de dos de cartes, qui coûtent trop de
  hauteur.
- **Table** : elle prend tout l'espace restant. `FittedTable` y réduit les
  combinaisons comme aujourd'hui.
- **Main** : une rangée de cartes réduites (environ 46×68 px) ; la carte
  choisie se soulève.
  - Le tri (Couleur / Valeur / Manuel) tient dans un seul bouton `⇅` à
    gauche de la main : un appui passe au tri suivant.
  - Le libellé « N combinaisons détectées » va dans la barre du haut.
- **Écrans par-dessus le jeu** (« Passe l'appareil », fin de manche, zooms,
  pub) : inchangés, ils couvrent tout l'écran.
- **Résultat attendu** : à 780×340, 800×360 et 915×412, on voit en même temps
  les adversaires, la table, la défausse, les actions et toute la main, sans
  défilement de la page.

## Hors périmètre (pour plus tard)

- Le SDK AdMob, AdSense et le consentement RGPD (UMP) : à faire au moment
  d'activer les vraies pubs.
- La publication sur Google Play.
- L'optimisation de capacité du serveur (un serveur par table, etc.).

## Ce qu'il ne faut pas casser

- **Le plan gratuit Cloudflare.**
  - Les compteurs sont regroupés côté client et envoyés **au plus toutes les
    5 minutes**, ou à la sortie de l'app.
  - Chaque envoi coûte **une seule écriture** côté serveur.
- **Les compteurs ne changent pas le `serial` du jeu.** Sinon, chaque envoi
  déclencherait une diffusion à tous les joueurs connectés.
- **Les règles du jeu ne bougent pas** : `OnlineService` reste tel quel pour le
  jeu.
- **Les politiques AdMob et AdSense**, pour plus tard :
  - l'interstitiel n'apparaît qu'à une pause naturelle (lancement, entre deux
    manches) ;
  - pas plus d'un par manche ;
  - rien n'incite à cliquer.

## Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| **1. Compteur dans le Durable Object existant**, via le WebSocket déjà ouvert (retenue) | Aucun service de plus. Gratuit. Même connexion que celle qui sert à vérifier internet. | Une écriture par envoi groupé. |
| 2. Workers Analytics Engine | Fait pour compter. | La lecture passe par une API qui demande un jeton secret dans le Worker. Plus de pièces. |
| 3. Google Analytics (événements) | Tableaux tout faits. | Ajoute un traceur tiers et du consentement à gérer dès maintenant. |

Le propriétaire a confié les choix techniques. L'approche 1 est retenue parce
qu'elle réutilise la connexion indispensable au point 4.

## Conception

### Côté client

- **`src/game/ads/`** :
  - **compteur local** :
    - accumule `{banner, interstitial}` par plateforme ;
    - persiste dans `localStorage` pour ne rien perdre si l'app est tuée ;
    - envoie via `OnlineChannel` : `{command: "ads", banner, interstitial,
      platform}` ;
    - remet à zéro **seulement après l'accusé de réception**.
  - **plateforme** : `android` si `window.Capacitor` est présent, sinon `web`.
- **Bandeau (`AdBanner`)** :
  - affiché si `matchMedia("(orientation: portrait)")` est vrai ;
  - sa hauteur (50 px + zone sûre du bas) est **réservée dans la mise en
    page**, il ne recouvre jamais la main ;
  - il compte **1 pub par minute** pleine passée visible au premier plan
    (`document.visibilityState === "visible"`), ce qui imite le
    rafraîchissement d'AdMob.
  - Promo maison :
    - dans l'app : « Joue en ligne avec tes amis — rami.livereon.com » ;
    - sur le site : « Télécharge l'app Android — rami.livereon.com/android ».
- **Interstitiel (`AdInterstitial`)** :
  - écran plein, étiqueté « Publicité » ;
  - bouton « Continuer » qui apparaît **après 5 s** ;
  - compte 1 pub à l'affichage.
  - **Local** (solo, 2 contre 2, même appareil) :
    - il s'affiche avant `startGame` et avant `newRound` ;
    - l'action ne part qu'à la fermeture ;
    - la reprise d'une partie sauvegardée en pleine manche n'en montre pas.
  - **En ligne** :
    - chaque appareil l'affiche quand **sa** vue passe à une nouvelle manche
      (numéro de manche qui augmente, y compris la 1ʳᵉ) ;
    - le jeu continue derrière : il n'y a pas de minuteur de tour, donc
      personne n'est pénalisé.
- **Internet obligatoire** :
  - un `OnlineChannel` est ouvert **dès l'accueil**, pour tous les modes ;
  - « Commencer », « Reprendre », « Manche suivante » et l'entrée dans le mode
    en ligne exigent le statut `open` ;
  - sinon, un écran « Connexion internet requise pour jouer » apparaît avec
    « Réessayer », et la partie en cours reste en attente ;
  - une coupure **pendant** une manche ne l'interrompt pas : le contrôle se
    fait aux passages de manche, qui sont aussi les moments de pub.

### Détecteur de bloqueur

- **Sonde** : un `fetch` en `mode: "no-cors"` vers
  `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js`
  (`cache: "no-store"`, délai maximal de 5 s).
  - Il est lancé au démarrage, puis au plus une fois par heure.
  - Un échec réseau sur la sonde **alors que** le canal de jeu est `open`
    compte comme un indice.
  - **Deux indices de suite** valent « bloqueur détecté ».
  - Si le canal n'est pas `open`, aucune conclusion n'est tirée (c'est une
    coupure, pas un bloqueur).
- **Comptage** :
  - le client ajoute `adblock: true | false` à son envoi `ads`, au plus une
    fois par jour et par appareil ;
  - le serveur compte les appareils avec et sans bloqueur par jour et par
    plateforme, dans la même ligne `ads:YYYY-MM-DD` ;
  - `/stats` affiche le pourcentage.
- **Mode `house`** : rien n'est montré au joueur.
- **Modes `admob` / `adsense`** (hors périmètre ici, préparé par
  l'interrupteur) :
  - dans l'app, on combinera la sonde et le code d'erreur AdMob (erreur
    réseau = bloqué ; pas de pub disponible = on laisse jouer) ;
  - sur le site, on activera le message officiel de récupération
    anti-bloqueur d'AdSense (« Confidentialité et messages »).
- **Confidentialité** : la sonde transmet l'adresse IP du joueur à Google. La
  page de confidentialité le dira quand les vraies pubs seront activées.

### Côté serveur

- **`OnlineHub`** traite `command: "ads"` comme `heartbeat` : hors règles, sans
  toucher au `serial`.
  - Il valide les entrées :
    - entiers entre 0 et 500 par envoi ;
    - plateforme connue ;
    - limite de débit par jeton : 1 envoi par minute.
  - Il appelle une interface `AdLedger.add(day, platform, counts)` passée au
    constructeur.
- **Worker** : `AdLedger` est implémentée avec `ctx.storage.kv`, clé
  `ads:YYYY-MM-DD` (une ligne par jour).
- **Nouvelle route `GET /api/stats`** (dans `run_worker_first`) :
  - renvoie les 90 derniers jours en JSON ;
  - est servie par le même Durable Object.

### Page `/stats`

- Page statique Next qui lit `/api/stats`.
- **Tableau** jour par jour : bandeaux et interstitiels, Android et web, plus le
  total sur 7 et 30 jours.
- **Estimation** : eCPM bandeau et eCPM interstitiel modifiables, gardés dans
  le navigateur.
  - Valeurs de départ, **présentées comme des hypothèses** : 0,20 $ et
    1,50 $ pour 1000.
  - Revenu estimé par jour et par mois, plus « jours pour rembourser 25 $ »,
    calculé sur la moyenne des 7 derniers jours.
- Page **non référencée et sans mot de passe** (choix de l'implémenteur, voir
  plus bas).

### Mise en production

- Nouveau déploiement du Worker et du site.
- APK **1.2.0** (`versionCode 3`), signé, puis nouvelle release GitHub.
- `PROTOCOL_VERSION` **ne change pas** : la commande `ads` est nouvelle, mais
  le reste du protocole est identique.

## Limites connues (dites au propriétaire)

- **L'APK 1.1.0 déjà publié** garde ses modes hors-ligne sans pub. On ne peut
  pas le corriger à distance. Il a très peu d'installations à ce jour.
- **Le détecteur de bloqueur n'est pas infaillible.**
  - Un bloqueur qui laisse passer la sonde passe inaperçu.
  - Une connexion instable peut fausser le résultat ; d'où la règle des deux
    échecs et le bouton « Réessayer ».
  - Une simple absence de pub (aucune pub disponible) ne bloquera jamais la
    partie.
- **Les compteurs mesurent des occasions d'affichage**, pas des pubs vraiment
  servies. Le taux de remplissage réel d'AdMob sera inférieur à 100 %.

## Laissé à l'implémenteur (choix faits ici, à vérifier en relisant)

- Les textes exacts de la promo maison, le style du bandeau et celui de
  l'interstitiel (charte existante : tapis vert, ambre).
- `/stats` public et non référencé : les chiffres ne sont pas sensibles. Une
  protection par clé peut venir plus tard.
- Les valeurs d'eCPM de départ (hypothèses, modifiables dans la page).
- La vérification des 0 px de débordement en portrait 412×915 et 360×640,
  bandeau compris, et en paysage 780×340, 800×360 et 915×412 (local, en ligne,
  2 à 5 joueurs, mode même appareil).

## Tests attendus

- Compteur local :
  - regroupement ;
  - persistance ;
  - remise à zéro seulement après accusé.
- Hub :
  - `ads` ne change pas le `serial` et ne diffuse rien ;
  - les entrées invalides sont refusées ;
  - la limite de débit s'applique.
- Worker : `ads:` est écrit et `/api/stats` relu (vitest du Worker).
- Détecteur :
  - deux échecs de sonde avec le canal `open` donnent « bloqueur » ;
  - un seul échec, ou un échec avec le canal fermé, ne donne rien ;
  - en mode `house`, rien n'est montré au joueur.
- Sons :
  - chaque transition d'état déclenche le bon son et un seul (tirage,
    défausse, tour, manche, victoire, distribution) ;
  - le bouton « Son coupé » rend tout silencieux et reste mémorisé ;
  - aucun son pendant l'écran « Publicité ».
- Interface :
  - interstitiel avant « Commencer » et « Manche suivante », pas à la reprise
    ni en fin de partie ;
  - « Continuer » apparaît après 5 s ;
  - écran « Connexion internet requise » quand le canal n'est pas `open` ;
  - bandeau seulement en portrait.
