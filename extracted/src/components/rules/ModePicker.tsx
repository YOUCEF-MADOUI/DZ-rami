"use client";
import type { GameConfig } from "@/game/core/types";
import { GAME_MODES, MODE_LABEL, applyMode } from "@/game/core/variants";

/**
 * 1.6.0: the three game modes. Choosing one writes its defaults into the
 * rules; changing a preset value afterwards shows "Personnalisé".
 */
export default function ModePicker({
  config,
  onChange,
  readOnly = false,
}: {
  config: GameConfig;
  onChange: (config: GameConfig) => void;
  readOnly?: boolean;
}) {
  return (
    <div data-mode-picker>
      <h3 className="text-sm font-bold text-amber-400 uppercase tracking-wider mb-2">
        Mode de jeu
      </h3>
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
        {GAME_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            data-mode={mode}
            aria-pressed={config.mode === mode}
            disabled={readOnly}
            onClick={() => onChange(applyMode(config, mode))}
            className={`rounded-lg px-3 py-2 text-sm font-bold border ${config.mode === mode ? "bg-amber-500 text-slate-900 border-amber-400" : "bg-slate-800 text-slate-200 border-slate-600"} disabled:opacity-60`}
          >
            {MODE_LABEL[mode]}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-slate-400 mt-1">
        {config.mode
          ? "Les réglages du mode sont remplis ci-dessous ; tu peux encore les changer."
          : "Personnalisé : les réglages ne correspondent à aucun mode."}
      </p>
    </div>
  );
}
