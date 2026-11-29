// Which sound each game transition plays.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { soundEvents, frameFromView, type SoundFrame } from '../audio/sound-events';
import { playSound, setSoundOn, soundOn, __setAudioForTests } from '../audio/sounds';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import SettingsScreen from '@/components/SettingsScreen';
import { DEFAULT_CONFIG } from '../core/types';

const base: SoundFrame = {
  roundNumber: 1,
  phase: 'playing',
  currentPlayerId: 'ai1',
  discardCount: 3,
  handCounts: { me: 14, ai1: 14, ai2: 14 },
  roundWinnerIds: [],
  pristine: false,
};
const mine = (id: string) => id === 'me';
const names = (events: ReturnType<typeof soundEvents>) => events.map(e => `${e.name}@${e.volume}`);

describe('soundEvents', () => {
  it('discard by the AI plays discard softly', () => {
    const next = { ...base, discardCount: 4, handCounts: { ...base.handCounts, ai1: 13 }, currentPlayerId: 'ai2' };
    expect(names(soundEvents(base, next, mine))).toEqual(['discard@0.4']);
  });

  it('my own draw plays draw at full volume', () => {
    const prev = { ...base, currentPlayerId: 'me' };
    const next = { ...prev, handCounts: { ...prev.handCounts, me: 15 } };
    expect(names(soundEvents(prev, next, mine))).toEqual(['draw@1']);
  });

  it('the turn chime only sounds for me', () => {
    const toMe = { ...base, currentPlayerId: 'me', discardCount: 4, handCounts: { ...base.handCounts, ai1: 13 } };
    expect(names(soundEvents(base, toMe, mine))).toEqual(['discard@0.4', 'turn@1']);
    const toAi = { ...base, currentPlayerId: 'ai2' };
    expect(names(soundEvents(base, toAi, mine))).toEqual([]);
  });

  it('a new round plays the round jingle then the deal', () => {
    const next = { ...base, roundNumber: 2, discardCount: 0, handCounts: { me: 14, ai1: 15, ai2: 14 } };
    const events = soundEvents({ ...base, phase: 'round_end' }, next, mine);
    expect(events.map(e => e.name)).toEqual(['round', 'deal']);
    expect(events[1].delayMs).toBeGreaterThan(0);
  });

  it('a fresh game plays round and deal on first sight, a resumed one plays nothing', () => {
    expect(soundEvents(null, { ...base, pristine: true }, mine).map(e => e.name)).toEqual(['round', 'deal']);
    expect(soundEvents(null, base, mine)).toEqual([]);
  });

  it('my win plays victory, a loss plays nothing', () => {
    const won = { ...base, phase: 'round_end', roundWinnerIds: ['me'] };
    expect(soundEvents(base, won, mine).map(e => e.name)).toEqual(['victory']);
    const lost = { ...base, phase: 'round_end', roundWinnerIds: ['ai1'] };
    expect(soundEvents(base, lost, mine)).toEqual([]);
  });

  it('the same frame twice plays nothing', () => {
    expect(soundEvents(base, { ...base }, mine)).toEqual([]);
  });
});

describe('frameFromView', () => {
  it('counts the team partner as a winner in 2 contre 2', () => {
    const view = {
      config: { variant: 'teams' },
      phase: 'round_end',
      currentPlayerId: 'p1',
      discardPile: [{}, {}],
      players: [
        { id: 'p1', seat: 'south', handCount: 0 },
        { id: 'p2', seat: 'west', handCount: 5 },
        { id: 'p3', seat: 'north', handCount: 4 },
        { id: 'p4', seat: 'east', handCount: 6 },
      ],
      roundResults: [{ winnerId: 'p1' }],
    };
    const f = frameFromView(view as never, 1, false);
    expect(f.roundWinnerIds.sort()).toEqual(['p1', 'p3']);
    expect(f.discardCount).toBe(2);
    expect(f.handCounts.p2).toBe(5);
  });
});

describe('sounds', () => {
  beforeEach(() => window.localStorage.clear());

  it('is on by default and remembers when muted', () => {
    expect(soundOn()).toBe(true);
    setSoundOn(false);
    expect(soundOn()).toBe(false);
    expect(window.localStorage.getItem('dz-rami:sound')).toBe('off');
  });

  it('muted means nothing is played', () => {
    const play = vi.fn();
    __setAudioForTests(play);
    setSoundOn(false);
    playSound('discard', 1);
    expect(play).not.toHaveBeenCalled();
    setSoundOn(true);
    playSound('discard', 0.4);
    expect(play).toHaveBeenCalledWith('discard', 0.4);
    __setAudioForTests(null);
  });
});


describe('settings sound toggle', () => {
  it('switches sound off and remembers it', () => {
    window.localStorage.clear();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(SettingsScreen, { config: DEFAULT_CONFIG, onSave: () => {}, onBack: () => {} })));
    const toggle = host.querySelector('[data-sound-toggle]') as HTMLButtonElement;
    expect(toggle.textContent).toContain('Son activé');
    act(() => toggle.click());
    expect(toggle.textContent).toContain('Son coupé');
    expect(soundOn()).toBe(false);
    act(() => root.unmount());
    host.remove();
  });
});
