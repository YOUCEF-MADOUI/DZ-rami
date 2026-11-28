"use client";
import { useCallback, useEffect, useState } from "react";
import type { OnlineSnapshot } from "../online/protocol";
import { OnlineChannel, setActiveChannel, type ChannelStatus } from "../online/channel";
import { playerIdentity, rememberSessionToken, sessionToken } from "../online/client";
import { wsUrl } from "../online/api-base";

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
 * Opens the WebSocket channel for the online screens. The channel reconnects
 * by itself; `reconnect()` forces a brand-new connection.
 */
export function useOnlineConnection(
  accept: (snapshot: OnlineSnapshot) => void,
  profile: (name: string) => void,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ConnectionState>(INITIAL);
  const reconnect = useCallback(() => {
    setState({ ...INITIAL, detail: "Nouvelle tentative de connexion…" });
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    const channel = new OnlineChannel(wsUrl(), {
      token: sessionToken,
      saveToken: rememberSessionToken,
      identity: playerIdentity,
    });
    let first = true;
    const offSnapshot = channel.onSnapshot((snapshot) => {
      accept(snapshot);
      if (first) {
        first = false;
        profile(snapshot.name);
      }
    });
    const offStatus = channel.onStatus((status) => {
      if (status === "closed") return;
      const next = STATUS_TEXT[status];
      setState({ ...next, lastFailure: next.error });
    });
    setActiveChannel(channel);
    channel.start();
    return () => {
      offSnapshot();
      offStatus();
      setActiveChannel(null);
      channel.close();
    };
  }, [accept, profile, attempt]);
  return { ...state, reconnect };
}
