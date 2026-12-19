'use client';
/**
 * 1.8.4: a sound (and a vibration on Android) when something concerns the
 * player personally: message, friend request, invitation, hand asked, vote.
 * Follows the « Effets sonores » setting. Several at once ring only once.
 */
import { useEffect, useRef } from 'react';
import { playSound, soundOn, type SoundName } from './sounds';

export type AlertKind = 'message' | 'friend' | 'invite' | 'alert' | 'vote' | 'soft';
const VIBRATION: Record<AlertKind, number[]> = {
  message: [60],
  friend: [60, 60, 60],
  invite: [200, 100, 200],
  alert: [120, 80, 120],
  vote: [250],
  soft: [30],
};
/** The same alert does not ring again within this delay. */
export const ALERT_GAP_MS = 2500;
const last = new Map<AlertKind, number>();

export function alertPlayer(kind: AlertKind): void {
  const now = Date.now();
  if (now - (last.get(kind) ?? -Infinity) < ALERT_GAP_MS) return;
  last.set(kind, now);
  if (!soundOn()) return;
  playSound(kind satisfies SoundName, 1);
  try {
    navigator.vibrate?.(VIBRATION[kind]);
  } catch {
    // No vibration here.
  }
}

/** Tests only. */
export function __resetAlerts(): void {
  last.clear();
}

/** Rings once for each new `key` (null: nothing to announce). */
export function useAlertOnNew(key: string | null | undefined, kind: AlertKind): void {
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!key || seen.current === key) return;
    seen.current = key;
    alertPlayer(kind);
  }, [key, kind]);
}
