'use client';

/** Shown when a game is about to start or continue without a server connection. */
export default function OfflineGate({ onRetry, onCancel }: { onRetry: () => void; onCancel: () => void }) {
  return (
    <div role="alertdialog" aria-modal="true" aria-label="Connexion requise" data-offline-gate
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/95 p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl bg-slate-800 p-6 text-center">
        <span className="text-4xl" aria-hidden="true">📶</span>
        <p className="text-lg font-bold text-amber-300">Connexion internet requise pour jouer</p>
        <p className="text-sm text-slate-300">Active le Wi-Fi ou les données mobiles, puis réessaie.</p>
        <div className="flex w-full gap-3">
          <button onClick={onRetry} className="btn-primary flex-1 py-2.5">Réessayer</button>
          <button onClick={onCancel} className="btn-secondary flex-1 py-2.5">Retour</button>
        </div>
      </div>
    </div>
  );
}
