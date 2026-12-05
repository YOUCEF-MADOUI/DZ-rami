# Version 1.7.0 — partie 2 : ouverture, boutons, verrouillage avec joker, tutoriels jouables

Statut : demandé par le propriétaire le 5 décembre 2026 (messages « 1. quand
quelqu'un est en train d'ouvrir… » puis « à la défausse et ne dis pas que c'est
insuffisant sur le mode multijoueur… »). Livré avec la 1.7.0, après la partie
sociale.

## Pourquoi

Le bouton « Valider l'ouverture » oblige à un clic de plus avant toute autre
action. Les boutons de défausse ne disent pas quand la carte termine la manche,
et RJ apparaît à un joueur qui n'a pas ouvert. Les jokers ne sont jamais proposés
au verrouillage. Les nouveaux joueurs n'ont rien pour apprendre en jouant.

## Ce qui est décidé

1. **Ouverture validée à la défausse** (solo, même appareil, en ligne). Le bouton
   « Valider l'ouverture » disparaît. Les combinaisons posées restent en brouillon
   jusqu'à la défausse (ou un ajout sur une combinaison de la table) ; à ce moment
   l'ouverture est validée avec le total complet du brouillon.
   - **Solo** : une ouverture insuffisante est refusée avec le message actuel, les
     cartes restent en brouillon.
   - **Multijoueur (en ligne et même appareil)** : aucun message ; l'ouverture
     insuffisante est acceptée telle quelle. C'est aux autres joueurs de la
     signaler avec « Signaler une faute » (sous la SUITE, VIERGE insuffisante,
     ouverture sans tierce), avec les pénalités existantes.
2. **Bouton RS** : quand défausser la carte sélectionnée termine la manche (dernière
   carte), le bouton « 🗑️ Défausser » devient « 🏁 RS ».
3. **Bouton RJ** caché tant que le joueur n'a pas ouvert.
4. **Verrouillage proposé avec un joker** : quand, dans l'ordre de la main, un joker
   est voisin de cartes avec lesquelles il forme une combinaison valide
   (R♦ + joker + V♦, R♥ + D♥ + joker), un bouton 🔒 « Verrouiller » est proposé sur
   ce groupe. Rien n'est verrouillé sans l'appui du joueur. La place du joker dans
   la main décide de la carte qu'il remplace.
5. **Tutoriels jouables** : un bouton « 📘 Tutoriel » sur le menu principal ouvre la
   liste des scénarios, groupés par mode (Rami blanc, Rami serré, Rami serré CHOP
   obligatoire). Chaque scénario est une vraie table préparée : une consigne à la
   fois, le joueur fait l'action lui-même, l'étape suivante n'arrive que quand
   l'action attendue est faite. Scénarios :
   - Premier tour : piocher, défausser.
   - Ouvrir : verrouiller les combinaisons prêtes, les poser, défausser.
   - Jouer une carte sur la combinaison d'un adversaire.
   - Remplacer un joker de la table par une carte de sa main, puis faire RJ avec le
     joker récupéré.
   - Un adversaire fait une faute : la signaler et demander la faute.
   - Le CHOP (Rami serré) et le CHOP obligatoire (mode CHOP obligatoire).
   - Rami blanc : ce qui change (rami direct, etc.).

## Non-objectifs

- Pas de changement des pénalités ni des fautes existantes.
- Les robots ne signalent pas les fautes d'ouverture.

## Laissé au constructeur

Mise en page des consignes, texte exact des étapes, nombre exact de scénarios par
mode au-delà de la liste ci-dessus.
