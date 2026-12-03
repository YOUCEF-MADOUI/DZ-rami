"use client";
import { useState } from "react";
import type { RoomView } from "@/game/online/protocol";

type Difficulty = "easy" | "normal" | "hard";
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "Facile", normal: "Moyen", hard: "Difficile" };
export type SeatRoom = Pick<RoomView, "capacity" | "hostPlayerId" | "members">;

/**
 * Seats of the waiting room. 1.5.0: the host can put a robot (with its
 * difficulty) on any free seat — in 2 contre 2 the seat decides the team —
 * and remove it before the start.
 */
export default function SeatList({
  room,
  isHost,
  disabled,
  onAddBot,
  onRemoveBot,
}: {
  room: SeatRoom;
  isHost: boolean;
  disabled: boolean;
  onAddBot: (slot: number, difficulty: Difficulty) => void;
  onRemoveBot: (slot: number) => void;
}) {
  const [levels, setLevels] = useState<Record<number, Difficulty>>({});
  return (
    <ol className="bg-slate-800 rounded-lg p-3 space-y-1 text-sm">
      {Array.from({ length: room.capacity }, (_, i) => {
        const m = room.members.find((x) => x.playerId === `player-${i}`);
        const level = levels[i] ?? "normal";
        return (
          <li key={i} data-seat-slot={i} className="flex flex-wrap items-center justify-between gap-2">
            <span className={m ? "text-slate-200" : "text-slate-500"}>
              {m ? (m.bot ? `🤖 ${m.name}` : m.name) : "Place disponible"}
            </span>
            {m?.bot ? (
              <span className="flex items-center gap-2 text-sky-300">
                {`${m.seat} · ${DIFFICULTY_LABEL[m.bot.difficulty]}`}
                {isHost && (
                  <button
                    disabled={disabled}
                    onClick={() => onRemoveBot(i)}
                    className="rounded bg-slate-700 px-2 py-0.5 text-xs font-bold text-red-300"
                  >
                    Retirer
                  </button>
                )}
              </span>
            ) : m ? (
              <span className={m.connected ? "text-emerald-300" : "text-slate-500"}>
                {`${m.seat} · ${m.ready ? "Prêt" : "Non prêt"} · ${m.connected ? "connecté" : "déconnecté"}${m.playerId === room.hostPlayerId ? " · Hôte" : ""}`}
              </span>
            ) : isHost ? (
              <span data-add-bot className="flex items-center gap-1.5">
                <select
                  aria-label={`Difficulté du robot, place ${i + 1}`}
                  value={level}
                  disabled={disabled}
                  onChange={(e) => setLevels({ ...levels, [i]: e.target.value as Difficulty })}
                  className="rounded bg-slate-900 px-1.5 py-0.5 text-xs text-slate-200"
                >
                  {(Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map((d) => (
                    <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>
                  ))}
                </select>
                <button
                  disabled={disabled}
                  onClick={() => onAddBot(i, level)}
                  className="rounded bg-sky-800 px-2 py-0.5 text-xs font-bold text-white"
                >
                  + Robot
                </button>
              </span>
            ) : (
              <span className="text-slate-500">—</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
