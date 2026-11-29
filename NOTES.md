# Working notes

Source review: `archive/REVIEW-2026-11-28.md` (line refs as of `9cce121`).

## Decisions (2026-11-28)

- All of items 1–6 chosen.
- Item 1: the daily target is configurable: a grown-up setting (Modes → 🎯 Daily goal, 10–60 in steps of 5),
  saved as `state.dailyTarget`, default **30** (`CONFIG.DAILY_TARGET`). No schema bump: `migrate()`
  defaults/clamps it.
- Item 7: **cap Hard Mode at 12** (`N_MAX` 12, slider 10–12). Old saves with N > 12 load as 12; facts above 12
  stay in the save, unused.

## Status: all done, committed in 8568436, pushed

| Item | What | Notes |
| --- | --- | --- |
| 1 | Daily Learn target + progress | `selectNextFact` returns `{ done, reason: 'target' \| 'empty' }`. Progress row under the mastery bar (Learn only, own aria-label). Done card: "That's your 30 for today!". Test 25. |
| 2 | Stale second tab | `lastSavedText`; reload on `storage`, on becoming visible, on `pageshow` from bfcache, and before applying an answer. `saveState()` refuses to overwrite newer progress (reloads instead) except reset/restore (`force`). |
| 3 | Wrong Sprint answer → Learn re-check | Optional `fact.recheck` (only stored when true, box ≥ 4). Learn serves re-checks first among due facts; right = outcome `'confirmed'` ("Still blooming! 🌸"), same box, fresh interval. Test 26; test 11 adjusted. |
| 4 | Hint nudge | `CONFIG.HINT_NUDGE_MS` 8000; third handle `ui.nudgeHandle` cleared in `cancelPending()`. Line keeps its space (no jump). Static highlight under reduced motion. |
| 5 | Enter on focused buttons | Native Enter for a visible focused control off the numpad, **unless an answer is being typed** (then Enter still submits). |
| 6 | Hint wording | "Times 10: 7 tens make ?"; turnaround names the known fact. |
| 7 | Cap N at 12 | Tests moved off N > 12 (test 18 now plays 12 twice). |

Verified: `npm test` 27/27, `npm run build:css -- --check` up to date, and in the browser (served at
http://127.0.0.1:8765): nudge after 8 s, Enter on 💡, typing + Enter with focus on 💡, the 30th answer → done card,
Keep practicing via Enter, stale-tab reload (direct storage write and a real second tab), Settings goal stepper and
N slider. Not checked in the browser: the Sprint → Learn re-check flow end to end (engine-tested only),
reduced-motion styling, real tablets.

## Next

- Pushed 9242e22 (2026-11-28). Next: try a real install on Android and iOS once Netlify deploys.
- Optional: the Learning Science blurb in Settings could mention the daily goal.

## 2026-11-28 (later): Start at + home-screen app

Requests: older kids don't need the ×1 facts; install on Android/iOS home screen without the URL bar.

- **Start at** (Modes → 🔢 Start at, 1–5, default 1): saved as `state.minN`, `CONFIG.MIN_FACTOR`, read by
  `Engine.minFactor()`. `allInRange()` starts there, so Learn, Sprint, counts and the Mastery Map all follow it.
  Facts below it stay in the save. Changing it goes through `settingsChanged()` (new question, Sprint round
  cleared). Header badge, mode card titles, Easy fact count and the Modes nav label show it. No schema bump
  (`migrate()` defaults/clamps). Test 27.
- **Home-screen app**: `manifest.webmanifest` (standalone, portrait, dark theme) + iOS meta tags +
  `icons/` (PNG built from `icons/icon.svg` by `tools/build-icons.sh`, ImageMagick + librsvg; maskable
  variant shrinks the art into the safe zone). **Still no service worker** (same reasoning as before): Chrome
  doesn't need one to install, and without one there is no app cache to go stale. Opened as `file://`, the
  manifest link just fails quietly.
- `netlify.toml` now copies the manifest and icon PNGs into `dist/`.
- Updates: a deploy reaches devices on the next page load (Netlify serves with `max-age=0, must-revalidate`).
  An already-open home-screen app keeps the old page until it is reloaded / relaunched.
- iOS caveat: a home-screen web app has its own storage, separate from Safari. Move progress across with
  Save/restore (Modes → Save file / code).

Verified: `npm test` 28/28, CSS `--check` up to date, browser: manifest and all icons serve (right sizes),
Start at 2 → "Easy (2–9)", 64 facts, map 2–9, first question 2×3, setting persists. Not checked: real
install on Android/iOS (needs the HTTPS deploy).

## 2026-11-28 (later): index.html review → archive/REVIEW-HANDOFF.md

Plan for the next sessions lives in `archive/REVIEW-HANDOFF.md` (Tasks 1–4). Decision: the original Task 2 (finish the
hint after a Learn miss, `describeMiss`) was dropped. The new Task 2 is turnaround spacing: never ask a fact's
turnaround straight after it, and hold a new turnaround until its partner reaches box 3. It's on purpose today
(`selectNextFact` prefers the turnaround as the next new fact), but it lets an echoed answer score as `known`.

| Task | Status |
| --- | --- |
| 1. Keypad on screen, hints as steps | **done**, committed in e92dd06, pushed |
| 2. Turnaround spacing | **done**, committed in ab65ace, pushed |
| 3. Tricky facts on the map | **done**, committed in e92dd06, pushed |
| 4. Two feedback fixes | **done**, committed in e92dd06, pushed |

Not yet tried: a real screen reader (VoiceOver / TalkBack), real phones and rotation, the Sprint timer
firing on its own (the timeout was triggered by calling `sprintTimeout()` directly).

### Task 2: what was built (engine only)

- `selectNextFact`: the first pass leaves out `current` **and** its turnaround (`turnaroundOf`) in every step
  (due, new, working, extra practice). When nothing else can be asked: a box 3–5 spacer, then the turnaround
  (as due/new/working, else as an early check), then the repeat.
- New facts are **held** while their turnaround is in box 1–2. Once the partner is in box 3+ it is still the
  preferred next new fact (`turned`). The family gate (`newRank`) is now worked out once over every new fact in
  range, so leaving `current`/turnaround out can never let a later family jump ahead; if the earliest family
  has only held facts left, the working set is practised instead.
- No-stall: a held fact can only be the last option when it is the turnaround of `current` (any other held
  fact's partner is in box 1–2 and gets asked), so the fallback above covers it, with the hold off. In practice
  this case doesn't arise: every family also holds an a × a fact, which is always askable. Test 29 plays the
  tiny-working-set case (max 2) to show it never stalls or goes back-to-back.
- `selectNextSprintFact`: pool without `current` and its turnaround; then without `current`; then everything.
- Untouched: intro order, commutative boost, `known` path, save format, Sprint unlock.
- Tests: 18 now checks both rules on every question of the seeded play-throughs (with an independent
  `hasAlternative` check for the exception), in place of "turnaround within 2 positions". Family order,
  split hints and the "ones, then twos" slices (17 / 17–30) are unchanged and still pass. New: 28 (Learn
  due/new/working/extra/fuzz + fallback order), 29 (hold, release at box 3, family gate, no stall),
  30 (Sprint). All four new checks fail on the old engine.
- Effect in the play-throughs: 0 back-to-back pairs, 0 held facts forced in; partners are still introduced
  a median 2–3 new facts apart (max 8–12).
- Verified: `npm test` 31/31. Browser (file:// tab, `saveState` stubbed, fresh in-memory profile, 30 Learn
  questions with misses, slow and fast answers): no a × b followed by b × a; 4×1, 6×1, 3×1 each came only after
  their partner reached box 3; 2×1 stayed held while 1×2 kept being missed.

### Task 1: what was built (2026-11-28)

- **Engine**: `getHint` returns `steps` next to `text` (kept for announcements): one line each, the "?" only on
  the last. `tone` 'a' / 'b' on the lines about the indigo / amber dots (split5/split10: "5 × 8 = 40" indigo,
  "2 × 8 = 16" amber; double-double / double-plus: first double indigo, the rest amber; fives: "5 × n is half"
  indigo). Double, nines, tens, ones and turnaround have no toned lines (one-tone or half-faded pictures).
  Test 31 covers all 10 strategies (exact steps), "?" only last, tones present in the picture, no product.
- **Steps on screen**: `<ol id="hint-steps">`, 16 px display font, toned lines in indigo-300 / amber-300 with a
  small dot of the same colour; the last line 20 px white. After the answer is out its "?" becomes the answer
  (`withAnswer`). Banner text 16 px (`text-base`).
- **Fit**: `fitPractice()` gives `#view-practice` a pixel height while a question shows (cleared for idle cards,
  which keep their natural height). If the nav fits with a card ≥ 240 px it stays on screen (390×844);
  otherwise the nav sits just below the fold as before and the card takes that space (360×640, 375×667).
  Card is `flex-1 min-h-0`. Keypad buttons `py-2` at `max-height: 700px` (50 px, still ≥ 44).
- **Compact card** (`.compact`, CSS in the custom style block) while the drawer or a banner shows: one-line
  "7 × 8 = [?]", nudge / check-in note hidden. Under `max-height: 760px` the progress bars step aside while
  the hint is open (`#view-practice.hint-open`).
- **Picture sizing**: `dotSizeFor` picks 10 → 3 px dots to fit the room under the steps; if that would be
  < 6 px and beside the steps is bigger, the picture goes beside them (`.hint-side`, `hintRoom`). Area model
  40–56 px tall, beside the steps when it doesn't fit under. The drawer scrolls only as a last resort, steps first.
- Refit on `resize` (rAF-throttled).

Verified in the browser (`saveState` stubbed): `#btn-submit` bottom vs `innerHeight` at 360×640 (620), 375×667
(647), 390×844 (748) for plain 7×8, hint on 2×3 / 6×7 / 9×8, miss on 7×8, Hard N=12 hint on 12×12 and 11×7
(plus misses on both): all on screen, drawer scroll 0, steps and picture fully visible, steps ≥ 16 px. Miss
announcement still reads the whole strategy. Sprint-style reveal banner, done card, Map tab and back all fine;
no console errors. `npm test` 32/32, CSS check up to date.
Not verified: the refit on a real rotation. The pane's viewport emulation fires no `resize`, so the refit path
was checked by dispatching `resize` by hand. Real phones / mobile toolbars not tried.

### Task 3: what was built (2026-11-28)

- **Engine**: `trickyFacts(state, max)` lists facts in range (`allInRange`, so Start at and N apply) with
  ≥ `CONFIG.TRICKY.MIN_MISSES` (3) misses that aren't Blooming, most misses first, at most `TRICKY.MAX` (5).
  Ties: fewer attempts first (lower accuracy), then table order. `missesOf(fact)` = `attempts − correct` (never
  below 0); only Learn answers change these, so Sprint misses don't count. Misses are lifetime: a fact that
  bloomed and then lapsed shows again. `getHint` now also returns `summary`, the strategy in a few plain words
  ("split 7 into 5 + 2"), and takes `{ turnaround: false }` to skip "Turn it around!". Tests 32 and 33.
- **Map row** (under the legend, Learn view only): "For grown-ups: tricky facts to practise together", then a
  `<ul aria-labelledby>` of 44 px chips ("7 × 8"; name "7 times 8, missed 4 times"). The row is hidden when the
  list is empty, so no "0" is ever shown. Chips show the fact only, with no count. A chip opens the fact in the
  inspector, scrolls the inspector into view and reads it out through `#sr-live` (the inspector isn't a live
  region, because grid taps would be too chatty).
- **Inspector** (Learn view): the grown-up line reads "Learn box 2 of 5 • missed 4 times • Strategy: split 7 into
  5 + 2". "Missed" only shows when there's at least 1 miss. The strategy also shows for facts not practised yet.
  It's always the fact's own strategy, even when the child gets "Turn it around!", because that's what an adult
  can practise. The detail text went from 10 px slate-500 to 11 px slate-400 so it's easier to read.
- No schema change.

Verified in the browser (`saveState` stubbed, in-memory facts, 375×667): 7×8 (box 2, 4 misses) and 6×7 (3) show
in that order, and 3×4 (2 misses) doesn't. Chips are 44 px tall and 54 px wide, with the accessible names above.
The list is labelled by the row's text. Tapping 7×8 fills the inspector, scrolls it on screen and announces it.
After 7×8 blooms it drops off. The row hides on the Sprint map and when nothing qualifies. Inspector lines were
checked for a never-practised fact (8×6, whose turnaround is known: still "split 6 into 5 + 1"), a box 3 fact
("missed 1 time") and a blooming one. No console errors. Not checked with a real screen reader (VoiceOver or
TalkBack); only the accessibility tree and `#sr-live` text were checked.

### Task 4: what was built (2026-11-28)

- `reveal()`: every Sprint timeout says "Time's up!" (banner and announcement), even with part of an answer
  typed. A wrong answer the child submits still says "Not quite!".
- `getHint`: when a dot picture doesn't fit 10 rows × 12 columns, `plain` and `groupsOf` swap rows and
  columns (the group axis flips, tones stay), and only return `none` when it doesn't fit either way. So 12×2,
  11×5, 12×9, 11×4 and 11×1 now get the same picture and tones as 2×12, 5×11, 9×12, 4×11 and 1×11. Choice:
  `split` (split-10) is unchanged. It already falls back to the area model, not `none`, and test 14 expects
  12×7 to show the area model, so 11×7 is still an area model while 7×11 is dots. Test 34 covers the five pairs
  (shape, tones, step tones in the picture) and that 12×7 / 12×12 are still area models and 5×14 is still `none`.

Verified in the browser at 375×667, Hard N=12, with the hint open on 12×2, 11×5, 12×9, 11×4, 11×1, 2×12, 12×12
and 11×7: the bottom of `#btn-submit` is at 647 of 667 every time, the drawer doesn't scroll, the steps are 16 px
with the last at 20 px, and the toned steps match the dot colours. 12×2 has 8.5 px dots in 2 rows (indigo / amber);
11×5 and 12×9 have 6 px dots under the steps. Sprint: typing "2" toward 25 and then timing out gives "Time's
up! 5 × 5 = 25"; an empty timeout is the same; a submitted 8 for 3×3 gives "Not quite!". The pane was hidden, so
`requestAnimationFrame` didn't run and the timer couldn't fire. `sprintTimeout()` was called directly (it's what
the timer calls). `npm test` 35/35, CSS up to date.
