# MathSprout review: suggested improvements

Review of `index.html` (code + learning design), 2026-11-28. Only changes with a clear payoff for
the learner are listed, most important first. Each item says what is wrong, how it was confirmed,
what to change and how to tell it is done.

Engine items (1, 3, 4) sit between `/* ENGINE:BEGIN */` and `/* ENGINE:END */`, which
`tests/engine.test.mjs` loads. Add or update tests there for every engine change. Keep `migrate()`
working on existing saves (`STORAGE_KEY` stays `mathsprout_srs_v2`). Bump `SCHEMA_VERSION` if a new
stored field is added.

Suggested batches for fresh sessions: **A** = 1, 3, 4 (engine + tests). **B** = 2, 5, 6 (Learn UI).
**C** = 7, 8. **D** = 9, 10.

**Status (2026-11-28):** batch A (items 1, 3, 4) implemented, not committed; 19/19 engine tests pass.
Choices: box 3–5 check-ins are due at the start of local day D+N or 6 h after the answer, whichever is
later (`MIN_CHECK_GAP_MS`); the days streak forgives one skipped day (`STREAK_MAX_GAP_DAYS: 2`); a v3
save that already answered today starts at 1 day; `SCHEMA_VERSION` is 4. New facts come one family
at a time (ranked by `introRank`), with a started fact's turnaround served as the next new fact. The
tests pin `TZ=America/Toronto` so the DST cases run everywhere. The header shows the streak as the
number with "days" under it, so it fits at 360 px. Already there, not changed: below about 400 px the
"⚡ Sprint" label wraps onto two lines.

**Status (2026-11-28):** batch B (items 2, 5, 6) implemented, not committed; 20/20 engine tests pass.
`Engine.masteryCounts` also returns `planted` (box 3) and `checkInsDue` (box 3–5 facts due now). The
Learn bar is stacked: Mastered (emerald) / Planted (amber) / Learning (indigo), captioned "8 mastered ·
8 planted · 0 learning", with an aria-label. The Sprint bar is unchanged. The done card says "You
answered N questions" (it counts answers, not distinct facts), adds "and mastered N facts" only when
`today.learned > 0`, and then says how many facts are planted for tomorrow's check; it has no zero
anywhere. On page load with check-ins due, the first Learn card shows "🌱 N facts ready for a
check-in" until the first answer. Any Learn miss opens the hint drawer, now under the correction banner,
with the strategy's final "?" replaced by the answer (the screen reader hears it too); `missCounts` and
the dead `hintUsed` line are gone. Opening the Mastery Map during a Learn question sets `hintUsed`, and
a correct answer afterwards toasts "Correct! (You peeked 👀)". The map's "Drill Fact" / "⚡ Sprint
Fact" button is removed: it asked a fact right after showing its product, and it went around the
scheduler. `drill()`, `ui.forced` and the forced-fact branch in `startSprint` are gone too. The details
box still shows the fact's stage, accuracy, next check-in and Sprint speed, and the map subtitles no
longer mention practising.

**Status (2026-11-28):** batch C (items 7, 8) implemented, not committed; 24/24 engine tests pass.
Sprint is played in rounds of 15 (`CONFIG.SPRINT_ROUND_LENGTH`) from the gate ("A round is 15 facts…").
A small "N / 15" badge replaces the ticking tenths clock, and the shrinking bar stays. After the last
answer a summary card shows "N / 15 right", "💨 N facts were faster than before" (distinct facts that
beat their saved `sprintMs`; hidden at 0) and a personal-best line. The best is saved as
`state.sprintBest = { correct, avgMs }`: more right answers wins, and on a tie a lower average time
for the right answers wins. `SCHEMA_VERSION` is 5 and older saves load with no best. "Go again" and
"Back to Learn" act only on a tap, and Enter does nothing on the summary. A 6-fact pool works, with
facts repeating but never back to back. **Resume rule:** leaving Practice mid-round (nav tab or page
hidden) throws the open question away uncounted with no penalty, and the round resumes: the gate says
"⚡ Keep going? You're on fact 7 of 15". Switching to Learn, changing mode or resetting drops an
unfinished round, which is not scored. Round tallies last for the page session only. New engine
functions are `newSprintRound`, `recordSprintRound`, `finishSprintRound`, `learnStage` and
`sprintStage`, and `applySprintAnswer` now also returns `prevMs`. Growth stages are used everywhere a
child looks: 🌰 Seed (box 0) → 🌱 Sprouting (1–2, peach `orange-200`, replacing rose) → 🌿 Growing (3,
amber) → 🌸 Blooming (4–5, emerald). They appear in the bar caption ("6 blooming · 9 growing · 1
sprouting"), the pill, the toasts ("7 × 8 is growing! 🌿", "7 × 8 bloomed! 🌸", "7 × 8 sprouted! 🌱"),
the map legend and cells, the inspector, the done card, the lock card and Settings. "Planted" became
"growing" everywhere (`masteryCounts().growing`, `#mastery-bar-growing`), and "Mastered" became
"Blooming" in child-facing text. Sprint stages are 🔒 Locked → ✨ Warming up (sprint box 0–1) → 💨 Quick
(2–3) → ⚡ Instant (4–5). The Sprint toast names a new stage, otherwise shows "Faster! ⚡ 1.2s" or
"⚡ 1.2s". Box numbers now appear only in the inspector's small "For grown-ups: Learn box 2 of 5" line.
At the user's request the purple "×" logo square was removed from the header. "⚡ Sprint" now fits on
one line at 375 px.

**Status (2026-11-28):** batch D (items 9, 10) implemented, not committed; 25/25 engine tests pass.
The page makes no network requests: the Play CDN script and the Google Fonts link are gone. Tailwind
v3.4.17 (the version the CDN served, with the default config, plus autoprefixer as the CDN had) is built
ahead of time and inlined between `/* TAILWIND:BEGIN */` and `/* TAILWIND:END */`, after the custom
`<style>` block, where the CDN injected it. **Rebuild after changing classes: `npm run build:css`**
(first time `npm install`; `-- --check` only reports whether it is up to date). `tools/build-css.mjs`
scans `index.html` itself, JS strings included, so runtime class strings are found as long as each
class is written whole (no `bg-${x}`). The fonts are self-hosted: the Latin variable woff2 files of
Fredoka (500–700) and Plus Jakarta Sans (400–700), both SIL OFL 1.1 from `@fontsource-variable`, are
inlined as base64 between `FONTS:BEGIN/END`. `index.html` grew from 98 KB to about 220 KB, still one
file that works opened directly. A computed-style diff of every element against `8a6cab4` (15 states:
Learn question and hints, correction, Map in both tiers with the inspector, Settings, done, Sprint gate,
question and summary) found no differences at 320, 375 and 1280 px, apart from two `-webkit-` names
inside `transition-property` that today's autoprefixer no longer adds. `navigator.storage.persist()` is
requested on start (skipped if already persisted; never throws). Settings has a "Save / restore
progress" card: "Download save file" (`mathsprout-progress-YYYY-MM-DD.json`) and "Copy save code"
(`MS1z:` + base64 of the gzipped JSON, about 900 characters for an Easy deck, or `MS1:` plain where
`CompressionStream` is missing). Restore takes a file or a pasted code (spaces and line breaks are
ignored), checks it with `Engine.importSave` (a `{ app: 'MathSprout', state }` wrapper or a bare saved
state, run through `migrate()`), then asks before replacing ("…save from 28 November 2026? It has 18
blooming, 14 growing and 18 sprouting facts…"). Bad input shows an error and changes nothing. New engine
exports are `exportSave` and `importSave`, and test 24 covers the round trip and refusals. Reset and
restore share `startOver()`. Item 9(d), a manifest and service worker, was **skipped**: a service worker
needs separate files served over http(s), which breaks the single-file, open-it-directly app, and it
needs icons plus cache versioning so children don't get stuck on old builds. With everything inlined,
the page already renders offline, and the save file or code covers storage loss. Item 10: each new
question is announced ("7 times 8", with the check-in note first when it shows), and so is a resumed
Learn question. Idle cards (gate, summary, done, locked) are announced from what they show when they
appear, with emoji stripped; result announcements are unchanged. The Learn/Sprint switch buttons and the
💡 hint button are 44 px tall (`min-h-[44px]`; the hint is also `text-sm px-4`). The header is 74 px
tall at every width from 320 to 430 px, with no overlap or sideways scroll, and the card's top row and
the toast moved down slightly to make room.

---

## 1. Schedule check-ins by calendar day, not by hours (core loop bug)

**Problem.** Box 3 is due `now + 20h`, and boxes 4 and 5 are due exactly 3, 7 or 21 days later
(`LEARN_TIME_INTERVALS_MS`). The done card says "Come back tomorrow to lock them in!", but a child who
practises at 7pm and comes back at 8am the next day has nothing due.

**Confirmed by simulation:** a child who answers all 81 facts quickly at 7pm on day 1 opens the app
at 8am on day 2 and gets `{done: true}` straight away. They see "Today's practice is done. You
answered 0 facts and mastered 0 new ones." Nothing can progress until 3pm. The same thing happens at
boxes 4 and 5: coming back on the right day but earlier in the day misses the check-in.
`nextCheckText()` already talks in calendar days ("check-in tomorrow"), so the Mastery Map and the
scheduler disagree with each other.

**Change.** Make `dueAt` the start of local day D+N, where N is 1, 3, 7 or 21, plus a minimum gap so
an 11:50pm session isn't "due" at 12:05am (for example, due = max(start of day D+N, answeredAt +
8h); tune the 8h). Add a helper next to `localDateKey` that adds days to a local midnight. Keep the
rule that a correct answer before `dueAt` changes nothing (`'early'`).

**Done when** the tests cover 7pm then 8am the next day (box 3 is due), 11:50pm then 12:05am (not
due) and a DST change, and the done card and Mastery Map wording match what the scheduler does.

## 2. Show progress on day 1 and stop saying "mastered 0"

**Problem.** Mastery needs a correct recall on a later day, so on day 1 the main progress bar
("Deck Mastery · Mastered 0 / 81") never moves, whatever the child does. The done card always says
"…and mastered 0 new ones" on day 1. Confirmed: a beginner's day 1 is 24 questions ending in
`mastered 0`, and a strong child's day 1 is 81 correct answers ending in `mastered 0`. This is the
first impression for every new user. On later days the app opens with no word of what is waiting
(`masteryCounts()` already works out `dueNow` and `workingSet`, but nothing shows them).

**Change.**
- Turn the Learn progress bar into a stacked bar: Mastered (box 4–5) / Waiting for tomorrow's check
  (box 3) / Learning (box 1–2), with a short caption such as "12 planted · 0 mastered". Planted
  facts then fill the bar visibly on day 1.
- Done card: say how many facts are ready for tomorrow's check, e.g. "You planted 8 facts today.
  Come back tomorrow to see if they stuck!" Only mention mastered facts when `today.learned > 0`.
- When a session starts with check-ins due, show "3 facts ready for a check-in" once, either as a
  short line on the first card or in the pill.

**Done when** a fresh profile sees the bar move during its first session, and the day-1 done card
never shows a zero.

## 3. Replace the correct-answer streak with a days-practised streak

**Problem.** The 🔥 streak counts correct answers in a row, is saved, and drops to 0 on any miss in
Learn (`applyLearnAnswer` lapse) or Sprint. Learn is supposed to be the "take your time, use a hint,
mistakes are fine" tier, and the gentle sky-blue correction banner and soft error sound back that
up. A big counter dropping to zero says the opposite and pushes children to avoid hard facts.
Meanwhile the thing the whole method depends on, coming back on another day, gets no reward at all.

**Change.** Store `lastPracticeDate` and `dayStreak`. The streak goes up the first time the child
answers a question on a new local day and resets if a day is skipped (or allow one free missed day,
which is kinder to children). Show it as "🔥 3 days". Keep the rising success pitch as a run counter
that lasts for the page session only and is never shown. Migrate the old `streak` field by dropping
it or setting `dayStreak` to 1 if they practised today.

**Done when** a wrong answer never lowers the visible streak, and coming back on consecutive days
raises it.

## 4. Introduce new facts in strategy order so hints build on known facts

**Problem.** New facts are sorted by `a + b` and picked at random from the first 10. Confirmed first
20: `1x1 2x1 4x1 1x4 3x2 2x2 1x2 4x2 5x1 4x3 1x5 1x6 6x1 1x3 3x1 5x2 2x6 2x3 3x4 2x4`. The fact
families get mixed together (4×3 comes before 1×6), and nothing makes sure the facts a hint relies
on are known first. The hints in `getHint()` are good derived-fact strategies (double, fives from
tens, nines from tens, double-double, double-plus-one, split at 5 or 10), but "Split 7 into 5 + 2:
5×8 = 40 and 2×8 = 16" only helps if 5×8 and 2×8 are already known.

**Change.** Give each fact an introduction rank by family, in roughly the order `getHint()` checks
them: ×1 → ×2 → ×10 (Hard mode) → ×5 → ×9 → ×4 → ×3 → the 6/7/8 facts that remain (split5), and
in Hard mode ×11/×12+ (split10) last. Sort the fresh facts by (family rank, product), take the first
few and introduce a fact's turnaround soon after it. Placement still works: a child who already
knows a fact gets the fast 'known' path whatever the order.

**Done when** a test shows that every fact whose hint uses split5 is introduced after the ×5 and ×2
facts it relies on, and Hard mode still introduces facts up to N.

## 5. Teach the strategy on the first miss, not the second

**Problem.** After a wrong answer the child sees only "Not quite! 7 × 8 = 56. Type 56 to keep
going." The strategy hint opens only on the *second* miss of a fact, and `missCounts` lives only for
the page session, so after a reload it is the first miss again. The hint button is hidden while
correcting. The moment the child has just got something wrong is the best time to teach the
strategy, and right now they only copy the answer. (Also, `ui.hintUsed = true` in `submitAnswer`
runs after the answer is recorded, so it does nothing.)

**Change.** On any Learn miss, open the hint drawer under the correction banner. Show the strategy
text with the final "?" replaced by the answer, plus the visual. The child still types the answer to
go on. Remove the second-miss branch and the dead `hintUsed` line, and drop `missCounts` if nothing
else uses it. Scheduling is unaffected because the miss is already recorded.

**Done when** the first wrong answer to 7×8 shows "Split 7 into 5 + 2 … 40 + 16 = 56" and the dots,
with the copy-the-answer step still required.

## 6. Don't give full credit after the child checks the answer on the Mastery Map

**Problem.** Every cell on the Mastery Map shows its product, unseen facts included. When a child
leaves a Learn question for the map, the same question comes back on return, and the answer then
counts as an unhinted correct one. `interrupted` only blocks the box 0 → 3 "known" jump. Confirmed:
an interrupted correct answer on a due box 3 fact returns `'mastered'`, and on a new fact moves it
to box 2. A child can look up the answer and earn mastery for it.

**Change.** In `switchTab`, if the Mastery Map opens while a Learn question is in `'answering'`, set
`ui.hintUsed = true` for that question (looking it up counts as a hint, so the fact is re-practised
soon). Keep today's behaviour for `visibilitychange`, since switching apps isn't checking the
answer. The pill or toast can say "Used a hint" so the child knows why there was no promotion.

**Done when** Practice (7×8 open) → Map → Practice → 56 gives the `'hinted'` outcome.

## 7. Make Sprint short rounds that end with a summary

**Problem.** Sprint is an endless stream of 3.5s questions with a countdown in tenths of a second
and no end point, no summary and no sense of getting better. Untimed recall builds fluency but
timed pressure can build anxiety. Sprint is already gated and optional, but with no end to a round
and nothing to measure against except the clock, it feels like a timed test.

**Change.** Run Sprint in rounds (say 15–20 facts) started from the existing gate. End each round
with a summary card: number correct, facts that got faster than their saved `sprintMs`, a personal
best, and a "Go again" / "Back to Learn" choice. Compare the child only with their own past rounds.
Hide the ticking tenths badge and keep the shrinking bar, which is enough to show time without the
pressure.

**Done when** a round ends on its own with a summary, and the next round starts only from a tap.

## 8. Replace "Box N" with names a child understands

**Problem.** Leitner box numbers reach the child everywhere: the pill ("Learning • Box 1", "Sprint
Box 3"), toasts ("Nice! +1 Box"), the legends ("Reviewing (Box 2–3)") and the inspector. A child has
no idea what Box 2 means, so "+1 Box" means nothing as praise. The struggling state is also shown
in rose red on the map, which reads as "wrong".

**Change.** Use a small set of named stages that suits the MathSprout theme, e.g. Seed (unseen) →
Sprout (learning, box 1–2) → Growing (waiting for its check, box 3) → Blooming (mastered, box 4–5),
with matching icons. Use the names in the pill, toasts ("Your 7×8 sprouted!"), legend and inspector.
Use a warm, neutral colour instead of red for "learning". Box numbers can stay in the inspector's
smaller text for parents.

**Done when** no text a child sees in Learn shows a bare box number.

## 9. Make it work offline and protect saved progress

**Problem.** (a) Styling comes from the Tailwind Play CDN at runtime (`cdn.tailwindcss.com`, which
Tailwind says is not for production) and the fonts from Google Fonts. With a weak or no connection
the app appears as unstyled HTML, and every load flashes unstyled content. (b) All progress is
stored only in `localStorage`. Safari can clear script-written storage for a site that hasn't been
used for 7 days, so a school holiday could wipe months of spaced practice, and there's no way to
move progress to another device.

**Change.**
- Build the Tailwind CSS once and inline it (or ship it as a local file). Self-host the fonts or
  fall back to system fonts. Watch for classes put together at runtime in JS (`PILL`, `TONE_CLASS`,
  `cellLook`, the button strings) and safelist them.
- Call `navigator.storage.persist()` on start.
- Add "Save / restore progress" in Settings: export the state as a file or a code that can be
  copied, and import it back through `Engine.migrate()`.
- Optional: a web app manifest and a small service worker so it can be installed on a tablet home
  screen. Installed web apps work offline and are exempt from Safari's 7-day storage clearing.

**Done when** the page renders fully with the network off (after the first visit, if you add the
service worker), and an exported save restores the same Mastery Map.

## 10. Two small accessibility fixes

- **Screen readers never hear the question.** `#sr-live` announces only results. In
  `beginQuestion`, call `announce(`${a} times ${b}`)` (and announce the idle cards' headings when
  they appear).
- **Small touch targets for young children.** The Learn/Sprint switch and the 💡 Visual Hint button
  are about 24–26px tall. Make them at least 44px (padding is enough), especially the hint button,
  which children need to reach easily.

---

### Considered and left out

These were looked at and judged not worth changing: treating 7×8 and 8×7 as separate facts (the
turnaround hint and the commutative boost already cover it), the 4.5s "already known" threshold,
the copy-the-answer correction loop (it is good), the mixed scheduling of due and new facts (it
works), Sprint errors not lowering the Learn box (timed misses are a noisy signal), and code layout
(the engine/UI split and the single owner of question flow are clean).
