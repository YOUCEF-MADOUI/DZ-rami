import { isNativeApp } from "../native/platform";

/** Which ad network fills the slots. Only "house" (own promotion) exists today. */
export type AdsMode = "house" | "admob" | "adsense";

export function adsMode(): AdsMode {
  const value = process.env.NEXT_PUBLIC_ADS;
  return value === "admob" || value === "adsense" ? value : "house";
}

/** "Continuer" appears after this delay on the full-screen ad. */
export const INTERSTITIAL_DELAY_MS = 5000;

export type AdPlatform = "android" | "web";

export function adPlatform(): AdPlatform {
  return isNativeApp() ? "android" : "web";
}

/** House promotion shown in the ad slots. */
export function housePromo(platform: AdPlatform): { title: string; url: string } {
  return platform === "android"
    ? { title: "Joue en ligne avec tes amis", url: "rami.livereon.com" }
    : { title: "Télécharge l'app Android", url: "rami.livereon.com/android" };
}
