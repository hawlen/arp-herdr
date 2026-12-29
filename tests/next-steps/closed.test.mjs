// Closed sessions (the owner, 2026-12-13): "if I close a session in Later to release memory in the RAM - the right side panel
// will remember it and ahve the card tehre with a button: Restart." and "The Completed tab will hold all the memory, just
// as it is in the ledger." The real draw() and the real timer sweep run on the stand-in UI modules; a test closes a
// session by taking it out of the stand-in agent list.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { closedEntry, closedSince, addClosed, sweepClosed, closedOn, restartArgv, dayLabel, validSession, statusKey, CLOSED_STEPS, RESTART_HIDE_MS } = await import("../../home/mods/next-steps/logic.js");

const CLOSED = "next-steps.closed";
const LATER = "next-steps.later";
const DONE = "next-steps.done";
const TAB = "next-steps.tab";
const T = new Proxy({}, { get: () => "#000000" });
const SID = "33333333-4444-4555-8666-777777777777";
const SID2 = "11111111-2222-3333-4444-555555555555";
const ag = (address, status, since = Date.now() - 10000) => ({ address, status, since, space: "s1", space_name: "Notes" });
const cxOf = () => { const cx = { stopped: 0, notified: 0, stop_propagation() { cx.stopped++; }, notify() { cx.notified++; }, spawn: (f) => f(cx), timer: { after() {} } }; return cx; };
const PLAN = () => ({ summary: "Ship the Notes app", at: 1, rows: [{ title: "Build", steps: [{ title: "Write code", st: "done" }, { title: "Write tests", st: "todo" }] }] });

// ---- the rules, on their own ------------------------------------------------------------------------------------

test("a closed entry keeps titles and marks only, at most CLOSED_STEPS steps, and only a real session id", () => {
  const big = { summary: "x", rows: [{ title: "A", steps: Array.from({ length: 30 }, (_x, i) => ({ title: `s${i}`, st: "done", why: "long reason" })) },
    { title: "B", steps: Array.from({ length: 30 }, (_x, i) => ({ title: `t${i}`, st: "weird" })) }] };
  const e = closedEntry({ key: "k", session: SID, shelf: "review", name: "Notes", plan: big, at: 5 });
  assert.equal(e.plan.rows.flatMap((r) => r.steps).length, CLOSED_STEPS);
  assert.equal(e.plan.rows[0].steps[0].why, undefined, "no reasons kept");
  assert.equal(e.plan.rows[1].steps[0].st, "todo", "an unknown mark becomes todo");
  assert.equal(e.session, SID);
  assert.equal(closedEntry({ key: "k", session: "x; rm -rf ~", shelf: "review", name: "n" }).session, null, "not a session id: dropped");
  assert.equal(closedEntry({ key: "k", shelf: "other", name: "" }).shelf, "review");
  assert.equal(closedEntry({ key: "k", shelf: "other", name: "" }).name, "agent");
  assert.equal(validSession(SID), true);
  assert.equal(validSession(`${SID} --x`), false);
});

test("closedSince: only sessions gone from a list that looks real", () => {
  const w = new Map([["a", { key: "a" }], ["b", { key: "b" }]]);
  assert.deepEqual(closedSince(w, new Set(["a"]), true).map((e) => e.key), ["b"]);
  assert.deepEqual(closedSince(w, new Set(), false), [], "Herdr's view not there: nothing closed");
});

test("addClosed keys by session id (a second close replaces the first) and returns the same object when nothing is added", () => {
  const s0 = {};
  assert.equal(addClosed(s0, [], 1), s0);
  const s1 = addClosed(s0, [{ key: "a", session: SID, shelf: "review" }], 100);
  assert.equal(s1[SID].closedAt, 100);
  const s2 = addClosed(s1, [{ key: "b", session: SID, shelf: "complete" }], 200);
  assert.deepEqual(Object.keys(s2), [SID]);
  assert.equal(s2[SID].shelf, "complete");
  const s3 = addClosed(s2, [{ key: "c", session: null, shelf: "review" }], 300);
  assert.ok("c@300" in s3, "no session id: terminal@time");
});

test("sweepClosed drops a Later entry whose session runs again, keeps a Completed one for good", () => {
  const store = { [SID]: { shelf: "review", session: SID }, [SID2]: { shelf: "complete", session: SID2 } };
  assert.equal(sweepClosed(store, new Set()), store, "nothing live: same object");
  const next = sweepClosed(store, new Set([SID, SID2]));
  assert.deepEqual(Object.keys(next), [SID2]);
});

test("closedOn: one tab, newest first, not while its session is live, not in the minutes after Restart", () => {
  const now = 10_000_000;
  const store = {
    a: { shelf: "review", session: "a", at: 1 }, b: { shelf: "review", session: "b", at: 3 }, c: { shelf: "complete", session: "c", at: 2 },
    d: { shelf: "review", session: "d", at: 4, restarted: now - 1000 }, e: { shelf: "review", session: "e", at: 5, restarted: now - RESTART_HIDE_MS - 1 },
  };
  assert.deepEqual(closedOn(store, "review", new Set(), now).map((x) => x.id), ["e", "b", "a"], "d is starting; e's restart is long ago, so it shows again");
  assert.deepEqual(closedOn(store, "review", new Set(["b"]), now).map((x) => x.id), ["e", "a"]);
  assert.deepEqual(closedOn(store, "complete", new Set(), now).map((x) => x.id), ["c"]);
});

test("restartArgv resumes a known session through his own claude, else starts a fresh one", () => {
  assert.deepEqual(restartArgv(SID), ["claude", "--resume", SID]);
  assert.deepEqual(restartArgv(null), ["claude"]);
  assert.deepEqual(restartArgv("--dangerously-skip-permissions"), ["claude"]);
});

test("dayLabel: Today, Yesterday, then the date (with the year only when it is another year)", () => {
  const now = new Date(2026, 11, 13, 10, 0).getTime();
  assert.equal(dayLabel(new Date(2026, 11, 13, 0, 5).getTime(), now), "Today");
  assert.equal(dayLabel(new Date(2026, 11, 12, 23, 55).getTime(), now), "Yesterday");
  assert.equal(dayLabel(new Date(2026, 11, 11, 12).getTime(), now), "Fri 11 Dec");
  assert.equal(dayLabel(new Date(2025, 10, 8, 12).getTime(), now), "Sat 8 Nov 2025");
  assert.equal(dayLabel(0, now), "Earlier");
});

// ---- the panel, on the stand-in UI -----------------------------------------------------------------------------

const whole = () => {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, trace() {},
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {} });
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: {}, sharedCalls: {}, clicks: {}, kids: [], agents: [], terminals: [], agentsCalls: 0, terminalsCalls: 0 });
  p.look = () => T;
  return p;
};
const tick = (p) => { p.snapshot = null; p.sweepClosedNow(); };
const drawTab = (p, tab) => {
  globalThis.__stub.shared[TAB] = tab;
  p.shown = () => null;
  Object.assign(globalThis.__stub, { clicks: {}, kids: [], tips: {} });
  p.snapshot = { at: Date.now() };
  p.draw({});
};
const click = async (id, cx = cxOf()) => {
  const h = globalThis.__stub.clicks[id];
  assert.equal(typeof h, "function", `nothing clickable was drawn with the id ${id}; drawn: ${Object.keys(globalThis.__stub.clicks).filter((k) => k.startsWith("ns-")).join(", ")}`);
  await h({}, cx);
  return cx;
};
const texts = () => globalThis.__stub.kids.filter((k) => typeof k === "string");
const closed = () => globalThis.__stub.shared[CLOSED] ?? {};
const settle = () => new Promise((ok) => setTimeout(ok, 0));

// lt: put aside with Do later; dn: said it is done (Completed); pr: stopped part-way (Progress)
const fleet = (p) => {
  const now = Date.now();
  Object.assign(globalThis.__stub, {
    agents: [ag("lt", "idle"), ag("dn", "done"), ag("pr", "idle")],
    terminals: [{ address: "lt", cwd: "/home/user/Projects/notes-app" }, { address: "dn", cwd: "/home/user/Projects/dn" }, { address: "pr", cwd: "/tmp" }],
  });
  globalThis.__stub.shared[LATER] = { [statusKey("lt")]: { at: now - 5000, status: "idle" } };
  p.declared.set(statusKey("dn"), { kind: "done", text: "done", at: Date.now() - 8000, source: "agent" });
  p.recs.set(statusKey("lt"), { session: SID });
  p.recs.set(statusKey("dn"), { session: SID2 });
  p.recs.set(statusKey("pr"), { session: "22222222-2222-3333-4444-555555555555" });
  for (const k of ["lt", "dn", "pr"]) p.recs.set(`${statusKey(k)}.plan`, PLAN());
};
const close = (...gone) => { globalThis.__stub.agents = globalThis.__stub.agents.filter((a) => !gone.includes(a.address)); globalThis.__stub.terminals = globalThis.__stub.terminals.filter((t) => !gone.includes(t.address)); };

test("a session on Later that closes keeps its card under Later with Restart; one on Progress is not kept", () => {
  const p = whole();
  fleet(p);
  tick(p);
  assert.deepEqual(closed(), {}, "nothing closed yet");
  close("lt", "pr");
  tick(p);
  assert.deepEqual(Object.keys(closed()), [SID], "only the Later session is kept");
  const e = closed()[SID];
  assert.equal(e.shelf, "review");
  assert.equal(e.later, true);
  assert.equal(e.cwd, "/home/user/Projects/notes-app");
  assert.equal(e.space, "s1");
  assert.equal(e.sentence, "Ship the Notes app");
  assert.ok(Math.abs(e.closedAt - Date.now()) < 2000);
  drawTab(p, "review");
  assert.ok(globalThis.__stub.clicks[`ns-restart-${SID}`], "Restart is drawn");
  assert.ok(texts().includes("Restart"));
  assert.ok(texts().some((x) => x.startsWith("Closed") && x.includes("Notes")), "it says it is closed, and where");
  assert.equal(p.reviewCount(), 1, "the Later count holds it");
});

test("Restart opens a tab in its space and folder that resumes the session, and the card steps aside while it starts", async () => {
  const p = whole();
  fleet(p);
  tick(p);
  close("lt");
  tick(p);
  globalThis.__stub.spacesList = null;
  drawTab(p, "review");
  await click(`ns-restart-${SID}`);
  await settle();
  const ex = globalThis.__stub.execs.find((x) => x[0] === "bash" && x[1].includes(SID));
  assert.ok(ex, "it looked up the session's own folder in its transcript");
  const [cmd, args] = globalThis.__stub.runs.at(-1);
  assert.equal(cmd, "tab.new");
  assert.deepEqual(args.argv, ["claude", "--resume", SID]);
  assert.equal(args.folder, "/home/user/Projects/notes-app", "the transcript gave nothing here, so the terminal's last folder");
  assert.ok(closed()[SID].restarted, "marked restarted");
  drawTab(p, "review");
  assert.equal(globalThis.__stub.clicks[`ns-restart-${SID}`], undefined, "hidden while the new tab starts");
  // The restarted session reports in from its new terminal: the Later entry is done with.
  globalThis.__stub.agents.push(ag("new", "working"));
  p.recs.set(statusKey("new"), { session: SID });
  tick(p);
  assert.equal(SID in closed(), false);
});

test("a session on Completed that closes stays under Completed for good, under a day heading, also after it is restarted", () => {
  const p = whole();
  fleet(p);
  tick(p);
  close("dn");
  tick(p);
  assert.equal(closed()[SID2].shelf, "complete");
  drawTab(p, "complete");
  assert.ok(texts().includes("TODAY"), "a heading per day");
  assert.ok(globalThis.__stub.clicks[`ns-restart-${SID2}`], "a quiet Restart there too");
  // It runs again somewhere: the entry stays in the store (the live card shows meanwhile), and comes back when it is gone.
  globalThis.__stub.agents.push(ag("again", "working"));
  p.recs.set(statusKey("again"), { session: SID2 });
  tick(p);
  assert.ok(SID2 in closed(), "Completed keeps it");
  drawTab(p, "complete");
  assert.equal(globalThis.__stub.clicks[`ns-restart-${SID2}`], undefined, "not twice while it runs");
});

test("Complete on a closed Later card files it under Completed", async () => {
  const p = whole();
  fleet(p);
  tick(p);
  close("lt");
  tick(p);
  drawTab(p, "review");
  await click(`ns-closed-done-${SID}`);
  assert.equal(closed()[SID].shelf, "complete");
  drawTab(p, "review");
  assert.equal(p.reviewCount(), 0);
  drawTab(p, "complete");
  assert.ok(globalThis.__stub.clicks[`ns-restart-${SID}`]);
});

test("an empty agent list AND an empty terminal list is Herdr not ready, not every session closed", () => {
  const p = whole();
  fleet(p);
  tick(p);
  Object.assign(globalThis.__stub, { agents: [], terminals: [] });
  tick(p);
  assert.deepEqual(closed(), {});
  Object.assign(globalThis.__stub, { terminals: [{ address: "shell" }] });
  tick(p);
  assert.deepEqual(Object.keys(closed()).sort(), [SID, SID2].sort(), "with a terminal list it is real: both are kept");
});

test("quitting Claude can show 'working' a moment before the terminal goes: a session that left Later is still kept within the grace time, not after", () => {
  const p = whole();
  fleet(p);
  tick(p);
  globalThis.__stub.agents.find((a) => a.address === "lt").status = "working";
  tick(p);
  close("lt");
  tick(p);
  assert.ok(SID in closed(), "within the grace time");

  const q = whole();
  fleet(q);
  tick(q);
  globalThis.__stub.agents.find((a) => a.address === "lt").status = "working";
  tick(q);
  q.leftAt.set(statusKey("lt"), Date.now() - 16000);
  tick(q);
  close("lt");
  tick(q);
  assert.equal(SID in closed(), false, "it went back to work long ago: not kept");
});

test("Later and Completed draw only CLOSED_PAGE closed cards at first; Show older draws more", async () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("x", "idle")], terminals: [{ address: "x" }] });
  const store = {};
  for (let i = 0; i < 45; i++) store[`k${i}`] = { key: `k${i}`, session: null, shelf: "complete", name: `n${i}`, at: Date.now() - i * 1000, closedAt: Date.now() };
  globalThis.__stub.shared[CLOSED] = store;
  let n = 0;
  const card = p.closedCard;
  p.closedCard = function (...a) { n++; return card.apply(this, a); };
  drawTab(p, "complete");
  assert.equal(n, 40);
  assert.ok(texts().includes("Show older (5 more)"));
  await click("ns-older-complete");
  n = 0;
  drawTab(p, "complete");
  assert.equal(n, 45);
});
