# Version 1.7.0 — pseudo, amis, invitations, notifications, stats

Statut : approuvé par le propriétaire dans la conversation du 5 décembre 2026
(« APK et site », « a + crée une liste d'amis », « j'aime commence a modifier »).

## Pourquoi

Aujourd'hui, pour jouer en ligne avec quelqu'un, il faut lui envoyer un code de
table par un autre moyen. Le propriétaire veut que les joueurs se trouvent et
s'invitent dans le jeu : voir qui est en ligne, garder des amis, les inviter même
s'ils sont en partie solo ou si l'app est fermée. Il veut aussi savoir combien de
personnes ont installé l'APK et suivre quelques chiffres utiles sur la page Stats.

## Objectifs

1. **Pseudo au premier lancement.** Avant le menu, tout joueur choisit un pseudo :
   3 à 20 caractères (lettres, chiffres, espace, `_ - .`), unique sans tenir compte
   des majuscules ni des accents, ne commençant pas par « Robot ». Modifiable dans
   Paramètres. Le pseudo remplace le champ « Votre nom » du mode en ligne.
2. **Écran « Joueurs »** (bouton sur l'accueil), trois onglets :
   - **Amis** : chaque ami avec son état (🟢 en ligne / en solo, 🟡 dans une salle,
     🔴 en partie, ⚪ hors ligne), boutons Inviter et Retirer.
   - **En ligne** : joueurs connectés qui acceptent les invitations, puis en gris
     les amis hors ligne joignables par notification.
   - **Demandes** : demandes reçues (Accepter / Refuser) et envoyées (Annuler).
     Un champ « Ajouter un ami » prend un pseudo.
3. **Invitations.** Il faut être assis dans une table en salle d'attente avec une
   place libre ; sinon le bouton Inviter propose de créer une table. L'invité voit
   une fenêtre « X t'invite à sa table "Nom" » (Accepter / Refuser) sur n'importe
   quel écran, y compris en partie solo. Accepter sauvegarde la partie solo (elle
   l'est déjà à chaque coup), ouvre le mode en ligne et assoit le joueur à la table,
   même privée (l'invitation vaut mot de passe). Une invitation vit 5 minutes.
   Anti-dérangement : même personne au plus une fois toutes les 2 minutes, 10
   invitations par minute au plus, option « Accepter les invitations » (activée par
   défaut) dans Paramètres.
4. **Notifications quand l'app est fermée**, sur l'APK (Firebase Cloud Messaging)
   et sur le site (Web Push). Elles viennent **des amis seulement** : invitation
   d'un ami, demande d'ami reçue, demande acceptée. Un appui ouvre le jeu sur
   l'invitation. Le joueur les active avec un interrupteur « Notifications » dans
   l'écran Joueurs (le navigateur exige un geste).
5. **Stats.** Ajouts à la page Stats :
   - Installations APK (appareils APK distincts vus) et APK actifs sur 30 jours ;
     téléchargements de l'APK sur GitHub, affichés à part.
   - Pic de joueurs simultanés aujourd'hui et record avec sa date.
   - Heures de pointe : maximum de connectés par heure (heure d'Alger), moyenne
     sur 7 jours.
   - Fidélité à 7 jours : part des nouveaux appareils revenus 7 jours plus tard.
   - Modes préférés : parties par mode (blanc, serré, CHOP obligatoire) et par
     variante (classique, 2 contre 2), solo et en ligne.
   - Robots face aux humains : manches gagnées par un robot / par un humain, par
     difficulté.

## Non-objectifs

- Pas de compte, de mot de passe ni d'e-mail : le pseudo est lié à l'appareil.
- Pas de messagerie entre joueurs.
- Pas de notification d'un inconnu.
- Pas de nouvelle règle de jeu.

## Anti-objectifs

- Payer un service : tout reste gratuit (Firebase Cloud Messaging et Web Push le sont).
- Une écriture de stockage par battement de cœur, ou une diffusion à tous les
  joueurs à chaque connexion : le quota gratuit du Durable Object ne le tient pas.
- Exposer l'identité de l'appareil (jeton secret) aux autres joueurs.

## Contraintes

- Le propriétaire crée lui-même le projet Firebase, accepte les conditions de
  Google, place `google-services.json` dans `android/app/` et entre les secrets
  avec `wrangler secret put` (`VAPID_PRIVATE_KEY`, `FCM_SERVICE_ACCOUNT`). Claude ne
  lit ni ne tape aucun secret ; un script génère les clés VAPID et les passe
  directement à `wrangler`.
- Sans ces secrets, tout fonctionne sauf les notifications app fermée.
- `PROTOCOL_VERSION` reste 2 : les nouveaux messages sont ignorés par les
  anciennes apps, qui se mettent à jour par l'auto-update.
- Version 1.7.0, versionCode 10.

## Approches

- **A. Social par requêtes + messages ciblés (choisie).** Les listes viennent
  d'une commande `social` (lecture) rafraîchie toutes les 10 s pendant que l'écran
  Joueurs est ouvert ; les invitations et demandes arrivent par un message
  `{t:"social"}` envoyé aux seules connexions concernées. Rien n'est diffusé à
  tous, les présences ne coûtent aucune écriture.
- B. Social dans l'instantané diffusé : simple côté client, mais chaque
  connexion/déconnexion déclencherait une diffusion à tous — refusée (quota).
- C. Durable Object séparé pour le social : isolement propre, mais double la
  logique d'identité et de présence — refusée (YAGNI).

## Ce qui a été décidé sur le comment

- **Profil** par appareil : entrée de stockage `profile:<id>` avec un id public
  aléatoire (jamais l'identité), le pseudo, les amis, les demandes, les
  abonnements de notification, `acceptsInvites`, `lastSeen`. Un profil sans
  connexion depuis 180 jours est oublié (pseudo libéré, liens d'amitié retirés).
- **Présence** en mémoire : connexions ouvertes + activité envoyée dans le
  battement de cœur (`menu`, `solo`, `local`) ; la table du joueur donne « salle » ou
  « partie ».
- **Envoi des notifications** par le Durable Object (`ctx.waitUntil`) : Web Push
  chiffré (RFC 8291, VAPID RFC 8292) avec WebCrypto ; FCM HTTP v1 avec un jeton
  OAuth signé RS256 depuis le compte de service. Un abonnement refusé (404/410,
  `UNREGISTERED`) est retiré.
- **Stats** : `/api/hello` reçoit `platform` et `version` ; `apk:<appareil>` (jour
  de première vue, une écriture par appareil) ; `peak:<jour>`, `peak-record`,
  `hour:<jour>:<HH>` écrits seulement quand le maximum monte ; compteurs de
  parties et de manches envoyés par lots comme le compteur de pubs (solo) et
  comptés par le serveur (en ligne) ; téléchargements GitHub lus par l'API
  publique et gardés 1 heure.

## Laissé au constructeur

Mise en page des écrans, textes d'erreur, découpage des fichiers, structure des
tests.
