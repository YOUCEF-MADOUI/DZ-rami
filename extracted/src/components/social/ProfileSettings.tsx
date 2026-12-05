"use client";
import { useState } from "react";
import { useSocial } from "@/game/social/SocialProvider";
import { PseudoForm } from "./PseudoGate";

/** 1.7.0 « Profil » block of Paramètres: change the pseudo, accept invitations or not. */
export default function ProfileSettings() {
  const { view, command } = useSocial();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const me = view?.me;
  if (!me) return null;
  const toggle = async () => {
    setError("");
    try {
      await command({ command: "setAcceptsInvites", on: !me.acceptsInvites });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réglage impossible.");
    }
  };
  return (
    <section data-profile-settings className="space-y-2 rounded-lg bg-slate-800 p-3 text-sm">
      <h3 className="font-bold text-amber-400">Profil</h3>
      {editing ? (
        <PseudoForm initial={me.pseudo} submitLabel="Enregistrer le pseudo" onDone={() => setEditing(false)} />
      ) : (
        <div className="flex items-center justify-between">
          <span className="text-slate-200">
            Pseudo : <strong className="text-white">{me.pseudo}</strong>
          </span>
          <button type="button" data-edit-pseudo onClick={() => setEditing(true)} className="rounded bg-slate-700 px-2 py-1 text-xs font-bold text-amber-300">
            Modifier
          </button>
        </div>
      )}
      <button type="button" data-accept-invites aria-pressed={me.acceptsInvites} onClick={toggle} className="flex w-full items-center justify-between rounded-lg bg-slate-900 p-2">
        <span className="font-bold text-slate-200">Accepter les invitations</span>
        <span className={me.acceptsInvites ? "font-bold text-emerald-300" : "font-bold text-slate-400"}>{me.acceptsInvites ? "✅ Oui" : "🚫 Non"}</span>
      </button>
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </section>
  );
}
