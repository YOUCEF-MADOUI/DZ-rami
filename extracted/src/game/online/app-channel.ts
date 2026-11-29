/**
 * One WebSocket for the whole app: it proves the device is online (every
 * game mode requires it), carries the online multiplayer and the ad counter.
 */
import { OnlineChannel, setActiveChannel } from "./channel";
import { playerIdentity, rememberSessionToken, sessionToken } from "./client";
import { wsUrl } from "./api-base";

type Factory = () => OnlineChannel;

const defaultFactory: Factory = () =>
  new OnlineChannel(wsUrl(), { token: sessionToken, saveToken: rememberSessionToken, identity: playerIdentity });

let factory: Factory = defaultFactory;
let current: OnlineChannel | null = null;

/** The app-wide channel, created and started on first use. */
export function getAppChannel(): OnlineChannel {
  if (!current) {
    current = factory();
    setActiveChannel(current);
    current.start();
  }
  return current;
}

const changeListeners = new Set<(channel: OnlineChannel) => void>();

/** Called with the new channel each time `resetAppChannel` replaces it. */
export function onAppChannelChange(cb: (channel: OnlineChannel) => void): () => void {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
}

/** Closes the current channel and starts a brand-new one ("Réessayer", "Reconnecter"). */
export function resetAppChannel(): OnlineChannel {
  const old = current;
  current = null;
  old?.close();
  const fresh = getAppChannel();
  for (const cb of changeListeners) cb(fresh);
  return fresh;
}

/** Tests only: replace how the channel is built (null restores the real one). */
export function setAppChannelFactory(next: Factory | null): void {
  current?.close();
  current = null;
  setActiveChannel(null);
  factory = next ?? defaultFactory;
}
