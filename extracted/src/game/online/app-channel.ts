/**
 * One WebSocket for the whole app: it proves the device is online (every
 * game mode requires it), carries the online multiplayer and the ad counter.
 */
import { OnlineChannel, setActiveChannel } from "./channel";
import { playerIdentity, rememberSessionToken, sessionToken } from "./client";
import { wsUrl } from "./api-base";

type Factory = () => OnlineChannel;

let activity: string | undefined;
/** 1.7.0: what the app is doing ("menu", "solo", "local"), sent with the heartbeat. */
export function setAppActivity(next: "menu" | "solo" | "local"): void {
  activity = next;
}

const defaultFactory: Factory = () =>
  new OnlineChannel(wsUrl(), {
    token: sessionToken,
    saveToken: rememberSessionToken,
    identity: playerIdentity,
    activity: () => activity,
  });

let factory: Factory = defaultFactory;
let current: OnlineChannel | null = null;

const changeListeners = new Set<(channel: OnlineChannel) => void>();

/** The app-wide channel, created and started on first use. */
export function getAppChannel(): OnlineChannel {
  if (!current) {
    const created = factory();
    current = created;
    setActiveChannel(created);
    created.start();
    // 1.7.0: listeners that only follow the channel learn it exists now.
    for (const cb of changeListeners) cb(created);
  }
  return current;
}

/** 1.7.0: the current channel without creating it (null before anything needed the server). */
export function peekAppChannel(): OnlineChannel | null {
  return current;
}

/** Called with the new channel each time one is created (first use, `resetAppChannel`). */
export function onAppChannelChange(cb: (channel: OnlineChannel) => void): () => void {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
}

/** Closes the current channel and starts a brand-new one ("Réessayer", "Reconnecter"). */
export function resetAppChannel(): OnlineChannel {
  const old = current;
  current = null;
  old?.close();
  // getAppChannel tells the listeners about the new channel.
  return getAppChannel();
}

/** Tests only: replace how the channel is built (null restores the real one). */
export function setAppChannelFactory(next: Factory | null): void {
  current?.close();
  current = null;
  setActiveChannel(null);
  factory = next ?? defaultFactory;
}
