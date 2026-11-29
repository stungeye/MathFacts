# MathSprout: improvements from the index.html review (2026-11-28)

Handoff brief for a fresh session. Source: a full read of `index.html` (the generated font and
Tailwind blocks were skipped), plus layout measurements in a browser at phone sizes.
Only changes that clearly improve the child's experience or learning are listed. Everything
else was considered and left out on purpose (see "Considered and not recommended").

**Work order:** Task 1, then 3. Task 2 (engine only) and Task 4 can go anywhere, before or after.
Every task edits `index.html`, so don't run any two at the same time.

**Ground rules (from index.html itself):**
- The script order is CONFIG → ENGINE → persistence → UI. The ENGINE block must stay pure:
  no DOM, no storage, no wall clock, no `Math.random`. `tests/engine.test.mjs` loads it, so
  add or update engine tests for any engine change.
- Tailwind is prebuilt into the page. After adding any new utility class, run `npm run build:css`.
- Don't change the save format unless a task says to. No task here needs a schema bump.

---

## Task 1: Keep the keypad on screen, and make hints readable (High)

### The problem (measured)
The hint drawer and the correction banner sit inside the question card, which grows to fit
them. That pushes the keypad, including **Check**, below the bottom of the screen. The bottom
of `#btn-submit` versus the viewport height:

| Phone viewport | Plain question | Hint open on 2×3 | Hint open on 6×7 / 9×8 | After a miss on 7×8 |
|---|---|---|---|---|
| 360×640 | n/a | n/a | n/a | **856 / 640**: only the 1-2-3 row is visible |
| 375×667 (iPhone SE/8) | 649 / 667 ✓ | **725 / 667** | **789–791 / 667** | off screen |
| 390×844 | 749 / 844 ✓ | n/a | 791–806 / 844 ✓ | **850 / 844** |

So on small phones, every hint and every Learn miss makes the child scroll to answer. That
happens exactly at the teaching moment. In a mobile browser with its own toolbars, the space
is smaller still.

The teaching text is also the smallest text in the app. `#hint-strategy-text` and
`#correction-message` are 12 px (`text-xs`). The strategy arrives as one long sentence, for
example "Split 7 into 5 + 2: 5 × 8 = 40 and 2 × 8 = 16. Add them: 40 + 16 = ?". That is hard
for a 7–9-year-old to parse at 12 px.

### What to build
1. **Hint as steps.** In `Engine.getHint` (~line 2358), add a `steps` array next to `text`,
   for example `['Split 7 into 5 + 2', '5 × 8 = 40', '2 × 8 = 16', '40 + 16 = ?']`. Keep `text`
   for the screen-reader announcements, or build it from `steps`. Give each step an optional
   `tone` (`'a'` / `'b'`) that matches the dot colours in `TONE_CLASS`. The "5 × 8 = 40" line
   then shows in indigo like the indigo rows, and "2 × 8 = 16" in amber like the amber rows.
   This colour link between words and picture is the point; don't drop it.
2. **Render the steps** (`renderHint` / `hintText`, ~3384–3399) one per line, at 16 px or
   larger, with the math in the display font. Make the last line, the one with "?", the most
   prominent. Make the correction banner text 14–16 px.
3. **Fit the screen.** The practice view must fit the viewport, with the keypad fixed at the
   bottom. Options to combine: use a `100dvh` layout where `main`/card are `min-h-0` and the
   card's content area shrinks; size the dots from the space available (`renderHintVisual`
   uses 8 px or 6 px today); reduce `#equation-box`'s `pt-10` and the factor size while the
   drawer is open. If the card has to scroll internally, the steps must stay visible first;
   only the dot picture may shrink.

### Done when
- At 360×640, 375×667 and 390×844, the bottom of `#btn-submit` is within `innerHeight` for:
  hint open on 2×3, 6×7 and 9×8; after a miss on 7×8; and in Hard Mode with N=12, a hint on
  12×12 (area model) and on 11×7.
- Hint steps are ≥16 px and each step sits on its own line. Step colours match the dot groups.
- Screen-reader announcements still read the strategy.
- Engine tests cover `steps` for each strategy (`turnaround`, `ones`, `tens`, `double`,
  `fives`, `nines`, `double-double`, `double-plus`, `split10`, `split5`).

Tip: for testing, `beginQuestion({a:7,b:8,kind:'new'})` in the console puts any fact on screen.
Stub `saveState = () => {}` first so testing doesn't change saved progress.

---

## Task 2: Stop a fact's turnaround from following it straight away (High)

### The problem
A fact and its turnaround (5 × 6, then 6 × 5) often come one right after the other. It's on
purpose, but it doesn't help.
- **Where it comes from.** In `selectNextFact` (~2212–2217), once a fact has been started, its
  turnaround jumps ahead of every other new fact (`turned`). So if nothing is due, 6 × 5 is the
  very next question after 5 × 6. The two facts then sit on neighbouring turns, so they keep
  coming back as a pair in boxes 1–2. Test 18 even requires them to be introduced at most
  2 positions apart.
- **It gives mastery that wasn't earned.** A new fact answered in under 4.5 s with no hint is
  scored `known` and goes straight to box 3 (`applyLearnAnswer`, ~2114). Right after 5 × 6 = 30,
  typing "30" for 6 × 5 is an echo, not recall. Worse, after a *miss* on 5 × 6 the banner has
  just shown 30, the child types it for 6 × 5, and that counts as known.
- **It also boosts the fact still being learned.** That `known` outcome moves 5 × 6 from box 1
  to box 2 (the commutative boost, ~2156).
- **The turnaround hint isn't ready yet.** "Turn it around!" only appears once the partner is in
  box 3 or higher (`getHint`, ~2386), so at that moment it can't help.

The earlier review (item 4 in `REVIEW_SUGGESTIONS.md`) asked to "introduce a fact's turnaround
soon after it", so each family stays together. That aim is fine. "Straight after" is the
problem.

### What to build (engine only, in `selectNextFact` and `selectNextSprintFact`)
1. **Never back-to-back.** Treat the turnaround of `current` like `current` itself: leave it out
   of the first pass in every step (due, new, working, spacer). If nothing else can be asked,
   pick, in this order: a box 3–5 spacer (as today), then the turnaround, then the repeat.
   Apply the same rule in Sprint: a turnaround straight after its partner is a free fast
   answer there too.
2. **Hold the turnaround until the first fact has settled.** When choosing a new fact, skip any
   fact whose turnaround is in box 1 or 2. Once the partner reaches box 3, prefer the turnaround
   as the next new fact, as today. Keep the family gate: if the earliest family has only held
   facts left, don't jump to a later family. Practise the working set instead.
   **Don't let this stall the child:** if the only alternative is a back-to-back repeat (or
   nothing at all), introduce the held fact anyway. This can happen early on, when the working
   set is one or two facts.
3. **Leave the rest as it is.** Introduction order by family and product, the commutative boost,
   the `known` path, the save format, and Sprint's unlock rule.

### Done when
- Engine tests show that:
  - `selectNextFact` never returns the turnaround of `current` when something else could be
    asked. Cover due, new, working and extra-practice cases.
  - A new fact is never introduced while its turnaround is in box 1–2, unless the only other
    choice was a repeat or `done`.
  - A held turnaround is introduced once its partner reaches box 3.
  - `selectNextSprintFact` never returns the turnaround of `current` when the pool has another
    fact.
  - Test 18 still passes, with "families never interleave" and the split-hint ordering
    unchanged. Replace its "turnaround within 2 positions" check with checks for the two rules
    above. Keep the "starts with the ones, then the twos" checks, adjusting the slice sizes
    only if the held turnarounds really shift them.
- Seeded play-through (`introductionOrder`): no pair a × b, b × a ever comes on adjacent Learn
  turns, except in the no-alternative case.
- In the browser, a fresh profile shows no back-to-back turnarounds over the first 30 questions.
  Stub `saveState = () => {}` first.

---

## Task 3: "Tricky facts" for grown-ups on the Mastery Map (Medium)

### The problem
The facts a struggling child misses again and again (usually the 6–8 block) cycle between
Sprouting and Growing. Spacing handles them, but slowly. The single most effective extra help
is an adult working on those few facts away from the screen, with objects, arrays or the
strategy. Today an adult can only find those facts by tapping cells on the map one at a time.
The data already exists: each fact's `attempts - correct` is its total number of misses.

### What to build
- On the Mastery Map, Learn view (`renderHeatmap`, ~3560; markup ~1678–1713), add a small
  "Tricky facts" row under the legend. It lists up to 5 facts in the current range that have
  **≥ 3 misses and are not Blooming**, most misses first, labelled as being for grown-ups like
  the existing inspector detail. Each chip opens that fact in the inspector. Hide the row when
  nothing qualifies, and never show a "0 tricky facts" message to a child.
- In `inspectCell` (~3632), add "missed N times" to the grown-up detail line, plus the fact's
  strategy name in plain words (e.g. "Strategy: split 7 into 5 + 2") so the adult knows what
  to practise.
- No schema change. Compute everything from `attempts` and `correct`.

### Done when
- A save with, for example, 7×8 at 4 misses in box 2 shows 7×8 in the row. Once it blooms,
  it drops off.
- The row and the chips work with a screen reader, and the chips are at least 44 px tall.

---

## Task 4: Two small fixes to feedback accuracy (Low effort, do anytime)

1. **Sprint timeout with a partly typed answer says "Not quite!"** In `reveal()` (~3069),
   `timeUp` is true only when nothing was typed. A child who had typed "5" toward 56 when time
   ran out is told they were wrong. The engine records it as a timeout, not a wrong answer.
   Show "Time's up!" for every timeout.
2. **In Hard Mode, the hint picture depends on factor order.** The dot grid fits only 10 rows
   × 12 columns (`fits` / `groupsOf` / `plain` in `getHint`, ~2362–2373), so 12×2, 11×5, 12×9,
   11×4 and 11×1 get **no picture**, while 2×12, 5×11, 9×12, 4×11 and 1×11 do (checked in the
   browser). When the grid doesn't fit, swap rows and columns instead of returning
   `{ type: 'none' }`. Add an engine test for each pair above.

---

## Considered and not recommended

These were weighed and left out. Don't redo them without a new reason.
- **Merging a×b and b×a into one fact.** The current linked design (turnaround hint, boosting
  the partner, introducing the turnaround soon after but not straight after, per Task 2) gets
  most of the benefit while keeping Sprint honest in both directions.
- **Teaching each new fact before testing it.** A first try with immediate feedback is sound
  (the pretesting effect), and the 8-second nudge already points stuck children to the hint.
- **A step-by-step "hint ladder" for voluntary hints.** A full worked example suits novices.
- **Having the child finish the hint after a Learn miss** (the original Task 2: hide the
  product on the first miss, let the child type the last step, and add `describeMiss` lines for
  adding, neighbouring-fact and swapped-digit errors). Dropped on 2026-11-28 in favour of the
  current Task 2. It included one small bug: in the correcting phase, a wrong entry of full
  length is silently ignored. Fix that only if asked.
- **Softening the drop from Blooming to box 1 on a lapse.** It takes one day to recover
  (box 1 → 2 → 3 in the same session, then blooming the next day). That's fine.
- **Sprint timing and round size** (3.5 s, 15 facts). These are reasonable for the fluency
  stage, and they only apply to facts already Blooming.
- **Code tidying** (repeated class strings in the render functions, two statements on one line
  in `renderHeader` ~3228, odd listener order for goal/minN). Cosmetic, so not worth the churn.
- **Reduced motion for the pop/float animations.** The animations are small and short-lived.
  Worth a line if someone is editing that CSS anyway.
