"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getAppChannel, onAppChannelChange, peekAppChannel } from "../online/app-channel";
import type { OnlineChannel } from "../online/channel";
import type { SocialNotice, SocialView } from "../online/social-types";

export interface SocialToast {
  id: number;
  text: string;
}

interface SocialContextValue {
  /** null until the server answered once. */
  view: SocialView | null;
  /** Sends a social command; resolves with the reply data (the new view, plus `roomId` for an accepted invite). */
  command: (body: Record<string, unknown>) => Promise<SocialView & { roomId?: string }>;
  refresh: () => void;
  toasts: SocialToast[];
  dismissToast: (id: number) => void;
}

const SocialContext = createContext<SocialContextValue | null>(null);

/** Text shown for a notice that is not an invitation (invitations open their own dialog). */
export function noticeText(notice: SocialNotice): string | null {
  switch (notice.kind) {
    case "friendRequest":
      return `${notice.from} veut t'ajouter en ami.`;
    case "friendAccepted":
      return `${notice.from} a accepté ta demande d'ami.`;
    case "inviteAnswered":
      return notice.accepted ? `${notice.from} a accepté ton invitation.` : `${notice.from} a refusé ton invitation.`;
    default:
      return null;
  }
}

/**
 * 1.7.0: the player's social state (pseudo, friends, invitations), shared by
 * the whole app. Loaded when the app channel opens, refreshed on every notice.
 */
export function SocialProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<SocialView | null>(null);
  const [toasts, setToasts] = useState<SocialToast[]>([]);
  const next = useRef(0);
  const channelRef = useRef<OnlineChannel | null>(null);

  const command = useCallback(async (body: Record<string, unknown>) => {
    const reply = await (channelRef.current ?? getAppChannel()).request(body);
    const data = reply.data as (SocialView & { roomId?: string }) | undefined;
    if (data) setView(data);
    return data as SocialView & { roomId?: string };
  }, []);

  const refresh = useCallback(() => {
    command({ command: "social" }).catch(() => {});
  }, [command]);

  useEffect(() => {
    let offs: (() => void)[] = [];
    const follow = (channel: OnlineChannel) => {
      offs.forEach((off) => off());
      channelRef.current = channel;
      offs = [
        channel.onStatus((status) => {
          if (status === "open") refresh();
        }),
        channel.onSocial((notice) => {
          refresh();
          const text = noticeText(notice);
          if (text) setToasts((list) => [...list.slice(-2), { id: ++next.current, text }]);
        }),
      ];
      if (channel.currentStatus() === "open") refresh();
    };
    // Never opens the connection itself: the app (online gate, counters) does.
    const existing = peekAppChannel();
    if (existing) follow(existing);
    const offChange = onAppChannelChange(follow);
    return () => {
      offs.forEach((off) => off());
      offChange();
    };
  }, [refresh]);

  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const value = useMemo(() => ({ view, command, refresh, toasts, dismissToast }), [view, command, refresh, toasts, dismissToast]);
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

export function useSocial(): SocialContextValue {
  const value = useContext(SocialContext);
  if (!value) throw new Error("useSocial outside SocialProvider");
  return value;
}

/** Refreshes the social view every `ms` while mounted (players screen open). */
export function useSocialPolling(ms = 10_000): void {
  const { refresh } = useSocial();
  useEffect(() => {
    refresh();
    const every = window.setInterval(refresh, ms);
    return () => window.clearInterval(every);
  }, [refresh, ms]);
}
