# DZ Rami 1.8.0 — volet joueurs, indicatif, avatars, chat éphémère, invitations détaillées

## Intention

Faire de DZ Rami un jeu où l'on retrouve ses amis et où l'on rencontre d'autres joueurs, sans quitter
le menu : on voit qui est en ligne, on l'ajoute, on lui écrit, on l'invite à sa table en sachant
quelles règles l'attendent. La 1.7.0 a posé les bases (pseudo, amis, demandes, présence, invitations,
notifications des amis) ; la 1.8.0 en fait un volet permanent et y ajoute l'identité visuelle et le chat.

## Objectifs (demande du propriétaire, numérotée comme lui)

1. Le volet des joueurs en ligne apparaît sur le menu principal et les autres menus.
2. Il affiche les amis en premier, dans une section repliable, puis les personnes en ligne.
3. Un « + » à droite de chaque personne en ligne qui n'est pas un ami l'ajoute en ami ; en partie
   (en ligne), le « + » est à droite du nom du joueur à la table.
4. On écrit des messages aux amis et aux personnes connectées (onglet Messages).
5. On cherche un joueur par son nom et son #indicatif et on l'ajoute. L'indicatif est créé en même
   temps que le nom.
6. Sur l'application, le volet replié est un avatar avec le nombre d'amis connectés (vert) et de
   personnes inconnues en ligne (jaune) ; la flèche l'agrandit.
7. À la création du nom, choix parmi plusieurs avatars, ou photo prise à la caméra ou dans la galerie.
8. À la création d'une table, on voit la liste des personnes en ligne (amis d'abord, puis inconnus)
   et on peut les inviter.
9. Une invitation montre le mode et les règles de la table avant d'accepter.

Décisions du propriétaire :
- **Chat ouvert à tous, avec garde-fous** (option A) : bloquer, signaler, limite de débit, filtre d'insultes.
- **Architecture 1** : tout dans le Durable Object actuel (`RamiServer`, stockage SQLite), sur la
  connexion WebSocket existante.
- **Messages supprimés une fois lus** par le destinataire.
- Livré en une version, 1.8.0, en quatre étapes testables.

## Non-objectifs

- Historique de conversation sur le serveur, discussions de groupe, messages vocaux, pièces jointes.
- Tableau de modération pour le propriétaire (les signalements sont gardés, sans interface).
- Photo visible des inconnus.
- Volet pendant une partie (seul le « + » à côté des noms y figure).

## Anti-objectifs (échec même si ça marche)

- Tout ce qui coûte de l'argent : on reste dans l'offre gratuite Cloudflare (Workers + Durable Object
  SQLite) ; pas de service tiers de chat ou de stockage.
- Un message qui reste sur le serveur après avoir été lu.
- Copier l'apparence du client League of Legends : on reprend l'organisation (liste / messages /
  ajout), dans le style de DZ Rami (ardoise, ambre, tapis vert).
- Casser la 1.7.0 : profils, amis et invitations existants doivent survivre à la mise à jour.

## Approches considérées

1. **Tout dans `RamiServer`** (choisie) : `SocialService` grandit (indicatif, avatar, photo, chat,
   blocage, signalements). Rien de nouveau à déployer, une seule source de présence. Limite : un seul
   objet pour tous, ce qui ne gêne qu'à plusieurs milliers de connectés simultanés.
2. Un Durable Object par conversation : meilleure montée en charge, mais migration Cloudflare et
   aller-retour présence ↔ conversations ; trop lourd pour l'audience.
3. Service de chat externe (Firebase…) : écarté (comptes séparés, quotas, données chez un tiers).

## Conception

### Étape 1 — Identité : Nom#indicatif, avatar, photo

- **Indicatif** : 4 chiffres (`0001`–`9999`). L'écran de création (PseudoGate) demande le nom et propose
  un indicatif libre tiré au hasard, modifiable par le joueur (refus si `nom#indicatif` est déjà pris).
  Le nom n'est plus unique ; le couple normalisé `nom#indicatif` l'est. *(Choix de conception : 4
  chiffres, proposés au hasard et modifiables.)*
- **Profils existants** : à la première lecture d'un profil sans indicatif, le serveur lui en attribue un
  libre, au hasard. Amis, demandes et réglages restent intacts.
- Partout où un joueur est nommé dans le volet, on affiche `Nom` en clair et `#1234` en gris. À la table,
  le nom seul (comme aujourd'hui).
- **Avatars dessinés** : 12 avatars originaux en SVG embarqué (aucun fichier externe), choisis à la
  création et dans Paramètres. Défaut : un avatar dérivé de l'id.
- **Photo** : « 📷 Prendre une photo » et « 🖼️ Galerie » via `<input type="file" accept="image/*">`
  (avec `capture="user"` pour la caméra). Le client recadre au carré, réduit à 128×128 et compresse
  (WebP ou JPEG, ≤ 20 Ko) avant l'envoi. Stockée dans le Durable Object, servie seulement aux amis
  (et au joueur lui-même) ; les autres voient l'avatar dessiné. Bouton « Retirer la photo ».
- Android : permission `CAMERA` et vérification que le WebView Capacitor ouvre bien le sélecteur
  de fichiers et la caméra (sinon passer par le plugin `@capacitor/camera`, gratuit).

### Étape 2 — Volet joueurs

- Présent sur : accueil, Paramètres, écran Joueurs, salon en ligne, liste des tutoriels. Absent en partie.
- **Grand écran** : colonne à droite, repliable en pastille (avatar + flèche) comme la capture 4.
- **Téléphone / appli** : pastille flottante (avatar du joueur, compteur vert = amis connectés, compteur
  jaune = inconnus en ligne) ; la flèche ouvre le volet en plein écran par-dessus le menu.
- En-tête : avatar, `Nom#indicatif`, état « En ligne ».
- Trois onglets :
  - **Liste** : champ de recherche (filtre local), section « Amis » repliable (connectés d'abord, puis
    hors ligne), section « En ligne » (inconnus qui acceptent les invitations). Chaque ligne : avatar,
    nom, état, « + » si ce n'est pas un ami (demande envoyée → « ✓ demandé »), menu ⋯ (écrire,
    inviter, bloquer, signaler, retirer l'ami).
  - **Messages** : conversations avec messages non lus ou ouvertes pendant la session (voir étape 3).
  - **Ajouter** : champs « Nom » et « # Indicatif », bouton « Ajouter un ami » ; dessous, demandes reçues
    (accepter / refuser) et envoyées (annuler) ; état vide « Aucune demande d'ami ».
- La demande d'ami se fait par `nom#indicatif` exact (recherche) ou par id (« + »).

### Étape 3 — Chat éphémère

- Conversation à deux, avec un ami ou une personne connectée.
- **Cycle d'un message** : envoyé → stocké par le serveur tant qu'il n'est pas lu → livré en direct si le
  destinataire est connecté → **supprimé du serveur dès que le destinataire l'a lu** (le client renvoie
  un accusé « lu » quand la conversation est ouverte et le message affiché). Un message jamais lu est
  supprimé après 7 jours. *(Choix de conception : 7 jours.)*
- Le fil reste affiché sur les deux appareils tant que l'appli est ouverte (mémoire seulement) ; il
  disparaît à la fermeture. Rien n'est écrit dans le stockage local. *(Choix de conception.)*
- Indicateur « lu » côté expéditeur quand l'accusé arrive.
- **Garde-fous** :
  - 500 caractères par message, 10 messages par minute, 50 non lus au plus par conversation.
  - Filtre d'insultes (liste français, darija en lettres latines, anglais) : mots remplacés par `***`.
  - **Bloquer** : le joueur bloqué ne peut plus écrire, inviter ni demander en ami ; il disparaît des
    listes de celui qui bloque ; ses messages non lus sont supprimés. Débloquer dans Paramètres.
  - **Signaler** : enregistre l'auteur, le signaleur, le texte du message signalé et l'heure (gardé
    30 jours). Trois signaleurs différents en 24 h → l'auteur ne peut plus écrire aux inconnus pendant
    24 h. *(Choix de conception : seuils.)*
- Notification (push) pour un message seulement s'il vient d'un ami, comme les autres notifications 1.7.0.

### Étape 4 — Tables et invitations

- Après la création d'une table en ligne, le salon affiche « Inviter des joueurs » : amis en ligne
  d'abord, puis inconnus en ligne, chacun avec « Inviter » (« Invité ✓ » ensuite). Même règles
  d'invitabilité qu'en 1.7.0 (pas un joueur déjà en partie, inconnus seulement s'ils acceptent les
  invitations).
- L'invitation transporte le mode et la configuration de la table (`GameConfig` réduit aux champs
  affichés), le nombre de places et de joueurs assis.
- Le joueur invité voit une fenêtre : qui l'invite, nom de la table, mode, places, et les règles en
  lecture seule (réutiliser `GameRulesFields` en `readOnly`), puis « Rejoindre » / « Refuser ».
- En partie en ligne, un « + » à droite du nom de chaque adversaire humain qui n'est pas un ami
  (pas pour les robots ni en partie locale).

## Contraintes

- Gratuit : Workers + Durable Object SQLite (offre gratuite), pas de KV supplémentaire, pas de R2.
- Les règles du jeu ne changent pas (`npm run check:rules` reste vert).
- Compatibilité : un client 1.7.0 qui parle à un serveur 1.8.0 continue de fonctionner (pseudo affiché
  sans indicatif, pas de chat).
- Publication : ordre de `docs/android.md` (APK, release, manifeste, puis site et Worker).

## Laissé au constructeur

- La forme exacte des tables SQLite ou clés de stockage, les noms des commandes sociales.
- Le dessin des 12 avatars (originaux, cohérents avec le style du jeu).
- La liste de mots du filtre.
- Le découpage en composants React du volet.
