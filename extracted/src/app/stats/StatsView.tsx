'use client';
import { useEffect, useState } from 'react';
import { apiBase } from '@/game/online/api-base';
import { DEFAULT_ECPM, PAYBACK_TARGET, estimate, revenueOf, type AdDayRow, type Ecpm } from '@/game/ads/estimate';

const ECPM_KEY = 'dz-rami:ecpm';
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

function totals(days: AdDayRow[], within: number) {
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  let banner = 0,
    interstitial = 0;
  for (const row of days) {
    if ((today - Date.parse(row.date)) / 86_400_000 >= within) continue;
    for (const p of ['android', 'web'] as const) {
      banner += row[p]?.banner ?? 0;
      interstitial += row[p]?.interstitial ?? 0;
    }
  }
  return { banner, interstitial };
}

/** Ad counter dashboard: what would have been shown and what it would have paid. */
export default function StatsView() {
  const [days, setDays] = useState<AdDayRow[] | null>(null);
  const [error, setError] = useState('');
  const [ecpm, setEcpm] = useState<Ecpm>(DEFAULT_ECPM);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the browser storage after mount
    setEcpm(loadEcpm());
    fetch(`${apiBase()}/api/stats`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body: { days: AdDayRow[] }) => setDays(body.days))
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
  const week = days ? totals(days, 7) : null;
  const month = days ? totals(days, 30) : null;

  return (
    <main className="h-dvh overflow-y-auto bg-slate-900 text-slate-100">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <header>
          <h1 className="text-2xl font-bold text-amber-400">Statistiques des pubs</h1>
          <p className="text-sm text-slate-400">Pubs qui <strong>auraient</strong> été affichées (promo maison pour l’instant). Jours en heure UTC.</p>
        </header>

        {error && <p role="alert" className="rounded-lg bg-red-950 p-3 text-sm">{error}</p>}
        {!days && !error && <p className="text-slate-400">Chargement…</p>}

        {e && week && month && (
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[#1a5c2e] p-4">
              <p className="text-xs uppercase tracking-wide text-emerald-200">Revenu estimé</p>
              <p className="text-2xl font-bold tabular-nums">{usd(e.perDay7)} / jour</p>
              <p className="text-sm text-emerald-100 tabular-nums">≈ {usd(e.perMonth)} / mois</p>
            </div>
            <div className="rounded-xl bg-slate-800 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-400">Rembourser {PAYBACK_TARGET} $ (Google Play)</p>
              <p className="text-2xl font-bold tabular-nums">{e.daysTo25 === null ? '—' : `${int(e.daysTo25)} jours`}</p>
              <p className="text-sm text-slate-400">au rythme {e.days > 1 ? `des ${e.days} derniers jours` : "d’aujourd’hui"}</p>
            </div>
            <div className="rounded-xl bg-slate-800 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-400">Joueurs avec bloqueur</p>
              <p className="text-2xl font-bold tabular-nums">{e.adblockShare === null ? '—' : `${Math.round(e.adblockShare * 100)} %`}</p>
              <p className="text-sm text-slate-400">sur 30 jours</p>
            </div>
          </section>
        )}

        {week && month && (
          <section className="rounded-xl bg-slate-800 p-4 text-sm">
            <p className="tabular-nums">7 jours : {int(week.banner)} bandeaux · {int(week.interstitial)} écrans pleins</p>
            <p className="tabular-nums">30 jours : {int(month.banner)} bandeaux · {int(month.interstitial)} écrans pleins</p>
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

        {days && (
          <section className="overflow-x-auto rounded-xl bg-slate-800">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-left text-xs uppercase text-slate-400">
                <tr><th className="p-2">Jour</th><th className="p-2">Bandeaux Android</th><th className="p-2">Écrans Android</th><th className="p-2">Bandeaux web</th><th className="p-2">Écrans web</th><th className="p-2">Revenu estimé</th></tr>
              </thead>
              <tbody>
                {days.length === 0 && <tr><td className="p-3 text-slate-400" colSpan={6}>Aucune pub comptée pour l’instant.</td></tr>}
                {days.map(row => (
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
