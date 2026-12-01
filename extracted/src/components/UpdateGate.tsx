'use client';
/**
 * Mandatory update screen, mounted above the whole app. On the web it does
 * nothing (the site is always up to date). In the Android app it checks
 * version.json at each launch and blocks the app until the update is installed.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isNativeApp } from '@/game/native/platform';
import { fetchManifest } from '@/game/update/manifest';
import { UpdateFlow, parseBuild, type UpdateState } from '@/game/update/flow';

type FlowFactory = (onChange: (state: UpdateState) => void) => UpdateFlow;

async function defaultFlow(onChange: (state: UpdateState) => void): Promise<UpdateFlow> {
  const [{ App }, { ApkUpdater }] = await Promise.all([import('@capacitor/app'), import('@/game/update/updater')]);
  return new UpdateFlow(
    {
      localCode: async () => parseBuild((await App.getInfo()).build),
      fetchManifest: () => fetchManifest((input, init) => globalThis.fetch(input, init)),
      updater: ApkUpdater,
    },
    onChange,
  );
}

export default function UpdateGate({ children, flowFactory }: { children: ReactNode; flowFactory?: FlowFactory }) {
  const [native] = useState(isNativeApp);
  const [state, setState] = useState<UpdateState>(native ? { step: 'checking' } : { step: 'ok' });
  const flow = useRef<UpdateFlow | null>(null);

  useEffect(() => {
    if (!native) return;
    let stopped = false;
    let offResume: (() => void) | null = null;
    void (async () => {
      const f = flowFactory ? flowFactory(setState) : await defaultFlow(setState);
      if (stopped) return;
      flow.current = f;
      await f.start();
      if (flowFactory || stopped) return;
      const { App } = await import('@capacitor/app');
      const handle = await App.addListener('resume', () => void flow.current?.resumed());
      offResume = () => void handle.remove();
      if (stopped) offResume();
    })();
    return () => {
      stopped = true;
      offResume?.();
    };
  }, [native, flowFactory]);

  if (state.step === 'ok') return <>{children}</>;
  return <UpdateScreen state={state} flow={flow} />;
}

function UpdateScreen({ state, flow }: { state: Exclude<UpdateState, { step: 'ok' }>; flow: React.RefObject<UpdateFlow | null> }) {
  const version = 'manifest' in state ? state.manifest.versionName : '';
  return (
    <main data-update-gate className="flex h-dvh flex-col items-center justify-center gap-5 bg-slate-950 p-6 text-center text-white">
      <span className="text-5xl" aria-hidden="true">🃏</span>
      {state.step === 'checking' ? (
        <p className="text-slate-300">Vérification de la version…</p>
      ) : (
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border-2 border-amber-700/60 bg-[#1a5c2e] p-6">
          <h1 className="text-2xl font-bold text-amber-300">Mise à jour obligatoire</h1>
          <p className="text-slate-100">DZ-rami {version} est disponible</p>

          {state.step === 'downloading' && (
            <div className="w-full" aria-live="polite">
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-900/60">
                <div className="h-full bg-amber-400 transition-[width]" style={{ width: `${state.percent}%` }} />
              </div>
              <p className="mt-2 text-sm text-slate-200 tabular-nums">Téléchargement… {state.percent} %</p>
            </div>
          )}

          {state.step === 'needs-permission' && (
            <>
              <p className="text-sm text-slate-100">Pour installer la mise à jour, autorise DZ-rami à installer des applications (une seule fois).</p>
              <button onClick={() => void flow.current?.openSettings()} className="btn-primary w-full py-3">Ouvrir le réglage</button>
            </>
          )}

          {state.step === 'installing' && <p className="text-sm text-slate-100">Appuie sur « Installer » dans la fenêtre d’Android.</p>}

          {state.step === 'error' && <p role="alert" className="text-sm text-red-200">{state.message}</p>}

          {(state.step === 'required' || state.step === 'error') && (
            <button onClick={() => void flow.current?.update()} className="btn-primary w-full py-3 text-lg">
              {state.step === 'error' ? 'Réessayer' : 'Mettre à jour'}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
