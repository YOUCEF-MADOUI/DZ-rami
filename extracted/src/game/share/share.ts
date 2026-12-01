/**
 * "Partager le jeu": the phone's share sheet in the app (Capacitor Share),
 * the browser's on a mobile site, else a copy to the clipboard.
 */
import QRCode from "qrcode";

export const SHARE_URL = "https://rami.livereon.com/android";
export const SHARE_MESSAGE =
  "Viens jouer au rami algérien avec moi sur DZ-rami ! 🃏\n" +
  "Télécharge l'app : https://rami.livereon.com/android\n" +
  "ou joue directement : https://rami.livereon.com";

export type ShareOutcome = "shared" | "copied" | "cancelled" | "manual";
export interface ShareEnv {
  capacitorShare?: (o: { title: string; text: string; url?: string }) => Promise<unknown>;
  navigatorShare?: (data: ShareData) => Promise<void>;
  clipboard?: Pick<Clipboard, "writeText">;
}

/** The player closed the share sheet: not an error. */
function isCancel(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null;
  return e?.name === "AbortError" || /cancel/i.test(e?.message ?? "");
}

async function copy(text: string, clipboard?: Pick<Clipboard, "writeText">): Promise<"copied" | "manual"> {
  if (!clipboard) return "manual";
  try {
    await clipboard.writeText(text);
    return "copied";
  } catch {
    return "manual";
  }
}

export async function shareGame(env: ShareEnv): Promise<ShareOutcome> {
  const data = { title: "DZ-rami", text: SHARE_MESSAGE };
  for (const share of [env.capacitorShare, env.navigatorShare]) {
    if (!share) continue;
    try {
      await share(data);
      return "shared";
    } catch (error) {
      if (isCancel(error)) return "cancelled";
      // Share sheet unavailable here: try the next way.
    }
  }
  return copy(SHARE_MESSAGE, env.clipboard);
}

export function copyLink(clipboard?: Pick<Clipboard, "writeText">): Promise<"copied" | "manual"> {
  return copy(SHARE_URL, clipboard);
}

export function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 1 });
}
