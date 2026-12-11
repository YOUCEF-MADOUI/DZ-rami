"use client";
import { useEffect, useState } from "react";
import { useSocial } from "@/game/social/SocialProvider";
import RoomRulesSummary from "@/components/online/RoomRulesSummary";
import { MODE_LABEL } from "@/game/core/variants";

/**
 * 1.7.0: invitation dialog and short social messages, above every screen
 * (solo game included). Accepting hands the table id to the page, which opens
 * the online lobby and joins it.
 */
export default function SocialOverlay({ onJoin }: { onJoin: (roomId: string) => void }) {
  const { view, command, refresh, toasts, dismissToast } = useSocial();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invite = view?.invites[0];

  // Drop the dialog when the invitation runs out.
  useEffect(() => {
    if (!invite) return;
    const timer = window.setTimeout(refresh, Math.max(1000, invite.expiresIn + 500));
    return () => window.clearTimeout(timer);
  }, [invite, refresh]);

  useEffect(() => {
    if (!toasts.length) return;
    const timer = window.setTimeout(() => dismissToast(toasts[0].id), 5000);
    return () => window.clearTimeout(timer);
  }, [toasts, dismissToast]);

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
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-2 z-[56] flex flex-col items-center gap-1">
        {toasts.map((t) => (
          <p key={t.id} data-social-toast className="pointer-events-auto rounded-lg bg-slate-800 px-3 py-2 text-sm text-white shadow" onClick={() => dismissToast(t.id)}>
            {t.text}
          </p>
        ))}
      </div>
    </>
  );
}
