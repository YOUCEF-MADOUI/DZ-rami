/** 1.7.0 social view: client-safe types (no server code). */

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
}

export interface SocialView {
  me: { id: string; pseudo: string; tag: string; avatar: number; photoRev?: number; acceptsInvites: boolean; push: { web: number; fcm: number } } | null;
  friends: SocialEntry[];
  online: SocialEntry[];
  requestsIn: { id: string; pseudo: string; tag: string }[];
  requestsOut: { id: string; pseudo: string; tag: string }[];
  invites: SocialInvite[];
}

export type SocialEventKind = "friendRequest" | "friendAccepted" | "invite" | "inviteAnswered";

/** Pushed to the sockets of the profile concerned (`{t:"social"}`). */
export interface SocialNotice {
  kind: SocialEventKind;
  from: string;
  inviteId?: string;
  roomName?: string;
  accepted?: boolean;
}

export const EMPTY_SOCIAL: SocialView = { me: null, friends: [], online: [], requestsIn: [], requestsOut: [], invites: [] };
