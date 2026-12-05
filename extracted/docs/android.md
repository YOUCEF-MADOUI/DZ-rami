# Application Android (Capacitor)

DZ-rami est un Next.js dont **presque tout le code est déjà côté client**
(moteur, règles, IA, interface). La voie retenue est donc **Capacitor** : la même
base de code est exportée en site statique et embarquée dans une application
Android, sans réécriture.

- **Depuis la 1.2.0, internet est obligatoire dans tous les modes** (solo,
  2 contre 2, plusieurs sur un appareil, en ligne) : l'app garde une connexion
  au Worker Cloudflare (`NEXT_PUBLIC_API_BASE`, voir
  `docs/deploiement-cloudflare.md`). Sans connexion : « Connexion internet
  requise pour jouer » et un bouton « Réessayer ».
- **Pubs (promo maison pour l'instant)** : bandeau de 50 px en portrait, écran
  « Publicité » au lancement et à chaque manche, compteur côté serveur
  (`/stats`). Interrupteur `NEXT_PUBLIC_ADS` (`house` aujourd'hui ; `admob`
  et `adsense` plus tard). Voir `docs/superpowers/specs/2026-11-29-pubs-compteur-design.md`.
- **Sons** : `public/sounds/` (Kenney, CC0), bouton « Son activé / coupé » dans
  les Paramètres.

## Ce qui est déjà prêt dans le dépôt

| Fichier | Rôle |
|---|---|
| `next.config.ts` | `output: "export"` : un seul export statique pour le site et l'app. |
| `scripts/build-mobile.mjs` | Export statique dans `out/` avec l'adresse du serveur intégrée (`--api-base`), vérifie `out/index.html`. |
| `capacitor.config.json` | `webDir: "out"`, `androidScheme: "https"` (origine stable pour `localStorage`), `appId: dz.rami.app`. |
| `src/game/online/api-base.ts` | `apiBase()`, `wsUrl()` : même origine sur le web, serveur distant (`wss://…/ws`) dans l'app. |

### Construire l'export

```bash
# Version hors-ligne (solo + 2 contre 2 + multijoueur local)
npm run build:mobile

# Version avec le multijoueur en ligne (serveur HTTPS obligatoire)
npm run build:mobile -- --api-base https://rami.example.com
```

L'export pèse environ **2,7 Mo** (dont 1,7 Mo de cartes PNG).

## Le projet Android est déjà généré

`android/` est un projet Capacitor complet, prêt à être compilé :

| Élément | État |
|---|---|
| `android/app/src/main/assets/public/` | export web copié (2,7 Mo, cartes incluses) |
| `AndroidManifest.xml` | `INTERNET` + `ACCESS_NETWORK_STATE` (mode en ligne), activité exportée, splash |
| `MainActivity.java` | `FLAG_KEEP_SCREEN_ON` (l'écran ne s'éteint pas en pleine manche) |
| Icônes | adaptative + ronde + toutes densités (mdpi → xxxhdpi), sujet composé sur le vert du tapis |
| Splash | 11 variantes (portrait/paysage × densités), fond `#1A5C2E`, carte centrée |
| Thème | barres système `#0F172A`, `forceDarkAllowed=false`, `postSplashScreenTheme` |
| Signature | pilotée par `DZ_KEYSTORE_FILE` & co. — **aucune clé dans le dépôt** |

### Commandes

```bash
npm run android:sync      # export statique + copie dans android/ (à refaire après chaque changement web)
npm run android:icons     # régénère icônes + splashes depuis android-assets/icon-source.png
                          # (nécessite Pillow : python3 -m venv .imgtool && .imgtool/bin/pip install pillow,
                          #  puis IMGTOOL_PYTHON=.imgtool/bin/python npm run android:icons)
npm run android:verify    # 25 contrôles statiques du projet Android (sans SDK)

cd android
./gradlew assembleDebug     # APK de test : app/build/outputs/apk/debug/
./gradlew assembleRelease   # APK signé si les variables de signature sont définies
```

### Signer l'APK

1. **Clé** (une seule fois) : lance `scripts\create-android-key.cmd`. Il crée
   `%USERPROFILE%\dz-rami-release.jks` (alias `dz-rami`) et te demande un mot
   de passe. **Sauvegarde ce fichier et ce mot de passe** : sans eux, plus
   aucune mise à jour possible de l'app installée.
2. **Mots de passe** : crée `android/keystore.properties` (ignoré par git) :

   ```properties
   DZ_KEYSTORE_FILE=C:/Users/<toi>/dz-rami-release.jks
   DZ_KEY_ALIAS=dz-rami
   DZ_KEYSTORE_PASSWORD=...
   DZ_KEY_PASSWORD=...        # le même mot de passe
   ```

   (Les variables d'environnement du même nom marchent aussi, par exemple en CI.)
3. **APK signé** :

   ```bash
   npm run android:sync -- --api-base https://rami.livereon.com
   cd android && ./gradlew assembleRelease
   # sortie : app/build/outputs/apk/release/app-release.apk
   ```

Sans clé, `assembleRelease` produit un APK **non signé** : utile pour tester,
impossible à distribuer. `versionCode` / `versionName` sont dans
`android/app/build.gradle` (à incrémenter à chaque version publique).

### Prérequis du poste de compilation

**JDK 17 ou 21** + **Android SDK 35** (via Android Studio), variables `JAVA_HOME` et
`ANDROID_HOME` définies, puis `npx cap sync android` une dernière fois.

> ⚠️ Le JDK fourni avec les versions récentes d'Android Studio (`jbr`) est en
> **Java 25**, trop récent pour Gradle 8.11 (« Unsupported class file major
> version 69 »). Pointe `JAVA_HOME` vers un JDK 21, par exemple Eclipse
> Temurin 21 décompressé dans `C:\Users\<toi>\.jdks\`.

## Mise à jour obligatoire (depuis la 1.3.0)

À chaque ouverture, l'app lit `https://rami.livereon.com/version.json`. Si une
version plus récente existe, un écran bloquant propose « Mettre à jour » :
téléchargement (SHA-256 vérifié), autorisation « installer des applis » la
première fois, puis installateur Android. Si le fichier est injoignable, on
laisse jouer. Module natif : `android/app/src/main/java/dz/rami/app/ApkUpdaterPlugin.java`.

**Ordre de livraison d'une nouvelle version (à respecter) :**

1. Incrémenter `versionCode` / `versionName` dans `android/app/build.gradle`.
2. `npm run android:sync -- --api-base https://rami.livereon.com`, puis
   `cd android && gradlew.bat assembleRelease`, et copier l'APK signé vers
   `D:\Code\DZ-RAMI\apk\dz-rami.apk` (dossier `apk` à côté de `extracted`).
3. Publier la release GitHub `v<versionName>` avec `dz-rami.apk`.
4. `npm run release:manifest` : télécharge l'APK publié, vérifie qu'il est
   identique à l'APK local (SHA-256), puis écrit `public/version.json`. Il
   refuse d'écrire si la release n'est pas en ligne ou diffère.
5. Seulement ensuite : `npm run build && npm run worker:deploy`.

Le site ne doit jamais annoncer une version dont l'APK n'est pas encore publié.

## Voix en ligne (depuis la 1.4.0)

Bouton 🎤 dans la barre du haut des parties en ligne (depuis la 1.4.1 : un
appui ouvre le micro, un autre le coupe ; il se coupe seul en arrière-plan ou en
quittant la table). WebRTC entre les joueurs de la table, relais TURN Cloudflare
si les clés sont configurées (voir `docs/deploiement-cloudflare.md`), sinon STUN
seul. Permissions `RECORD_AUDIO` et `MODIFY_AUDIO_SETTINGS` ; le micro n'est
demandé qu'au premier appui. Rien n'est enregistré.

## Caméra et robots (depuis la 1.5.0)

- Bouton 📷 à côté du micro : caméra facultative, petites vignettes côte à côte
  en haut de la table. Permission `CAMERA` (`uses-feature` non obligatoire) ;
  la caméra n'est demandée qu'au premier appui. Wi-Fi conseillé : un tutoriel au
  premier lancement et un rappel sur réseau mobile le disent.
- Le créateur d'une table peut y asseoir des robots (place et difficulté au
  choix) et régler le délai d'absence d'un joueur (0 à 5 min) : à zéro, un robot
  joue à sa place jusqu'à ce qu'il revienne (« Reprendre ma place ») ou qu'un
  spectateur prenne la place.
- Une table est supprimée quand tous ses joueurs humains sont partis depuis
  5 minutes.

## Notifications (depuis la 1.7.0)

Permission `POST_NOTIFICATIONS` (demandée seulement quand le joueur active les
notifications dans « Amis et joueurs en ligne »). Elles ne marchent que si
`android/app/google-services.json` est présent à la compilation ; sinon le
bouton n'apparaît pas. Mise en place : `docs/online-multiplayer.md`.

## Modes de jeu et salle d'attente (depuis la 1.6.0)

- Trois modes, en solo comme en ligne (2 contre 2 compris) : **Rami blanc**
  (rami direct imposé, SUITE et VIERGE à 0, tierce obligatoire, pas
  d'obligation CHOP), **Rami serré** (malus CHOP 50, CHOP seulement pour
  l'ouverture, carte CHOP à jouer, seuils selon le nombre de joueurs, dernière
  carte) et **Rami serré CHOP obligatoire**. Une table en ligne démarre en Rami
  serré. Tout reste réglable ; une modification affiche « Personnalisé ».
- Nouvelles règles : SUITE de la première ouverture et VIERGE réglables (0 à
  300 ou selon le nombre de joueurs), **rami direct** (l'ouverture doit sortir
  dans le même tour) et **dernière carte** (pas de CHOP avec une seule carte).
- Salle d'attente : chaque place porte son nom (Sud, Nord, Est…), « M'asseoir
  ici » pour changer de place, « + Robot » sur la place choisie, « Place
  aléatoire » pour l'hôte ; en 2 contre 2, Sud + Nord à gauche, Est + Ouest à
  droite.
- Entre deux manches, la suivante démarre quand tous les joueurs ont appuyé sur
  « Prêt » (robots, joueurs partis et places remplacées comptent comme prêts).
  Après un rami, chacun garde sa main et peut encore signaler une faute.
- Joueur absent : à la fin du délai, rien n'est automatique. Selon le réglage
  de la table, l'hôte remplace le joueur ou tous les joueurs restants votent ;
  un robot joue alors la place (ou un spectateur la prend si le remplacement
  est permis).
- Protocole en ligne 2 : une application 1.5.x est envoyée vers la mise à jour.

## Codes d'identité et ressources

- `appId` : `dz.rami.app` — **ne plus le changer** après la première publication.
- Icône 512×512 et splash (Android 12+) à déposer dans
  `android/app/src/main/res/`.
- Écran maintenu allumé pendant une partie : `WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON`
  ou `@capacitor-community/keep-awake`.
- Orientation : verrouiller `portrait` dans le manifeste si tu veux un rendu
  unique (l'interface est prévue pour le paysage ; à trancher).

## Réglages mobiles (faits)

1. **Hauteur d'écran** : `layout.tsx` et `page.tsx` utilisent `h-dvh`, la coquille
   `.app-shell` vaut `100dvh` avec repli `100vh` pour les vieux WebView. Sur un
   viewport 412×915 et 915×412 : **0 px de débordement**, tous les boutons
   visibles, barre d'infos et main accessibles.
2. **Safe areas** : `body` réserve `env(safe-area-inset-*)` (0 sur desktop) et
   `viewportFit: "cover"` est déclaré, avec `themeColor: #0f172a`.
3. **Bouton retour Android** : `src/game/native/android-back.ts` — retour au menu
   depuis n'importe quel écran, fermeture de l'app seulement depuis l'accueil.
   Sans `window.Capacitor` (le web), c'est un **no-op** total : aucune dépendance
   npm ajoutée, comportement navigateur inchangé.
4. **Aucun rebond** : `overscroll-behavior: none` déjà présent sur `html, body`.
5. **Lisibilité WebView** : `-webkit-text-size-adjust: 100%`, fond `#0f172a` pour
   éviter le flash blanc au démarrage.

## Réglages mobiles faits côté natif

- Orientation : `fullSensor` (portrait et paysage fonctionnent ; forcer
  `landscape` dans `AndroidManifest.xml` si un seul sens est retenu).
- Écran maintenu allumé : `FLAG_KEEP_SCREEN_ON` dans `MainActivity.java`.
- Sélection de texte au long appui : à neutraliser en CSS si gênante
  (`user-select: none` sur `.card`).

## Multijoueur en ligne depuis l'app

L'app ouvre un WebSocket vers `wss://<serveur>/ws`. Son origine
(`https://localhost`, grâce à `androidScheme: "https"`) est déjà autorisée par
le Worker : aucun réglage CORS ni cookie. Le jeton de session et l'identité de
l'appareil sont gardés dans `localStorage` et survivent à la fermeture de l'app.

Sans `--api-base`, l'app cherche le serveur sur sa propre origine, qui n'existe
pas : aucune partie ne peut démarrer (« Connexion internet requise pour
jouer »). Construis toujours l'APK avec `--api-base`.

Si l'app installée est trop ancienne pour le serveur (`PROTOCOL_VERSION`), elle
affiche « Mets à jour l'application. » : il faut installer le nouvel APK.

## Ordre de travail conseillé

| Étape | Contenu | État |
|---|---|---|
| **0. Préparation** | base d'API configurable, export statique, script de build, config Capacitor | ✅ fait |
| **1. Coquille Android** | `cap add android`, bouton retour, safe areas, `100dvh` | ✅ fait |
| **2. Finition** | icônes, splash, écran maintenu allumé, orientation, thème | ✅ fait |
| **3. APK** | APK signé avec la clé de release (1.1.0, puis 1.2.0) | ✅ fait |
| **4. En ligne** | Worker Cloudflare + Durable Object (`worker/`), client WebSocket | ✅ déployé sur rami.livereon.com |
| **5. 1.2.0** | pubs maison + compteur, internet obligatoire, sons, barre en haut, vrai paysage | ✅ fait |

## Vérifications

```bash
npm run typecheck          # web + tests
npm run lint
npm test                   # moteur, UI, en ligne
npm run build              # export statique (site)
npm run build:mobile       # export Android (out/), avec --api-base pour le serveur
npm run android:sync       # export + copie dans android/
npm run android:verify     # 25 contrôles du projet Android (sans SDK)
```

Les tests `api-base.test.ts` garantissent que le web suit sa propre origine et
que l'app utilise bien `wss://<serveur>/ws` ; `android-back.test.ts` couvre
le bouton retour (no-op hors Capacitor, sortie de l'app seulement depuis
l'accueil).
