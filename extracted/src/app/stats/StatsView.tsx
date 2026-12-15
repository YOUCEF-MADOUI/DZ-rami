'use client';
import { useEffect, useState } from 'react';
import { apiBase } from '@/game/online/api-base';
import { DEFAULT_ECPM, PAYBACK_TARGET, PERIODS, estimate, periodTotals, revenueOf, type AdDayRow, type Ecpm, type Period } from '@/game/ads/estimate';

import type { PlayerStats } from '@/game/stats/visits';
import type { GameStats } from '@/game/stats/game-ledger';
import MoreStats from './MoreStats';
import RegisteredPlayers from './RegisteredPlayers';
import { countryName, flag } from './country';

const ECPM_KEY = 'dz-rami:ecpm';

function CountryTable({ title, counts, testId }: { title: string; counts: Record<string, number>; testId: string }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return (
    <table className="w-full text-sm tabular-nums" {...{ [testId]: '' }}>
      <caption className="mb-1 text-left text-xs uppercase tracking-wide text-slate-400">{title}</caption>
      <tbody>
        {rows.length === 0 && <tr><td className="p-1 text-slate-400">Personne pour l’instant.</td></tr>}
        {rows.map(([code, n]) => (
          <tr key={code} className="border-t border-slate-700">
            <td className="p-1">{flag(code)} {countryName(code)}</td>
            <td className="p-1 text-right font-bold">{n.toLocaleString('fr-FR')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
/** Small amounts keep a third decimal, otherwise early days all read "0,00 $". */
const usd = (n: number) => `${n.toFixed(n > 0 && n < 1 ? 3 : 2).replace('.', ',')} $`;
const int = (n: number) => n.toLocaleString('fr-FR');

function loadEcpm(): Ecpm {
  try {
    const v = JSON.parse(window.localStorage.getItem(ECPM_KEY) ?? 'null') as Partial<Ecpm> | null;
    if (v && Number.isFinite(v.banner) && Number.isFinite(v.interstitial)) return { banner: v.banner!, interstitial: v.interstitial! };
  } catch {
    // Storage disabled: defaults.
  }
  return DEFAULT_ECPM;
}

/** Ad counter dashboard: what would have been shown and what it would have paid. */
export default function StatsView() {
  const [days, setDays] = useState<AdDayRow[] | null>(null);
  const [players, setPlayers] = useState<PlayerStats | null>(null);
  const [games, setGames] = useState<GameStats | null>(null);
  const [downloads, setDownloads] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState<Period>('today');
  const [ecpm, setEcpm] = useState<Ecpm>(DEFAULT_ECPM);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the browser storage after mount
    setEcpm(loadEcpm());
    fetch(`${apiBase()}/api/stats`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body: { days: AdDayRow[]; players?: PlayerStats; games?: GameStats; downloads?: number | null }) => {
        setDays(body.days);
        setPlayers(body.players ?? null);
        setGames(body.games ?? null);
        setDownloads(body.downloads ?? null);
      })
      .catch(() => setError('Impossible de lire les statistiques. Vérifie ta connexion puis recharge la page.'));
  }, []);

  const changeEcpm = (key: keyof Ecpm, value: string) => {
    const next = { ...ecpm, [key]: Math.max(0, Number(value.replace(',', '.')) || 0) };
    setEcpm(next);
    try {
      window.localStorage.setItem(ECPM_KEY, JSON.stringify(next));
    } catch {
      // Not saved: the value still applies on this page.
    }
  };

  const e = days ? estimate(days, ecpm) : null;
  const shown = days ? periodTotals(days, ecpm, period, new Date().toISOString().slice(0, 10)) : null;

  return (
    <main className="h-dvh overflow-y-auto bg-slate-900 text-slate-100">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <header>
          <h1 className="text-2xl font-bold text-amber-400">Statistiques</h1>
          <p className="text-sm text-slate-400">Pubs qui <strong>auraient</strong> été affichées (promo maison pour l’instant). Jours en heure UTC.</p>
        </header>

        {error && <p role="alert" className="rounded-lg bg-red-950 p-3 text-sm">{error}</p>}
        {!days && !error && <p className="text-slate-400">Chargement…</p>}

        {players && (
          <section data-players className="rounded-xl bg-slate-800 p-4">
            <h2 className="mb-3 font-bold">Joueurs</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {([
                ['Aujourd’hui', players.today],
                ['7 jours', players.week],
                ['30 jours', players.month],
                ['En ligne maintenant', players.online],
              ] as const).map(([label, n]) => (
                <div key={label} className="rounded-lg bg-slate-900 p-3">
                  <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
                  <p className="text-2xl font-bold tabular-nums">{int(n)}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-400">Appareils uniques (application et site), comptés sans nom ni adresse IP.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <CountryTable title="Pays aujourd’hui" counts={players.countries.today} testId="data-country-today" />
              <CountryTable title="Pays sur 30 jours" counts={players.countries.month} testId="data-country-month" />
            </div>
          </section>
        )}

        <RegisteredPlayers />

        {players?.apk && <MoreStats players={players} games={games} downloads={downloads} />}

        {e && shown && (
          <section data-estimates className="flex flex-col gap-3">
            <h2 className="font-bold">Estimations</h2>
            <div role="group" aria-label="Période des estimations" className="flex flex-wrap gap-2">
              {PERIODS.map(([key, label]) => (
                <button key={key} type="button" data-period={key} aria-pressed={period === key} onClick={() => setPeriod(key)}
                  className={`min-h-10 rounded-lg px-3 py-1.5 text-sm font-bold ${period === key ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-200'}`}>
                  {label}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[#1a5c2e] p-4">
                <p className="text-xs uppercase tracking-wide text-emerald-200">Revenu estimé</p>
                <p data-period-revenue className="text-2xl font-bold tabular-nums">{usd(shown.revenue)}</p>
                <p className="text-sm text-emerald-100 tabular-nums">rythme actuel : {usd(e.perDay7)} / jour, ≈ {usd(e.perMonth)} / mois</p>
              </div>
              <div className="rounded-xl bg-slate-800 p-4">
                <p className="text-xs uppercase tracking-wide text-slate-400">Pubs comptées</p>
                <p data-period-ads className="text-2xl font-bold tabular-nums">{int(shown.banner + shown.interstitial)}</p>
                <p className="text-sm text-slate-400 tabular-nums">{int(shown.banner)} bandeaux · {int(shown.interstitial)} écrans pleins</p>
              </div>
              <div className="rounded-xl bg-slate-800 p-4">
                <p className="text-xs uppercase tracking-wide text-slate-400">Joueurs avec bloqueur</p>
                <p className="text-2xl font-bold tabular-nums">{shown.adblockShare === null ? '—' : `${Math.round(shown.adblockShare * 100)} %`}</p>
                <p className="text-sm text-slate-400">sur la période choisie</p>
              </div>
            </div>
            <p className="rounded-xl bg-slate-800 p-4 text-sm">
              Rembourser {PAYBACK_TARGET} $ (Google Play) : <strong className="tabular-nums">{e.daysTo25 === null ? '—' : `${int(e.daysTo25)} jours`}</strong> au rythme {e.days > 1 ? `des ${e.days} derniers jours` : 'd’aujourd’hui'}.
            </p>
          </section>
        )}

        <section className="rounded-xl bg-slate-800 p-4">
          <h2 className="mb-1 font-bold">Prix pour 1000 pubs (eCPM)</h2>
          <p className="mb-3 text-xs text-slate-400">Hypothèses, à remplacer par les vrais chiffres AdMob une fois activé.</p>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm" htmlFor="ecpm-banner">Bandeau
              <input id="ecpm-banner" inputMode="decimal" defaultValue={String(ecpm.banner).replace('.', ',')} key={`b${ecpm.banner}`}
                onBlur={ev => changeEcpm('banner', ev.target.value)} className="w-20 rounded bg-slate-900 px-2 py-1 tabular-nums" /> $
            </label>
            <label className="flex items-center gap-2 text-sm" htmlFor="ecpm-interstitial">Écran plein
              <input id="ecpm-interstitial" inputMode="decimal" defaultValue={String(ecpm.interstitial).replace('.', ',')} key={`i${ecpm.interstitial}`}
                onBlur={ev => changeEcpm('interstitial', ev.target.value)} className="w-20 rounded bg-slate-900 px-2 py-1 tabular-nums" /> $
            </label>
          </div>
        </section>

        {shown && (
          <section data-period-table className="overflow-x-auto rounded-xl bg-slate-800">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-left text-xs uppercase text-slate-400">
                <tr><th className="p-2">Jour</th><th className="p-2">Bandeaux Android</th><th className="p-2">Écrans Android</th><th className="p-2">Bandeaux web</th><th className="p-2">Écrans web</th><th className="p-2">Revenu estimé</th></tr>
              </thead>
              <tbody>
                {shown.rows.length === 0 && <tr><td className="p-3 text-slate-400" colSpan={6}>Aucune pub comptée sur cette période.</td></tr>}
                {shown.rows.map(row => (
                  <tr key={row.date} className="border-t border-slate-700">
                    <td className="p-2">{row.date}</td>
                    <td className="p-2">{int(row.android?.banner ?? 0)}</td>
                    <td className="p-2">{int(row.android?.interstitial ?? 0)}</td>
                    <td className="p-2">{int(row.web?.banner ?? 0)}</td>
                    <td className="p-2">{int(row.web?.interstitial ?? 0)}</td>
                    <td className="p-2">{usd(revenueOf(row, ecpm))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </main>
  );
}
