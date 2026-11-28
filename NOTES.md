# MathSprout rewrite: working notes

Spec: `REWRITE_SPEC.md` (v3). Reasons behind the rules: `IMPROVEMENT_PLAN.md`.

## Status
- [x] Git initialised; original file committed as "Original Gemini version".
- [x] **M1** engine section + `tests/engine.test.mjs` (run `node tests/engine.test.mjs`, Node 24 here).
- [x] **M2** UI controller, state machine, views.
- [x] **M3** hint visuals (dots with a gap where the colour changes; area bar), aria-live, aria-pressed, labels, zoomable viewport.
- [ ] **M4** manual browser checks (spec section 15).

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
