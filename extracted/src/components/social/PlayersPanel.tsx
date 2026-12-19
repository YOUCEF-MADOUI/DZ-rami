"use client";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useSocial, useSocialPolling } from "@/game/social/SocialProvider";
import type { PresenceState, SocialEntry } from "@/game/online/social-types";
import Avatar from "./Avatar";
import ChatThread from "./ChatThread";

type Tab = "liste" | "messages" | "ajouter";
const STORAGE_KEY = "dzr.panel";

export const STATE_LABEL: Record<PresenceState, string> = {
  online: "En ligne",
  solo: "En solo",
  lobby: "Dans une salle",
  game: "En partie",
  offline: "Hors ligne",
};
const STATE_DOT: Record<PresenceState, string> = {
  online: "bg-emerald-400",
  solo: "bg-emerald-400",
  lobby: "bg-amber-400",
  game: "bg-red-400",
  offline: "bg-slate-500",
};

function readFolded(): boolean {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) !== "open";
  } catch {
    return true;
  }
}

/**
 * 1.8.0: the players panel of the menus. Folded, a pill (my avatar, friends
 * online in green, strangers online in yellow); open, three tabs: the list
 * (friends first, then players online), the messages, adding a friend.
 * Wide screens: a column on the right; phones: full screen over the menu.
 */
export default function PlayersPanel({
  expanded,
  onExpandedChange,
  onCreateTable,
  notifications,
  inGame = false,
}: {
  /** 1.8.1: during a game — starts folded; the bubble shows on wide screens only. */
  inGame?: boolean;
  expanded?: boolean;
  onExpandedChange?: (open: boolean) => void;
  /** The invitation needs a table: opens the online lobby. */
  onCreateTable?: () => void;
  notifications?: ReactNode;
}) {
  const { view, command, threads, unreadCount, counts, people, chatTarget, askChat } = useSocial();
  const [ownOpen, setOwnOpen] = useState(() => !inGame && !readFolded());
  const open = expanded ?? ownOpen;
  const setOpen = (next: boolean) => {
    try {
      // The menus remember the panel; a game never changes that choice.
      if (!inGame) window.sessionStorage.setItem(STORAGE_KEY, next ? "open" : "closed");
    } catch {
      // private mode: only for this screen
    }
    setOwnOpen(next);
    onExpandedChange?.(next);
  };
  useSocialPolling(open ? 10_000 : 30_000, Boolean(view?.me));

  const [tab, setTab] = useState<Tab>("liste");
  const [chatWith, setChatWith] = useState<string | null>(null);
  // 1.8.4: « Répondre » on a message card opens that conversation.
  const [shownTarget, setShownTarget] = useState<{ id: string } | null>(null);
  if (chatTarget && chatTarget !== shownTarget) {
    setShownTarget(chatTarget);
    setTab("messages");
    setChatWith(chatTarget.id);
  }
  useEffect(() => {
    if (chatTarget) askChat(null);
  }, [chatTarget, askChat]);
  const [friendsFolded, setFriendsFolded] = useState(false);
  const [search, setSearch] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean; noTable?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [addName, setAddName] = useState("");
  const [addTag, setAddTag] = useState("");

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const everyone = useMemo(() => {
    const map = new Map<string, SocialEntry>();
    for (const e of [...(view?.online ?? []), ...(view?.friends ?? [])]) map.set(e.id, e);
    return map;
  }, [view]);

  if (!view?.me) return null;
  const me = view.me;

  const run = async (body: Record<string, unknown>, done?: string) => {
    setBusy(true);
    setMessage(null);
    setMenuFor(null);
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

  const requested = new Set(view.requestsOut.map((r) => r.id));
  const match = (e: SocialEntry) => !search.trim() || `${e.pseudo}#${e.tag}`.toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr"));
  const rank = (e: SocialEntry) => (e.state === "offline" ? 1 : 0);
  const friends = view.friends.filter(match).sort((a, b) => rank(a) - rank(b) || a.pseudo.localeCompare(b.pseudo, "fr"));
  const strangers = view.online.filter((e) => !e.friend && e.state !== "offline").filter(match);

  const writeTo = (id: string) => {
    setMenuFor(null);
    setTab("messages");
    setChatWith(id);
  };
  const lastReceived = (id: string) => [...(threads[id] ?? [])].reverse().find((l) => !l.mine)?.text ?? "";

  const row = (e: SocialEntry) => (
    <li key={e.id} data-player-row={e.pseudo} className={`relative flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-800 ${e.state === "offline" ? "opacity-60" : ""}`}>
      <span className="relative">
        <Avatar id={e.id} avatar={e.avatar} photoRev={e.photoRev} size={34} />
        <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-slate-900 ${STATE_DOT[e.state]}`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">
          {e.pseudo}
          <span className="font-normal text-slate-500">#{e.tag}</span>
        </span>
        <span className="text-[11px] text-slate-400">{STATE_LABEL[e.state]}</span>
      </span>
      {!e.friend &&
        (requested.has(e.id) ? (
          <span className="text-[11px] text-emerald-300">✓ demandé</span>
        ) : (
          <button type="button" data-add-friend disabled={busy} onClick={() => run({ command: "friendRequestId", id: e.id }, `Demande envoyée à ${e.pseudo}.`)} aria-label={`Ajouter ${e.pseudo} en ami`} className="h-7 w-7 rounded-full bg-emerald-700 text-lg font-bold leading-none">
            +
          </button>
        ))}
      <button type="button" data-player-menu onClick={() => setMenuFor(menuFor === e.id ? null : e.id)} aria-label={`Actions pour ${e.pseudo}`} aria-expanded={menuFor === e.id} className="h-7 w-7 rounded-full bg-slate-800 text-sm">
        ⋯
      </button>
      {menuFor === e.id && (
        <div role="menu" className="absolute right-1 top-10 z-10 flex w-44 flex-col overflow-hidden rounded-lg bg-slate-800 text-sm shadow-xl ring-1 ring-slate-700">
          <button role="menuitem" data-action-write onClick={() => writeTo(e.id)} className="px-3 py-2 text-left hover:bg-slate-700">
            💬 Écrire
          </button>
          {e.invitable && (
            <button role="menuitem" data-action-invite onClick={() => run({ command: "invite", id: e.id }, `Invitation envoyée à ${e.pseudo}.`)} className="px-3 py-2 text-left hover:bg-slate-700">
              🃏 Inviter à ma table
            </button>
          )}
          {e.friend && (
            <button role="menuitem" data-action-remove onClick={() => window.confirm(`Retirer ${e.pseudo} de tes amis ?`) && run({ command: "friendRemove", id: e.id })} className="px-3 py-2 text-left hover:bg-slate-700">
              ➖ Retirer l&apos;ami
            </button>
          )}
          <button role="menuitem" data-action-report onClick={() => run({ command: "report", id: e.id, text: lastReceived(e.id) }, "Signalement envoyé. Merci.")} className="px-3 py-2 text-left hover:bg-slate-700">
            🚩 Signaler
          </button>
          <button role="menuitem" data-action-block onClick={() => window.confirm(`Bloquer ${e.pseudo} ? Il ne pourra plus t'écrire ni t'inviter.`) && run({ command: "block", id: e.id }, `${e.pseudo} est bloqué.`)} className="px-3 py-2 text-left text-red-300 hover:bg-slate-700">
            ⛔ Bloquer
          </button>
        </div>
      )}
    </li>
  );

  if (!open)
    return (
      <button
        type="button"
        data-panel-pill
        onClick={() => setOpen(true)}
        aria-label="Ouvrir le volet joueurs"
        data-in-game={inGame || undefined}
        className={`fixed bottom-20 right-2 z-[44] ${inGame ? "hidden lg:flex" : "flex"} items-center gap-1.5 rounded-full bg-slate-900/95 py-1 pl-1 pr-2 text-white shadow-xl ring-1 ring-slate-700`}
      >
        <span className="relative">
          <Avatar id={me.id} avatar={me.avatar} photoRev={me.photoRev} size={34} />
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
        </span>
        <span data-count-friends title="Amis en ligne" className="min-w-5 rounded-full bg-emerald-600 px-1.5 text-center text-xs font-bold">
          {counts.friendsOnline}
        </span>
        <span data-count-strangers title="Autres joueurs en ligne" className="min-w-5 rounded-full bg-amber-400 px-1.5 text-center text-xs font-bold text-slate-900">
          {counts.strangersOnline}
        </span>
        {unreadCount() > 0 && (
          <span data-count-unread title="Messages non lus" className="unread-badge">
            💬 {unreadCount()}
          </span>
        )}
        {view.requestsIn.length > 0 && (
          <span data-count-requests title="Demandes d'ami" className="unread-badge">
            👤 {view.requestsIn.length}
          </span>
        )}
        <span aria-hidden="true" className="text-slate-300">
          ◂
        </span>
      </button>
    );

  const conversations = Object.keys(threads).sort((a, b) => unreadCount(b) - unreadCount(a));
  // Review 1.8.0: someone in none of the lists still has a name (he wrote).
  const who = (id: string): { pseudo: string; tag?: string; avatar: number; photoRev?: number } | undefined => everyone.get(id) ?? people[id];
  const chatEntry = chatWith ? who(chatWith) : undefined;
  const tabs: [Tab, string][] = [
    ["liste", "👥"],
    ["messages", unreadCount() ? `💬 ${unreadCount()}` : "💬"],
    ["ajouter", view.requestsIn.length ? `➕ ${view.requestsIn.length}` : "➕"],
  ];
  const tabLabel: Record<Tab, string> = { liste: "Liste des joueurs", messages: "Messages", ajouter: "Ajouter un ami" };

  const submitAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (await run({ command: "friendRequest", pseudo: `${addName.trim()}#${addTag}` }, `Demande envoyée à ${addName.trim()}#${addTag}.`)) {
      setAddName("");
      setAddTag("");
    }
  };

  return (
    <aside
      data-players-panel
      aria-label="Joueurs"
      className="safe-panel fixed inset-0 z-[45] flex flex-col gap-2 bg-slate-900 text-white shadow-2xl lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[18rem] lg:border-l lg:border-slate-700"
    >
      <header data-panel-me className="flex items-center gap-2">
        <span className="relative">
          <Avatar id={me.id} avatar={me.avatar} photoRev={me.photoRev} size={40} />
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">
            {me.pseudo}
            <span className="font-normal text-slate-400">#{me.tag}</span>
          </span>
          <span className="text-xs text-emerald-300">En ligne</span>
        </span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Réduire le volet joueurs" className="panel-arrow">
          →
        </button>
      </header>

      <div role="tablist" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-800 p-1">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            data-tab={key}
            aria-selected={tab === key}
            aria-label={tabLabel[key]}
            title={tabLabel[key]}
            onClick={() => {
              setTab(key);
              setMenuFor(null);
            }}
            className={`rounded-lg py-1.5 text-sm font-bold ${tab === key ? "bg-slate-700 text-amber-300 shadow-[inset_0_-2px_0_#f59e0b]" : "text-slate-300"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {message && (
        <div role={message.error ? "alert" : "status"} className={`rounded-lg p-2 text-xs ${message.error ? "bg-red-950 text-red-200" : "bg-emerald-950 text-emerald-200"}`}>
          {message.text}
          {message.noTable && onCreateTable && (
            <button type="button" data-create-table onClick={onCreateTable} className="ml-2 rounded bg-amber-500 px-2 py-0.5 font-bold text-slate-900">
              Créer une table
            </button>
          )}
        </div>
      )}

      {tab === "liste" && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {notifications}
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 Rechercher" aria-label="Rechercher un joueur" className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm" />
          <section data-section-friends>
            <button type="button" aria-expanded={!friendsFolded} onClick={() => setFriendsFolded((f) => !f)} className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-2 py-1.5 text-sm font-bold">
              <span>
                Amis <span className="text-slate-400">{counts.friendsOnline}/{view.friends.length}</span>
              </span>
              <span aria-hidden="true">{friendsFolded ? "▾" : "▴"}</span>
            </button>
            {!friendsFolded && (
              <ul className="mt-1 space-y-0.5">
                {friends.length === 0 && <li className="px-2 py-1 text-xs text-slate-400">Pas encore d&apos;ami : touche « + » à côté d&apos;un joueur.</li>}
                {friends.map(row)}
              </ul>
            )}
          </section>
          <section data-section-online>
            <h3 className="rounded-lg bg-slate-800 px-2 py-1.5 text-sm font-bold">
              En ligne <span className="text-slate-400">{strangers.length}</span>
            </h3>
            <ul className="mt-1 space-y-0.5">
              {strangers.length === 0 && <li className="px-2 py-1 text-xs text-slate-400">Personne d&apos;autre en ligne pour le moment.</li>}
              {strangers.map(row)}
            </ul>
          </section>
        </div>
      )}

      {tab === "messages" &&
        (chatWith ? (
          <ChatThread key={chatWith} id={chatWith} name={chatEntry?.pseudo ?? "Joueur"} tag={chatEntry?.tag} avatar={chatEntry?.avatar ?? 0} photoRev={chatEntry?.photoRev} onBack={() => setChatWith(null)} />
        ) : (
          <ul data-conversations className="min-h-0 flex-1 space-y-1 overflow-y-auto">
            {conversations.length === 0 && <li className="px-2 py-6 text-center text-sm text-slate-400">Aucune conversation. Touche ⋯ puis « Écrire » à côté d&apos;un joueur.</li>}
            {conversations.map((id) => {
              const e = who(id);
              const last = threads[id]?.at(-1);
              return (
                <li key={id}>
                  <button type="button" data-conversation={id} onClick={() => setChatWith(id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-800">
                    <Avatar id={id} avatar={e?.avatar ?? 0} photoRev={e?.photoRev} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{e?.pseudo ?? "Joueur"}</span>
                      <span className="block truncate text-xs text-slate-400">{last ? `${last.mine ? "Toi : " : ""}${last.text}` : ""}</span>
                    </span>
                    {unreadCount(id) > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs font-bold">{unreadCount(id)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}

      {tab === "ajouter" && (
        <div data-panel-add className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <form onSubmit={submitAdd} className="space-y-2">
            <div className="flex gap-2">
              <input data-add-name value={addName} maxLength={20} onChange={(e) => setAddName(e.target.value)} placeholder="Nom en jeu" aria-label="Nom du joueur" className="min-w-0 flex-1 rounded-lg bg-slate-800 px-2 py-1.5 text-sm" />
              <span className="flex w-24 items-center rounded-lg bg-slate-800 px-2">
                <span className="text-slate-500">#</span>
                <input data-add-tag value={addTag} inputMode="numeric" maxLength={4} onChange={(e) => setAddTag(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Indicatif" aria-label="Indicatif du joueur" className="w-full bg-transparent px-1 py-1.5 text-sm outline-none" />
              </span>
            </div>
            <button type="submit" data-add-submit disabled={busy || addName.trim().length < 3 || addTag.length !== 4} className="w-full rounded-lg bg-slate-700 py-1.5 text-sm font-bold disabled:opacity-50">
              Ajouter un ami
            </button>
          </form>
          {view.requestsIn.length === 0 && view.requestsOut.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1 py-8 text-center">
              <span className="text-4xl" aria-hidden="true">
                🤝
              </span>
              <p className="font-bold">Il n&apos;y a rien pour le moment</p>
              <p className="text-sm text-slate-400">Aucune demande d&apos;ami.</p>
            </div>
          ) : (
            <>
              {view.requestsIn.length > 0 && (
                <section>
                  <h3 className="mb-1 text-sm font-bold text-slate-300">Reçues</h3>
                  <ul className="space-y-1">
                    {view.requestsIn.map((r) => (
                      <li key={r.id} data-request-in={r.pseudo} className="flex items-center justify-between gap-2 rounded-lg bg-slate-800 px-2 py-1.5 text-sm">
                        <span className="truncate">
                          {r.pseudo}
                          <span className="text-slate-500">#{r.tag}</span>
                        </span>
                        <span className="flex shrink-0 gap-1">
                          <button type="button" data-accept-request={r.pseudo} disabled={busy} onClick={() => run({ command: "friendAnswer", id: r.id, accept: true }, `${r.pseudo} est maintenant ton ami.`)} className="rounded bg-emerald-700 px-2 py-0.5 text-xs font-bold">
                            Accepter
                          </button>
                          <button type="button" disabled={busy} onClick={() => run({ command: "friendAnswer", id: r.id, accept: false })} className="rounded bg-slate-700 px-2 py-0.5 text-xs">
                            Refuser
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {view.requestsOut.length > 0 && (
                <section>
                  <h3 className="mb-1 text-sm font-bold text-slate-300">Envoyées</h3>
                  <ul className="space-y-1">
                    {view.requestsOut.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-800 px-2 py-1.5 text-sm">
                        <span className="truncate">
                          {r.pseudo}
                          <span className="text-slate-500">#{r.tag}</span>
                        </span>
                        <button type="button" disabled={busy} onClick={() => run({ command: "friendCancel", id: r.id })} className="rounded bg-slate-700 px-2 py-0.5 text-xs">
                          Annuler
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
