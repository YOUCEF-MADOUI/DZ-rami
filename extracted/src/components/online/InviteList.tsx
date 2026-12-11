"use client";
import { useState } from "react";
import { useOptionalSocial } from "@/game/social/SocialProvider";
import Avatar from "../social/Avatar";

/**
 * 1.8.0: in the lobby, seated at a table not started with a free seat —
 * friends online first, then the other players online, each with « Inviter ».
 */
export default function InviteList({ exclude = [] }: { exclude?: string[] }) {
  const social = useOptionalSocial();
  const [invited, setInvited] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState("");
  const view = social?.view;
  if (!social || !view?.me) return null;
  const { command } = social;
  const away = (e: { id: string; invitable: boolean }) => e.invitable && !exclude.includes(e.id);
  const friends = view.friends.filter(away);
  const strangers = view.online.filter((e) => !e.friend && away(e));
  const people = [...friends, ...strangers];
  const invite = async (id: string) => {
    setError("");
    try {
      await command({ command: "invite", id });
      setInvited((s) => new Set(s).add(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invitation impossible.");
    }
  };
  return (
    <section data-invite-list className="space-y-2">
      <h4 className="text-sm font-bold uppercase tracking-wider text-amber-400">Inviter des joueurs</h4>
      {people.length === 0 && <p className="text-sm text-slate-400">Personne d&apos;autre en ligne pour le moment.</p>}
      <ul className="max-h-60 space-y-1 overflow-y-auto">
        {people.map((e) => (
          <li key={e.id} data-invite-row={e.pseudo} className="flex items-center gap-2 rounded-lg bg-slate-800 px-2 py-1.5">
            <Avatar id={e.id} avatar={e.avatar} photoRev={e.photoRev} size={30} />
            <span className="min-w-0 flex-1 truncate text-sm">
              {e.pseudo}
              <span className="text-slate-500">#{e.tag}</span>
              {e.friend && <span className="ml-1 text-xs text-emerald-300">ami</span>}
            </span>
            <button type="button" data-invite disabled={invited.has(e.id)} onClick={() => invite(e.id)} className="rounded bg-emerald-700 px-2 py-1 text-xs font-bold disabled:bg-slate-700">
              {invited.has(e.id) ? "Invité ✓" : "Inviter"}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </section>
  );
}
