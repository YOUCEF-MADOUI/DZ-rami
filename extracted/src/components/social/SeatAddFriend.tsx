"use client";
import { useState } from "react";
import { useOptionalSocial } from "@/game/social/SocialProvider";

/** 1.8.0: « + » right of a player's name at the table — a human, not me, not a friend, not already asked. */
export default function SeatAddFriend({ profileId, name }: { profileId?: string; name: string }) {
  const social = useOptionalSocial();
  const [sent, setSent] = useState(false);
  const view = social?.view;
  if (!social || !view?.me || !profileId || sent) return null;
  if (profileId === view.me.id || view.friends.some((f) => f.id === profileId) || view.requestsOut.some((r) => r.id === profileId)) return null;
  return (
    <button
      type="button"
      data-add-friend-seat
      aria-label={`Ajouter ${name} en ami`}
      title={`Ajouter ${name} en ami`}
      onClick={(event) => {
        event.stopPropagation();
        setSent(true);
        void social.command({ command: "friendRequestId", id: profileId }).catch(() => setSent(false));
      }}
      className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold leading-none text-white"
    >
      +
    </button>
  );
}
