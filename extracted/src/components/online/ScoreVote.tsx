"use client";
import { useEffect, useState } from "react";
import type { OnlineAction, RoomView } from "@/game/online/protocol";
import { useAlertOnNew } from "@/game/audio/alerts";
import NoticePortal from "../NoticePortal";
import AbsentCountdown from "./AbsentCountdown";

interface Props {
  room: RoomView;
  disabled: boolean;
  send: (action: OnlineAction) => Promise<boolean | undefined>;
}

/** 1.8.6: the host proposes other scores for the last round; everybody must say yes. */
export default function ScoreVote({ room, disabled, send }: Props) {
  const vote = room.scoreVote, result = room.scoreResult;
  const [closed, setClosed] = useState<string | null>(null);
  const resultId = result?.id;
  useEffect(() => {
    if (!resultId) return;
    const timer = setTimeout(() => setClosed(resultId), 8000);
    return () => clearTimeout(timer);
  }, [resultId]);
  useAlertOnNew(vote?.id, "vote");
  if (vote) {
    const cast = (yes: boolean) => void send({ type: "voteScore", voteId: vote.id, yes });
    return (
      <NoticePortal>
        <div data-score-vote role="dialog" aria-label="Vote sur le score de la manche" className="fault-vote">
          <p className="text-sm font-bold text-amber-300">✏️ {vote.proposer} propose : {vote.title}</p>
          <table className="score-vote-table">
            <thead><tr><th scope="col">Manche</th><th scope="col">Avant</th><th scope="col">Après</th><th scope="col">Total</th></tr></thead>
            <tbody>
              {vote.rows.map((row) => (
                <tr key={row.id} data-changed={row.before !== row.after || undefined}>
                  <th scope="row">{row.name}</th><td>{row.before}</td><td>{row.after}</td><td>{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {vote.canVote ? (
            <div className="mt-2 flex gap-2">
              <button type="button" data-score-yes disabled={disabled} onClick={() => cast(true)} className="btn-primary min-h-11 flex-1 py-2 text-sm">
                Oui, d’accord
              </button>
              <button type="button" data-score-no disabled={disabled} onClick={() => cast(false)} className="btn-secondary min-h-11 flex-1 py-2 text-sm">
                Non
              </button>
            </div>
          ) : (
            vote.voted && <p className="mt-1 text-xs text-emerald-300">✅ Tu as voté Oui</p>
          )}
          <p className="mt-1 text-xs text-slate-300">
            {vote.yes} / {vote.voters} d’accord · <AbsentCountdown leftMs={vote.leftMs} /> · il faut l’accord de tous
          </p>
        </div>
      </NoticePortal>
    );
  }
  if (!result || closed === result.id) return null;
  return (
    <NoticePortal>
      <div data-score-result role="status" className="fault-vote">
        <p className={`text-sm font-bold ${result.accepted ? "text-emerald-300" : "text-red-300"}`}>{result.text}</p>
      </div>
    </NoticePortal>
  );
}
