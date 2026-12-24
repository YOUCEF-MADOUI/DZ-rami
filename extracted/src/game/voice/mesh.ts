/**
 * Voice (and 1.5.0 camera) between the players of one online table: one WebRTC
 * connection per other player (5 at most). The voice goes phone to phone,
 * or through Cloudflare's TURN relay when a direct link is impossible; the
 * game server only relays the short signalling messages (`rtc` command).
 *
 * Self-healing (a phone goes to background, "Réessayer", a player comes back):
 *  - every mesh has a random nonce sent with each signal, so a rebuilt peer
 *    is recognised and stale signals of an old connection are ignored;
 *  - the smaller playerId always makes the offer; the other side announces
 *    itself with `hello`, which makes the offerer start a fresh connection;
 *  - an offer is authoritative: it replaces any older connection;
 *  - ICE candidates that arrive early are queued until they can be applied;
 *  - a failed connection is retried with a growing delay.
 *
 * 1.5.0: optional camera on the same connections (a video transceiver next to
 * the audio one, the camera attached with replaceTrack: no renegotiation).
 * The answering side takes over the transceivers created by the offer and
 * sets them to send too (a transceiver it added itself would never be paired
 * with the offer, and its voice would not reach the other player).
 */
export type PeerState = "connecting" | "connected" | "unavailable";

export interface VoiceDeps {
  selfId: string;
  send(to: string, data: unknown): void;
  iceServers(): Promise<RTCIceServer[]>;
  createPeer(cfg: RTCConfiguration): RTCPeerConnection;
  getMic(): Promise<MediaStream>;
  /** 1.5.0: the front camera, small (see CAMERA_CONSTRAINTS). */
  getCam?: () => Promise<MediaStream>;
  onChange(): void;
  createAudio?: () => HTMLAudioElement;
}

interface Peer {
  pc: RTCPeerConnection;
  state: PeerState;
  sender: RTCRtpSender | null;
  videoSender: RTCRtpSender | null;
  /** Camera of that player, while frames arrive. */
  video: MediaStream | null;
  videoLive: boolean;
  audio: HTMLAudioElement | null;
  timer: ReturnType<typeof setTimeout>;
  speaking: boolean;
  poll?: ReturnType<typeof setInterval>;
  /** Candidates received before the remote description was set. */
  queue: RTCIceCandidateInit[];
}

/** No link after this delay: the voice is unavailable with that player (then retried). */
export const CONNECT_TIMEOUT_MS = 20_000;
/** The relay list is asked again for a connection opened this long after (the server allows 5 requests a minute). */
export const ICE_REFRESH_MS = 20_000;
/** Retry delays after a failure: 5 s, 10 s, 20 s, then every 60 s. */
const RETRY_MS = [5_000, 10_000, 20_000, 60_000];
export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: false,
};

/** 1.5.0: small video, about 1 MB per minute. */
export const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: { width: 160, height: 120, frameRate: 15, facingMode: "user" },
  audio: false,
};

type Signal = { n?: string; hello?: boolean; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

function randomNonce(): string {
  try {
    return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return Math.random().toString(36).slice(2, 14);
  }
}

export class VoiceMesh {
  private peers = new Map<string, Peer>();
  private opening = new Map<string, Promise<Peer | null>>();
  private wanted = new Set<string>();
  /** Last nonce seen from each player: a new one means that player rebuilt its voice. */
  private remote = new Map<string, string>();
  /** Candidates received before the connection to that player exists. */
  private early = new Map<string, RTCIceCandidateInit[]>();
  private retries = new Map<string, { count: number; timer: ReturnType<typeof setTimeout> }>();
  private nonce = randomNonce();
  private mic: MediaStream | null = null;
  private cam: MediaStream | null = null;
  /** Counts camera() calls, so only the latest one keeps the camera it opens. */
  private camCall = 0;
  private ice: Promise<RTCIceServer[]> | null = null;
  private iceAt = 0;
  private muted = false;
  /** 1.8.1: players muted one by one (kept across reconnections and the global switch). */
  private mutedPlayers = new Set<string>();
  private closed = false;

  constructor(private deps: VoiceDeps) {}

  /** 1.8.6: a retry asks for the relay again (it may have been refused, or its 1 h pass has expired). */
  private servers() {
    if (this.ice && Date.now() - this.iceAt >= ICE_REFRESH_MS) this.ice = null;
    if (!this.ice) this.iceAt = Date.now();
    this.ice ??= this.deps.iceServers().catch(() => [{ urls: "stun:stun.cloudflare.com:3478" }]);
    return this.ice;
  }

  private signal(to: string, data: Omit<Signal, "n">) {
    this.deps.send(to, { ...data, n: this.nonce });
  }

  private offerer(id: string) {
    return this.deps.selfId < id;
  }

  /** The players seated and connected at the table, self excluded. */
  setPeers(ids: string[]): void {
    if (this.closed) return;
    this.wanted = new Set(ids.filter((id) => id !== this.deps.selfId));
    for (const id of [...this.peers.keys()]) if (!this.wanted.has(id)) this.drop(id, true);
    for (const id of this.wanted) if (!this.peers.has(id) && !this.opening.has(id)) void this.start(id);
  }

  /** New connection: the offerer offers, the answerer says hello so the offerer (re)starts. */
  private async start(id: string) {
    const peer = await this.open(id);
    if (!peer) return;
    if (this.offerer(id)) await this.offer(id, peer);
    else this.signal(id, { hello: true });
  }

  private open(id: string): Promise<Peer | null> {
    const existing = this.peers.get(id);
    if (existing) return Promise.resolve(existing);
    const pending = this.opening.get(id);
    if (pending) return pending;
    const created = this.create(id).finally(() => this.opening.delete(id));
    this.opening.set(id, created);
    return created;
  }

  private async create(id: string): Promise<Peer | null> {
    const iceServers = await this.servers();
    if (this.closed || !this.wanted.has(id)) return null;
    const pc = this.deps.createPeer({ iceServers });
    // The offerer creates the audio and video lines; the answerer adopts them
    // when the offer arrives (adopt), so both sides send.
    const audioLine = this.offerer(id) ? pc.addTransceiver("audio", { direction: "sendrecv" }) : null;
    const videoLine = this.offerer(id) ? pc.addTransceiver("video", { direction: "sendrecv" }) : null;
    const peer: Peer = {
      pc,
      state: "connecting",
      sender: audioLine?.sender ?? null,
      videoSender: videoLine?.sender ?? null,
      video: null,
      videoLive: false,
      audio: null,
      timer: setTimeout(() => this.setState(id, "unavailable"), CONNECT_TIMEOUT_MS),
      speaking: false,
      queue: this.early.get(id) ?? [],
    };
    this.early.delete(id);
    this.peers.set(id, peer);
    this.attach(peer);
    pc.onicecandidate = (e) => {
      if (this.peers.get(id) !== peer || !e.candidate) return;
      this.signal(id, { candidate: typeof e.candidate.toJSON === "function" ? e.candidate.toJSON() : e.candidate });
    };
    pc.ontrack = (e) => {
      if (e.track?.kind === "video") {
        peer.video = e.streams[0] ?? new MediaStream([e.track]);
        peer.videoLive = !e.track.muted;
        // No frames (camera off on the other side): the tile shows the initial.
        e.track.addEventListener?.("mute", () => { peer.videoLive = false; this.deps.onChange(); });
        e.track.addEventListener?.("unmute", () => { peer.videoLive = true; this.deps.onChange(); });
        this.deps.onChange();
        return;
      }
      const audio = peer.audio ?? (this.deps.createAudio ? this.deps.createAudio() : document.createElement("audio"));
      audio.autoplay = true;
      audio.muted = this.muted || this.mutedPlayers.has(id);
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      peer.audio = audio;
      void audio.play?.()?.catch?.(() => {});
    };
    pc.oniceconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return;
      const s = pc.iceConnectionState;
      if (s === "connected" || s === "completed") this.setState(id, "connected");
      else if (s === "failed") this.setState(id, "unavailable");
    };
    this.deps.onChange();
    return peer;
  }

  /** Our microphone and camera tracks on this connection's senders. */
  private attach(peer: Peer) {
    const micTrack = this.mic?.getAudioTracks()[0];
    if (micTrack && peer.sender) void peer.sender.replaceTrack(micTrack);
    const camTrack = this.cam?.getVideoTracks()[0];
    if (camTrack && peer.videoSender) void peer.videoSender.replaceTrack(camTrack);
  }

  /** Answerer: take over the lines of the offer and send on them too. */
  private adopt(peer: Peer) {
    for (const t of peer.pc.getTransceivers?.() ?? []) {
      if (t.mid === null) continue;
      t.direction = "sendrecv";
      if (t.receiver.track.kind === "audio") peer.sender ??= t.sender;
      else if (t.receiver.track.kind === "video") peer.videoSender ??= t.sender;
    }
    this.attach(peer);
  }

  private async offer(id: string, peer: Peer) {
    const offer = await peer.pc.createOffer();
    if (this.peers.get(id) !== peer) return;
    await peer.pc.setLocalDescription(offer);
    this.signal(id, { sdp: peer.pc.localDescription ?? offer });
  }

  private async flush(peer: Peer) {
    const queued = peer.queue.splice(0);
    for (const candidate of queued) {
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch {
        // A candidate the connection does not want: harmless.
      }
    }
  }

  private setState(id: string, state: PeerState) {
    const peer = this.peers.get(id);
    if (!peer || peer.state === state) return;
    peer.state = state;
    if (state !== "connecting") clearTimeout(peer.timer);
    if (state === "connected") {
      this.clearRetry(id);
      peer.poll ??= setInterval(() => void this.measure(id), 400);
    } else {
      clearInterval(peer.poll);
      peer.poll = undefined;
      peer.speaking = false;
    }
    if (state === "unavailable") this.scheduleRetry(id);
    this.deps.onChange();
  }

  private scheduleRetry(id: string) {
    if (this.closed || this.retries.get(id)?.timer) return;
    const count = this.retries.get(id)?.count ?? 0;
    const timer = setTimeout(() => {
      this.retries.set(id, { count: count + 1, timer: undefined as unknown as ReturnType<typeof setTimeout> });
      if (this.closed || !this.wanted.has(id)) return;
      const peer = this.peers.get(id);
      if (peer?.state === "connected") return;
      this.drop(id, false);
      void this.start(id);
    }, RETRY_MS[Math.min(count, RETRY_MS.length - 1)]);
    this.retries.set(id, { count, timer });
  }

  private clearRetry(id: string) {
    const retry = this.retries.get(id);
    if (retry?.timer) clearTimeout(retry.timer);
    this.retries.delete(id);
  }

  /** Received audio level above a small threshold: that player is speaking. */
  private async measure(id: string) {
    const peer = this.peers.get(id);
    if (!peer || typeof peer.pc.getStats !== "function") return;
    try {
      let level = 0;
      (await peer.pc.getStats()).forEach((r: { type?: string; kind?: string; audioLevel?: number }) => {
        if (r.type === "inbound-rtp" && r.kind === "audio") level = Math.max(level, r.audioLevel ?? 0);
      });
      const speaking = level > 0.02;
      if (speaking !== peer.speaking) {
        peer.speaking = speaking;
        this.deps.onChange();
      }
    } catch {
      // stats unavailable: no indicator
    }
  }

  speaking(id: string): boolean {
    return this.peers.get(id)?.speaking ?? false;
  }

  private drop(id: string, forget: boolean) {
    const peer = this.peers.get(id);
    if (forget) {
      this.clearRetry(id);
      this.early.delete(id);
      this.remote.delete(id);
    }
    if (!peer) return;
    clearTimeout(peer.timer);
    clearInterval(peer.poll);
    try {
      peer.pc.close();
    } catch {
      // already closed
    }
    if (peer.audio) peer.audio.srcObject = null;
    peer.video = null;
    this.peers.delete(id);
    this.deps.onChange();
  }

  /** A signalling message from another player of the table. */
  async receive(from: string, data: unknown): Promise<void> {
    if (this.closed || !this.wanted.has(from) || !data || typeof data !== "object") return;
    const signal = data as Signal;
    const known = this.remote.get(from);
    const fresh = !!signal.n && signal.n !== known;
    try {
      if (signal.hello) {
        // The other side (re)built its connection: as offerer, start anew.
        if (signal.n) this.remote.set(from, signal.n);
        if (!this.offerer(from)) return;
        const peer = this.peers.get(from) ?? (await this.opening.get(from)) ?? null;
        const rebuilt = !!known && fresh;
        if (peer && !rebuilt && peer.state !== "unavailable") {
          // First contact while our offer is under way: resend it if it was missed.
          if (!peer.pc.remoteDescription && peer.pc.localDescription) this.signal(from, { sdp: peer.pc.localDescription });
          return;
        }
        this.drop(from, false);
        this.clearRetry(from);
        await this.start(from);
      } else if (signal.sdp?.type === "offer") {
        if (this.offerer(from)) return;
        // An offer is authoritative: it replaces any older connection.
        const current = this.peers.get(from);
        if (current && ((!!known && fresh) || current.pc.remoteDescription)) this.drop(from, false);
        if (signal.n) this.remote.set(from, signal.n);
        const peer = await this.open(from);
        if (!peer) return;
        await peer.pc.setRemoteDescription(signal.sdp);
        this.adopt(peer);
        await this.flush(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.signal(from, { sdp: peer.pc.localDescription ?? answer });
      } else if (signal.sdp?.type === "answer") {
        const peer = this.peers.get(from);
        // Only the answer to our pending offer counts (not a duplicate from another device).
        if (!peer || peer.pc.signalingState !== "have-local-offer") return;
        if (signal.n) this.remote.set(from, signal.n);
        await peer.pc.setRemoteDescription(signal.sdp);
        await this.flush(peer);
      } else if (signal.candidate) {
        // Candidates of an older connection of that player are ignored.
        if (known && signal.n && signal.n !== known) return;
        const peer = this.peers.get(from);
        if (!peer) {
          const list = this.early.get(from) ?? [];
          list.push(signal.candidate);
          this.early.set(from, list.slice(-50));
        } else if (!peer.pc.remoteDescription) {
          peer.queue.push(signal.candidate);
        } else {
          await peer.pc.addIceCandidate(signal.candidate).catch(() => {});
        }
      }
    } catch {
      this.setState(from, "unavailable");
    }
  }

  /** Push-to-talk. The microphone is requested on the first press only. */
  async talk(on: boolean): Promise<"ok" | "denied"> {
    if (on && !this.mic) {
      try {
        this.mic = await this.deps.getMic();
      } catch {
        return "denied";
      }
      const track = this.mic.getAudioTracks()[0];
      if (track) {
        track.enabled = false;
        for (const peer of this.peers.values()) if (peer.sender) await peer.sender.replaceTrack(track);
      }
    }
    for (const track of this.mic?.getAudioTracks() ?? []) track.enabled = on;
    return "ok";
  }

  /** 1.5.0: camera on/off. The camera is requested on the first "on" only, and released on "off". */
  async camera(on: boolean): Promise<"ok" | "denied"> {
    // The last call wins: a camera that finishes opening after a later on/off is released.
    const call = ++this.camCall;
    if (on) {
      if (!this.cam) {
        if (!this.deps.getCam) return "denied";
        let stream: MediaStream;
        try {
          stream = await this.deps.getCam();
        } catch {
          return "denied";
        }
        if (call !== this.camCall || this.closed || this.cam) {
          for (const track of stream.getTracks()) track.stop();
          if (call !== this.camCall || this.closed) return "ok";
        } else this.cam = stream;
      }
      const track = this.cam!.getVideoTracks()[0] ?? null;
      for (const peer of this.peers.values()) if (peer.videoSender) await peer.videoSender.replaceTrack(track).catch(() => {});
    } else if (this.cam) {
      for (const peer of this.peers.values()) if (peer.videoSender) await peer.videoSender.replaceTrack(null).catch(() => {});
      for (const track of this.cam.getTracks()) track.stop();
      this.cam = null;
    }
    this.deps.onChange();
    return "ok";
  }

  /** Our own camera (preview), null when off. */
  localVideo(): MediaStream | null {
    return this.cam;
  }

  /** Camera of that player while it sends, else null. */
  videoStream(id: string): MediaStream | null {
    const peer = this.peers.get(id);
    return peer?.videoLive ? peer.video : null;
  }

  muteOthers(on: boolean): void {
    this.muted = on;
    for (const [id, peer] of this.peers) if (peer.audio) peer.audio.muted = on || this.mutedPlayers.has(id);
    this.deps.onChange();
  }

  /** 1.8.1: mute (or hear again) one player's voice, on this device only. */
  mutePlayer(id: string, on: boolean): void {
    if (on) this.mutedPlayers.add(id);
    else this.mutedPlayers.delete(id);
    const audio = this.peers.get(id)?.audio;
    if (audio) audio.muted = this.muted || on;
    this.deps.onChange();
  }

  playerMuted(id: string): boolean {
    return this.mutedPlayers.has(id);
  }

  othersMuted(): boolean {
    return this.muted;
  }

  state(id: string): PeerState | null {
    return this.peers.get(id)?.state ?? null;
  }

  close(): void {
    this.closed = true;
    for (const id of [...this.retries.keys()]) this.clearRetry(id);
    for (const id of [...this.peers.keys()]) this.drop(id, true);
    for (const track of this.mic?.getTracks() ?? []) track.stop();
    this.mic = null;
    for (const track of this.cam?.getTracks() ?? []) track.stop();
    this.cam = null;
  }
}
