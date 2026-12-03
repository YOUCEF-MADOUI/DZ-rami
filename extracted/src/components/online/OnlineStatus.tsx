'use client';
import TransientAlert from '../TransientAlert';

export interface OnlineStatusProps {
  /** A game is on screen: compact "● En ligne" line when all is well (1.4.1). */
  inGame: boolean;
  connected: boolean;
  connectionError: string;
  transport?: string;
  connectionDetail: string;
  /** Last command error, and a counter bumped each time one is raised. */
  error: string;
  errorSerial: number;
  lastFailure: string;
  notice: string;
  canRetry: boolean;
  onReconnect: () => void;
  onRetry: () => void;
}

const TRANSPORT_OK = 'Session vérifiée (connexion sécurisée en temps réel)';

/** The connection lines, for the ⓘ panel while the compact line is shown. */
export function onlineStatusDetails(p: Pick<OnlineStatusProps, 'connected' | 'transport' | 'connectionDetail'>): string[] {
  return [
    p.connected ? '● Connecté' : 'Connexion au serveur…',
    p.transport === 'websocket' ? TRANSPORT_OK : 'Aucune session vérifiée',
    p.connectionDetail,
  ].filter(Boolean);
}

/** Online connection banner, shared by the lobby and the game screen. */
export default function OnlineStatus(p: OnlineStatusProps) {
  const marker = (
    <span
      className="font-semibold"
      data-online-transport={p.transport ?? 'none'}
      data-online-connected={p.connected ? 'true' : 'false'}
    >
      {p.transport === 'websocket' ? TRANSPORT_OK : 'Aucune session vérifiée'}
    </span>
  );

  if (p.inGame && p.connected && !p.connectionError) {
    return (
      <div className="online-status online-status-compact" aria-live="polite">
        <span data-online-compact className="text-emerald-300">● En ligne</span>
        <span className="sr-only">{marker}</span>
        {p.error && (
          <TransientAlert key={`e${p.errorSerial}`} message={p.error} className="online-toast" />
        )}
        {p.notice && <TransientAlert key={`n:${p.notice}`} message={p.notice} className="online-toast online-toast-info" />}
        {p.canRetry && p.error && (
          <button className="underline" onClick={p.onRetry}>Réessayer la même requête</button>
        )}
      </div>
    );
  }

  return (
    <div className="online-status" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>
          {p.connected
            ? '● Connecté'
            : p.connectionError
              ? 'Serveur ou session indisponible'
              : 'Connexion au serveur…'}
        </span>
        {/* Stable, testable proof of which credential the server accepted. */}
        {marker}
        {!p.connected && (
          <>
            <button type="button" className="underline" onClick={p.onReconnect}>
              Reconnecter
            </button>
            <a className="underline" href="/" target="_blank" rel="noopener noreferrer">
              Ouvrir le jeu dans un nouvel onglet
            </a>
          </>
        )}
      </div>
      <p>{p.connectionDetail}</p>
      {/* Both the connection diagnostic and the last command error stay visible. */}
      {(p.connectionError || p.error) && <p role="alert">{p.connectionError || p.error}</p>}
      {p.lastFailure && (
        <p className="text-[11px] text-rose-200" data-online-last-failure>
          Requête en échec : {p.lastFailure}
        </p>
      )}
      {p.notice && <p>{p.notice}</p>}
      {p.canRetry && p.error && <button onClick={p.onRetry}>Réessayer la même requête</button>}
    </div>
  );
}
