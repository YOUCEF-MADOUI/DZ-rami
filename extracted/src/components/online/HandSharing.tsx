"use client";
import { useEffect, useRef } from "react";
import type { OnlineAction, RoomView } from "@/game/online/protocol";
import { alertPlayer, useAlertOnNew } from "@/game/audio/alerts";
import { useOptionalSocial } from "@/game/social/SocialProvider";
import NoticePortal from "../NoticePortal";

interface Props {
  room: RoomView;
  disabled: boolean;
  send: (action: OnlineAction) => Promise<boolean | undefined>;
}
const ROW = "flex flex-wrap items-center gap-2 bg-sky-950/80 px-3 py-1 text-[11px] text-sky-100";
const BUTTON = "!min-h-9 !w-auto flex-shrink-0 !px-3 !py-1 !text-xs";

/** Players a spectator can ask: humans still at their seat. */
export function askablePlayers(room: RoomView) {
  return room.members.filter((m) => !m.bot && !m.standIn && !room.leftSeats.some((s) => `player-${s.slot}` === m.playerId));
}

/** 1.8.3: a spectator asks to see a hand; its player accepts, refuses or stops; the table is told. */
export default function HandSharing({ room, disabled, send }: Props) {
  const name = (id: string) => room.members.find((m) => m.playerId === id)?.name ?? "Joueur";
  // 1.8.4: the player hears the request; the spectator hears the answer.
  useAlertOnNew(room.handRequests?.at(-1)?.id, "alert");
  const notify = useOptionalSocial()?.notify;
  const status = room.viewerRole === "spectator" ? room.handView?.status : undefined;
  const asked = room.handView ? name(room.handView.playerId) : "";
  const before = useRef(status);
  useEffect(() => {
    const was = before.current;
    before.current = status;
    if (was !== "asked" || !status || status === "asked") return;
    alertPlayer("soft");
    notify?.(status === "granted" ? { icon: "👁", text: `${asked} te montre sa main.` } : { icon: "🚫", text: `${asked} ne montre pas sa main.` });
  }, [status, asked, notify]);
  if (room.viewerRole === "spectator") {
    const view = room.handView;
    if (view && view.status !== "refused")
      return (
        <div data-hand-view className={ROW}>
          <span>{view.status === "granted" ? `👁 Tu vois la main de ${name(view.playerId)}.` : `⏳ Demande envoyée à ${name(view.playerId)}…`}</span>
          <button type="button" data-hand-stop disabled={disabled} className={`btn-secondary ${BUTTON}`} onClick={() => void send({ type: "stopHand" })}>
            {view.status === "granted" ? "Arrêter" : "Annuler"}
          </button>
        </div>
      );
    const free = askablePlayers(room);
    return (
      <div data-hand-view className={ROW}>
        <span>{view ? `${name(view.playerId)} ne montre pas sa main.` : "Voir la main de :"}</span>
        {free.filter((m) => m.playerId !== view?.playerId).map((m) => (
          <button type="button" key={m.playerId} data-ask-hand={m.playerId} disabled={disabled} className={`btn-secondary ${BUTTON}`} onClick={() => void send({ type: "askHand", playerId: m.playerId })}>
            👁 {m.name}
          </button>
        ))}
      </div>
    );
  }
  const others = room.spectators.filter((s) => s.watching && s.watching !== room.viewerId);
  return (
    <>
      {room.handRequests?.map((request) => (
        <NoticePortal key={request.id}>
        <div data-hand-request role="status" className="notice-card" data-kind="hand">
          <div className="notice-row">
            <span aria-hidden="true" className="notice-icon">👁</span>
            <p className="min-w-0 flex-1 text-left text-sm font-semibold text-white">{request.name} (spectateur) demande à voir ta main.</p>
          </div>
          <div className="flex gap-2">
          <button type="button" data-hand-accept disabled={disabled} className="btn-primary notice-button" onClick={() => void send({ type: "answerHand", spectatorId: request.id, accept: true })}>
            Accepter
          </button>
          <button type="button" data-hand-refuse disabled={disabled} className="btn-secondary notice-button" onClick={() => void send({ type: "answerHand", spectatorId: request.id, accept: false })}>
            Refuser
          </button>
          </div>
        </div>
        </NoticePortal>
      ))}
      {room.handViewers?.map((viewer) => (
        <div key={viewer.id} data-hand-viewer className={ROW}>
          <span>👁 {viewer.name} voit ta main.</span>
          <button type="button" data-hand-stop disabled={disabled} className={`btn-secondary ${BUTTON}`} onClick={() => void send({ type: "stopHand", spectatorId: viewer.id })}>
            Arrêter
          </button>
        </div>
      ))}
      {others.length > 0 && (
        <p data-hand-public className="bg-slate-900/60 px-3 py-0.5 text-[10px] text-slate-300">
          👁 {others.map((s) => `${s.name} regarde la main de ${name(s.watching!)}`).join(" · ")}
        </p>
      )}
    </>
  );
}
