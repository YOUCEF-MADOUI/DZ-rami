"use client";
/**
 * 1.7.0: turns closed-app notifications on for this device.
 * Site: service worker + Web Push (VAPID key from /api/push-key).
 * APK: Firebase Cloud Messaging through @capacitor/push-notifications.
 * The resulting subscription is sent with `pushRegister`.
 */
import { apiBase } from "../online/api-base";
import { isNativeApp } from "../native/platform";

type Command = (body: Record<string, unknown>) => Promise<unknown>;

export type PushSupport = "native" | "web" | "unsupported";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  // APK: only when built with Firebase (google-services.json). Without it the
  // native plugin throws and the Capacitor bridge turns that into a crash.
  if (isNativeApp()) return process.env.NEXT_PUBLIC_NATIVE_PUSH === "1" ? "native" : "unsupported";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "web";
  return "unsupported";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const text = atob(base + "=".repeat((4 - (base.length % 4)) % 4));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

async function enableWeb(command: Command): Promise<void> {
  const res = await fetch(`${apiBase()}/api/push-key`, { cache: "no-store" });
  const { key } = (await res.json()) as { key?: string };
  if (!key) throw new Error("Les notifications ne sont pas encore activées sur le serveur.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications refusées dans le navigateur.");
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  await command({ command: "pushRegister", kind: "web", subscription: { endpoint: json.endpoint, keys: json.keys } });
}

async function disableWeb(command: Command): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await command({ command: "pushUnregister", kind: "web", endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

async function enableNative(command: Command): Promise<void> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const status = await PushNotifications.requestPermissions();
  if (status.receive !== "granted") throw new Error("Notifications refusées dans les réglages du téléphone.");
  const token = await new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Les notifications ne sont pas encore activées dans l'application.")), 15000);
    void PushNotifications.addListener("registration", (t) => {
      window.clearTimeout(timer);
      resolve(t.value);
    });
    void PushNotifications.addListener("registrationError", () => {
      window.clearTimeout(timer);
      reject(new Error("Les notifications ne sont pas encore activées dans l'application."));
    });
    PushNotifications.register().catch(() => {
      window.clearTimeout(timer);
      reject(new Error("Les notifications ne sont pas encore activées dans l'application."));
    });
  });
  localStorage.setItem(FCM_KEY, token);
  await command({ command: "pushRegister", kind: "fcm", token });
}

const FCM_KEY = "dz-rami:fcm-token";

async function disableNative(command: Command): Promise<void> {
  const token = localStorage.getItem(FCM_KEY);
  if (token) await command({ command: "pushUnregister", kind: "fcm", token });
  localStorage.removeItem(FCM_KEY);
  const { PushNotifications } = await import("@capacitor/push-notifications");
  await PushNotifications.unregister().catch(() => {});
}

export async function enablePush(command: Command): Promise<void> {
  const support = pushSupport();
  if (support === "native") return enableNative(command);
  if (support === "web") return enableWeb(command);
  throw new Error("Ce navigateur ne sait pas recevoir de notifications.");
}

export async function disablePush(command: Command): Promise<void> {
  const support = pushSupport();
  if (support === "native") return disableNative(command);
  if (support === "web") return disableWeb(command);
}

/** Whether this very device is subscribed (the profile may also have other devices). */
export async function devicePushOn(): Promise<boolean> {
  const support = pushSupport();
  if (support === "native") return !!localStorage.getItem(FCM_KEY);
  if (support !== "web") return false;
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  return !!(await registration?.pushManager.getSubscription());
}

/** APK: a tapped notification opens the app; refresh the social view so the invitation shows. */
export async function onNativeNotificationTap(refresh: () => void): Promise<() => void> {
  if (pushSupport() !== "native") return () => {};
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const handle = await PushNotifications.addListener("pushNotificationActionPerformed", () => refresh());
  return () => void handle.remove();
}
