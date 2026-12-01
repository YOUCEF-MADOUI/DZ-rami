// UpdateGate: blocks the app on Android while an update is required.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import UpdateGate from '@/components/UpdateGate';
import { UpdateFlow } from '@/game/update/flow';
import type { ApkUpdaterPlugin } from '@/game/update/updater';
import type { UpdateManifest } from '@/game/update/manifest';

const M: UpdateManifest = { versionCode: 4, versionName: '1.3.0', apkUrl: 'https://x/dz.apk', sha256: 'a'.repeat(64) };
const w = window as unknown as { Capacitor?: unknown };
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  delete w.Capacitor;
});

const noUpdater = {} as ApkUpdaterPlugin;
async function mount(manifest: UpdateManifest | null, local = 3) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const flowFactory = (onChange: ConstructorParameters<typeof UpdateFlow>[1]) =>
    new UpdateFlow({ localCode: async () => local, fetchManifest: async () => manifest, updater: noUpdater }, onChange);
  await act(async () => {
    root!.render(<UpdateGate flowFactory={flowFactory}><p data-app>Accueil</p></UpdateGate>);
    await new Promise(r => setTimeout(r, 0));
  });
  return host;
}

describe('UpdateGate', () => {
  it('on the web shows the app at once, without checking', async () => {
    const el = await mount(M);
    expect(el.querySelector('[data-app]')).not.toBeNull();
    expect(el.textContent).not.toContain('Mise à jour obligatoire');
  });

  it('on Android blocks the app while an update is required', async () => {
    w.Capacitor = { isNativePlatform: () => true };
    const el = await mount(M);
    expect(el.querySelector('[data-app]')).toBeNull();
    expect(el.textContent).toContain('Mise à jour obligatoire');
    expect(el.textContent).toContain('DZ-rami 1.3.0 est disponible');
    expect(Array.from(el.querySelectorAll('button')).map(b => b.textContent)).toEqual(['Mettre à jour']);
  });

  it('on Android shows the app when up to date', async () => {
    w.Capacitor = { isNativePlatform: () => true };
    const el = await mount(M, 4);
    expect(el.querySelector('[data-app]')).not.toBeNull();
  });
});
