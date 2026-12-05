'use client';
/** 1.7.0: the playable tutorials, grouped by mode, with a complete course per mode. */
import { useState } from 'react';
import { GAME_MODES, MODE_LABEL } from '@/game/core/variants';
import { courseOf, type TutorialScenario } from '@/game/tutorial/scenarios';
import TutorialGame from './TutorialGame';

export default function TutorialScreen({ onBack }: { onBack: () => void }) {
  const [queue, setQueue] = useState<TutorialScenario[] | null>(null);
  if (queue) return <TutorialGame queue={queue} onExit={() => setQueue(null)} />;

  return (
    <main className="min-h-screen p-4 max-w-lg mx-auto space-y-4" data-tutorial-list>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="btn-secondary px-3 py-1.5 text-sm">← Retour</button>
        <h1 className="text-xl font-bold text-amber-300">📘 Tutoriel</h1>
      </div>
      <p className="text-sm text-slate-300">
        De vraies tables préparées : une consigne à la fois, c’est vous qui jouez. Les robots attendent.
      </p>
      {GAME_MODES.map(mode => {
        const course = courseOf(mode);
        return (
          <section key={mode} data-tutorial-mode={mode} className="rounded-2xl bg-slate-800/80 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <h2 className="font-bold text-white">{MODE_LABEL[mode]}</h2>
              <button type="button" onClick={() => setQueue(course)} className="btn-primary ml-auto text-xs px-3 py-1.5">
                ▶ Tutoriel complet
              </button>
            </div>
            <ul className="space-y-1">
              {course.map(scene => (
                <li key={scene.id}>
                  <button type="button" data-tutorial-scene={scene.id} onClick={() => setQueue([scene])}
                    className="w-full text-left rounded-lg bg-slate-700/70 hover:bg-slate-600 px-3 py-2">
                    <span className="block text-sm font-semibold text-white">{scene.title}</span>
                    <span className="block text-[11px] text-slate-300">{scene.summary}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </main>
  );
}
