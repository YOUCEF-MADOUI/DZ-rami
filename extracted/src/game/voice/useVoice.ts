'use client';
import { useEffect, useRef, useState } from 'react';
import { getAppChannel, onAppChannelChange } from '../online/app-channel';
import { apiBase } from '../online/api-base';
import { sessionToken } from '../online/client';
import { CAMERA_CONSTRAINTS, MIC_CONSTRAINTS, VoiceMesh } from './mesh';

const STUN_ONLY: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

/** ICE servers for this table: Cloudflare TURN when configured, STUN otherwise. */
async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const res = await fetch(`${apiBase()}/api/turn`, {
      headers: { Authorization: `Bearer ${sessionToken() ?? ''}` },
      cache: 'no-store',
    });
    if (!res.ok) return STUN_ONLY;
    const body = (await res.json()) as { iceServers?: RTCIceServer[] };
    return Array.isArray(body.iceServers) && body.iceServers.length ? body.iceServers : STUN_ONLY;
  } catch {
    return STUN_ONLY;
  }
}

const voiceSupported = () =>
  typeof window !== 'undefined' && typeof window.RTCPeerConnection === 'function' && !!navigator.mediaDevices?.getUserMedia;

/**
 * Voice for an online table. `peers`: the other players seated and connected.
 * Returns the mesh (null when voice is off or unsupported) and re-renders on
 * every connection / speaking change.
 */
export function useVoice(enabled: boolean, selfId: string, peers: string[]): VoiceMesh | null {
  const [mesh, setMesh] = useState<VoiceMesh | null>(null);
  const [, setVersion] = useState(0);
  // A new app channel ("Réessayer"): rebuild the voice on it.
  const [generation, setGeneration] = useState(0);
  useEffect(() => onAppChannelChange(() => setGeneration((n) => n + 1)), []);
  const peersKey = peers.slice().sort().join(',');
  const peersRef = useRef(peers);
  useEffect(() => {
    peersRef.current = peers;
  });

  useEffect(() => {
    if (!enabled || !selfId || !voiceSupported()) return;
    const channel = getAppChannel();
    const m = new VoiceMesh({
      selfId,
      send: (to, data) => channel.sendRtc(to, data),
      iceServers: fetchIceServers,
      createPeer: (cfg) => new RTCPeerConnection(cfg),
      getMic: () => navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS),
      getCam: () => navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS),
      onChange: () => setVersion((n) => n + 1),
    });
    const off = channel.onRtc((from, data) => void m.receive(from, data));
    m.setPeers(peersRef.current);
    let live = true;
    queueMicrotask(() => {
      if (live) setMesh(m);
    });
    return () => {
      live = false;
      off();
      m.close();
      setMesh(null);
    };
  }, [enabled, selfId, generation]);

  useEffect(() => {
    mesh?.setPeers(peersKey ? peersKey.split(',') : []);
  }, [mesh, peersKey]);

  return mesh;
}
