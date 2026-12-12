// 1.8.1: from a player's name, mute (or hear again) only that player's voice.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PlayerVoiceToggle } from '@/components/VoiceControls';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});

describe('PlayerVoiceToggle', () => {
  it('mutes then restores one player’s voice', () => {
    const muted = new Set<string>();
    const mesh = {
      mutePlayer: vi.fn((id: string, on: boolean) => { if (on) muted.add(id); else muted.delete(id); }),
      playerMuted: (id: string) => muted.has(id),
    };
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<PlayerVoiceToggle mesh={mesh} playerId="player-2" name="Bob" />));
    const button = () => host!.querySelector('[data-player-voice]') as HTMLButtonElement;
    expect(button().textContent).toContain('Couper la voix de Bob');
    act(() => button().click());
    expect(mesh.mutePlayer).toHaveBeenCalledWith('player-2', true);
    expect(button().textContent).toContain('Réactiver la voix de Bob');
    expect(button().getAttribute('aria-pressed')).toBe('true');
    act(() => button().click());
    expect(mesh.mutePlayer).toHaveBeenLastCalledWith('player-2', false);
    expect(button().textContent).toContain('Couper la voix de Bob');
  });
});
