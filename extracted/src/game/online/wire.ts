/** WebSocket messages between the app and the online server. Client-safe. */
import type { OnlineSnapshot } from "./protocol";

export const PROTOCOL_VERSION = 1;
/** Incoming messages above this size are refused (same limit as the old HTTP API). */
export const MAX_MESSAGE_BYTES = 16384;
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
  | { t: "res"; id: string; ok: true; snapshot: OnlineSnapshot; message: string }
  | { t: "res"; id: string; ok: false; status: number; code: string; error: string }
  | { t: "snap"; snapshot: OnlineSnapshot }
  /** Voice signalling relayed from another player of the same table. */
  | { t: "rtc"; from: string; data: unknown }
  | { t: "fatal"; code: FatalCode; error: string };
