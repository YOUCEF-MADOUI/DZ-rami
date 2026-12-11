"use client";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useSocial } from "@/game/social/SocialProvider";
import { squareThumbnail } from "@/game/social/photo";
import { AVATARS } from "./avatars";

interface Initial {
  id?: string;
  pseudo: string;
  tag?: string;
  avatar?: number;
  photoRev?: number;
}

/**
 * 1.8.0 identity form, first launch (gate) and Paramètres: name, #tag
 * (suggested, editable), drawn avatar, or a photo from the camera or the gallery.
 */
export function PseudoForm({ initial = { pseudo: "" }, submitLabel, onDone }: { initial?: Initial; submitLabel: string; onDone?: () => void }) {
  const { command, photoOf } = useSocial();
  const [pseudo, setPseudo] = useState(initial.pseudo);
  const [tag, setTag] = useState(initial.tag ?? "");
  // Review 1.8.0: no choice at first launch: the server keeps its avatar derived from the id.
  const [avatar, setAvatar] = useState<number | null>(initial.avatar ?? null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);

  const drawTag = async () => {
    try {
      const data = await command({ command: "suggestTag", pseudo: pseudo.trim() || undefined });
      if (data?.tag) setTag(data.tag);
    } catch {
      // keep the field as it is
    }
  };
  useEffect(() => {
    if (asked.current || initial.tag) return;
    asked.current = true;
    void drawTag();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      setPhoto(await squareThumbnail(file));
      setRemovePhoto(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Photo illisible.");
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await command({ command: "setPseudo", pseudo, tag });
      if (avatar !== null && avatar !== initial.avatar) await command({ command: "setAvatar", index: avatar });
      if (photo) await command({ command: "setPhoto", data: photo });
      else if (removePhoto) await command({ command: "clearPhoto" });
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossible d'enregistrer ce profil.");
    } finally {
      setBusy(false);
    }
  };

  const current = photo ?? (!removePhoto && initial.id ? photoOf(initial.id, initial.photoRev) : undefined);
  const validTag = /^\d{4}$/.test(tag) && tag !== "0000";
  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-2">
      <div className="flex items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-slate-300" htmlFor="pseudo-input">
          Ton nom (3 à 20 caractères)
          <input
            id="pseudo-input"
            data-pseudo-input
            value={pseudo}
            maxLength={20}
            autoComplete="nickname"
            onChange={(e) => setPseudo(e.target.value)}
            className="rounded-lg bg-slate-800 px-3 py-2 text-white"
          />
        </label>
        <label className="flex w-24 flex-col gap-1 text-sm text-slate-300" htmlFor="tag-input">
          Indicatif
          <span className="flex items-center rounded-lg bg-slate-800 px-2">
            <span className="text-slate-500">#</span>
            <input
              id="tag-input"
              data-tag-input
              value={tag}
              inputMode="numeric"
              maxLength={4}
              onChange={(e) => setTag(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className="w-full bg-transparent px-1 py-2 text-white outline-none"
            />
          </span>
        </label>
        <button type="button" data-new-tag onClick={drawTag} aria-label="Tirer un autre indicatif" className="rounded-lg bg-slate-700 px-2 py-2">
          🎲
        </button>
      </div>
      <p className="text-xs text-slate-400">
        Les autres te trouvent avec <strong className="text-slate-200">{pseudo.trim() || "Nom"}#{tag || "0000"}</strong>.
      </p>

      <fieldset className="mt-1">
        <legend className="mb-1 text-sm text-slate-300">Ton avatar</legend>
        <div className="grid grid-cols-6 gap-1.5">
          {AVATARS.map((art, i) => (
            <button
              key={i}
              type="button"
              data-avatar={i}
              aria-pressed={avatar === i && !current}
              aria-label={`Avatar ${i + 1}`}
              onClick={() => {
                setAvatar(i);
                setPhoto(null);
                if (initial.photoRev) setRemovePhoto(true);
              }}
              className={`aspect-square overflow-hidden rounded-full ${avatar === i && !current ? "ring-2 ring-amber-400" : "ring-1 ring-slate-700"}`}
            >
              {art}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="flex items-center gap-2">
        {current && <img data-photo-preview src={current} alt="Ta photo" className="h-12 w-12 rounded-full object-cover ring-2 ring-amber-400" />}
        <label className="btn-secondary flex-1 cursor-pointer py-2 text-center text-sm">
          📷 Prendre une photo
          <input data-photo-camera type="file" accept="image/*" capture="user" onChange={pick} className="sr-only" />
        </label>
        <label className="btn-secondary flex-1 cursor-pointer py-2 text-center text-sm">
          🖼️ Galerie
          <input data-photo-gallery type="file" accept="image/*" onChange={pick} className="sr-only" />
        </label>
      </div>
      {current && (
        <button
          type="button"
          data-remove-photo
          onClick={() => {
            setPhoto(null);
            setRemovePhoto(Boolean(initial.photoRev));
          }}
          className="self-start text-xs text-red-300 underline"
        >
          Retirer la photo
        </button>
      )}
      <p className="text-xs text-slate-500">La photo n&apos;est visible que par tes amis ; les autres voient ton avatar.</p>

      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || pseudo.trim().length < 3 || !validTag} className="btn-primary w-full py-3">
        {submitLabel}
      </button>
    </form>
  );
}

/**
 * Before the menu, every player picks a name#tag and an avatar. Shown once the
 * server answered and this device has no profile yet.
 */
export default function PseudoGate() {
  const { view } = useSocial();
  if (!view || view.me) return null;
  return (
    <div data-pseudo-gate role="dialog" aria-modal="true" aria-labelledby="pseudo-title" className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/95 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-slate-900 p-5 text-white shadow-xl">
        <h2 id="pseudo-title" className="mb-1 text-2xl font-bold text-amber-400">
          Bienvenue !
        </h2>
        <p className="mb-3 text-sm text-slate-300">Choisis ton nom, ton indicatif et ton avatar : c&apos;est ainsi que les autres joueurs te voient et t&apos;ajoutent en ami.</p>
        <PseudoForm submitLabel="Valider" />
      </div>
    </div>
  );
}
