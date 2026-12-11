/**
 * 1.8.0: simple insult filter for the chat. Whole words only, compared without
 * case or accents; each one is replaced by `***`. French, Algerian darija
 * written in Latin letters, English. Kept short on purpose: it catches the
 * common words, the block and report buttons do the rest.
 */
const WORDS = [
  // français
  "connard", "connards", "connasse", "salaud", "salope", "pute", "putain", "encule", "enculer", "batard",
  "fdp", "ntm", "nique", "niquer", "merde", "abruti", "debile", "pd", "tapette", "bouffon",
  // darija (lettres latines)
  "zamel", "zebi", "zeb", "nikmok", "nik", "kahba", "9ahba", "qahba", "hmar", "tahan", "khra", "mnayek",
  // anglais
  "fuck", "fucking", "shit", "bitch", "asshole", "bastard", "dick", "cunt",
];

const plain = (word: string) =>
  word
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr");

const BANNED = new Set(WORDS.map(plain));

/** The text with each banned word replaced by `***` (punctuation and spaces kept). */
export function cleanText(text: string): string {
  return text.replace(/[\p{L}\p{N}]+/gu, (word) => (BANNED.has(plain(word)) ? "***" : word));
}
