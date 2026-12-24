#!/usr/bin/env node
/**
 * Guard: the game rules must not change by accident.
 * Fails if any rule file differs from the base commit, or if the online
 * rules (OnlineService.command, applyCommand and tick, where the commands
 * and the robot / absent-player steps really live) changed in server.ts.
 *
 * Base: 20b0b8d, 1.8.6, last rule change: the table may change the scores of the last round
 * (RS / RJ, fault 100 / 200, steps of 10) by a unanimous vote; the discard can be hidden
 * except its last card.
 * Before: d91ac86, 1.8.5: everything laid from the hand during the opening turn
 * counts in the opening (a returned carré too); the CHOP malus of an opened player is due only
 * when the chopped card is played on a combination already on the table.
 * Before: 42aabc3, 1.8.4: a confirmed fault costs only its author (100 / 200),
 * everybody else scores 0 and nobody gets an RS.
 * Before: 3284edc, 1.8.3: in 2v2 a fault costs its team 100 / 200 once,
 * without any CHOP malus; a reported fault can be decided by a vote of the table;
 * a spectator may see the hand of a player who agrees; closing an old table no
 * longer releases players who are at another one.
 * Before: a27dca4, 1.8.2: whoever goes out (RS / RJ; the whole team
 * in 2v2) keeps no CHOP malus; the opening CHOP malus can be switched off.
 * Before: 366dc80, 1.8.1: a card of the same value and suit
 * (or any Joker) stands for the chopped card / recovered Joker; playable
 * discard reported before the next draw, other faults until the next round;
 * carré returned at any moment and from the opening; « Reprendre » undoes a
 * validated opening until the discard; idle tables closed after 1 hour.
 * Before: f14328f, 1.7.0: opening validated at the discard
 * (no button), insufficient opening accepted in multiplayer and reportable on
 * the opening turn only, playing on the table (add, recover a Joker) opens with
 * the draft, Joker groups
 * proposed for locking, online round counting (stats). Before: a16f402 (1.6.0).
 * Any later change must be deliberate and move this base again.
 *
 *   npm run check:rules
 *   npm run check:rules -- <base>
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const base = process.argv[2] || "20b0b8d";
const RULE_FILES = [
  "src/game/core/engine.ts",
  "src/game/core/validation.ts",
  "src/game/core/team-rules.ts",
  "src/game/core/round-correction.ts",
  "src/game/core/hand-groups.ts",
  "src/game/core/selection-groups.ts",
  "src/game/core/deck.ts",
  "src/game/core/types.ts",
  "src/game/core/variants.ts",
  "src/game/ai",
];

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const changed = git("diff", "--name-only", base, "--", ...RULE_FILES)
  .split("\n")
  .map((line) => line.trim())
  .filter(Boolean);

/** Text of a method (`command(`, `private applyCommand(`) up to the next method at the same indentation. */
function method(source, head) {
  const lines = source.replace(/\r/g, "").split("\n");
  const start = lines.findIndex((line) => head.test(line));
  if (start < 0) return "";
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {2}[a-zA-Z_][\w]*\s*\(/.test(lines[i]) || /^ {2}(private|get|async) /.test(lines[i]) || /^}/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

const server = "src/game/online/server.ts";
const previous = git("show", `${base}:extracted/${server}`);
const source = readFileSync(server, "utf8");
for (const [name, head] of [["command", /^ {2}command\(/], ["applyCommand", /^ {2}private applyCommand\(/], ["tick", /^ {2}tick\(\)/]]) {
  const before = method(previous, head);
  const current = method(source, head);
  if (!before || before !== current) changed.push(`${server} (OnlineService.${name})`);
}

if (changed.length) {
  console.error(`✖ Règles du jeu modifiées depuis ${base} :`);
  for (const file of changed) console.error(`  - ${file}`);
  process.exit(1);
}
console.log(`✔ Règles du jeu intactes depuis ${base}.`);
