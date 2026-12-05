"use client";
import { useEffect, useState } from "react";
import { useSocial } from "@/game/social/SocialProvider";
import { devicePushOn, disablePush, enablePush, onNativeNotificationTap, pushSupport } from "@/game/social/push-client";

/** 1.7.0 « Notifications » switch: invitations and friend requests from friends when the app is closed. */
export default function NotificationToggle() {
  const { command, refresh } = useSocial();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const support = typeof window === "undefined" ? "unsupported" : pushSupport();

  useEffect(() => {
    let active = true;
    devicePushOn().then((value) => active && setOn(value)).catch(() => active && setOn(false));
    let off = () => {};
    void onNativeNotificationTap(refresh).then((stop) => (off = stop));
    return () => {
      active = false;
      off();
    };
  }, [refresh]);

  if (support === "unsupported") return null;
  const toggle = async () => {
    setBusy(true);
    setError("");
    try {
      if (on) await disablePush(command);
      else await enablePush(command);
      setOn(!on);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Notifications indisponibles.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-lg bg-slate-800 p-3 text-sm">
      <button type="button" data-push-toggle aria-pressed={!!on} disabled={busy || on === null} onClick={toggle} className="flex w-full items-center justify-between">
        <span className="text-left">
          <span className="block font-bold text-slate-200">Notifications</span>
          <span className="text-xs text-slate-400">Invitations et demandes de tes amis, même app fermée</span>
        </span>
        <span className={on ? "font-bold text-emerald-300" : "font-bold text-slate-400"}>{on ? "🔔 Activées" : "🔕 Coupées"}</span>
      </button>
      {error && <p role="alert" className="mt-1 text-red-300">{error}</p>}
    </div>
  );
}
