/**
 * 1.7.0: sends social notifications to players who are not connected.
 * Web Push for browsers, Firebase Cloud Messaging (HTTP v1) for the APK.
 * Without keys it does nothing. Never throws: a notification is best effort.
 */
import type { Profile, SocialEvent } from "../social";
import { b64url, encryptPayload, fromB64url, vapidAuthorization, type VapidKeys } from "./webpush";

export interface PushConfig {
  vapid?: VapidKeys;
  /** VAPID `sub`: the site address (no e-mail). */
  subject?: string;
  /** Service account JSON (secret `FCM_SERVICE_ACCOUNT`). */
  fcmAccount?: string;
}

type Drop = (profileId: string, kind: "web" | "fcm", value: string) => void;

export function pushText(event: SocialEvent): { title: string; body: string } {
  switch (event.kind) {
    case "invite":
      return { title: "Invitation DZ Rami", body: `${event.from} t’invite à sa table « ${event.roomName ?? ""} ».` };
    case "friendRequest":
      return { title: "Demande d’ami", body: `${event.from} veut t’ajouter en ami.` };
    case "friendAccepted":
      return { title: "Nouvel ami", body: `${event.from} a accepté ta demande d’ami.` };
    case "chat":
      // 1.8.0: the text stays out of the notification (it is deleted once read).
      return { title: "Nouveau message", body: `${event.from} t’a écrit.` };
    default:
      return { title: "DZ Rami", body: `${event.from}` };
  }
}

interface Account {
  project_id: string;
  client_email: string;
  private_key: string;
}

function parseAccount(json: string | undefined): Account | null {
  if (!json) return null;
  try {
    const a = JSON.parse(json) as Partial<Account>;
    return a.project_id && a.client_email && a.private_key ? (a as Account) : null;
  } catch {
    return null;
  }
}

async function rsaKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

export function createPushSender(config: PushConfig, fetchFn: typeof fetch, drop: Drop, now: () => number = () => Date.now()) {
  const account = parseAccount(config.fcmAccount);
  let token: { value: string; until: number } | null = null;

  const accessToken = async (): Promise<string | null> => {
    if (!account) return null;
    if (token && token.until > now()) return token.value;
    const enc = new TextEncoder();
    const part = (value: object) => b64url(enc.encode(JSON.stringify(value)));
    const iat = Math.floor(now() / 1000);
    const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp: iat + 3600,
    })}`;
    const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await rsaKey(account.private_key), enc.encode(unsigned)));
    const res = await fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(signature)}` }).toString(),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) return null;
    // Renewed 10 minutes before Google's expiry.
    token = { value: body.access_token, until: now() + Math.max(60, (body.expires_in ?? 3600) - 600) * 1000 };
    return token.value;
  };

  const sendFcm = async (profile: Profile, fcm: string, event: SocialEvent) => {
    const bearer = await accessToken();
    if (!bearer || !account) return;
    const text = pushText(event);
    const res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token: fcm,
          notification: text,
          data: { kind: event.kind, ...(event.inviteId ? { inviteId: event.inviteId } : {}) },
          android: { priority: "high" },
        },
      }),
    });
    if (res.status === 404 || res.status === 400) {
      const detail = await res.text().catch(() => "");
      if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(detail)) drop(profile.id, "fcm", fcm);
    }
  };

  const sendWeb = async (profile: Profile, sub: Profile["push"]["web"][number], event: SocialEvent) => {
    if (!config.vapid) return;
    const payload = JSON.stringify({ ...pushText(event), kind: event.kind, ...(event.inviteId ? { inviteId: event.inviteId } : {}) });
    const body = await encryptPayload(payload, sub.keys);
    const res = await fetchFn(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(sub.endpoint, config.vapid, config.subject ?? "https://rami.livereon.com", now()),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "600",
        Urgency: "high",
      },
      body,
    });
    if (res.status === 404 || res.status === 410) drop(profile.id, "web", sub.endpoint);
  };

  return async (profile: Profile, event: SocialEvent): Promise<void> => {
    const jobs: Promise<void>[] = [];
    if (config.vapid) for (const sub of profile.push.web) jobs.push(sendWeb(profile, sub, event));
    if (account) for (const fcm of profile.push.fcm) jobs.push(sendFcm(profile, fcm, event));
    await Promise.all(jobs.map((job) => job.catch(() => {})));
  };
}

/** VAPID keys from the worker environment (public key is not secret). */
export function vapidFromEnv(publicKey?: string, privateKey?: string): VapidKeys | undefined {
  if (!publicKey || !privateKey) return undefined;
  try {
    if (fromB64url(publicKey).length !== 65 || fromB64url(privateKey).length !== 32) return undefined;
  } catch {
    return undefined;
  }
  return { publicKey, privateKey };
}
