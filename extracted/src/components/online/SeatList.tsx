"use client";
import { useState } from "react";
import type { RoomView } from "@/game/online/protocol";
import { getSeatOrder, type TablePosition } from "@/game/core/types";
import { TEAM_IDS, TEAM_NAMES, teamOf } from "@/game/core/team-rules";

type Difficulty = "easy" | "normal" | "hard";
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "Facile", normal: "Moyen", hard: "Difficile" };
export const SEAT_NAME: Record<TablePosition, string> = {
  south: "Sud",
  east: "Est",
  north: "Nord",
  west: "Ouest",
  "north-east": "Nord-Est",
  "north-west": "Nord-Ouest",
};
export type SeatRoom = Pick<RoomView, "capacity" | "hostPlayerId" | "members">;

/**
 * Seats of the waiting room. 1.5.0: the host can put a robot (with its
 * difficulty) on any free seat and remove it before the start. 1.6.0: every
 * row is named after its seat, a seated human can move to a free seat
 * ("M'asseoir ici"), the host can shuffle the seats, and in 2 contre 2 the
 * seats are grouped by team (Sud + Nord on the left, Est + Ouest on the right).
 */
export default function SeatList({
  room,
  isHost,
  disabled,
  variant = "classic",
  canMove = false,
  onAddBot,
  onRemoveBot,
  onMove = () => {},
  onShuffle = () => {},
}: {
  room: SeatRoom;
  isHost: boolean;
  disabled: boolean;
  variant?: "classic" | "teams";
  /** The viewer is a seated human, before the start. */
  canMove?: boolean;
  onAddBot: (slot: number, difficulty: Difficulty) => void;
  onRemoveBot: (slot: number) => void;
  onMove?: (slot: number) => void;
  onShuffle?: () => void;
}) {
  const [levels, setLevels] = useState<Record<number, Difficulty>>({});
  const seats = getSeatOrder(room.capacity);
  const row = (i: number) => {
    const m = room.members.find((x) => x.playerId === `player-${i}`);
    const level = levels[i] ?? "normal";
    return (
      <li key={i} data-seat-slot={i} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className={`flex min-w-0 gap-x-2 ${variant === "teams" ? "flex-wrap items-baseline" : "items-center"}`}>
          <span data-seat-name className={`${variant === "teams" ? "" : "w-20 "}shrink-0 text-xs font-bold uppercase text-amber-300/90`}>
            {SEAT_NAME[seats[i]]}
          </span>
          <span className={`min-w-0 break-words ${m ? "text-slate-200" : "text-slate-500"}`}>
            {m ? (m.bot ? `🤖 ${m.name}` : m.name) : "Place disponible"}
          </span>
        </span>
        {m?.bot ? (
          <span className="flex items-center gap-2 text-sky-300">
            {DIFFICULTY_LABEL[m.bot.difficulty]}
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
            {`${m.ready ? "Prêt" : "Non prêt"} · ${m.connected ? "connecté" : "déconnecté"}${m.playerId === room.hostPlayerId ? " · Hôte" : ""}`}
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-1.5">
            {canMove && (
              <button
                data-move-seat
                disabled={disabled}
                onClick={() => onMove(i)}
                className="whitespace-nowrap rounded bg-emerald-800 px-2 py-0.5 text-xs font-bold text-white"
              >
                M&apos;asseoir ici
              </button>
            )}
            {isHost ? (
              <span data-add-bot className="flex items-center gap-1.5">
                <select
                  aria-label={`Difficulté du robot, place ${SEAT_NAME[seats[i]]}`}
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
                  className="whitespace-nowrap rounded bg-sky-800 px-2 py-0.5 text-xs font-bold text-white"
                >
                  + Robot
                </button>
              </span>
            ) : (
              !canMove && <span className="text-slate-500">—</span>
            )}
          </span>
        )}
      </li>
    );
  };
  const slots = Array.from({ length: room.capacity }, (_, i) => i);
  return (
    <div className="space-y-2">
      {variant === "teams" ? (
        <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
          {TEAM_IDS.map((team) => (
            <div key={team} data-team={team} className="min-w-0 bg-slate-800 rounded-lg p-3">
              <h5 className="mb-1 text-xs font-bold text-slate-300">{TEAM_NAMES[team]}</h5>
              <ol className="space-y-1 text-sm">
                {slots.filter((i) => teamOf({ seat: seats[i] }) === team).map(row)}
              </ol>
            </div>
          ))}
        </div>
      ) : (
        <ol className="bg-slate-800 rounded-lg p-3 space-y-1 text-sm">{slots.map(row)}</ol>
      )}
      {isHost && (
        <button
          data-shuffle-seats
          disabled={disabled}
          onClick={onShuffle}
          className="btn-secondary w-auto px-3 py-1 text-xs"
        >
          🎲 Place aléatoire
        </button>
      )}
    </div>
  );
}
