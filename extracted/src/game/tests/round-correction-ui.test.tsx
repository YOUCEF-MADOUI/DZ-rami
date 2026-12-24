// 1.8.6: panel of the host and voting card of the players.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import RoundCorrectionPanel from '@/components/online/RoundCorrectionPanel';
import ScoreVote from '@/components/online/ScoreVote';
import ScoreBoard from '@/components/ScoreBoard';
import { roomWithTable } from './online-room-fixture';

let root: Root | null = null, host: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); host?.remove(); root = null; });
function mount(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(el));
}
const click = (q: string) => act(() => (host.querySelector(q) as HTMLButtonElement).click());

function finished() {
  const room = roomWithTable(), ids = room.game!.players.map(p => p.id);
  const game = { ...room.game!, phase: 'round_end' as const, roundResults: [{ winnerId: ids[0], endType: 'RS' as const, scores: { [ids[0]]: 0, [ids[1]]: 40, [ids[2]]: 100 }, scoreBreakdown: {}, faults: [], corrected: true }] };
  return { room, game, ids };
}

describe('correction of the last round', () => {
  it('the host picks RS, adjusts by 10, sees the scores and proposes', async () => {
    const { game, ids } = finished();
    const send = vi.fn(async () => true);
    const wins = { [ids[1]]: { [ids[0]]: 100, [ids[1]]: 0, [ids[2]]: 100 } };
    mount(<RoundCorrectionPanel game={game} options={{ RS: wins, RJ: {} }} disabled={false} send={send} />);
    click('[data-correct-round]');
    expect((host.querySelector('[data-propose-score]') as HTMLButtonElement).disabled).toBe(true);
    click(`[data-correction="RS:${ids[1]}"]`);
    expect(host.querySelector(`[data-corrected-score="${ids[1]}"]`)!.textContent).toBe('40 → 0');
    click(`[data-adjust="+:${ids[2]}"]`);
    click(`[data-adjust="+:${ids[2]}"]`);
    expect(host.querySelector(`[data-corrected-score="${ids[2]}"]`)!.textContent).toBe('100 → 120');
    await act(async () => (host.querySelector('[data-propose-score]') as HTMLButtonElement).click());
    expect(send).toHaveBeenCalledWith({ type: 'proposeScore', correction: { base: { kind: 'win', playerId: ids[1], endType: 'RS' }, adjust: { [ids[2]]: 20 } } });
    expect(host.querySelector('[data-correction-panel]')).toBeNull();
  });

  it('a player sees before / after and votes', () => {
    const { room } = finished();
    const send = vi.fn(async () => true);
    mount(<ScoreVote disabled={false} send={send} room={{ ...room, scoreVote: { id: 'v', title: 'RS à Amine', proposer: 'Yacine', rows: [{ id: 'a', name: 'Amine', before: 40, after: 0, total: 0 }], yes: 1, voters: 3, leftMs: 60000, canVote: true } }} />);
    expect(host.textContent).toContain('Yacine propose : RS à Amine');
    click('[data-score-no]');
    expect(send).toHaveBeenCalledWith({ type: 'voteScore', voteId: 'v', yes: false });
  });

  it('the table marks the corrected round', () => {
    mount(<ScoreBoard gameState={finished().game} onBack={() => {}} />);
    expect(host.querySelector('[data-corrected]')!.textContent).toBe('modifiée par vote');
  });
});
