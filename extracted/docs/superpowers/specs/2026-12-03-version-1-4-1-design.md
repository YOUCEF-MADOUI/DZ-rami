# DZ-rami 1.4.1: clear action buttons, info button, voice toggle, every screen size

Validated by the owner on 2026-12-03 ("Yes, approve").

## Why

Players on the APK get stuck: the action bar under the table scrolls
sideways and the button they need (Annuler CHOP, Défausser…) is off-screen.
Long help texts take the space of the buttons. The landscape layout is
broken on some phones. On PC, CHOP and Piocher are at the far edges of the
screen. Holding a button to talk is awkward while playing.

## Hard constraint

**Visual only. No game rule changes.** The same actions with the same
conditions; only their place and their label change. `npm run check:rules`
stays green (rule files and `OnlineService.command` unchanged since cb66bcf).

## Design

1. **One main button per context, nothing hidden**
   - Right slot, always visible, always at the same place:
     - before drawing: **📥 Piocher**;
     - after a CHOP, while no card is selected: **↩️ Annuler CHOP**,
       in place of Défausser;
     - as soon as a card is selected: **🗑️ Défausser** (enabled with
       exactly one card, as today).
   - Left slot: **✋ CHOP** before drawing; during the turn, the play
     actions of the moment (Poser…, Valider l'ouverture, Récupérer le
     Joker, Rentrer le carré, Verrouiller), then the small ones (Reprendre,
     RJ, ✕) as compact buttons.
   - The action zone wraps onto a new line instead of scrolling. Never a
     horizontal scrollbar.
   - "Annuler CHOP" is no longer shown in the left slot.
2. **ⓘ info button** in the top bar
   - Holds every help text that used to sit in the action bar:
     "CHOP : vous devez ouvrir ou annuler", "La carte CHOP doit être jouée
     dans une combinaison", "CHOP obligatoire", the opening status,
     "Invalide", "Cliquez sur un nom adverse pour le signaler".
   - The situation of the moment comes first, then general tips (sorting,
     locking, dragging a card onto the table, the magnifier, voice).
   - The ⓘ pulses when a new situation message appears, until opened.
   - Online: the connection lines ("Connecté", "Session vérifiée…",
     "Connecté en temps réel.") shrink to one "● En ligne" dot during a
     game; the details go in ⓘ. Command errors ("Action refusée…") show
     as a message that disappears after 4 s. Connection problems
     (disconnected, reconnect button) stay visible.
3. **Voice: toggle, in the top bar**
   - Top bar: `[← Menu] [📊] [SUITE n] [ⓘ] [🎤] [🚪 Quitter]`.
   - One tap: 🎤 becomes 🔴 and the mic stays open. Another tap: off.
   - The mic turns off by itself when leaving the table or when the app
     goes to the background.
   - 🔊/🔇 (mute the others) stays next to the magnifier, with the
     "Voix indisponible avec …" notices.
   - On narrow portrait screens Menu and Quitter show only their icon so
     the bar fits on one line.
4. **Magnifier**: the enlarged view shows only the table combinations and
   the hand. The discard is hidden while it is open.
5. **PC and tablets**: CHOP and Piocher sit next to the hand, centred,
   not at the two edges of the screen.
6. **Every screen size**: fix the landscape overflow (right column cut,
   hand cut, display cutout). Check solo and online at:
   - phones portrait 360×640, 390×844, 412×915;
   - phones landscape 640×360, 740×360, 844×390, 915×412;
   - tablets 768×1024, 1024×768, 800×1280, 1280×800;
   - PC 1366×768, 1920×1080.
   No button may be outside the screen and the action bar may not scroll.

## Release

APK 1.4.1, versionCode 7; 1.4.0 phones update automatically.

## Approaches considered

- **Chosen: a fixed main slot + wrapping secondary zone.** Predictable: the
  player always finds the turn-ending button at the same place.
- A single "smart" button doing everything: loses actions when several are
  possible at once (open + lock + take back).
- A "⋯ More" menu for extra actions: hides actions again, which is the
  problem being fixed.

## Left to the builder

Exact icons and spacing, the tips text, the pulse animation, how the
landscape overflow is fixed once its cause is found.
