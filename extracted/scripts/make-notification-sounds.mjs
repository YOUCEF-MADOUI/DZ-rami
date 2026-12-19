#!/usr/bin/env node
/**
 * 1.8.4: draws the notification sounds (original, computed here: nothing to
 * license) into public/sounds/*.wav. Plucked-string notes, like a mandole.
 *
 *   node scripts/make-notification-sounds.mjs
 */
import { writeFileSync } from "node:fs";

const RATE = 22050;
/** [start s, frequency Hz, length s, level] */
const SOUNDS = {
  // Message: two short rising notes.
  message: [[0, 659.3, 0.28, 0.8], [0.11, 987.8, 0.42, 1]],
  // Friend request: a cheerful major arpeggio.
  friend: [[0, 523.3, 0.3, 0.8], [0.1, 659.3, 0.3, 0.85], [0.2, 784, 0.3, 0.9], [0.3, 1046.5, 0.55, 1]],
  // Invitation to a table: a ring, three calls of two notes.
  invite: [0, 0.32, 0.64].flatMap((t) => [[t, 784, 0.3, 1], [t + 0.09, 1174.7, 0.34, 0.9]]),
  // Somebody asks for something: three quick knocks, then a question upwards.
  alert: [[0, 880, 0.14, 0.9], [0.13, 880, 0.14, 0.9], [0.26, 1318.5, 0.5, 1]],
  // Vote on a fault: two low, serious notes.
  vote: [[0, 293.7, 0.45, 1], [0.24, 220, 0.8, 1]],
  // Answer received: one soft note.
  soft: [[0, 784, 0.4, 0.55]],
};

function draw(notes) {
  const length = Math.ceil((Math.max(...notes.map(([at, , len]) => at + len)) + 0.03) * RATE);
  const out = new Float64Array(length);
  for (const [at, freq, len, level] of notes) {
    const from = Math.round(at * RATE);
    const count = Math.round(len * RATE);
    for (let i = 0; i < count && from + i < length; i++) {
      const t = i / RATE;
      const envelope = Math.min(1, t / 0.004) * Math.exp((-5 * t) / len) * Math.min(1, (count - i) / (0.02 * RATE));
      let value = 0;
      for (const [harmonic, gain] of [[1, 1], [2, 0.45], [3, 0.22], [4, 0.1]])
        value += gain * Math.exp(-harmonic * t * 3) * Math.sin(2 * Math.PI * freq * harmonic * t);
      out[from + i] += level * envelope * value;
    }
  }
  return out;
}

function wav(samples, peak) {
  const top = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => data.writeInt16LE(Math.round((v / top) * peak * 32767), 44 + i * 2));
  return data;
}

for (const [name, notes] of Object.entries(SOUNDS)) {
  const file = wav(draw(notes), name === "soft" ? 0.4 : 0.8);
  writeFileSync(new URL(`../public/sounds/${name}.wav`, import.meta.url), file);
  console.log(`✔ ${name}.wav  ${(file.length / 1024).toFixed(0)} Ko`);
}
