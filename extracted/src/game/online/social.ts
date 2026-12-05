/**
 * 1.7.0 social layer: pseudo, friends, invitations. Profiles are kept in
 * memory and persisted one row per profile (`profile:<id>`) — never inside the
 * cloned multiplayer Store, which every command copies. A profile is tied to
 * the device identity (stored hashed); other players only see its random id.
 */
import { OnlineError } from "./errors";
import { sha256Hex } from "./platform";
import type { SocialEventKind } from "./social-types";

export interface ProfileKv {
  get(key: string): unknown;
  put(key: string, value: string): void;
  delete(key: string): unknown;
  list(options: { prefix: string }): Iterable<[string, unknown]>;
}

/** In-memory KV: tests and the Node dev server. */
export class MemoryProfileKv implements ProfileKv {
  writes = 0;
  readonly rows = new Map<string, string>();
  get(key: string) {
    return this.rows.get(key);
  }
  put(key: string, value: string) {
    this.writes++;
    this.rows.set(key, value);
  }
  delete(key: string) {
    this.writes++;
    return this.rows.delete(key);
  }
  *list({ prefix }: { prefix: string }): Iterable<[string, unknown]> {
    for (const entry of [...this.rows]) if (entry[0].startsWith(prefix)) yield entry;
  }
}

export interface WebSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Profile {
  id: string;
  /** sha256 of the device identity. */
  idh: string;
  pseudo: string;
  friends: string[];
  requestsIn: string[];
  requestsOut: string[];
  acceptsInvites: boolean;
  push: { web: WebSubscription[]; fcm: string[] };
  lastSeen: number;
  /** Friend requests sent today (UTC day `sentDay`). */
  sentDay?: string;
  sentCount?: number;
}

export interface SocialEvent {
  /** Profile id of the receiver. */
  to: string;
  kind: SocialEventKind;
  /** Pseudo of the sender. */
  from: string;
  /** Also worth a notification when the receiver has no open connection. */
  push: boolean;
  inviteId?: string;
  roomName?: string;
  accepted?: boolean;
}

const DAY = 86_400_000;
const FORGET_AFTER = 180 * DAY;
const MAX_FRIENDS = 200;
const MAX_PENDING = 50;
const REQUESTS_PER_DAY = 20;
const PREFIX = "profile:";

const fail = (message: string, status = 400, code = ""): never => {
  throw new OnlineError(message, status, code);
};
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);
const without = (list: string[], id: string) => list.filter((x) => x !== id);

/** Lower case, no accents, single spaces: two pseudos equal here are the same pseudo. */
export function normalizePseudo(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr")
    .replace(/\s+/g, " ")
    .trim();
}

export function validPseudo(value: unknown): string {
  if (typeof value !== "string") return fail("Pseudo invalide.");
  const pseudo = value.trim().replace(/\s+/g, " ");
  if (pseudo.length < 3 || pseudo.length > 20) fail("Le pseudo doit contenir 3 à 20 caractères.");
  if (!/^[\p{L}\p{N} _.-]+$/u.test(pseudo)) fail("Pseudo invalide : lettres, chiffres, espace, _ - . seulement.");
  if (normalizePseudo(pseudo).startsWith("robot")) fail("Ce pseudo est réservé aux robots.");
  return pseudo;
}

export class SocialService {
  private profiles = new Map<string, Profile>();
  private byIdentity = new Map<string, string>();
  private byPseudo = new Map<string, string>();

  constructor(
    private kv: ProfileKv,
    private now: () => number,
    private newId: () => string,
  ) {
    for (const [key, value] of kv.list({ prefix: PREFIX })) {
      try {
        const profile = JSON.parse(String(value)) as Profile;
        if (!profile?.id || key !== PREFIX + profile.id) continue;
        this.index(profile);
      } catch {
        // A corrupt row is skipped, never fatal.
      }
    }
  }

  private index(profile: Profile) {
    this.profiles.set(profile.id, profile);
    this.byIdentity.set(profile.idh, profile.id);
    this.byPseudo.set(normalizePseudo(profile.pseudo), profile.id);
  }

  private write(profile: Profile) {
    this.kv.put(PREFIX + profile.id, JSON.stringify(profile));
  }

  /** Profile by its public id. */
  get(id: string): Profile | undefined {
    return this.profiles.get(id);
  }

  all(): Iterable<Profile> {
    return this.profiles.values();
  }

  profileOf(identity: string | undefined): Profile | undefined {
    if (!identity) return undefined;
    const id = this.byIdentity.get(sha256Hex(identity));
    return id ? this.profiles.get(id) : undefined;
  }

  pseudoOf(identity: string | undefined): string | undefined {
    return this.profileOf(identity)?.pseudo;
  }

  /** The caller's profile, or a refusal asking for a pseudo first. */
  me(identity: string | undefined): Profile {
    return this.profileOf(identity) ?? fail("Choisis d'abord un pseudo.", 403, "no_pseudo");
  }

  claimPseudo(identity: string | undefined, value: unknown): Profile {
    if (!identity) fail("Appareil non reconnu : recharge le jeu.", 400);
    const pseudo = validPseudo(value);
    const key = normalizePseudo(pseudo);
    const mine = this.profileOf(identity);
    const owner = this.byPseudo.get(key);
    if (owner && owner !== mine?.id) fail("Ce pseudo est déjà pris.", 409, "pseudo_taken");
    if (mine) {
      this.byPseudo.delete(normalizePseudo(mine.pseudo));
      mine.pseudo = pseudo;
      mine.lastSeen = this.now();
      this.byPseudo.set(key, mine.id);
      this.write(mine);
      return mine;
    }
    let id = this.newId();
    while (this.profiles.has(id)) id = this.newId();
    const profile: Profile = {
      id,
      idh: sha256Hex(identity!),
      pseudo,
      friends: [],
      requestsIn: [],
      requestsOut: [],
      acceptsInvites: true,
      push: { web: [], fcm: [] },
      lastSeen: this.now(),
    };
    this.index(profile);
    this.write(profile);
    return profile;
  }

  setAcceptsInvites(identity: string | undefined, on: unknown) {
    if (typeof on !== "boolean") fail("Valeur invalide.");
    const me = this.me(identity);
    if (me.acceptsInvites === on) return;
    me.acceptsInvites = on as boolean;
    this.write(me);
  }

  /** Remembers the day of the last visit (one write per day at most). */
  seen(identity: string | undefined) {
    const me = this.profileOf(identity);
    if (!me || utcDay(me.lastSeen) === utcDay(this.now())) return;
    me.lastSeen = this.now();
    this.write(me);
  }

  private befriend(a: Profile, b: Profile) {
    a.requestsIn = without(a.requestsIn, b.id);
    a.requestsOut = without(a.requestsOut, b.id);
    b.requestsIn = without(b.requestsIn, a.id);
    b.requestsOut = without(b.requestsOut, a.id);
    if (!a.friends.includes(b.id)) a.friends.push(b.id);
    if (!b.friends.includes(a.id)) b.friends.push(a.id);
  }

  requestFriend(identity: string | undefined, pseudo: unknown): SocialEvent[] {
    const me = this.me(identity);
    if (typeof pseudo !== "string" || !pseudo.trim()) fail("Pseudo invalide.");
    const id = this.byPseudo.get(normalizePseudo(pseudo as string));
    const other = id ? this.profiles.get(id) : undefined;
    if (!other) return fail("Aucun joueur avec ce pseudo.", 404);
    if (other.id === me.id) fail("Tu ne peux pas t'ajouter toi-même.");
    if (me.friends.includes(other.id)) fail(`Tu es déjà ami avec ${other.pseudo}.`, 409);
    if (other.requestsOut.includes(me.id)) {
      // Crossed requests: both want it, they are friends now.
      this.befriend(me, other);
      this.write(me);
      this.write(other);
      return [{ to: other.id, kind: "friendAccepted", from: me.pseudo, push: true }];
    }
    if (me.requestsOut.includes(other.id)) fail(`Demande déjà envoyée à ${other.pseudo}.`, 409);
    if (me.friends.length >= MAX_FRIENDS || other.friends.length >= MAX_FRIENDS) fail("Liste d'amis pleine (200 au plus).", 409);
    if (me.requestsOut.length >= MAX_PENDING || other.requestsIn.length >= MAX_PENDING)
      fail("Trop de demandes en attente.", 409);
    const today = utcDay(this.now());
    const sent = me.sentDay === today ? me.sentCount ?? 0 : 0;
    if (sent >= REQUESTS_PER_DAY) fail("Tu as envoyé assez de demandes pour aujourd'hui. Réessaie demain.", 429);
    me.sentDay = today;
    me.sentCount = sent + 1;
    me.requestsOut.push(other.id);
    other.requestsIn.push(me.id);
    this.write(me);
    this.write(other);
    return [{ to: other.id, kind: "friendRequest", from: me.pseudo, push: true }];
  }

  answerRequest(identity: string | undefined, fromId: unknown, accept: unknown): SocialEvent[] {
    const me = this.me(identity);
    const other = typeof fromId === "string" ? this.profiles.get(fromId) : undefined;
    if (!other || !me.requestsIn.includes(other.id)) return fail("Demande introuvable.", 404);
    if (accept === true) {
      if (me.friends.length >= MAX_FRIENDS || other.friends.length >= MAX_FRIENDS) fail("Liste d'amis pleine (200 au plus).", 409);
      this.befriend(me, other);
    } else {
      me.requestsIn = without(me.requestsIn, other.id);
      other.requestsOut = without(other.requestsOut, me.id);
    }
    this.write(me);
    this.write(other);
    return accept === true ? [{ to: other.id, kind: "friendAccepted", from: me.pseudo, push: true }] : [];
  }

  cancelRequest(identity: string | undefined, toId: unknown) {
    const me = this.me(identity);
    const other = typeof toId === "string" ? this.profiles.get(toId) : undefined;
    if (!other || !me.requestsOut.includes(other.id)) return fail("Demande introuvable.", 404);
    me.requestsOut = without(me.requestsOut, other.id);
    other.requestsIn = without(other.requestsIn, me.id);
    this.write(me);
    this.write(other);
  }

  removeFriend(identity: string | undefined, friendId: unknown) {
    const me = this.me(identity);
    const other = typeof friendId === "string" ? this.profiles.get(friendId) : undefined;
    if (!other || !me.friends.includes(other.id)) return fail("Cet ami n'est pas dans ta liste.", 404);
    me.friends = without(me.friends, other.id);
    other.friends = without(other.friends, me.id);
    this.write(me);
    this.write(other);
  }

  /** Forgets profiles not seen for 180 days: pseudo freed, links removed. */
  prune() {
    const limit = this.now() - FORGET_AFTER;
    const gone = [...this.profiles.values()].filter((p) => p.lastSeen < limit);
    if (!gone.length) return;
    const ids = new Set(gone.map((p) => p.id));
    for (const p of gone) {
      this.profiles.delete(p.id);
      this.byIdentity.delete(p.idh);
      this.byPseudo.delete(normalizePseudo(p.pseudo));
      this.kv.delete(PREFIX + p.id);
    }
    for (const p of this.profiles.values()) {
      const before = p.friends.length + p.requestsIn.length + p.requestsOut.length;
      p.friends = p.friends.filter((id) => !ids.has(id));
      p.requestsIn = p.requestsIn.filter((id) => !ids.has(id));
      p.requestsOut = p.requestsOut.filter((id) => !ids.has(id));
      if (p.friends.length + p.requestsIn.length + p.requestsOut.length !== before) this.write(p);
    }
  }
}
