'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { useMonetization } from '@/game/ads/MonetizationProvider';
import { adPlatform, housePromo } from '@/game/ads/config';

const PORTRAIT = '(orientation: portrait)';
/** One banner impression per full minute on screen, like an AdMob refresh. */
export const BANNER_REFRESH_MS = 60_000;

function subscribePortrait(notify: () => void) {
  const mql = window.matchMedia(PORTRAIT);
  mql.addEventListener('change', notify);
  return () => mql.removeEventListener('change', notify);
}
const isPortrait = () => window.matchMedia(PORTRAIT).matches;
const noPortraitOnServer = () => false;

function subscribeVisible(notify: () => void) {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
}
const isVisible = () => document.visibilityState !== 'hidden';
const visibleOnServer = () => true;

/** House banner at the bottom of the screen, portrait only. */
export default function AdBanner() {
  const portrait = useSyncExternalStore(subscribePortrait, isPortrait, noPortraitOnServer);
  const visible = useSyncExternalStore(subscribeVisible, isVisible, visibleOnServer);
  const { countBanner, adShowing } = useMonetization();
  const shown = portrait && !adShowing;

  // The minute restarts from zero whenever the banner leaves the screen.
  useEffect(() => {
    if (!shown || !visible) return;
    const timer = window.setInterval(countBanner, BANNER_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [shown, visible, countBanner]);

  if (!shown) return null;
  const promo = housePromo(adPlatform());
  return (
    <aside data-ad-banner aria-label="Publicité"
      className="ad-banner flex flex-shrink-0 items-center justify-center gap-2 border-t border-amber-900/50 bg-[#123422] px-3 text-sm">
      <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-slate-200">Publicité</span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-[13px] font-bold text-amber-300">{promo.title}</span>
        <span className="truncate font-mono text-[12px] text-white">{promo.url}</span>
      </span>
    </aside>
  );
}
