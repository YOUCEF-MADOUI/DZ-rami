'use client';
/**
 * Ad breaks, banner counting and the internet requirement for every game
 * mode. Without a provider (unit tests of single screens) everything is a
 * pass-through: no ad, no internet check.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useOnlineGate } from '../hooks/useOnlineGate';
import { INTERSTITIAL_DELAY_MS } from './config';
import AdInterstitial from '@/components/ads/AdInterstitial';
import OfflineGate from '@/components/ads/OfflineGate';

export interface Monetization {
  /** Internet check, then the full-screen ad, then `then()`. */
  adBreak(then: () => void): void;
  /** Internet check only (resume a saved game, open the online lobby). */
  whenOnline(then: () => void): void;
  countBanner(): void;
  requireOnline: boolean;
  /** True while the full-screen ad covers the screen. */
  adShowing: boolean;
}

export interface AdCounter {
  count(kind: 'banner' | 'interstitial'): void;
}

const PASS_THROUGH: Monetization = {
  adBreak: then => then(),
  whenOnline: then => then(),
  countBanner() {},
  requireOnline: false,
  adShowing: false,
};

const MonetizationContext = createContext<Monetization>(PASS_THROUGH);

export function useMonetization(): Monetization {
  return useContext(MonetizationContext);
}

/** Tests that render the whole app switch the provider off with this. */
let disabled = false;
export function setMonetizationDisabled(value: boolean): void {
  disabled = value;
}

type Gate = { online: boolean; retry: () => void };
type Pending = { then: () => void; ad: boolean };
const NO_COUNTER: AdCounter = { count() {} };

export function MonetizationProvider({
  children,
  useGate = useOnlineGate,
  delayMs = INTERSTITIAL_DELAY_MS,
  tally = NO_COUNTER,
}: {
  children: ReactNode;
  useGate?: () => Gate;
  delayMs?: number;
  tally?: AdCounter;
}) {
  if (disabled) return <>{children}</>;
  return <ActiveProvider useGate={useGate} delayMs={delayMs} tally={tally}>{children}</ActiveProvider>;
}

function ActiveProvider({ children, useGate, delayMs, tally }: { children: ReactNode; useGate: () => Gate; delayMs: number; tally: AdCounter }) {
  const gate = useGate();
  const [pending, setPending] = useState<Pending | null>(null);
  const showAd = !!pending?.ad && gate.online;

  // Online and no ad to show: run the waiting action straight away.
  useEffect(() => {
    if (!pending || pending.ad || !gate.online) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      setPending(null);
      pending.then();
    });
    return () => { live = false; };
  }, [pending, gate.online]);

  // One interstitial counted per ad actually displayed.
  useEffect(() => {
    if (showAd) tally.count('interstitial');
  }, [showAd, tally]);

  const adBreak = useCallback((then: () => void) => setPending({ then, ad: true }), []);
  const whenOnline = useCallback((then: () => void) => {
    if (gate.online) then();
    else setPending({ then, ad: false });
  }, [gate.online]);
  const countBanner = useCallback(() => tally.count('banner'), [tally]);

  const value = useMemo<Monetization>(
    () => ({ adBreak, whenOnline, countBanner, requireOnline: true, adShowing: showAd }),
    [adBreak, whenOnline, countBanner, showAd],
  );

  const close = () => {
    const p = pending;
    setPending(null);
    p?.then();
  };

  return (
    <MonetizationContext.Provider value={value}>
      {children}
      {pending && !gate.online && <OfflineGate onRetry={gate.retry} onCancel={() => setPending(null)} />}
      {showAd && <AdInterstitial delayMs={delayMs} onClose={close} />}
    </MonetizationContext.Provider>
  );
}
