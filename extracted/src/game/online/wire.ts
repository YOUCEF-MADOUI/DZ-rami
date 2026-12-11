/** WebSocket messages between the app and the online server. Client-safe. */
import type { OnlineSnapshot } from "./protocol";
import type { SocialNotice } from "./social-types";

export const PROTOCOL_VERSION = 2;
/** Incoming messages above this size are refused (same limit as the old HTTP API). */
/** 1.8.0: 32 kB, room for a profile photo (24 000 characters). */
export const MAX_MESSAGE_BYTES = 32768;
/** Close code: a newer connection of the same session took this one's place. */
export const CLOSE_REPLACED = 4000;
/** Close code: client too old. */
export const CLOSE_UPDATE_REQUIRED = 4001;
/** Close code: server saturated (quota, too many connections). */
export const CLOSE_SATURATED = 4290;

export type ClientMessage =
  | { t: "hello"; v: number; token?: string; identity?: string }
  /** body = an existing command (create, join, action, …) or `heartbeat`. */
  | { t: "req"; id: string; body: Record<string, unknown> };

export type FatalCode = "update_required" | "unauthorized" | "too_large" | "bad_message";

export type ServerMessage =
  | { t: "welcome"; token: string; snapshot: OnlineSnapshot }
  /** `data`: 1.7.0 social replies (view, accepted invitation). */
  | { t: "res"; id: string; ok: true; snapshot: OnlineSnapshot; message: string; data?: unknown }
  | { t: "res"; id: string; ok: false; status: number; code: string; error: string }
  | { t: "snap"; snapshot: OnlineSnapshot }
  /** Voice signalling relayed from another player of the same table. */
  | { t: "rtc"; from: string; data: unknown }
  /** 1.7.0: friend request, invitation… for this player only. */
  | { t: "social"; notice: SocialNotice }
  | { t: "fatal"; code: FatalCode; error: string };
