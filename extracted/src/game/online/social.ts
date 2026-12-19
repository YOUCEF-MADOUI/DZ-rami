/**
 * 1.7.0 social layer: pseudo, friends, invitations. Profiles are kept in
 * memory and persisted one row per profile (`profile:<id>`) — never inside the
 * cloned multiplayer Store, which every command copies. A profile is tied to
 * the device identity (stored hashed); other players only see its random id.
 */
import { OnlineError } from "./errors";
import { sha256Hex } from "./platform";
import type { ChatMessage, PresenceState, SocialEventKind, SocialView } from "./social-types";
import { ChatStore } from "./chat";
import { countryCode, type VisitPlatform } from "../stats/visits";
import type { RegisteredPlayer } from "../stats/registered";
import type { GameConfig } from "../core/types";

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
  /** 1.8.0: 4 digits; the pair normalized name + tag is unique. */
  tag: string;
  /** 1.8.0: drawn avatar, 0-11. */
  avatar: number;
  /** 1.8.0: photo version (row `photo:<id>`); absent = no photo. */
  photoRev?: number;
  /** 1.8.0: players this one blocked. */
  blocked?: string[];
  /** 1.8.0: after 3 reports in 24 h, no message to strangers until then. */
  mutedUntil?: number;
  friends: string[];
  requestsIn: string[];
  requestsOut: string[];
  acceptsInvites: boolean;
  push: { web: WebSubscription[]; fcm: string[] };
  lastSeen: number;
  /** 1.8.2: last known country and the platforms used (owner's list on /stats, never sent to players). */
  country?: string;
  platforms?: VisitPlatform[];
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
  /** 1.8.0 chat. */
  fromId?: string;
  /** Review 1.8.0: who wrote, for a sender in none of the receiver's lists. */
  fromTag?: string;
  fromAvatar?: number;
  message?: ChatMessage;
  readIds?: string[];
}

/** 1.8.4: who sent it, so the receiver's card shows his avatar and can answer. */
const signature = (me: Profile) => ({ from: me.pseudo, fromId: me.id, fromTag: me.tag, fromAvatar: me.avatar });

const DAY = 86_400_000;
const FORGET_AFTER = 180 * DAY;
const MAX_FRIENDS = 200;
const MAX_PENDING = 50;
/** Review 1.7.0: new profiles per address per day, and for the whole server. */
const NEW_PROFILES_PER_SOURCE = 5;
const NEW_PROFILES_PER_DAY = 2000;

/** Review 1.7.0: the Worker only POSTs to real browser push services. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.apple\.com$/];
function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}
const REQUESTS_PER_DAY = 20;
const REPORT_PREFIX = "report:";
const REPORT_KEEP_MS = 30 * DAY;
const REPORTS_TO_MUTE = 3;
const MUTE_MS = DAY;
const PREFIX = "profile:";
const INVITE_MS = 5 * 60_000;
const SAME_INVITE_MS = 2 * 60_000;
const MAX_PUSH = 3;
const MAX_ONLINE_LISTED = 100;

/** The inviter's table, as the multiplayer service sees it. */
export interface InviteRoom {
  id: string;
  name: string;
  started: boolean;
  count: number;
  capacity: number;
  /** Seated (not a spectator). */
  seated: boolean;
  /** 1.8.0: shown to the invited player before he accepts. */
  config: GameConfig;
}

interface Invite {
  id: string;
  from: string;
  to: string;
  roomId: string;
  roomName: string;
  expires: number;
  config: GameConfig;
  count: number;
  capacity: number;
}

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

/** 1.8.0: the unique key of a player, `normalized name#tag`. */
export function handleKey(pseudo: string, tag: string): string {
  return `${normalizePseudo(pseudo)}#${tag}`;
}

function validTag(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}$/.test(value.trim()) || value.trim() === "0000") fail("Indicatif invalide : 4 chiffres.");
  return (value as string).trim();
}

export const AVATAR_COUNT = 12;
export const MAX_PHOTO_CHARS = 24_000;
const PHOTO_PREFIX = "photo:";
const PHOTO_PATTERN = /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/;
const defaultAvatar = (id: string) => {
  const n = parseInt(id, 16);
  return Number.isFinite(n) ? n % AVATAR_COUNT : 0;
};

const randomTag = () => String(1 + Math.floor(Math.random() * 9999)).padStart(4, "0");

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
  /** `handleKey(pseudo, tag)` -> profile id. */
  private byHandle = new Map<string, string>();
  /** Pending invitations (memory only: lost if the server restarts, they last 5 minutes anyway). */
  private invites = new Map<string, Invite>();
  /** `<identity hash>:<room id>` -> expiry: an accepted invitation opens that table. */
  private grants = new Map<string, number>();
  /** `<from>><to>` -> time of the last invitation. */
  private lastInvite = new Map<string, number>();
  /** 1.8.0: unread chat messages (same storage). */
  readonly chat: ChatStore;

  constructor(
    private kv: ProfileKv,
    private now: () => number,
    private newId: () => string,
  ) {
    this.chat = new ChatStore(kv, now, newId);
    const untagged: Profile[] = [];
    for (const [key, value] of kv.list({ prefix: PREFIX })) {
      try {
        const profile = JSON.parse(String(value)) as Profile;
        if (!profile?.id || key !== PREFIX + profile.id) continue;
        if (typeof profile.tag !== "string" || this.byHandle.has(handleKey(profile.pseudo, profile.tag))) untagged.push(profile);
        else this.index(profile);
      } catch {
        // A corrupt row is skipped, never fatal.
      }
    }
    // 1.8.0: profiles from 1.7.0 (or a clashing tag) get a free tag, written back once.
    for (const profile of untagged) {
      profile.tag = this.freeTag(profile.pseudo);
      this.index(profile);
      this.write(profile);
    }
  }

  private index(profile: Profile) {
    if (!Number.isInteger(profile.avatar)) profile.avatar = defaultAvatar(profile.id);
    this.profiles.set(profile.id, profile);
    this.byIdentity.set(profile.idh, profile.id);
    this.byHandle.set(handleKey(profile.pseudo, profile.tag), profile.id);
  }

  /** A tag nobody uses with this name (random; scans when the name is crowded). */
  freeTag(pseudo: string): string {
    for (let i = 0; i < 50; i++) {
      const tag = randomTag();
      if (!this.byHandle.has(handleKey(pseudo, tag))) return tag;
    }
    for (let n = 1; n <= 9999; n++) {
      const tag = String(n).padStart(4, "0");
      if (!this.byHandle.has(handleKey(pseudo, tag))) return tag;
    }
    return fail("Ce nom est complet : choisis-en un autre.", 409, "tag_taken");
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

  /** Review 1.7.0: profile creations of the day, per source and in total (memory only). */
  private created = { day: -1, total: 0, bySource: new Map<string, number>() };

  claimPseudo(identity: string | undefined, value: unknown, source?: string, tagValue?: unknown): Profile {
    if (!identity) fail("Appareil non reconnu : recharge le jeu.", 400);
    const pseudo = validPseudo(value);
    const mine = this.profileOf(identity);
    const ownerOf = (tag: string) => this.byHandle.get(handleKey(pseudo, tag));
    let tag: string;
    if (tagValue !== undefined && tagValue !== null && tagValue !== "") {
      tag = validTag(tagValue);
      const owner = ownerOf(tag);
      if (owner && owner !== mine?.id) fail("Ce nom#indicatif est déjà pris.", 409, "tag_taken");
    } else if (mine && (!ownerOf(mine.tag) || ownerOf(mine.tag) === mine.id)) {
      tag = mine.tag;
    } else {
      tag = this.freeTag(pseudo);
    }
    if (mine) {
      this.byHandle.delete(handleKey(mine.pseudo, mine.tag));
      mine.pseudo = pseudo;
      mine.tag = tag;
      mine.lastSeen = this.now();
      this.byHandle.set(handleKey(pseudo, tag), mine.id);
      this.write(mine);
      return mine;
    }
    const day = Math.floor(this.now() / DAY);
    if (this.created.day !== day) this.created = { day, total: 0, bySource: new Map() };
    const fromSource = source ? this.created.bySource.get(source) ?? 0 : 0;
    if (fromSource >= NEW_PROFILES_PER_SOURCE || this.created.total >= NEW_PROFILES_PER_DAY)
      fail("Trop de nouveaux profils aujourd'hui. Réessaie demain.", 429);
    if (source) this.created.bySource.set(source, fromSource + 1);
    this.created.total++;
    let id = this.newId();
    while (this.profiles.has(id)) id = this.newId();
    const profile: Profile = {
      id,
      idh: sha256Hex(identity!),
      pseudo,
      tag,
      avatar: defaultAvatar(id),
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

  setAvatar(identity: string | undefined, index: unknown) {
    const me = this.me(identity);
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= AVATAR_COUNT) fail("Avatar invalide.");
    if (me.avatar === index) return;
    me.avatar = index as number;
    this.write(me);
  }

  setPhoto(identity: string | undefined, data: unknown) {
    const me = this.me(identity);
    if (typeof data !== "string" || !PHOTO_PATTERN.test(data)) fail("Photo invalide : JPEG ou WebP.");
    if ((data as string).length > MAX_PHOTO_CHARS) fail("Photo trop lourde.");
    this.kv.put(PHOTO_PREFIX + me.id, data as string);
    me.photoRev = (me.photoRev ?? 0) + 1;
    this.write(me);
  }

  clearPhoto(identity: string | undefined) {
    const me = this.me(identity);
    this.kv.delete(PHOTO_PREFIX + me.id);
    delete me.photoRev;
    this.write(me);
  }

  /** The photo of a player, for himself and his friends only. */
  photo(identity: string | undefined, id: unknown): { id: string; rev: number; data: string } {
    const me = this.me(identity);
    const owner = typeof id === "string" ? this.profiles.get(id) : undefined;
    if (!owner) return fail("Joueur introuvable.", 404);
    if (owner.id !== me.id && !me.friends.includes(owner.id)) fail("Photo réservée aux amis.", 403);
    const data = owner.photoRev ? this.kv.get(PHOTO_PREFIX + owner.id) : undefined;
    if (typeof data !== "string") return fail("Pas de photo.", 404);
    return { id: owner.id, rev: owner.photoRev!, data };
  }

  setAcceptsInvites(identity: string | undefined, on: unknown) {
    if (typeof on !== "boolean") fail("Valeur invalide.");
    const me = this.me(identity);
    if (me.acceptsInvites === on) return;
    me.acceptsInvites = on as boolean;
    this.write(me);
  }

  /**
   * Remembers the day of the last visit and, since 1.8.2, the country and the
   * platform. Writes only when one of them changes (free-plan quota).
   */
  seen(identity: string | undefined, from: { country?: string; platform?: VisitPlatform } = {}) {
    const me = this.profileOf(identity);
    if (!me) return;
    const country = countryCode(from.country);
    const moved = country !== "XX" && country !== me.country;
    const added = !!from.platform && !me.platforms?.includes(from.platform);
    if (!moved && !added && utcDay(me.lastSeen) === utcDay(this.now())) return;
    if (moved) me.country = country;
    if (added) me.platforms = [...(me.platforms ?? []), from.platform!].sort();
    me.lastSeen = this.now();
    this.write(me);
  }

  /** 1.8.2: every player, connected ones then the most recent first (owner's list on /stats). */
  registered(online: ReadonlySet<string>): RegisteredPlayer[] {
    return [...this.profiles.values()]
      .sort((a, b) => Number(online.has(b.id)) - Number(online.has(a.id)) || b.lastSeen - a.lastSeen)
      .map((p) => ({
        name: `${p.pseudo}#${p.tag}`,
        country: p.country ?? "XX",
        platforms: p.platforms ?? [],
        lastSeen: p.lastSeen,
        online: online.has(p.id),
      }));
  }

  private befriend(a: Profile, b: Profile) {
    a.requestsIn = without(a.requestsIn, b.id);
    a.requestsOut = without(a.requestsOut, b.id);
    b.requestsIn = without(b.requestsIn, a.id);
    b.requestsOut = without(b.requestsOut, a.id);
    if (!a.friends.includes(b.id)) a.friends.push(b.id);
    if (!b.friends.includes(a.id)) b.friends.push(a.id);
  }

  /** 1.8.0: request by `Nom#1234` (search). */
  requestFriend(identity: string | undefined, handle: unknown): SocialEvent[] {
    const me = this.me(identity);
    if (typeof handle !== "string" || !handle.trim()) fail("Indique le nom et l'#indicatif.");
    const match = /^(.*?)\s*#\s*(\d{4})\s*$/.exec((handle as string).trim());
    if (!match || !match[1].trim()) return fail("Indique le nom et l'#indicatif.");
    const id = this.byHandle.get(handleKey(match[1], match[2]));
    const other = id ? this.profiles.get(id) : undefined;
    if (!other) return fail("Aucun joueur avec ce nom#indicatif.", 404);
    return this.requestTo(me, other);
  }

  /** 1.8.0: request by public id (the « + » button). */
  requestFriendById(identity: string | undefined, id: unknown): SocialEvent[] {
    const me = this.me(identity);
    const other = typeof id === "string" ? this.profiles.get(id) : undefined;
    if (!other) return fail("Joueur introuvable.", 404);
    return this.requestTo(me, other);
  }

  private requestTo(me: Profile, other: Profile): SocialEvent[] {
    if (this.blocks(me.id, other.id)) fail("Demande impossible.", 403);
    if (other.id === me.id) fail("Tu ne peux pas t'ajouter toi-même.");
    if (me.friends.includes(other.id)) fail(`Tu es déjà ami avec ${other.pseudo}.`, 409);
    if (other.requestsOut.includes(me.id)) {
      // Crossed requests: both want it, they are friends now.
      this.befriend(me, other);
      this.write(me);
      this.write(other);
      return [{ to: other.id, kind: "friendAccepted", ...signature(me), push: true }];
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
    return [{ to: other.id, kind: "friendRequest", ...signature(me), push: true }];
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
    return accept === true ? [{ to: other.id, kind: "friendAccepted", ...signature(me), push: true }] : [];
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

  private sweep() {
    const now = this.now();
    for (const [id, invite] of this.invites) if (invite.expires <= now) this.invites.delete(id);
    for (const [key, expires] of this.grants) if (expires <= now) this.grants.delete(key);
    for (const [key, at] of this.lastInvite) if (now - at >= SAME_INVITE_MS) this.lastInvite.delete(key);
  }

  private reachable(target: Profile, online: boolean): boolean {
    return target.acceptsInvites && (online || target.push.web.length + target.push.fcm.length > 0);
  }

  /**
   * Invitation to the inviter's waiting table. `presence` tells whether the
   * target has an open connection (and what it does).
   */
  invite(identity: string | undefined, targetId: unknown, room: InviteRoom | null, presence: (id: string) => PresenceState): SocialEvent[] {
    const me = this.me(identity);
    this.sweep();
    if (!room || !room.seated || room.started || room.count >= room.capacity)
      return fail("Pour inviter, assieds-toi à une table en salle d'attente avec une place libre.", 409, "no_table");
    const target = typeof targetId === "string" ? this.profiles.get(targetId) : undefined;
    if (!target) return fail("Joueur introuvable.", 404);
    if (target.id === me.id) fail("Tu ne peux pas t'inviter toi-même.");
    if (this.blocks(me.id, target.id)) fail("Invitation impossible.", 403);
    if (!target.acceptsInvites) fail(`${target.pseudo} n'accepte pas les invitations.`, 409);
    const state = presence(target.id);
    const friend = me.friends.includes(target.id);
    if (state === "game") fail(`${target.pseudo} est en pleine partie en ligne.`, 409);
    if (state === "offline" && !friend) fail(`${target.pseudo} n'est plus en ligne.`, 409);
    if (state === "offline" && !this.reachable(target, false))
      fail(`${target.pseudo} est hors ligne et n'a pas activé les notifications.`, 409);
    const pair = `${me.id}>${target.id}`;
    if (this.lastInvite.has(pair)) fail(`Tu as déjà invité ${target.pseudo}. Attends 2 minutes.`, 429);
    this.lastInvite.set(pair, this.now());
    let id = this.newId();
    while (this.invites.has(id)) id = this.newId();
    this.invites.set(id, { id, from: me.id, to: target.id, roomId: room.id, roomName: room.name, expires: this.now() + INVITE_MS, config: room.config, count: room.count, capacity: room.capacity });
    return [{ to: target.id, kind: "invite", from: me.pseudo, push: friend, inviteId: id, roomName: room.name }];
  }

  answerInvite(identity: string | undefined, inviteId: unknown, accept: unknown): { roomId?: string; events: SocialEvent[] } {
    const me = this.me(identity);
    this.sweep();
    const invite = typeof inviteId === "string" ? this.invites.get(inviteId) : undefined;
    if (!invite || invite.to !== me.id) return fail("Invitation expirée.", 410, "invite_expired");
    this.invites.delete(invite.id);
    const events: SocialEvent[] = this.profiles.has(invite.from)
      ? [{ to: invite.from, kind: "inviteAnswered", ...signature(me), push: false, accepted: accept === true, roomName: invite.roomName }]
      : [];
    if (accept !== true) return { events };
    this.grants.set(`${me.idh}:${invite.roomId}`, this.now() + INVITE_MS);
    return { roomId: invite.roomId, events };
  }

  /** An accepted invitation lets this identity sit at that table (private included). */
  invited(identity: string | undefined, roomId: string): boolean {
    if (!identity) return false;
    const expires = this.grants.get(`${sha256Hex(identity)}:${roomId}`);
    return expires !== undefined && expires > this.now();
  }

  /** 1.8.0: one of the two blocked the other. */
  blocks(a: string, b: string): boolean {
    return Boolean(this.profiles.get(a)?.blocked?.includes(b) || this.profiles.get(b)?.blocked?.includes(a));
  }

  /** Blocks a player: no more messages, invitations or requests between them, friendship ended. */
  block(identity: string | undefined, id: unknown) {
    const me = this.me(identity);
    const other = typeof id === "string" ? this.profiles.get(id) : undefined;
    if (!other || other.id === me.id) return fail("Joueur introuvable.", 404);
    me.blocked = [...without(me.blocked ?? [], other.id), other.id].slice(-MAX_FRIENDS);
    for (const [x, y] of [[me, other], [other, me]] as const) {
      x.friends = without(x.friends, y.id);
      x.requestsIn = without(x.requestsIn, y.id);
      x.requestsOut = without(x.requestsOut, y.id);
    }
    this.chat.dropBetween(me.id, other.id);
    this.write(me);
    this.write(other);
  }

  unblock(identity: string | undefined, id: unknown) {
    const me = this.me(identity);
    if (typeof id !== "string" || !me.blocked?.includes(id)) return fail("Ce joueur n'est pas bloqué.", 404);
    me.blocked = without(me.blocked, id);
    this.write(me);
  }

  /** Report kept 30 days (one per reporter); 3 reporters in 24 h mute the author for 24 h. */
  report(identity: string | undefined, id: unknown, text: unknown) {
    const me = this.me(identity);
    const target = typeof id === "string" ? this.profiles.get(id) : undefined;
    if (!target || target.id === me.id) return fail("Joueur introuvable.", 404);
    const body = typeof text === "string" ? text.slice(0, 500) : "";
    this.kv.put(`${REPORT_PREFIX}${target.id}:${me.id}`, JSON.stringify({ text: body, at: this.now() }));
    const since = this.now() - DAY;
    let recent = 0;
    for (const [, value] of this.kv.list({ prefix: `${REPORT_PREFIX}${target.id}:` })) {
      try {
        if ((JSON.parse(String(value)) as { at: number }).at > since) recent++;
      } catch {
        // skipped
      }
    }
    if (recent >= REPORTS_TO_MUTE && !this.muted(target.id)) {
      target.mutedUntil = this.now() + MUTE_MS;
      this.write(target);
    }
  }

  muted(id: string): boolean {
    const until = this.profiles.get(id)?.mutedUntil;
    return until !== undefined && until > this.now();
  }

  /** 1.8.0: checks a message may go from the caller to `toId`, then stores it. */
  sendMessage(identity: string | undefined, toId: unknown, text: unknown, presence: (id: string) => PresenceState): SocialEvent[] {
    const me = this.me(identity);
    const target = typeof toId === "string" ? this.profiles.get(toId) : undefined;
    if (!target) return fail("Joueur introuvable.", 404);
    if (target.id === me.id || this.blocks(me.id, target.id)) fail("Message impossible.", 403);
    const friend = me.friends.includes(target.id);
    if (!friend && this.muted(me.id)) fail("Tu ne peux plus écrire aux inconnus pour le moment.", 403);
    if (!friend && presence(target.id) === "offline") fail("Ce joueur n'est plus en ligne.", 409);
    const message = this.chat.send(me.id, target.id, text);
    return [{ to: target.id, kind: "chat", ...signature(me), message, push: friend }];
  }

  /** Read receipt: deletes the caller's listed messages and tells each sender. */
  readMessages(identity: string | undefined, ids: unknown): SocialEvent[] {
    const me = this.me(identity);
    const bySender = new Map<string, string[]>();
    for (const message of this.chat.read(me.id, ids)) bySender.set(message.from, [...(bySender.get(message.from) ?? []), message.id]);
    return [...bySender].filter(([from]) => this.profiles.has(from)).map(([from, readIds]) => ({ to: from, kind: "chatRead" as const, from: me.pseudo, fromId: me.id, readIds, push: false }));
  }

  view(identity: string | undefined, presence: (id: string) => PresenceState, onlineIds: Iterable<string>): SocialView {
    const me = this.profileOf(identity);
    if (!me) return { me: null, friends: [], online: [], requestsIn: [], requestsOut: [], invites: [], unread: [], blocked: [] };
    this.sweep();
    const entry = (p: Profile) => {
      const state = presence(p.id);
      const friend = me.friends.includes(p.id);
      const invitable = state === "game" ? false : state === "offline" ? friend && this.reachable(p, false) : p.acceptsInvites;
      return { id: p.id, pseudo: p.pseudo, tag: p.tag, avatar: p.avatar, ...(friend && p.photoRev ? { photoRev: p.photoRev } : {}), state, friend, invitable };
    };
    const byPseudo = (a: { pseudo: string }, b: { pseudo: string }) => a.pseudo.localeCompare(b.pseudo, "fr");
    const hidden = new Set(me.blocked ?? []);
    const unread = this.chat.unread(me.id).filter((m) => !hidden.has(m.from));
    const known = (ids: string[]) => ids.map((id) => this.profiles.get(id)).filter((p): p is Profile => !!p && !hidden.has(p.id));
    const friends = known(me.friends).map(entry).sort(byPseudo);
    const live = new Set<string>();
    for (const id of onlineIds) if (id !== me.id) live.add(id);
    const online = known([...live])
      .filter((p) => p.acceptsInvites)
      .map(entry)
      .sort(byPseudo)
      .slice(0, MAX_ONLINE_LISTED);
    const offlineFriends = friends.filter((f) => f.state === "offline" && f.invitable);
    const brief = (p: Profile) => ({ id: p.id, pseudo: p.pseudo, tag: p.tag });
    return {
      me: { id: me.id, pseudo: me.pseudo, tag: me.tag, avatar: me.avatar, ...(me.photoRev ? { photoRev: me.photoRev } : {}), acceptsInvites: me.acceptsInvites, push: { web: me.push.web.length, fcm: me.push.fcm.length } },
      friends,
      online: [...online, ...offlineFriends],
      requestsIn: known(me.requestsIn).map(brief),
      requestsOut: known(me.requestsOut).map(brief),
      invites: [...this.invites.values()]
        .filter((i) => i.to === me.id)
        .map((i) => ({
          id: i.id,
          from: this.profiles.get(i.from)?.pseudo ?? "?",
          fromTag: this.profiles.get(i.from)?.tag ?? "",
          roomName: i.roomName,
          expiresIn: i.expires - this.now(),
          config: i.config,
          count: i.count,
          capacity: i.capacity,
        })),
      unread,
      senders: [...new Set(unread.map((m) => m.from))].flatMap((id) => {
        const p = this.profiles.get(id);
        return p ? [{ id: p.id, pseudo: p.pseudo, tag: p.tag, avatar: p.avatar }] : [];
      }),
      blocked: (me.blocked ?? []).map((id) => this.profiles.get(id)).filter((p): p is Profile => !!p).map(brief),
    };
  }

  /** Where notifications go: a browser subscription or an FCM token (3 of each at most). */
  registerPush(identity: string | undefined, kind: unknown, value: unknown) {
    const me = this.me(identity);
    if (kind === "web") {
      const sub = value as WebSubscription | undefined;
      const ok =
        !!sub && typeof sub.endpoint === "string" && /^https:\/\/[^\s]{8,1000}$/.test(sub.endpoint) &&
        isPushService(sub.endpoint) &&
        typeof sub.keys?.p256dh === "string" && sub.keys.p256dh.length <= 200 &&
        typeof sub.keys?.auth === "string" && sub.keys.auth.length <= 100;
      if (!ok) fail("Abonnement invalide.");
      const clean = { endpoint: sub!.endpoint, keys: { p256dh: sub!.keys.p256dh, auth: sub!.keys.auth } };
      me.push.web = [...me.push.web.filter((w) => w.endpoint !== clean.endpoint), clean].slice(-MAX_PUSH);
    } else if (kind === "fcm") {
      if (typeof value !== "string" || !/^[\w:.-]{10,4096}$/.test(value)) fail("Jeton invalide.");
      me.push.fcm = [...me.push.fcm.filter((t) => t !== value), value as string].slice(-MAX_PUSH);
    } else fail("Type de notification invalide.");
    this.write(me);
  }

  /** The device turned notifications off. */
  unregisterPush(identity: string | undefined, kind: unknown, value: unknown) {
    const me = this.me(identity);
    this.dropPush(me.id, kind === "web" ? "web" : "fcm", typeof value === "string" ? value : "");
  }

  /** Removes a subscription the push service rejected (or the device turned off). */
  dropPush(profileId: string, kind: "web" | "fcm", value: string) {
    const p = this.profiles.get(profileId);
    if (!p) return;
    const before = p.push.web.length + p.push.fcm.length;
    if (kind === "web") p.push.web = p.push.web.filter((w) => w.endpoint !== value);
    else p.push.fcm = p.push.fcm.filter((t) => t !== value);
    if (p.push.web.length + p.push.fcm.length !== before) this.write(p);
  }

  /** Forgets profiles not seen for 180 days: pseudo freed, links removed. */
  prune() {
    // 1.8.0: unread messages after 7 days, reports after 30 days.
    this.chat.prune();
    const reportLimit = this.now() - REPORT_KEEP_MS;
    for (const [key, value] of [...this.kv.list({ prefix: REPORT_PREFIX })]) {
      let at = 0;
      try {
        at = (JSON.parse(String(value)) as { at: number }).at;
      } catch {
        // a corrupt report is dropped
      }
      if (!(at > reportLimit)) this.kv.delete(key);
    }
    const limit = this.now() - FORGET_AFTER;
    const gone = [...this.profiles.values()].filter((p) => p.lastSeen < limit);
    if (!gone.length) return;
    const ids = new Set(gone.map((p) => p.id));
    for (const p of gone) {
      this.profiles.delete(p.id);
      this.byIdentity.delete(p.idh);
      this.byHandle.delete(handleKey(p.pseudo, p.tag));
      this.kv.delete(PREFIX + p.id);
      this.kv.delete(PHOTO_PREFIX + p.id);
    }
    this.chat.dropPlayers(ids);
    for (const p of this.profiles.values()) {
      const before = p.friends.length + p.requestsIn.length + p.requestsOut.length;
      p.friends = p.friends.filter((id) => !ids.has(id));
      p.requestsIn = p.requestsIn.filter((id) => !ids.has(id));
      p.requestsOut = p.requestsOut.filter((id) => !ids.has(id));
      if (p.friends.length + p.requestsIn.length + p.requestsOut.length !== before) this.write(p);
    }
  }
}
