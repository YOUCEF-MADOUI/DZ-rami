/**
 * 1.6.0 game modes. A mode is a label plus default values written into the
 * settings; every setting stays editable afterwards, except rami direct,
 * which rami blanc forces on. Missing fields keep the 1.5.0 rules.
 */
import { INITIAL_THRESHOLDS, type GameConfig } from './types';

export type GameMode = 'blanc' | 'serre' | 'serre-chop';
export const GAME_MODES: GameMode[] = ['blanc', 'serre', 'serre-chop'];
export const MODE_LABEL: Record<GameMode, string> = {
  blanc: 'Rami blanc',
  serre: 'Rami serré',
  'serre-chop': 'Rami serré CHOP obligatoire',
};

const SERRE: Partial<GameConfig> = {
  chopObligatoire: false,
  malusChopOuverture: 50,
  malusChopOuvertureActif: true,
  malusChopJoueurOuvertActif: false,
  chopSeulementOuverture: true,
  chopCarteObligatoireAJouer: true,
  tierceObligatoire: true,
  suiteOuverture: undefined,
  viergeOuverture: undefined,
  ramiDirect: false,
  derniereCarte: true,
};
export const MODE_PRESETS: Record<GameMode, Partial<GameConfig>> = {
  blanc: {
    chopObligatoire: false,
    malusChopOuverture: 0,
    malusChopOuvertureActif: false,
    malusChopJoueurOuvertActif: false,
    chopSeulementOuverture: false,
    chopCarteObligatoireAJouer: false,
    tierceObligatoire: true,
    suiteOuverture: 0,
    viergeOuverture: 0,
    ramiDirect: true,
    derniereCarte: false,
  },
  serre: SERRE,
  'serre-chop': { ...SERRE, chopObligatoire: true },
};

export function isGameMode(value: unknown): value is GameMode {
  return typeof value === 'string' && (GAME_MODES as string[]).includes(value);
}

/** Writes the preset of `mode`; the settings it does not list are kept. */
export function applyMode(config: GameConfig, mode: GameMode): GameConfig {
  return { ...config, ...MODE_PRESETS[mode], mode };
}

/** Rami blanc always plays rami direct. */
export function enforceMode(config: GameConfig): GameConfig {
  return config.mode === 'blanc' && !config.ramiDirect ? { ...config, ramiDirect: true } : config;
}

/** Changes one setting; a preset value that no longer matches drops the mode label ("Personnalisé"). */
export function updateRule<K extends keyof GameConfig>(config: GameConfig, key: K, value: GameConfig[K]): GameConfig {
  if (config.mode === 'blanc' && key === 'ramiDirect') return config;
  const next = { ...config, [key]: value };
  const preset = config.mode ? MODE_PRESETS[config.mode] : undefined;
  if (preset && key in preset && preset[key] !== value) delete next.mode;
  return next;
}

/** 1.8.2: the malus a CHOP gives to the previous player, by the state of the one who chops. */
export function chopMalus(config: GameConfig, opened: boolean): number {
  // 1.8.3: no CHOP malus in 2 contre 2, whatever the settings say.
  if (config.variant === 'teams') return 0;
  if (opened) return config.malusChopJoueurOuvertActif ? config.malusChopJoueurOuvert : 0;
  return config.malusChopOuvertureActif === false ? 0 : config.malusChopOuverture;
}

/** Natural points an opening needs (VIERGE). */
export function viergeThreshold(config: GameConfig): number {
  return config.viergeOuverture ?? INITIAL_THRESHOLDS[config.playerCount];
}

/** SUITE at the start of a round; 0 stays 0 for the whole round. */
export function initialSuite(config: GameConfig): number {
  return config.suiteOuverture ?? INITIAL_THRESHOLDS[config.playerCount];
}

/** Review 1.6.0: the reasons shown when the new rules refuse something (spec §1). */
export const RAMI_DIRECT_REFUSAL =
  "Rami direct : l’ouverture doit sortir ce tour. Posez toutes vos cartes ou touchez « ↩️ Reprendre ».";
export const DERNIERE_CARTE_REASON = "Dernière carte : pas de CHOP, piochez.";
