// Review 1.6.0: a refused rami-direct discard and a CHOP blocked by "dernière
// carte" both say why (spec §1).
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import OnlineGameScreen from '@/components/online/OnlineGameScreen';
import { DERNIERE_CARTE_REASON, RAMI_DIRECT_REFUSAL } from '@/game/core/variants';
import { ruleRefusal } from '@/game/core/engine';
import { roomWithTable } from './online-room-fixture';
import { card, lay, playingState } from './engine-fixture';
import type { RoomView } from '@/game/online/protocol';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { if (root) act(() => root!.unmount()); host?.remove(); root = null; });

describe('rule messages', () => {
  it('a rami direct discard that would leave cards gets the rami direct reason', () => {
    const hand = [card('2', 'hearts'), card('3', 'hearts'), card('4', 'hearts'), card('9', 'clubs'), card('7', 'diamonds')];
    const state = lay(playingState({ playerCount: 2, ramiDirect: true, suiteOuverture: 0, viergeOuverture: 0 }, [hand, [card('K', 'spades')]]),
      [{ ids: ['2h', '3h', '4h'], type: 'tierce' }]);
    expect(ruleRefusal(state, '9c')).toBe(RAMI_DIRECT_REFUSAL);
    expect(RAMI_DIRECT_REFUSAL).toContain('Rami direct');
  });

  it('online: with one card and dernière carte, the CHOP shows its reason', () => {
    const base = roomWithTable();
    const g = base.game!;
    const room = { ...base, game: { ...g, config: { ...g.config, derniereCarte: true }, currentPlayerId: base.viewerId, turnPhase: 'must_draw',
      localHand: g.localHand.slice(0, 1), actions: { returnableCarreIds: [], possibleJokerRecoveries: [], ...(g.actions ?? {}), canChop: false, canDraw: true } } } as unknown as RoomView;
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    act(() => { root!.render(<OnlineGameScreen room={room} disabled={false} send={async () => true} onBack={() => {}} onLeave={() => {}} onClaimHost={() => {}} />); });
    const blocked = host.querySelector<HTMLButtonElement>('[data-chop-blocked]')!;
    expect(blocked.disabled).toBe(true);
    expect(blocked.title || blocked.textContent).toContain(DERNIERE_CARTE_REASON.split(' :')[0]);
  });
});
