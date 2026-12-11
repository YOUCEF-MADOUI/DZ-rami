/**
 * 1.8.0: messages between two players, kept by the server only until the
 * receiver reads them (then deleted), or 7 days if never read. One row per
 * message, `chat:<to>:<id>`, in the same storage as the profiles.
 */
import { OnlineError } from "./errors";
import type { ProfileKv } from "./social";
import type { ChatMessage } from "./social-types";
import { cleanText } from "./word-filter";

const PREFIX = "chat:";
export const MAX_CHAT_CHARS = 500;
export const MAX_UNREAD_PER_SENDER = 50;
export const CHAT_KEEP_MS = 7 * 86_400_000;
/**
 * Review 1.8.0: each message costs 2 storage writes (stored, then deleted on
 * read) out of the free 100 000 a day shared with the games. Budgets per UTC
 * day, kept in memory (a restart only gives a little more).
 */
export const CHAT_DAILY_PER_SENDER = 200;
export const CHAT_DAILY_TOTAL = 10_000;
const DAY_MS = 86_400_000;

const fail = (message: string, status = 400): never => {
  throw new OnlineError(message, status, "");
};

export class ChatStore {
  /** Receiver id -> unread messages, oldest first. */
  private inbox = new Map<string, ChatMessage[]>();
  private day = -1;
  private sentToday = new Map<string, number>();
  private totalToday = 0;

  constructor(
    private kv: ProfileKv,
    private now: () => number,
    private newId: () => string,
    private dailyTotal = CHAT_DAILY_TOTAL,
  ) {
    for (const [key, value] of kv.list({ prefix: PREFIX })) {
      try {
        const message = JSON.parse(String(value)) as ChatMessage;
        if (!message?.id || key !== this.key(message)) continue;
        this.add(message);
      } catch {
        // A corrupt row is skipped.
      }
    }
    for (const list of this.inbox.values()) list.sort((a, b) => a.at - b.at);
  }

  private key(message: Pick<ChatMessage, "to" | "id">) {
    return `${PREFIX}${message.to}:${message.id}`;
  }

  private add(message: ChatMessage) {
    const list = this.inbox.get(message.to) ?? [];
    list.push(message);
    this.inbox.set(message.to, list);
  }

  /** Stores a message (text trimmed and filtered). Social checks are the caller's. */
  send(from: string, to: string, text: unknown): ChatMessage {
    if (typeof text !== "string" || !text.trim()) return fail("Message vide.");
    const body = text.trim();
    if (body.length > MAX_CHAT_CHARS) fail(`Message trop long (${MAX_CHAT_CHARS} caractères au plus).`);
    const waiting = (this.inbox.get(to) ?? []).filter((m) => m.from === from).length;
    if (waiting >= MAX_UNREAD_PER_SENDER) fail("Trop de messages non lus : attends une réponse.", 429);
    const day = Math.floor(this.now() / DAY_MS);
    if (day !== this.day) {
      this.day = day;
      this.sentToday.clear();
      this.totalToday = 0;
    }
    const mine = this.sentToday.get(from) ?? 0;
    if (mine >= CHAT_DAILY_PER_SENDER) fail("Tu as envoyé beaucoup de messages aujourd'hui : réessaie demain.", 429);
    if (this.totalToday >= this.dailyTotal) fail("Le chat est saturé pour aujourd'hui : réessaie demain.", 429);
    this.sentToday.set(from, mine + 1);
    this.totalToday++;
    let id = this.newId();
    while ((this.inbox.get(to) ?? []).some((m) => m.id === id)) id = this.newId();
    const message: ChatMessage = { id, from, to, text: cleanText(body), at: this.now() };
    this.add(message);
    this.kv.put(this.key(message), JSON.stringify(message));
    return message;
  }

  unread(to: string): ChatMessage[] {
    return [...(this.inbox.get(to) ?? [])];
  }

  /** Deletes the listed messages addressed to `reader`; returns the deleted ones. */
  read(reader: string, ids: unknown): ChatMessage[] {
    if (!Array.isArray(ids)) return [];
    const wanted = new Set(ids.filter((id): id is string => typeof id === "string").slice(0, 200));
    const list = this.inbox.get(reader) ?? [];
    const gone = list.filter((m) => wanted.has(m.id));
    if (!gone.length) return [];
    this.inbox.set(reader, list.filter((m) => !wanted.has(m.id)));
    for (const message of gone) this.kv.delete(this.key(message));
    return gone;
  }

  /** Every unread message between two players, both ways (block). */
  dropBetween(a: string, b: string) {
    for (const [to, other] of [[a, b], [b, a]] as const) {
      const list = this.inbox.get(to) ?? [];
      const gone = list.filter((m) => m.from === other);
      if (!gone.length) continue;
      this.inbox.set(to, list.filter((m) => m.from !== other));
      for (const message of gone) this.kv.delete(this.key(message));
    }
  }

  /** Messages to or from these players (forgotten profiles). */
  dropPlayers(ids: Set<string>) {
    for (const [to, list] of this.inbox) {
      const gone = ids.has(to) ? list : list.filter((m) => ids.has(m.from));
      if (!gone.length) continue;
      for (const message of gone) this.kv.delete(this.key(message));
      this.inbox.set(to, list.filter((m) => !gone.includes(m)));
    }
  }

  /** Never read after 7 days: deleted. */
  prune() {
    const limit = this.now() - CHAT_KEEP_MS;
    for (const [to, list] of this.inbox) {
      const gone = list.filter((m) => m.at <= limit);
      if (!gone.length) continue;
      for (const message of gone) this.kv.delete(this.key(message));
      this.inbox.set(to, list.filter((m) => m.at > limit));
    }
  }
}
