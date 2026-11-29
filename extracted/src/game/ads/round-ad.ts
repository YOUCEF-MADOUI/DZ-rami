'use client';
import { useEffect } from 'react';

/** Last round already announced per table, kept across remounts of the game screen. */
const announced = new Map<string, number>();

/** Tests only. */
export function forgetAnnouncedRounds(): void {
  announced.clear();
}

/**
 * Online: the full-screen ad each time this device sees a new round of the
 * table (the first one included), whoever clicked "Manche suivante".
 */
export function useRoundAdBreak(
  tableKey: string,
  roundNumber: number | undefined,
  adBreak: (then: () => void) => void,
): void {
  useEffect(() => {
    if (roundNumber === undefined) return;
    if (roundNumber <= (announced.get(tableKey) ?? 0)) return;
    announced.set(tableKey, roundNumber);
    adBreak(() => {});
  }, [tableKey, roundNumber, adBreak]);
}
