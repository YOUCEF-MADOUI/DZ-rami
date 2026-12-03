// 1.4.1: 🎤 toggle in the top bar (tap on / tap off), mute toggle and unavailable notices.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import VoiceControls from '@/components/VoiceControls';
import VoiceMicToggle from '@/components/VoiceMicToggle';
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
const micButton = () => host!.querySelector('[data-voice-mic]') as HTMLButtonElement;
const tap = () => act(async () => { micButton().click(); await Promise.resolve(); await Promise.resolve(); });

describe('VoiceMicToggle', () => {
  it('one tap opens the mic (🔴), another tap closes it', async () => {
    const mesh = fakeMesh();
    mount(<VoiceMicToggle mesh={mesh} />);
    expect(micButton().textContent).toContain('🎤');
    expect(micButton().getAttribute('aria-pressed')).toBe('false');
    await tap();
    expect(mesh.talk).toHaveBeenLastCalledWith(true);
    expect(micButton().textContent).toContain('🔴');
    expect(micButton().getAttribute('aria-pressed')).toBe('true');
    await tap();
    expect(mesh.talk).toHaveBeenLastCalledWith(false);
    expect(micButton().textContent).toContain('🎤');
  });

  it('closes the mic when the app goes to the background', async () => {
    const mesh = fakeMesh();
    mount(<VoiceMicToggle mesh={mesh} />);
    await tap();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve(); });
    hidden.mockRestore();
    expect(mesh.talk).toHaveBeenLastCalledWith(false);
    expect(micButton().textContent).toContain('🎤');
  });

  it('closes the mic when leaving the table', async () => {
    const mesh = fakeMesh();
    mount(<VoiceMicToggle mesh={mesh} />);
    await tap();
    act(() => root!.unmount());
    root = null;
    expect(mesh.talk).toHaveBeenLastCalledWith(false);
  });

  it('closing while the mic is still opening releases it once it opens', async () => {
    // Like VoiceMesh: talk(false) does nothing while the mic is still opening.
    let resolve: () => void = () => {};
    let opened = false;
    let live = false;
    const talk = vi.fn(async (on: boolean) => {
      if (on) {
        await new Promise<void>(r => { resolve = r; });
        opened = true;
        live = true;
      } else if (opened) live = false;
      return 'ok' as const;
    });
    mount(<VoiceMicToggle mesh={{ talk } as never} />);
    await tap();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve(); });
    hidden.mockRestore();
    await act(async () => { resolve(); await new Promise(r => setTimeout(r, 0)); });
    expect(live).toBe(false);
    expect(micButton().textContent).toContain('🎤');
  });

  it('a refused microphone shows 🎤🚫 and how to allow it', async () => {
    mount(<VoiceMicToggle mesh={fakeMesh('denied')} />);
    await tap();
    expect(micButton().textContent).toContain('🎤🚫');
    expect(host!.textContent).toContain('micro');
  });
});

describe('VoiceControls', () => {
  it('has no hold-to-talk button any more', () => {
    mount(<VoiceControls mesh={fakeMesh()} unavailable={[]} />);
    expect(host!.querySelector('[data-voice-talk]')).toBeNull();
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
