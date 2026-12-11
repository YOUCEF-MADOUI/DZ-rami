"use client";
import { useState } from "react";
import { useSocial } from "@/game/social/SocialProvider";
import { PseudoForm } from "./PseudoGate";
import Avatar from "./Avatar";

/** « Profil » block of Paramètres: name#tag, avatar or photo, invitations, blocked players. */
export default function ProfileSettings() {
  const { view, command } = useSocial();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const me = view?.me;
  if (!me) return null;
  const run = async (body: Record<string, unknown>) => {
    setError("");
    try {
      await command(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réglage impossible.");
    }
  };
  return (
    <section data-profile-settings className="space-y-2 rounded-lg bg-slate-800 p-3 text-sm">
      <h3 className="font-bold text-amber-400">Profil</h3>
      {editing ? (
        <PseudoForm initial={me} submitLabel="Enregistrer le profil" onDone={() => setEditing(false)} />
      ) : (
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-slate-200">
            <Avatar id={me.id} avatar={me.avatar} photoRev={me.photoRev} size={32} />
            <strong className="truncate text-white">
              {me.pseudo}
              <span className="font-normal text-slate-400">#{me.tag}</span>
            </strong>
          </span>
          <button type="button" data-edit-pseudo onClick={() => setEditing(true)} className="rounded bg-slate-700 px-2 py-1 text-xs font-bold text-amber-300">
            Modifier
          </button>
        </div>
      )}
      <button type="button" data-accept-invites aria-pressed={me.acceptsInvites} onClick={() => run({ command: "setAcceptsInvites", on: !me.acceptsInvites })} className="flex w-full items-center justify-between rounded-lg bg-slate-900 p-2">
        <span className="font-bold text-slate-200">Accepter les invitations</span>
        <span className={me.acceptsInvites ? "font-bold text-emerald-300" : "font-bold text-slate-400"}>{me.acceptsInvites ? "✅ Oui" : "🚫 Non"}</span>
      </button>
      {view.blocked.length > 0 && (
        <div data-blocked-list className="space-y-1">
          <h4 className="font-bold text-slate-300">Joueurs bloqués</h4>
          {view.blocked.map((b) => (
            <div key={b.id} className="flex items-center justify-between rounded bg-slate-900 px-2 py-1">
              <span>
                {b.pseudo}
                <span className="text-slate-500">#{b.tag}</span>
              </span>
              <button type="button" data-unblock={b.id} onClick={() => run({ command: "unblock", id: b.id })} className="rounded bg-slate-700 px-2 py-0.5 text-xs">
                Débloquer
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </section>
  );
}
