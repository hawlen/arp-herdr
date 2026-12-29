// The miniature of options (the owner, 2026-12-12), the pure part: options.js. Every export, and the hostile cases of a file
// a council wrote (the panel does not trust it).
import test from "node:test";
import assert from "node:assert/strict";
const O = await import("../../home/mods/next-steps/options.js");
const { allCompleted, optionsSig, optionsOf, councilDue, optionTiles, councilLine, runsInHour, KIND_WORD, COUNCIL_SETTLE_MS, COUNCIL_PER_HOUR, COUNCIL_LOOK_MS } = O;

const NOW = 1_800_000_000_000;
const SIG = "t1|7|1000|2000";
const opt = (n, extra = {}) => ({ n, title: `Title ${n}`, why: `Why ${n}`, prompt: `Do thing ${n}`, kind: "build", by: "haiku", ...extra });
const file = (extra = {}) => ({ v: 1, terminal: "t1", for: SIG, status: "ready", at: NOW - 5000, options: [opt(1), opt(2), opt(3), opt(4)], council: { members: 3, answered: 3, chair: true, model: "haiku", ms: 14000, left: 0 }, ...extra });

test("the numbers and words are the ones named", () => {
  assert.equal(COUNCIL_SETTLE_MS, 3000);
  assert.equal(COUNCIL_PER_HOUR, 6);
  assert.equal(COUNCIL_LOOK_MS, 180000);
  assert.deepEqual(KIND_WORD, { finish: "Finish", check: "Check", fix: "Fix", build: "Build" });
});

test("allCompleted: on Completed, not at work, not blocked, and nobody else waits", () => {
  assert.equal(allCompleted({ status: "idle", shelf: "complete", others: 0 }), true);
  assert.equal(allCompleted({ status: "done", shelf: "complete", others: 0 }), true);
  assert.equal(allCompleted({ status: "idle", shelf: "complete", others: 1 }), false, "another session waits");
  assert.equal(allCompleted({ status: "working", shelf: "complete", others: 0 }), false);
  assert.equal(allCompleted({ status: "blocked", shelf: "complete", others: 0 }), false);
  for (const shelf of ["progress", "review", undefined, null]) assert.equal(allCompleted({ status: "idle", shelf, others: 0 }), false, String(shelf));
});

test("optionsSig names the run: key, turn, record time, plan time; a new run gives another", () => {
  assert.equal(optionsSig("t1", { turn: 7, at: 1000 }, { at: 2000 }), SIG);
  assert.equal(optionsSig("t1", null, undefined), "t1|||", "missing parts are empty");
  assert.notEqual(optionsSig("t1", { turn: 8, at: 1000 }, { at: 2000 }), SIG, "a new turn");
  assert.notEqual(optionsSig("t1", { turn: 7, at: 1001 }, { at: 2000 }), SIG, "a new record time");
  assert.notEqual(optionsSig("t1", { turn: 7, at: 1000 }, { at: 2001 }), SIG, "a new plan");
  assert.notEqual(optionsSig("t2", { turn: 7, at: 1000 }, { at: 2000 }), SIG, "another session");
  assert.equal(optionsSig("t1", { turn: { x: 1 }, at: ["y"] }, { at: {} }), "t1|||", "objects are not text");
});

test("optionsOf: no file, another version, another run: none", () => {
  for (const f of [null, undefined, "x", 5, [], {}, file({ v: 2 }), file({ v: "1" }), file({ for: "t1|7|1000|2001" }), file({ for: undefined }), file({ for: 5 })]) {
    const r = optionsOf(f, SIG, NOW);
    assert.equal(r.state, "none", JSON.stringify(f)?.slice(0, 40));
    assert.deepEqual(r.options, []);
  }
});

test("optionsOf: looking holds for 180 s and then the council did not come back", () => {
  const looking = (age) => file({ status: "looking", at: NOW - age, options: undefined, pid: 1 });
  assert.equal(optionsOf(looking(0), SIG, NOW).state, "looking");
  assert.equal(optionsOf(looking(179000), SIG, NOW).state, "looking", "179 s");
  assert.equal(optionsOf(looking(180000), SIG, NOW).state, "failed", "180 s exactly");
  const late = optionsOf(looking(181000), SIG, NOW);
  assert.equal(late.state, "failed", "181 s");
  assert.equal(late.error, "The council did not come back.");
  assert.equal(optionsOf(file({ status: "looking", at: undefined }), SIG, NOW).state, "failed", "no time at all: not looking");
  assert.equal(optionsOf(file({ status: "looking", at: NOW + 10 * 60000 }), SIG, NOW).state, "failed", "a time far in the future is not a council that is looking");
  assert.equal(optionsOf(looking(179000), SIG).state === "looking" || optionsOf(looking(179000), SIG).state === "failed", true, "the default clock is Date.now()");
});

test("optionsOf: a ready file gives up to four clean options, renumbered", () => {
  const r = optionsOf(file(), SIG, NOW);
  assert.equal(r.state, "ready");
  assert.deepEqual(r.options.map((o) => o.n), [1, 2, 3, 4]);
  assert.equal(r.options[1].title, "Title 2");
  assert.equal(r.at, NOW - 5000);
  assert.deepEqual(r.council, { members: 3, answered: 3, chair: true, model: "haiku", ms: 14000, left: 0 });
  const seven = optionsOf(file({ options: Array.from({ length: 7 }, (_x, i) => opt(i + 1)) }), SIG, NOW);
  assert.equal(seven.options.length, 4, "seven options: four");
  assert.deepEqual(seven.options.map((o) => o.title), ["Title 1", "Title 2", "Title 3", "Title 4"]);
  const holes = optionsOf(file({ options: [opt(5, { title: "" }), opt(9), null, "x", opt(3, { prompt: "   " }), opt(2)] }), SIG, NOW);
  assert.deepEqual(holes.options.map((o) => [o.n, o.title]), [[1, "Title 9"], [2, "Title 2"]], "no title or no prompt: dropped, the rest renumbered");
});

test("optionsOf: a hostile file is cleaned: strings only, one line, clipped, kind one of four", () => {
  const long = `${"A".repeat(300)}\n${"B".repeat(300)}\r\n\t${"C".repeat(300)}`;
  const r = optionsOf(file({ options: [
    opt(1, { title: long, why: long, prompt: long }),
    opt(2, { prompt: { text: "do it" } }),
    opt(3, { title: 42 }),
    opt(4, { kind: "rm -rf" }),
    opt(5, { kind: ["fix"] }),
    opt(6, { title: "  two\nlines\u0000here  ", why: undefined }),
  ] }), SIG, NOW);
  const [a, b, c] = r.options;
  assert.equal(a.title.length, 48);
  assert.equal(a.why.length, 110);
  assert.equal(a.prompt.length, 600);
  assert.ok(a.title.endsWith("…") && a.why.endsWith("…") && a.prompt.endsWith("…"));
  for (const s of [a.title, a.why, a.prompt]) assert.equal(/[\n\r\t\u0000]/.test(s), false, "one line");
  assert.equal(b.kind, "build", "kind rm -rf: build");
  assert.equal(c.kind, "build", "kind as an array: build");
  assert.equal(r.options.length, 4, "an object as the prompt and a number as the title: dropped (and the list stops at four)");
  assert.equal(r.options[3].title, "two lines here", "control characters and line breaks become one space");
  assert.equal(r.options[3].why, "", "a missing why is empty, not 'undefined'");
  assert.equal(optionsOf(file({ options: "not a list" }), SIG, NOW).state, "failed");
  assert.equal(optionsOf(file({ options: { length: 99 } }), SIG, NOW).state, "failed");
});

test("optionsOf: a hostile council block and error are clean too", () => {
  const r = optionsOf(file({ council: { members: "3", answered: NaN, chair: "yes", model: { x: 1 }, ms: Infinity, left: -1 } }), SIG, NOW);
  assert.deepEqual(r.council, { members: 0, answered: 0, chair: false, model: "", ms: 0, left: -1 });
  assert.equal(optionsOf(file({ council: "x" }), SIG, NOW).council, null);
  const f = optionsOf(file({ status: "failed", options: undefined, error: `bad\n${"e".repeat(500)}` }), SIG, NOW);
  assert.equal(f.state, "failed");
  assert.equal(f.error.length, 300);
  assert.equal(f.error.includes("\n"), false);
  assert.equal(optionsOf(file({ status: "failed", error: {} }), SIG, NOW).error, "The council did not finish.");
  assert.equal(optionsOf(file({ status: "weird" }), SIG, NOW).state, "failed", "an unknown status is a failure, not 'none' (that would start a run)");
});

test("optionsOf: ready with no valid option is failed", () => {
  for (const options of [[], undefined, [{}], [opt(1, { title: "" })], [null, 3, "x"]]) {
    const r = optionsOf(file({ options }), SIG, NOW);
    assert.equal(r.state, "failed");
    assert.deepEqual(r.options, []);
    assert.ok(r.error);
  }
});

const due = (o = {}) => ({ loaded: true, visible: true, expanded: true, tab: "next", completed: true, since: NOW - COUNCIL_SETTLE_MS, now: NOW, reports: true, state: "none", running: false, tried: new Set(), runs: [], sig: SIG, ...o });

test("councilDue: true when everything holds", () => {
  assert.equal(councilDue(due()), true);
  assert.equal(councilDue(due({ since: NOW - 10000 })), true);
});

test("councilDue: each single condition turns it false", () => {
  const off = {
    loaded: false, visible: false, expanded: false, tab: "progress", completed: false,
    since: NOW - COUNCIL_SETTLE_MS + 1, // one millisecond short of 3 s
    reports: false, state: "ready", running: true, tried: new Set([SIG]), sig: "",
  };
  for (const [k, v] of Object.entries(off)) assert.equal(councilDue(due({ [k]: v })), false, k);
  for (const state of ["looking", "failed", "ready"]) assert.equal(councilDue(due({ state })), false, `a ${state} file for this run never starts another`);
  assert.equal(councilDue(due({ since: 0 })), false, "completed has not begun");
  assert.equal(councilDue(due({ tried: new Set(["other"]) })), true, "another sig was tried: this one is still due");
  for (const tab of ["complete", "review"]) assert.equal(councilDue(due({ tab })), false, tab);
});

test("councilDue: the hourly limit is 6: five runs in the last hour still allow one, six do not", () => {
  const runs = (n, age = 1000) => Array.from({ length: n }, (_x, i) => NOW - age - i);
  assert.equal(councilDue(due({ runs: runs(5) })), true, "5 runs");
  assert.equal(councilDue(due({ runs: runs(6) })), false, "6 runs");
  assert.equal(councilDue(due({ runs: runs(9) })), false, "9 runs");
  assert.equal(councilDue(due({ runs: runs(6, 3600000 + 1) })), true, "six runs, all more than an hour old");
  assert.equal(councilDue(due({ runs: [...runs(5), NOW - 3600000 - 5] })), true, "five and an old one");
  assert.equal(councilDue(due({ runs: undefined })), true, "no list: none run");
  assert.equal(runsInHour(["x", null, NOW - 1, NOW - 4000000], NOW), 1, "only numbers within the hour");
});

test("optionTiles: two columns from 280 px, whole pixels, one column below", () => {
  assert.deepEqual(optionTiles(279), { cols: 1, w: 251, h: 92 });
  assert.deepEqual(optionTiles(280), { cols: 2, w: 122, h: 112 });
  assert.deepEqual(optionTiles(330), { cols: 2, w: 147, h: 112 });
  assert.deepEqual(optionTiles(500), { cols: 2, w: 232, h: 112 });
  for (const w of [160, 279, 280, 281, 330, 331, 447, 500, 800]) {
    const g = optionTiles(w);
    assert.ok(Number.isInteger(g.w) && Number.isInteger(g.h), `${w}: whole pixels`);
    assert.ok(g.cols * g.w + (g.cols - 1) * 8 <= w - 28, `${w}: the row fits the scroll area`);
  }
  assert.equal(optionTiles(undefined).cols, 1, "no width: a single column that still fits");
});

test("councilLine: who looked, how long it took, and how long ago when it is a minute or more", () => {
  assert.equal(councilLine({ members: 3, answered: 3, ms: 14000 }, NOW - 5000, NOW), "A council of 3 found these in 14 s");
  assert.equal(councilLine({ members: 3, answered: 2, ms: 14000 }, NOW - 5000, NOW), "A council of 3 (2 answered) found these in 14 s");
  assert.equal(councilLine({ members: 3, answered: 3, ms: 14000 }, NOW - 125000, NOW), "A council of 3 found these in 14 s · 2 m ago");
  assert.equal(councilLine({ members: 3, ms: 90000 }, 0, NOW), "A council of 3 found these in 1 m");
  assert.equal(councilLine(null, undefined, NOW), "A council found these");
  assert.equal(councilLine({ members: "many", ms: "slow" }, "x", NOW), "A council found these", "hostile numbers are ignored");
  assert.equal(councilLine({ members: 3, ms: 200 }, 0, NOW), "A council of 3 found these in 1 s", "never 0 s");
});
