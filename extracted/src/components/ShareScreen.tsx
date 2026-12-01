'use client';
import { useEffect, useState } from 'react';
import { isNativeApp } from '@/game/native/platform';
import { SHARE_URL, copyLink, qrSvg, shareGame, type ShareEnv } from '@/game/share/share';

/** What this device can do: the native share sheet in the app, the browser's elsewhere. */
function runtimeEnv(): ShareEnv {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return {
    capacitorShare: isNativeApp()
      ? async (o) => (await import('@capacitor/share')).Share.share(o)
      : undefined,
    navigatorShare: nav?.share ? (data) => nav.share(data) : undefined,
    clipboard: nav?.clipboard,
  };
}

/** "Invite tes amis": QR code to the download page, share sheet, copy link. */
export default function ShareScreen({ onClose, env }: { onClose: () => void; env?: ShareEnv }) {
  const [qr, setQr] = useState('');
  const [note, setNote] = useState<'copied' | 'manual' | null>(null);

  useEffect(() => {
    let live = true;
    qrSvg(SHARE_URL).then(svg => { if (live) setQr(svg); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const send = async () => {
    const outcome = await shareGame(env ?? runtimeEnv());
    setNote(outcome === 'copied' || outcome === 'manual' ? outcome : null);
  };
  const copy = async () => setNote(await copyLink((env ?? runtimeEnv()).clipboard));

  return (
    <div role="dialog" aria-modal="true" aria-label="Invite tes amis" data-share-screen
      className="fixed inset-0 z-[55] overflow-y-auto bg-slate-950/95">
      {/* min-h-full + my-auto: centred when it fits, scrollable from the top when it does not. */}
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="share-card flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl border-2 border-amber-700/60 bg-[#1a5c2e] p-5 text-center">
          <div className="share-qr-side flex flex-col items-center gap-2">
            <h2 className="text-2xl font-bold text-amber-300">Invite tes amis 🃏</h2>
            <div data-share-qr aria-label="QR code vers la page de téléchargement"
              className="w-48 max-w-full rounded-xl bg-white p-2 [&>svg]:h-auto [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: qr }} />
            <p className="text-sm text-slate-100">Scanne pour télécharger</p>
            <p className="select-all font-mono text-white">rami.livereon.com/android</p>
          </div>
          <div className="share-actions flex w-full flex-col gap-3">
            <button onClick={() => void send()} className="btn-primary w-full py-3">📤 Envoyer le lien</button>
            <button onClick={() => void copy()} className="btn-secondary w-full py-3">📋 Copier le lien</button>
            {note === 'copied' && <p aria-live="polite" className="text-sm font-bold text-emerald-200">Lien copié</p>}
            {note === 'manual' && (
              <p data-share-manual className="w-full select-all break-all rounded bg-slate-900/60 p-2 text-sm text-white">{SHARE_URL}</p>
            )}
            <button onClick={onClose} className="btn-secondary w-full py-2.5">Fermer</button>
          </div>
        </div>
      </div>
    </div>
  );
}
