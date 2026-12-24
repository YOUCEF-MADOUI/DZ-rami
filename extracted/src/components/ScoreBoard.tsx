'use client';

import type { ReactNode } from 'react';
import { ScoreState, scoreEntries, winnerScoreId } from '@/game/core/team-rules';

interface Props {
  onBack: () => void;
  gameState?: ScoreState | null;
  /** 1.8.6: correction of the last round (host of an online table). */
  children?: ReactNode;
}

const signed = (points: number) => (points < 0 ? `−${-points}` : `+${points}`);

export default function ScoreBoard({ onBack, gameState, children }: Props) {
  if (!gameState || gameState.players.length === 0) {
    return (
      <div className="h-full flex flex-col bg-slate-900">
        <div className="flex items-center p-4 border-b border-slate-700">
          <button onClick={onBack} className="text-amber-400 font-bold mr-4">← Retour</button>
          <h2 className="text-xl font-bold text-amber-400 flex-1 text-center">📊 Scores</h2>
          <div className="w-16" />
        </div>
        <div className="flex-1 flex items-center justify-center text-slate-500">
          Aucune partie en cours
        </div>
      </div>
    );
  }

  const players = scoreEntries(gameState);
  const rounds = gameState.roundResults;

  return (
    <div className="h-full flex flex-col bg-slate-900">
      <div className="flex items-center p-4 border-b border-slate-700">
        <button onClick={onBack} className="text-amber-400 font-bold mr-4">← Retour</button>
        <h2 className="text-xl font-bold text-amber-400 flex-1 text-center">📊 Tableau des Scores</h2>
        <div className="w-16" />
      </div>

      <div className="flex-1 overflow-auto p-4">
        <div className="overflow-x-auto">
          <table className="score-table">
            <thead>
              <tr>
                <th className="text-amber-400">Manche</th>
                {players.map(p => (
                  <th key={p.id} className="text-amber-400">{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rounds.map((round, i) => (
                <tr key={i}>
                  <td className="font-bold text-slate-300">R{i + 1}{round.corrected && <small data-corrected className="block text-[9px] font-normal text-sky-300">modifiée par vote</small>}</td>
                  {players.map(p => {
                    const score = round.scores[p.id] ?? 0;
                    const isWinner = winnerScoreId(gameState,round) === p.id;
                    const cleanWin = isWinner && score === 0;
                    const breakdown = round.scoreBreakdown?.[p.id] ?? [];
                    return (
                      <td
                        key={p.id}
                        title={breakdown.map(item => `${signed(item.points)} — ${item.label}`).join(' · ')}
                        className={`${
                          cleanWin
                            ? 'text-green-400 font-bold'
                            : score >= 100
                              ? 'text-red-400'
                              : 'text-slate-300'
                        }`}
                      >
                        <div>{cleanWin ? (round.endType === 'RJ' ? 'RJ' : 'RS') : score}</div>
                        {breakdown.map((item, itemIndex) => (
                          <small key={itemIndex} className="block max-w-40 text-left text-[9px] leading-tight text-slate-400">
                            {signed(item.points)} — {item.label}
                          </small>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="bg-slate-700">
                <td className="font-bold text-amber-400">Total</td>
                {players.map(p => (
                  <td key={p.id} className="font-bold text-amber-400">{p.score}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        {children}

        {rounds.length === 0 && (
          <div className="text-center text-slate-500 mt-8">
            Aucune manche jouée
          </div>
        )}
      </div>
    </div>
  );
}
