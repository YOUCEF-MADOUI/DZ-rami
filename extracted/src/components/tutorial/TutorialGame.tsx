'use client';
/**
 * 1.7.0: a prepared table with one instruction at a time. The robots are paused;
 * the step advances only when the expected action shows in the game (read from
 * the same `onPersist` snapshots the solo save uses).
 */
import { useCallback, useEffect, useState } from 'react';
import GameScreen from '../GameScreen';
import type { SoloSession } from '@/game/core/solo-storage';
import { advanceStep, type TutorialScenario } from '@/game/tutorial/scenarios';

interface Props {
  /** The scenes to play, in order (one scene, or a whole mode course). */
  queue: TutorialScenario[];
  onExit: () => void;
}

export default function TutorialGame({ queue, onExit }: Props) {
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const [step, setStep] = useState(0);
  const [folded, setFolded] = useState(false);
  const scenario = queue[index];

  const onPersist = useCallback((session: SoloSession) => {
    setStep(current => advanceStep(scenario, current, { state: session.state, lockedSets: session.view.lockedSets }));
  }, [scenario]);

  const restart = () => { setRun(r => r + 1); setStep(0); setFolded(false); };
  const next = () => { setIndex(i => i + 1); setRun(r => r + 1); setStep(0); setFolded(false); };

  // The instruction sits over the discard area (its bottom on the dock's bottom):
  // the seats and names at the top, the hand and its buttons below stay free.
  const [bottom, setBottom] = useState<number | null>(null);
  useEffect(() => {
    let frame = 0;
    const place = () => {
      const dock = document.querySelector('[data-discard-hub]');
      const rect = dock?.getBoundingClientRect();
      setBottom(rect && rect.height > 0 ? Math.max(8, Math.round(window.innerHeight - rect.bottom)) : null);
      frame = window.requestAnimationFrame(place);
    };
    place();
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const finished = step >= scenario.steps.length;
  const last = index === queue.length - 1;

  return (
    <>
      <GameScreen
        key={`${scenario.id}-${run}`}
        config={scenario.state.config}
        playerNames={scenario.state.players.map(p => p.name)}
        initialState={scenario.state}
        initialView={scenario.view}
        onPersist={onPersist}
        onBack={onExit}
        paused
      />
      <section
        data-tutorial-banner
        role="status"
        aria-live="polite"
        style={bottom === null ? { top: '3rem' } : { bottom }}
        className="fixed left-1/2 -translate-x-1/2 z-[35] w-[min(94vw,30rem)] rounded-2xl border border-amber-400/70 bg-slate-900/95 shadow-xl p-2.5 text-[13px] leading-snug text-slate-100"
      >
        <div className="flex items-center gap-2 mb-1">
          <span className="font-bold text-amber-300">📘 {scenario.title}</span>
          {queue.length > 1 && <span className="text-[11px] text-slate-400">scène {index + 1}/{queue.length}</span>}
          <span className="ml-auto flex gap-1">
            <button type="button" onClick={() => setFolded(f => !f)} className="btn-secondary text-[11px] px-2 py-0.5" aria-label={folded ? 'Afficher la consigne' : 'Réduire la consigne'}>{folded ? '▸' : '▾'}</button>
            <button type="button" onClick={restart} className="btn-secondary text-[11px] px-2 py-0.5" aria-label="Recommencer" title="Recommencer">↺</button>
            <button type="button" onClick={onExit} className="btn-secondary text-[11px] px-2 py-0.5" aria-label="Quitter le tutoriel">✕</button>
          </span>
        </div>
        {!folded && (finished ? (
          <div data-tutorial-done>
            <p className="text-green-300 font-semibold">✅ Bravo !</p>
            <p className="mt-1">{scenario.outro}</p>
            <div className="mt-2 flex gap-2">
              {!last && <button type="button" onClick={next} className="btn-primary text-xs px-3 py-1.5">Scène suivante ▶</button>}
              <button type="button" onClick={onExit} className={`${last ? 'btn-primary' : 'btn-secondary'} text-xs px-3 py-1.5`}>{last ? 'Terminer' : 'Retour à la liste'}</button>
            </div>
          </div>
        ) : (
          <div>
            <p className="text-[11px] text-slate-400">Étape {step + 1}/{scenario.steps.length}</p>
            <p data-tutorial-step className="mt-0.5">{scenario.steps[step].text}</p>
            <p className="mt-1 text-[11px] text-slate-400">Une erreur ? Touchez ↺ pour recommencer la scène.</p>
          </div>
        ))}
      </section>
    </>
  );
}
