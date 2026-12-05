// @vitest-environment node
// 1.6.0: the server validates the new rules and enforces rami blanc.
import { describe, it, expect } from 'vitest';
import { OnlineService } from '../online/server';
import { MemoryPersistence } from '../online/store';
import { DEFAULT_CONFIG } from '../core/types';
import { applyMode } from '../core/variants';

function create(body: Record<string, unknown>) {
  const svc = new OnlineService(new MemoryPersistence(), () => 1_700_000_000_000);
  const token = svc.session().token;
  svc.command(token, { requestId: 'c', command: 'create', name: 'Ali', tableName: 'T', private: false, ...body });
  const room = Object.values((svc as unknown as { data: { rooms: Record<string, { config: Record<string, unknown>; absentReplace?: string }> } }).data.rooms)[0];
  return { svc, token, room };
}

describe('online table rules (1.6.0)', () => {
  it('the server forces rami direct in rami blanc', () => {
    const { room } = create({ config: { ...applyMode(DEFAULT_CONFIG, 'blanc'), ramiDirect: false } });
    expect(room.config).toMatchObject({ mode: 'blanc', ramiDirect: true, suiteOuverture: 0, viergeOuverture: 0 });
  });

  it('keeps the new settings and leaves the thresholds by player count when absent', () => {
    const { room } = create({ config: { ...DEFAULT_CONFIG, derniereCarte: true, viergeOuverture: 40 } });
    expect(room.config).toMatchObject({ derniereCarte: true, viergeOuverture: 40, ramiDirect: false });
    expect(room.config.suiteOuverture).toBeUndefined();
  });

  it('rejects out-of-range thresholds and unknown modes', () => {
    expect(() => create({ config: { ...DEFAULT_CONFIG, viergeOuverture: 301 } })).toThrow(/viergeOuverture/);
    expect(() => create({ config: { ...DEFAULT_CONFIG, suiteOuverture: -1 } })).toThrow(/suiteOuverture/);
    expect(() => create({ config: { ...DEFAULT_CONFIG, mode: 'x' } })).toThrow(/Mode/i);
  });

  it('absentReplace defaults to host and accepts vote', () => {
    expect(create({ config: DEFAULT_CONFIG }).room.absentReplace).toBe('host');
    expect(create({ config: DEFAULT_CONFIG, absentReplace: 'vote' }).room.absentReplace).toBe('vote');
    expect(() => create({ config: DEFAULT_CONFIG, absentReplace: 'x' })).toThrow(/Remplacement/);
  });

  it('the game view shows the table VIERGE', () => {
    const { svc, token } = create({ config: { ...DEFAULT_CONFIG, playerCount: 2, viergeOuverture: 40 } });
    const guest = svc.session().token;
    const id = svc.snapshot(token).room!.id;
    let n = 0;
    const cmd = (t: string, b: Record<string, unknown>) => svc.command(t, { requestId: `r${++n}`, revision: svc.snapshot(t).room?.revision, ...b });
    cmd(guest, { command: 'join', name: 'Bob', tableId: id });
    cmd(token, { command: 'ready', ready: true });
    cmd(guest, { command: 'ready', ready: true });
    cmd(token, { command: 'start' });
    expect(svc.snapshot(token).room!.game!.vierge).toBe(40);
  });
});
