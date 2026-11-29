// MathSprout engine tests. Plain Node, no dependencies:  node tests/engine.test.mjs
// Loads the CONFIG and ENGINE sections out of index.html and runs them in node:vm.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

// Pin the time zone so the calendar-day and DST tests mean the same thing on every machine.
// (America/Toronto: DST starts 2026-03-08 and ends 2026-11-01.)
process.env.TZ = 'America/Toronto';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function between(start, end) {
  const i = html.indexOf(start);
  const j = html.indexOf(end);
  assert.ok(i >= 0 && j > i, `markers ${start} … ${end} not found in index.html`);
  return html.slice(i + start.length, j);
}
const configSrc = between('/* CONFIG:BEGIN */', '/* CONFIG:END */');
const engineSrc = between('/* ENGINE:BEGIN */', '/* ENGINE:END */');

// The sandbox has no DOM or storage, and the engine may not read the clock or randomness itself.
const ctx = vm.createContext({});
vm.runInContext(`
  Math.random = () => { throw new Error('engine called Math.random()'); };
  Date.now = () => { throw new Error('engine called Date.now()'); };
`, ctx);
const { CONFIG, Engine, HOUR, DAY } = vm.runInContext(
  `${configSrc}\n${engineSrc}\n;({ CONFIG, Engine, HOUR, DAY })`, ctx);

// ---------- helpers ----------
const plain = (x) => JSON.parse(JSON.stringify(x));   // strip vm-realm prototypes for deep equality
function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const T0 = new Date(2026, 10, 28, 9, 0, 0).getTime();   // 9:00 local time
const fresh = (now = T0) => Engine.migrate(null, now);
const key = (a, b) => `${a}x${b}`;
function setFact(s, a, b, props) {
  s.facts[key(a, b)] = { ...plain(Engine.getFact(s, a, b)), ...props };
  return s.facts[key(a, b)];
}
function learn(s, a, b, opts = {}) {
  return Engine.applyLearnAnswer(s, {
    a, b, correct: true, elapsedMs: 2000, hintUsed: false, interrupted: false, now: T0, ...opts,
  });
}
const box = (s, a, b) => Engine.getFact(s, a, b).box;
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();   // local time, month 1–12
const midnightAfter = (now, days) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime(); };
const sprint = (s, a, b, result, opts = {}) => Engine.applySprintAnswer(s, { a, b, result, now: T0, ...opts });
const learnFields = (f) => ({ box: f.box, dueTurn: f.dueTurn, dueAt: f.dueAt, attempts: f.attempts,
                              correct: f.correct, learnMs: f.learnMs });

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------- tests ----------
test('0. engine section is pure (no DOM, storage, clock or randomness)', () => {
  for (const banned of ['document', 'window', 'localStorage', 'Date.now', 'Math.random', 'performance']) {
    assert.ok(!engineSrc.includes(banned), `engine source mentions ${banned}`);
  }
  for (const name of ['createEmptyState', 'migrate', 'rollToday', 'getFact', 'isDue', 'selectNextFact',
    'applyLearnAnswer', 'sprintUnlocked', 'selectNextSprintFact', 'applySprintAnswer', 'getHint',
    'masteryCounts', 'localDateKey', 'newSprintRound', 'recordSprintRound', 'finishSprintRound',
    'learnStage', 'sprintStage']) {
    assert.equal(typeof Engine[name], 'function', `Engine.${name} missing`);
  }
});

test('1. new fact, fast and correct → box 3 due at the start of tomorrow, not served again today', () => {
  const s = fresh();
  const r = learn(s, 7, 8, { elapsedMs: 2000 });
  assert.equal(r.outcome, 'known');
  assert.equal(box(s, 7, 8), 3);
  assert.equal(Engine.getFact(s, 7, 8).dueAt, midnightAfter(T0, 1));
  assert.equal(s.today.newCount, 0, 'known facts do not use the daily budget');
  assert.equal(Engine.isDue(Engine.getFact(s, 7, 8), s, T0), false);
  for (let seed = 1; seed <= 300; seed++) {
    const pickd = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9, current: null });
    assert.ok(!(pickd.a === 7 && pickd.b === 8), `7×8 served again (seed ${seed})`);
  }
  // With nothing else eligible, it is still not served (done instead).
  const s2 = fresh();
  learn(s2, 1, 1);
  assert.deepEqual(plain(Engine.selectNextFact(s2, { now: T0, rng: mulberry32(1), max: 1 })), { done: true, reason: 'empty' });
});

test('2. two fast correct answers in one sitting cannot pass box 3', () => {
  const s = fresh();
  learn(s, 6, 7, { elapsedMs: 1500 });
  const r = learn(s, 6, 7, { elapsedMs: 1500, now: T0 + 60_000 });
  assert.equal(r.outcome, 'early');
  assert.equal(box(s, 6, 7), 3);
  for (let i = 0; i < 30; i++) learn(s, 6, 7, { elapsedMs: 1000, now: T0 + i * 10 * 60_000 });
  assert.equal(box(s, 6, 7), 3, 'cramming all day still stays at box 3');
});

test('3. wrong → correct later is box 2 at most; Mastered needs two different days', () => {
  const s = fresh();
  assert.equal(learn(s, 7, 8, { correct: false }).outcome, 'lapse');
  assert.equal(box(s, 7, 8), 1);
  assert.equal(Engine.getFact(s, 7, 8).dueTurn, s.learnTurn + 2);
  learn(s, 2, 2); learn(s, 3, 3);
  const r = learn(s, 7, 8, { elapsedMs: 1000 });
  assert.equal(r.outcome, 'promoted');
  assert.ok(box(s, 7, 8) <= 2);
  // Hammer it on the same day: never reaches box 4.
  const firstDay = Engine.localDateKey(T0);
  for (let i = 0; i < 20; i++) learn(s, 7, 8, { elapsedMs: 1000, now: T0 + i * 60_000 });
  assert.equal(box(s, 7, 8), 3);
  // Next day it can become Mastered.
  const later = Engine.getFact(s, 7, 8).dueAt;
  const r2 = learn(s, 7, 8, { now: later });
  assert.equal(r2.outcome, 'mastered');
  assert.equal(box(s, 7, 8), 4);
  assert.notEqual(Engine.localDateKey(later), firstDay);
});

test('4. a hint never promotes: 0→1, 2 stays 2, 3→2', () => {
  let s = fresh();
  assert.equal(learn(s, 7, 8, { hintUsed: true }).outcome, 'hinted');
  assert.equal(box(s, 7, 8), 1);
  assert.equal(s.today.newCount, 1);
  s = fresh(); setFact(s, 7, 8, { box: 2, dueTurn: 0 });
  assert.equal(learn(s, 7, 8, { hintUsed: true }).outcome, 'hinted');
  assert.equal(box(s, 7, 8), 2);
  assert.equal(Engine.getFact(s, 7, 8).dueTurn, s.learnTurn + 2);
  s = fresh(); setFact(s, 7, 8, { box: 3, dueAt: T0 - 1 });
  assert.equal(learn(s, 7, 8, { hintUsed: true }).outcome, 'hinted');
  assert.equal(box(s, 7, 8), 2);
  for (let b0 = 0; b0 <= 5; b0++) {
    for (const due of [true, false]) {
      s = fresh(); setFact(s, 6, 7, { box: b0, dueTurn: due ? 0 : 99, dueAt: due ? T0 - 1 : T0 + DAY });
      const r = learn(s, 6, 7, { hintUsed: true, elapsedMs: 500 });
      assert.equal(r.outcome, 'hinted');
      assert.ok(box(s, 6, 7) <= Math.max(b0, 1), `box ${b0} with hint went to ${box(s, 6, 7)}`);
    }
  }
  s = fresh(); learn(s, 6, 7, { correct: false }); learn(s, 6, 7, { hintUsed: true });
  assert.equal(s.dayStreak, 1, 'misses and hints still count as practising today');
});

test('5. box 3 answered before dueAt → unchanged (early)', () => {
  const s = fresh();
  setFact(s, 7, 8, { box: 3, dueAt: T0 + 10 * HOUR });
  const r = learn(s, 7, 8);
  assert.equal(r.outcome, 'early');
  assert.equal(box(s, 7, 8), 3);
  assert.equal(Engine.getFact(s, 7, 8).dueAt, T0 + 10 * HOUR);
});

test('6. due box 3 → 4 (day +3, mastered), 4 → 5 (day +7), 5 → 5 (day +21), all at local midnight', () => {
  const s = fresh();
  setFact(s, 7, 8, { box: 3, dueAt: T0 - 1 });
  assert.equal(learn(s, 7, 8).outcome, 'mastered');
  assert.equal(box(s, 7, 8), 4);
  assert.equal(Engine.getFact(s, 7, 8).dueAt, at(2026, 12, 1));
  assert.equal(s.today.learned, 1);
  setFact(s, 7, 8, { box: 4, dueAt: T0 });
  assert.equal(learn(s, 7, 8).outcome, 'promoted');
  assert.equal(box(s, 7, 8), 5);
  assert.equal(Engine.getFact(s, 7, 8).dueAt, at(2026, 12, 5));
  setFact(s, 7, 8, { box: 5, dueAt: T0 });
  assert.equal(learn(s, 7, 8).outcome, 'promoted');
  assert.equal(box(s, 7, 8), 5);
  assert.equal(Engine.getFact(s, 7, 8).dueAt, at(2026, 12, 19));
  assert.equal(s.today.learned, 1);
});

test('7. working-set cap: 6 facts in boxes 1–2 and none due → never "new"', () => {
  const s = fresh();
  [[2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]].forEach(([a, b], i) =>
    setFact(s, a, b, { box: 1 + (i % 2), dueTurn: 50 + i }));
  for (let seed = 1; seed <= 300; seed++) {
    const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9 });
    assert.notEqual(r.kind, 'new');
    assert.equal(r.kind, 'working');
  }
  assert.equal(plain(Engine.selectNextFact(s, { now: T0, rng: mulberry32(1), max: 9 })).a, 2,
    'smallest dueTurn first');
});

test('8. daily budget of 8 not-yet-known new facts; known facts are free; resets next day', () => {
  const s = fresh();
  const slow = [[2, 3], [2, 4], [2, 5], [2, 6], [2, 7], [2, 8], [2, 9], [3, 2]];
  for (const [a, b] of slow) learn(s, a, b, { elapsedMs: 8000 });
  assert.equal(s.today.newCount, 8);
  const known = [[4, 4], [4, 5], [4, 6], [4, 7], [4, 8]];
  for (const [a, b] of known) learn(s, a, b, { elapsedMs: 1000 });
  assert.equal(s.today.newCount, 8, 'placement-known facts do not count');
  // Empty the working set (pretend they progressed) so only the budget is in the way.
  for (const [a, b] of [...slow, ...known]) setFact(s, a, b, { box: 3, dueAt: T0 + 5 * DAY });
  for (let seed = 1; seed <= 300; seed++) {
    const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9 });
    assert.notEqual(r.kind, 'new');
  }
  const tomorrow = T0 + 16 * HOUR;   // 01:00 the next day: a new date, nothing due yet
  const r = Engine.selectNextFact(s, { now: tomorrow, rng: mulberry32(7), max: 9 });
  assert.equal(r.kind, 'new');
  assert.equal(s.today.newCount, 0);
  assert.equal(s.today.date, Engine.localDateKey(tomorrow));
});

test('9. done when nothing is due, working set empty and budget used; extra practice serves early facts', () => {
  const s = fresh();
  Engine.rollToday(s, T0);
  s.today.newCount = CONFIG.NEW_PER_DAY;
  setFact(s, 7, 8, { box: 3, dueAt: T0 + 10 * HOUR });
  setFact(s, 6, 6, { box: 4, dueAt: T0 + 2 * DAY });
  assert.deepEqual(plain(Engine.selectNextFact(s, { now: T0, rng: mulberry32(3), max: 9 })), { done: true, reason: 'empty' });
  const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(3), max: 9, extraPractice: true });
  assert.equal(r.kind, 'extra');
  assert.ok((r.a === 7 && r.b === 8) || (r.a === 6 && r.b === 6));
  // A fact that becomes due later comes first, even in extra practice.
  const r2 = Engine.selectNextFact(s, { now: T0 + 11 * HOUR, rng: mulberry32(3), max: 9, extraPractice: true });
  assert.equal(r2.kind, 'due');
  assert.deepEqual([r2.a, r2.b], [7, 8]);
});

test('10. commutative boost moves a box-1 partner to box 2 only', () => {
  let s = fresh();
  setFact(s, 7, 8, { box: 1, dueTurn: 0 });
  setFact(s, 8, 7, { box: 1, dueTurn: 0 });
  const r = learn(s, 7, 8);
  assert.equal(r.outcome, 'promoted');
  assert.equal(box(s, 8, 7), 2);
  assert.equal(Engine.getFact(s, 8, 7).dueTurn, s.learnTurn + 6);
  // Partner at box 0 is untouched (and not stored).
  s = fresh(); setFact(s, 7, 8, { box: 1, dueTurn: 0 });
  learn(s, 7, 8);
  assert.equal(s.facts[key(8, 7)], undefined);
  // Partner at box 2 or 3 is untouched.
  for (const pb of [2, 3]) {
    s = fresh(); setFact(s, 7, 8, { box: 1, dueTurn: 0 });
    const before = plain(setFact(s, 8, 7, { box: pb, dueTurn: 3, dueAt: T0 + DAY }));
    learn(s, 7, 8);
    assert.deepEqual(plain(Engine.getFact(s, 8, 7)), before);
  }
  // No boost on a miss or a hint.
  s = fresh(); setFact(s, 7, 8, { box: 1, dueTurn: 0 }); setFact(s, 8, 7, { box: 1, dueTurn: 0 });
  learn(s, 7, 8, { hintUsed: true });
  assert.equal(box(s, 8, 7), 1);
});

test('11. Sprint unlock at 6 mastered facts; misses and timeouts → sprint box 1; Learn box untouched', () => {
  const s = fresh();
  const facts = [[2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]];
  facts.slice(0, 5).forEach(([a, b]) => setFact(s, a, b, { box: 4, dueAt: T0 + DAY, attempts: 3, correct: 3, learnMs: 2000 }));
  assert.equal(Engine.sprintUnlocked(s, 9), false);
  setFact(s, 7, 8, { box: 5, dueAt: T0 + DAY, attempts: 4, correct: 3, learnMs: 2500 });
  assert.equal(Engine.sprintUnlocked(s, 9), true);
  setFact(s, 9, 9, { box: 3, dueAt: T0 });
  const pickd = Engine.selectNextSprintFact(s, { rng: mulberry32(1), max: 9 });
  assert.ok(Engine.getFact(s, pickd.a, pickd.b).box >= 4, 'only unlocked facts are sprinted');

  const before = learnFields(Engine.getFact(s, 7, 8));
  let r = sprint(s, 7, 8, 'correct', { elapsedMs: 1400 });
  assert.equal(r.fact.sprintBox, 1);
  assert.equal(r.fact.sprintDueTurn, s.sprintTurn + CONFIG.SPRINT_INTERVALS[1]);
  assert.equal(r.fact.sprintMs, 1400);
  assert.equal(s.dayStreak, 1, 'a Sprint answer counts as practising today');
  sprint(s, 7, 8, 'correct', { elapsedMs: 1000 });
  assert.equal(Engine.getFact(s, 7, 8).sprintBox, 2);
  assert.equal(Engine.getFact(s, 7, 8).sprintMs, 1200);
  r = sprint(s, 7, 8, 'wrong', { elapsedMs: 2000 });
  assert.equal(r.fact.sprintBox, 1);
  assert.equal(r.fact.sprintDueTurn, s.sprintTurn + 2);
  assert.equal(s.dayStreak, 1, 'a Sprint miss does not lower the streak');
  sprint(s, 7, 8, 'correct', { elapsedMs: 1000 });
  sprint(s, 7, 8, 'timeout');
  assert.equal(Engine.getFact(s, 7, 8).sprintBox, 1);
  assert.equal(s.sprintTurn, 5);
  // Learn's box and counts are untouched; only the wrong answer brought its check-in forward (test 26).
  assert.deepEqual({ ...learnFields(Engine.getFact(s, 7, 8)), dueAt: before.dueAt }, before);
  assert.equal(s.learnTurn, 0);
  // No commutative boost in Sprint.
  setFact(s, 8, 7, { box: 4, dueAt: T0 + DAY });
  sprint(s, 7, 8, 'correct', { elapsedMs: 900 });
  assert.equal(Engine.getFact(s, 8, 7).sprintBox, 0);
});

test('12. selection never repeats `current` when another candidate exists', () => {
  // a) many candidates
  let s = fresh();
  setFact(s, 7, 8, { box: 1, dueTurn: 0 });
  setFact(s, 3, 4, { box: 1, dueTurn: 0 });
  for (let seed = 1; seed <= 300; seed++) {
    const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9, current: { a: 7, b: 8 } });
    assert.ok(!(r.a === 7 && r.b === 8));
  }
  // b) only current qualifies in steps 1–3, but a box-3+ fact exists → spacer
  s = fresh(); Engine.rollToday(s, T0); s.today.newCount = CONFIG.NEW_PER_DAY;
  setFact(s, 1, 2, { box: 1, dueTurn: 0 });
  setFact(s, 2, 1, { box: 3, dueAt: T0 + DAY });
  let r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(1), max: 2, current: { a: 1, b: 2 } });
  assert.equal(r.kind, 'extra');
  assert.deepEqual([r.a, r.b], [2, 1]);
  // c) current is the only candidate anywhere → it is served
  s = fresh(); setFact(s, 1, 1, { box: 1, dueTurn: 0 });
  r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(1), max: 1, current: { a: 1, b: 1 } });
  assert.deepEqual([r.a, r.b, r.kind], [1, 1, 'due']);
  // d) fuzz: random states with ≥2 working-set facts
  const rng = mulberry32(42);
  for (let i = 0; i < 300; i++) {
    s = fresh();
    s.learnTurn = Math.floor(rng() * 20);
    if (rng() < 0.5) { Engine.rollToday(s, T0); s.today.newCount = CONFIG.NEW_PER_DAY; }
    for (let k = 0; k < 15; k++) {
      const a = 1 + Math.floor(rng() * 9), b = 1 + Math.floor(rng() * 9), bx = Math.floor(rng() * 6);
      setFact(s, a, b, { box: bx, dueTurn: Math.floor(rng() * 30), dueAt: T0 + (rng() - 0.5) * 2 * DAY });
    }
    setFact(s, 2, 2, { box: 1, dueTurn: 5 }); setFact(s, 3, 3, { box: 2, dueTurn: 9 });
    const cur = rng() < 0.5 ? { a: 2, b: 2 } : { a: 3, b: 3 };
    const extraPractice = rng() < 0.5;
    r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(i), max: 9, current: cur, extraPractice });
    assert.ok(!r.done);
    assert.ok(!(r.a === cur.a && r.b === cur.b), `repeated current in fuzz case ${i}`);
  }
  // Sprint
  s = fresh();
  [[2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]].forEach(([a, b]) => setFact(s, a, b, { box: 4 }));
  for (let seed = 1; seed <= 300; seed++) {
    r = Engine.selectNextSprintFact(s, { rng: mulberry32(seed), max: 9, current: { a: 7, b: 8 } });
    assert.ok(!(r.a === 7 && r.b === 8));
  }
  s = fresh(); setFact(s, 3, 4, { box: 4 });
  r = Engine.selectNextSprintFact(s, { rng: mulberry32(1), max: 9, current: { a: 3, b: 4 } });
  assert.deepEqual([r.a, r.b], [3, 4]);
});

function assertValidState(s) {
  assert.equal(s.schemaVersion, CONFIG.SCHEMA_VERSION);
  assert.equal(s.streak, undefined, 'the old correct-answers streak is gone');
  assert.ok(s.lastPracticeDate === '' || /^\d{4}-\d{2}-\d{2}$/.test(s.lastPracticeDate));
  assert.ok(['learn', 'sprint'].includes(s.tier));
  assert.ok(['easy', 'hard'].includes(s.mode));
  assert.ok(Number.isInteger(s.customN) && s.customN >= CONFIG.N_MIN && s.customN <= CONFIG.N_MAX);
  assert.equal(typeof s.soundOn, 'boolean');
  for (const k of ['dayStreak', 'learnTurn', 'sprintTurn']) assert.ok(Number.isFinite(s[k]), k);
  assert.match(s.today.date, /^\d{4}-\d{2}-\d{2}$/);
  for (const k of ['newCount', 'answered', 'learned']) assert.ok(Number.isFinite(s.today[k]), k);
  assert.equal(typeof s.facts, 'object');
  for (const [k, f] of Object.entries(s.facts)) {
    assert.match(k, /^\d{1,2}x\d{1,2}$/);
    const { recheck, ...nums } = f;
    for (const v of Object.values(nums)) assert.ok(Number.isFinite(v), `${k} has a non-finite field`);
    assert.ok(recheck === undefined || (recheck === true && f.box >= 4), `${k} recheck`);
    assert.ok(f.box >= 0 && f.box <= 5 && f.sprintBox >= 0 && f.sprintBox <= 5);
  }
}

test('13. migrate: v2 upgrade, garbage, bad keys, v3 round trip', () => {
  const v2 = {
    tier: 'sprint', mode: 'hard', customN: 15, streak: 3, turnCounter: 40, sprintTurnCounter: 12,
    facts: {
      '7x8': { box: 4, dueTurn: 50, sprintBox: 3, sprintDueTurn: 20, attempts: 5, correct: 4, avgMs: 2500 },
      '3x3': { box: 3, dueTurn: 60, sprintBox: 0, sprintDueTurn: 0, attempts: 2, correct: 2, avgMs: 1800 },
      '5x5': { box: 5, dueTurn: 90, sprintBox: 5, sprintDueTurn: 70, attempts: 9, correct: 9, avgMs: 1200 },
      '2x3': { box: 1, dueTurn: 42, sprintBox: 0, sprintDueTurn: 0, attempts: 1, correct: 0, avgMs: 0 },
      '6x2': { box: 2, dueTurn: 45, sprintBox: 0, sprintDueTurn: 0, attempts: 2, correct: 1, avgMs: 3000 },
      '1x1': { box: 0, dueTurn: 0, sprintBox: 0, sprintDueTurn: 0, attempts: 0, correct: 0, avgMs: 0 },
    },
  };
  const now = T0;
  const s = Engine.migrate(JSON.parse(JSON.stringify(v2)), now);
  assertValidState(s);
  assert.equal(s.tier, 'sprint'); assert.equal(s.mode, 'hard'); assert.equal(s.customN, CONFIG.N_MAX, 'an old N above the cap loads as the cap');
  assert.equal(s.dayStreak, 0); assert.equal(s.learnTurn, 40); assert.equal(s.sprintTurn, 12);
  for (const [k, f] of Object.entries(v2.facts)) {
    const m = s.facts[k] || Engine.getFact(s, ...k.split('x').map(Number));
    assert.equal(m.box, f.box, `${k} box`);
    assert.equal(m.sprintBox, f.sprintBox, `${k} sprintBox`);
    assert.equal(m.sprintDueTurn, f.sprintDueTurn, `${k} sprintDueTurn`);
    assert.equal(m.attempts, f.attempts);
    assert.equal(m.correct, f.correct);
    assert.equal(m.learnMs, f.avgMs);
    assert.equal(m.sprintMs, 0);
    if (f.box >= 3) assert.equal(m.dueAt, now, `${k} due now`);
    if (f.box === 1 || f.box === 2) assert.equal(m.dueTurn, f.dueTurn);
  }
  assert.equal(s.facts['1x1'], undefined, 'untouched v2 placeholders are dropped');

  for (const raw of [null, undefined, 'garbage', 42, [], { facts: 5 }, { customN: 1000 }, { customN: -3 },
    { tier: 'x', mode: 7, streak: 'a', soundOn: 'yes', today: 'nope',
      facts: { '7x8': { box: 99, attempts: 'NaN', dueAt: Infinity, sprintBox: -4 }, '2x2': null, '3x3': [1] } }]) {
    const m = Engine.migrate(raw, now);
    assertValidState(m);
  }
  assert.equal(Engine.migrate({ customN: 1000 }, now).customN, CONFIG.N_MAX);
  assert.equal(Engine.migrate({ facts: 5 }, now).customN, CONFIG.N_DEFAULT);
  const odd = Engine.migrate({ tier: 'x', facts: { '7x8': { box: 99, attempts: 'NaN', dueAt: Infinity } } }, now);
  assert.equal(odd.tier, 'learn');
  assert.equal(odd.facts['7x8'].box, 5);
  assert.equal(odd.facts['7x8'].attempts, 0);

  const bad = Engine.migrate({ schemaVersion: 3, facts: {
    abc: { box: 1 }, '0x5': { box: 1 }, '26x1': { box: 1 }, '7x8x9': { box: 1 }, '100x2': { box: 1 },
    '07x8': { box: 1 }, '7x8': { box: 2, dueTurn: 4 }, '25x25': { box: 1 },
  } }, now);
  assert.deepEqual(Object.keys(bad.facts).sort(), ['25x25', '7x8']);

  // v3 round trip: build real progress through the engine.
  const v3 = fresh();
  v3.mode = 'hard'; v3.customN = 11; v3.soundOn = false; v3.tier = 'sprint';
  learn(v3, 7, 8); learn(v3, 3, 4, { correct: false }); learn(v3, 12, 13, { elapsedMs: 9000 });
  setFact(v3, 9, 9, { box: 4, dueAt: T0 + 3 * DAY, sprintBox: 2, sprintDueTurn: 7, sprintMs: 1300 });
  sprint(v3, 9, 9, 'correct', { elapsedMs: 1100 });
  assert.equal(v3.dayStreak, 1);
  const json = JSON.parse(JSON.stringify(v3));
  assert.deepEqual(plain(Engine.migrate(json, T0 + 5 * DAY)), json);
});

test('14. hints never state the product; visuals match the strategy and fit', () => {
  const s = fresh();
  for (let a = 1; a <= 25; a++) {
    for (let b = 1; b <= 25; b++) {
      const h = Engine.getHint(s, a, b);
      assert.ok(h.strategy && h.text && h.visual, `${a}×${b} hint incomplete`);
      if (a === 1 || b === 1) continue;
      const p = a * b;
      assert.ok(!new RegExp(`\\b${p}\\b`).test(h.text), `${a}×${b} hint states ${p}: "${h.text}"`);
      assert.ok(h.text.trim().endsWith('?'), `${a}×${b} hint does not end with a question`);
      const v = h.visual;
      if (v.type === 'dots') assert.ok(v.rows <= 10 && v.cols <= 12, `${a}×${b} grid too big`);
      if (v.type === 'area') {
        assert.ok(['split10', 'split5'].includes(h.strategy));
        assert.equal(v.parts.length, 2);
        assert.equal(v.parts[0].value + v.parts[1].value, p);
      }
    }
  }
  const tonesAlong = (v, axis) => {
    const len = axis === 'row' ? v.rows : v.cols;
    const tones = Array(len).fill(null);
    for (const g of v.groups) {
      assert.equal(g.axis, axis);
      for (let i = g.from; i < g.to; i++) { assert.equal(tones[i], null, 'groups overlap'); tones[i] = g.tone; }
    }
    assert.ok(tones.every((t) => t !== null), 'groups do not cover the grid');
    return tones.join(',');
  };
  const rep = (t, n) => Array(n).fill(t);
  for (let a = 1; a <= 10; a++) {
    for (let b = 1; b <= 10; b++) {
      const h = Engine.getHint(s, a, b);
      const v = h.visual;
      const tag = `${a}×${b} (${h.strategy})`;
      assert.equal(v.type, 'dots', tag);
      assert.ok(v.rows <= 10 && v.cols <= 12, tag);
      const rule = { double: 2, fives: 5, nines: 9, 'double-double': 4, 'double-plus': 3 }[h.strategy];
      if (rule) {
        const axis = a === rule ? 'row' : 'col';
        const n = a === rule ? b : a;
        const count = { 2: 2, 5: 10, 9: 10, 4: 4, 3: 3 }[rule];
        assert.equal(axis === 'row' ? v.rows : v.cols, count, tag);
        assert.equal(axis === 'row' ? v.cols : v.rows, n, tag);
        const expected = {
          2: ['a', 'b'], 5: [...rep('a', 5), ...rep('faded', 5)], 9: [...rep('a', 9), 'faded'],
          4: ['a', 'a', 'b', 'b'], 3: ['a', 'a', 'b'],
        }[rule];
        assert.equal(tonesAlong(v, axis), expected.join(','), tag);
      } else if (h.strategy === 'split5') {
        assert.deepEqual([v.rows, v.cols], [a, b], tag);
        const splitFirst = (a - 5) <= (b - 5);
        const axis = splitFirst ? 'row' : 'col';
        const f = splitFirst ? a : b;
        assert.equal(tonesAlong(v, axis), [...rep('a', 5), ...rep('b', f - 5)].join(','), tag);
        assert.ok(h.text.startsWith(`Split ${f} into 5 + ${f - 5}`), tag);
      } else {
        assert.ok(['ones', 'tens'].includes(h.strategy), tag);
        assert.deepEqual([v.rows, v.cols], [a, b], tag);
        assert.equal(new Set(v.groups.map((g) => g.tone)).size, 1, `${tag} should be one tone`);
      }
    }
  }
  // Specific cases from the manual checks.
  assert.equal(Engine.getHint(s, 6, 8).text, 'Split 6 into 5 + 1: 5 × 8 = 40 and 1 × 8 = 8. Add them: 40 + 8 = ?');
  assert.equal(Engine.getHint(s, 9, 9).strategy, 'nines');
  assert.equal(Engine.getHint(s, 4, 6).strategy, 'double-double');
  const h1314 = Engine.getHint(s, 13, 14);
  assert.equal(h1314.text, 'Split 13 into 10 + 3: 10 × 14 = 140 and 3 × 14 = 42. Add them: 140 + 42 = ?');
  assert.deepEqual(plain(h1314.visual), { type: 'area', parts: [{ label: '10 × 14', value: 140 }, { label: '3 × 14', value: 42 }] });
  const h127 = Engine.getHint(s, 12, 7);
  assert.equal(h127.strategy, 'split10');
  assert.equal(h127.visual.type, 'area');
  const h712 = Engine.getHint(s, 7, 12);
  assert.equal(h712.visual.type, 'dots');
  assert.equal(tonesAlong(h712.visual, 'col'), [...rep('a', 10), 'b', 'b'].join(','));
  assert.equal(Engine.getHint(s, 5, 14).visual.type, 'none');
  // Turnaround uses the partner's Learn box.
  setFact(s, 8, 7, { box: 3, dueAt: T0 + DAY });
  const ta = Engine.getHint(s, 7, 8);
  assert.equal(ta.strategy, 'turnaround');
  // Names the question, then the partner the child already knows.
  assert.equal(ta.text, 'Turn it around! 7 × 8 is the same as 8 × 7, and you already know 8 × 7.');
  // Times 10 is place value ("n tens"), never "put a zero on the end".
  assert.equal(Engine.getHint(fresh(), 10, 7).text, 'Times 10: 7 tens make ?');
  assert.equal(Engine.getHint(fresh(), 4, 10).text, 'Times 10: 4 tens make ?');
});

test('15. selection stays inside 1..max, including after Hard (15) → Easy', () => {
  const s = fresh();
  setFact(s, 12, 13, { box: 1, dueTurn: 0 });
  setFact(s, 14, 2, { box: 3, dueAt: T0 - 1 });
  setFact(s, 15, 15, { box: 2, dueTurn: 0 });
  let sawBig = false;
  for (let seed = 1; seed <= 200; seed++) {
    const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 15 });
    assert.ok(r.a >= 1 && r.a <= 15 && r.b >= 1 && r.b <= 15);
    if (r.a > 9 || r.b > 9) sawBig = true;
  }
  assert.ok(sawBig);
  // Fill the 1..9 deck so lots of states are exercised, then switch to Easy.
  for (let seed = 1; seed <= 300; seed++) {
    const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9, extraPractice: seed % 2 === 0 });
    if (r.done) continue;
    assert.ok(r.a <= 9 && r.b <= 9, `served ${r.a}×${r.b} in Easy`);
    learn(s, r.a, r.b, { correct: seed % 3 !== 0, elapsedMs: 3000 + (seed % 4) * 1000 });
  }
  setFact(s, 11, 4, { box: 5, dueAt: T0 }); setFact(s, 12, 12, { box: 4 });
  for (let seed = 1; seed <= 100; seed++) {
    const r = Engine.selectNextSprintFact(s, { rng: mulberry32(seed), max: 9 });
    if (r) assert.ok(r.a <= 9 && r.b <= 9);
  }
  const c = Engine.masteryCounts(s, 9, T0);
  assert.equal(c.total, 81);
  assert.ok(c.mastered <= 81 && c.workingSet <= 81);
});

test('16. check-ins go by calendar day, with a minimum gap after the answer', () => {
  // The review's case: everything answered fast at 7pm, back at 8am the next day.
  let s = fresh(at(2026, 11, 28, 19));
  for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) learn(s, a, b, { now: at(2026, 11, 28, 19), elapsedMs: 1500 });
  assert.equal(Engine.getFact(s, 7, 8).dueAt, at(2026, 11, 29, 1), '7pm + the 6 h gap: 1am, well before breakfast');
  const morning = Engine.selectNextFact(s, { now: at(2026, 11, 29, 8), rng: mulberry32(1), max: 9 });
  assert.equal(morning.kind, 'due', '8am the next day finds the box-3 facts due');
  assert.equal(learn(s, morning.a, morning.b, { now: at(2026, 11, 29, 8) }).outcome, 'mastered');

  // 11:50pm → 12:05am is not a new day's check-in; the gap (6 h) holds it back.
  s = fresh(at(2026, 11, 28, 23, 50));
  learn(s, 6, 7, { now: at(2026, 11, 28, 23, 50) });
  const f = Engine.getFact(s, 6, 7);
  assert.equal(f.dueAt, at(2026, 11, 28, 23, 50) + CONFIG.MIN_CHECK_GAP_MS);
  assert.equal(Engine.isDue(f, s, at(2026, 11, 29, 0, 5)), false);
  assert.equal(learn(s, 6, 7, { now: at(2026, 11, 29, 0, 5) }).outcome, 'early', 'early answers change nothing');
  assert.equal(Engine.getFact(s, 6, 7).dueAt, f.dueAt);
  assert.equal(Engine.isDue(f, s, at(2026, 11, 29, 7)), true, 'due by breakfast');
  // A late answer on box 4/5 still lands on day D+N's midnight (the gap is far smaller than N days).
  setFact(s, 6, 7, { box: 3, dueAt: at(2026, 11, 29, 23) });
  learn(s, 6, 7, { now: at(2026, 11, 29, 23, 50) });
  assert.equal(Engine.getFact(s, 6, 7).dueAt, at(2026, 12, 2));
  assert.equal(Engine.isDue(Engine.getFact(s, 6, 7), s, at(2026, 12, 1, 23, 59)), false);

  // DST: due times stay on local midnight across 23 h and 25 h days.
  assert.notEqual(new Date(at(2026, 3, 7, 12)).getTimezoneOffset(), new Date(at(2026, 3, 9, 12)).getTimezoneOffset(),
    'test zone should have a DST change on 2026-03-08');
  s = fresh(at(2026, 3, 7, 17));
  learn(s, 3, 4, { now: at(2026, 3, 7, 17) });
  assert.equal(Engine.getFact(s, 3, 4).dueAt, at(2026, 3, 8));
  setFact(s, 3, 4, { box: 3, dueAt: at(2026, 3, 7) });
  learn(s, 3, 4, { now: at(2026, 3, 7, 22) });
  const spring = Engine.getFact(s, 3, 4).dueAt;
  assert.equal(spring, at(2026, 3, 10));
  assert.notEqual(spring, at(2026, 3, 7) + 3 * DAY, 'not midnight + 72 h (that is 1am after spring forward)');
  assert.equal(new Date(spring).getHours(), 0);
  s = fresh(at(2026, 10, 31, 19));
  setFact(s, 3, 4, { box: 3, dueAt: at(2026, 10, 31) });
  learn(s, 3, 4, { now: at(2026, 10, 31, 19) });
  const fall = Engine.getFact(s, 3, 4).dueAt;
  assert.equal(fall, at(2026, 11, 3));
  assert.equal(new Date(fall).getHours(), 0);
  assert.equal(Engine.localDateKey(fall), '2026-11-03');
  // Late answer on the fall-back night: the gap is real elapsed time.
  learn(s, 8, 8, { now: at(2026, 10, 31, 23, 30) });
  assert.equal(Engine.getFact(s, 8, 8).dueAt, at(2026, 10, 31, 23, 30) + 6 * HOUR);
  assert.equal(Engine.isDue(Engine.getFact(s, 8, 8), s, at(2026, 11, 1, 8)), true);
  assert.equal(Engine.localMidnightPlusDays(at(2026, 3, 8, 12), 1) - at(2026, 3, 8), 23 * HOUR);
  assert.equal(Engine.localMidnightPlusDays(at(2026, 11, 1, 12), 1) - at(2026, 11, 1), 25 * HOUR);
});

test('17. days-practised streak: up once per new day, one skipped day forgiven, misses never lower it', () => {
  const day = (d, h = 17) => at(2026, 11, d, h);
  const s = fresh(day(1));
  assert.equal(Engine.currentDayStreak(s, day(1)), 0);
  learn(s, 2, 3, { now: day(1) });
  assert.equal(s.dayStreak, 1); assert.equal(s.lastPracticeDate, '2026-11-01');
  for (let i = 0; i < 10; i++) learn(s, 7, 8, { now: day(1, 18), correct: false });
  assert.equal(s.dayStreak, 1, 'more answers the same day, wrong ones included, change nothing');
  learn(s, 7, 8, { now: day(2), correct: false });
  assert.equal(s.dayStreak, 2, 'a wrong answer on a new day still counts as practising');
  // Skip day 3: the streak survives.
  assert.equal(Engine.currentDayStreak(s, day(4)), 2);
  sprint(s, 7, 8, 'wrong', { now: day(4) });
  assert.equal(s.dayStreak, 3);
  // Skip days 5 and 6: it resets.
  assert.equal(Engine.currentDayStreak(s, day(6)), 3);
  assert.equal(Engine.currentDayStreak(s, day(7)), 0);
  learn(s, 2, 3, { now: day(7) });
  assert.equal(s.dayStreak, 1);
  // Just before and after midnight are different days; DST nights are fine.
  learn(s, 2, 3, { now: at(2026, 11, 7, 23, 59) });
  learn(s, 2, 3, { now: at(2026, 11, 8, 0, 1) });
  assert.equal(s.dayStreak, 2);
  const d = fresh(at(2026, 3, 7, 23));
  learn(d, 2, 3, { now: at(2026, 3, 7, 23) });
  learn(d, 2, 3, { now: at(2026, 3, 8, 23) });
  assert.equal(d.dayStreak, 2);
  // Clock moved backwards (e.g. ?debugDays removed): left alone.
  learn(s, 2, 3, { now: at(2026, 11, 2) });
  assert.equal(s.dayStreak, 2); assert.equal(s.lastPracticeDate, '2026-11-08');

  // Migration from v3: the old correct-answers streak is dropped; practising today means 1 day.
  const today = Engine.localDateKey(T0);
  let m = Engine.migrate({ schemaVersion: 3, streak: 12, today: { date: today, newCount: 1, answered: 5, learned: 0 } }, T0);
  assert.equal(m.dayStreak, 1); assert.equal(m.lastPracticeDate, today); assert.equal(m.streak, undefined);
  m = Engine.migrate({ schemaVersion: 3, streak: 12, today: { date: '2026-11-20', newCount: 1, answered: 5, learned: 0 } }, T0);
  assert.equal(m.dayStreak, 0); assert.equal(m.lastPracticeDate, '');
  m = Engine.migrate({ schemaVersion: 3, streak: 12, today: { date: today, newCount: 0, answered: 0, learned: 0 } }, T0);
  assert.equal(m.dayStreak, 0);
  m = Engine.migrate({ schemaVersion: 4, dayStreak: 9, lastPracticeDate: 'yesterday' }, T0);
  assert.equal(m.dayStreak, 0); assert.equal(m.lastPracticeDate, '');
  m = Engine.migrate({ schemaVersion: 4, dayStreak: 9, lastPracticeDate: '2026-11-27' }, T0);
  assert.equal(m.dayStreak, 9); assert.equal(Engine.currentDayStreak(m, T0), 9);
});

// Independent check: could selectNextFact have asked anything other than `cur` and its turnaround?
// Any other fact in boxes 1–5 can be asked (due, working, or a box 3–5 spacer when the only other
// choice is back-to-back); so can a new fact in the earliest new family whose turnaround isn't in box 1–2.
function hasAlternative(s, cur, max) {
  const lo = Math.min(s.minN, max), inRange = [];
  for (let a = lo; a <= max; a++) for (let b = lo; b <= max; b++) inRange.push([a, b]);
  const rest = inRange.filter(([a, b]) => !(a === cur.a && b === cur.b) && !(a === cur.b && b === cur.a));
  if (rest.some(([a, b]) => box(s, a, b) >= 1)) return true;
  const working = inRange.filter(([a, b]) => box(s, a, b) === 1 || box(s, a, b) === 2).length;
  if (working >= CONFIG.MAX_WORKING_SET || s.today.newCount >= CONFIG.NEW_PER_DAY) return false;
  const freshAll = inRange.filter(([a, b]) => box(s, a, b) === 0);
  const rank = Math.min(...freshAll.map(([a, b]) => Engine.introRank(a, b)));
  return rest.some(([a, b]) => box(s, a, b) === 0 && Engine.introRank(a, b) === rank && ![1, 2].includes(box(s, b, a)));
}

// Plays a learner through `max`×`max` until every fact has been introduced; returns the order.
// `onPick(s, r, current)` sees each question before it is answered.
function introductionOrder(max, seed, onPick = () => {}) {
  const rng = mulberry32(seed);
  const s = fresh();
  const order = [];
  let current = null;
  for (let dayNo = 0; dayNo < 400 && order.length < max * max; dayNo++) {
    const start = at(2026, 1, 1 + dayNo, 17);
    for (let q = 0; q < 80; q++) {
      const now = start + q * 20_000;
      const r = Engine.selectNextFact(s, { now, rng, max, current });
      if (r.done) break;
      onPick(s, r, current);
      if (r.kind === 'new') order.push(key(r.a, r.b));
      const roll = rng();
      learn(s, r.a, r.b, { now, correct: roll > 0.2, elapsedMs: roll > 0.6 ? 1500 : 7000 });
      current = { a: r.a, b: r.b };
    }
  }
  return order;
}

test('18. new facts come in strategy order: hints only lean on facts met earlier', () => {
  const empty = fresh();
  for (const [max, seed] of [[9, 1], [9, 2], [9, 3], [12, 4], [12, 5]]) {
    let questions = 0;
    const order = introductionOrder(max, seed, (s, r, current) => {
      questions++;
      // Never a fact straight after its turnaround, unless nothing else could be asked.
      if (current && r.a === current.b && r.b === current.a && r.a !== r.b) {
        assert.ok(!hasAlternative(s, current, max), `max ${max}: ${current.a}×${current.b} then ${r.a}×${r.b}`);
      }
      // Never a new fact while its turnaround is in box 1–2, unless nothing else could be asked.
      if (r.kind === 'new' && [1, 2].includes(box(s, r.b, r.a))) {
        assert.ok(current && current.a === r.b && current.b === r.a && !hasAlternative(s, current, max),
          `max ${max}: ${r.a}×${r.b} introduced while ${r.b}×${r.a} is in box ${box(s, r.b, r.a)}`);
      }
    });
    assert.ok(questions > order.length, 'the play-through answered questions');
    const pos = new Map(order.map((k, i) => [k, i]));
    assert.equal(pos.size, max * max, `max ${max}: every fact up to ${max}×${max} is introduced`);
    assert.equal(order.length, pos.size, 'no fact is introduced twice');
    // Families never interleave.
    for (let i = 1; i < order.length; i++) {
      const [a0, b0] = order[i - 1].split('x').map(Number), [a1, b1] = order[i].split('x').map(Number);
      assert.ok(Engine.introRank(a0, b0) <= Engine.introRank(a1, b1), `max ${max}: ${order[i - 1]} before ${order[i]}`);
    }
    // Split hints: both parts (either way round) were introduced first.
    let split5 = 0;
    for (let a = 1; a <= max; a++) {
      for (let b = 1; b <= max; b++) {
        const h = Engine.getHint(empty, a, b);
        if (h.strategy !== 'split5' && h.strategy !== 'split10') continue;
        if (h.strategy === 'split5') split5++;
        const [, f, part, , g] = h.text.match(/^Split (\d+) into (\d+) \+ (\d+): \d+ × (\d+)/).map(Number);
        const r = f - part;
        for (const k of [key(part, g), key(g, part), key(r, g), key(g, r)]) {
          if (k === key(a, b) || k === key(b, a)) continue;
          if (part === 10 && (r > max || g > max)) continue;
          assert.ok(pos.get(k) < pos.get(key(a, b)), `max ${max}: ${a}×${b} (${h.strategy}) introduced before ${k}`);
        }
      }
    }
    assert.ok(split5 >= 9, 'the 6–8 facts were checked');
    // Hard mode reaches N, with the ×11+ facts last.
    if (max > 10) {
      const [la, lb] = order[order.length - 1].split('x').map(Number);
      assert.ok(Math.max(la, lb) >= 11 && ![1, 2, 3, 4, 5, 9, 10].includes(la) && ![1, 2, 3, 4, 5, 9, 10].includes(lb));
    }
  }
  // Easy mode starts with the ones, then the twos.
  const easy = introductionOrder(9, 7);
  assert.ok(easy.slice(0, 17).every((k) => k.split('x').includes('1')), `starts ${easy.slice(0, 17)}`);
  assert.ok(easy.slice(17, 30).every((k) => k.split('x').includes('2')));
});

test('19. masteryCounts splits the deck into blooming (mastered) / growing (box 3) / sprouting, and counts due check-ins', () => {
  const s = fresh();
  let c = Engine.masteryCounts(s, 9, T0);
  assert.deepEqual([c.total, c.mastered, c.growing, c.workingSet, c.checkInsDue], [81, 0, 0, 0, 0]);

  // Day 1: a fast known fact is growing (box 3); a slower one is sprouting (box 2).
  learn(s, 2, 3, { elapsedMs: 1000 });
  learn(s, 2, 4, { elapsedMs: 6000 });
  c = Engine.masteryCounts(s, 9, T0);
  assert.deepEqual([c.mastered, c.growing, c.workingSet, c.checkInsDue], [0, 1, 1, 0]);

  // Next morning the growing fact is a due check-in (box 1–2 facts never count as check-ins).
  const morning = at(2026, 11, 29, 8);
  c = Engine.masteryCounts(s, 9, morning);
  assert.equal(c.checkInsDue, 1);
  assert.ok(c.dueNow >= c.checkInsDue);

  // Remembering it masters it: it leaves "growing" and is no longer due.
  assert.equal(learn(s, 2, 3, { now: morning }).outcome, 'mastered');
  c = Engine.masteryCounts(s, 9, morning);
  assert.deepEqual([c.mastered, c.growing, c.checkInsDue], [1, 0, 0]);

  // A due box 4 fact is also a check-in.
  c = Engine.masteryCounts(s, 9, midnightAfter(morning, 3));
  assert.equal(c.checkInsDue, 1);
});

// Six blooming facts: the smallest pool Sprint unlocks with.
function sprintReady(s = fresh()) {
  for (const [a, b] of [[2, 3], [3, 2], [4, 5], [5, 4], [6, 7], [7, 6]]) setFact(s, a, b, { box: 4, dueAt: T0 + 3 * DAY });
  return s;
}

test('20. a Sprint round ends after SPRINT_ROUND_LENGTH answers, works on a 6-fact pool, and counts faster facts', () => {
  const L = CONFIG.SPRINT_ROUND_LENGTH;
  assert.ok(L >= 15 && L <= 20, 'round length is 15–20');
  const s = sprintReady();
  setFact(s, 6, 7, { sprintBox: 2, sprintMs: 2000 });   // has a saved time to beat
  setFact(s, 2, 3, { sprintBox: 2, sprintMs: 1000 });
  assert.equal(Engine.sprintUnlocked(s, 9), true);
  const round = Engine.newSprintRound();
  const rng = mulberry32(7);
  const seen = new Set();
  let current = null, done = false, beat67 = 0;
  for (let i = 0; i < L; i++) {
    assert.equal(done, false, `round ended early at question ${i}`);
    const q = Engine.selectNextSprintFact(s, { rng, max: 9, current });
    assert.ok(q, 'a 6-fact pool always has a next fact');
    if (current) assert.ok(!(q.a === current.a && q.b === current.b), 'no back-to-back repeat');
    seen.add(key(q.a, q.b));
    // 6×7 is always quicker than before (beats it at most once per answer); 2×3 is always slower; one timeout.
    const result = i === 3 ? 'timeout' : 'correct';
    const elapsedMs = key(q.a, q.b) === '6x7' ? 900 : 1500;
    const r = sprint(s, q.a, q.b, result, { elapsedMs });
    if (key(q.a, q.b) === '6x7' && result === 'correct' && r.prevMs > 900) beat67++;
    done = Engine.recordSprintRound(round, { a: q.a, b: q.b, result, elapsedMs: result === 'correct' ? elapsedMs : 0, prevMs: r.prevMs });
    current = q;
  }
  assert.equal(done, true, 'round ends on its own at the last question');
  assert.equal(round.asked, L);
  assert.equal(round.correct, L - 1);
  assert.equal(seen.size, 6, 'the whole small pool comes up');
  // Distinct facts only; a fact's first-ever time (prevMs 0) never counts as "faster".
  assert.ok(beat67 > 0, '6×7 was answered right at least once');
  assert.deepEqual(plain(round.faster), ['6x7']);
  assert.ok(!round.faster.includes('2x3'));

  // prevMs is the saved time before the answer.
  const s2 = sprintReady();
  setFact(s2, 4, 5, { sprintMs: 2000 });
  const r = sprint(s2, 4, 5, 'correct', { elapsedMs: 1000 });
  assert.equal(r.prevMs, 2000);
  assert.equal(r.fact.sprintMs, 1500);
  assert.equal(sprint(s2, 5, 4, 'correct', { elapsedMs: 1000 }).prevMs, 0);
});

test('21. personal best: first round, a better score, a quicker tie; worse rounds and 0 right never replace it', () => {
  const s = fresh();
  assert.equal(s.sprintBest, null);
  const roundOf = (correctTimes, wrong) => {
    const round = Engine.newSprintRound();
    correctTimes.forEach((ms, i) => Engine.recordSprintRound(round, { a: 2, b: i + 1, result: 'correct', elapsedMs: ms }));
    for (let i = 0; i < wrong; i++) Engine.recordSprintRound(round, { a: 3, b: 3, result: 'wrong' });
    return round;
  };
  // 0 right: no best yet.
  let sum = Engine.finishSprintRound(s, roundOf([], 15));
  assert.deepEqual([sum.correct, sum.total, sum.newBest, sum.firstBest], [0, 15, false, false]);
  assert.equal(s.sprintBest, null);
  // First round with right answers.
  sum = Engine.finishSprintRound(s, roundOf([1000, 2000], 13));
  assert.deepEqual([sum.newBest, sum.firstBest, sum.quickerTie, sum.avgMs], [true, true, false, 1500]);
  assert.deepEqual(plain(s.sprintBest), { correct: 2, avgMs: 1500 });
  // Worse score, even if quicker: not a best.
  sum = Engine.finishSprintRound(s, roundOf([500], 14));
  assert.equal(sum.newBest, false);
  assert.deepEqual(plain(sum.best), { correct: 2, avgMs: 1500 });
  // Same score, slower: not a best. Same score, quicker: a best.
  assert.equal(Engine.finishSprintRound(s, roundOf([1500, 1600], 13)).newBest, false);
  sum = Engine.finishSprintRound(s, roundOf([1000, 1000], 13));
  assert.deepEqual([sum.newBest, sum.firstBest, sum.quickerTie], [true, false, true]);
  // More right: a best.
  sum = Engine.finishSprintRound(s, roundOf([3000, 3000, 3000], 12));
  assert.deepEqual([sum.newBest, sum.quickerTie], [true, false]);
  assert.deepEqual(plain(s.sprintBest), { correct: 3, avgMs: 3000 });
});

test('22. migrate: sprintBest survives a v5 round trip; v4 saves and garbage load with no best', () => {
  assert.equal(CONFIG.SCHEMA_VERSION, 5);
  const s = sprintReady();
  s.sprintBest = { correct: 12, avgMs: 1400 };
  const json = JSON.parse(JSON.stringify(s));
  assert.deepEqual(plain(Engine.migrate(json, T0 + DAY)), json);

  const v4 = { ...JSON.parse(JSON.stringify(sprintReady())), schemaVersion: 4 };
  delete v4.sprintBest;
  const m = Engine.migrate(v4, T0);
  assert.equal(m.schemaVersion, 5);
  assert.equal(m.sprintBest, null);
  assert.equal(Object.keys(m.facts).length, 6);
  assertValidState(m);
  for (const bad of [5, 'x', [], { correct: 'a' }, { correct: 0, avgMs: 10 }, { correct: -3 }]) {
    assert.equal(Engine.migrate({ ...json, sprintBest: bad }, T0).sprintBest, null, JSON.stringify(bad));
  }
  assert.deepEqual(plain(Engine.migrate({ ...json, sprintBest: { correct: 9.6, avgMs: -5 } }, T0).sprintBest),
    { correct: 10, avgMs: 0 });
});

test('23. growth stages cover every box and agree with masteryCounts', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((b) => Engine.learnStage(b)),
    ['seed', 'sprouting', 'sprouting', 'growing', 'blooming', 'blooming']);
  const st = (box, sprintBox) => Engine.sprintStage({ ...plain(Engine.getFact(fresh(), 1, 1)), box, sprintBox });
  assert.deepEqual([st(3, 5), st(4, 0), st(4, 1), st(4, 2), st(5, 3), st(4, 4), st(5, 5)],
    ['locked', 'warmingUp', 'warmingUp', 'quick', 'quick', 'instant', 'instant']);
  const s = fresh();
  [[1, 1, 1], [1, 2, 2], [1, 3, 3], [1, 4, 4], [1, 5, 5], [1, 6, 3]].forEach(([a, b, bx]) => setFact(s, a, b, { box: bx, dueAt: T0 + DAY }));
  setFact(s, 1, 5, { sprintBox: 4 });
  const c = Engine.masteryCounts(s, 9, T0);
  assert.deepEqual([c.workingSet, c.growing, c.mastered, c.instant, c.total], [2, 2, 2, 1, 81]);
});

test('24. save / restore: an exported save (file or code text) round-trips through migrate(); non-saves are refused', () => {
  // A lived-in state: Learn answers on two days, a Sprint best, hard mode.
  let s = sprintReady();
  learn(s, 2, 3);
  learn(s, 7, 8, { correct: false });
  learn(s, 3, 3, { now: T0 + DAY });
  sprint(s, 1, 2, 'correct', { elapsedMs: 1500 });
  s.sprintBest = { correct: 11, avgMs: 1650 };
  s.mode = 'hard'; s.customN = 11; s.tier = 'sprint'; s.soundOn = false;
  s = plain(s);

  const save = plain(Engine.exportSave(s, T0 + DAY));
  assert.equal(save.app, 'MathSprout');
  assert.equal(save.exportedAt, new Date(T0 + DAY).toISOString());
  const text = JSON.stringify(save);                  // what the file and the code both carry
  const later = T0 + 2 * DAY;                         // restored on another day
  const r = Engine.importSave(JSON.parse(text), later);
  assert.equal(r.ok, true);
  assert.equal(r.exportedAt, save.exportedAt);
  assert.deepEqual(plain(r.state), s);
  assert.deepEqual(plain(r.state), plain(Engine.migrate(s, later)));
  assertValidState(r.state);
  // Same Mastery Map before and after.
  assert.deepEqual(plain(Engine.masteryCounts(r.state, 11, later)), plain(Engine.masteryCounts(s, 11, later)));
  // Exporting doesn't share objects with the live state.
  const live = plain(s);
  const exp = Engine.exportSave(live, T0);
  exp.state.facts['2x3'].box = 0;
  assert.notEqual(live.facts['2x3'].box, 0);

  // A bare saved state (as copied out of localStorage) is accepted too.
  assert.deepEqual(plain(Engine.importSave(plain(s), later).state), s);

  // Anything else is refused.
  for (const bad of [null, 5, 'x', [], {}, { facts: {} }, { app: 'MathSprout' }, { app: 'MathSprout', state: [] },
    { app: 'MathSprout', state: { schemaVersion: 5 } }, { app: 'Other', state: s }, { schemaVersion: 5, facts: [] }]) {
    assert.equal(Engine.importSave(bad, later).ok, false, JSON.stringify(bad));
  }
});

// Plays one Learn session from `start`: answers whatever is served until done (or `limit` answers).
function playSession(s, { start = T0, max = 9, seed = 1, extraPractice = false, limit = 500, answer }) {
  const rng = mulberry32(seed);
  let current = null, n = 0, r;
  for (; n < limit; n++) {
    const now = start + n * 20_000;
    r = Engine.selectNextFact(s, { now, rng, max, current, extraPractice });
    if (r.done) break;
    learn(s, r.a, r.b, { now, ...answer(r) });
    current = { a: r.a, b: r.b };
  }
  return { answered: n, last: r };
}

test('25. daily target: Learn is done after dailyTarget answers; "Keep practicing" goes on; box 1–2 facts carry over', () => {
  const goal = CONFIG.DAILY_TARGET.DEFAULT;
  assert.equal(goal, 30);
  assert.equal(fresh().dailyTarget, goal);

  // A struggling child: every answer needs the hint, so nothing ever leaves box 1–2. Still done at the goal.
  let s = fresh();
  let run = playSession(s, { answer: () => ({ hintUsed: true, elapsedMs: 9000 }) });
  assert.equal(run.answered, goal);
  assert.deepEqual(plain(run.last), { done: true, reason: 'target' });
  assert.equal(s.today.answered, goal);
  const sprouting = Object.entries(s.facts).filter(([, f]) => f.box === 1 || f.box === 2).map(([k]) => k);
  assert.ok(sprouting.length > 0, 'hinted facts are still sprouting');
  const before = plain(s.facts);

  // "Keep practicing" carries on with normal selection past the goal.
  const more = Engine.selectNextFact(s, { now: T0 + HOUR, rng: mulberry32(2), max: 9, extraPractice: true });
  assert.ok(!more.done);
  assert.ok(['due', 'new', 'working', 'extra'].includes(more.kind));

  // Being done changes no fact; next day the sprouting facts are served again (they are turn-based).
  assert.deepEqual(plain(s.facts), before);
  const tomorrow = midnightAfter(T0, 1) + 9 * HOUR;
  const next = Engine.selectNextFact(s, { now: tomorrow, rng: mulberry32(3), max: 9 });
  assert.ok(!next.done);
  assert.equal(s.today.answered, 0, 'the count starts again each day');
  assert.ok(sprouting.includes(key(next.a, next.b)), `served ${next.a}×${next.b}, a sprouting fact`);

  // A fluent child: everything right and fast. Day 1 places at most `goal` facts, not the whole deck.
  s = fresh();
  run = playSession(s, { answer: () => ({ elapsedMs: 1500 }) });
  assert.equal(run.answered, goal);
  assert.equal(run.last.reason, 'target');
  const placed = Object.values(s.facts).filter((f) => f.box >= 3).length;
  assert.ok(placed <= goal && placed > 0, `${placed} facts placed on day 1`);
  // ...and the rest of the deck follows over the next days.
  const day2 = playSession(s, { start: midnightAfter(T0, 1) + 17 * HOUR, answer: () => ({ elapsedMs: 1500 }) });
  assert.equal(day2.answered, goal);

  // The setting: migrate keeps it within MIN..MAX, defaults when missing, and the engine honours it.
  const G = CONFIG.DAILY_TARGET;
  assert.equal(Engine.migrate({ dailyTarget: 20 }, T0).dailyTarget, 20);
  assert.equal(Engine.migrate({ dailyTarget: 1000 }, T0).dailyTarget, G.MAX);
  assert.equal(Engine.migrate({ dailyTarget: 1 }, T0).dailyTarget, G.MIN);
  assert.equal(Engine.migrate({ dailyTarget: 'x' }, T0).dailyTarget, G.DEFAULT);
  assert.equal(Engine.migrate({ schemaVersion: 5, facts: {} }, T0).dailyTarget, G.DEFAULT);
  s = fresh(); s.dailyTarget = 10;
  assert.equal(playSession(s, { answer: () => ({ elapsedMs: 1500 }) }).answered, 10);
  s = Engine.migrate(plain(s), T0);
  assert.equal(s.dailyTarget, 10, 'survives a save round trip');
});

test('26. a wrong Sprint answer on a Blooming fact brings a Learn re-check: right keeps it Blooming, wrong drops it', () => {
  const blooming = (s) => {
    setFact(s, 7, 8, { box: 4, dueAt: T0 + 3 * DAY, attempts: 4, correct: 4 });
    setFact(s, 6, 6, { box: 5, dueAt: T0 + 10 * DAY });
    setFact(s, 3, 4, { box: 4, dueAt: T0 + 2 * DAY });
  };
  // Timeouts and right answers don't flag anything; a wrong answer on a box-3 fact can't happen
  // (Sprint only serves box 4–5) and isn't flagged either.
  let s = fresh(); blooming(s);
  sprint(s, 3, 4, 'timeout');
  sprint(s, 6, 6, 'correct', { elapsedMs: 1000 });
  setFact(s, 2, 9, { box: 3, dueAt: T0 + DAY });
  sprint(s, 2, 9, 'wrong');
  for (const [a, b] of [[3, 4], [6, 6], [2, 9]]) assert.equal(Engine.getFact(s, a, b).recheck, undefined, `${a}×${b}`);
  assert.equal(Engine.getFact(s, 3, 4).dueAt, T0 + 2 * DAY);

  // A wrong answer: same box, due now, flagged, and Learn serves it first.
  sprint(s, 7, 8, 'wrong', { now: T0 + HOUR });
  let f = Engine.getFact(s, 7, 8);
  assert.equal(f.box, 4);
  assert.equal(f.dueAt, T0 + HOUR);
  assert.equal(f.recheck, true);
  assert.equal(Engine.masteryCounts(s, 9, T0 + HOUR).checkInsDue, 1);
  // Six due sprouting facts would normally fill the 5 lowest-box picks and keep 7×8 out.
  const sprouts = [[2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]];
  sprouts.forEach(([a, b]) => setFact(s, a, b, { box: 1, dueTurn: 0 }));
  let seen = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const r = Engine.selectNextFact(s, { now: T0 + 2 * HOUR, rng: mulberry32(seed), max: 9 });
    assert.equal(r.kind, 'due');
    if (r.a === 7 && r.b === 8) seen++;
  }
  assert.ok(seen >= 5, `the re-check is among the first picks (${seen}/50)`);
  sprouts.forEach(([a, b]) => delete s.facts[key(a, b)]);
  // Survives a save round trip.
  s = Engine.migrate(plain(s), T0 + 2 * HOUR);
  assert.equal(Engine.getFact(s, 7, 8).recheck, true);

  // 1) Right in Learn: still box 4 (not promoted to 5), a fresh box-4 interval, flag cleared.
  const now = T0 + 2 * HOUR;
  let r = learn(s, 7, 8, { now });
  assert.equal(r.outcome, 'confirmed');
  f = Engine.getFact(s, 7, 8);
  assert.equal(f.box, 4);
  assert.equal(f.dueAt, midnightAfter(now, CONFIG.LEARN_DAY_INTERVALS[4]));
  assert.equal(f.recheck, undefined);
  assert.equal(s.today.learned, 0, 'a re-check is not a new bloom');
  // ...and box 5 gets the box-5 repeat interval.
  sprint(s, 6, 6, 'wrong', { now });
  r = learn(s, 6, 6, { now });
  assert.equal(r.outcome, 'confirmed');
  assert.equal(Engine.getFact(s, 6, 6).box, 5);
  assert.equal(Engine.getFact(s, 6, 6).dueAt, midnightAfter(now, CONFIG.LEARN_DAY_INTERVALS.REPEAT_5));

  // 2) Wrong in Learn: lapses to box 1 as usual, flag cleared.
  s = fresh(); blooming(s);
  sprint(s, 7, 8, 'wrong');
  r = learn(s, 7, 8, { correct: false });
  assert.equal(r.outcome, 'lapse');
  assert.equal(Engine.getFact(s, 7, 8).box, 1);
  assert.equal(Engine.getFact(s, 7, 8).recheck, undefined);

  // 3) Right with the hint: the usual hinted path (box 2), flag cleared.
  s = fresh(); blooming(s);
  sprint(s, 7, 8, 'wrong');
  r = learn(s, 7, 8, { hintUsed: true });
  assert.equal(r.outcome, 'hinted');
  assert.equal(Engine.getFact(s, 7, 8).box, 2);
  assert.equal(Engine.getFact(s, 7, 8).recheck, undefined);

  // migrate drops a stray flag on a fact below Blooming.
  assert.equal(Engine.migrate({ schemaVersion: 5, facts: { '7x8': { box: 2, recheck: true } } }, T0).facts['7x8'].recheck, undefined);
});

test('27. Start at (minN): facts below it are never picked or counted, and their progress is kept', () => {
  // Default and migrate clamping.
  assert.equal(fresh().minN, 1);
  assert.equal(Engine.migrate({ schemaVersion: 5, facts: {}, minN: 3 }, T0).minN, 3);
  assert.equal(Engine.migrate({ schemaVersion: 5, facts: {}, minN: 0 }, T0).minN, 1);
  assert.equal(Engine.migrate({ schemaVersion: 5, facts: {}, minN: 99 }, T0).minN, CONFIG.MIN_FACTOR.MAX);
  assert.equal(Engine.migrate({ schemaVersion: 5, facts: {} }, T0).minN, 1);

  // Learn: a whole day of play at minN 2 never asks a ×1 fact, and starts with the ×2 family.
  const s = fresh();
  s.minN = 2;
  s.dailyTarget = 60;
  let first = null;
  playSession(s, { seed: 3, limit: 200, answer: (r) => {
    if (!first) first = r;
    assert.ok(r.a >= 2 && r.b >= 2, `${r.a}×${r.b} asked at minN 2`);
    return { correct: true, elapsedMs: 2000 };
  } });
  assert.ok(first.a === 2 || first.b === 2, `first fact ${first.a}×${first.b} is not a ×2 fact`);
  assert.equal(Engine.masteryCounts(s, 9, T0).total, 64);

  // Sprint: only Blooming facts in range unlock it, and only those are picked.
  const t = fresh();
  for (const b of [1, 2, 3, 4, 5, 6]) setFact(t, 1, b, { box: 4, dueAt: T0 + DAY });
  assert.equal(Engine.sprintUnlocked(t, 9), true);
  t.minN = 2;
  assert.equal(Engine.sprintUnlocked(t, 9), false);
  for (const b of [2, 3, 4, 5, 6, 7]) setFact(t, 3, b, { box: 4, dueAt: T0 + DAY });
  assert.equal(Engine.sprintUnlocked(t, 9), true);
  for (let seed = 1; seed <= 30; seed++) {
    const q = Engine.selectNextSprintFact(t, { rng: mulberry32(seed), max: 9 });
    assert.ok(q.a >= 2 && q.b >= 2, `Sprint asked ${q.a}×${q.b} at minN 2`);
  }
  // The ×1 progress is still in the save.
  assert.equal(box(t, 1, 3), 4);
});

test('28. Learn never asks the turnaround of `current` next when something else can be asked', () => {
  const cur = { a: 3, b: 4 };
  const never34or43 = (s, opts, label) => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9, current: cur, ...opts });
      assert.ok(!r.done, `${label}: done`);
      assert.ok(!(r.a === 4 && r.b === 3), `${label}: 4×3 straight after 3×4 (seed ${seed})`);
      assert.ok(!(r.a === 3 && r.b === 4), `${label}: 3×4 repeated (seed ${seed})`);
    }
  };
  const budgetUsed = (s) => { Engine.rollToday(s, T0); s.today.newCount = CONFIG.NEW_PER_DAY; return s; };
  // a) due: the turnaround is due, and so is one other fact.
  let s = budgetUsed(fresh());
  setFact(s, 3, 4, { box: 1, dueTurn: 0 }); setFact(s, 4, 3, { box: 1, dueTurn: 0 }); setFact(s, 7, 8, { box: 2, dueTurn: 0 });
  never34or43(s, {}, 'due');
  // b) new: 3×4 just became known (box 3), so 4×3 would be the preferred new fact; one other new fact.
  s = fresh();
  for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) setFact(s, a, b, { box: 3, dueAt: T0 + DAY });
  setFact(s, 4, 3, { box: 0 }); setFact(s, 4, 4, { box: 0 });
  for (let seed = 1; seed <= 200; seed++) {
    const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9, current: cur });
    assert.deepEqual([r.a, r.b, r.kind], [4, 4, 'new']);
  }
  // …and after one other question, 4×3 comes next.
  const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(1), max: 9, current: { a: 4, b: 4 } });
  assert.deepEqual([r.a, r.b, r.kind], [4, 3, 'new']);
  // c) working: nothing due, the turnaround and one other fact are in the working set.
  s = budgetUsed(fresh()); s.learnTurn = 1;
  setFact(s, 3, 4, { box: 2, dueTurn: 7 }); setFact(s, 4, 3, { box: 1, dueTurn: 3 }); setFact(s, 7, 8, { box: 2, dueTurn: 9 });
  never34or43(s, {}, 'working');
  // d) extra practice: everything is in box 3, not due.
  s = budgetUsed(fresh());
  for (const [a, b] of [[3, 4], [4, 3], [7, 8], [8, 7]]) setFact(s, a, b, { box: 3, dueAt: T0 + DAY });
  never34or43(s, { extraPractice: true }, 'extra');
  // e) fuzz: random states where some other fact is in boxes 1–2.
  const rng = mulberry32(99);
  for (let i = 0; i < 300; i++) {
    s = fresh();
    s.learnTurn = Math.floor(rng() * 20);
    if (rng() < 0.5) budgetUsed(s);
    for (let k = 0; k < 15; k++) {
      const a = 1 + Math.floor(rng() * 9), b = 1 + Math.floor(rng() * 9);
      setFact(s, a, b, { box: Math.floor(rng() * 6), dueTurn: Math.floor(rng() * 30), dueAt: T0 + (rng() - 0.5) * 2 * DAY });
    }
    setFact(s, 3, 4, { box: 1 + Math.floor(rng() * 5), dueTurn: 2, dueAt: T0 + DAY });
    setFact(s, 2, 5, { box: 1 + Math.floor(rng() * 2), dueTurn: Math.floor(rng() * 30) });
    const q = Engine.selectNextFact(s, { now: T0, rng: mulberry32(i), max: 9, current: cur, extraPractice: rng() < 0.5 });
    assert.ok(!q.done && !(q.a === 4 && q.b === 3) && !(q.a === 3 && q.b === 4), `fuzz case ${i}: ${q.a}×${q.b}`);
  }
  // f) when nothing else can be asked: a box 3–5 spacer, then the turnaround, then the repeat.
  s = budgetUsed(fresh());   // max 2: 1×1 and 2×2 are new, but no new facts today
  setFact(s, 1, 2, { box: 1, dueTurn: 0 }); setFact(s, 2, 1, { box: 1, dueTurn: 0 });
  const next = (t) => Engine.selectNextFact(t, { now: T0, rng: mulberry32(1), max: 2, current: { a: 1, b: 2 } });
  assert.deepEqual([next(s).a, next(s).b, next(s).kind], [2, 1, 'due'], 'turnaround before a repeat');
  setFact(s, 1, 1, { box: 3, dueAt: T0 + DAY });
  assert.deepEqual([next(s).a, next(s).b, next(s).kind], [1, 1, 'extra'], 'spacer before the turnaround');
  setFact(s, 1, 1, { box: 0 }); setFact(s, 2, 1, { box: 4, dueAt: T0 + DAY });
  assert.deepEqual([next(s).a, next(s).b, next(s).kind], [2, 1, 'extra'], 'early turnaround before a repeat');
  setFact(s, 2, 1, { box: 0 });
  assert.deepEqual([next(s).a, next(s).b, next(s).kind], [1, 2, 'due'], 'repeat when it is the only choice');
});

test('29. a new fact waits while its turnaround is in box 1–2, and comes next once it reaches box 3', () => {
  for (const partnerBox of [1, 2, 3]) {
    const s = fresh(); s.learnTurn = 1;
    setFact(s, 1, 4, { box: partnerBox, dueTurn: 50, dueAt: T0 + DAY });   // not due
    const seen = new Set();
    for (let seed = 1; seed <= 200; seed++) {
      const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9 });
      assert.equal(r.kind, 'new');
      seen.add(key(r.a, r.b));
    }
    if (partnerBox < 3) assert.ok(!seen.has('4x1'), `4×1 introduced while 1×4 is in box ${partnerBox}`);
    else assert.deepEqual([...seen], ['4x1'], 'the settled turnaround is the next new fact');
  }
  // The family gate holds: only held ×1 facts are left, so practise the working set, not the ×2s.
  const s = fresh(); s.learnTurn = 1;
  for (let b = 1; b <= 9; b++) for (const [x, y] of [[1, b], [b, 1]]) setFact(s, x, y, { box: 3, dueAt: T0 + DAY });
  setFact(s, 1, 4, { box: 1, dueTurn: 3 }); setFact(s, 1, 6, { box: 2, dueTurn: 5 });
  setFact(s, 4, 1, { box: 0 }); setFact(s, 6, 1, { box: 0 });
  for (let seed = 1; seed <= 200; seed++) {
    const r = Engine.selectNextFact(s, { now: T0, rng: mulberry32(seed), max: 9, current: { a: 1, b: 6 } });
    assert.deepEqual([r.a, r.b, r.kind], [1, 4, 'working'], `seed ${seed}: ${r.a}×${r.b} ${r.kind}`);
  }
  // No stall with a tiny working set (max 2): 1×2 was missed, 1×1 is known, 2×1 is held and 2×2 is
  // a later family. Play on: 1×2 is practised with 1×1 as the spacer, and once 1×2 reaches box 3,
  // 2×1 is introduced. Never 'done', and never 2×1 straight after 1×2.
  const t = fresh();
  setFact(t, 1, 1, { box: 3, dueAt: T0 + DAY });
  learn(t, 1, 2, { correct: false });
  let current = { a: 1, b: 2 }, introduced = -1;
  const asked = [];
  for (let n = 0; n < 12 && introduced < 0; n++) {
    const r = Engine.selectNextFact(t, { now: T0, rng: mulberry32(n), max: 2, current });
    assert.ok(!r.done, `done after ${asked}`);
    asked.push(key(r.a, r.b));
    if (key(r.a, r.b) === '2x1') {
      introduced = n;
      assert.equal(r.kind, 'new');
      assert.ok(box(t, 1, 2) >= 3, '2×1 waited for 1×2 to settle');
    }
    learn(t, r.a, r.b, { elapsedMs: 6000 });   // right, but slow: one box at a time
    current = { a: r.a, b: r.b };
  }
  assert.ok(introduced > 0, `2×1 never introduced: ${asked}`);
  assert.ok(asked.every((k, i) => !(k === '2x1' && asked[i - 1] === '1x2')), `back-to-back: ${asked}`);
});

test('30. Sprint never asks the turnaround of `current` next when the pool has another fact', () => {
  let s = fresh();
  [[3, 4], [4, 3], [5, 6], [6, 5], [7, 8], [8, 7]].forEach(([a, b]) => setFact(s, a, b, { box: 4 }));
  setFact(s, 4, 3, { box: 4, sprintBox: 1, sprintDueTurn: 0 });   // due, and the lowest Sprint box
  for (let seed = 1; seed <= 300; seed++) {
    const r = Engine.selectNextSprintFact(s, { rng: mulberry32(seed), max: 9, current: { a: 3, b: 4 } });
    assert.ok(!(r.a === 4 && r.b === 3) && !(r.a === 3 && r.b === 4), `seed ${seed}: ${r.a}×${r.b}`);
  }
  // A pool of just the pair: the turnaround rather than a repeat.
  s = fresh(); setFact(s, 3, 4, { box: 4 }); setFact(s, 4, 3, { box: 4 });
  const r = Engine.selectNextSprintFact(s, { rng: mulberry32(1), max: 9, current: { a: 3, b: 4 } });
  assert.deepEqual([r.a, r.b], [4, 3]);
});

test('31. hint steps: one line each, the "?" only on the last, tones match the picture', () => {
  const visualTones = (v) => {
    if (v.type === 'dots') return new Set(v.groups.map((g) => g.tone));
    if (v.type === 'area') return new Set(['a', 'b']);   // part 1 indigo, part 2 amber
    return new Set();
  };
  const check = (s, a, b) => {
    const h = Engine.getHint(s, a, b);
    const tag = `${a}×${b} (${h.strategy})`;
    assert.ok(Array.isArray(h.steps) && h.steps.length >= 2, `${tag} has no steps`);
    h.steps.forEach((st, i) => {
      assert.equal(typeof st.text, 'string', tag);
      assert.ok(st.text.length > 0 && !/\n/.test(st.text), `${tag} step ${i} is not one line`);
      assert.ok(st.tone === undefined || ['a', 'b'].includes(st.tone), `${tag} step ${i} tone ${st.tone}`);
      if (st.tone && h.visual.type !== 'none') {
        assert.ok(visualTones(h.visual).has(st.tone), `${tag} step ${i} is ${st.tone} but no dots are`);
      }
      const last = i === h.steps.length - 1;
      assert.equal(st.text.includes('?'), last, `${tag} step ${i}: "?" only on the last step`);
      if (h.strategy !== 'ones' && h.strategy !== 'turnaround') {
        assert.ok(!new RegExp(`\\b${a * b}\\b`).test(st.text), `${tag} step ${i} states the product: "${st.text}"`);
      }
    });
    assert.ok(h.steps[h.steps.length - 1].text.endsWith('?'), `${tag} last step does not end with "?"`);
    return h;
  };
  const s = fresh();
  for (let a = 1; a <= 12; a++) for (let b = 1; b <= 12; b++) check(s, a, b);

  const stepsOf = (st, a, b) => plain(check(st, a, b).steps);
  const seen = new Set();
  const expect = (st, a, b, strategy, steps) => {
    assert.equal(Engine.getHint(st, a, b).strategy, strategy, `${a}×${b}`);
    assert.deepEqual(stepsOf(st, a, b), steps, `${a}×${b} (${strategy})`);
    seen.add(strategy);
  };
  expect(s, 1, 7, 'ones', [{ text: '1 group of 7 is just 7' }, { text: '1 × 7 = ?' }]);
  expect(s, 10, 7, 'tens', [{ text: 'Times 10' }, { text: '7 tens make ?' }]);
  expect(s, 2, 8, 'double', [{ text: 'Double 8' }, { text: '8 + 8 = ?' }]);
  expect(s, 5, 7, 'fives', [{ text: '7 × 10 = 70' }, { text: '5 × 7 is half of that', tone: 'a' }, { text: 'Half of 70 = ?' }]);
  expect(s, 9, 8, 'nines', [{ text: '8 × 10 = 80' }, { text: 'Take away one 8' }, { text: '80 − 8 = ?' }]);
  expect(s, 4, 7, 'double-double', [{ text: 'Double 7: 7 + 7 = 14', tone: 'a' },
    { text: 'Two more groups: 7 + 7 = 14', tone: 'b' }, { text: '14 + 14 = ?' }]);
  expect(s, 3, 6, 'double-plus', [{ text: 'Double 6: 6 + 6 = 12', tone: 'a' },
    { text: 'One more group of 6', tone: 'b' }, { text: '12 + 6 = ?' }]);
  expect(s, 7, 8, 'split5', [{ text: 'Split 7 into 5 + 2' }, { text: '5 × 8 = 40', tone: 'a' },
    { text: '2 × 8 = 16', tone: 'b' }, { text: '40 + 16 = ?' }]);
  expect(s, 12, 7, 'split10', [{ text: 'Split 12 into 10 + 2' }, { text: '10 × 7 = 70', tone: 'a' },
    { text: '2 × 7 = 14', tone: 'b' }, { text: '70 + 14 = ?' }]);
  const t = fresh();
  setFact(t, 8, 7, { box: 3, dueAt: T0 + DAY });
  expect(t, 7, 8, 'turnaround', [{ text: 'Turn it around!' }, { text: 'You already know 8 × 7' }, { text: '7 × 8 = 8 × 7 = ?' }]);
  assert.equal(seen.size, 10, 'every strategy covered');

  // The tones point at the right dots: in 7×8 (split 7 into 5 + 2) rows 0–4 are indigo ('a'), rows 5–6 amber ('b').
  const v = Engine.getHint(s, 7, 8).visual;
  assert.deepEqual(plain(v.groups), [{ from: 0, to: 5, axis: 'row', tone: 'a' }, { from: 5, to: 7, axis: 'row', tone: 'b' }]);
  // ...and in the area model the first part ('a') is the 10 × part.
  assert.equal(Engine.getHint(s, 12, 12).visual.parts[0].label, '10 × 12');
});

test('32. tricky facts: ≥ 3 Learn misses and not Blooming, most misses first, at most 5, in range only', () => {
  const s = fresh();
  assert.deepEqual(plain(Engine.trickyFacts(s, 9)), [], 'a fresh save has none');
  setFact(s, 7, 8, { box: 2, attempts: 6, correct: 2 });   // 4 misses
  setFact(s, 6, 7, { box: 1, attempts: 5, correct: 2 });   // 3 misses
  setFact(s, 8, 6, { box: 3, attempts: 9, correct: 4 });   // 5 misses, Growing still counts
  setFact(s, 3, 4, { box: 1, attempts: 4, correct: 2 });   // 2 misses: not tricky
  setFact(s, 9, 9, { box: 4, attempts: 9, correct: 4 });   // 5 misses but Blooming: left out
  assert.deepEqual(plain(Engine.trickyFacts(s, 9)),
    [{ a: 8, b: 6, misses: 5 }, { a: 7, b: 8, misses: 4 }, { a: 6, b: 7, misses: 3 }]);
  assert.equal(Engine.missesOf(Engine.getFact(s, 7, 8)), 4);
  assert.equal(Engine.missesOf(Engine.getFact(s, 2, 2)), 0);

  // Once 7×8 blooms it drops off; a lapse back to box 1 brings it back (the misses are lifetime).
  setFact(s, 7, 8, { box: 4, attempts: 7, correct: 3 });
  assert.ok(!Engine.trickyFacts(s, 9).some((t) => t.a === 7 && t.b === 8));
  learn(s, 7, 8, { correct: false });
  assert.deepEqual(plain(Engine.trickyFacts(s, 9)[0]), { a: 7, b: 8, misses: 5 });

  // Same misses: fewer attempts (lower accuracy) first, then table order. Never more than 5.
  const t = fresh();
  setFact(t, 4, 6, { box: 1, attempts: 8, correct: 5 });   // 3 of 8
  setFact(t, 6, 4, { box: 1, attempts: 3, correct: 0 });   // 3 of 3
  for (const [a, b] of [[7, 7], [8, 8], [6, 6], [9, 7]]) setFact(t, a, b, { box: 2, attempts: 3, correct: 0 });
  const list = plain(Engine.trickyFacts(t, 9));
  assert.equal(list.length, CONFIG.TRICKY.MAX);
  assert.deepEqual(list.map((x) => `${x.a}x${x.b}`), ['6x4', '6x6', '7x7', '8x8', '9x7']);

  // Only facts in range: Easy (max 9) leaves out 11×7; Hard 12 shows it. Start at 5 leaves out 4×6.
  setFact(t, 11, 7, { box: 1, attempts: 9, correct: 1 });
  assert.ok(!Engine.trickyFacts(t, 9).some((x) => x.a === 11));
  assert.deepEqual(plain(Engine.trickyFacts(t, 12)[0]), { a: 11, b: 7, misses: 8 });
  t.minN = 5;
  assert.ok(!Engine.trickyFacts(t, 9).some((x) => x.a === 4 || x.b === 4));
  assert.equal(Engine.trickyFacts(t, 9).length, 4);   // 6×6, 7×7, 8×8, 9×7
});

test('33. hint summary: the strategy in plain words for grown-ups, without the answer', () => {
  const s = fresh();
  const cases = [[7, 8, 'split5', 'split 7 into 5 + 2'], [12, 7, 'split10', 'split 12 into 10 + 2'],
    [1, 6, 'ones', '1 group of 6 is just 6'], [10, 7, 'tens', 'count 7 tens'], [2, 8, 'double', 'double 8'],
    [5, 7, 'fives', 'half of 7 × 10'], [9, 6, 'nines', '6 × 10, take away one 6'],
    [4, 7, 'double-double', 'double 7, then double again'], [3, 8, 'double-plus', 'double 8, plus one more 8']];
  for (const [a, b, strategy, summary] of cases) {
    const h = Engine.getHint(s, a, b);
    assert.equal(h.strategy, strategy, `${a}×${b}`);
    assert.equal(h.summary, summary, `${a}×${b}`);
  }
  for (let a = 1; a <= 12; a++) {
    for (let b = 1; b <= 12; b++) {
      const h = Engine.getHint(s, a, b);
      assert.ok(typeof h.summary === 'string' && h.summary.length > 0, `${a}×${b} has no summary`);
      if (a > 1 && b > 1) assert.ok(!new RegExp(`\b${a * b}\b`).test(h.summary), `${a}×${b} summary states the product`);
    }
  }
  // With the turnaround known, the child sees "Turn it around!"; `turnaround: false` gives the fact's own strategy.
  setFact(s, 8, 7, { box: 3, dueAt: T0 + DAY });
  assert.equal(Engine.getHint(s, 7, 8).strategy, 'turnaround');
  assert.equal(Engine.getHint(s, 7, 8).summary, 'turn it around: 8 × 7 is the same');
  const own = Engine.getHint(s, 7, 8, { turnaround: false });
  assert.equal(own.strategy, 'split5');
  assert.equal(own.summary, 'split 7 into 5 + 2');
});

test('34. Hard Mode: a dot picture that does not fit 10 rows × 12 columns is drawn turned, not dropped', () => {
  const s = fresh();
  const tonesAlong = (v) => {
    const axis = v.groups[0].axis;
    assert.ok(v.groups.every((g) => g.axis === axis), 'groups share one axis');
    const tones = Array(axis === 'row' ? v.rows : v.cols).fill(null);
    for (const g of v.groups) for (let i = g.from; i < g.to; i++) { assert.equal(tones[i], null, 'overlap'); tones[i] = g.tone; }
    assert.ok(tones.every((t) => t !== null), 'groups cover the grid');
    return tones.join(',');
  };
  // Each pair: the order that already fitted and the turned one get the same picture and the same tones.
  for (const [a, b, strategy] of [[12, 2, 'double'], [11, 5, 'fives'], [12, 9, 'nines'], [11, 4, 'double-double'], [11, 1, 'ones']]) {
    const h = Engine.getHint(s, a, b);
    const g = Engine.getHint(s, b, a);
    const tag = `${a}×${b}`;
    assert.equal(h.strategy, strategy, tag);
    assert.equal(h.visual.type, 'dots', `${tag} has a picture`);
    assert.ok(h.visual.rows <= 10 && h.visual.cols <= 12, `${tag} fits`);
    assert.equal(h.visual.rows * h.visual.cols, strategy === 'fives' || strategy === 'nines' ? 10 * Math.max(a, b) : a * b, tag);
    assert.deepEqual([h.visual.rows, h.visual.cols], [g.visual.rows, g.visual.cols], `${tag} same shape as ${b}×${a}`);
    assert.equal(tonesAlong(h.visual), tonesAlong(g.visual), `${tag} same tones as ${b}×${a}`);
    // The steps' tones still point at dots in the turned picture.
    const tones = new Set(h.visual.groups.map((x) => x.tone));
    for (const st of h.steps) if (st.tone) assert.ok(tones.has(st.tone), `${tag} step tone ${st.tone}`);
  }
  assert.deepEqual(plain(Engine.getHint(s, 12, 2).visual),
    { type: 'dots', rows: 2, cols: 12, groups: [{ from: 0, to: 1, axis: 'row', tone: 'a' }, { from: 1, to: 2, axis: 'row', tone: 'b' }] });
  // Unchanged: split-10 keeps the area model when the dots don't fit, and pictures too big both ways stay off.
  assert.equal(Engine.getHint(s, 12, 7).visual.type, 'area');
  assert.equal(Engine.getHint(s, 12, 12).visual.type, 'area');
  assert.equal(Engine.getHint(s, 5, 14).visual.type, 'none');
});

// ---------- run ----------
let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}\n     ${err && err.message}`);
    if (process.env.VERBOSE) console.log(err);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exitCode = failed ? 1 : 0;
