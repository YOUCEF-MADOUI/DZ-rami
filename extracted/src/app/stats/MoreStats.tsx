'use client';
import type { PlayerStats } from '@/game/stats/visits';
import type { GameStats } from '@/game/stats/game-ledger';

const int = (n: number) => n.toLocaleString('fr-FR');
const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)} %` : '—');
const date = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-slate-900 p-3">
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

const MODE_NAMES: [keyof GameStats['modes'], string][] = [
  ['serre', 'Rami serré'],
  ['serre-chop', 'Serré CHOP obligatoire'],
  ['blanc', 'Rami blanc'],
  ['custom', 'Personnalisé'],
];
const LEVELS: [keyof GameStats['rounds'], string][] = [
  ['easy', 'Facile'],
  ['normal', 'Moyen'],
  ['hard', 'Difficile'],
];

/** 1.7.0 blocks: APK, peaks, peak hours, retention, modes, robots versus humans. */
export default function MoreStats({ players, games, downloads }: { players: PlayerStats; games: GameStats | null; downloads: number | null }) {
  const maxHour = Math.max(0.0001, ...players.hours);
  const modeTotal = games ? Object.values(games.modes).reduce((a, b) => a + b, 0) : 0;
  return (
    <>
      <section data-apk-stats className="rounded-xl bg-slate-800 p-4">
        <h2 className="mb-3 font-bold">Application Android</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Tile label="Installations APK" value={int(players.apk.installs)} hint="appareils APK vus au moins une fois" />
          <Tile label="APK actifs (30 jours)" value={int(players.apk.active30)} />
          <Tile label="Téléchargements GitHub" value={downloads === null ? '—' : int(downloads)} hint="un téléchargement n’est pas forcément une installation" />
        </div>
      </section>

      <section data-peak-stats className="rounded-xl bg-slate-800 p-4">
        <h2 className="mb-3 font-bold">Affluence</h2>
        <div className="grid grid-cols-2 gap-3">
          <Tile label="Pic aujourd’hui" value={int(players.peak.today)} hint="joueurs connectés en même temps" />
          <Tile label="Record" value={players.peak.record ? int(players.peak.record.n) : '—'} hint={players.peak.record ? `le ${date(players.peak.record.day)}` : undefined} />
        </div>
        <h3 className="mb-1 mt-4 text-sm font-bold text-slate-300">Heures de pointe (heure d’Alger, moyenne sur 7 jours)</h3>
        <div data-hours className="flex h-24 items-end gap-0.5" aria-label="Joueurs connectés par heure">
          {players.hours.map((n, h) => (
            <div key={h} title={`${h} h : ${n.toFixed(1).replace('.', ',')}`} className="flex-1 rounded-t bg-amber-500" style={{ height: `${Math.max(2, (n / maxHour) * 100)}%`, opacity: n ? 1 : 0.25 }} />
          ))}
        </div>
        <div className="flex justify-between text-[10px] text-slate-400"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div>
        <p className="mt-3 text-sm" data-retention>
          Fidélité à 7 jours : <strong>{pct(players.retention7.returned, players.retention7.cohort)}</strong>
          <span className="text-slate-400"> ({int(players.retention7.returned)} revenus sur {int(players.retention7.cohort)} nouveaux appareils vus il y a 7 à 23 jours)</span>
        </p>
      </section>

      {games && (
        <section data-game-stats className="rounded-xl bg-slate-800 p-4">
          <h2 className="mb-3 font-bold">Parties sur 30 jours</h2>
          <div className="grid grid-cols-3 gap-3">
            <Tile label="Solo" value={int(games.games.solo)} />
            <Tile label="En ligne" value={int(games.games.online)} />
            <Tile label="Même appareil" value={int(games.games.local)} />
          </div>
          <h3 className="mb-1 mt-4 text-sm font-bold text-slate-300">Modes préférés</h3>
          <ul className="space-y-1 text-sm">
            {MODE_NAMES.map(([key, label]) => (
              <li key={key} className="flex justify-between border-t border-slate-700 py-1"><span>{label}</span><span className="tabular-nums">{int(games.modes[key])} · {pct(games.modes[key], modeTotal)}</span></li>
            ))}
            <li className="flex justify-between border-t border-slate-700 py-1"><span>2 contre 2</span><span className="tabular-nums">{int(games.variants.teams)} · {pct(games.variants.teams, games.variants.teams + games.variants.classic)}</span></li>
          </ul>
          <h3 className="mb-1 mt-4 text-sm font-bold text-slate-300">Robots face aux humains (manches gagnées)</h3>
          <table className="w-full text-sm tabular-nums" data-robot-stats>
            <tbody>
              {LEVELS.map(([key, label]) => {
                const r = games.rounds[key];
                return (
                  <tr key={key} className="border-t border-slate-700">
                    <td className="p-1">{label}</td>
                    <td className="p-1 text-right">🧑 {int(r.human)} · {pct(r.human, r.human + r.bot)}</td>
                    <td className="p-1 text-right">🤖 {int(r.bot)} · {pct(r.bot, r.human + r.bot)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
