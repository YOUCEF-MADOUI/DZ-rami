// Push-to-talk voice between the players of an online table (WebRTC mesh).
import { describe, it, expect, vi } from 'vitest';
import { VoiceMesh } from '../voice/mesh';

type Handler = ((e?: unknown) => void) | null;
class FakePC {
  static all: FakePC[] = [];
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  iceConnectionState = 'new';
  signalingState = 'stable';
  candidates: unknown[] = [];
  onicecandidate: Handler = null;
  ontrack: Handler = null;
  oniceconnectionstatechange: Handler = null;
  closed = false;
  offers = 0;
  sender = { track: null as unknown, replaceTrack: vi.fn(async (t: unknown) => { this.sender.track = t; }) };
  constructor(public cfg: unknown, private fail = false) { FakePC.all.push(this); }
  addTransceiver() { return { sender: this.sender }; }
  async createOffer() { this.offers++; return { type: 'offer', sdp: `offer${this.offers}` }; }
  async createAnswer() { return { type: 'answer', sdp: 'answer' }; }
  async setLocalDescription(d: { type: string; sdp: string }) { this.localDescription = d; this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable'; this.maybeConnect(); }
  async setRemoteDescription(d: { type: string; sdp: string }) { this.remoteDescription = d; this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable'; this.maybeConnect(); }
  level = 0;
  async getStats() { return new Map([['in', { type: 'inbound-rtp', kind: 'audio', audioLevel: this.level }]]); }
  async addIceCandidate(c: unknown) { if (!this.remoteDescription) throw new Error('no remote description'); this.candidates.push(c); }
  close() { this.closed = true; }
  private maybeConnect() {
    if (!this.localDescription || !this.remoteDescription) return;
    this.iceConnectionState = this.fail ? 'failed' : 'connected';
    this.oniceconnectionstatechange?.();
  }
}

const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

/** Two meshes wired to each other through `send`. */
function pair(opts: { fail?: boolean; micDenied?: boolean } = {}) {
  FakePC.all = [];
  const meshes: Record<string, VoiceMesh> = {};
  const mic = { getTracks: () => [track], getAudioTracks: () => [track] };
  const track = { enabled: true, stop: vi.fn() };
  const getMic = vi.fn(async () => { if (opts.micDenied) throw new DOMException('denied', 'NotAllowedError'); return mic as unknown as MediaStream; });
  const make = (selfId: string) => new VoiceMesh({
    selfId,
    send: (to, data) => { void meshes[to]?.receive(selfId, data); },
    iceServers: async () => [{ urls: 'stun:stun.cloudflare.com:3478' }],
    createPeer: (cfg) => new FakePC(cfg, opts.fail) as unknown as RTCPeerConnection,
    getMic,
    onChange: () => {},
    createAudio: () => ({ muted: false, srcObject: null, play: async () => {} }) as unknown as HTMLAudioElement,
  });
  meshes['player-1'] = make('player-1');
  meshes['player-2'] = make('player-2');
  return { a: meshes['player-1'], b: meshes['player-2'], getMic, track };
}

describe('VoiceMesh', () => {
  it('the smaller id makes the offer, the other answers, both connect', async () => {
    const { a, b } = pair();
    a.setPeers(['player-2']);
    b.setPeers(['player-1']);
    await settle();
    const [pa, pb] = FakePC.all;
    expect(pa.offers + pb.offers).toBe(1);
    expect(a.state('player-2')).toBe('connected');
    expect(b.state('player-1')).toBe('connected');
  });

  it('simultaneous joins converge to one connection per pair', async () => {
    const { a, b } = pair();
    b.setPeers(['player-1']);
    a.setPeers(['player-2']);
    await settle();
    expect(FakePC.all).toHaveLength(2);
    expect(FakePC.all.reduce((n, pc) => n + pc.offers, 0)).toBe(1);
  });

  it('talk asks for the mic once, then only toggles the track', async () => {
    const { a, b, getMic, track } = pair();
    a.setPeers(['player-2']);
    b.setPeers(['player-1']);
    await settle();
    expect(await a.talk(true)).toBe('ok');
    expect(track.enabled).toBe(true);
    await a.talk(false);
    expect(track.enabled).toBe(false);
    await a.talk(true);
    expect(getMic).toHaveBeenCalledTimes(1);
    expect(FakePC.all[0].sender.replaceTrack).toHaveBeenCalled();
  });

  it('a refused mic answers "denied" and sends nothing', async () => {
    const { a } = pair({ micDenied: true });
    a.setPeers(['player-2']);
    await settle();
    expect(await a.talk(true)).toBe('denied');
    expect(FakePC.all[0]?.sender.track ?? null).toBeNull();
  });

  it('a failed connection is reported as unavailable', async () => {
    const { a, b } = pair({ fail: true });
    a.setPeers(['player-2']);
    b.setPeers(['player-1']);
    await settle();
    expect(a.state('player-2')).toBe('unavailable');
  });

  it('a player who leaves is disconnected and the mic is released on close', async () => {
    const { a, b, track } = pair();
    a.setPeers(['player-2']);
    b.setPeers(['player-1']);
    await settle();
    await a.talk(true);
    a.setPeers([]);
    expect(FakePC.all[0].closed).toBe(true);
    a.close();
    expect(track.stop).toHaveBeenCalled();
  });

  it('muteOthers mutes the remote voices', async () => {
    const { a, b } = pair();
    a.setPeers(['player-2']);
    b.setPeers(['player-1']);
    await settle();
    const audio = { muted: false } as HTMLAudioElement;
    FakePC.all[0].ontrack?.({ streams: [{}], track: {} });
    a.muteOthers(true);
    expect(a.othersMuted()).toBe(true);
    void audio;
  });

  it('shows who is speaking from the received audio level', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { a, b } = pair();
    a.setPeers(['player-2']);
    b.setPeers(['player-1']);
    await settle();
    const pcOfA = FakePC.all[0];
    pcOfA.level = 0.4;
    await vi.advanceTimersByTimeAsync(500);
    expect(a.speaking('player-2')).toBe(true);
    pcOfA.level = 0;
    await vi.advanceTimersByTimeAsync(500);
    expect(a.speaking('player-2')).toBe(false);
    vi.useRealTimers();
  });

  it('recovers when the larger-id player rebuilds its voice (Réessayer, app in background)', async () => {
    const t = pairWithSwap();
    t.a.setPeers(['player-2']);
    t.b.setPeers(['player-1']);
    await settle();
    expect(t.a.state('player-2')).toBe('connected');
    const b2 = t.rebuild('player-2');
    b2.setPeers(['player-1']);
    await settle();
    expect(b2.state('player-1')).toBe('connected');
    expect(t.a.state('player-2')).toBe('connected');
  });

  it('recovers when the smaller-id player rebuilds its voice', async () => {
    const t = pairWithSwap();
    t.a.setPeers(['player-2']);
    t.b.setPeers(['player-1']);
    await settle();
    const a2 = t.rebuild('player-1');
    a2.setPeers(['player-2']);
    await settle();
    expect(a2.state('player-2')).toBe('connected');
    expect(t.b.state('player-1')).toBe('connected');
  });

  it('keeps ICE candidates that arrive before the connection is ready', async () => {
    const t = pairWithSwap({ slowIce: true });
    t.a.setPeers(['player-2']);
    t.b.setPeers(['player-1']);
    await settle();
    await new Promise(r => setTimeout(r, 40));
    await settle();
    const answererPc = FakePC.all.find(pc => pc.remoteDescription?.type === 'offer')!;
    await t.a.receive('player-2', { candidate: { candidate: 'late' } });
    expect(t.b.state('player-1')).toBe('connected');
    expect(answererPc.candidates.length).toBeGreaterThan(0);
  });

  it('retries after a failed connection instead of giving up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const t = pairWithSwap({ failFirst: 2 });
    t.a.setPeers(['player-2']);
    t.b.setPeers(['player-1']);
    await settle();
    expect(t.a.state('player-2')).toBe('unavailable');
    await vi.advanceTimersByTimeAsync(6000);
    await settle();
    expect(t.a.state('player-2')).toBe('connected');
    vi.useRealTimers();
  });
});

/** Like pair(), but a player can rebuild its mesh (new nonce) and connections can fail first or get ICE late. */
function pairWithSwap(opts: { slowIce?: boolean; failFirst?: number } = {}) {
  FakePC.all = [];
  let failures = opts.failFirst ?? 0;
  const meshes: Record<string, VoiceMesh> = {};
  const make = (selfId: string) => new VoiceMesh({
    selfId,
    send: (to, data) => {
      // The answerer's own candidates are sent immediately (before it even exists on the other side).
      setTimeout(() => void meshes[to]?.receive(selfId, data), 0);
      if ((data as { sdp?: { type: string } }).sdp?.type === 'offer')
        setTimeout(() => void meshes[to]?.receive(selfId, { candidate: { candidate: 'early' }, n: (data as { n?: string }).n }), 0);
    },
    iceServers: async () => {
      if (opts.slowIce && selfId === 'player-2') await new Promise(r => setTimeout(r, 30));
      return [{ urls: 'stun:stun.cloudflare.com:3478' }];
    },
    createPeer: (cfg) => {
      const fail = failures > 0;
      if (fail) failures--;
      return new FakePC(cfg, fail) as unknown as RTCPeerConnection;
    },
    getMic: async () => ({ getTracks: () => [], getAudioTracks: () => [] }) as unknown as MediaStream,
    onChange: () => {},
    createAudio: () => ({ muted: false, srcObject: null, play: async () => {} }) as unknown as HTMLAudioElement,
  });
  meshes['player-1'] = make('player-1');
  meshes['player-2'] = make('player-2');
  return {
    get a() { return meshes['player-1']; },
    get b() { return meshes['player-2']; },
    rebuild(id: string) { meshes[id].close(); meshes[id] = make(id); return meshes[id]; },
  };
}

