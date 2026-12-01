# DZ-rami 1.3.0 — mise à jour obligatoire, partage, correction des stats

Date : 2026-12-01 · Statut : à valider

## Pourquoi

- **Mise à jour obligatoire.** L'APK est installé hors Google Play. Sans
  vérification, des joueurs restent sur d'anciennes versions : sans pub
  (1.1.0), avec des bugs déjà corrigés, ou incompatibles avec le serveur. Le
  propriétaire veut qu'à chaque ouverture l'app vérifie s'il existe une mise à
  jour sur son site et l'installe avant que le joueur puisse continuer.
- **Partage.** Faire grandir le nombre de joueurs : un joueur doit pouvoir
  inviter un ami en deux gestes.
- **Stats.** La moyenne sur 7 jours de `/stats` divise toujours par 7, même
  quand le compteur n'a que 2 jours. Au démarrage, elle sous-estime donc le
  revenu par jour (environ 3,5 fois le 30/11) et surestime d'autant le délai
  de remboursement des 25 $.

## Objectifs

### 1. Vérification de mise à jour à chaque ouverture (Android uniquement)

**Le fichier de version.** Il est publié avec le site :
`https://rami.livereon.com/version.json`.

```json
{ "versionCode": 4, "versionName": "1.3.0",
  "apkUrl": "https://github.com/YOUCEF-MADOUI/DZ-rami/releases/download/v1.3.0/dz-rami.apk",
  "sha256": "<empreinte de l'APK>" }
```

- Le lien pointe vers la release **de cette version**, et non vers `latest`,
  pour que l'empreinte corresponde toujours au fichier.
- Le fichier est généré par un script de livraison (`scripts/release-manifest.mjs`).
  Le script lit `versionCode` et `versionName` dans `android/app/build.gradle`
  et calcule le SHA-256 de l'APK signé.

**Au démarrage de l'app :**
- Elle lit son propre `versionCode` (`App.getInfo().build`, module
  `@capacitor/app` déjà installé).
- Elle télécharge `version.json` (`cache: "no-store"`, délai maximal de 8 s).
- Si `versionCode` distant > local, un **écran bloquant** s'affiche avant
  l'accueil :
  « Mise à jour obligatoire — DZ-rami 1.3.0 est disponible », avec un bouton
  « Mettre à jour ».
- Aucun autre bouton : on ne peut pas jouer avec l'ancienne version. Le
  bouton retour d'Android ferme l'app.

**Le bouton « Mettre à jour » :**
1. L'APK est téléchargé dans le cache de l'app, avec une barre de progression
   en pourcentage.
2. Son SHA-256 est vérifié. S'il ne correspond pas : « Le fichier téléchargé
   est abîmé. Réessaie. », et le fichier est supprimé.
3. Si Android n'autorise pas encore DZ-rami à installer des apps, une
   explication s'affiche, puis le réglage système correspondant s'ouvre :
   « Autoriser cette source ». Au retour dans l'app, l'installation reprend.
4. L'installateur Android s'ouvre. Le joueur appuie sur « Installer ».
   Android garantit que la mise à jour est signée avec la même clé ; sinon, il
   la refuse.

**En cas de problème :**
- **`version.json` injoignable ou invalide** : on laisse jouer. Une panne du
  site ne doit pas bloquer tous les joueurs ; sans internet, l'écran
  « Connexion requise » de la 1.2.0 bloque déjà.
- **Téléchargement interrompu** : message et bouton « Réessayer ». L'écran
  reste bloquant.
- **Retour de l'installateur sans avoir installé** : l'écran de mise à jour
  est toujours là, avec « Mettre à jour ».

**Où ça s'applique :**
- **Site web** : aucune vérification, il est toujours à jour.
- **Versions déjà installées** : ne s'applique qu'à partir de la 1.3.0. Les
  joueurs en 1.1.0 ou 1.2.0 installent la 1.3.0 à la main une dernière fois.
  À dire dans les notes de version et sur la page `/android`.

### 2. Bouton « Partager le jeu »

- **Accueil** : nouveau bouton « 📤 Partager le jeu » sous « Paramètres ».
- **L'écran « Invite tes amis » :**
  - un **QR code** vers `https://rami.livereon.com/android`, généré dans
    l'app (bibliothèque `qrcode`, licence MIT, sans service externe) ;
  - la légende « Scanne pour télécharger » et l'adresse en clair ;
  - « 📤 Envoyer le lien » : le menu de partage du téléphone (module
    officiel `@capacitor/share` dans l'app, `navigator.share` sur un
    navigateur mobile) ;
  - « 📋 Copier le lien » : affiche « Lien copié » ;
  - « Fermer ».
- **Le message partagé :**
  > Viens jouer au rami algérien avec moi sur DZ-rami ! 🃏
  > Télécharge l'app : https://rami.livereon.com/android
  > ou joue directement : https://rami.livereon.com
- **Si le partage n'existe pas** (navigateur d'ordinateur) : « Envoyer le
  lien » copie le message.

### 3. Correction de la moyenne de `/stats`

- La moyenne « par jour » divise par le nombre de jours écoulés depuis le
  premier jour compté, aujourd'hui inclus, avec un plafond de 7.
- Exemple du 30/11 : 2 jours, soit (0,0185 + 0,0284) ÷ 2 ≈ 0,023 $ par jour
  et 1 066 jours pour 25 $.
- Les totaux, le revenu par jour du tableau et la part de bloqueurs ne
  changent pas.

## Hors périmètre

- Mises à jour instantanées sans réinstaller (écrans chargés depuis le site) :
  étape suivante éventuelle.
- Comptage des partages dans `/stats`.
- Lien d'invitation vers une table en ligne précise.

## Approches envisagées pour la mise à jour

| Approche | Pour | Contre |
|---|---|---|
| **Module Java maison** dans l'app : téléchargement, empreinte, installateur Android (retenue) | Gratuit, sans dépendance, contrôle total, fonctionne hors Google Play. | Un peu de code Java à écrire et tester. |
| Module « in-app update » de Google Play | Officiel. | Ne fonctionne que pour une app installée depuis Google Play : inutilisable ici. |
| Ouvrir simplement la page `/android` dans le navigateur | Aucun code natif. | Le joueur doit télécharger, retrouver le fichier et l'ouvrir : plus de risques d'abandon. |

## Conception technique

- **Module Capacitor local `ApkUpdater`** (Java, dans `android/app`). Il est
  déclaré dans `MainActivity` et expose :
  - `download({url, sha256})`, avec des événements de progression ;
  - `canInstall()` ;
  - `openInstallSettings()` ;
  - `install()`.

  Il s'appuie sur :
  - `HttpURLConnection` vers `cacheDir/update.apk`, avec vérification SHA-256 ;
  - le `FileProvider` existant (`${applicationId}.fileprovider`, déjà
    configuré avec `cache-path`) ;
  - un `Intent.ACTION_VIEW` avec le type `application/vnd.android.package-archive`.

  Nouvelle permission : `REQUEST_INSTALL_PACKAGES`.
- **Côté web** :
  - `src/game/update/` : lecture et validation de `version.json`, comparaison
    des versions, machine d'états de l'écran (`checking`, `required`,
    `downloading`, `verifying`, `needs-permission`, `installing`, `error`,
    `ok`) ;
  - `UpdateGate`, un composant monté au-dessus de toute l'app, avant
    l'accueil ;
  - hors Android (`window.Capacitor` absent), il passe directement à `ok`.
- **Partage** :
  - `src/components/ShareScreen.tsx` ;
  - le message dans une constante unique ;
  - QR code rendu en SVG.
- **Livraison** : un script `npm run release:manifest` écrit
  `public/version.json` après la construction de l'APK. L'ordre devient :
  1. construire l'APK signé ;
  2. générer le manifeste ;
  3. publier la release GitHub `v1.3.0` avec l'APK ;
  4. reconstruire le site et le déployer.

  Le site ne doit jamais annoncer une version dont l'APK n'est pas encore
  publié. `docs/android.md` le décrira.
- **Version** : `versionCode 4`, `versionName "1.3.0"`.
- **Rien de payant.** Deux dépendances npm gratuites : `@capacitor/share` et
  `qrcode`.

## Tests attendus

- **Comparaison de versions** :
  - distant > local → `required` ; égal ou inférieur → `ok` ;
  - JSON invalide, champ manquant, lien non HTTPS ou délai dépassé → `ok`
    (on laisse jouer).
- **Machine d'états** :
  - empreinte fausse → `error` « fichier abîmé » ;
  - permission absente → `needs-permission`, puis reprise au retour ;
  - échec de téléchargement → `error` avec « Réessayer ».
- **`UpdateGate`** :
  - bloque l'accueil tant que l'état est `required` ;
  - ne fait rien sur le web.
- **Partage** :
  - le message et les deux liens exacts ;
  - repli « copier » quand le partage n'existe pas ;
  - le QR code encode `https://rami.livereon.com/android`.
- **Stats** : 2 jours de données donnent une moyenne sur 2 jours ; 10 jours
  donnent une moyenne sur 7.
- **Script de manifeste** : versions lues dans `build.gradle`, SHA-256 juste,
  lien vers `v<versionName>`.
- **Module Java** : pas de test automatique Android. Il sera vérifié à la
  main sur un vrai téléphone : 1.3.0 installée, puis une 1.3.1 de test
  annoncée par un `version.json` local.

## Laissé à l'implémenteur

- Style des écrans « Mise à jour » et « Invite tes amis », dans la charte
  existante (tapis vert, ambre).
- Taille du QR code (lisible à 30 cm, au moins 180 px).
