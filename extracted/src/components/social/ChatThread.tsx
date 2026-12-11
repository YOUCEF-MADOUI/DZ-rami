"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSocial } from "@/game/social/SocialProvider";
import Avatar from "./Avatar";

const MAX = 500;

/** 1.8.0: one conversation. Messages leave the server once read; the thread lives until the app closes. */
export default function ChatThread({ id, name, tag, avatar, photoRev, onBack }: { id: string; name: string; tag?: string; avatar: number; photoRev?: number; onBack: () => void }) {
  const { threads, sendMessage, openThread, command } = useSocial();
  const [notice, setNotice] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const lines = threads[id] ?? [];

  useEffect(() => {
    openThread(id);
    return () => openThread(null);
  }, [id, openThread]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [lines.length]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError("");
    try {
      await sendMessage(id, text);
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Message impossible.");
    } finally {
      setBusy(false);
    }
  };

  const act = async (body: Record<string, unknown>, done: string, leave = false) => {
    setError("");
    setNotice("");
    try {
      await command(body);
      if (leave) onBack();
      else setNotice(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action impossible.");
    }
  };

  const lastMine = [...lines].reverse().find((l) => l.mine);
  return (
    <div data-chat-thread className="flex min-h-0 flex-1 flex-col gap-2">
      <header className="flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Retour aux conversations" className="rounded bg-slate-800 px-2 py-1 text-sm">
          ←
        </button>
        <Avatar id={id} avatar={avatar} photoRev={photoRev} size={28} />
        <strong className="min-w-0 flex-1 truncate">
          {name}
          {tag && <span className="font-normal text-slate-500">#{tag}</span>}
        </strong>
        {/* Review 1.8.0: report or block from the conversation (the writer may be in no list). */}
        <button type="button" data-thread-report onClick={() => act({ command: "report", id, text: [...lines].reverse().find((l) => !l.mine)?.text ?? "" }, "Signalement envoyé. Merci.")} aria-label={`Signaler ${name}`} title="Signaler" className="rounded bg-slate-800 px-2 py-1 text-sm">
          🚩
        </button>
        <button type="button" data-thread-block onClick={() => window.confirm(`Bloquer ${name} ? Il ne pourra plus t'écrire ni t'inviter.`) && act({ command: "block", id }, "", true)} aria-label={`Bloquer ${name}`} title="Bloquer" className="rounded bg-slate-800 px-2 py-1 text-sm">
          ⛔
        </button>
      </header>
      {notice && <p role="status" className="text-xs text-emerald-300">{notice}</p>}
      <p className="text-center text-[11px] text-slate-500">Les messages disparaissent une fois lus.</p>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {lines.length === 0 && <p className="text-center text-sm text-slate-500">Écris le premier message.</p>}
        {lines.map((line) => (
          <div key={line.id} className={`flex ${line.mine ? "justify-end" : "justify-start"}`}>
            <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 text-sm ${line.mine ? "bg-amber-500 text-slate-900" : "bg-slate-700 text-white"}`}>{line.text}</p>
          </div>
        ))}
        {lastMine?.read && <p data-chat-read className="text-right text-[11px] text-slate-400">Lu</p>}
        <div ref={end} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <form onSubmit={submit} className="flex items-end gap-2">
        <label className="sr-only" htmlFor={`chat-${id}`}>
          Message à {name}
        </label>
        <textarea
          id={`chat-${id}`}
          data-chat-input
          value={text}
          maxLength={MAX}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit?.();
            }
          }}
          className="min-w-0 flex-1 resize-none rounded-lg bg-slate-800 px-2 py-1.5 text-sm text-white"
        />
        <div className="flex flex-col items-end gap-1">
          <span className="text-[10px] text-slate-500">
            {text.length}/{MAX}
          </span>
          <button type="submit" data-chat-send disabled={busy || !text.trim()} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-bold">
            Envoyer
          </button>
        </div>
      </form>
    </div>
  );
}
