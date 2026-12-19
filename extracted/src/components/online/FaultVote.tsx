"use client";
import { useEffect, useState } from "react";
import { REPORTABLE_FAULTS } from "@/game/core/engine";
import type { OnlineAction, RoomView } from "@/game/online/protocol";
import { useAlertOnNew } from "@/game/audio/alerts";
import NoticePortal from "../NoticePortal";
import AbsentCountdown from "./AbsentCountdown";

interface Props {
  room: RoomView;
  disabled: boolean;
  send: (action: OnlineAction) => Promise<boolean | undefined>;
}

/**
 * 1.8.3: vote of the table on a reported fault, then its outcome. The card
 * leaves the table visible: the players need it to judge.
 */
export default function FaultVote({ room, disabled, send }: Props) {
  const vote = room.faultVote, result = room.faultResult;
  const [closed, setClosed] = useState<string | null>(null);
  const resultId = result?.id;
  useEffect(() => {
    if (!resultId) return;
    const timer = setTimeout(() => setClosed(resultId), 8000);
    return () => clearTimeout(timer);
  }, [resultId]);
  const name = (id: string) => room.members.find((m) => m.playerId === id)?.name ?? "Joueur";
  useAlertOnNew(vote?.id, "vote");
  if (vote) {
    const cast = (yes: boolean) => void send({ type: "voteFault", voteId: vote.id, yes });
    return (
      <NoticePortal>
      <div data-fault-vote role="dialog" aria-label="Vote sur une faute" className="fault-vote">
        <p className="text-sm font-bold text-amber-300">
          ⚖️ {name(vote.accuserId)} signale {vote.accusedId === room.viewerId ? "une faute contre toi" : `une faute de ${name(vote.accusedId)}`}
        </p>
        <p className="text-sm text-white">« {REPORTABLE_FAULTS.find((f) => f.type === vote.fault)?.label ?? "Faute"} »</p>
        {vote.canVote ? (
          <div className="mt-2 flex gap-2">
            <button type="button" data-vote-yes disabled={disabled} onClick={() => cast(true)} className="btn-danger min-h-11 flex-1 py-2 text-sm">
              Oui, faute
            </button>
            <button type="button" data-vote-no disabled={disabled} onClick={() => cast(false)} className="btn-secondary min-h-11 flex-1 py-2 text-sm">
              Non
            </button>
          </div>
        ) : (
          vote.voted !== undefined && <p className="mt-1 text-xs text-emerald-300">✅ Tu as voté {vote.voted ? "Oui" : "Non"}</p>
        )}
        <p data-vote-count className="mt-1 text-xs text-slate-300">
          {vote.yes + vote.no} / {vote.voters} votes · <AbsentCountdown leftMs={vote.leftMs} /> · partie en pause
        </p>
      </div>
      </NoticePortal>
    );
  }
  if (!result || closed === result.id) return null;
  return (
    <NoticePortal>
    <div data-fault-result role="status" className="fault-vote">
      <p className={`text-sm font-bold ${result.confirmed ? "text-red-300" : "text-emerald-300"}`}>{result.text}</p>
      <p className="text-xs text-slate-300">Oui : {result.yes} · Non : {result.no}</p>
    </div>
    </NoticePortal>
  );
}
