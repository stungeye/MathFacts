# MathSprout rewrite: working notes

Spec: `REWRITE_SPEC.md` (v3). Reasons behind the rules: `IMPROVEMENT_PLAN.md`.

## Status
- [x] Git initialised; original file committed as "Original Gemini version".
- [x] **M1** engine section + `tests/engine.test.mjs` (run `node tests/engine.test.mjs`, Node 24 here).
- [x] **M2** UI controller, state machine, views.
- [x] **M3** hint visuals (dots with a gap where the colour changes; area bar), aria-live, aria-pressed, labels, zoomable viewport.
- [x] **M4** manual browser checks (spec section 15): all 11 pass at 375×667, 390×844 and 360 px. See "M4 results".

## Decisions
- `CONFIG` sits between `/* CONFIG:BEGIN */ … /* CONFIG:END */` so the test can load it along with the
  engine block. The test runs both in a `node:vm` context where `Math.random` and `Date.now` throw,
  and also greps the engine text for DOM/storage/clock use.
- Engine functions **mutate** the state they're given (`apply*`, `rollToday`; `selectNextFact` calls
  `rollToday`). They copy the fact object before changing it, so `getFact()` results held by the UI
  aren't changed underneath it.
- `migrate()` does not roll `today`; the persistence layer calls `rollToday()` after loading.
  This keeps "v3 in → same v3 out" exact.
- v2 saves held a placeholder for every fact the old UI looked at. `migrate()` drops the untouched
  ones (box 0, sprint box 0, no attempts), per "only store facts that have been touched".
- Fact keys must be canonical (`7x8`, not `07x8`) to avoid two keys for one fact.
- The commutative boost runs on `promoted`, `mastered` and `known` (any box increase), only for a
  partner sitting in box 1.
- Hint visual groups use `from` inclusive / `to` exclusive, 0-based, along `axis`. ×2/×3/×4/×5/×9
  emit one group per row/column of the small factor; split strategies emit two groups.
- `selectNextSprintFact` returns `null` when nothing is unlocked; the UI checks `sprintUnlocked` first.
- UI: `ui.phase` + `ui.idleCard` (gate | locked | done) decide which card shows. `renderPractice()`
  redraws everything from `ui` + `state`, so resuming after a tab switch is just a render.
- Sprint "⚡ Sprint Fact" from the map queues the fact (`ui.forced`) behind the Start gate, so the
  timer still never starts without a tap.
- Reset stays on the Modes screen and shows "Progress reset" (no question is loaded from Settings).
- Loading a v2 save writes a copy to `mathsprout_backup_<ms>` before upgrading (extra safety, not in spec).
- `.claude/launch.json` serves the folder with `python -m http.server 8765` for manual checks.

## M4 results (2026-11-28, in-app browser, `python -m http.server`)
Checks were driven by script in the page (key events, `visibilitychange` with a stubbed
`document.visibilityState`) rather than by hand, so real touch input on a phone is still worth a try.
1. Sprint answer → Mastery Map → wait: no `sprintBox` or streak change. ✓
2. Sprint → Modes, slider + Easy, wait, return: no demotions, gate shows. ✓
3. Reload in Sprint: gate, no timer frame. ✓
4. Sprint question, page hidden 5 s: no timeout, gate on return, nothing recorded. ✓
5. Learn answer, then Sprint → Learn quickly: question doesn't change again. ✓
6. Learn miss waits; wrong value + Enter clears; right value advances; second miss opens the hint. ✓
7. Hints 9×9, 10×10, 7×9, 4×6, 6×8, 12×7 (area), 13×14 (area): full visual, no product in text. ✓
   Worst case (10×10 hint + banner at 375×667): card grows, page scrolls to the numpad.
8. Played Learn to the done card (34 answers), reloaded with `?debugDays=1`: the 16 box-3 facts came
   first and each turned Mastered. ✓
9. Real v2 save made by running the original file: all 81 facts' boxes, sprint boxes, attempts match;
   box ≥ 3 due now; 35 touched facts stored; backup copy written. ✓
10. Hard N=25 at 360 px: scrolled to 20×20, header row and column stay visible. ✓
11. Sound off survives reload. ✓

Fix from M4: at 360 px the header overflowed by ~12 px (pre-existing) and clipped the sound button;
header and streak pill padding now shrink below 375 px only.

## Left for the owner
- Offline use (spec section 16): still needs the Tailwind Play CDN and Google Fonts.
