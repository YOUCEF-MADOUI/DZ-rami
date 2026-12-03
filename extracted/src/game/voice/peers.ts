/** Minimal room shape needed to choose voice peers. */
export interface VoiceRoom {
  viewerId: string;
  members: { playerId: string; connected: boolean; bot?: unknown }[];
  leftSeats?: { slot: number }[];
}

/**
 * The players we open a voice connection with: seated at the table,
 * connected, not ourselves, and not players who left the game (they may keep
 * the app open elsewhere, so they still look "connected"). Robots have no voice.
 */
export function voicePeerIds(room: VoiceRoom, spectator = false): string[] {
  if (spectator) return [];
  const left = new Set((room.leftSeats ?? []).map((s) => `player-${s.slot}`));
  return room.members
    .filter((m) => m.connected && !m.bot && m.playerId !== room.viewerId && !left.has(m.playerId))
    .map((m) => m.playerId);
}
