# DZ-rami 1.4.0 — nouvel aspect de l'écran de jeu et voix en ligne

Date : 2026-12-02 · Statut : à valider

## Règle absolue : aucune règle du jeu ne change

Cette version ne modifie **que l'aspect visuel** et ajoute la voix entre
joueurs en ligne.

**Interdit de modifier** :
- les fichiers de règles : `src/game/core/engine.ts`, `validation.ts`,
  `team-rules.ts`, `hand-groups.ts`, `selection-groups.ts`, `deck.ts`, `types.ts`
  (logique) et `src/game/ai/` ;
- les règles côté serveur : `OnlineService.command` et les actions de jeu.

**Ce qui reste strictement identique** :
- les seuils, la SUITE, le TOTAL et le score ;
- les vérifications d'une pose, d'un CHOP, d'une ouverture ou d'un ajout à une
  combinaison ;
- l'ordre des tours.

**Ce qui change** : uniquement la place des éléments à l'écran. La SUITE masquée
par le réglage continue d'exister et de s'appliquer, elle n'est simplement plus
affichée.

**Vérification de cette règle :**
- les suites de tests du moteur (`engine-rule-tests`, `p0-audit`,
  `joker-hard`, `team-tests`, `public-view`, simulations IA) doivent passer
  **sans aucune modification** ;
- `git diff` sur les fichiers ci-dessus doit être vide en fin de version.

## Pourquoi

Le propriétaire veut un écran de jeu plus dégagé :
- moins d'informations en haut ;
- une seule loupe ;
- des boutons placés selon son croquis ;
- des cartes plus lisibles en paysage.

Il veut aussi pouvoir parler aux autres joueurs pendant une partie en ligne.

## Objectifs

### 1. Barre du haut vidée

Les éléments suivants **disparaissent de l'écran de jeu** : « Vous · SUD »,
VIERGE, TOTAL, numéro de manche, Pioche (en haut), Ouvert / Non ouvert et
Score.
- Le nombre de cartes de la pioche reste affiché sur la pioche, dans la
  défausse.
- Les scores restent consultables avec 📊.
- **En haut**, il ne reste que la bande des adversaires : nom, couleur, nombre
  de cartes, ✓ s'il est ouvert, ⚠️ pour signaler une faute (comme
  aujourd'hui).
- Les **loupes à côté des noms disparaissent**.

### 2. Petite colonne à droite de la table

Elle contient, de haut en bas :
- **← Menu** ;
- **📊** (scores) ;
- **SUITE 71** : la valeur courante, masquée si le réglage est désactivé.

En ligne, le bouton 🚪 « Quitter la table » rejoint cette colonne, sous 📊.

### 3. Réglage « Afficher la SUITE »

- Dans Paramètres, comme « Son activé / coupé ».
- C'est une préférence de l'appareil (`localStorage`, clé `dz-rami:show-suite`),
  activée par défaut.
- Ce réglage ne fait qu'afficher ou masquer la valeur. Il ne touche pas aux
  règles.

### 4. Défausse en bande étroite sur le bas de la table

- La pioche (avec son nombre de cartes), la défausse étalée et la base sont
  posées sur le bas de la table.
- Elle est centrée, sur environ 70 % de la largeur de la table.

### 5. Rangée du bas

Disposition, de gauche à droite :
- **⇅** : tri ;
- **[✋ CHOP]** ;
- **la main** ;
- **[📥 Piocher]**, qui devient « Défausser » au même endroit ;
- **🔍** et **🎤**, empilés en bas à droite.

Les autres actions contextuelles (Poser, Valider l'ouverture, Reprendre,
Récupérer le Joker, Rentrer le carré, Verrouiller, RJ, ✕…) s'empilent
**au-dessus de CHOP**, à gauche.
- Ce sont exactement les mêmes boutons, avec les mêmes conditions
  d'affichage et les mêmes actions qu'aujourd'hui.

### 6. Une seule loupe 🔍 et la vue agrandie

- La loupe est placée juste au-dessus de 🎤.
- Un appui remplace **la zone de la table** par une **vue agrandie** de toutes
  les combinaisons posées, regroupées par joueur, plus grandes et défilables.
- **La main et les boutons restent visibles et utilisables.** Dans la vue
  agrandie, on peut ajouter une carte de sa main à une combinaison, en
  sélectionnant puis en touchant la combinaison, ou par glisser-déposer.
  - On réutilise exactement les mêmes fonctions qu'aujourd'hui
    (`renderCombo`, `addToCombo`, le choix de la valeur du Joker…). Les
    validations et les messages d'erreur sont donc identiques.
- « ✕ Réduire » ou un nouvel appui sur 🔍 revient à la table normale.
- L'ancienne fenêtre de zoom par joueur, en lecture seule, est supprimée : la
  vue agrandie la remplace.

### 7. Cartes 15 % plus espacées en paysage

- Le pas visible entre deux cartes de la main passe de 30 % à 34,5 % de la
  largeur d'une carte (`--hand-step`), sur téléphone en paysage uniquement.
- Si la main ne tient plus en largeur, elle défile de côté, comme
  aujourd'hui.

### 8. Portrait

Les mêmes principes s'appliquent :
- bande des adversaires en haut, sans loupes ;
- Menu, 📊 et SUITE regroupés dans un coin, en haut à droite de la table ;
- 🔍 et 🎤 en bas à droite de la table ;
- CHOP à gauche, Piocher à droite ;
- vue agrandie identique.

Le bandeau publicitaire reste en bas en portrait.

### 9. Voix en ligne (« appuyer pour parler »)

**Où :**
- seulement dans les **parties en ligne**, entre les joueurs assis à la même
  table ;
- pas pour les spectateurs en 1.4.0, ni en solo, ni à plusieurs sur un même
  appareil.

**Fonctionnement :**
- **🎤 Parler** : maintenir le bouton appuyé pour parler, relâcher pour couper.
  Pendant l'appui, le bouton devient 🔴. Le micro est coupé le reste du temps.
- **🔊 / 🔇** (petit bouton à côté) coupe ou rétablit la voix des autres sur
  cet appareil.
- **Indicateurs** : un 🔊 apparaît à côté du nom de l'adversaire qui parle.
- Si la voix ne passe pas avec un joueur : « Voix indisponible avec <nom> »,
  discret, à côté de son nom.

**Technique :**
- **WebRTC en maillage** : chaque joueur relié directement à chaque autre, 5 au
  plus.
- **Codec** Opus avec annulation d'écho, réduction de bruit et contrôle
  automatique du gain, pour que les sons du jeu ne reviennent pas chez les
  autres.
- **Mise en relation** (offres, réponses, candidats ICE) : par une nouvelle
  commande `rtc` du WebSocket existant.
  - Le hub relaie le message **uniquement** aux sockets d'un joueur de la même
    table.
  - Aucune écriture en stockage, aucun changement du `serial`, aucune
    diffusion aux autres joueurs.
  - Limite : 120 messages par minute et par session.
- **Serveurs ICE** :
  - **STUN gratuit** : `stun:stun.cloudflare.com:3478` ;
  - **relais TURN Cloudflare Realtime** pour les connexions impossibles en
    direct (fréquent en 4G). Les identifiants TURN sont temporaires (1 h). Le
    Worker les génère à la demande d'un joueur assis à une table en ligne, à
    partir d'un secret `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` (secret Wrangler,
    créé et collé par le propriétaire).
- **Coût :**
  - TURN Cloudflare : gratuit jusqu'à 1 000 Go par mois, avec son propre quota,
    sans toucher au forfait Workers.
  - Mise en relation : quelques dizaines de messages par joueur et par partie,
    négligeable.
- **Android** :
  - permissions `RECORD_AUDIO` et `MODIFY_AUDIO_SETTINGS` ;
  - autorisation du micro demandée au **premier appui** sur 🎤, jamais au
    lancement de l'app.

**En cas de refus ou de problème :**
- **Micro refusé** : le bouton affiche 🎤🚫, et un appui explique comment
  l'autoriser dans les réglages Android.
- **Secret TURN absent** (pas encore configuré) : la voix fonctionne
  seulement en direct (STUN). Les paires impossibles affichent « Voix
  indisponible avec <nom> ».

## Hors périmètre

- Chat écrit et réactions.
- Voix pour les spectateurs, en solo ou en local.
- Enregistrement des conversations : jamais, rien n'est stocké.
- Compteur des échecs de voix dans `/stats`.

## Approches envisagées pour la voix

| Approche | Pour | Contre |
|---|---|---|
| **WebRTC maillé + STUN + TURN Cloudflare** (retenue) | Voix directe entre téléphones, relais gratuit séparé du forfait, rien de plus à héberger. | Clé TURN à créer une fois. |
| WebRTC direct seulement (STUN) | Rien ne passe par Cloudflare. | Échecs fréquents en 4G (adresses partagées par l'opérateur). |
| Relais coturn sur le Nitro 5 | Indépendant de Cloudflare. | PC allumé en permanence, ports à ouvrir, débit de la box. |
| SFU Cloudflare Realtime | Moins de flux par téléphone. | Plus complexe, inutile à 5 joueurs au plus. |

Choix du propriétaire : TURN Cloudflare (« vu que le relais vocal de Cloudflare
est un service à part et ne consomme pas le forfait gratuit »).

## Livraison

- **Version** 1.4.0 (`versionCode 6`), installée par la mise à jour
  obligatoire.
- **Ordre de livraison** : `docs/android.md`.
- **Vérifications** :
  - aspect vérifié en 780×340, 800×360, 915×412 (paysage), 412×915 et
    360×640 (portrait) ;
  - modes testés : solo, 2 contre 2, même appareil et en ligne ;
  - voix testée sur deux vrais téléphones (Wi-Fi et 4G) avec le propriétaire.

## Tests attendus

- **Règles intactes** :
  - suites du moteur et de l'IA vertes sans modification ;
  - diff vide sur les fichiers de règles.
- **Interface** :
  - la barre du haut ne contient ni VIERGE, ni TOTAL, ni Score, ni « Vous » ;
  - une seule loupe ;
  - CHOP rendu avant la main et Piocher après ;
  - le réglage SUITE masque la valeur sans changer l'état du jeu ;
  - dans la vue agrandie, ajouter une carte valide à une combinaison appelle
    la même action qu'avant, et une carte invalide affiche le même message.
- **Hub** :
  - `rtc` relayé uniquement à un joueur de la même table ;
  - refusé vers un joueur d'une autre table ou vers soi-même ;
  - pas de changement du `serial` ;
  - limite de débit.
- **Worker** : identifiants TURN refusés sans session assise ; mode « STUN
  seul » quand le secret est absent.
- **Voix** : la machine d'états d'une connexion entre deux joueurs (offre,
  réponse, candidats, échec qui donne « indisponible ») est testée avec un faux
  `RTCPeerConnection`. Le vrai son est testé à la main sur téléphone.
