'use client';
import { useOptionalSocial } from '@/game/social/SocialProvider';

/**
 * 1.8.1: during a game on a phone (or the app), beside « Menu »: 👥 with the
 * friends online and the unread messages; opens the players panel. Wide
 * screens show the folded bubble instead.
 */
export default function GamePlayersButton({ onOpen }: { onOpen: () => void }) {
  const social = useOptionalSocial();
  if (!social?.view?.me) return null;
  // 1.8.4: friend requests count too.
  const unread = social.unreadCount() + social.view.requestsIn.length;
  return (
    <button
      type="button"
      data-side-players
      onClick={onOpen}
      aria-label="Ouvrir le volet joueurs"
      className="side-btn relative rounded-lg bg-slate-800/95 px-2 py-1.5 text-sm font-bold text-white lg:hidden"
    >
      <span aria-hidden="true">👥</span>
      <span data-side-players-friends title="Amis en ligne" className="ml-1 rounded-full bg-emerald-600 px-1.5 text-[11px]">
        {social.counts.friendsOnline}
      </span>
      {unread > 0 && (
        <span data-side-players-unread title="Messages et demandes" className="unread-badge absolute -right-2 -top-2">
          {unread}
        </span>
      )}
    </button>
  );
}
