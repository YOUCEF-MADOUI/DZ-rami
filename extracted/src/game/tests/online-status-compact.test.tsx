// 1.4.1: during a game the connection lines shrink to "● En ligne"; command
// errors show for 4 s; connection problems stay fully visible.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import OnlineStatus, { onlineStatusDetails, type OnlineStatusProps } from '@/components/online/OnlineStatus';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  host = null;
  root = null;
  vi.useRealTimers();
});
const base: OnlineStatusProps = {
  inGame: true, connected: true, connectionError: '', transport: 'websocket',
  connectionDetail: 'Connecté en temps réel.', error: '', errorSerial: 0, lastFailure: '', notice: '',
  canRetry: false, onReconnect: () => {}, onRetry: () => {},
};
function render(p: Partial<OnlineStatusProps>) {
  if (!host) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(<OnlineStatus {...base} {...p} />));
}

describe('OnlineStatus in a game', () => {
  it('is a single "● En ligne" line and keeps the transport marker', () => {
    render({});
    const visible = host!.querySelector('[data-online-compact]')!;
    expect(visible.textContent).toBe('● En ligne');
    expect(host!.querySelector('[data-online-transport="websocket"]')).toBeTruthy();
    expect(host!.querySelector('[data-online-connected="true"]')).toBeTruthy();
    expect(host!.textContent).not.toContain('Connecté en temps réel.');
  });

  it('shows a command error for 4 s only, and again when it happens again', () => {
    vi.useFakeTimers();
    render({ error: 'Action refusée par les règles du jeu.', errorSerial: 1 });
    expect(host!.querySelector('[role="alert"]')?.textContent).toContain('Action refusée');
    act(() => { vi.advanceTimersByTime(4000); });
    expect(host!.querySelector('[role="alert"]')).toBeNull();
    render({ error: 'Action refusée par les règles du jeu.', errorSerial: 1 });
    expect(host!.querySelector('[role="alert"]')).toBeNull();
    render({ error: 'Action refusée par les règles du jeu.', errorSerial: 2 });
    expect(host!.querySelector('[role="alert"]')).toBeTruthy();
  });

  it('keeps the full banner when the connection is lost', () => {
    render({ connected: false, transport: undefined, connectionDetail: 'Connexion perdue.' });
    expect(host!.querySelector('[data-online-compact]')).toBeNull();
    expect(host!.textContent).toContain('Reconnecter');
    expect(host!.textContent).toContain('Connexion perdue.');
  });

  it('keeps the full banner outside a game', () => {
    render({ inGame: false });
    expect(host!.textContent).toContain('Session vérifiée');
    expect(host!.textContent).toContain('Connecté en temps réel.');
  });
});

describe('onlineStatusDetails', () => {
  it('lists the connection lines for the ⓘ panel', () => {
    expect(onlineStatusDetails(base)).toEqual([
      '● Connecté',
      'Session vérifiée (connexion sécurisée en temps réel)',
      'Connecté en temps réel.',
    ]);
  });
});
