"use client";
import { useState, type FormEvent } from "react";
import { useSocial } from "@/game/social/SocialProvider";

/** The pseudo form: first launch (gate) and Paramètres (change). */
export function PseudoForm({ initial = "", submitLabel, onDone }: { initial?: string; submitLabel: string; onDone?: () => void }) {
  const { command } = useSocial();
  const [pseudo, setPseudo] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await command({ command: "setPseudo", pseudo });
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossible d'enregistrer ce pseudo.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-2">
      <label htmlFor="pseudo-input" className="text-sm text-slate-300">
        Ton pseudo (3 à 20 caractères)
      </label>
      <input
        id="pseudo-input"
        data-pseudo-input
        value={pseudo}
        maxLength={20}
        autoComplete="nickname"
        onChange={(e) => setPseudo(e.target.value)}
        className="rounded-lg bg-slate-800 px-3 py-2 text-white"
      />
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || pseudo.trim().length < 3} className="btn-primary w-full py-3">
        {submitLabel}
      </button>
    </form>
  );
}

/**
 * 1.7.0: before the menu, every player picks a unique pseudo. Shown once the
 * server answered and this device has no profile yet.
 */
export default function PseudoGate() {
  const { view } = useSocial();
  if (!view || view.me) return null;
  return (
    <div data-pseudo-gate role="dialog" aria-modal="true" aria-labelledby="pseudo-title" className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/95 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-slate-900 p-6 text-white shadow-xl">
        <h2 id="pseudo-title" className="mb-1 text-2xl font-bold text-amber-400">
          Bienvenue !
        </h2>
        <p className="mb-4 text-sm text-slate-300">
          Choisis le pseudo que les autres joueurs verront. Il te sert aussi à recevoir des invitations et des demandes d&apos;ami.
        </p>
        <PseudoForm submitLabel="Valider" />
      </div>
    </div>
  );
}
