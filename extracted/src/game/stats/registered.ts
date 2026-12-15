/** 1.8.2: one line of the owner's player list on /stats (password protected). */
export interface RegisteredPlayer {
  /** `Nom#1234`. */
  name: string;
  /** ISO country (from Cloudflare), "XX" = not known yet. */
  country: string;
  /** Where the player has connected from; empty = not known yet. */
  platforms: ("android" | "web")[];
  lastSeen: number;
  online: boolean;
}
