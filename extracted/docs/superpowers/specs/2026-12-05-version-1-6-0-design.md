# DZ-rami 1.6.0: game modes, new rules, seat choice, all-ready rounds, absent-player decision

Asked by the owner on 2026-12-05, refined over three exchanges ("dis moi ce
que tu as compris avant de modifier"), then approved ("oui").

## Why

- Players in Algeria play several house variants. **Rami blanc** (no
  threshold, open and go out in the same turn) and **rami serré** (high
  thresholds, strict CHOP) need different defaults; today every rule is set
  by hand and SUITE / VIERGE cannot be set at all.
- Two house rules are missing: **rami direct** and **dernière carte**.
- In the waiting room the creator is always South and the free seats are
  unnamed, so nobody can tell where a robot or a friend will sit (in 2 contre
  2 that decides the teams).
- Between rounds only the host can start the next one; the others wait.
- After a rami the other players lose their hand and cannot report a fault.
- When the absent-player countdown ends, a robot takes the seat on its own;
  the owner wants the table to decide (host, or unanimous vote).

## Constraints

- Free apart from the domain; nothing new on the server side but commands.
- **These are rule changes, made on purpose**: `src/game/core`, `src/game/ai`
  and the online commands change. `check:rules` will fail; at release its
  baseline moves to the 1.6.0 commit and every rule change is listed for the
  owner (as in 1.5.0).
- Old saves and old tables keep their behaviour: every new setting has a
  default equal to today's rules (SUITE/VIERGE "selon le nombre de joueurs",
  rami direct off, dernière carte off, no mode label).
- 1.5.x clients cannot press the new "Prêt" between rounds: the protocol
  version goes up so they are sent to the update screen (existing
  UpdateGate), never left stuck at a table.
- Solo and online share the same rules code and the same rules form.

## Approaches considered

1. **Mode = preset that fills the existing settings (chosen).** The mode is
   a label plus a list of default values; after choosing it every setting
   stays editable, except rami direct, which rami blanc forces on. One engine,
   one form, old configs untouched.
2. Mode = hard-coded rule set (settings hidden per mode). Simpler screen, but
   the owner explicitly wants the options still adjustable.
3. Separate engines per variant. Rejected: duplicates the rules and the AI.

## Design

### 1. New settings (GameConfig, solo and online, 2 contre 2 included)

| Setting | Values | Default (old configs) |
|---|---|---|
| `mode` | `"blanc"` · `"serre"` · `"serre-chop"` · absent | absent (no label) |
| SUITE de la première ouverture | a number 0–300, or "selon le nombre de joueurs" | selon joueurs |
| VIERGE | a number 0–300, or "selon le nombre de joueurs" | selon joueurs |
| Rami direct | on / off | off |
| Dernière carte | on / off | off |

"Selon le nombre de joueurs" = today's 111 / 101 / 91 / 71 (2 / 3 / 4 / 5).

**SUITE**: starts at the setting. When it starts at **0 it stays 0 for the
whole round** (owner: "reste à 0"). Otherwise it rises as today: total of
the last opening + 1.

**VIERGE**: the natural-points threshold of an opening, now from the setting.
In 2 contre 2 the existing waiver (a partner already opened → no threshold)
still applies.

**Rami direct**: a player who opens must put down all his cards in the same
turn (go out: last card discarded = RS, or the existing RJ). Ending the turn
with an opening and cards left is refused with a clear message; the player
uses the existing "Annuler" to take his cards back. Opening and going out
in one turn is the only way to open.

**Dernière carte**: a player with a single card in hand cannot take the
discard of the previous player (CHOP); he must draw from the stock. The
CHOP control is disabled with a short reason.

### 2. The three modes (presets)

| Setting | Rami blanc | Rami serré | Rami serré CHOP obligatoire |
|---|---|---|---|
| CHOP obligatoire | off | off | **on** |
| Malus CHOP ouverture | 0 | 50 | 50 |
| Malus CHOP joueur ouvert | off | off | off |
| CHOP uniquement pour ouverture | off | on | on |
| Carte CHOP obligatoire à jouer ce tour | off | on | on |
| Tierce obligatoire à l'ouverture | on | on | on |
| SUITE première ouverture | 0 | selon joueurs | selon joueurs |
| VIERGE | 0 | selon joueurs | selon joueurs |
| Rami direct | **on, forced** | off | off |
| Dernière carte | off | on | on |

- Choosing a mode overwrites these settings with the preset; the others
  (penalties, scores, cycles, carré, target score) are not touched.
- Every setting stays editable afterwards, **except rami direct in rami
  blanc** (locked on, reason shown). The server enforces it too.
- Where: the online create form (mode first, default **Rami serré** — my
  call) and the solo settings screen (same selector above the rules).
- The waiting room "Règles de la table" shows the mode name and the new
  rules.
- **2 contre 2**: the modes apply. Today 2 contre 2 forces CHOP obligatoire
  off and both CHOP malus to 0 (`normalizeVariantConfig`); that forcing is
  removed for the CHOP settings (owner: "oui s'applique aussi"). Team scoring
  (RS/RJ per card and non-opened penalties) stays as it is.

### 3. AI

Robots (solo and online) follow the new rules:
- SUITE / VIERGE from the settings (already read through the engine's
  opening requirements).
- Rami direct: a robot opens only when the opening lets it go out this turn;
  otherwise it keeps drawing and discarding.
- Dernière carte: a robot with one card never takes the discard.

### 4. Waiting room (online)

- Every seat row shows its **seat name** (Sud, Nord, Est, Ouest, Nord-Est,
  Nord-Ouest), and in 2 contre 2 its team.
- **2 contre 2**: two columns, **left = Équipe 1 (Sud + Nord)**, **right =
  Équipe 2 (Est + Ouest)**. Waiting room only; the game table is unchanged
  (owner).
- **"M'asseoir ici"** on a free seat: any seated human moves there before the
  start (new command, revision-guarded, refused once started).
- **"+ Robot"** stays on the chosen seat (as in 1.5.0).
- **"Place aléatoire"** (host only, before the start, all modes including
  2 contre 2): shuffles the seats of everybody seated, humans and robots;
  the host stays host. Ready flags are kept.

### 5. Between rounds: everybody ready

- At round end each human sees **"Prêt pour la manche suivante"**. The next
  round starts by itself when every human is ready.
- Robots are ready at once. A player who left, or whose seat a robot plays
  after the absent decision, counts as ready (otherwise the table blocks).
- The bar shows who is still awaited ("En attente de : Karim, Amine").
- The host's "Manche suivante" button disappears (the host is one vote
  among others). Solo is unchanged.

### 6. After a rami

- At round end every player still sees **his own hand** (as it was when the
  round ended) and the table.
- **"Signaler"** stays available on the other players, with the same faults
  as during play, about their last completed turn. A valid report adds its
  penalty to the accused's score of the round that just ended (shown in the
  round result). It is allowed until the next round starts.

### 7. Absent player: replacement decided by the host or by vote

New table setting (online only), chosen at creation:
**"Remplacement d'un joueur absent : par l'hôte / par vote"**.

- When the countdown reaches zero nothing happens on its own any more. The
  turn waits, and the seat shows "⏳ absent".
- **Par l'hôte**: the host sees "Remplacer [nom]".
- **Par vote**: every human still at the table (not the absent one, not
  robots, not players who left) sees "Voter pour remplacer [nom]"; the
  replacement happens when **all** of them voted yes. The bar shows the
  count ("2 / 3 votes").
- Once decided, a **robot plays the seat** (stand-in, as in 1.5.0) and, when
  "remplacement par un spectateur" is on, the seat is offered to spectators
  at once ("Prendre le siège"), so **a spectator takes it if there is one,
  otherwise the robot keeps playing**.
- The absent player can still come back ("Reprendre ma place") after the
  decision; if he plays before the decision, the countdown and the votes
  reset.
- A player who left (explicit "Quitter") goes through the same decision
  when his countdown ends.
- Timer at 0 (off): no countdown, no decision, as today.
- Default for new tables: **par l'hôte** (my call). Tables created before
  1.6.0: par l'hôte.

### 8. Release

Version 1.6.0, versionCode 9. Docs (android.md, online-multiplayer.md,
team-mode.md) describe the modes and new rules. `check:rules` baseline moves
to the 1.6.0 commit with the rule changes listed for the owner.

## Details settled after the builder check (my calls, marked for the owner)

1. **Late reports.** The data a report is checked against already exists
   (`lastCompletedTurnActionsByPlayer`, kept in the state until the next
   round starts). A valid report at round end adds its penalty to the round
   result **and** the running total. If that total reaches the target score,
   the game ends when everybody is ready, instead of a new round starting.
2. **Rami direct** adds one condition only: the hand must be empty at the
   end of the opening turn. Everything else follows today's rules for an
   opening turn: thresholds (0 in rami blanc), tierce, what may be laid on
   the table that turn, and RS or RJ to go out.
3. **CHOP rules are unchanged.** A CHOP taken to open must still meet
   "carte CHOP à jouer ce tour" (put in a combination, not discarded). In
   rami blanc the CHOP obligations are simply off.
4. **Seats.**
   - "M'asseoir ici" works only on a free seat (never on a robot's), and
     the ready flag is kept.
   - In 2 contre 2 any free seat may be taken, so a player can change team.
   - "Place aléatoire" runs before the start, when the player ids
     (`player-<seat>`) don't exist yet. It may move the host, who stays host.
5. **Vote electorate.**
   - The electorate is computed live: humans present at the table, minus
     the absent player, players who left, and seats a robot already plays.
   - A vote from someone who leaves the electorate is dropped.
   - When only one human remains, he decides alone.
   - **Par l'hôte, when the absent player is the host**: the decision goes
     to the vote of the others.
6. **Absence between rounds.** The absent countdown also runs during the
   ready phase, for every human who is not ready. At zero, the same
   decision (host or vote) follows. Once the seat is replaced, it counts as
   ready and a robot plays it from the next round.
7. **Protocol bump.**
   - New room fields are optional, with the defaults above, so stored
     rooms need no migration.
   - Old clients are turned away at the protocol handshake (`hello`), which
     covers both joining and reconnecting. They then see the update screen.
8. **Solo modes.**
   - Choosing a mode writes the preset into the saved solo settings.
   - Editing a field afterwards changes the label to "Personnalisé" (the
     mode field is dropped). The same applies online at creation.
9. **Old 2 contre 2 games.** Saved and stored configs were already
   normalised when written, so they keep their CHOP values. Removing the
   forcing only affects new configs; no versioned path is needed.

## Non-goals

- No new variant engine, no change to penalties or scoring values.
- No change to the game-table layout (only the waiting room is regrouped).
- No vote for anything else than the absent-player replacement.

## Left to the builder

- Exact field names and the shape of "selon le nombre de joueurs" in
  GameConfig (e.g. an optional number, absent = by player count).
- Where the round-end hand is kept for the viewer (view model) and how the
  late report is added to the round result.
- Wording of messages and buttons, in the style of the existing French UI.
