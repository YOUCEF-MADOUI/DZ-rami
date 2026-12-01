/**
 * Push-to-talk voice between the players of one online table: one WebRTC
 * connection per other player (5 at most). The voice goes phone to phone,
 * or through Cloudflare's TURN relay when a direct link is impossible; the
 * game server only relays the short signalling messages (`rtc` command).
 *
 * The smaller playerId always makes the offer, so two players joining at the
 * same moment still end up with a single connection.
 */
export type PeerState = "connecting" | "connected" | "unavailable";

export interface VoiceDeps {
  selfId: string;
  send(to: string, data: unknown): void;
  iceServers(): Promise<RTCIceServer[]>;
  createPeer(cfg: RTCConfiguration): RTCPeerConnection;
  getMic(): Promise<MediaStream>;
  onChange(): void;
  createAudio?: () => HTMLAudioElement;
}

interface Peer {
  pc: RTCPeerConnection;
  state: PeerState;
  sender: RTCRtpSender | null;
  audio: HTMLAudioElement | null;
  timer: ReturnType<typeof setTimeout>;
  speaking: boolean;
  poll?: ReturnType<typeof setInterval>;
}

/** No link after this delay: the voice is unavailable with that player. */
export const CONNECT_TIMEOUT_MS = 20_000;
export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  video: false,
};

type Signal = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

export class VoiceMesh {
  private peers = new Map<string, Peer>();
  private wanted = new Set<string>();
  private mic: MediaStream | null = null;
  private ice: Promise<RTCIceServer[]> | null = null;
  private muted = false;
  private closed = false;

  constructor(private deps: VoiceDeps) {}

  private servers() {
    this.ice ??= this.deps.iceServers().catch(() => [{ urls: "stun:stun.cloudflare.com:3478" }]);
    return this.ice;
  }

  /** The players seated and connected at the table, self excluded. */
  setPeers(ids: string[]): void {
    if (this.closed) return;
    this.wanted = new Set(ids.filter((id) => id !== this.deps.selfId));
    for (const id of [...this.peers.keys()]) if (!this.wanted.has(id)) this.drop(id);
    for (const id of this.wanted) if (!this.peers.has(id)) void this.open(id);
  }

  private async open(id: string): Promise<Peer | null> {
    const existing = this.peers.get(id);
    if (existing) return existing;
    const iceServers = await this.servers();
    if (this.closed || !this.wanted.has(id)) return null;
    const again = this.peers.get(id);
    if (again) return again;
    const pc = this.deps.createPeer({ iceServers });
    const transceiver = pc.addTransceiver("audio", { direction: "sendrecv" });
    const peer: Peer = {
      pc,
      state: "connecting",
      sender: transceiver?.sender ?? null,
      audio: null,
      timer: setTimeout(() => this.setState(id, "unavailable"), CONNECT_TIMEOUT_MS),
      speaking: false,
    };
    this.peers.set(id, peer);
    const micTrack = this.mic?.getAudioTracks()[0];
    if (micTrack && peer.sender) void peer.sender.replaceTrack(micTrack);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.deps.send(id, { candidate: typeof e.candidate.toJSON === "function" ? e.candidate.toJSON() : e.candidate });
    };
    pc.ontrack = (e) => {
      const audio = peer.audio ?? (this.deps.createAudio ? this.deps.createAudio() : document.createElement("audio"));
      audio.autoplay = true;
      audio.muted = this.muted;
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      peer.audio = audio;
      void audio.play?.()?.catch?.(() => {});
    };
    pc.oniceconnectionstatechange = () => {
      const s = pc.iceConnectionState;
      if (s === "connected" || s === "completed") this.setState(id, "connected");
      else if (s === "failed") this.setState(id, "unavailable");
    };
    this.deps.onChange();
    if (this.deps.selfId < id) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.deps.send(id, { sdp: pc.localDescription ?? offer });
    }
    return peer;
  }

  private setState(id: string, state: PeerState) {
    const peer = this.peers.get(id);
    if (!peer || peer.state === state) return;
    peer.state = state;
    if (state !== "connecting") clearTimeout(peer.timer);
    if (state === "connected" && !peer.poll) peer.poll = setInterval(() => void this.measure(id), 400);
    this.deps.onChange();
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

  private drop(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    clearTimeout(peer.timer);
    clearInterval(peer.poll);
    try {
      peer.pc.close();
    } catch {
      // already closed
    }
    if (peer.audio) peer.audio.srcObject = null;
    this.peers.delete(id);
    this.deps.onChange();
  }

  /** A signalling message from another player of the table. */
  async receive(from: string, data: unknown): Promise<void> {
    if (this.closed || !this.wanted.has(from) || !data || typeof data !== "object") return;
    const signal = data as Signal;
    try {
      if (signal.sdp?.type === "offer") {
        // Only the smaller id offers: an offer the other way round is ignored.
        if (this.deps.selfId < from) return;
        const peer = await this.open(from);
        if (!peer) return;
        await peer.pc.setRemoteDescription(signal.sdp);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.deps.send(from, { sdp: peer.pc.localDescription ?? answer });
      } else if (signal.sdp?.type === "answer") {
        await this.peers.get(from)?.pc.setRemoteDescription(signal.sdp);
      } else if (signal.candidate) {
        await this.peers.get(from)?.pc.addIceCandidate(signal.candidate);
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

  muteOthers(on: boolean): void {
    this.muted = on;
    for (const peer of this.peers.values()) if (peer.audio) peer.audio.muted = on;
    this.deps.onChange();
  }

  othersMuted(): boolean {
    return this.muted;
  }

  state(id: string): PeerState | null {
    return this.peers.get(id)?.state ?? null;
  }

  close(): void {
    this.closed = true;
    for (const id of [...this.peers.keys()]) this.drop(id);
    for (const track of this.mic?.getTracks() ?? []) track.stop();
    this.mic = null;
  }
}
