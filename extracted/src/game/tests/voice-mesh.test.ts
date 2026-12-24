// Push-to-talk voice between the players of an online table (WebRTC mesh).
import { describe, it, expect, vi } from 'vitest';
import { ICE_REFRESH_MS, VoiceMesh } from '../voice/mesh';

type Handler = ((e?: unknown) => void) | null;
/** Transceiver pairing like a real browser (JSEP, measured in Chrome): one
 *  added with addTransceiver is never reused for a remote offer's m-line. */
class FakeTransceiver {
  mid: string | null = null;
  sender = { track: null as unknown, replaceTrack: vi.fn(async (t: unknown) => { this.sender.track = t; }) };
  receiver: { track: { kind: string } };
  constructor(public kind: string, public direction: string) { this.receiver = { track: { kind } }; }
}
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
  transceivers: FakeTransceiver[] = [];
  /** Directions the remote side answered with, per m-line (offerer side). */
  answered: string[] = [];
  constructor(public cfg: unknown, private fail = false) { FakePC.all.push(this); }
  addTransceiver(kind: string, init?: { direction?: string }) {
    const t = new FakeTransceiver(kind, init?.direction ?? 'sendrecv');
    this.transceivers.push(t);
    return t;
  }
  getTransceivers() { return this.transceivers; }
  private bound(kind: string) { return this.transceivers.find(t => t.kind === kind && t.mid !== null) ?? this.transceivers.find(t => t.kind === kind); }
  /** The sender that really reaches the other side for this kind. */
  get sender() { return this.bound('audio')?.sender ?? { track: null, replaceTrack: vi.fn() }; }
  get videoSender() { return this.bound('video')?.sender ?? { track: null, replaceTrack: vi.fn() }; }
  async createOffer() {
    this.offers++;
    this.transceivers.forEach((t, i) => { t.mid ??= String(i); });
    return { type: 'offer', sdp: `offer${this.offers}|${this.transceivers.map(t => t.kind).join(',')}` };
  }
  async createAnswer() {
    const lines = this.transceivers.filter(t => t.mid !== null).sort((x, y) => Number(x.mid) - Number(y.mid));
    return { type: 'answer', sdp: `answer|${lines.map(t => t.direction).join(',')}` };
  }
  async setLocalDescription(d: { type: string; sdp: string }) { this.localDescription = d; this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable'; this.maybeConnect(); }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    if (d.type === 'offer') {
      (d.sdp.split('|')[1] ?? '').split(',').filter(Boolean).forEach((kind, i) => {
        if (this.transceivers.some(t => t.mid === String(i))) return;
        const t = new FakeTransceiver(kind, 'recvonly');
        t.mid = String(i);
        this.transceivers.push(t);
      });
    } else this.answered = (d.sdp.split('|')[1] ?? '').split(',');
    this.remoteDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
    this.maybeConnect();
  }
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
function pair(opts: { fail?: boolean; micDenied?: boolean; camDenied?: boolean } = {}) {
  FakePC.all = [];
  const meshes: Record<string, VoiceMesh> = {};
  const audios: HTMLAudioElement[] = [];
  const mic = { getTracks: () => [track], getAudioTracks: () => [track] };
  const track = { enabled: true, stop: vi.fn() };
  const getMic = vi.fn(async () => { if (opts.micDenied) throw new DOMException('denied', 'NotAllowedError'); return mic as unknown as MediaStream; });
  const camTrack = { kind: 'video', enabled: true, stop: vi.fn() };
  const cam = { getTracks: () => [camTrack], getVideoTracks: () => [camTrack] };
  const getCam = vi.fn(async () => { if (opts.camDenied) throw new DOMException('denied', 'NotAllowedError'); return cam as unknown as MediaStream; });
  const make = (selfId: string) => new VoiceMesh({
    selfId,
    send: (to, data) => { void meshes[to]?.receive(selfId, data); },
    iceServers: async () => [{ urls: 'stun:stun.cloudflare.com:3478' }],
    createPeer: (cfg) => new FakePC(cfg, opts.fail) as unknown as RTCPeerConnection,
    getMic,
    getCam,
    onChange: () => {},
    createAudio: () => { const el = { muted: false, srcObject: null, play: async () => {} } as unknown as HTMLAudioElement; audios.push(el); return el; },
  });
  meshes['player-1'] = make('player-1');
  meshes['player-2'] = make('player-2');
  meshes['player-3'] = make('player-3');
  return { a: meshes['player-1'], b: meshes['player-2'], c: meshes['player-3'], getMic, track, getCam, cam, camTrack, audios };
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

  it('1.8.1: mutes one player only, and keeps it through the global switch', async () => {
    const { a, b, c, audios } = pair();
    a.setPeers(['player-2', 'player-3']);
    await settle();
    // a's two connections are created first: to player-2, then to player-3.
    const [pcTo2, pcTo3] = FakePC.all;
    b.setPeers(['player-1']);
    c.setPeers(['player-1']);
    await settle();
    pcTo2.ontrack?.({ streams: [{}], track: {} });
    const audioOf2 = audios.at(-1)!;
    pcTo3.ontrack?.({ streams: [{}], track: {} });
    const audioOf3 = audios.at(-1)!;
    expect(audioOf2).not.toBe(audioOf3);

    a.mutePlayer('player-2', true);
    expect(a.playerMuted('player-2')).toBe(true);
    expect(a.playerMuted('player-3')).toBe(false);
    expect(audioOf2.muted).toBe(true);
    expect(audioOf3.muted).toBe(false);

    a.muteOthers(true);
    a.muteOthers(false);
    expect(audioOf2.muted).toBe(true);
    expect(audioOf3.muted).toBe(false);

    a.mutePlayer('player-2', false);
    expect(audioOf2.muted).toBe(false);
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

describe('VoiceMesh both ways and camera (1.5.0)', () => {
  const connect = async (t: ReturnType<typeof pair>) => {
    t.a.setPeers(['player-2']);
    t.b.setPeers(['player-1']);
    await settle();
  };
  const offererPc = () => FakePC.all.find(pc => pc.offers > 0)!;
  const answererPc = () => FakePC.all.find(pc => pc.remoteDescription?.type === 'offer')!;

  it('the answering player is heard too: its answer sends audio and video', async () => {
    const t = pair();
    await connect(t);
    expect(offererPc().answered).toEqual(['sendrecv', 'sendrecv']);
    await t.b.talk(true);
    expect(answererPc().sender.track).toBe(t.track);
  });

  it('camera(true) asks once and sends the camera on every connection, also later ones', async () => {
    const t = pair();
    await connect(t);
    expect(await t.a.camera(true)).toBe('ok');
    expect(offererPc().videoSender.track).toBe(t.camTrack);
    expect(t.a.localVideo()).toBe(t.cam);
    t.a.setPeers(['player-2', 'player-3']);
    t.c.setPeers(['player-1']);
    await settle();
    const toC = FakePC.all.find(pc => pc !== offererPc() && pc.offers > 0)!;
    expect(toC.videoSender.track).toBe(t.camTrack);
    await t.a.camera(true);
    expect(t.getCam).toHaveBeenCalledTimes(1);
  });

  it('the answering player can send its camera too', async () => {
    const t = pair();
    await connect(t);
    expect(await t.b.camera(true)).toBe('ok');
    expect(answererPc().videoSender.track).toBe(t.camTrack);
  });

  it('camera(false) stops sending and releases the camera', async () => {
    const t = pair();
    await connect(t);
    await t.a.camera(true);
    await t.a.camera(false);
    expect(offererPc().videoSender.track).toBeNull();
    expect(t.camTrack.stop).toHaveBeenCalled();
    expect(t.a.localVideo()).toBeNull();
  });

  it('on, off, on while the camera is still opening: one camera kept, every other one released (review 1.5.0)', async () => {
    const t = pair();
    await connect(t);
    const streams: { track: { kind: string; enabled: boolean; stop: ReturnType<typeof vi.fn> } }[] = [];
    const waiting: (() => void)[] = [];
    t.getCam.mockImplementation(() => new Promise<MediaStream>(resolve => {
      const track = { kind: 'video', enabled: true, stop: vi.fn() };
      streams.push({ track });
      waiting.push(() => resolve({ getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream));
    }));
    const first = t.a.camera(true);
    const off = t.a.camera(false);
    const second = t.a.camera(true);
    await off;
    for (const go of waiting) go();
    await Promise.all([first, second]);
    const live = streams.filter(s => s.track.stop.mock.calls.length === 0);
    expect(live).toHaveLength(1);
    expect(t.a.localVideo()?.getVideoTracks()[0]).toBe(live[0].track);
    await t.a.camera(false);
    expect(streams.every(s => s.track.stop.mock.calls.length > 0)).toBe(true);
  });

  it('a closed connection does not break camera(): it still answers and notifies (review 1.5.0)', async () => {
    const t = pair();
    await connect(t);
    offererPc().videoSender.replaceTrack = vi.fn(async () => { throw new Error('closed'); });
    await expect(t.a.camera(true)).resolves.toBe('ok');
    await expect(t.a.camera(false)).resolves.toBe('ok');
  });

  it('a refused camera answers "denied"', async () => {
    const t = pair({ camDenied: true });
    await connect(t);
    expect(await t.a.camera(true)).toBe('denied');
    expect(offererPc().videoSender.track).toBeNull();
  });

  it('keeps the received video of each player apart from the audio', async () => {
    const t = pair();
    await connect(t);
    const stream = { id: 'remote-video' } as unknown as MediaStream;
    offererPc().ontrack?.({ track: { kind: 'video' }, streams: [stream] });
    expect(t.a.videoStream('player-2')).toBe(stream);
    expect(t.a.videoStream('player-3')).toBeNull();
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

describe('relay list', () => {
  it('is asked again for a retry, so a relay that was missing is picked up', async () => {
    vi.useFakeTimers();
    try {
      FakePC.all = [];
      const iceServers = vi.fn(async () => [{ urls: iceServers.mock.calls.length > 1 ? 'turn:relay' : 'stun:only' }]);
      const mesh = new VoiceMesh({
        selfId: 'player-1', send: () => {}, iceServers,
        createPeer: (cfg) => new FakePC(cfg) as unknown as RTCPeerConnection,
        getMic: async () => { throw new Error('unused'); }, onChange: () => {},
      });
      mesh.setPeers(['player-2', 'player-3']);
      await vi.advanceTimersByTimeAsync(0);
      expect(iceServers).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(ICE_REFRESH_MS + 6_000);
      expect(iceServers).toHaveBeenCalledTimes(2);
      expect(FakePC.all.at(-1)!.cfg).toEqual({ iceServers: [{ urls: 'turn:relay' }] });
      mesh.close();
    } finally {
      vi.useRealTimers();
    }
  });
});
