// The miniature of options on the Next steps tab (the owner, 2026-12-12): when everything is completed the tab is "All
// completed." and up to four tiles of what can be started next; the panel starts the council by itself. main.js runs for
// real on the stand-in UI modules (stub-loader.mjs); a drawn tile is "clicked" through globalThis.__stub.clicks by its id,
// time is driven by replacing Date.now, and the council is never really run (exec is a recorder).
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { statusKey } = await import("../../home/mods/next-steps/logic.js");
const { optionsSig, COUNCIL_SETTLE_MS, COUNCIL_PER_HOUR } = await import("../../home/mods/next-steps/options.js");

const TAB = "next-steps.tab";
const DONE = "next-steps.done";
const RUNS = "next-steps.council";
const T = new Proxy({}, { get: () => "#000000" });
const HOME = "/tmp/stub-home";
const REAL_NOW = Date.now;
const NOW0 = 1_800_000_000_000;
let now = NOW0;
const clock = (at) => { now = at; Date.now = () => now; };
test.afterEach(() => { Date.now = REAL_NOW; delete globalThis.__stub.layoutTree; delete globalThis.__stub.windowState; });

const SHOWN = { address: "dn", status: "done", since: 1000 };
const OTHER = { address: "w2", status: "idle", since: 1000 };
const KEY = statusKey(SHOWN.address);
const REC = () => ({ reply: "All done.", parsed: { title: "Built the thing", summary: ["It builds", "It passes"], questions: [], replies: ["Go on"] }, at: 1000, turn: 7 });
const PLAN = () => ({ summary: "Ship it", at: 2000, rows: [{ title: "Build", steps: [{ title: "Code", st: "done" }] }] });
const SIG = optionsSig(KEY, REC(), PLAN());
const opt = (n, extra = {}) => ({ n, title: `Title ${n}`, why: `Why ${n}`, prompt: `Do thing ${n}`, kind: ["finish", "check", "fix", "build"][n - 1] ?? "build", by: "haiku", ...extra });
const FILE = (extra = {}) => ({ v: 1, terminal: KEY, for: SIG, status: "ready", at: NOW0 - 5000, options: [opt(1), opt(2), opt(3), opt(4)], council: { members: 3, answered: 3, chair: true, model: "haiku", ms: 14000, left: 0 }, ...extra });

const cxOf = () => { const q = []; const cx = { queue: q, notified: 0, notify() { cx.notified++; }, spawn: (f) => { const r = f(cx); q.push(r); return r; }, stop_propagation() {}, timer: { after() {} } }; return cx; };
// A cx whose spawned work does not start until the test lets it: "a run in flight" can be looked at.
const heldCx = () => { const held = []; const cx = { held, notified: 0, notify() { cx.notified++; }, spawn: (f) => { held.push(f); }, stop_propagation() {}, timer: { after() {} } }; return cx; };

// The panel as the other screen tests make it (no init), with the council's state added.
function make({ shown = SHOWN, others = [], declared = "done", rec = REC(), plan = PLAN(), file = FILE(), tab = "next", act = true } = {}) {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, trace() {},
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {},
    recsLoaded: true, council: { since: 0, sig: "", running: null, tried: new Set(), failed: new Map() } });
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: { [TAB]: tab }, sharedCalls: {}, clicks: {}, kids: [], agentsCalls: 0, terminalsCalls: 0,
    agents: [shown, ...others].filter(Boolean), terminals: [shown, ...others].filter(Boolean).map((a) => ({ address: a.address })) });
  if (shown && declared) p.declared.set(KEY, { kind: declared, text: "Built the thing", at: 1500, source: "agent" });
  for (const o of others) p.declared.set(statusKey(o.address), { kind: "answer", text: "Pick one", at: 1500, source: "agent" });
  if (rec) p.recs.set(KEY, rec);
  if (plan) p.recs.set(`${KEY}.plan`, plan);
  if (act) p.recs.set(`${KEY}.act`, { at: 900, text: "x" });
  if (file) p.recs.set(`${KEY}.options`, file);
  p.look = () => T;
  p.shown = () => shown;
  return p;
}
const draw = (p) => { Object.assign(globalThis.__stub, { clicks: {}, kids: [] }); p.snapshot = { at: Date.now() }; p.draw({}); };
const ids = () => Object.keys(globalThis.__stub.clicks);
const texts = () => globalThis.__stub.kids.filter((k) => typeof k === "string");
const press = async (id, cx = cxOf()) => {
  const h = globalThis.__stub.clicks[id];
  assert.equal(typeof h, "function", `nothing clickable was drawn with the id ${id}; drawn: ${ids().filter((k) => k.startsWith("ns-")).join(", ")}`);
  await h({}, cx);
  await Promise.all(cx.queue ?? []);
  return cx;
};
const tiles = () => ids().filter((k) => /^ns-opt-\d$/.test(k));
const councilExecs = () => globalThis.__stub.execs.filter((e) => e[0] === "node");

// ---- a. the miniature ----------------------------------------------------------------------------------------------

test("a: a completed session with nobody else waiting and options for its run: four tiles, 'All completed.', no reply cards", () => {
  const p = make();
  draw(p);
  assert.deepEqual(tiles(), ["ns-opt-1", "ns-opt-2", "ns-opt-3", "ns-opt-4"]);
  assert.ok(ids().includes("ns-opt-show") && ids().includes("ns-opt-again"));
  const all = texts();
  for (const s of ["All completed.", "Show the finished run", "Built the thing", "WHAT YOU CAN START NEXT", "Look again", "A council of 3 found these in 14 s", "FINISH", "CHECK", "FIX", "BUILD", "1", "4"]) assert.ok(all.includes(s), `drawn: ${s}`);
  for (let n = 1; n <= 4; n++) for (const s of [`Title ${n}`, `Why ${n}`]) assert.ok(all.includes(s), s);
  assert.equal(ids().some((k) => k.startsWith("ns-reply-")), false, "no reply cards");
  assert.equal(all.some((s) => /Nothing asked/.test(s)), false);
  assert.equal(ids().includes("ns-complete") || ids().includes("ns-later"), false, "no Complete / Do later chips on the miniature");
  assert.equal(p.cards.length, 4, "the four tiles are the numbered cards, in order");
  assert.equal(p.hasCtx, true, "said done by itself: where things stand stays");
  assert.ok(p.input !== undefined);
});

test("a: the box under the miniature is the usual one, and Show the finished run goes to Completed", async () => {
  const p = make();
  draw(p);
  await press("ns-opt-show");
  assert.equal(globalThis.__stub.shared[TAB], "complete");
});

// ---- b. when it is not drawn -----------------------------------------------------------------------------------------

test("b: not drawn while another session waits (the normal card is)", () => {
  const p = make({ others: [OTHER] });
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.equal(texts().includes("All completed."), false);
  assert.ok(ids().includes("ns-reply-0"), "the normal card with its reply cards");
});

test("b: not drawn when the session is on Progress or on Review", () => {
  for (const declared of ["answer", "review"]) {
    const p = make({ declared });
    draw(p);
    assert.deepEqual(tiles(), [], declared);
    assert.equal(texts().includes("All completed."), false, declared);
  }
});

test("b: not drawn while the session works", () => {
  const p = make({ shown: { ...SHOWN, status: "working" }, declared: null });
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.equal(texts().includes("All completed."), false);
});

test("b: not drawn on the other tabs", () => {
  for (const tab of ["progress", "complete", "review"]) {
    const p = make({ tab });
    draw(p);
    assert.deepEqual(tiles(), [], tab);
    assert.equal(texts().includes("All completed."), false, tab);
  }
});

test("b: a file for another run draws only 'All completed.'", () => {
  const p = make({ file: FILE({ for: "dn|6|1000|2000" }) });
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.equal(ids().includes("ns-opt-again"), false);
  assert.ok(texts().includes("All completed."));
  assert.equal(texts().some((s) => /council is looking/.test(s)), false, "no council row either: none is in flight");
});

test("b: no file at all: only 'All completed.' (the run starts from the timer)", () => {
  const p = make({ file: null });
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.ok(texts().includes("All completed."));
});

// ---- c. where things stand -------------------------------------------------------------------------------------------

test("c: he completed it himself: no 'Where things stand'; it said it is done by itself: it stays", () => {
  const mine = make();
  globalThis.__stub.shared[DONE] = { [KEY]: { all: { at: 2000, status: "done" } } };
  mine.snapshot = { at: Date.now() };
  assert.equal(mine.isDone(SHOWN), true);
  const a = mine.agent(T, SHOWN, [], 330);
  assert.equal(a.ctx, null, "completed by him: only the miniature");
  assert.ok(a.el && a.head);
  assert.equal(a.box, "Type the next instruction");
  const own = make();
  own.snapshot = { at: Date.now() };
  assert.equal(own.isDone(SHOWN), false);
  const b = own.agent(T, SHOWN, [], 330);
  assert.ok(b.ctx, "on Completed by itself: where things stand is kept");
  const plain = make();
  plain.snapshot = { at: Date.now() };
  assert.ok(plain.agent(T, SHOWN).ctx, "without rows the card is the normal one, and its ctx is there as before");
});

test("c: sig and top change when the options appear or change, so the click guard covers the tiles", () => {
  const sigOf = (file) => { const p = make({ file }); p.snapshot = { at: Date.now() }; const v = p.agent(T, SHOWN, [], 330); return [v.sig, v.top]; };
  const none = sigOf(null), ready = sigOf(FILE()), later = sigOf(FILE({ at: NOW0 + 9000 })), failed = sigOf(FILE({ status: "failed", options: undefined, error: "x" }));
  const all = [none, ready, later, failed];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { assert.notEqual(all[i][0], all[j][0], `sig ${i} vs ${j}`); assert.notEqual(all[i][1], all[j][1], `top ${i} vs ${j}`); }
});

// ---- d. a click sends that option -----------------------------------------------------------------------------------

test("d: a click on a tile sends exactly that option's prompt to the shown session; not while it has just appeared", async () => {
  const p = make();
  const sent = [];
  p.send = async (_cx, a, text) => { sent.push([a.address, text]); return true; };
  draw(p); // a new card: shownAt = now
  await press("ns-opt-2");
  assert.deepEqual(sent, [], "the tiles had only just appeared: nothing is sent");
  assert.match(p.note.text, /only just appeared/);
  p.shownAt = Date.now() - 2000;
  await press("ns-opt-2");
  assert.deepEqual(sent, [["dn", "Do thing 2"]]);
  p.shownAt = Date.now() - 2000;
  await press("ns-opt-4");
  assert.deepEqual(sent.at(-1), ["dn", "Do thing 4"]);
  p.busy = true;
  await press("ns-opt-1");
  assert.equal(sent.length, 2, "still sending the last click: nothing");
});

test("d: the numbered command pick-2 does what the click does", async () => {
  const p = make();
  const sent = [];
  p.send = async (_cx, a, text) => { sent.push([a.address, text]); return true; };
  draw(p);
  p.shownAt = Date.now() - 2000;
  await p.cards[1](cxOf());
  assert.deepEqual(sent, [["dn", "Do thing 2"]]);
  p.shownAt = Date.now();
  await p.cards[2](cxOf());
  assert.equal(sent.length, 1, "the guard holds for the command too");
});

// ---- e. looking and failed ------------------------------------------------------------------------------------------

test("e: a looking file draws the council row and no tile", () => {
  clock(NOW0);
  const p = make({ file: FILE({ status: "looking", options: undefined, pid: 5, at: NOW0 - 1000 }) });
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.ok(texts().includes("A council is looking at what can be started next…"));
  assert.ok(texts().includes("All completed."));
  assert.equal(ids().includes("ns-opt-again"), false);
});

test("e: a run this panel has in flight draws the row too, even over an older ready file", () => {
  const p = make();
  p.council.running = { key: KEY, sig: SIG, at: NOW0 };
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.ok(texts().some((s) => /council is looking/.test(s)));
  const q = make({ file: null });
  q.council.running = { key: KEY, sig: "another", at: NOW0 };
  draw(q);
  assert.equal(texts().some((s) => /council is looking/.test(s)), false, "a run for another sig is not this screen's");
});

test("e: a looking file that is 181 s old is a failure with the reason", () => {
  clock(NOW0);
  const p = make({ file: FILE({ status: "looking", options: undefined, at: NOW0 - 181000 }) });
  draw(p);
  assert.ok(texts().includes("The council found no options."));
  assert.ok(texts().includes("The council did not come back."));
  assert.ok(ids().includes("ns-opt-again"));
});

test("e: a failed file draws the line, the clipped error and Look again", () => {
  const p = make({ file: FILE({ status: "failed", options: undefined, error: `model said no\n${"x".repeat(400)}` }) });
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.ok(texts().includes("The council found no options."));
  const err = texts().find((s) => s.startsWith("model said no"));
  assert.ok(err && err.length <= 140 && !err.includes("\n"), `error text: ${err?.length}`);
  assert.ok(ids().includes("ns-opt-again"));
});

// ---- f. the council starts by itself ---------------------------------------------------------------------------------

const tick = (p, cx) => { p.snapshot = null; p.autoCouncil(cx); };
const settled = (p, cx) => { clock(NOW0); tick(p, cx); clock(NOW0 + COUNCIL_SETTLE_MS); tick(p, cx); };
const WANT = ["node", `${HOME}/mods/next-steps/bin/herdr-council.mjs`, "run", KEY, "--home", HOME, "--sig", SIG];

test("f: 3 s after it was completed the council is started once: node, the runner, run, key, --home, --sig", async () => {
  const p = make({ file: null });
  const cx = heldCx();
  clock(NOW0);
  tick(p, cx);
  assert.equal(cx.held.length, 0, "not at once");
  clock(NOW0 + COUNCIL_SETTLE_MS - 1);
  tick(p, cx);
  assert.equal(cx.held.length, 0, "not 1 ms short of 3 s");
  clock(NOW0 + COUNCIL_SETTLE_MS);
  tick(p, cx);
  assert.equal(cx.held.length, 1, "started");
  assert.deepEqual(p.council.running, { key: KEY, sig: SIG, at: NOW0 + COUNCIL_SETTLE_MS });
  assert.equal(councilExecs().length, 0, "the spawned work has not run yet");
  await cx.held[0](cx);
  assert.equal(councilExecs().length, 1);
  assert.equal(councilExecs()[0][0], "node");
  assert.deepEqual(councilExecs()[0][1], WANT.slice(1));
  assert.deepEqual(councilExecs()[0][2], { timeout: 150000 });
  assert.equal(councilExecs()[0][1].includes("--force"), false);
  assert.equal(p.council.running, null, "after it ends nothing is in flight");
});

test("f: a second tick while it runs does not start another; after it ends the same run is not run again", async () => {
  const p = make({ file: null });
  const cx = heldCx();
  settled(p, cx);
  assert.equal(cx.held.length, 1);
  clock(NOW0 + 20000);
  tick(p, cx);
  tick(p, cx);
  assert.equal(cx.held.length, 1, "one in flight at a time");
  await cx.held[0](cx);
  clock(NOW0 + 60000);
  tick(p, cx);
  clock(NOW0 + 120000);
  tick(p, cx);
  assert.equal(cx.held.length, 1, "the same run is tried once, even though its file is still missing");
  assert.equal(p.council.tried.has(SIG), true);
  assert.equal(councilExecs().length, 1);
});

test("f: a new run (another sig) that is completed while a council is still in flight waits: never two at once", async () => {
  const p = make({ file: null });
  const cx = heldCx();
  settled(p, cx);
  assert.equal(cx.held.length, 1);
  p.recs.set(KEY, { ...REC(), turn: 8 }); // the session worked again and finished again while the council ran
  clock(NOW0 + 10000);
  tick(p, cx);
  clock(NOW0 + 10000 + COUNCIL_SETTLE_MS);
  tick(p, cx);
  assert.equal(cx.held.length, 1, "one council in flight per panel");
  await cx.held[0](cx);
  clock(NOW0 + 20000);
  tick(p, cx);
  assert.equal(cx.held.length, 2, "once the first has ended, the new run gets its council");
});

test("f: a new run in the session (a new turn) is looked at again", async () => {
  const p = make({ file: null });
  const cx = heldCx();
  settled(p, cx);
  await cx.held[0](cx);
  p.recs.set(KEY, { ...REC(), turn: 8 });
  const sig2 = optionsSig(KEY, p.recs.get(KEY), PLAN());
  assert.notEqual(sig2, SIG);
  clock(NOW0 + 10000);
  tick(p, cx);
  assert.equal(cx.held.length, 1, "the new run must also be completed for 3 s first");
  clock(NOW0 + 10000 + COUNCIL_SETTLE_MS);
  tick(p, cx);
  assert.equal(cx.held.length, 2);
  await cx.held[1](cx);
  assert.equal(councilExecs().length, 2);
  assert.equal(councilExecs()[1][1][councilExecs()[1][1].indexOf("--sig") + 1], sig2);
});

test("f: a file for this run (ready, failed, looking) starts nothing", () => {
  for (const file of [FILE(), FILE({ status: "failed", options: undefined, error: "x" }), FILE({ status: "looking", options: undefined, at: NOW0 })]) {
    const p = make({ file });
    const cx = heldCx();
    settled(p, cx);
    assert.equal(cx.held.length, 0, file.status);
  }
});

test("f: no run when another session waits, or it is not completed, or it works", () => {
  for (const o of [{ others: [OTHER] }, { declared: "answer" }, { declared: "review" }, { shown: { ...SHOWN, status: "working" }, declared: null }, { shown: { ...SHOWN, status: "blocked" }, declared: null }]) {
    const p = make({ file: null, ...o });
    const cx = heldCx();
    settled(p, cx);
    assert.equal(cx.held.length, 0, JSON.stringify(Object.keys(o)));
    assert.equal(p.council.since, 0, "the 3 s clock is not running");
  }
});

test("f: no run when the tab is not Next steps, the panel is folded, the window is hidden, or the session does not report here", () => {
  const no = (what, p) => { const cx = heldCx(); settled(p, cx); assert.equal(cx.held.length, 0, what); };
  for (const tab of ["progress", "complete", "review"]) no(`tab ${tab}`, make({ file: null, tab }));
  const folded = make({ file: null });
  globalThis.__stub.layoutTree = { id: "root", children: [{ id: "next-steps", size: { px: 44 } }] };
  no("folded", folded);
  globalThis.__stub.layoutTree = { id: "root", children: [{ id: "next-steps", size: { px: 330 }, hidden: true }] };
  no("hidden column", make({ file: null }));
  delete globalThis.__stub.layoutTree;
  globalThis.__stub.windowState = { visible: false };
  no("window hidden", make({ file: null }));
  delete globalThis.__stub.windowState;
  no("no .act record", make({ file: null, act: false }));
  const loading = make({ file: null });
  loading.recsLoaded = false;
  no("records not loaded", loading);
  // and with the tree there and wide, it does run
  globalThis.__stub.layoutTree = { id: "root", children: [{ id: "next-steps", size: { px: 330 } }] };
  const cx = heldCx();
  settled(make({ file: null }), cx);
  assert.equal(cx.held.length, 1, "the same setup, open and visible: it runs");
});

test("f: the hour's list is kept in the shared value, and six runs in the hour stop the panel", async () => {
  const p = make({ file: null });
  const cx = heldCx();
  settled(p, cx);
  assert.deepEqual(globalThis.__stub.shared[RUNS], { runs: [NOW0 + COUNCIL_SETTLE_MS] }, "the start time is written");
  await cx.held[0](cx);
  const full = make({ file: null });
  globalThis.__stub.shared[RUNS] = { runs: Array.from({ length: COUNCIL_PER_HOUR }, (_x, i) => NOW0 - 1000 * (i + 1)) };
  const cx2 = heldCx();
  settled(full, cx2);
  assert.equal(cx2.held.length, 0, "6 runs in the last hour");
  const five = make({ file: null });
  globalThis.__stub.shared[RUNS] = { runs: Array.from({ length: COUNCIL_PER_HOUR - 1 }, (_x, i) => NOW0 - 1000 * (i + 1)) };
  const cx3 = heldCx();
  settled(five, cx3);
  assert.equal(cx3.held.length, 1, "5 runs: one more");
  assert.equal(globalThis.__stub.shared[RUNS].runs.length, 6, "and it is on the list");
  const old = make({ file: null });
  globalThis.__stub.shared[RUNS] = { runs: Array.from({ length: 9 }, (_x, i) => NOW0 - 3700000 - i) };
  const cx4 = heldCx();
  settled(old, cx4);
  assert.equal(cx4.held.length, 1, "runs older than an hour do not count");
  assert.equal(globalThis.__stub.shared[RUNS].runs.length, 1, "and they are not kept");
});

test("f: the tick is cheap: nothing is executed or read before it is due", () => {
  const p = make({ file: null });
  const cx = heldCx();
  clock(NOW0);
  for (let i = 0; i < 3; i++) { clock(NOW0 + i * 900); tick(p, cx); }
  assert.equal(globalThis.__stub.execs.length, 0, "no exec in the first seconds");
  const progress = make({ file: null, tab: "progress" });
  globalThis.__stub.agentsCalls = 0; globalThis.__stub.terminalsCalls = 0;
  tick(progress, cx);
  assert.deepEqual([globalThis.__stub.agentsCalls, globalThis.__stub.terminalsCalls], [0, 0], "on another tab: Herdr's lists are not asked at all");
});

// ---- g. Look again ----------------------------------------------------------------------------------------------------

test("g: Look again starts a forced run, not counted as tried but counted in the hour", async () => {
  clock(NOW0);
  const p = make();
  draw(p);
  const cx = heldCx();
  await press("ns-opt-again", cx);
  assert.equal(cx.held.length, 1);
  assert.deepEqual(globalThis.__stub.shared[RUNS], { runs: [NOW0] });
  assert.equal(p.council.tried.has(SIG), false, "tried is for the runs it starts by itself");
  await cx.held[0](cx);
  assert.deepEqual(councilExecs()[0][1], [...WANT.slice(1), "--force"]);
  assert.equal(p.council.running, null);
});

test("g: Look again is refused with a note while one is in flight, and at the hourly limit", async () => {
  clock(NOW0);
  const p = make();
  draw(p);
  const cx = heldCx();
  await press("ns-opt-again", cx);
  await press("ns-opt-again", cx);
  assert.equal(cx.held.length, 1, "a second click while one runs does nothing more");
  assert.match(p.note.text, /still looking/);
  const q = make();
  globalThis.__stub.shared[RUNS] = { runs: Array.from({ length: COUNCIL_PER_HOUR }, (_x, i) => NOW0 - 1000 * (i + 1)) };
  draw(q);
  const cx2 = heldCx();
  await press("ns-opt-again", cx2);
  assert.equal(cx2.held.length, 0);
  assert.equal(q.note.text, "The council already ran 6 times this hour.");
  assert.equal(q.note.level, "info");
  assert.equal(councilExecs().length, 0);
  const r = make();
  globalThis.__stub.shared[RUNS] = { runs: Array.from({ length: COUNCIL_PER_HOUR - 1 }, (_x, i) => NOW0 - 1000 * (i + 1)) };
  draw(r);
  const cx3 = heldCx();
  await press("ns-opt-again", cx3);
  assert.equal(cx3.held.length, 1, "five in the hour: the sixth is allowed");
});

// ---- h. a draw is cheap ------------------------------------------------------------------------------------------------

test("h: drawing the miniature executes nothing and asks Herdr for its lists no more often than the normal card", () => {
  const p = make();
  draw(p);
  assert.deepEqual(tiles().length, 4);
  assert.equal(globalThis.__stub.execs.length, 0, "no exec in a draw");
  const on = [globalThis.__stub.agentsCalls, globalThis.__stub.terminalsCalls];
  const off = make({ others: [OTHER] });
  draw(off);
  assert.deepEqual(tiles(), []);
  const normal = [globalThis.__stub.agentsCalls, globalThis.__stub.terminalsCalls];
  assert.ok(on[0] <= normal[0] && on[1] <= normal[1], `lists with the feature ${on}, without ${normal}`);
  assert.deepEqual(on, [1, 1], "once each");
});

test("h: the options file is checked once for the same record object, however many draws", () => {
  let reads = 0;
  const file = FILE();
  const watched = Object.create(null);
  for (const k of Object.keys(file)) if (k !== "options") watched[k] = file[k];
  Object.defineProperty(watched, "options", { enumerable: true, get() { reads++; return file.options; } });
  const p = make({ file: watched });
  draw(p);
  assert.equal(tiles().length, 4);
  const first = reads;
  assert.ok(first > 0, "read for the first draw");
  for (let i = 0; i < 5; i++) draw(p);
  assert.equal(reads, first, `five more draws read the options ${reads - first} more times`);
  for (let i = 0; i < 5; i++) { p.snapshot = null; p.autoCouncil(heldCx()); }
  assert.equal(reads, first, "the tick uses the kept result too");
  p.recs.set(`${KEY}.options`, { ...FILE(), get options() { reads++; return FILE().options; } });
  draw(p);
  assert.ok(reads > first, "a new record object (the file changed) is checked");
});

test("h: a looking file is read again for its age, so it cannot look for ever", () => {
  clock(NOW0);
  const p = make({ file: FILE({ status: "looking", options: undefined, at: NOW0 - 100000 }) });
  draw(p);
  assert.ok(texts().some((s) => /council is looking/.test(s)));
  clock(NOW0 + 90000); // 190 s old
  draw(p);
  assert.ok(texts().includes("The council did not come back."), "the same record object, but past 180 s: failed");
});

// ---- i. a hostile file -----------------------------------------------------------------------------------------------

test("i: a ready file with a 600-character title and a prompt with line breaks draws clipped one-line texts and sends the cleaned prompt", async () => {
  const hostile = FILE({ options: [
    { n: 9, title: `${"T".repeat(300)}\n${"U".repeat(300)}`, why: `${"w".repeat(50)}\n${"v".repeat(200)}`, prompt: "Run the tests.\n\nThen   fix\tthem;\r\nreport back.", kind: "rm -rf", by: "x" },
    { title: "Fine", why: "ok", prompt: { not: "text" }, kind: "fix" },
    { title: "Second", why: "ok", prompt: "Do the second", kind: "check" },
  ] });
  const p = make({ file: hostile });
  const sent = [];
  p.send = async (_cx, a, text) => { sent.push([a.address, text]); return true; };
  draw(p);
  assert.deepEqual(tiles(), ["ns-opt-1", "ns-opt-2"], "the option whose prompt is an object is dropped, the rest renumbered");
  const t = texts().find((s) => s.startsWith("TTT"));
  assert.equal(t.length, 48);
  assert.equal(/[\n\r\t]/.test(t), false);
  const why = texts().find((s) => s.startsWith("www"));
  assert.ok(why.length <= 110 && !why.includes("\n"));
  assert.ok(texts().includes("BUILD"), "kind rm -rf is drawn as Build");
  p.shownAt = Date.now() - 2000;
  await press("ns-opt-1");
  assert.deepEqual(sent, [["dn", "Run the tests. Then fix them; report back."]]);
  p.shownAt = Date.now() - 2000;
  await press("ns-opt-2");
  assert.deepEqual(sent.at(-1), ["dn", "Do the second"]);
});

test("existing behaviour: a completed session with another one waiting keeps the normal card, and agent() without rows is unchanged", () => {
  const p = make({ others: [OTHER] });
  p.snapshot = { at: Date.now() };
  const v = p.agent(T, SHOWN, [{ a: OTHER }], 330);
  assert.ok(v.ctx);
  assert.match(v.sig, /^dn\|1000\|/, "the normal card's sig");
});

// ---- a run that left nothing behind -----------------------------------------------------------------------------------
test("e: the council ran for this run and left no file: it says so and offers Look again (never a dead end)", () => {
  const p = make({ file: null });
  p.council.tried.add(SIG);
  draw(p);
  assert.deepEqual(tiles(), []);
  assert.ok(texts().includes("All completed."));
  assert.ok(texts().includes("The council found no options."));
  assert.ok(texts().includes("The council did not come back."));
  assert.ok(ids().includes("ns-opt-again"));
});

test("e: no file and no run tried yet: only 'All completed.' (the run starts from the timer)", () => {
  const p = make({ file: null });
  draw(p);
  assert.ok(texts().includes("All completed."));
  assert.equal(texts().includes("The council found no options."), false);
  assert.equal(ids().includes("ns-opt-again"), false);
});

test("e: no file, tried, and the run is still in flight: the council row, not the failure", () => {
  const p = make({ file: null });
  p.council.tried.add(SIG);
  p.council.running = { key: KEY, sig: SIG, at: Date.now() };
  draw(p);
  assert.ok(texts().some((s) => /council is looking/.test(s)));
  assert.equal(texts().includes("The council found no options."), false);
});
