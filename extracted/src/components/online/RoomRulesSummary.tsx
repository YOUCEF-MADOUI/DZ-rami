/** The rules of a table, in short (lobby and invitation dialog). */
import type { GameConfig } from "@/game/core/types";
import { chopMalus, MODE_LABEL } from "@/game/core/variants";

export default function RoomRulesSummary({ config, faultDecision }: { config: GameConfig; faultDecision?: "game" | "vote" }) {
  return (
    <div
      className="bg-slate-800 rounded-lg p-3 text-sm text-slate-300"
      data-room-rules-summary
    >
      <ul className="space-y-1">
        <li>
          Mode :{" "}
          {config.variant === "teams"
            ? "2 contre 2"
            : "Rami classique"}{" "}
          · {config.playerCount} joueurs
          {config.mode && <> · {MODE_LABEL[config.mode]}</>}
        </li>
        <li>
          CHOP obligatoire :{" "}
          {config.chopObligatoire ? "oui" : "non"}
        </li>
        <li>
          CHOP uniquement pour ouverture :{" "}
          {config.chopSeulementOuverture ? "oui" : "non"}
        </li>
        <li>
          Carte CHOP obligatoire à jouer :{" "}
          {config.chopCarteObligatoireAJouer ? "oui" : "non"}
        </li>
        <li>
          Tierce obligatoire :{" "}
          {config.tierceObligatoire ? "oui" : "non"}
        </li>
        <li>
          Carré retiré par :{" "}
          {config.carreResponsable === "detenteur"
            ? "le détenteur"
            : "le compléteur"}
        </li>
        <li>
          Malus CHOP ouverture : {chopMalus(config, false) || "désactivé"} ·
          joueur ouvert :{" "}
          {chopMalus(config, true) || "désactivé"}
        </li>
        <li>
          RS {config.rsScorePerCard}/carte · RJ{" "}
          {config.rjScorePerCard}/carte · non ouvert RS{" "}
          {config.rsNonOpenedPenalty} / RJ{" "}
          {config.rjNonOpenedPenalty}
        </li>
        <li>
          Pénalités : standard {config.faultePenalty} · Joker{" "}
          {config.faulteJokerPenalty} · défausse jouable{" "}
          {config.playableDiscardPenalty} · carré non récupéré{" "}
          {config.carreNotRecoveredPenalty}
        </li>
        {faultDecision && (
          <li data-fault-decision>Fautes signalées : {faultDecision === "vote" ? "décidées par vote" : "vérifiées par le jeu"}</li>
        )}
        <li data-discard-rule>Cartes de la défausse : {config.defausseVisible === false ? "seule la dernière est visible" : "toutes visibles"}</li>
        <li>
          Cycles max : {config.maxCycles} · limite de points :{" "}
          {config.targetScore ?? 0}
        </li>
      </ul>
    </div>
  );
}
