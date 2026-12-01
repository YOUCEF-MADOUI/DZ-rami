// Mandatory update flow: check, download, permission, installer.
import { describe, it, expect, vi } from 'vitest';
import { UpdateFlow, parseBuild, type UpdateState } from '../update/flow';
import type { ApkUpdaterPlugin } from '../update/updater';
import type { UpdateManifest } from '../update/manifest';

const M: UpdateManifest = { versionCode: 4, versionName: '1.3.0', apkUrl: 'https://x/dz.apk', sha256: 'a'.repeat(64) };

function fakeUpdater(opts: { download?: Array<{ ok: true } | { ok: false; reason: 'corrupt' | 'network' }>; can?: boolean[] } = {}) {
  const downloads = [...(opts.download ?? [{ ok: true }])];
  const cans = [...(opts.can ?? [true])];
  let progress: ((p: { percent: number }) => void) | null = null;
  const u = {
    download: vi.fn(async () => {
      progress?.({ percent: 50 });
      return downloads.shift() ?? { ok: true };
    }),
    canInstall: vi.fn(async () => ({ value: cans.length > 1 ? cans.shift()! : cans[0] })),
    openInstallSettings: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
    addListener: vi.fn(async (_e: 'progress', cb: (p: { percent: number }) => void) => {
      progress = cb;
      return { remove: () => { progress = null; } };
    }),
  };
  return u as typeof u & ApkUpdaterPlugin;
}

function make(local: number, manifest: UpdateManifest | null, updater = fakeUpdater()) {
  const states: UpdateState[] = [];
  const flow = new UpdateFlow({ localCode: async () => local, fetchManifest: async () => manifest, updater }, s => states.push(s));
  return { flow, states, updater, last: () => states[states.length - 1] };
}

describe('UpdateFlow', () => {
  it('a newer manifest makes the update required', async () => {
    const t = make(3, M);
    await t.flow.start();
    expect(t.last()).toEqual({ step: 'required', manifest: M });
  });

  it('no manifest or an older one lets the player in', async () => {
    const a = make(3, null);
    await a.flow.start();
    expect(a.last()).toEqual({ step: 'ok' });
    const b = make(5, M);
    await b.flow.start();
    expect(b.last()).toEqual({ step: 'ok' });
  });

  it('download then installer when allowed', async () => {
    const t = make(3, M);
    await t.flow.start();
    await t.flow.update();
    expect(t.updater.download).toHaveBeenCalledWith({ url: M.apkUrl, sha256: M.sha256 });
    expect(t.updater.install).toHaveBeenCalledTimes(1);
    expect(t.last().step).toBe('installing');
  });

  it('reports download progress', async () => {
    const t = make(3, M);
    await t.flow.start();
    await t.flow.update();
    expect(t.states.some(s => s.step === 'downloading' && s.percent === 50)).toBe(true);
  });

  it('a corrupt file shows the corrupt message', async () => {
    const t = make(3, M, fakeUpdater({ download: [{ ok: false, reason: 'corrupt' }] }));
    await t.flow.start();
    await t.flow.update();
    expect(t.last()).toEqual({ step: 'error', manifest: M, message: 'Le fichier téléchargé est abîmé. Réessaie.' });
    expect(t.updater.install).not.toHaveBeenCalled();
  });

  it('a network failure shows the network message, and retrying downloads again', async () => {
    const t = make(3, M, fakeUpdater({ download: [{ ok: false, reason: 'network' }, { ok: true }] }));
    await t.flow.start();
    await t.flow.update();
    expect(t.last()).toEqual({ step: 'error', manifest: M, message: 'Téléchargement interrompu. Vérifie ta connexion puis réessaie.' });
    await t.flow.update();
    expect(t.updater.download).toHaveBeenCalledTimes(2);
    expect(t.last().step).toBe('installing');
  });

  it('asks for the permission, then installs when the player comes back allowed', async () => {
    const t = make(3, M, fakeUpdater({ can: [false, true] }));
    await t.flow.start();
    await t.flow.update();
    expect(t.last()).toEqual({ step: 'needs-permission', manifest: M });
    await t.flow.openSettings();
    expect(t.updater.openInstallSettings).toHaveBeenCalled();
    await t.flow.resumed();
    expect(t.updater.install).toHaveBeenCalledTimes(1);
    expect(t.last().step).toBe('installing');
  });

  it('coming back from the installer without installing stays blocking', async () => {
    const t = make(3, M);
    await t.flow.start();
    await t.flow.update();
    await t.flow.resumed();
    expect(t.last()).toEqual({ step: 'required', manifest: M });
  });

  it('resuming while already ok does nothing', async () => {
    const t = make(5, M);
    await t.flow.start();
    await t.flow.resumed();
    expect(t.last()).toEqual({ step: 'ok' });
  });
});


describe('parseBuild (version of the installed app)', () => {
  it('reads a positive integer build number', () => {
    expect(parseBuild('4')).toBe(4);
    expect(parseBuild(4)).toBe(4);
  });
  it.each(['', 'abc', '0', '-1', '4.2', undefined, null])('refuses %s instead of using 0', (raw) => {
    expect(() => parseBuild(raw)).toThrow();
  });
  it('an unreadable installed version lets the player in', async () => {
    const states: UpdateState[] = [];
    const flow = new UpdateFlow({ localCode: async () => parseBuild('oops'), fetchManifest: async () => M, updater: fakeUpdater() }, s => states.push(s));
    await flow.start();
    expect(states[states.length - 1]).toEqual({ step: 'ok' });
  });
});
