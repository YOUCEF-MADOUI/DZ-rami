"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getAppChannel, onAppChannelChange, peekAppChannel } from "../online/app-channel";
import type { OnlineChannel } from "../online/channel";
import { alertPlayer } from "../audio/alerts";
import type { ChatMessage, SocialNotice, SocialPerson, SocialView } from "../online/social-types";

/** 1.8.4: a card at the top of the screen (NoticeCard). */
export interface SocialToast {
  id: number;
  kind: "chat" | "friend" | "info";
  text: string;
  /** Emoji shown when no player is attached. */
  icon?: string;
  fromId?: string;
  /** Messages of this player since the card appeared. */
  count: number;
}

/** 1.8.0: one line of a conversation, kept in memory only. */
export interface ChatLine {
  id: string;
  mine: boolean;
  text: string;
  at: number;
  /** My message was read by the other player. */
  read?: boolean;
}

type CommandReply = SocialView & { roomId?: string; tag?: string; sent?: ChatMessage; photo?: { id: string; rev: number; data: string } };

interface SocialContextValue {
  /** null until the server answered once. */
  view: SocialView | null;
  /** Sends a social command; resolves with the reply data (the new view, plus `roomId` for an accepted invite). */
  command: (body: Record<string, unknown>) => Promise<CommandReply>;
  refresh: () => void;
  toasts: SocialToast[];
  dismissToast: (id: number) => void;
  /** 1.8.4: shows a simple card. */
  notify: (notice: { text: string; icon?: string }) => void;
  /** 1.8.4: « Répondre »: the conversation the players panel must show. */
  chatTarget: { id: string } | null;
  askChat: (id: string | null) => void;
  /** 1.8.0 chat: conversations by player id (memory only, gone when the app closes). */
  threads: Record<string, ChatLine[]>;
  openId: string | null;
  /** Opens a conversation (its unread messages are read: deleted from the server). */
  openThread: (id: string | null) => void;
  sendMessage: (to: string, text: string) => Promise<void>;
  /** Unread messages from one player, or from everybody. */
  unreadCount: (id?: string) => number;
  /** Photo of a friend (or mine), loaded once per version. */
  photoOf: (id: string, rev?: number) => string | undefined;
  counts: { friendsOnline: number; strangersOnline: number };
  /** Review 1.8.0: name, tag, avatar of anyone who wrote (even outside the lists). */
  people: Record<string, SocialPerson>;
}

const SocialContext = createContext<SocialContextValue | null>(null);

/** Text shown for a notice that is not an invitation (invitations open their own dialog). */
export function noticeText(notice: SocialNotice): string | null {
  switch (notice.kind) {
    case "friendRequest":
      return `${notice.from} veut t'ajouter en ami.`;
    case "friendAccepted":
      return `${notice.from} a accepté ta demande d'ami.`;
    case "chat":
    case "chatRead":
      return null;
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
  const [chatTarget, setChatTarget] = useState<{ id: string } | null>(null);
  const askChat = useCallback((id: string | null) => setChatTarget(id ? { id } : null), []);
  /** One card per player and kind (the newer one replaces it), three at most. */
  const show = useCallback((toast: Omit<SocialToast, "id">) => {
    const id = ++next.current;
    setToasts((list) => {
      const same = toast.fromId ? list.find((t) => t.kind === toast.kind && t.fromId === toast.fromId) : undefined;
      const count = toast.kind === "chat" && same ? same.count + toast.count : toast.count;
      return [...list.filter((t) => t !== same).slice(-2), { ...toast, count, id }];
    });
  }, []);
  const notify = useCallback((notice: { text: string; icon?: string }) => show({ kind: "info", count: 1, ...notice }), [show]);
  const channelRef = useRef<OnlineChannel | null>(null);

  const command = useCallback(async (body: Record<string, unknown>) => {
    const reply = await (channelRef.current ?? getAppChannel()).request(body);
    const data = reply.data as CommandReply | undefined;
    if (data) setView(data);
    return data as CommandReply;
  }, []);

  // 1.8.0 chat: threads and unread ids live in memory only.
  const [threads, setThreads] = useState<Record<string, ChatLine[]>>({});
  const [unread, setUnread] = useState<Record<string, string[]>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef<string | null>(null);
  const readIds = useRef(new Set<string>());
  const announced = useRef(new Set<string>());

  const markRead = useCallback(
    (ids: string[]) => {
      const fresh = ids.filter((id) => !readIds.current.has(id));
      if (!fresh.length) return;
      fresh.forEach((id) => readIds.current.add(id));
      command({ command: "chatRead", ids: fresh }).catch(() => {});
    },
    [command],
  );

  const receive = useCallback(
    (messages: ChatMessage[]) => {
      const incoming = messages.filter((m) => !readIds.current.has(m.id));
      if (!incoming.length) return;
      setThreads((all) => {
        const next = { ...all };
        for (const m of incoming) {
          const list = next[m.from] ?? [];
          if (!list.some((l) => l.id === m.id)) next[m.from] = [...list, { id: m.id, mine: false, text: m.text, at: m.at }];
        }
        return next;
      });
      const open = incoming.filter((m) => m.from === openRef.current);
      const later = incoming.filter((m) => m.from !== openRef.current);
      if (open.length) markRead(open.map((m) => m.id));
      // 1.8.4: a card and a sound, once per message (the view repeats them until read).
      const fresh = later.filter((m) => !announced.current.has(m.id));
      fresh.forEach((m) => announced.current.add(m.id));
      for (const from of new Set(fresh.map((m) => m.from))) {
        const mine = fresh.filter((m) => m.from === from);
        show({ kind: "chat", fromId: from, text: mine[mine.length - 1].text, count: mine.length });
      }
      if (fresh.length) alertPlayer("message");
      if (later.length)
        setUnread((all) => {
          const next = { ...all };
          for (const m of later) if (!(next[m.from] ?? []).includes(m.id)) next[m.from] = [...(next[m.from] ?? []), m.id];
          return next;
        });
    },
    [markRead, show],
  );

  useEffect(() => {
    if (view?.unread?.length) receive(view.unread);
  }, [view, receive]);

  const [heard, setHeard] = useState<Record<string, SocialPerson>>({});
  const remember = useCallback((list: SocialPerson[]) => {
    if (list.length) setHeard((old) => ({ ...old, ...Object.fromEntries(list.map((p) => [p.id, p])) }));
  }, []);
  const people = useMemo(() => ({ ...heard, ...Object.fromEntries((view?.senders ?? []).map((p) => [p.id, p])) }), [heard, view]);

  const openThread = useCallback(
    (id: string | null) => {
      openRef.current = id;
      setOpenId(id);
      if (!id) return;
      setUnread((all) => {
        const ids = all[id];
        if (!ids?.length) return all;
        markRead(ids);
        const next = { ...all };
        delete next[id];
        return next;
      });
    },
    [markRead],
  );

  const sendMessage = useCallback(
    async (to: string, text: string) => {
      const data = await command({ command: "chatSend", to, text });
      const sent = data?.sent;
      if (!sent) return;
      setThreads((all) => ({ ...all, [to]: [...(all[to] ?? []), { id: sent.id, mine: true, text: sent.text, at: sent.at }] }));
    },
    [command],
  );

  const unreadCount = useCallback(
    (id?: string) => (id ? unread[id]?.length ?? 0 : Object.values(unread).reduce((sum, ids) => sum + ids.length, 0)),
    [unread],
  );

  // Photos: one request per player and version, kept for the session.
  const photos = useRef(new Map<string, string | null>());
  const [, setPhotoTick] = useState(0);
  const photoOf = useCallback(
    (id: string, rev?: number) => {
      if (!rev) return undefined;
      const key = `${id}:${rev}`;
      const known = photos.current.get(key);
      if (known !== undefined) return known ?? undefined;
      photos.current.set(key, null);
      command({ command: "photo", id })
        .then((data) => {
          if (data?.photo?.data) {
            photos.current.set(`${id}:${data.photo.rev}`, data.photo.data);
            setPhotoTick((t) => t + 1);
          }
        })
        .catch(() => {});
      return undefined;
    },
    [command],
  );

  const counts = useMemo(() => {
    const friendsOnline = view?.friends.filter((f) => f.state !== "offline").length ?? 0;
    const strangersOnline = view?.online.filter((e) => !e.friend && e.state !== "offline").length ?? 0;
    return { friendsOnline, strangersOnline };
  }, [view]);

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
          if (notice.fromId && notice.fromAvatar !== undefined)
            remember([{ id: notice.fromId, pseudo: notice.from, tag: notice.fromTag ?? "", avatar: notice.fromAvatar }]);
          if (notice.kind === "chat" && notice.message) {
            receive([notice.message]);
            return;
          }
          if (notice.kind === "chatRead" && notice.fromId && notice.readIds) {
            const ids = new Set(notice.readIds);
            const from = notice.fromId;
            setThreads((all) => ({ ...all, [from]: (all[from] ?? []).map((l) => (l.mine && ids.has(l.id) ? { ...l, read: true } : l)) }));
            return;
          }
          refresh();
          const text = noticeText(notice);
          if (!text) return;
          const request = notice.kind === "friendRequest";
          show({ kind: request ? "friend" : "info", text, fromId: notice.fromId, icon: request ? "👤" : "🔔", count: 1 });
          alertPlayer(request ? "friend" : "soft");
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
  }, [refresh, receive, remember, show]);

  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const value = useMemo(
    () => ({ view, command, refresh, toasts, dismissToast, notify, chatTarget, askChat, threads, openId, openThread, sendMessage, unreadCount, photoOf, counts, people }),
    [view, command, refresh, toasts, dismissToast, notify, chatTarget, askChat, threads, openId, openThread, sendMessage, unreadCount, photoOf, counts, people],
  );
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

export function useSocial(): SocialContextValue {
  const value = useContext(SocialContext);
  if (!value) throw new Error("useSocial outside SocialProvider");
  return value;
}

/** Same, or null outside the provider (screens also mounted alone, e.g. in tests). */
export function useOptionalSocial(): SocialContextValue | null {
  return useContext(SocialContext);
}

/** Refreshes the social view every `ms` while mounted (players screen open). */
export function useSocialPolling(ms = 10_000, enabled = true): void {
  const { refresh } = useSocial();
  useEffect(() => {
    // 1.8.0: off until the app opened the connection (the panel lives on the menu from the start).
    if (!enabled) return;
    refresh();
    const every = window.setInterval(refresh, ms);
    return () => window.clearInterval(every);
  }, [refresh, ms, enabled]);
}
