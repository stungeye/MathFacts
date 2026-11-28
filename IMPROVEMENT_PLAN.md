# MathSprout: Review Findings & Implementation Plan

> **Superseded for implementation by `REWRITE_SPEC.md`**, which uses a one-session rewrite
> instead of the four-session patch plan below. Keep this file for the reasoning behind each rule.

Written 2026-11-28 from a full read of `index.html` (1268 lines) and the architecture brief.
This is the handoff document for the sessions that implement it. Line numbers refer to the
original `index.html` and will drift as edits land.

**Ground rules for implementers**
- Keep it a single `index.html` with no build step. Keep the calm, non-punitive tone: sky-blue
  corrections, no buzzers.
- There is no git repo in this folder. Run `git init` and commit the untouched `index.html`
  first so every change below can be reviewed as a diff.
- Do the items in order. They all edit the same file, so run them one after another, not in parallel.
- Test in a real browser at 375×667 (small phone) and 390×844. The manual checks are listed under each item.

---

## What's already good (keep it)
- Untimed accuracy comes before timed fluency, and Sprint only opens on facts the child already
  knows. This is the right order and avoids timing kids on facts they're still learning.
- Corrective feedback is immediate and kind. Missed facts come back after 2 turns (expanding retrieval).
- Hints teach strategies (derived facts and the distributive split), not counting on fingers.
- The heatmap gives kids a clear picture of their own progress.

## Summary of what needs to change
| # | Change | Type | Impact |
|---|--------|------|--------|
| 1 | Sprint timer keeps running in the background and silently demotes facts | Bug | Critical |
| 2 | Sprint start gate, pause on app switch, minimum fact pool | UX / learning | High |
| 3 | Make "Mastered" mean durable: spacing across days, no inflation paths | Learning | High (biggest learning win) |
| 4 | Active error correction (child types the right answer) | Learning | High |
| 5 | Hints: don't give away the answer, show visuals that match, fix clipping, fix Hard mode | Learning / bug | Medium-High |
| 6 | Heatmap usable at large N on phones | UX | Medium (Hard mode only) |
| 7 | Cheap extras: persist sound setting, aria-live, allow zoom | UX | Low, cheap |

---

## 1. Sprint timer keeps running in the background and silently demotes facts (critical bug)

**Problem.** Several code paths call `loadQuestion()` while the Practice view is hidden. In Sprint
tier, `loadQuestion()` always calls `startSprintTimer()`, and the timer's `tick` (line 601) only
checks `isTransitioning` and `tier`, not whether Practice is visible. So the timer runs out
off-screen. `handleSprintTimeout()` then demotes the fact to sprint box 1 and resets the streak, and
its own `setTimeout(loadQuestion, 1700)` (line 745) starts the next timer. **This loops forever:
every ~5.2 s another unlocked fact is demoted while the child looks at the map or settings.**

How it gets triggered:
- **Settings changes:** the Easy, Hard, N-slider and ± handlers (lines 1210–1233) call
  `loadQuestion()` directly while the Settings tab is showing. Every slider step restarts it.
- **Pending advance:** answer a Sprint question and tap the Mastery Map within 450 ms (or within
  1.65–1.7 s after a miss or timeout). The `setTimeout` from lines 809/837/745 still fires
  `loadQuestion()`.
- **Double load:** toggling Learn/Sprint or tapping Practice during the post-answer window
  runs `switchTab('practice') → loadQuestion()`, and then the old timeout calls `loadQuestion()` again.
  The question changes under the child's fingers, and in Sprint the timer restarts.

**Spec.**
- Keep one handle, `state.advanceTimeout`. Add a `scheduleAdvance(ms)` that clears any previous one.
  Clear it in `loadQuestion()` and `switchTab()`. Use it in place of the three bare `setTimeout`s.
- Only start the sprint timer when `#view-practice` is visible and
  `document.visibilityState === 'visible'`. `tick` should also bail out (with no penalty) if Practice is hidden.
- Settings handlers and the reset handler must not call `loadQuestion()`. `switchTab('practice')`
  already loads a fresh question when the child returns.

**Manual checks.**
- Sprint tier: answer, then tap Mastery Map within 0.4 s and wait 15 s. Every `sprintBox` and the
  streak in `localStorage['mathsprout_srs_v2']` is unchanged.
- Sprint tier: open Modes, drag the N slider and tap Easy, wait 15 s, then return. No demotions.
- Answer in Learn, then tap Sprint and Learn quickly. The question shown doesn't change again ~0.5 s later.

## 2. Sprint start gate, pause on app switch, minimum pool

**Problems.**
- If the saved tier is `sprint`, the 3.5 s countdown starts on **page load** (line 1132), before the
  child has even looked at the screen. The usual result is a timeout and a demotion.
- When the phone is locked or the child switches apps, `requestAnimationFrame` pauses, but `startTime`
  stays fixed. On return, elapsed time is over 3.5 s, so the question times out instantly and the fact is demoted.
- If only 1–3 facts are unlocked, Sprint shows the same few facts every 1–2 turns, or the same fact
  every time when there's only one (lines 518–546). The child just repeats the answer from working
  memory, so this doesn't train long-term recall.

**Spec.**
- **Ready gate:** whenever a Sprint run begins (tier toggle, app load in Sprint, return from another
  tab, return from background), show a "Tap to start ⚡" state in the card instead of a running
  timer. The timer starts on that tap, and questions then flow continuously as now.
- **Visibility:** on `visibilitychange` to hidden during a Sprint question, cancel the timer and
  throw the question away without a penalty. Show the Ready gate on return.
- **Minimum pool:** Sprint unlocks only when at least `SPRINT_MIN_POOL = 6` facts are at Learn
  box ≥ 4. The locked card shows progress ("4 / 6 facts ready").

**Manual checks.** Reload while in Sprint: no countdown until tapped. Start a Sprint question,
switch to another app for 5 s and come back: no timeout banner, Ready gate shown.

## 3. Make "Mastered" mean durable: spacing across days, no inflation paths (biggest learning win)

**Problem 1: mastery inflates within one sitting.** Traces from the current rules (lines 790–800):
- A new fact answered correctly and fast twice goes box 0 → 2 → 4 ("Mastered", Sprint-unlocked)
  **in 2 answers about 5 turns apart**, roughly a minute.
- A fact the child **got wrong** shows the answer, comes back 2 turns later while the answer is still
  in working memory, and a fast correct answer gives +2 → box 3. Twelve turns later another correct
  answer gives box 4, "Mastered". So a fact goes from unknown to mastered in about 15 turns.
- **Hints reveal the answer** for ×1, ×2, ×5 and ×9 (lines 852–862), yet a hint-assisted correct
  answer still earns +1 box. A child can tap Hint on every question and reach "Mastered" without ever recalling the fact.
- The **commutative boost** raises b×a whenever it's behind (line 797), so 8×7 can reach box 4 or 5
  without ever being asked.

**Problem 2: spacing counts questions, not time.** All intervals are in turns
(`LEITNER_INTERVALS`, line 446). Most of the benefit of spaced repetition comes from gaps
*between sessions* (forgetting plus sleep consolidation). A child who does 150 questions in one
evening can "master" the deck that night. A child who comes back after a week finds nothing due,
because no turns passed, even though that's exactly when review matters most.

**Spec.** Boxes 1–2 handle short-term relearning within a session (turn-based). Boxes 3–5 are
time-gated (wall clock):

| Box | Meaning | Due when |
|-----|---------|----------|
| 1 | Relearning | `turnCounter >= dueTurn` (2 turns, as now) |
| 2 | Short-term | `turnCounter >= dueTurn` (6 turns) |
| 3 | Check tomorrow | `Date.now() >= dueAt` (+20 h, so the same time daily counts) |
| 4 | Mastered | +3 days |
| 5 | Mastered (long) | +7 days; a correct answer while in box 5 stays 5 with +21 days |

Promotion rules (Learn):
- **First-ever attempt (box 0):** correct, fast (< 4.5 s) and no hint → box 3 (placement: they
  already know it; confirm tomorrow). Correct but slow → box 2. Correct with a hint → box 1.
- **Otherwise:** +1 box at most. Remove the +2 jump.
- **Hint used:** no promotion. Set box to max(box, 1) and re-ask after 2 turns.
- **Wrong:** box 1 (as now).
- **Answering a box ≥ 3 fact before it is due** (fallback picks, heatmap "Drill Fact", extra
  practice): a correct answer leaves box and `dueAt` unchanged, and a wrong one demotes as normal. This
  stops cramming from inflating mastery.
- **Commutative boost:** still +1 for the partner, but only while the partner is below box 2. It
  never pushes a partner into the time-gated boxes, so each orientation needs its own next-day recall.

Scheduler changes in `selectNextFact()` (Learn):
- Due facts first, as now, using the due rules in the table.
- **Working-set cap:** introduce a new fact only if fewer than `MAX_WORKING_SET = 6` facts are in
  boxes 1–2. Facts the child already knows (placed straight into box 3) don't count. This stops a
  child who doesn't know the facts from facing a flood of unknown ones.
- **Daily new-fact budget:** at most `NEW_PER_DAY = 8` facts per calendar day that were *not*
  placement-known (counted when first missed or answered slowly). Placement-known facts are unlimited,
  so children who already know most facts move quickly.
- **Daily review done:** when nothing time-gated is due, the working set is empty, and the new-fact
  budget is used (or the deck is exhausted), show a "Today's practice is done 🌱" card in place
  of the question. Show how many facts were reviewed, and offer **Keep practicing** (continues with
  non-due facts, which can't promote per the rule above) and **⚡ Sprint** (if unlocked). This gives
  children a natural, positive place to stop.

Sprint stays turn-based (it trains speed on facts that are already durable). It still uses
Learn box ≥ 4, which now means at least one successful recall on a later day.

**Persistence and migration (this is where schema hardening belongs):**
- Add `schemaVersion: 3`, per-fact `dueAt` (ms epoch), and `dailyNew: { date: 'YYYY-MM-DD', count }`.
  Keep the same storage key.
- Migrating from v2: facts at box ≥ 3 get `dueAt = Date.now()` (due now, so they're re-checked).
  **Do not demote anyone's existing progress.**
- In `loadState()`: clamp `customN` to 10–25, accept only `'learn'|'sprint'` and `'easy'|'hard'`,
  and keep only fact entries whose key matches `/^\d+x\d+$/` and whose fields are finite numbers.
  On a parse failure, keep the raw string under a backup key before starting fresh, so a bad
  payload never silently wipes a child's progress.

**Manual checks** (fake the clock by editing `dueAt` in localStorage, or with a `?now=` debug override):
- A new fact answered fast and correct lands in box 3, and doesn't reappear in this session's due pool.
- Tapping Hint and answering correctly leaves the box unchanged.
- Drilling a box-3 fact from the heatmap and answering correctly doesn't promote it.
- With 6 facts in boxes 1–2, no new facts are introduced.
- After setting `dueAt` into the past, those facts come first. Mastery count and Sprint unlock only
  change after a next-day correct answer.
- An old v2 save loads with all progress intact.

## 4. Active error correction (Learn tier)

**Problem.** After a miss, the correct equation shows for 1.65 s and the app moves on by itself
(lines 832–839). That's too short for many 7–9-year-olds to read a sentence, and the child
doesn't have to do anything with the correct answer. Error-correction methods that work well for
fact fluency (cover-copy-compare, incremental rehearsal) have the learner *produce* the correct
response right after the error.

**Spec.**
- On a wrong answer in Learn: show the banner "7 × 8 = **56**", clear the answer box, and prompt
  "Type 56 to keep going". **Don't auto-advance.** When the child types the correct product (it can
  auto-accept on exact match), show a brief warm acknowledgement and move on. This step never promotes.
  The fact is still re-asked 2 turns later, as now.
- If the same fact is missed a second time in the session, open the strategy hint (item 5)
  inside the correction banner automatically.
- **Sprint keeps its auto-advance:** those facts are already known, the miss is about speed, and
  flow matters there. Raise the Sprint banner time from 1.7 s to about 2.2 s so it can be read.
- In Sprint, if the child typed something before time ran out, say "Not quite. 7 × 8 = 56" rather
  than "Time's up!".

**Manual checks.** Miss a Learn fact: the app waits. Typing the wrong number again doesn't advance;
typing the right one does. Miss the same fact twice: the hint appears with the correction.

## 5. Hints: don't give away the answer, show visuals that match, fix clipping, fix Hard mode

**Problems.**
- **They give away the answer:** ×1, ×2, ×5 and ×9 hints end with the product (lines 852–862),
  so the child copies it instead of working it out.
- **The dot grid is clipped:** `#dot-grid-container` has `max-h-24` (96 px, line 171). Each row is
  8 px + 4 px gap, so only 8 rows fit. **Any fact with a first factor ≥ 9 shows a wrong array.** In
  Hard mode it's capped at 10×12 (lines 875–876), so 15×20 is drawn as 10×12.
- **The picture doesn't match the words:** the highlight always splits at 5
  (line 882), even when the text describes the nines or fives trick.
- **Hard mode gives bad advice:** 13×14 says "split 14 into 5 + 9: (13×5) + (13×9)", which replaces
  one hard fact with two hard facts.

**Spec.**
- Every hint stops one step short of the answer. For example: "7 × 9: 7 × 10 = 70, then take away
  one 7 → 70 − 7 = ?" and "Double 8 → 8 + 8 = ?".
- Strategy table, first match wins:
  - ×1: "same number"
  - ×10: "add a zero" (shown as 10 groups)
  - ×2: double
  - ×5: half of ×10
  - ×9: ×10 minus one group
  - ×4: double, then double again
  - ×3: double, plus one more group
  - Any factor ≥ 11: split it into 10 + the rest (12 × 7 = 10×7 + 2×7)
  - Otherwise (6, 7, 8): split at 5, as now
- The visual shows the decomposition the text describes. Use two colours for the two parts; for ×9,
  draw ×10 with the last group faded.
- When rows > 10 or cols > 12, draw a simple **area model** in place of dots: a rectangle split into
  labelled parts (e.g. 10×7 | 2×7). Never draw a dot array that doesn't match the real numbers.
- Remove the clipping. Size the dots so 10×10 fits in the card at 375×667 (e.g. 6 px dots with 3 px
  gaps when rows > 8). Check the card doesn't overflow when the hint and the correction banner (item 4)
  are both open, because the card has `overflow-hidden` and would silently cut them off.

**Manual checks.** Open the hint on 9×9, 10×10, 7×9, 4×6, 12×7 and 13×14 at 375×667. The full
array or area model is visible, the text never shows the product, and the colours match the
strategy described.

## 6. Heatmap usable at large N on phones (Hard mode)

**Problem.** At N ≥ 13 the grid is wider than the screen (N=25 is about 776 px wide), but
`no-scrollbar` (line 233) hides the only sign that it scrolls. Once scrolled, the row and column
headers move off-screen, so the child can't tell which fact a cell is. Rendering speed is fine: 676
buttons render instantly. The issue is purely usability.

**Spec.** Make the top header row and the left header column sticky (`position: sticky` with a solid
background). Remove `no-scrollbar` or add an edge fade that shows the grid scrolls. Keep cells ≥ 26 px.

**Manual check.** N = 25 at 360 px wide: scroll to the 20×20 area and the headers are still visible.

## 7. Cheap extras worth doing in passing (optional)
- **Remember the sound setting:** the toggle (line 1161) resets to "on" on every load, which matters
  in classrooms. Save it with the rest of the state.
- Add `aria-live="polite"` on the feedback toast and correction banner, so screen readers hear the result.
- Remove `maximum-scale=1.0, user-scalable=no` from the viewport meta (line 5). It blocks pinch-zoom for
  low-vision users. `touch-action: manipulation` already stops double-tap zoom on the numpad.

---

## Considered and *not* recommended
These are the brief's suggested review areas, plus a few others, checked and judged not worth changing now:
- **`h-13` on the numpad:** this isn't a Tailwind v3 class, so it does nothing. The buttons are about
  56 px tall from `py-3` plus the `text-2xl` line height, which is a good touch target. Delete the dead
  class only if you're already editing that markup.
- **Sprint auto-submit edge cases:** an exact-string match can't fire on a wrong answer, and taps
  during the 450 ms window are already ignored by `isTransitioning` (line 694). No change needed.
- **676-node heatmap performance:** not a problem. Only the usability issue in item 6 matters.
- **Standalone schema versioning:** done as part of item 3's migration, where it actually matters.
- **New-fact order by a + b:** a defensible "small facts first" heuristic. Ordering by strategy family
  (×2, ×10, ×5 first, then derived facts) would fit the hints better, but the payoff is much smaller
  than items 3–5.
- **3.5 s Sprint window:** reasonable for 1–9. Typical fluency targets are about 2–3 s to recall, plus
  typing time.
- **Tailwind Play CDN and Google Fonts:** the brief says "zero external runtime assets", but the page
  is unstyled without a network connection, and the Play CDN is officially not for production (it
  logs a warning). Worth fixing (inline the compiled CSS, fall back to system fonts) **only if offline
  or classroom use matters**. That's the owner's call.

## Suggested session breakdown
1. **Session A:** `git init` plus items 1 and 2 (timer and transition bugs, Sprint gate). Small and self-contained.
2. **Session B:** item 3 (scheduler, migration, daily-done card). The biggest piece; do it on its own.
3. **Session C:** items 4 and 5 (error correction and hints). These share the correction banner and card layout.
4. **Session D (optional):** items 6 and 7.

After each session, run that item's manual checks, plus a 2-minute smoke test of Learn → Sprint →
Map → Modes → Practice.
