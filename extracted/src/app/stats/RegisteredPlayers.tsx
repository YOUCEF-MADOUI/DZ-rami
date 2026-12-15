'use client';
import { useState, type FormEvent } from 'react';
import { apiBase } from '@/game/online/api-base';
import type { RegisteredPlayer } from '@/game/stats/registered';
import { countryName, flag } from './country';

const PLATFORM = { android: 'APK', web: 'Web' } as const;
const platforms = (p: RegisteredPlayer) => p.platforms.map(x => PLATFORM[x]).join(' + ') || 'Inconnue';
const day = (time: number) => new Date(time).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

/** 1.8.2: the owner's list (pseudo, country, platform). The password is never stored by the page. */
export default function RegisteredPlayers() {
  const [players, setPlayers] = useState<RegisteredPlayer[] | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const open = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiBase()}/api/stats/players`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${encodeURIComponent(password)}` },
      });
      const body = (await res.json()) as { players?: RegisteredPlayer[]; error?: string };
      if (res.ok && body.players) {
        setPlayers(body.players);
        setPassword('');
      } else setError(body.error ?? 'Liste indisponible.');
    } catch {
      setError('Serveur injoignable. Vérifie ta connexion puis réessaie.');
    }
    setLoading(false);
  };

  const wanted = search.trim().toLocaleLowerCase('fr');
  const rows = (players ?? []).filter(p =>
    `${p.name} ${countryName(p.country)} ${platforms(p)}`.toLocaleLowerCase('fr').includes(wanted));
  return (
    <section data-registered className="rounded-xl bg-slate-800 p-4">
      <h2 className="mb-3 font-bold">Joueurs inscrits{players && ` (${players.length.toLocaleString('fr-FR')})`}</h2>
      {!players ? (
        <form onSubmit={event => void open(event)} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm" htmlFor="stats-password">Mot de passe
            <input id="stats-password" type="password" autoComplete="current-password" required value={password}
              onChange={e => setPassword(e.target.value)} className="min-h-10 rounded bg-slate-900 px-3 py-1.5" />
          </label>
          <button type="submit" disabled={loading} className="min-h-10 rounded-lg bg-amber-500 px-4 text-sm font-bold text-slate-900 disabled:opacity-50">
            {loading ? 'Chargement…' : 'Afficher la liste'}
          </button>
          {error && <p role="alert" className="basis-full text-sm text-red-300">{error}</p>}
        </form>
      ) : (
        <>
          <input type="search" aria-label="Chercher un joueur, un pays ou une plateforme" placeholder="Chercher un joueur, un pays, APK…"
            value={search} onChange={e => setSearch(e.target.value)} className="mb-2 min-h-10 w-full rounded bg-slate-900 px-3 py-1.5 text-sm" />
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-800 text-left text-xs uppercase text-slate-400">
                <tr><th className="p-2">Joueur</th><th className="p-2">Pays</th><th className="p-2">Plateforme</th><th className="p-2">Vu le</th></tr>
              </thead>
              <tbody>
                {rows.length === 0 && <tr><td className="p-2 text-slate-400" colSpan={4}>Aucun joueur.</td></tr>}
                {rows.map(p => (
                  <tr key={p.name} className="border-t border-slate-700">
                    <td className="p-2 font-bold">{p.name}</td>
                    <td className="p-2">{flag(p.country)} {countryName(p.country)}</td>
                    <td className="p-2">{platforms(p)}</td>
                    <td className="p-2 whitespace-nowrap">{p.online ? '● En ligne' : day(p.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-400">« Inconnu » : le joueur ne s’est pas reconnecté depuis la version 1.8.2.</p>
        </>
      )}
    </section>
  );
}
