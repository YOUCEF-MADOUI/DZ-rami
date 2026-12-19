'use client';
/**
 * Game sounds (Kenney, CC0 — see public/sounds/LICENSE-Kenney.txt), played
 * with Web Audio: preloaded once, unlocked on the player's first touch (a
 * browser rule), silent when the player switched sound off.
 */
export type SoundName =
  | 'deal' | 'draw' | 'discard' | 'turn' | 'round' | 'victory'
  // 1.8.4 notifications, drawn by scripts/make-notification-sounds.mjs (no licence needed).
  | 'message' | 'friend' | 'invite' | 'alert' | 'vote' | 'soft';
const FILES: Record<SoundName, string> = {
  deal: 'deal.ogg', draw: 'draw.ogg', discard: 'discard.ogg', turn: 'turn.ogg', round: 'round.ogg', victory: 'victory.ogg',
  message: 'message.wav', friend: 'friend.wav', invite: 'invite.wav', alert: 'alert.wav', vote: 'vote.wav', soft: 'soft.wav',
};
const KEY = 'dz-rami:sound';

export function soundOn(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Not remembered: applies until the app closes.
  }
}

type Player = (name: SoundName, volume: number) => void;
let testPlayer: Player | null = null;
/** Tests only: replace the audio output. */
export function __setAudioForTests(player: Player | null): void {
  testPlayer = player;
}

let context: AudioContext | null = null;
const buffers = new Map<SoundName, AudioBuffer>();
let loading = false;

function audio(): AudioContext | null {
  if (context) return context;
  const Ctor = typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  context = new Ctor();
  return context;
}

function preload(ctx: AudioContext) {
  if (loading) return;
  loading = true;
  for (const [name, file] of Object.entries(FILES) as [SoundName, string][])
    fetch(`/sounds/${file}`)
      .then(r => r.arrayBuffer())
      .then(data => ctx.decodeAudioData(data))
      .then(buffer => buffers.set(name, buffer))
      .catch(() => {
        // Missing or undecodable: that sound simply stays silent.
      });
}

/** Call once at start: the first touch unlocks audio and starts the preload. */
export function installSoundUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};
  const unlock = () => {
    const ctx = audio();
    if (!ctx) return;
    void ctx.resume().catch(() => {});
    preload(ctx);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

export function playSound(name: SoundName, volume: number): void {
  if (!soundOn()) return;
  if (testPlayer) return testPlayer(name, volume);
  const ctx = context;
  const buffer = buffers.get(name);
  if (!ctx || !buffer) return;
  if (ctx.state !== 'running') {
    // Suspended by the phone in the background: ready again for the next sound.
    void ctx.resume().catch(() => {});
    return;
  }
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = volume;
  source.buffer = buffer;
  source.connect(gain).connect(ctx.destination);
  source.start();
}
