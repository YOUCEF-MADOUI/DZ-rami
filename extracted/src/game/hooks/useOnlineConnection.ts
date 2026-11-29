"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { OnlineSnapshot } from "../online/protocol";
import type { ChannelStatus } from "../online/channel";
import { getAppChannel, onAppChannelChange, resetAppChannel } from "../online/app-channel";

export type OnlineTransport = "websocket";
interface ConnectionState {
  connected: boolean;
  detail: string;
  error: string;
  transport: OnlineTransport | null;
  /** Last connection problem, for the on-screen diagnostic. */
  lastFailure: string;
}
const INITIAL: ConnectionState = {
  connected: false,
  detail: "Connexion au serveur…",
  error: "",
  transport: null,
  lastFailure: "",
};

export const STATUS_TEXT: Record<ChannelStatus, Omit<ConnectionState, "lastFailure">> = {
  connecting: { connected: false, detail: "Connexion au serveur…", error: "", transport: null },
  open: { connected: true, detail: "Connecté en temps réel.", error: "", transport: "websocket" },
  reconnecting: {
    connected: false,
    detail: "Reconnexion…",
    error: "Connexion perdue. Reconnexion automatique en cours.",
    transport: null,
  },
  saturated: {
    connected: false,
    detail: "Les actions sont suspendues.",
    error: "Serveur saturé, réessaie plus tard.",
    transport: null,
  },
  update_required: {
    connected: false,
    detail: "Les actions sont suspendues.",
    error: "Mets à jour l'application.",
    transport: null,
  },
  replaced: {
    connected: false,
    detail: "Les actions sont suspendues.",
    error: "Ta session est ouverte sur un autre onglet ou appareil. Clique sur Reconnecter pour jouer ici.",
    transport: null,
  },
  closed: { connected: false, detail: "Connexion fermée.", error: "", transport: null },
};

/**
 * Follows the app-wide WebSocket channel for the online screens. The channel
 * reconnects by itself and stays open when the screen closes (it also proves
 * the device is online for the other modes); `reconnect()` forces a
 * brand-new connection.
 */
export function useOnlineConnection(
  accept: (snapshot: OnlineSnapshot) => void,
  profile: (name: string) => void,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ConnectionState>(INITIAL);
  const reconnect = useCallback(() => {
    setState({ ...INITIAL, detail: "Nouvelle tentative de connexion…" });
    resetAppChannel();
    setAttempt((n) => n + 1);
  }, []);
  // Callbacks in refs: a caller passing new functions each render must not
  // resubscribe (the immediate replay below would then loop forever).
  const acceptRef = useRef(accept);
  const profileRef = useRef(profile);
  useEffect(() => {
    acceptRef.current = accept;
    profileRef.current = profile;
  });
  // Another screen ("Réessayer" on the connection gate) may replace the app
  // channel: follow the new one, or the table would stop receiving pushes.
  useEffect(() => onAppChannelChange(() => setAttempt((n) => n + 1)), []);
  useEffect(() => {
    const channel = getAppChannel();
    let first = true;
    const onSnapshot = (snapshot: OnlineSnapshot) => {
      acceptRef.current(snapshot);
      if (first) {
        first = false;
        profileRef.current(snapshot.name);
      }
    };
    const onStatus = (status: ChannelStatus) => {
      if (status === "closed") return;
      const next = STATUS_TEXT[status];
      setState({ ...next, lastFailure: next.error });
    };
    const offSnapshot = channel.onSnapshot(onSnapshot);
    const offStatus = channel.onStatus(onStatus);
    // A channel opened earlier (home screen) is already welcomed: start filled.
    onStatus(channel.currentStatus());
    const latest = channel.lastSnapshot();
    if (latest) onSnapshot(latest);
    return () => {
      offSnapshot();
      offStatus();
    };
  }, [attempt]);
  return { ...state, reconnect };
}
