"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useSocial, useSocialPolling } from "@/game/social/SocialProvider";
import type { PresenceState, SocialEntry } from "@/game/online/social-types";

type Tab = "friends" | "online" | "requests";

export const STATE_LABEL: Record<PresenceState, string> = {
  online: "🟢 en ligne",
  solo: "🟢 en solo",
  lobby: "🟡 dans une salle",
  game: "🔴 en partie",
  offline: "⚪ hors ligne",
};

/**
 * 1.7.0 « Joueurs »: friends, players online, friend requests; invitations to
 * the table the player sits at. Refreshed every 10 s while open.
 */
export default function PlayersScreen({
  onBack,
  onCreateTable,
  notifications,
}: {
  onBack: () => void;
  /** Opens the online lobby so the player can create a table to invite into. */
  onCreateTable: () => void;
  /** 1.7.0: the notifications switch (web or APK). */
  notifications?: ReactNode;
}) {
  useSocialPolling();
  const { view, command } = useSocial();
  const [tab, setTab] = useState<Tab>("friends");
  const [pseudo, setPseudo] = useState("");
  const [message, setMessage] = useState<{ text: string; error: boolean; noTable?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (body: Record<string, unknown>, done?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await command(body);
      if (done) setMessage({ text: done, error: false });
      return true;
    } catch (e) {
      const code = (e as { code?: string }).code;
      setMessage({ text: e instanceof Error ? e.message : "Action impossible.", error: true, noTable: code === "no_table" });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const addFriend = async (event: FormEvent) => {
    event.preventDefault();
    if (await run({ command: "friendRequest", pseudo }, `Demande envoyée à ${pseudo.trim()}.`)) setPseudo("");
  };

  const row = (entry: SocialEntry, actions: ReactNode) => (
    <li key={entry.id} data-player-row={entry.pseudo} className={`flex items-center justify-between gap-2 rounded-lg bg-slate-800 px-3 py-2 ${entry.state === "offline" ? "opacity-60" : ""}`}>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{entry.pseudo}</span>
        <span className="text-xs text-slate-400">{STATE_LABEL[entry.state]}</span>
      </span>
      <span className="flex shrink-0 gap-1.5">{actions}</span>
    </li>
  );
  const inviteButton = (entry: SocialEntry) =>
    entry.invitable ? (
      <button data-invite={entry.pseudo} disabled={busy} onClick={() => run({ command: "invite", id: entry.id }, `Invitation envoyée à ${entry.pseudo}.`)} className="rounded bg-emerald-700 px-2 py-1 text-xs font-bold">
        Inviter
      </button>
    ) : null;

  const requestsCount = view?.requestsIn.length ?? 0;
  const tabs: [Tab, string][] = [
    ["friends", `Amis (${view?.friends.length ?? 0})`],
    ["online", "En ligne"],
    ["requests", requestsCount ? `Demandes (${requestsCount})` : "Demandes"],
  ];

  return (
    <div data-players-screen className="flex h-full flex-col gap-3 overflow-y-auto bg-slate-900 p-4 text-white">
      <header className="flex items-center justify-between gap-2">
        <button onClick={onBack} className="btn-secondary w-auto px-3 py-1">
          ← Retour
        </button>
        <h1 className="text-xl font-bold text-amber-400">Joueurs</h1>
        <span className="truncate text-sm text-slate-300">{view?.me?.pseudo}</span>
      </header>
      {notifications}
      <div role="tablist" className="grid grid-cols-3 gap-1">
        {tabs.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} data-tab={key} onClick={() => setTab(key)} className={`rounded-lg px-2 py-2 text-sm font-bold ${tab === key ? "bg-amber-500 text-slate-900" : "bg-slate-800"}`}>
            {label}
          </button>
        ))}
      </div>
      {message && (
        <div role={message.error ? "alert" : "status"} className={`rounded-lg p-2 text-sm ${message.error ? "bg-red-950 text-red-200" : "bg-emerald-950 text-emerald-200"}`}>
          {message.text}
          {message.noTable && (
            <button data-create-table onClick={onCreateTable} className="ml-2 rounded bg-amber-500 px-2 py-0.5 text-xs font-bold text-slate-900">
              Créer une table
            </button>
          )}
        </div>
      )}
      {!view ? (
        <p className="text-slate-400">Chargement…</p>
      ) : tab === "friends" ? (
        <ul className="space-y-2">
          {view.friends.length === 0 && <li className="text-sm text-slate-400">Pas encore d&apos;ami : ajoute un joueur depuis l&apos;onglet Demandes.</li>}
          {view.friends.map((f) =>
            row(
              f,
              <>
                {inviteButton(f)}
                <button data-remove-friend={f.pseudo} disabled={busy} onClick={() => window.confirm(`Retirer ${f.pseudo} de tes amis ?`) && run({ command: "friendRemove", id: f.id })} className="rounded bg-slate-700 px-2 py-1 text-xs text-red-300">
                  Retirer
                </button>
              </>,
            ),
          )}
        </ul>
      ) : tab === "online" ? (
        <ul className="space-y-2">
          {view.online.length === 0 && <li className="text-sm text-slate-400">Personne d&apos;autre en ligne pour le moment.</li>}
          {view.online.map((p) => row(p, <>{p.friend && <span className="text-xs text-amber-300">ami</span>}{inviteButton(p)}</>))}
        </ul>
      ) : (
        <div className="space-y-4">
          <form onSubmit={addFriend} className="flex gap-2">
            <input aria-label="Pseudo du joueur à ajouter" data-add-friend-input value={pseudo} maxLength={20} onChange={(e) => setPseudo(e.target.value)} placeholder="Pseudo du joueur" className="min-w-0 flex-1 rounded-lg bg-slate-800 px-3 py-2" />
            <button type="submit" data-add-friend disabled={busy || pseudo.trim().length < 3} className="rounded-lg bg-emerald-700 px-3 font-bold">
              Ajouter
            </button>
          </form>
          <section>
            <h2 className="mb-1 text-sm font-bold text-slate-300">Reçues</h2>
            <ul className="space-y-2">
              {view.requestsIn.length === 0 && <li className="text-sm text-slate-400">Aucune demande reçue.</li>}
              {view.requestsIn.map((r) => (
                <li key={r.id} data-request-in={r.pseudo} className="flex items-center justify-between rounded-lg bg-slate-800 px-3 py-2">
                  <span className="font-semibold">{r.pseudo}</span>
                  <span className="flex gap-1.5">
                    <button data-accept-request={r.pseudo} disabled={busy} onClick={() => run({ command: "friendAnswer", id: r.id, accept: true }, `${r.pseudo} est maintenant ton ami.`)} className="rounded bg-emerald-700 px-2 py-1 text-xs font-bold">
                      Accepter
                    </button>
                    <button disabled={busy} onClick={() => run({ command: "friendAnswer", id: r.id, accept: false })} className="rounded bg-slate-700 px-2 py-1 text-xs">
                      Refuser
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="mb-1 text-sm font-bold text-slate-300">Envoyées</h2>
            <ul className="space-y-2">
              {view.requestsOut.length === 0 && <li className="text-sm text-slate-400">Aucune demande en attente.</li>}
              {view.requestsOut.map((r) => (
                <li key={r.id} className="flex items-center justify-between rounded-lg bg-slate-800 px-3 py-2">
                  <span>{r.pseudo}</span>
                  <button disabled={busy} onClick={() => run({ command: "friendCancel", id: r.id })} className="rounded bg-slate-700 px-2 py-1 text-xs">
                    Annuler
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
