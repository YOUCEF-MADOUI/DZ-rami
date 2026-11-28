import { activeChannel, OnlineRequestError, type OnlineReply } from "./channel";
import { TOKEN_PATTERN } from "./protocol";

export { OnlineRequestError, type OnlineReply };

/** Opaque session token issued by the server (never a player id). */
const TOKEN_KEY = "dz-rami:online-token:v1";
/** Stable identity of this device: lets the same player find their seat again. */
const IDENTITY_KEY = "dz-rami:player-identity:v1";
let cachedIdentity: string | null = null;
let cachedToken: string | null | undefined;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
export function sessionToken(): string | undefined {
  if (cachedToken === undefined) {
    try {
      const stored = storage()?.getItem(TOKEN_KEY) ?? null;
      cachedToken = stored && TOKEN_PATTERN.test(stored) ? stored : null;
    } catch {
      cachedToken = null;
    }
  }
  return cachedToken ?? undefined;
}
export function rememberSessionToken(token: string | null): void {
  cachedToken = token;
  try {
    if (token) storage()?.setItem(TOKEN_KEY, token);
    else storage()?.removeItem(TOKEN_KEY);
  } catch {
    // Storage can be unavailable; the in-memory token still works this tab.
  }
}
function randomIdentity(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
/**
 * Persistent identity of this device, created once. It is an opaque bearer
 * credential, never a player id: the server binds a seat to it and ignores any
 * playerId a client could send.
 */
export function playerIdentity(): string {
  try {
    const existing = window.localStorage.getItem(IDENTITY_KEY);
    if (existing && TOKEN_PATTERN.test(existing)) return existing;
    const created = randomIdentity();
    window.localStorage.setItem(IDENTITY_KEY, created);
    return created;
  } catch {
    // Storage can be unavailable; a per-tab identity still works.
    cachedIdentity ??= randomIdentity();
    return cachedIdentity;
  }
}
/**
 * Sends a command through the live WebSocket channel. A timeout never proves
 * an action was not committed: retrying with the same requestId is safe.
 */
export function onlineRequest(body: Record<string, unknown>): Promise<OnlineReply> {
  const channel = activeChannel();
  if (!channel)
    return Promise.reject(new OnlineRequestError("Connexion au serveur en cours…"));
  return channel.request(body);
}
export function connectionFailure(error: unknown): string {
  if (error instanceof OnlineRequestError && error.status === 401) {
    return `${error.message} La session a peut-être expiré. Cliquez sur Reconnecter ; une nouvelle session sûre sera créée.`;
  }
  return error instanceof Error
    ? error.message
    : "Connexion multijoueur interrompue.";
}
export function creationIssues(input: {
  name: string;
  tableName: string;
  privateTable: boolean;
  password: string;
  connected: boolean;
  busy: boolean;
}): string[] {
  const issues: string[] = [];
  if (!input.connected)
    issues.push(
      "Une connexion authentifiée au serveur est nécessaire. Consultez le statut de connexion ci-dessus.",
    );
  if (input.busy)
    issues.push("Une requête est en cours. Attendez sa confirmation.");
  if (!input.name.trim()) issues.push("Renseignez votre nom de joueur.");
  else if (input.name.length > 30)
    issues.push("Votre nom de joueur ne doit pas dépasser 30 caractères.");
  if (!input.tableName.trim()) issues.push("Renseignez le nom de la table.");
  else if (input.tableName.length > 60)
    issues.push("Le nom de la table ne doit pas dépasser 60 caractères.");
  if (
    input.privateTable &&
    (input.password.length < 8 || input.password.length > 128)
  )
    issues.push(
      "Une table privée exige un mot de passe de 8 à 128 caractères.",
    );
  return issues;
}
