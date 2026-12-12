// 1.8.1: the home menu no longer has « Amis et joueurs en ligne » (the bubble does it).
import { afterEach, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import HomeScreen from '@/components/HomeScreen';
import { DEFAULT_CONFIG } from '../core/types';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});

it('the home menu has no « Amis et joueurs en ligne » button', async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const props = { onStartSolo: () => {}, onStartMulti: () => {}, onSettings: () => {}, onPlayers: () => {}, config: DEFAULT_CONFIG };
  await act(async () => { root!.render(<HomeScreen {...(props as unknown as React.ComponentProps<typeof HomeScreen>)} />); });
  expect(host.textContent).not.toContain('Amis et joueurs en ligne');
  expect(host.querySelector('[data-open-players]')).toBeNull();
  expect(readFileSync('src/app/page.tsx', 'utf8')).not.toContain('onPlayers=');
});
