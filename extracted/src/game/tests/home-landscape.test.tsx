// 1.5.0: landscape home screen — logo left, buttons right (scrolling if needed),
// so « Paramètres » and « Partager le jeu » are always reachable.
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import HomeScreen from '@/components/HomeScreen';
import { DEFAULT_CONFIG } from '../core/types';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('home screen in landscape', () => {
  it('groups the menu buttons in [data-home-actions] under a .home-screen root', async () => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(<HomeScreen onStartSolo={() => {}} onStartMulti={() => {}} onSettings={() => {}} onShare={() => {}} config={DEFAULT_CONFIG} />);
    });
    const screen = host.querySelector('.home-screen');
    expect(screen).not.toBeNull();
    const actions = screen!.querySelector('[data-home-actions]');
    expect(actions).not.toBeNull();
    const labels = Array.from(actions!.querySelectorAll('button')).map(b => b.textContent ?? '');
    expect(labels.some(l => l.includes('Paramètres'))).toBe(true);
    expect(labels.some(l => l.includes('Partager le jeu'))).toBe(true);
  });

  it('lays the home screen out in a row, actions scrolling, on landscape phones', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
    const blocks = css.split('@media').filter(b => /orientation:\s*landscape\)\s*and\s*\(max-height:\s*500px\)/.test(b));
    const home = blocks.find(b => b.includes('.home-screen'));
    expect(home).toBeDefined();
    expect(home!).toMatch(/\.home-screen\s*\{[^}]*flex-direction:\s*row/);
    expect(home!).toMatch(/\[data-home-actions\]\s*\{[^}]*overflow-y:\s*auto/);
  });
});
