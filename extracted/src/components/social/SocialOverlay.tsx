"use client";
import { useEffect, useState } from "react";
import { useSocial } from "@/game/social/SocialProvider";
import RoomRulesSummary from "@/components/online/RoomRulesSummary";
import { alertPlayer } from "@/game/audio/alerts";
import { NOTICE_STACK_ID } from "@/components/NoticePortal";
import NoticeCard from "./NoticeCard";
import { MODE_LABEL } from "@/game/core/variants";

/**
 * 1.7.0: invitation dialog and short social messages, above every screen
 * (solo game included). Accepting hands the table id to the page, which opens
 * the online lobby and joins it.
 */
export default function SocialOverlay({ onJoin, onReply }: { onJoin: (roomId: string) => void; /** 1.8.4: opens the players panel on the conversation. */ onReply?: () => void }) {
  const { view, command, refresh, toasts } = useSocial();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invite = view?.invites[0];

  // Drop the dialog when the invitation runs out.
  useEffect(() => {
    if (!invite) return;
    const timer = window.setTimeout(refresh, Math.max(1000, invite.expiresIn + 500));
    return () => window.clearTimeout(timer);
  }, [invite, refresh]);

  // 1.8.4: the invitation rings, and once more if it is still waiting.
  const inviteId = invite?.id;
  useEffect(() => {
    if (!inviteId) return;
    alertPlayer("invite");
    const again = window.setTimeout(() => alertPlayer("invite"), 4000);
    return () => window.clearTimeout(again);
  }, [inviteId]);

  const answer = async (accept: boolean) => {
    if (!invite) return;
    setBusy(true);
    setError("");
    try {
      const data = await command({ command: "inviteAnswer", id: invite.id, accept });
      if (accept && data?.roomId) onJoin(data.roomId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invitation impossible.");
      refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {invite && (
        <div data-invite-dialog role="dialog" aria-modal="true" aria-labelledby="invite-title" className="fixed inset-0 z-[55] flex items-center justify-center bg-slate-950/80 p-6">
          <div className="flex max-h-full w-full max-w-sm flex-col rounded-2xl bg-slate-900 p-5 text-white shadow-xl">
            <h2 id="invite-title" className="mb-2 text-lg font-bold text-amber-400">
              Invitation
            </h2>
            <p className="mb-2">
              <strong>
                {invite.from}
                <span className="font-normal text-slate-400">#{invite.fromTag}</span>
              </strong>{" "}
              t&apos;invite à sa table « {invite.roomName} ».
            </p>
            <p data-invite-mode className="mb-2 text-sm text-slate-200">
              {invite.config.variant === "teams" ? "2 contre 2" : "Rami classique"}
              {invite.config.mode && <> · {MODE_LABEL[invite.config.mode]}</>} · places {invite.count}/{invite.capacity}
            </p>
            <div className="mb-4 min-h-0 overflow-y-auto">
              <RoomRulesSummary config={invite.config} />
            </div>
            {error && (
              <p role="alert" className="mb-2 text-sm text-red-300">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <button data-accept-invite disabled={busy} onClick={() => answer(true)} className="btn-primary flex-1 py-2">
                Rejoindre
              </button>
              <button data-decline-invite disabled={busy} onClick={() => answer(false)} className="btn-secondary flex-1 py-2">
                Refuser
              </button>
            </div>
          </div>
        </div>
      )}
      {error && !invite && (
        <p role="alert" className="fixed left-1/2 top-2 z-[56] -translate-x-1/2 rounded-lg bg-red-950 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
      <div id={NOTICE_STACK_ID} aria-live="polite" className="notice-stack">
        {toasts.map((t) => (
          <NoticeCard key={t.id} toast={t} onReply={onReply} />
        ))}
      </div>
    </>
  );
}
