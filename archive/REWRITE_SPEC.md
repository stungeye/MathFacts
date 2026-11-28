# MathSprout: Rewrite Spec (v3)

This is the build spec for rewriting the MathSprout engine in **one session**. It replaces the
Gemini-era architecture brief and turns the review findings in `IMPROVEMENT_PLAN.md` into
requirements. That file explains *why* each rule exists, so read it if a rule seems odd. This file
says *what* to build.

---

## 0. How to run this session

1. `git init` in this folder and commit the current `index.html` unchanged ("Original Gemini version").
2. Keep a short `NOTES.md` with decisions made and what's done or left. Update it at each milestone
   below, so a later session can pick up if this one runs long.
3. Milestones, each committed separately:
   - **M1:** the engine section plus `tests/engine.test.mjs`, all tests passing (sections 3–7, 10).
   - **M2:** the UI controller, state machine and views wired to the engine (sections 8–9, 11–12).
   - **M3:** hints and visuals (section 7 rendering), then accessibility (section 13).
   - **M4:** the manual browser checks (section 15). Fix anything they turn up.
4. Don't change the visual design except where this spec says to.

## 1. Product summary

MathSprout is a single-file, mobile-first web app that teaches multiplication facts to children
(about 7–10 years old) using spaced retrieval practice. It has two tiers:
- **Learn** (untimed): builds accuracy and strategies. A fact counts as **Mastered** only after the
  child recalls it correctly on a *later day*, not in the same sitting.
- **⚡ Sprint** (3.5 s per fact): builds instant recall, using only facts mastered in Learn.

The tone is calm and encouraging throughout: sky-blue corrections, no buzzers, no red shakes.
The copy should be readable by a 7-year-old: short sentences and plain words.

## 2. Constraints, and what to keep

- **One `index.html`, no build step.** Keep Tailwind via `cdn.tailwindcss.com` and the Google Fonts
  link as they are. (Making it work offline is a separate decision; see section 16.)
- **Keep from the current `index.html`:** the overall markup and look (dark slate theme,
  indigo/purple Learn accents, amber Sprint accents, emerald mastery), the header, numpad, bottom
  nav, the three views, the heatmap layout and colours, and the `SoundFX` class. Read the current
  file for the *look*. **Don't keep its JavaScript logic**: the engine, scheduler, transitions,
  hints and persistence are all replaced.
- Remove the dead `h-13` class from the numpad buttons. Their height comes from `py-3` plus the line height.
- **Script layout** (in this order):
  1. `CONFIG` constants (section 3).
  2. `/* ENGINE:BEGIN */` … `/* ENGINE:END */`: the pure engine. **No DOM, no `localStorage`, no
     `Date.now()`, no `Math.random()`.** The current time `now` (ms) and an `rng()` function are
     always passed in. This is what the Node tests load.
  3. Persistence: `localStorage` read/write. It calls the engine's `migrate()`.
  4. UI controller: the state machine (section 8), rendering, and event wiring.
- **Debug clock:** the URL parameter `?debugDays=N` adds N days to the app's clock (`appNow()`), for
  manual testing of spacing. It is never persisted.

## 3. Constants

```js
const HOUR = 3_600_000, DAY = 24 * HOUR;
const CONFIG = {
  STORAGE_KEY: 'mathsprout_srs_v2',   // keep the key so existing saves load
  SCHEMA_VERSION: 3,
  LEARN_TURN_INTERVALS: { 1: 2, 2: 6 },            // boxes 1–2: due after N Learn turns
  LEARN_TIME_INTERVALS_MS: {                        // boxes 3–5: due after wall-clock time
    3: 20 * HOUR,   // "check tomorrow" (20 h, so practising at the same time daily counts)
    4: 3 * DAY,
    5: 7 * DAY,
    REPEAT_5: 21 * DAY,                             // a correct answer while already in box 5
  },
  FAST_MS: 4500,              // first-attempt "already knows it" threshold
  MAX_WORKING_SET: 6,         // max facts in boxes 1–2 before new facts stop being introduced
  NEW_PER_DAY: 8,             // max not-yet-known new facts entering the working set per local day
  SPRINT_DURATION_MS: 3500,
  SPRINT_INTERVALS: [0, 2, 5, 12, 25, 50],          // sprint boxes 0–5, in Sprint turns
  SPRINT_MIN_POOL: 6,         // Learn-mastered facts needed before Sprint unlocks
  FEEDBACK_MS: { learnCorrect: 600, sprintCorrect: 450, sprintReveal: 2200 },
  N_MIN: 10, N_MAX: 25, N_DEFAULT: 12,
};
```

## 4. Data model (schema v3)

```jsonc
{
  "schemaVersion": 3,
  "tier": "learn",            // "learn" | "sprint"
  "mode": "easy",             // "easy" (1–9) | "hard" (1–customN)
  "customN": 12,              // 10–25
  "soundOn": true,
  "streak": 0,
  "learnTurn": 0,             // increments once per first-try Learn answer
  "sprintTurn": 0,            // increments once per Sprint answer or timeout
  "today": { "date": "2026-11-28", "newCount": 0, "answered": 0, "learned": 0 },
  "facts": {
    "7x8": {
      "box": 3,               // Learn box 0–5
      "dueTurn": 0,           // used when box is 1–2
      "dueAt": 1764400000000, // ms epoch, used when box is 3–5
      "sprintBox": 0,         // 0–5
      "sprintDueTurn": 0,
      "attempts": 4, "correct": 3,   // first-try Learn answers only
      "learnMs": 3100,        // moving average (α = 0.5) of correct Learn answer times
      "sprintMs": 0           // moving average of correct Sprint answer times
    }
  }
}
```

- `a × b` and `b × a` are **separate facts**, keyed `"axb"`.
- **Only store facts that have been touched.** `getFact()` returns a default object for unknown keys
  *without* inserting it. Only the `apply*` functions write.
- `today` is reset whenever its `date` doesn't match the current local date (`YYYY-MM-DD`). It is
  checked when the app loads and before every selection.

### `migrate(raw, now)` → state
- `raw` may be `null`, a v2 object, a v3 object or garbage. **It never throws.**
- **v2** (no `schemaVersion`):
  - `turnCounter` → `learnTurn`, and `sprintTurnCounter` → `sprintTurn`.
  - Per fact: keep `box`, `sprintBox`, `sprintDueTurn`, `attempts` and `correct`.
  - `avgMs` → `learnMs`, and `sprintMs = 0`.
  - Facts at box ≥ 3 get `dueAt = now` (due now). Facts at box 1–2 keep `dueTurn`.
  - **No existing progress is lowered.**
- **Validation:**
  - `tier` and `mode` must be one of their allowed values.
  - `customN` is clamped to 10–25.
  - Keep only fact keys matching `/^\d{1,2}x\d{1,2}$/` with both factors in 1–25.
  - Fields that aren't finite numbers are replaced with defaults. Boxes are clamped to 0–5.
- The persistence layer (not the engine) handles JSON parse failures: copy the raw string to
  `mathsprout_backup_<ms>` and start with an empty state.

## 5. Learn tier rules

### 5.1 Due rules
| Box | Due when |
|-----|----------|
| 0 | never "due"; it's a new fact |
| 1–2 | `learnTurn >= dueTurn` |
| 3–5 | `now >= dueAt` |

### 5.2 `applyLearnAnswer(state, { a, b, correct, elapsedMs, hintUsed, interrupted, now })`
Increment `learnTurn`, `attempts`, `today.answered` (and `correct` when correct). Then:

| Situation | Result |
|-----------|--------|
| Wrong, any box | box 1, `dueTurn = learnTurn + 2`, streak 0. Outcome `lapse`. |
| Box 0, correct, no hint, `elapsedMs < FAST_MS`, not `interrupted` | **box 3** (placement: they already know it), `dueAt = now + 20h`. Outcome `known`. Does **not** use up the daily budget. |
| Box 0, correct, otherwise without hint | box 2, `dueTurn = learnTurn + 6`. Outcome `promoted`. `today.newCount++`. |
| Box 0, correct with hint | box 1, `dueTurn = learnTurn + 2`. Outcome `hinted`. `today.newCount++`. |
| Box 0, wrong | (first row) plus `today.newCount++`. |
| Box 1–2, correct, no hint | +1 box. Box 2 → 3 sets `dueAt = now + 20h`, otherwise `dueTurn = learnTurn + interval`. Outcome `promoted`. |
| Box 1–2, correct with hint | box unchanged, `dueTurn = learnTurn + 2`. Outcome `hinted`. |
| Box 3–5, correct, no hint, **due** (`now >= dueAt`) | 3→4 (+3 d), 4→5 (+7 d), 5→5 (+21 d). Outcome `promoted`, or `mastered` when the new box is 4. When it reaches 4, `today.learned++`. |
| Box 3–5, correct, no hint, **not yet due** | **No change** to box or `dueAt`. Outcome `early`. (Stops cramming from inflating mastery.) |
| Box 3–5, correct with hint | box 2, `dueTurn = learnTurn + 2`. Outcome `hinted`. |

- A correct answer increments `streak`. Hint-assisted correct answers do too. Hints are encouraged,
  so they don't reset the streak.
- `learnMs` updates on correct answers: the first value is taken as-is, then `round((old + new) / 2)`.
- **Commutative boost:** when an answer is promoted and `a ≠ b`, if the partner `b × a` is at
  **box 1**, move it to box 2 (`dueTurn = learnTurn + 6`). No other boosts. Unseen partners are
  introduced normally, and usually land in box 3 straight away because the child knows the turnaround.
- `interrupted` is true if the page was hidden while the question was showing (section 8).

### 5.3 `selectNextFact(state, { now, rng, max, current, extraPractice })`
`max` is 9 in Easy mode and `customN` in Hard. Candidates are facts with both factors in `1..max`.
Exclude `current` from every step unless it's the only candidate left anywhere.
1. **Due:** box 1–5 facts that are due (5.1). Sort by box ascending and pick at random from the
   first 5. → `{ a, b, kind: 'due' }`
2. **New:** if `workingSetSize < MAX_WORKING_SET` and `today.newCount < NEW_PER_DAY`, take the box-0
   facts, sort by `a + b` ascending, and pick at random from the first 10. → `kind: 'new'`
   (`workingSetSize` is the number of facts in boxes 1–2, within `1..max`.)
3. **Working set early:** box 1–2 facts that aren't due yet. Pick the smallest `dueTurn`; if tied,
   pick at random among the tied ones. → `kind: 'working'`. (These promote normally; turn spacing is soft.)
4. **Extra practice:** only if `extraPractice` is true. Box 3–5 facts that aren't due yet. Sort by
   `dueAt` ascending and pick at random from the first 6. → `kind: 'extra'` (these become `early`
   outcomes, so they never promote).
5. Otherwise → `{ done: true }`. The UI shows the "Today's practice is done" card (section 11.2).

If the only candidate in steps 1–3 is `current`, and a box-3–5 fact exists, serve one of those
as a spacer (`kind: 'extra'`) rather than repeating the same fact back-to-back.

Forced facts (heatmap "Drill") skip selection but go through `applyLearnAnswer` as normal.

## 6. Sprint tier rules

- **Unlocked facts:** Learn box ≥ 4, within `1..max`. **Sprint is available only when
  `unlocked.length >= SPRINT_MIN_POOL`.**
- **`selectNextSprintFact(state, { rng, max, current })`:** pick in this order, always excluding
  `current` unless it's the only unlocked fact:
  1. due unlocked facts with sprint box ≥ 1 (`sprintTurn >= sprintDueTurn`): sort by `sprintBox`
     and pick at random from the first 4;
  2. otherwise unlocked facts with `sprintBox == 0`, at random;
  3. otherwise the 5 lowest `sprintBox` facts, at random.
- **`applySprintAnswer(state, { a, b, result: 'correct'|'wrong'|'timeout', elapsedMs })`:**
  - Always: `sprintTurn++`.
  - Correct: `sprintBox = min(5, sprintBox + 1)`, `sprintDueTurn = sprintTurn + SPRINT_INTERVALS[sprintBox]`,
    update `sprintMs`, `streak++`.
  - Wrong or timeout: `sprintBox = 1`, `sprintDueTurn = sprintTurn + 2`, streak 0.
  - **Sprint never changes Learn fields** (`box`, `dueAt`, `attempts`, `correct`).
  - No commutative boost in Sprint.
- "Instant" means `sprintBox >= 4`.

## 7. Hints (`getHint(state, a, b)` is pure and lives in the engine)

Returns `{ strategy, text, visual }`. **The text never states the final product**: it always ends
with `= ?`, apart from the ×1 rule, where the answer is the concept itself.

Strategy table, **first match wins**. Here `n` is the other factor, and `L`/`s` are the larger and
smaller factors.
| # | When | Text template |
|---|------|---------------|
| 0 | `a ≠ b` and the partner `b×a` is at Learn box ≥ 3 | "Turn it around! {b} × {a} is the same as {a} × {b}, and you know that one." |
| 1 | a factor is 1 | "1 group of {n} is just {n}." |
| 2 | a factor is 10 | "Times 10: put a zero on the end of {n} → ?" |
| 3 | a factor is 2 | "Double {n}: {n} + {n} = ?" |
| 4 | a factor is 5 | "Fives: {n} × 10 = {10n}. Half of {10n} is ?" |
| 5 | a factor is 9 | "Nines: {n} × 10 = {10n}, then take away one {n}: {10n} − {n} = ?" |
| 6 | a factor is 4 | "Double, then double again: {n} + {n} = {2n}, then {2n} + {2n} = ?" |
| 7 | a factor is 3 | "Double, plus one more group: {n} + {n} = {2n}, then {2n} + {n} = ?" |
| 8 | `L >= 11` | "Split {L} into 10 + {L−10}: 10 × {s} = {10s} and {L−10} × {s} = {(L−10)s}. Add them: {10s} + {(L−10)s} = ?" |
| 9 | otherwise (both factors 6–8) | Split at 5 whichever factor has the smaller excess over 5 (if tied, split the first factor). "Split {f} into 5 + {f−5}: 5 × {g} = {5g} and {f−5} × {g} = {(f−5)g}. Add them: {5g} + {(f−5)g} = ?" |

For rule 8, when both factors are ≥ 11, split the first factor.

**Visual** (`visual` describes it; the UI draws it):
- `{ type: 'dots', rows, cols, groups: [{ from, to, axis: 'row'|'col', tone: 'a'|'b'|'faded' }] }`.
  Rows = the first factor and cols = the second ("a rows of b"). Only when the drawn grid is
  ≤ 10 rows × ≤ 12 cols. The colours must match the strategy:
  - split at 5 or 10: the first part in tone `a`, the rest in tone `b`, along the axis of the factor
    that was split;
  - ×2, ×4, ×3: alternate tones per group along the axis of the small factor (×4: the first 2 groups
    in `a`, the next 2 in `b`; ×3: groups 1–2 in `a`, group 3 in `b`);
  - ×9: draw **10** groups of n, with the 10th group `faded`;
  - ×5: draw **10** groups of n, the first 5 in `a` and the last 5 `faded`;
  - ×1, ×10, turnaround: one plain tone.
- `{ type: 'area', parts: [{ label: '10 × 14', value: 140 }, { label: '3 × 14', value: 42 }] }` for
  split strategies when the grid would be larger than 10×12. Draw it as a rectangle split into
  two labelled parts, with widths proportional to the split.
- `{ type: 'none' }` for non-split strategies whose grid would be larger than 10×12. Show the text only.

Rendering: use 8 px dots with 4 px gaps for ≤ 8 rows, and 6 px dots with 3 px gaps above that.
**There is no max-height clipping.** Tone `a` is `bg-indigo-400`, tone `b` is `bg-amber-400`, and
`faded` is `bg-slate-600 opacity-40`.

## 8. Question state machine (UI controller)

One `ui` object holds `phase`, `current`, `input`, `hintUsed`, `interrupted`, `questionStart`,
`advanceHandle` and `timerFrame`. **Nothing else schedules work.** `cancelPending()` clears both
`advanceHandle` and `timerFrame`.

| Phase | Shown | Accepts input | Leaves via |
|-------|-------|---------------|------------|
| `idle` | Sprint "Tap to start", Sprint locked, or daily-done card | Enter/tap on that card's button | start → `answering` |
| `answering` | question | digits, ⌫, Check/Enter | correct → `feedback`; Learn wrong → `correcting`; Sprint wrong or timeout → `revealing` |
| `feedback` | green answer and toast | nothing | `scheduleAdvance(FEEDBACK_MS…)` → next question |
| `correcting` | Learn only: banner "Not quite! 7 × 8 = **56**. Type 56 to keep going." with an empty answer box | digits, ⌫, Enter | typing the exact product auto-accepts → short "Got it!" `feedback` → next. Enter with the wrong value clears the input. **There's no timeout.** |
| `revealing` | Sprint only: banner with the full equation | nothing | `scheduleAdvance(2200)` → next |

Rules:
- **The sprint timer** starts only when entering `answering` in Sprint. Its `tick` stops quietly,
  **with no penalty**, unless `phase === 'answering'`, the tier is Sprint, Practice is visible and
  `document.visibilityState === 'visible'`.
- **Leaving Practice** (any nav tab, or the page becoming hidden): `cancelPending()`.
  - If a Sprint question was `answering`, throw it away with no penalty, and on return go to `idle` with the "Tap to start" gate.
  - If a Learn question was `answering`, keep it as it is, but set `interrupted = true`.
  - If the phase was `feedback`, `revealing` or `correcting`, the answer is already recorded, so load
    a fresh question on return.
- **Returning to Practice:** Sprint → the "Tap to start" gate (or Sprint locked). Learn → resume the
  kept question, or select a new one.
- **Tier toggle:** `cancelPending()`. Switching to Sprint → `idle` with the gate (or locked).
  Switching to Learn → a new question.
- **On app load:** in Sprint → `idle` with the gate. **The timer never starts without a tap.**
- **Settings changes** (mode, N, reset) only update the state and set `ui.needsNewQuestion = true`.
  They **never** load a question or start a timer. The next visit to Practice reads the flag.
- **Sprint auto-submit:** when `input === String(a*b)`, submit straight away. A wrong input needs
  Check/Enter, or the timer to run out.
- On a Sprint timeout, the banner says "Time's up! 7 × 8 = **56**" if nothing was typed, and
  "Not quite! 7 × 8 = **56**" if something was.
- **Hint use:** `hintUsed = true` when the hint drawer opens. On a second miss of the same fact in
  this page session (count it in memory), open the hint drawer automatically inside the correcting phase.
- Input is limited to 3 digits.

## 9. Feedback copy (toasts and banners)

| Outcome | Toast |
|---------|-------|
| `known` | "You know this one! ✓" |
| `promoted` | "Nice! +1 Box" |
| `mastered` | "Mastered! ★" |
| `early` | "Correct! ✓" |
| `hinted` | "Nice work using the hint!" |
| Sprint correct | "⚡ 1.4s • Box 3" (as now) |

Sounds: as now. After a correction, play `playSuccess(1)` on "Got it!". **The sound setting is
saved (`soundOn`).**

## 10. Engine API and tests

The engine exposes these, as a single object `Engine` defined between the markers:
`createEmptyState()`, `migrate(raw, now)`, `rollToday(state, now)`, `getFact(state, a, b)`,
`isDue(fact, state, now)`, `selectNextFact(…)`, `applyLearnAnswer(…)`, `sprintUnlocked(state, max)`,
`selectNextSprintFact(…)`, `applySprintAnswer(…)`, `getHint(state, a, b)`,
`masteryCounts(state, max, now)` → `{ total, mastered, instant, unlocked, workingSet, dueNow }`,
and `localDateKey(now)`.

**`tests/engine.test.mjs`:** plain Node with no dependencies. Read `index.html`, extract the text
between the markers, evaluate it in `node:vm`, and test with `node:assert`. Use a seeded `rng`.
Run it with `node tests/engine.test.mjs`. If Node isn't installed, say so in `NOTES.md` and skip
the tests rather than adding tooling. Required tests:
1. Box 0, fast and correct → box 3, `dueAt = now + 20h`. Not returned by `selectNextFact` again at the same `now`.
2. Two fast correct answers in the same sitting can't take a new fact past box 3.
3. Wrong → correct 2 turns later → box 2 at most. Unknown to Mastered needs answers on at least two
   different days (simulate with `now`).
4. With a hint: box 0 → 1, box 2 stays 2, box 3 → 2. A hint never promotes.
5. A box-3 fact answered correctly before `dueAt` → unchanged (`early`).
6. Box 3 due and correct → 4 (`mastered`), `dueAt = now + 3d`. Box 5 correct → 5 with +21 d.
7. Working-set cap: with 6 facts in boxes 1–2 and none due, `selectNextFact` never returns `kind: 'new'`.
8. Daily budget: after 8 not-yet-known new facts no new ones are offered. Placement-known (`known`)
   facts don't count. The budget resets on the next local date.
9. `done`: nothing due, working set empty, budget used → `{ done: true }`. With `extraPractice` →
   a `kind: 'extra'` fact.
10. Commutative: promoting 7×8 moves 8×7 from box 1 to 2. It doesn't touch an 8×7 at box 0 or box 2+.
11. Sprint: unavailable with 5 unlocked facts, available with 6. A miss or timeout → sprint box 1.
    Learn fields are unchanged by any Sprint answer.
12. `selectNextFact` and `selectNextSprintFact` never return `current` when there's another candidate.
13. `migrate`:
    - a v2 sample keeps every box, and box ≥ 3 gets `dueAt = now`;
    - `null`, `"garbage"`, `{facts: 5}` and `{customN: 1000}` give a valid state with `customN` 25 (or the default);
    - bad fact keys are dropped;
    - v3 in → the same v3 out.
14. Hints: for every a, b in 1..25 except where a factor is 1, `text` doesn't contain the product as a
    whole number (`\b{p}\b`). For every a, b in 1..10, `visual` rows and cols match the strategy and
    are ≤ 10×12, or the type is `area`/`none`.
15. `selectNextFact` only returns facts within `1..max`, including after switching Hard (N=15) → Easy.

## 11. Views

### 11.1 Practice
- Header, tier pill, streak and sound toggle as now. The tier pills get `aria-pressed`.
- **Progress bar:**
  - Learn: "Mastered {mastered} / {total}".
  - Sprint: "Instant {instant} / {unlocked}".
- **Card states:**
  - Question (as now; the status pill shows the box, e.g. "New Fact", "Learning • Box 1",
    "Check-in • Box 3", "Mastered • Box 4").
  - **Sprint gate** (`idle`): "⚡ Ready? You'll have 3.5 seconds for each fact." with a big
    **Start** button. Enter also starts.
  - **Sprint locked**: the current locked card, plus progress "{unlocked} / 6 facts ready" and the line
    "Facts unlock after you remember them on another day in Learn."
  - **Daily done** (11.2).
- The hint button is hidden in Sprint and during `correcting`.
- **The card grows to fit its content and nothing is clipped.** Remove the `overflow-hidden` on the
  card container, or make sure the hint, correction and dots all fit. At 375×667, with a 10×10 hint and
  the correction banner both open, the numpad must still be reachable (the page may scroll).

### 11.2 Daily done card (Learn)
"Today's practice is done 🌱", then "You answered {today.answered} facts and mastered {today.learned}
new ones. Come back tomorrow to lock them in!" Buttons: **Keep practicing** (sets
`extraPractice = true` for this page session) and **⚡ Sprint** (only if Sprint is unlocked).
Facts that become due later still come first, because step 1 of 5.3 always runs.

### 11.3 Mastery Map
- Grid, colours and Learn/Sprint toggle as now. The toggles get `aria-pressed`.
- **The top header row and left header column are sticky** (`position: sticky`, solid
  `bg-slate-950`, a z-index above the cells). Remove `no-scrollbar` so the grid visibly scrolls when
  it's wider than the screen. Cells stay ≥ 26 px.
- Each cell gets an `aria-label`, e.g. "7 times 8, mastered".
- Learn legend: Unseen / Learning (Box 1) / Reviewing (Box 2–3) / Mastered (Box 4–5). Same colours as now.
- **Inspector**, Learn view: "7 × 8 = 56" and "{box name} • {accuracy}% accuracy • {next}", where
  {next} is "due now", "check-in tomorrow", "check-in in 3 days", or "in the practice queue" for
  boxes 1–2. The **Drill Fact** button stays. Drilling a box ≥ 3 fact early never promotes it (5.2),
  so no extra UI is needed.
- **Inspector**, Sprint view: as now, using `sprintMs`. For locked facts, use "Learn Fact".
- Opening the map defaults its toggle to the current tier (as now).

### 11.4 Modes (Settings)
- As now: Easy / Hard, the N slider and stepper (10–25), and the two-step reset.
- Update the Learning Science text to describe the new rules in two short paragraphs: "Mastered"
  means remembered on a later day; Sprint unlocks at 6 mastered facts.
- **Reset** clears `facts`, `streak`, `learnTurn`, `sprintTurn` and `today`, and sets the tier to
  Learn. It keeps `mode`, `customN` and `soundOn`.

## 12. Keyboard
Digits, Backspace and Enter work on the Practice view as now. Enter also starts Sprint from the gate,
and presses "Keep practicing" on the done card. Ignore keys whenever the phase doesn't accept input.

## 13. Accessibility
- One visually hidden `aria-live="polite"` region announces outcomes: "Correct", "Not quite. 7 times 8
  is 56. Type 56 to keep going.", "Time's up. 7 times 8 is 56.".
- Viewport meta: `width=device-width, initial-scale=1`. Remove `maximum-scale` and `user-scalable=no`.
  Keep `touch-action: manipulation`.
- `aria-pressed` on the toggles, and `aria-label`s on the icon-only buttons (sound, backspace).

## 14. Non-goals (don't build these)
Accounts or sync; a 0× table; new tiers or game modes; strategy-family ordering of new facts;
a redesign of colours or branding; PWA/offline support (see section 16); build tooling or npm packages.

## 15. Manual browser checks (M4)
Serve the folder with any static server and test at 375×667 and 390×844. Use `?debugDays=N` for time travel.
1. **Sprint:** answer a fact, then tap Mastery Map within 0.4 s and wait 15 s. Open DevTools and check
   that no `sprintBox` changed and the streak didn't change.
2. **Sprint:** open Modes, drag the N slider and tap Easy, wait 15 s, then return. No demotions, and the "Tap to start" gate shows.
3. **Reload while in Sprint:** no countdown until Start is tapped.
4. **Sprint question running:** switch to another tab or app for 5 s and return. No timeout banner, and the gate shows.
5. **Learn:** answer, then quickly toggle Sprint → Learn. The question doesn't change again a moment later.
6. **Learn miss:** the app waits. Typing the wrong number doesn't advance; typing the right one does.
   A second miss of the same fact opens the hint automatically.
7. **Hints** for 9×9, 10×10, 7×9, 4×6, 6×8, 12×7 and 13×14: the whole visual shows, there's no
   product in the text, and the colours match the words.
8. Play Learn until the done card appears, then reload with `?debugDays=1`. The box-3 facts come
   back first, and correct answers turn them Mastered.
9. **An old v2 save** (keep a copy of the original file's `localStorage` from before the rewrite)
   loads with its boxes and Sprint progress intact.
10. **Hard mode, N=25, 360 px wide:** scroll the map to 20×20 and the headers are still visible.
11. **Sound off**, then reload: it stays off.

## 16. Open decision (owner's call; default is no change)
**Offline use.** The page needs a network connection for the Tailwind Play CDN and Google Fonts. The
Play CDN is also officially not for production and logs a warning. If the app will be used offline
(for example on classroom tablets), a follow-up would inline the compiled CSS and fall back to system
fonts. That's not part of this rewrite.
