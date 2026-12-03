'use client';
import { useEffect, useState } from 'react';
import { markTutorialSeen, tutorialSeen } from '@/game/ui/prefs';

const CARDS: { icon: string; title: string; body: string[] }[] = [
  {
    icon: '🃏',
    title: 'Bienvenue sur DZ-rami',
    body: [
      'Joue au rami algérien en solo contre les robots, en 2 contre 2 avec un partenaire, ou en multijoueur en ligne avec tes amis.',
    ],
  },
  {
    icon: '📶',
    title: 'Voix et caméra : connecte-toi en Wi-Fi',
    body: [
      'En 4G, la voix et la caméra ne passent généralement pas : les joueurs en 4G ne pourront pas entendre ni être entendus, ni voir ni être vus.',
      'Le jeu, lui, marche en Wi-Fi comme en 4G.',
      'La caméra consomme environ 1 Mo par minute et par caméra affichée.',
    ],
  },
  {
    icon: 'ⓘ',
    title: 'Besoin d’aide en partie ?',
    body: ['Touche le bouton ⓘ pendant la partie : il donne les infos du moment et des astuces.'],
  },
];

/** 1.5.0: 3 short cards, « Suivant » / « Passer », the last one « C'est parti ». */
export default function Tutorial({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const card = CARDS[index];
  const last = index === CARDS.length - 1;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3" role="dialog" aria-modal="true" aria-label="Tutoriel">
      <div data-tutorial className="tutorial-card w-full max-w-sm max-h-full overflow-y-auto rounded-2xl border border-amber-700/60 bg-slate-900 p-5 text-center shadow-2xl">
        <div className="text-4xl" aria-hidden="true">{card.icon}</div>
        <h2 className="mt-2 text-lg font-black text-amber-300">{card.title}</h2>
        {card.body.map(line => (
          <p key={line} className="mt-2 text-sm text-slate-200">{line}</p>
        ))}
        <div className="mt-3 flex justify-center gap-1.5" aria-hidden="true">
          {CARDS.map((c, i) => (
            <span key={c.title} className={`h-1.5 w-5 rounded-full ${i === index ? 'bg-amber-400' : 'bg-slate-600'}`} />
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          {!last && (
            <button onClick={onDone} className="btn-secondary flex-1 py-2">Passer</button>
          )}
          <button onClick={() => (last ? onDone() : setIndex(index + 1))} className="btn-primary flex-1 py-2">
            {last ? "C'est parti" : 'Suivant'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shown once per device at start-up (app and web). Remount it to re-read the preference. */
export function StartupTutorial() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Read after mount: the static export is rendered without localStorage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(!tutorialSeen());
  }, []);
  if (!open) return null;
  return <Tutorial onDone={() => { markTutorialSeen(); setOpen(false); }} />;
}
