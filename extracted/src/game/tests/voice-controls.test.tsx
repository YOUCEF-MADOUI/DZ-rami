// "🎤 Parler" push-to-talk button, mute toggle and unavailable notices.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import VoiceControls from '@/components/VoiceControls';
import GameScreen from '@/components/GameScreen';
import { DEFAULT_CONFIG, type GameConfig } from '../core/types';
import { createInitialGameState, performDrawing, startNewRound } from '../core/engine';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
});
function mount(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}
function fakeMesh(result: 'ok' | 'denied' = 'ok') {
  let muted = false;
  return {
    talk: vi.fn(async () => result),
    muteOthers: vi.fn((on: boolean) => { muted = on; }),
    othersMuted: () => muted,
  };
}
const talkButton = () => host!.querySelector('[data-voice-talk]') as HTMLButtonElement;
const press = (type: string) => act(async () => { talkButton().dispatchEvent(new Event(type, { bubbles: true })); await Promise.resolve(); });

describe('VoiceControls', () => {
  it('holding the button talks (🔴) and releasing stops', async () => {
    const mesh = fakeMesh();
    mount(<VoiceControls mesh={mesh} unavailable={[]} />);
    expect(talkButton().textContent).toContain('Parler');
    await press('pointerdown');
    expect(mesh.talk).toHaveBeenLastCalledWith(true);
    expect(talkButton().textContent).toContain('🔴');
    await press('pointerup');
    expect(mesh.talk).toHaveBeenLastCalledWith(false);
    expect(talkButton().textContent).toContain('Parler');
    await press('pointerdown');
    await press('pointercancel');
    expect(mesh.talk).toHaveBeenLastCalledWith(false);
  });

  it('a refused microphone shows 🎤🚫 and how to allow it', async () => {
    mount(<VoiceControls mesh={fakeMesh('denied')} unavailable={[]} />);
    await press('pointerdown');
    expect(talkButton().textContent).toContain('🎤🚫');
    expect(host!.textContent).toContain('micro');
  });

  it('mutes and unmutes the other players', () => {
    const mesh = fakeMesh();
    mount(<VoiceControls mesh={mesh} unavailable={[]} />);
    const toggle = host!.querySelector('[data-voice-mute]') as HTMLButtonElement;
    expect(toggle.textContent).toContain('🔊');
    act(() => toggle.click());
    expect(mesh.muteOthers).toHaveBeenCalledWith(true);
    expect(toggle.textContent).toContain('🔇');
  });

  it('says with whom the voice does not get through', () => {
    mount(<VoiceControls mesh={fakeMesh()} unavailable={['Karim']} />);
    expect(host!.textContent).toContain('Voix indisponible avec Karim');
  });
});

describe('local games', () => {
  it('have no voice button', () => {
    const config: GameConfig = { ...DEFAULT_CONFIG, playerCount: 3 };
    const s = { ...startNewRound(performDrawing(createInitialGameState(config, ['Vous', 'Amine', 'Karim']))), phase: 'playing' as const };
    mount(<GameScreen initialState={s} config={s.config} playerNames={s.players.map(p => p.name)} onBack={() => {}} />);
    expect(host!.querySelector('[data-voice]')).toBeNull();
  });
});
