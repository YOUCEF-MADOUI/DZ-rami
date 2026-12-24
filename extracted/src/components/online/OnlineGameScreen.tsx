"use client";
import SeatAddFriend from "@/components/social/SeatAddFriend";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import WifiNotice from "../WifiNotice";
import { DIFFICULTY_LABEL } from "./SeatList";
import FaultVote from "./FaultVote";
import ScoreVote from "./ScoreVote";
import RoundCorrectionPanel from "./RoundCorrectionPanel";
import HandSharing, { askablePlayers } from "./HandSharing";
import AbsentCountdown from "./AbsentCountdown";
import { useMonetization } from "@/game/ads/MonetizationProvider";
import { useRoundAdBreak } from "@/game/ads/round-ad";
import GameSideColumn from "../GameSideColumn";
import GameInfo from "../GameInfo";
import { primaryAction } from "@/game/ui/primary-action";
import TableZoom, { TableZoomToggle } from "../TableZoom";
import VoiceControls, { PlayerVoiceToggle } from "../VoiceControls";
import MediaButton from "../MediaButton";
import VideoStrip from "../VideoStrip";
import { useVoice } from "@/game/voice/useVoice";
import { voicePeerIds } from "@/game/voice/peers";
import { useGameSounds } from "@/game/audio/useGameSounds";
import { frameFromView } from "@/game/audio/sound-events";
import type { OnlineAction, RoomView } from "@/game/online/protocol";
import {
  getSeatOrder,
  type Combination,
  type GameCard,
  type FaultType,
  type JokerPlacement,
  SUIT_SYMBOLS,
} from "@/game/core/types";
import { detectHandGroupsWithJokers, MIN_LOCK_SIZE, moveBlock } from "@/game/core/hand-groups";
import {
  detectCombinationType,
  resolveJokerPlacement,
  getJokerExtensionChoices,
  getJokerRepresentation,
} from "@/game/core/validation";
import { REPORTABLE_FAULTS } from "@/game/core/engine";
import { getCombinationClassLabel } from "@/game/core/validation";
import {
  tableCards,
  tableCombinations,
  groupTableCombinations,
  playerColor,
} from "../presentation/table-order";
import { isTeamMode, teamOf, TEAM_NAMES } from "@/game/core/team-rules";
import { orderHand, sortHand } from "@/game/ui/hand-layout";
import { canLockSelection } from "@/game/ui/lock-selection";
import { planSelectionPlacement } from "@/game/core/selection-groups";
import PlayerHand from "../PlayerHand";
import CardView from "../CardView";
import OpponentHand from "../OpponentHand";
import DiscardSpread from "../DiscardSpread";
import StockEffects from "../StockEffects";
import DiscardEffects from "../DiscardEffects";
import FittedTable from "../FittedTable";
import BasePile from "../BasePile";
import ScoreBoard from "../ScoreBoard";
import { DERNIERE_CARTE_REASON } from "@/game/core/variants";
import { useSortLock } from "@/game/ui/use-sort-lock";
import { discardButtonLabel, showRjButton } from "@/game/ui/discard-buttons";
/** Same label the local screen shows for a chosen Joker slot. */
function jokerPlacementLabel(placement: JokerPlacement): string {
  return `${placement.represents.rank}${SUIT_SYMBOLS[placement.represents.suit]}`;
}
interface Props {
  room: RoomView;
  disabled: boolean;
  send: (action: OnlineAction) => Promise<boolean | undefined>;
  onBack: () => void;
  onLeave: () => void;
  onClaimHost: () => void;
  /** 1.8.1: the 👥 players button beside Menu. */
  players?: ReactNode;
}
interface HandView {
  /** 1.8.2: the player's own order; the sort button sorts it once. */
  order: string[];
  locks: string[][];
}
export default function OnlineGameScreen({
  room,
  disabled,
  send,
  onBack,
  onLeave,
  onClaimHost,
  players,
}: Props) {
  const spectator = room.viewerRole === "spectator";
  const game = room.game!,
    // 1.8.3: a spectator sees the hand of a player who agreed (game.viewerId is then that player).
    watching = spectator && !!game.viewerId,
    viewer = spectator && !watching
      ? // Watchers have no seat: a neutral placeholder keeps the layout identical.
        {
          id: "",
          name: "Spectateur",
          seat: "south" as const,
          status: "not_opened" as const,
          isAI: false,
          score: 0,
          roundScores: [],
          handCount: 0,
        }
      : game.players.find((p) => p.id === game.viewerId)!;
  const storageKey = `dz-rami:online-view:${room.id}:${game.viewerId}`;
  const { adBreak, adShowing } = useMonetization();
  useRoundAdBreak(room.id, game.roundNumber, adBreak);
  // Voice: the players seated at this table and connected, self excluded.
  const voicePeers = voicePeerIds(room, spectator);
  const voice = useVoice(!spectator, spectator ? "" : room.viewerId, voicePeers);
  const voiceUnavailable = voicePeers
    .filter((id) => voice?.state(id) === "unavailable")
    .map((id) => game.players.find((p) => p.id === id)?.name ?? "un joueur");
  useGameSounds(frameFromView(game, game.roundNumber, game.pristine), (id) => !spectator && id === game.viewerId, adShowing);
  const [view, setView] = useState<HandView>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (
        saved &&
        Array.isArray(saved.order) &&
        Array.isArray(saved.locks)
      )
        // A restored lock must still hold a real combination.
        return {
          order: saved.order,
          locks: (saved.locks as string[][]).filter(
            (ids) => Array.isArray(ids) && ids.length >= MIN_LOCK_SIZE,
          ),
        };
    } catch {}
    return { order: [], locks: [] };
  });
  // 1.8.5: 2-second press on « Trier »: the hand stays sorted.
  const [sortLocked, toggleSortLock] = useSortLock();
  const [selected, setSelected] = useState<string[]>([]),
    [scores, setScores] = useState(false),
    [zoom, setZoom] = useState<Combination[] | null>(null),
    [tableZoom, setTableZoom] = useState(false),
    [inspect, setInspect] = useState(false),
    [baseInspect, setBaseInspect] = useState(false),
    [report, setReport] = useState(""),
    [fault, setFault] = useState<FaultType>("playable_discard"),
    [joker, setJoker] = useState<{ card: GameCard; combo: Combination } | null>(
      null,
    );
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(view));
    } catch {}
  }, [storageKey, view]);
  const byId = new Map(game.localHand.map((c) => [c.id, c]));
  const ownOrder = orderHand(game.localHand, view.order);
  // A lock always holds a real combination (three cards or more).
  const locks = view.locks
    .map((ids) => ids.filter((id) => byId.has(id)))
    .filter((ids) => ids.length >= MIN_LOCK_SIZE);
  const cards = sortLocked ? sortHand(ownOrder, locks) : ownOrder;
  const selection = cards.filter((c) => selected.includes(c.id)),
    selectedIds = selection.map((c) => c.id);
  const mine =
      !spectator &&
      game.currentPlayerId === game.viewerId &&
      game.phase === "playing",
    canPlay = mine && !disabled && game.turnPhase === "playing",
    actions = game.actions,
    // 1.8.1: returned by its owner at any moment, even off turn.
    carreIds = game.returnableCarreIds ?? actions?.returnableCarreIds ?? [];
  const mainAction = primaryAction({
    mine,
    phase: game.turnPhase ?? "",
    canCancelChop: !!actions?.canCancelChop,
    selectedCount: selection.length,
  });
  /** Same derivations as the local screen, from the authoritative server state. */
  const detectedType =
    selectedIds.length >= 3 ? detectCombinationType(selection) : null;
  const pendingJokerPlacement = detectedType
    ? resolveJokerPlacement(selection, detectedType)
    : null;
  /**
   * Several combinations selected at once (locked blocks): the action bar shows
   * "Poser les combinaisons" and each group is sent to the authoritative server.
   */
  const selectionPlacements =
    selectedIds.length >= 3
      ? planSelectionPlacement(cards, selectedIds, locks)
      : null;
  const multiPlacements =
    selectionPlacements && selectionPlacements.length > 1
      ? selectionPlacements
      : null;
  const sortOnce = () =>
    setView((v) => ({ ...v, order: sortHand(cards, locks).map((c) => c.id) }));
  const placeAll = async () => {
    if (!multiPlacements || !canPlay) return;
    for (const placement of multiPlacements) {
      const accepted = await send({
        type: "place",
        cardIds: placement.cardIds,
        kind: placement.type,
        jokerPlacement: placement.jokerPlacement,
      });
      if (!accepted) return; // the server refused: stop the batch here
    }
    setSelected([]);
  };
  /**
   * Same behaviour as the local screen: the card just drawn from the deck is
   * selected automatically, so the next action applies to it straight away.
   * Derived during render (the documented React pattern) instead of in an effect.
   */
  const [acknowledgedDraw, setAcknowledgedDraw] = useState<string | null>(null);
  const drawnCardId =
    game.draw?.source === "deck" && game.draw.targetCardId
      ? game.draw.targetCardId
      : null;
  const drawnCard = drawnCardId
    ? game.localHand.find((c) => c.id === drawnCardId)
    : undefined;
  if (drawnCard && game.draw && acknowledgedDraw !== game.draw.id) {
    setAcknowledgedDraw(game.draw.id);
    setSelected([drawnCard.id]);
  }

  const longestRecovery = selection.length
    ? actions?.possibleJokerRecoveries.find((r) =>
        r.replacementCardIds.every((id) => selectedIds.includes(id)),
      )
    : undefined;
  const discardCard = (cardId: string, faceDown: boolean) =>
    act({ type: "discard", cardId, faceDown });
  const act = async (action: OnlineAction) => {
    if (disabled) return;
    if (await send(action)) setSelected([]);
  };
  const add = (cardId: string, combo: Combination) => {
    const card = byId.get(cardId);
    if (!card || !canPlay) return;
    const recovery = actions?.possibleJokerRecoveries.find(
      (r) =>
        r.combinationId === combo.id && r.replacementCardIds.includes(cardId),
    );
    if (recovery) {
      void act({
        type: "recover",
        comboId: combo.id,
        cardIds: recovery.replacementCardIds,
      });
      return;
    }
    if (card.isJoker && combo.type === "tierce") {
      setJoker({ card, combo });
      return;
    }
    void act({ type: "add", cardId, comboId: combo.id });
  };
  const comboView = (combo: Combination, large = false) => (
    <div
      key={combo.id}
      data-online-combo={combo.id}
      className="table-meld rounded p-1 border border-white/20"
      onClick={() => {
        if (selection.length === 1 && !large) add(selection[0].id, combo);
      }}
    >
      <div
        className={`meld-fan ${large ? "meld-fan-zoom" : ""}`}
        style={{ "--fan-count": combo.cards.length } as CSSProperties}
      >
        {tableCards(combo).map((c) => (
          <CardView
            key={c.id}
            card={c}
            small={!large}
            groupColor={playerColor(game.players, combo.ownerId)}
            jokerAs={
              c.isJoker
                ? (() => {
                    const r = getJokerRepresentation(combo);
                    return (
                      r?.candidates
                        .map((c) => `${c.rank}${SUIT_SYMBOLS[c.suit]}`)
                        .join(" / ") ?? "?"
                    );
                  })()
                : undefined
            }
          />
        ))}
      </div>
      <div className="flex gap-1">
        {!large && carreIds.includes(combo.id) && (
          <button
            className="text-xs text-amber-200"
            data-return-carre={combo.id}
            disabled={spectator || disabled}
            onClick={(e) => {
              e.stopPropagation();
              void act({ type: "returnCarre", comboId: combo.id });
            }}
          >
            Rentrer le carré
          </button>
        )}
        {!large && selection.length === 1 && (
          <button
            className="text-xs"
            disabled={!canPlay}
            onClick={(e) => {
              e.stopPropagation();
              add(selection[0].id, combo);
            }}
          >
            Ajouter / remplacer Joker
          </button>
        )}
      </div>
    </div>
  );
  if (scores)
    return (
      <>
        <FaultVote room={room} disabled={disabled} send={send} />
        <ScoreVote room={room} disabled={disabled} send={send} />
        <ScoreBoard gameState={game} onBack={() => setScores(false)}>
          {room.correction && <RoundCorrectionPanel key={game.roundResults.length} game={game} options={room.correction} disabled={disabled} send={send} />}
        </ScoreBoard>
      </>
    );
  const currentName = game.players.find(
    (p) => p.id === game.currentPlayerId,
  )?.name;
  const seatOrder = getSeatOrder(game.players.length),
    viewerSeat = seatOrder.indexOf(viewer.seat);
  /** Same markup and handlers for the normal table and the enlarged view. */
  const tableContent = (
    <>
          <section
            aria-label="Combinaisons publiques"
            className="public-meld-table player-meld-zone"
          >
            {groupTableCombinations(game.tableCombinations).map((group) => {
              const owner = game.players.find((p) => p.id === group.ownerId);
              const color = playerColor(game.players, group.ownerId);
              const team =
                owner && isTeamMode(game.config)
                  ? TEAM_NAMES[teamOf(owner)].split(" · ")[0]
                  : null;
              return (
                <div
                  key={group.ownerId}
                  className="meld-group"
                  data-meld-group={group.ownerId}
                  style={{ "--owner-color": color } as CSSProperties}
                >
                  <div className="meld-group-heading">
                    <span className="player-color-dot" style={{ background: color }} />
                    <span className="meld-group-name">{owner?.name ?? "Joueur"}</span>
                    {team && <span className="meld-group-team">{team}</span>}
                  </div>
                  <div className="meld-group-melds">
                    {group.combos.map((c) => comboView(c))}
                  </div>
                </div>
              );
            })}
          </section>
          {game.myDraft.length > 0 && (
            <section
              className="public-meld-table border border-dashed border-amber-400"
              aria-label="Votre brouillon privé"
            >
              <span>Brouillon — ouverture à la défausse</span>
              {tableCombinations(game.myDraft).map((c) => comboView(c))}
            </section>
          )}
    </>
  );

  return (
    <div
      data-game-root
      data-player-count={game.players.length}
      className="game-layout online-game flex-1 min-h-0 flex flex-col text-white table-large"
    >
      <GameSideColumn
        onMenu={onBack}
        players={players}
        onStats={() => setScores(true)}
        suite={game.suite}
        info={<GameInfo config={game.config} faultDecision={room.faultDecision} />}
        extra={
          !spectator && (
            <>
              {voice && <MediaButton mesh={voice} />}
              <button className="side-btn rounded-lg bg-slate-800/95 px-2 py-1.5 text-xs font-bold text-slate-300" onClick={onLeave} aria-label="Quitter la table">
                🚪 <span className="side-label">Quitter</span>
              </button>
            </>
          )
        }
      />
      <div className="game-notices">
      {voice && (
        <VideoStrip
          mesh={voice}
          viewerId={room.viewerId}
          players={room.members.filter((m) => !m.bot).map((m) => ({ id: m.playerId, name: m.name }))}
        />
      )}
      <WifiNotice />
      {spectator && (
        <div
          className="local-player-summary px-3 py-0.5 bg-slate-900/60 text-[10px] text-sky-200"
          data-spectator-banner
        >
          <span>
            👁 Vous regardez cette table en spectateur · {room.name}
            {room.allowReplacement ? " · remplacement activé" : ""}
          </span>
          {room.canReplace && (
            <button
              className="btn-primary w-auto justify-self-end px-3 py-1 text-xs"
              disabled={disabled}
              onClick={() => void act({ type: "replace" })}
            >
              ✋ Prendre le siège de {room.leftSeats.find((s) => s.slot === room.canReplaceSlot)?.name ?? "ce joueur"}
            </button>
          )}
          <button
            className="btn-secondary w-auto justify-self-end text-xs px-2 py-1.5 flex-shrink-0"
            disabled={disabled}
            onClick={() => void act({ type: "stopWatching" })}
          >
            Quitter le spectacle
          </button>
        </div>
      )}

      <HandSharing room={room} disabled={disabled} send={send} />
      {!spectator && room.absent?.playerId === room.viewerId && (
        <div data-my-absent role="status" className="local-player-summary px-3 py-1 bg-amber-950/80 text-[11px] text-amber-100">
          <span>
            À toi de jouer : <AbsentCountdown leftMs={room.absent.leftMs} /> avant que la table puisse te faire remplacer par un robot.
          </span>
        </div>
      )}
      {!spectator && room.members.find((m) => m.playerId === room.viewerId)?.standIn && (
        <div className="local-player-summary px-3 py-1 bg-sky-950/80 text-[11px] text-sky-100">
          <span>🤖 Un robot joue à ta place depuis la fin du temps d’absence.</span>
          <button
            data-resume
            className="btn-primary w-auto justify-self-end px-3 py-1 text-xs"
            disabled={disabled}
            onClick={() => void act({ type: "resume" })}
          >
            Reprendre ma place
          </button>
        </div>
      )}
      {!spectator && room.absentDue?.map((due) => {
        // Host mode, unless the absent player is the host: then the others vote.
        const byHost = room.absentReplace !== "vote" && due.playerId !== room.hostPlayerId;
        return (
          <div key={due.playerId} data-absent-due className="local-player-summary px-3 py-1 bg-amber-950/80 text-[11px] text-amber-100">
            <span>
              ⏳ {due.name} est absent : {byHost ? "l’hôte décide de son remplacement." : "remplacement par vote de tous les joueurs."}
            </span>
            {due.canDecide && byHost && (
              <button
                data-replace-absent
                className="btn-primary w-auto justify-self-end px-3 py-1 text-xs"
                disabled={disabled}
                onClick={() => void act({ type: "replaceAbsent", playerId: due.playerId })}
              >
                Remplacer {due.name}
              </button>
            )}
            {due.canDecide && !byHost && (
              <button
                data-vote-absent
                className="btn-primary w-auto justify-self-end px-3 py-1 text-xs"
                // Review 1.6.0: once unanimous (someone left), pressing again confirms.
                disabled={disabled || (due.voted && due.votes < due.needed)}
                onClick={() => void act({ type: "voteAbsent", playerId: due.playerId })}
              >
                {due.voted ? (due.votes >= due.needed ? "Confirmer le remplacement de" : "✅ Voté") : "Voter pour remplacer"} {due.name} ({due.votes} / {due.needed})
              </button>
            )}
          </div>
        );
      })}
      {game.phase === "round_end" && (
        <div className="local-player-summary px-3 py-1 bg-slate-900/50 text-[10px] text-slate-400">
          <span>{game.roundResults.at(-1)?.endType === "fault" ? "⚖️ Manche arrêtée : faute" : "Manche terminée"} — {room.name}</span>
          {!spectator && (
            <button
              data-ready-next
              className="btn-primary w-auto px-3 py-1 text-xs"
              disabled={disabled || !!room.nextRound?.meReady}
              onClick={() => void act({ type: "readyNext" })}
            >
              {room.nextRound?.meReady ? "✅ Prêt" : "Prêt pour la manche suivante"}
            </button>
          )}
          {!!room.nextRound?.waiting.length && (
            <span data-waiting-next>En attente de : {room.nextRound.waiting.join(", ")}</span>
          )}
          <button
            className="btn-secondary w-auto justify-self-end text-xs px-2 py-1.5 flex-shrink-0"
            onClick={onLeave}
          >
            🚪 Quitter la table
          </button>
        </div>
      )}

      {!room.members.find((m) => m.playerId === room.hostPlayerId)?.connected &&
        room.hostPlayerId !== room.viewerId && (
          <div className="local-player-summary px-3 py-0.5 bg-slate-900/50 text-[10px] text-slate-400">
            <span>L’hôte est absent.</span>
            <button
              className="btn-secondary px-2 py-0.5 text-[10px]"
              disabled={disabled}
              onClick={onClaimHost}
            >
              👑 Reprendre le rôle d’hôte
            </button>
          </div>
        )}
      </div>
      <FaultVote room={room} disabled={disabled} send={send} />
      <ScoreVote room={room} disabled={disabled} send={send} />
      <DiscardEffects event={game.lastDiscard} />
      <StockEffects
        round={game.roundNumber}
        dealerId={game.firstPlayerId}
        starterId={game.firstPlayerId}
        viewerId={viewer.id}
        players={game.players}
        draw={game.draw}
        pristine={game.pristine}
        animateInitialDeal={false}
      />
      <div className="game-table-surface arena-stage flex-1 min-h-0 relative">
        <div
          className="pointer-events-none absolute inset-2 rounded-2xl border-4 border-amber-900/50"
          style={{
            background:
              "radial-gradient(ellipse at center, #2d7a45 0%, #1a5c2e 60%, #14472a 100%)",
            boxShadow: "inset 0 0 50px rgba(0,0,0,0.4)",
          }}
        />
        <div className="opponent-strip">
          {game.players
            .filter((p) => p.id !== viewer.id)
            .map((p) => {
              const seat =
                seatOrder[
                  (seatOrder.indexOf(p.seat) - viewerSeat + seatOrder.length) %
                    seatOrder.length
                ];
              return (
                <section
                  key={p.id}
                  data-player-zone={p.id}
                  data-seat={seat}
                  className="seat-panel"
                >
                  <div className="seat-panel-heading">
                    <button
                      className="seat-player-name"
                      style={{ color: playerColor(game.players, p.id) }}
                      onClick={spectator ? undefined : () => setReport(p.id)}
                    >
                      {p.isAI && <span data-bot-badge aria-label="robot">🤖 </span>}
                      {p.name} ({p.handCount}){" "}
                      {voice?.speaking(p.id) && <span data-voice-speaking aria-label="parle">🔊</span>}
                      {voice?.playerMuted(p.id) && <span data-voice-muted aria-label="voix coupée">🔇</span>}
                      {p.status === "opened" ? "✓" : ""}
                    </button>
                    {spectator && room.handView?.playerId !== p.id && askablePlayers(room).some((m) => m.playerId === p.id) && (
                      <button
                        type="button"
                        data-seat-ask-hand={p.id}
                        disabled={disabled}
                        aria-label={`Demander à voir la main de ${p.name}`}
                        className="seat-ask-hand"
                        onClick={() => void act({ type: "askHand", playerId: p.id })}
                      >
                        👁 Voir
                      </button>
                    )}
                    {!p.isAI && p.id !== room.viewerId && (
                      <SeatAddFriend profileId={room.members.find((x) => x.playerId === p.id)?.profileId} name={p.name} />
                    )}
                    <span className="text-[9px]">
                      {(() => {
                        const m = room.members.find((x) => x.playerId === p.id);
                        if (m?.bot) return `Robot · ${DIFFICULTY_LABEL[m.bot.difficulty]}`;
                        if (m?.standIn) return `🤖 remplace ${m.name}`;
                        if (room.absent?.playerId === p.id) return <AbsentCountdown leftMs={room.absent.leftMs} />;
                        return m?.connected ? "En ligne" : "Absent · siège réservé";
                      })()}
                    </span>
                  </div>
                  <OpponentHand count={p.handCount} name={p.name} />
                </section>
              );
            })}
        </div>
        {tableZoom ? (
          <TableZoom onClose={() => setTableZoom(false)}>{tableContent}</TableZoom>
        ) : (
          <FittedTable>{tableContent}</FittedTable>
        )}
        <div className="corner-tools" data-corner-tools>
          <TableZoomToggle open={tableZoom} onToggle={() => setTableZoom((z) => !z)} />
          {voice && <VoiceControls mesh={voice} unavailable={voiceUnavailable} />}
        </div>
      </div>
      {/* Identical to the local screen: the discard dock sits above the hand. */}
      <div
        data-discard-zone="true"
        data-discard-hub
        data-zoom-hidden={tableZoom || undefined}
        aria-label="Défausse au-dessus de la main"
        className="discard-dock relative z-20 flex w-full items-center justify-center gap-1 sm:gap-3 rounded-2xl border-2 px-1 transition-colors border-amber-900/70 bg-slate-950/65"
      >
        <div
          data-stock-zone
          className="relative z-10 flex-shrink-0 text-center"
        >
          <CardView
            card={{
              id: "deck",
              isJoker: false,
              rank: "A",
              suit: "spades",
              pack: 1,
            }}
            faceDown
            small
            disabled={
              !(
                mine &&
                !disabled &&
                game.turnPhase === "must_draw" &&
                actions?.canDraw
              )
            }
            onClick={
              mine &&
              !disabled &&
              game.turnPhase === "must_draw" &&
              actions?.canDraw
                ? () => void act({ type: "draw" })
                : undefined
            }
          />
          <div className="text-[9px] text-white/60 mt-0.5">
            Pioche · {game.deckCount}
          </div>
        </div>
        <DiscardSpread
          cards={game.discardPile.map(
            (c, i) =>
              c ?? {
                id: `hidden-${i}`,
                isJoker: false,
                rank: "A",
                suit: "spades",
                pack: 1,
              },
          )}
          faceDown={game.lastDiscard?.kind === "RS"}
          eventId={game.lastDiscard?.id}
          canChop={
            mine &&
            !disabled &&
            game.turnPhase === "must_draw" &&
            !!actions?.canChop
          }
          onChop={() => void act({ type: "chop" })}
          onInspect={() => setInspect(true)}
          closed={game.config.defausseVisible === false}
        />
        {/* Same rule as the local screen: a returned carré is visible at once. */}
        <BasePile cards={game.baseCards ?? []} onInspect={() => setBaseInspect(true)} />
      </div>
      {(game.phase === "playing" || game.phase === "round_end") && (!spectator || watching) && (
        <section
          aria-label={`Zone de ${viewer.name}`}
          data-player-zone={viewer.id}
          data-local-hand-panel
          data-seat="south"
          className="game-hand-panel bg-slate-800 border-t-2 border-amber-900/40"
        >
          <div className="hand-controls">
          {game.phase === "playing" && !mine && (
            <div className="text-center py-1 bg-slate-900/50 border-b border-slate-700/50">
              <span className="text-amber-400 font-bold text-sm card-pulse">
                ⏳ {currentName} joue…
              </span>
            </div>
          )}
          </div>
          {/* 1.4.0 bottom row, identical to the local screen: CHOP and contextual
              actions on the left of the hand, PIOCHER / DÉFAUSSER on the right. */}
          <div className="hand-row" style={{ "--hand-cards": cards.length } as CSSProperties}>
          <div data-actions-left className="hand-actions flex flex-wrap gap-1.5 p-1.5 items-center">
            {mine && game.turnPhase === "must_draw" && actions?.canChop && (
              <button
                onClick={() => void act({ type: "chop" })}
                className="btn-primary min-h-10 text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0 bg-gradient-to-r from-purple-600 to-purple-800"
              >
                ✋ CHOP
              </button>
            )}
            {mine && game.turnPhase === "must_draw" && !actions?.canChop && !!game.config.derniereCarte && game.localHand.length === 1 && (
              <button
                data-chop-blocked
                disabled
                title={DERNIERE_CARTE_REASON}
                className="btn-secondary min-h-10 text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0 opacity-60"
              >
                ✋ CHOP · {DERNIERE_CARTE_REASON}
              </button>
            )}
            {mine && game.turnPhase === "playing" && (
              <>
                {multiPlacements && (
                  <button
                    onClick={() => void placeAll()}
                    data-place-all-combinations
                    className="btn-primary text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0"
                  >
                    🃏 Poser les combinaisons ({multiPlacements.length})
                  </button>
                )}
                {detectedType && !multiPlacements && (
                  <button
                    onClick={() =>
                      void act({
                        type: "place",
                        kind: detectedType,
                        cardIds: selectedIds,
                        jokerPlacement: pendingJokerPlacement ?? undefined,
                      })
                    }
                    className="btn-primary text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0"
                  >
                    🃏 Poser{" "}
                    {getCombinationClassLabel({
                      id: "preview",
                      type: detectedType,
                      cards: selection,
                      ownerId: viewer.id,
                    })}
                    {pendingJokerPlacement
                      ? ` (Joker→${jokerPlacementLabel(pendingJokerPlacement)})`
                      : ""}
                  </button>
                )}
                {longestRecovery && (
                  <button
                    onClick={() =>
                      void act({
                        type: "recover",
                        comboId: longestRecovery.combinationId,
                        cardIds: longestRecovery.replacementCardIds,
                      })
                    }
                    className="btn-primary text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0"
                  >
                    Récupérer le Joker
                  </button>
                )}
                {(game.myDraft.length > 0 || !!game.canUndoOpening) && (
                  <button
                    onClick={() => void act({ type: "takeBack" })}
                    className="btn-secondary text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0"
                  >
                    ↩️ Reprendre
                  </button>
                )}
                {selection.length === 1 &&
                  showRjButton({
                    opened: viewer.status === "opened",
                    hasDraft: game.myDraft.length > 0,
                    handCount: game.localHand.length,
                    selectedIsJoker: selection[0].isJoker,
                  }) && (
                  <button
                    onClick={() => discardCard(selection[0].id, false)}
                    className="btn-danger text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0 bg-gradient-to-r from-purple-600 to-purple-800"
                  >
                    🃏 RJ
                  </button>
                )}
                {canLockSelection(selectedIds, locks, selectionPlacements?.length ?? 0) && (
                  <button
                    onClick={() =>
                      setView((v) => ({
                        ...v,
                        locks: [
                          ...locks.filter(
                            (l) => !l.some((id) => selectedIds.includes(id)),
                          ),
                          selectedIds,
                        ],
                      }))
                    }
                    className="text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0 rounded-lg font-bold bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-900"
                  >
                    🔒 Verrouiller la sélection ({selection.length})
                  </button>
                )}
                {selection.length > 0 && (
                  <button
                    onClick={() => setSelected([])}
                    className="btn-secondary text-xs px-2 py-1.5 flex-shrink-0"
                  >
                    ✕
                  </button>
                )}
              </>
            )}
            {!spectator && carreIds.length > 0 && (
              <button
                onClick={() => void act({ type: "returnCarre", comboId: carreIds[0] })}
                disabled={disabled}
                data-return-carre-bar
                className="text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0 rounded-lg font-bold bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-900"
              >
                📦 Rentrer le carré dans la base
              </button>
            )}
          </div>
          <PlayerHand
            cards={cards}
            selectedCards={selectedIds}
            groups={detectHandGroupsWithJokers(cards)}
            onSort={sortOnce}
            sortLocked={sortLocked}
            onToggleSortLock={() => {
              sortOnce();
              toggleSortLock();
            }}
            malus={game.phase === "playing" ? game.myChopMalus : 0}
            onSelectCard={(id) =>
              setSelected((s) =>
                s.includes(id) ? s.filter((i) => i !== id) : [...s, id],
              )
            }
            onSelectGroup={(ids, locked) =>
              setSelected((previous) => {
                const allSelected = ids.every((id) => previous.includes(id));
                if (allSelected) return previous.filter((id) => !ids.includes(id));
                // A locked combination is additive: several frozen blocks at once.
                if (locked)
                  return [...previous.filter((id) => !ids.includes(id)), ...ids];
                return ids;
              })
            }
            onAddToLockedSet={(cardId, setIds) => {
              const merged = cards
                .map((card) => card.id)
                .filter((id) => id === cardId || setIds.includes(id));
              if (merged.length < 3) return;
              setView((v) => ({
                ...v,
                locks: [
                  ...v.locks
                    .filter((lock) => !lock.some((id) => merged.includes(id)))
                    .filter((lock) => lock.length >= MIN_LOCK_SIZE),
                  merged,
                ],
              }));
              // The selected block keeps the new card; otherwise selection is kept.
              setSelected((previous) =>
                setIds.every((id) => previous.includes(id)) &&
                !previous.includes(cardId)
                  ? [...previous, cardId]
                  : previous,
              );
            }}
            lockedSetForCard={(id) => locks.find((l) => l.includes(id)) ?? null}
            onUnlockSet={(id) =>
              setView((v) => ({
                ...v,
                locks: locks.filter((l) => !l.includes(id)),
              }))
            }
            onLockGroup={(ids) => {
              if (ids.length < MIN_LOCK_SIZE) return;
              setView((v) => ({
                ...v,
                locks: [
                  ...locks
                    .filter((l) => !l.some((id) => ids.includes(id)))
                    .filter((l) => l.length >= MIN_LOCK_SIZE),
                  ids,
                ],
              }));
            }}
            onReorder={(block, to) =>
              setView((v) => ({
                ...v,
                order: moveBlock(cards.map((c) => c.id), block, to),
              }))
            }
            onTouchDrop={(cardId, x, y) => {
              if (!canPlay || locks.some((l) => l.includes(cardId)))
                return false;
              const target = document.elementFromPoint(x, y);
              const comboId = target?.closest<HTMLElement>(
                "[data-online-combo]",
              )?.dataset.onlineCombo;
              const combo = [...game.tableCombinations, ...game.myDraft].find(
                (c) => c.id === comboId,
              );
              if (combo) {
                add(cardId, combo);
                return true;
              }
              if (target?.closest("[data-discard-hub],[data-online-discard]")) {
                void act({ type: "discard", cardId });
                return true;
              }
              return false;
            }}
          />
          <div data-actions-right className="hand-actions-right flex items-center gap-1.5 p-1.5">
            {mainAction === "draw" && (
              <button
                onClick={() => void act({ type: "draw" })}
                disabled={!actions?.canDraw}
                className="btn-primary min-h-10 text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                📥 Piocher
              </button>
            )}
            {mainAction === "cancelChop" && (
              <button
                onClick={() => void act({ type: "cancelChop" })}
                className="btn-secondary min-h-10 text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0"
              >
                ↩️ Annuler CHOP
              </button>
            )}
            {mainAction === "discard" && (
              <button
                onClick={() =>
                  selection.length === 1 &&
                  discardCard(selection[0].id, !selection[0].isJoker)
                }
                disabled={selection.length !== 1}
                className="btn-danger min-h-10 text-xs px-3 py-1.5 whitespace-nowrap flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {selection.length === 1
                  ? discardButtonLabel({
                      handCount: game.localHand.length,
                      selectedIsJoker: selection[0].isJoker,
                    })
                  : "🗑️ Défausser"}
              </button>
            )}
          </div>
          </div>
        </section>
      )}
      {baseInspect && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setBaseInspect(false)}
        >
          <div
            className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl bg-slate-800 p-4"
            onClick={(e) => e.stopPropagation()}
            data-base-modal
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-amber-400">
                Base — carrés rentrés ({game.baseCards?.length ?? 0})
              </h2>
              <button
                className="text-lg font-bold text-slate-400"
                onClick={() => setBaseInspect(false)}
              >
                ✕
              </button>
            </div>
            <div className="flex flex-wrap gap-3">
              {Array.from(
                { length: Math.ceil((game.baseCards?.length ?? 0) / 4) },
                (_, squareIndex) => (
                  <div key={squareIndex} className="flex gap-1" data-base-square>
                    {(game.baseCards ?? [])
                      .slice(squareIndex * 4, squareIndex * 4 + 4)
                      .map((c) => (
                        <CardView key={c.id} card={c} small />
                      ))}
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      )}
      {(zoom || inspect || report || joker) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            report
              ? "Signaler une faute"
              : joker
                ? "Choisir la valeur du Joker"
                : "Cartes publiques"
          }
          className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-5"
        >
          <div className="bg-slate-800 rounded-xl p-5 max-h-[85vh] max-w-full overflow-auto">
            <button
              className="btn-secondary mb-3"
              onClick={() => {
                setZoom(null);
                setInspect(false);
                setReport("");
                setJoker(null);
              }}
            >
              Fermer
            </button>
            {zoom && (
              <div className="flex gap-4 flex-wrap">
                {zoom.length ? (
                  zoom.map((c) => comboView(c, true))
                ) : (
                  <p>Aucune combinaison publique.</p>
                )}
              </div>
            )}
            {inspect && (
              <div className="flex flex-wrap gap-2">
                {game.discardPile.map((c, i) => (
                  <CardView
                    key={c?.id ?? i}
                    card={
                      c ?? {
                        id: "back",
                        isJoker: false,
                        rank: "A",
                        suit: "spades",
                        pack: 1,
                      }
                    }
                    small
                    faceDown={!c}
                  />
                ))}
              </div>
            )}
            {report && (
              <div>
                {voice && !game.players.find((p) => p.id === report)?.isAI && (
                  <PlayerVoiceToggle
                    key={report}
                    mesh={voice}
                    playerId={report}
                    name={game.players.find((p) => p.id === report)?.name ?? ""}
                  />
                )}
                <h2>
                  Signaler {game.players.find((p) => p.id === report)?.name}
                </h2>
                <select
                  className="bg-slate-950 p-2"
                  value={fault}
                  onChange={(e) => setFault(e.target.value as FaultType)}
                >
                  {REPORTABLE_FAULTS.map((f) => (
                    <option key={f.type} value={f.type}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <button
                  disabled={disabled || (game.phase !== "playing" && game.phase !== "round_end")}
                  onClick={() => {
                    void act({ type: "report", accusedId: report, fault });
                    setReport("");
                  }}
                >
                  Confirmer le signalement
                </button>
                {room.faultDecision === "vote" && <p className="mt-2 text-xs text-slate-400">La table votera Oui ou Non.</p>}
              </div>
            )}
            {joker && (
              <div>
                <h2>Choisir la valeur du Joker</h2>
                {getJokerExtensionChoices(joker.combo, joker.card).map(
                  (choice) => (
                    <button
                      className="btn-primary m-2"
                      disabled={disabled || !choice.valid}
                      key={choice.side}
                      onClick={() => {
                        void act({
                          type: "add",
                          cardId: joker.card.id,
                          comboId: joker.combo.id,
                          side: choice.side,
                        });
                        setJoker(null);
                      }}
                    >
                      {choice.rank ?? "—"}
                      {choice.suit ? SUIT_SYMBOLS[choice.suit] : ""} ·{" "}
                      {choice.side === "higher" ? "Supérieur" : "Inférieur"}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
