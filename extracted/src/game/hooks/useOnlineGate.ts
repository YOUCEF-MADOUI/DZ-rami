"use client";
import { useCallback, useEffect, useState } from "react";
import type { ChannelStatus } from "../online/channel";
import { getAppChannel, resetAppChannel } from "../online/app-channel";

/** Is the game server reachable right now? Every game mode requires it. */
export function useOnlineGate(): { online: boolean; status: ChannelStatus; retry: () => void } {
  const [status, setStatus] = useState<ChannelStatus>(() => getAppChannel().currentStatus());
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const channel = getAppChannel();
    setStatus(channel.currentStatus());
    return channel.onStatus(setStatus);
  }, [generation]);
  const retry = useCallback(() => {
    resetAppChannel();
    setGeneration((n) => n + 1);
  }, []);
  return { online: status === "open", status, retry };
}
