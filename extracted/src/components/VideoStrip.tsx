'use client';
import { useEffect, useRef } from 'react';
import type { PeerState, VoiceMesh } from '@/game/voice/mesh';

type StripMesh = Pick<VoiceMesh, 'localVideo' | 'videoStream'> & { state(id: string): PeerState | null };

function Tile({ name, stream, mirrored, unavailable, id }: { id: string; name: string; stream: MediaStream | null; mirrored: boolean; unavailable: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <figure data-video-tile={id} data-mirrored={mirrored || undefined} className="video-tile">
      {stream ? (
        <video ref={ref} muted playsInline autoPlay className={mirrored ? 'video-mirrored' : undefined} />
      ) : (
        <span className="video-initial" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
      )}
      <figcaption>
        {name}
        {unavailable && <span className="video-unavailable">Vidéo indisponible (Wi-Fi conseillé)</span>}
      </figcaption>
    </figure>
  );
}

/**
 * 1.5.0: camera thumbnails side by side along the top of the table, shown
 * while at least one camera is on. Own preview mirrored; a player without
 * camera shows his initial.
 */
export default function VideoStrip({ mesh, players, viewerId }: { mesh: StripMesh; players: { id: string; name: string }[]; viewerId: string }) {
  const local = mesh.localVideo();
  const streams = players.map(p => (p.id === viewerId ? local : mesh.videoStream(p.id)));
  if (!streams.some(Boolean)) return null;
  return (
    <div data-video-strip className="video-strip" aria-label="Caméras des joueurs">
      {players.map((p, i) => (
        <Tile key={p.id} id={p.id} name={p.name} stream={streams[i]} mirrored={p.id === viewerId} unavailable={p.id !== viewerId && mesh.state(p.id) === 'unavailable'} />
      ))}
    </div>
  );
}
