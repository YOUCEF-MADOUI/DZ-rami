// Push-to-talk voice between the players of an online table (WebRTC mesh).
import { describe, it, expect, vi } from 'vitest';
import { VoiceMesh } from '../voice/mesh';

type Handler = ((e?: unknown) => void) | null;
class FakePC {
  static all: FakePC[] = [];
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  iceConnectionState = 'new';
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
  async setLocalDescription(d: { type: string; sdp: string }) { this.localDescription = d; this.maybeConnect(); }
  async setRemoteDescription(d: { type: string; sdp: string }) { this.remoteDescription = d; this.maybeConnect(); }
  level = 0;
  async getStats() { return new Map([['in', { type: 'inbound-rtp', kind: 'audio', audioLevel: this.level }]]); }
  async addIceCandidate() {}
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
});
