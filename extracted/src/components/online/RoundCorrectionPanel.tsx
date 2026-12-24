"use client";
import { useState } from "react";
import { ADJUST_MAX, ADJUST_STEP, type CorrectionBase } from "@/game/core/round-correction";
import { isTeamMode, scoreEntries, teamOf } from "@/game/core/team-rules";
import type { CorrectionOptions, OnlineAction, OnlineGame } from "@/game/online/protocol";

interface Props {
  game: OnlineGame;
  options: CorrectionOptions;
  disabled: boolean;
  send: (action: OnlineAction) => Promise<boolean | undefined>;
}

const CHOICES: { key: string; label: string; base: (playerId: string) => CorrectionBase }[] = [
  { key: "RS", label: "RS", base: (playerId) => ({ kind: "win", playerId, endType: "RS" }) },
  { key: "RJ", label: "RJ", base: (playerId) => ({ kind: "win", playerId, endType: "RJ" }) },
  { key: "F100", label: "Faute 100", base: (playerId) => ({ kind: "fault", playerId, points: 100 }) },
  { key: "F200", label: "Faute 200", base: (playerId) => ({ kind: "fault", playerId, points: 200 }) },
];

/** 1.8.6: the host prepares other scores for the last round, then asks the table. */
export default function RoundCorrectionPanel({ game, options, disabled, send }: Props) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<{ key: string; playerId: string } | null>(null);
  const [adjust, setAdjust] = useState<Record<string, number>>({});
  const last = game.roundResults.at(-1)!;
  const entries = scoreEntries(game);
  const base: CorrectionBase = choice ? CHOICES.find((c) => c.key === choice.key)!.base(choice.playerId) : { kind: "keep" };
  const baseScore = (id: string): number => {
    if (base.kind === "keep") return last.scores[id] ?? 0;
    if (base.kind === "win") return options[base.endType][base.playerId]?.[id] ?? 0;
    const player = game.players.find((p) => p.id === base.playerId)!;
    return id === (isTeamMode(game.config) ? teamOf(player) : player.id) ? base.points : 0;
  };
  const move = (id: string, step: number) =>
    setAdjust((a) => ({ ...a, [id]: Math.max(-ADJUST_MAX, Math.min(ADJUST_MAX, (a[id] ?? 0) + step)) }));
  const reset = () => { setChoice(null); setAdjust({}); };
  const touched = !!choice || Object.values(adjust).some((v) => v !== 0);

  if (!open)
    return (
      <button type="button" data-correct-round className="btn-secondary mt-4 min-h-11 px-4 text-sm" onClick={() => setOpen(true)}>
        ✏️ Modifier la manche {game.roundResults.length}
      </button>
    );
  return (
    <section data-correction-panel aria-label="Modifier la dernière manche" className="mt-4 max-w-xl rounded-xl bg-slate-800 p-4 text-sm text-slate-200">
      <h3 className="font-bold text-amber-400">✏️ Modifier la manche {game.roundResults.length}</h3>
      <p className="mt-1 text-xs text-slate-400">Le nouveau score compte seulement si tous les joueurs votent Oui.</p>

      <div className="mt-3 space-y-3">
        {game.players.map((p) => (
          <div key={p.id}>
            <p className="font-bold">{p.name}</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {CHOICES.map((c) => {
                const on = choice?.key === c.key && choice.playerId === p.id;
                return (
                  <button
                    key={c.key}
                    type="button"
                    data-correction={`${c.key}:${p.id}`}
                    aria-pressed={on}
                    onClick={() => { setChoice(on ? null : { key: c.key, playerId: p.id }); setAdjust({}); }}
                    className={`min-h-11 rounded-lg px-3 text-xs font-bold ${on ? "bg-amber-500 text-slate-950" : "bg-slate-700 text-slate-200"}`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <h4 className="mt-4 font-bold text-amber-400">Points de la manche</h4>
      {entries.map((e) => {
        const before = last.scores[e.id] ?? 0, after = baseScore(e.id) + (adjust[e.id] ?? 0);
        return (
          <div key={e.id} className="flex items-center justify-between gap-2 border-b border-slate-700 py-2">
            <span className="min-w-0 break-words">{e.name}</span>
            <span className="flex flex-shrink-0 items-center gap-2">
              <button type="button" data-adjust={`-:${e.id}`} aria-label={`Enlever 10 à ${e.name}`} onClick={() => move(e.id, -ADJUST_STEP)} className="h-11 w-12 rounded-lg bg-slate-700 font-bold">−10</button>
              <span data-corrected-score={e.id} className={`w-20 text-center font-mono font-bold ${after === before ? "text-slate-300" : "text-amber-400"}`}>
                {after === before ? before : `${before} → ${after}`}
              </span>
              <button type="button" data-adjust={`+:${e.id}`} aria-label={`Ajouter 10 à ${e.name}`} onClick={() => move(e.id, ADJUST_STEP)} className="h-11 w-12 rounded-lg bg-slate-700 font-bold">+10</button>
            </span>
          </div>
        );
      })}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          data-propose-score
          disabled={disabled || !touched}
          onClick={() => void send({ type: "proposeScore", correction: { base, adjust } }).then((ok) => { if (ok) { reset(); setOpen(false); } })}
          className="btn-primary min-h-11 flex-1 px-4 py-2 text-sm"
        >
          Demander l’accord de tous
        </button>
        <button type="button" onClick={() => { reset(); setOpen(false); }} className="btn-secondary min-h-11 px-4 py-2 text-sm">Annuler</button>
      </div>
    </section>
  );
}
