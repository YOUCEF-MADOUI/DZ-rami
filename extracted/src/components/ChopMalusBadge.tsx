/**
 * 1.8.5: a card this player threw was chopped. The malus is counted at the end of
 * the round, unless he goes out himself with RS or RJ.
 */
export default function ChopMalusBadge({ malus }: { malus: number }) {
  const text = `Malus CHOP : +${malus} si vous ne gagnez pas en RS ou RJ`;
  return (
    <span role="img" aria-label={text} title={text} data-chop-malus className="chop-malus">
      <svg viewBox="0 0 64 46" aria-hidden="true">
        <g stroke="#1e3a8a" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
          <path fill="#fff" d="M18 22C22 17 27 15 32 16L36 17V7C36 1.500 43.500 1.500 43.500 7V20L57 22.500C62.500 23.500 62 30 56.500 30L46 29.500C44 35 37 38 29 38L20 39Z" />
          <path fill="none" d="M28 22C32 20 35 21 36 24M36 17V24M43.500 20L40 27M46 29.500L37 28.500" />
          <path fill="#4f7ddb" d="M3 22L16 18C18 17.500 19 18.500 19.400 20L22.500 38C22.800 40 22 41 20 41.400L7 44Z" />
        </g>
      </svg>
      <span className="chop-malus-value">+{malus}</span>
    </span>
  );
}
