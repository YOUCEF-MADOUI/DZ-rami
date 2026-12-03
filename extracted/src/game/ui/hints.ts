/**
 * Help texts of the moment (1.4.1). They used to sit in the action bar and
 * pushed the buttons off-screen; they now go to the ⓘ panel. Display only.
 */
export function situationHints(i: {
  chopMustOpen: boolean;
  chopCardPending: boolean;
  chopObligatoire: boolean;
  openingStatus: string | null;
  invalidSelection: boolean;
  canReport: boolean;
}): string[] {
  const out: string[] = [];
  if (i.chopMustOpen) out.push('✋ CHOP : vous devez ouvrir ou annuler');
  if (i.chopCardPending) out.push('La carte CHOP doit être jouée dans une combinaison');
  if (i.chopObligatoire) out.push('CHOP obligatoire');
  if (i.openingStatus) out.push(i.openingStatus);
  if (i.invalidSelection) out.push('Sélection invalide');
  if (i.canReport) out.push('Cliquez sur un nom adverse pour le signaler');
  return out;
}

/** General tips, always at the bottom of the ⓘ panel. */
export const GAME_TIPS: readonly string[] = [
  'Le bouton de droite change selon le moment : Piocher, Annuler CHOP (après un CHOP, tant qu’aucune carte n’est sélectionnée), puis Défausser.',
  'Touchez des cartes pour les sélectionner ; « Poser » apparaît quand elles forment une combinaison.',
  '🔒 Verrouiller garde un groupe de cartes ensemble dans votre main.',
  'Glissez une carte de votre main sur une combinaison de la table pour la compléter.',
  '🔍 La loupe agrandit les combinaisons de la table ; votre main reste utilisable.',
  'Couleur / Valeur trient votre main ; vous pouvez aussi glisser les cartes pour les ranger.',
  'En ligne : 🎤 ouvre ou coupe votre micro, 🔊 coupe la voix des autres joueurs.',
];
