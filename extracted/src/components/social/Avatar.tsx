"use client";
import { useSocial } from "@/game/social/SocialProvider";
import { AVATARS } from "./avatars";

/**
 * 1.8.0: a player's picture — his photo when he is a friend (or me) and has
 * one, otherwise his drawn avatar.
 */
export default function Avatar({
  id,
  avatar,
  photoRev,
  size = 36,
  label,
  photo,
}: {
  id: string;
  avatar: number;
  photoRev?: number;
  size?: number;
  label?: string;
  /** A photo already in hand (preview before sending). */
  photo?: string;
}) {
  const { photoOf } = useSocial();
  const src = photo ?? photoOf(id, photoRev);
  return (
    <span
      data-avatar-of={id}
      role={label ? "img" : undefined}
      aria-label={label}
      className="inline-block shrink-0 overflow-hidden rounded-full ring-1 ring-slate-600"
      style={{ width: size, height: size }}
    >
      {src ? <img src={src} alt="" width={size} height={size} className="h-full w-full object-cover" /> : AVATARS[((avatar % AVATARS.length) + AVATARS.length) % AVATARS.length]}
    </span>
  );
}
