'use client';
import { useEffect } from 'react';
import { getAppChannel } from '../online/app-channel';
import { adPlatform } from './config';
import { AdTally } from './tally';
import { GameTally } from '../stats/game-tally';
import { AdblockDetector, useAdblockProbe } from './adblock';

let tally: AdTally | null = null;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The device's ad counter, sent over the app channel. */
export function getAppTally(): AdTally {
  tally ??= new AdTally(storage(), body => getAppChannel().request(body), adPlatform(), () => Date.now());
  return tally;
}

let games: GameTally | null = null;
/** 1.7.0: the device's game counter (solo, same device), sent over the app channel. */
export function getGameTally(): GameTally {
  games ??= new GameTally(storage(), body => getAppChannel().request(body), () => Date.now());
  return games;
}

/** Tries a send every minute (the tally keeps its 5-minute pace) and right away when the app goes to background. */
export function useAdTallyFlushing(): void {
  useEffect(() => {
    const t = getAppTally();
    const g = getGameTally();
    const every = window.setInterval(() => {
      void t.flush();
      void g.flush();
    }, 60_000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        void t.flush(true);
        void g.flush(true);
      }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);
}

const appDetector = () =>
  new AdblockDetector(
    ((input, init) => globalThis.fetch(input, init)) as typeof fetch,
    () => getAppChannel().currentStatus() === 'open',
  );
const reportAdblock = (blocked: boolean) => getAppTally().setAdblock(blocked);

/** Counts devices with an ad blocker (house mode: nothing is shown to the player). */
export function useAppAdblockProbe(): void {
  useAdblockProbe(appDetector, reportAdblock);
}
