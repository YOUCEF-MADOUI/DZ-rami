"use client";
import { useCallback, useSyncExternalStore } from "react";
import type { ChannelStatus } from "../online/channel";
import { getAppChannel, onAppChannelChange, resetAppChannel } from "../online/app-channel";

/** Follows the status of whichever app channel is current, across resets. */
function subscribe(notify: () => void): () => void {
  let offStatus = getAppChannel().onStatus(notify);
  const offChange = onAppChannelChange((channel) => {
    offStatus();
    offStatus = channel.onStatus(notify);
    notify();
  });
  return () => {
    offStatus();
    offChange();
  };
}
const status = (): ChannelStatus => getAppChannel().currentStatus();
const serverStatus = (): ChannelStatus => "connecting";

/** Is the game server reachable right now? Every game mode requires it. */
export function useOnlineGate(): { online: boolean; status: ChannelStatus; retry: () => void } {
  const current = useSyncExternalStore(subscribe, status, serverStatus);
  const retry = useCallback(() => {
    resetAppChannel();
  }, []);
  return { online: current === "open", status: current, retry };
}
