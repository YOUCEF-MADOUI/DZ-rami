/** 1.7.0 social view: client-safe types (no server code). */
import type { GameConfig } from "../core/types";

export type PresenceState = "online" | "solo" | "lobby" | "game" | "offline";
/** What the app is doing, sent with the heartbeat. */
export type Activity = "menu" | "solo" | "local";

export interface SocialEntry {
  id: string;
  pseudo: string;
  /** 1.8.0: 4-digit tag. */
  tag: string;
  /** 1.8.0: drawn avatar (0-11); `photoRev` only for a friend who has a photo. */
  avatar: number;
  photoRev?: number;
  state: PresenceState;
  friend: boolean;
  /** An invitation can be sent right now (online and accepting, or offline friend with notifications). */
  invitable: boolean;
}

export interface SocialInvite {
  id: string;
  from: string;
  roomName: string;
  /** Milliseconds left. */
  expiresIn: number;
  /** 1.8.0: the inviter's tag, and the table as it was when invited. */
  fromTag: string;
  config: GameConfig;
  count: number;
  capacity: number;
}

export interface SocialView {
  me: { id: string; pseudo: string; tag: string; avatar: number; photoRev?: number; acceptsInvites: boolean; push: { web: number; fcm: number } } | null;
  friends: SocialEntry[];
  online: SocialEntry[];
  requestsIn: { id: string; pseudo: string; tag: string }[];
  requestsOut: { id: string; pseudo: string; tag: string }[];
  invites: SocialInvite[];
  /** 1.8.0: messages waiting for this player (deleted once he reads them). */
  unread: ChatMessage[];
  /** Review 1.8.0: the senders of `unread` (optional: older servers). */
  senders?: SocialPerson[];
  /** 1.8.0: players this one blocked. */
  blocked: { id: string; pseudo: string; tag: string }[];
}

/** 1.8.0: a chat message, on the server until the receiver reads it. */
export interface ChatMessage {
  id: string;
  from: string;
  to: string;
  text: string;
  at: number;
}

export type SocialEventKind = "friendRequest" | "friendAccepted" | "invite" | "inviteAnswered" | "chat" | "chatRead";

/** Pushed to the sockets of the profile concerned (`{t:"social"}`). */
export interface SocialNotice {
  kind: SocialEventKind;
  from: string;
  inviteId?: string;
  roomName?: string;
  accepted?: boolean;
  /** 1.8.0 chat: sender (or reader) id, the message, the ids read. */
  fromId?: string;
  /** Review 1.8.0: the sender's tag and avatar (chat). */
  fromTag?: string;
  fromAvatar?: number;
  message?: ChatMessage;
  readIds?: string[];
}

/** Review 1.8.0: who wrote an unread message (may be in none of the lists). */
export interface SocialPerson {
  id: string;
  pseudo: string;
  tag: string;
  avatar: number;
}

export const EMPTY_SOCIAL: SocialView = { me: null, friends: [], online: [], requestsIn: [], requestsOut: [], invites: [], unread: [], blocked: [] };
