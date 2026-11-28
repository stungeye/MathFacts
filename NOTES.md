# Working notes

Source review: `REVIEW-2026-11-28.md` (line refs as of `9cce121`).

## Decisions (2026-11-28)

- All of items 1–6 chosen.
- Item 1: the daily target is configurable: a grown-up setting (Modes → 🎯 Daily goal, 10–60 in steps of 5),
  saved as `state.dailyTarget`, default **30** (`CONFIG.DAILY_TARGET`). No schema bump: `migrate()`
  defaults/clamps it.
- Item 7: **cap Hard Mode at 12** (`N_MAX` 12, slider 10–12). Old saves with N > 12 load as 12; facts above 12
  stay in the save, unused.

## Status: all done, committed in 8568436 (not pushed)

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

- Push when asked.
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
