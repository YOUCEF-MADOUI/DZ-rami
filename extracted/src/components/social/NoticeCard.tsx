"use client";
import { useEffect, useState } from "react";
import { useSocial, type SocialToast } from "@/game/social/SocialProvider";
import Avatar from "./Avatar";

/** How long each kind of card stays (it can always be closed). */
const SHOWN_MS: Record<SocialToast["kind"], number> = { chat: 9000, friend: 20000, info: 6000 };

/** 1.8.4: one large card at the top of the screen: who, what, and the answer buttons. */
export default function NoticeCard({ toast, onReply }: { toast: SocialToast; onReply?: () => void }) {
  const { view, people, dismissToast, command, notify, askChat } = useSocial();
  const [busy, setBusy] = useState(false);
  const { id, kind, fromId } = toast;
  useEffect(() => {
    const timer = window.setTimeout(() => dismissToast(id), SHOWN_MS[kind]);
    return () => window.clearTimeout(timer);
  }, [id, kind, dismissToast]);

  const known = fromId ? [...(view?.friends ?? []), ...(view?.online ?? [])].find((e) => e.id === fromId) : undefined;
  const person = known ?? (fromId ? people[fromId] : undefined);
  const answer = async (accept: boolean) => {
    setBusy(true);
    try {
      await command({ command: "friendAnswer", id: fromId, accept });
      dismissToast(id);
      if (accept) notify({ icon: "🤝", text: `${person?.pseudo ?? "Ce joueur"} est maintenant ton ami.` });
    } catch (e) {
      dismissToast(id);
      notify({ icon: "⚠️", text: e instanceof Error ? e.message : "Action impossible." });
    }
  };

  return (
    <div data-social-toast data-kind={kind} role="status" className="notice-card">
      <div className="notice-row">
        {person ? (
          <Avatar id={person.id} avatar={person.avatar} photoRev={known?.photoRev} size={40} />
        ) : (
          <span aria-hidden="true" className="notice-icon">
            {toast.icon ?? "🔔"}
          </span>
        )}
        <div className="min-w-0 flex-1 text-left">
          {kind === "chat" && (
            <p className="truncate text-sm font-bold text-sky-200">
              💬 {person?.pseudo ?? "Joueur"}
              {toast.count > 1 ? ` · ${toast.count} messages` : ""}
            </p>
          )}
          <p className={kind === "chat" ? "notice-message" : "text-sm font-semibold text-white"}>{toast.text}</p>
        </div>
        <button type="button" aria-label="Fermer la notification" onClick={() => dismissToast(id)} className="notice-close">
          ✕
        </button>
      </div>
      {kind === "chat" && fromId && onReply && (
        <button
          type="button"
          data-notice-reply
          className="btn-primary notice-button"
          onClick={() => {
            askChat(fromId);
            dismissToast(id);
            onReply();
          }}
        >
          Répondre
        </button>
      )}
      {kind === "friend" && fromId && (
        <div className="flex gap-2">
          <button type="button" data-notice-accept disabled={busy} className="btn-primary notice-button" onClick={() => void answer(true)}>
            Accepter
          </button>
          <button type="button" data-notice-refuse disabled={busy} className="btn-secondary notice-button" onClick={() => void answer(false)}>
            Refuser
          </button>
        </div>
      )}
    </div>
  );
}
