'use client';
import { useEffect, useRef } from 'react';
import type { GameState } from '../core/types';
import { frameFromView, soundEvents, type SoundFrame } from './sound-events';
import { playSound } from './sounds';

/** Local game state as a sound frame (no projection needed: counts only). */
export function frameFromGame(state: GameState): SoundFrame {
  return frameFromView(
    {
      config: state.config,
      phase: state.phase,
      currentPlayerId: state.players[state.currentPlayerIndex]?.id ?? '',
      discardPile: state.discardPile,
      players: state.players.map(p => ({ id: p.id, seat: p.seat, handCount: p.hand.length })),
      roundResults: state.roundResults,
    },
    state.roundNumber,
    state.actionHistory.length === 0,
  );
}

/**
 * Plays the sounds of each new frame. Nothing plays while the full-screen ad
 * covers the screen (the frame is still remembered, so nothing replays later).
 */
export function useGameSounds(frame: SoundFrame | null, mine: (playerId: string) => boolean, silent: boolean): void {
  const prev = useRef<SoundFrame | null>(null);
  const key = frame ? JSON.stringify(frame) : '';
  const mineRef = useRef(mine);
  useEffect(() => {
    mineRef.current = mine;
  });
  useEffect(() => {
    if (!frame) return;
    const events = silent ? [] : soundEvents(prev.current, frame, id => mineRef.current(id));
    prev.current = frame;
    const timers = events.map(e => window.setTimeout(() => playSound(e.name, e.volume), e.delayMs ?? 0));
    return () => {
      // A delayed sound (the deal) still plays if the frame changes meanwhile.
      void timers;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the frame's content
  }, [key, silent]);
}
