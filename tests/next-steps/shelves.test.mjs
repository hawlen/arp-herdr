// Four tabs (the owner, 2026-12-12): Next steps, Progress, Complete, Review. "Do later" puts a session that is not at
// work under Review, and so does a finished run that asks him to look; a finished run that needs nothing is under
// Complete; a session that is active again is back in Progress.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { tabOf, nextTab, planFinished, laterHolds, shelfOf, laterOffered, tabStrip, statusKey } = await import("../../home/mods/next-steps/logic.js");

const LATER = "next-steps.later";
const panel = () => {
  const p = Object.create(Panel.prototype);
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }) }, flash() {}, trace() {} });
  globalThis.__stub.shared = {};
  globalThis.__stub.sharedCalls = {};
  Object.assign(globalThis.__stub, { agents: [], terminals: [], agentsCalls: 0, terminalsCalls: 0 });
  return p;
};
const draw = (p) => { p.snapshot = { at: Date.now() }; }; // as render() does at the start of a draw
const ag = (address, status, since = 1000) => ({ address, status, since });
const say = (p, address, kind) => p.declared.set(statusKey(address), { kind, text: kind, at: 1500, source: "agent" });
const addrs = (list) => list.map((a) => a.address);

test("an unknown tab value opens Next steps, and the tab command goes next, progress, complete, review, next", () => {
  assert.equal(tabOf("bogus"), "next");
  assert.equal(tabOf(null), "next");
  assert.equal(tabOf("later"), "review", "the old saved name opens Review");
  assert.equal(tabOf("review"), "review");
  assert.deepEqual(["next", "progress", "review", "complete", "next"].map((_x, i, all) => nextTab(all[i])), ["progress", "review", "complete", "next", "progress"]);
  assert.equal(nextTab("bogus"), "progress");
});

test("a plan counts as finished only with at least one step and every step done", () => {
  const plan = (...sts) => ({ rows: [{ title: "r", steps: sts.map((st) => ({ title: "s", st })) }] });
  assert.equal(planFinished(null), false);
  assert.equal(planFinished({}), false);
  assert.equal(planFinished({ rows: [] }), false);
  assert.equal(planFinished({ rows: [{ title: "r", steps: [] }] }), false);
  assert.equal(planFinished(plan("done", "done")), true);
  for (const st of ["todo", "work", "stuck"]) assert.equal(planFinished(plan("done", st)), false, st);
});

test("Do later holds until the session is active again", () => {
  const mark = { at: 2000, status: "idle" };
  assert.equal(laterHolds(undefined, ag("a", "idle")), false, "no mark");
  assert.equal(laterHolds({ status: "idle" }, ag("a", "idle")), false, "a mark without a time");
  assert.equal(laterHolds({ at: "2000" }, ag("a", "idle")), false, "a time that is not a number");
  assert.equal(laterHolds(mark, null), false, "no agent");
  assert.equal(laterHolds(mark, ag("a", "done", 1500)), true, "a finished session that was put aside");
  assert.equal(laterHolds(mark, ag("a", "idle", 1500)), true, "looking at it turned it idle: its time is unchanged");
  assert.equal(laterHolds(mark, ag("a", "working", 1500)), false, "it works again");
  assert.equal(laterHolds(mark, ag("a", "idle", 2500)), false, "it ran again after the mark and stopped again");
  assert.equal(laterHolds(mark, ag("a", "idle", null)), true, "no time known and not working");
});

test("a card is on the list the rules say", () => {
  const plan = (st) => ({ rows: [{ title: "r", steps: [{ title: "s", st }] }] });
  const q = (kind) => ({ section: "queue", kind });
  assert.equal(shelfOf({ later: true, need: { section: "quiet", kind: "done" }, status: "idle" }), "review", "put aside wins over a declared done");
  assert.equal(shelfOf({ later: true, need: q("review"), status: "idle" }), "review");
  assert.equal(shelfOf({ later: true, need: q("answer"), status: "idle" }), "review", "a question put aside is under Review");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: null }, status: "working" }), "progress", "at work");
  assert.equal(shelfOf({ later: false, need: { section: "working", kind: null }, status: "idle" }), "progress", "working by its section");
  assert.equal(shelfOf({ later: false, need: { section: "working", kind: "waiting" }, status: "idle", plan: plan("done") }), "progress", "declared waiting");
  for (const k of ["approve", "answer", "blocked"]) assert.equal(shelfOf({ later: false, need: q(k), status: "idle", plan: plan("done") }), "progress", `${k}: it stopped to ask, plan finished or not`);
  assert.equal(shelfOf({ later: false, need: q("done"), status: "done" }), "complete", "declared done, not looked at yet");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: "done" }, status: "idle" }), "complete", "declared done, looked at");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: null }, status: "idle", plan: plan("done") }), "complete", "quiet with a finished plan");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: null }, status: "idle", plan: plan("todo") }), "progress", "quiet with an open step");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: null }, status: "idle", plan: null }), "progress", "quiet with no plan");
  assert.equal(shelfOf({ later: false, need: undefined, status: "idle" }), "progress", "nothing reported");
});

test("a finished run that asks for a review is under Review, looked at or not, plan finished or not; a run stopped on the way is not", () => {
  const plan = (st) => ({ rows: [{ title: "r", steps: [{ title: "s", st }] }] });
  const review = { section: "queue", kind: "review" };
  // the owner's two sessions of 2026-12-12: "review", 5 of 5 steps; "review", 9 of 10 steps
  assert.equal(shelfOf({ later: false, need: review, status: "done", said: "review", plan: plan("done") }), "review");
  assert.equal(shelfOf({ later: false, need: review, status: "idle", said: "review", plan: plan("todo") }), "review", "it handed its work over: an open step does not keep it");
  assert.equal(shelfOf({ later: false, need: review, status: "done", said: "review", plan: null }), "review", "it stopped without saying anything: finished");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: "review" }, status: "idle", said: "review", plan: null }), "review", "looked at already");
  assert.equal(shelfOf({ later: false, need: review, status: "idle", said: "review", planReview: true }), "progress", "a plan that waits for a yes is declared as a review too: the run has not started");
  assert.equal(shelfOf({ later: false, need: review, status: "blocked" }), "progress", "a prompt is on its screen");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: "done" }, status: "blocked" }), "progress", "said done earlier, now stuck on a prompt");
  assert.equal(shelfOf({ later: false, need: { section: "quiet", kind: "done" }, status: "idle", plan: plan("todo") }), "complete", "declared done: Complete");
});

test("a session that stopped without a word (review need, nothing declared) goes by its plan; a declared review is under Review whatever the plan", () => {
  const plan = (st) => ({ rows: [{ title: "r", steps: [{ title: "s", st }] }] });
  const review = { section: "queue", kind: "review" };
  for (const p of [plan("done"), plan("todo"), null]) assert.equal(shelfOf({ later: false, need: review, status: "done", plan: p, said: "review" }), "review", "declared review");
  assert.equal(shelfOf({ later: false, need: review, status: "done", plan: plan("todo"), said: null }), "progress", "open plan");
  assert.equal(shelfOf({ later: false, need: review, status: "done", plan: null, said: null }), "progress", "no plan");
  assert.equal(shelfOf({ later: false, need: review, status: "done", plan: plan("done"), said: null }), "complete", "finished plan");
  assert.equal(shelfOf({ later: true, need: review, status: "done", plan: plan("todo"), said: null }), "review", "put aside still wins");
});

test("Do later is offered for what is on Progress and not at work, and for a review under Review that is not put aside", () => {
  const review = { section: "queue", kind: "review" };
  assert.equal(laterOffered({ shelf: "progress", need: { section: "queue", kind: "answer" }, status: "idle" }), true, "a waiting question on Progress");
  assert.equal(laterOffered({ shelf: "progress", need: { section: "quiet", kind: null }, status: "idle" }), true, "idle with open steps");
  assert.equal(laterOffered({ shelf: "progress", need: { section: "working", kind: null }, status: "working" }), false, "at work");
  assert.equal(laterOffered({ shelf: "progress", need: { section: "queue", kind: "answer" }, status: "working" }), false, "Herdr says working");
  assert.equal(laterOffered({ shelf: "progress", need: { section: "working", kind: "waiting" }, status: "idle" }), false, "declared waiting");
  assert.equal(laterOffered({ shelf: "review", later: false, need: review, status: "idle" }), true, "a review under Review, not put aside");
  assert.equal(laterOffered({ shelf: "review", later: true, need: review, status: "idle" }), false, "once it is put aside");
  assert.equal(laterOffered({ shelf: "review", later: false, need: review, status: "working" }), false, "while working");
  assert.equal(laterOffered({ shelf: "complete", need: review, status: "idle" }), false, "Complete offers nothing");
  assert.equal(laterOffered({ shelf: "complete", need: { section: "quiet", kind: "done" }, status: "idle" }), false, "finished, nothing needed");
  assert.equal(laterOffered({ shelf: "complete", need: { section: "queue", kind: "done" }, status: "done" }), false);
});

test("the tab buttons shrink with the panel and drop the counts when it is narrow", () => {
  assert.deepEqual(tabStrip(447), { next: "Next steps", pad: 7, size: 12, count: true, badge: true }, "his panel on 2026-12-12 (447 wide): all four labels in full");
  assert.deepEqual(tabStrip(357), tabStrip(447));
  assert.deepEqual(tabStrip(330), { next: "Next", pad: 7, size: 12, count: true, badge: true }, "the layout's own width: the first label shortens");
  assert.deepEqual(tabStrip(325), tabStrip(330));
  assert.deepEqual(tabStrip(300), { next: "Next", pad: 5, size: 11, count: true, badge: true });
  assert.deepEqual(tabStrip(295), tabStrip(300));
  assert.deepEqual(tabStrip(250), { next: "Next", pad: 5, size: 11, count: false, badge: false });
  assert.deepEqual(tabStrip(null), tabStrip(400), "unknown width = the widest");
  assert.deepEqual(tabStrip(undefined), tabStrip(400));
  assert.deepEqual(tabStrip("354"), tabStrip(400), "not a number = unknown");
});

const mixed = (p) => {
  Object.assign(globalThis.__stub, {
    agents: [ag("w", "working"), ag("q", "idle"), ag("r", "idle"), ag("dl", "idle"), ag("dn", "done"), ag("pa", "idle")],
    terminals: ["w", "q", "r", "dl", "dn", "pa"].map((address) => ({ address })),
  });
  say(p, "q", "answer"); say(p, "r", "review"); say(p, "dl", "done"); say(p, "dn", "done"); say(p, "pa", "review");
  globalThis.__stub.shared[LATER] = { pa: { at: 2000, status: "idle" } };
  draw(p);
};

test("each tab lists exactly its sessions: at work or stopped to ask on Progress, finished on Complete, a review or put aside on Review", () => {
  const p = panel();
  mixed(p);
  assert.deepEqual(addrs(p.sessionsOn("progress")), ["w", "q"]);
  assert.deepEqual(addrs(p.sessionsOn("complete")).sort(), ["dl", "dn"]);
  assert.deepEqual(addrs(p.sessionsOn("review")).sort(), ["pa", "r"]);
  assert.equal(p.reviewCount(), 2, "the count beside the tab: the review and the one put aside");
});

test("Complete lists the most recently finished first", () => {
  const p = panel();
  Object.assign(globalThis.__stub, { agents: [ag("a", "idle", 1000), ag("b", "idle", 3000), ag("c", "idle", 2000)], terminals: [] });
  for (const k of ["a", "b", "c"]) p.declared.set(k, { kind: "done", text: "", at: { a: 1000, b: 3000, c: 2000 }[k], source: "agent" });
  draw(p);
  assert.deepEqual(addrs(p.sessionsOn("complete")), ["b", "c", "a"]);
});

test("Review lists the newest first: when it was put aside, or when the run finished", () => {
  const p = panel();
  Object.assign(globalThis.__stub, { agents: [ag("x", "idle", 1000), ag("y", "idle", 1000), ag("z", "idle", 1000)], terminals: [] });
  for (const k of ["x", "z"]) p.declared.set(k, { kind: "review", text: "", at: { x: 3000, z: 9000 }[k], source: "agent" });
  globalThis.__stub.shared[LATER] = { y: { at: 5000, status: "idle" } };
  draw(p);
  assert.deepEqual(addrs(p.sessionsOn("review")), ["z", "y", "x"], "9000, 5000, 3000");
});

test("Do later takes a waiting session out of the waiting list, and Bring back puts it there again", () => {
  const p = panel();
  Object.assign(globalThis.__stub, { agents: [ag("r", "idle"), ag("s", "idle")], terminals: [{ address: "r" }, { address: "s" }] });
  say(p, "r", "review"); say(p, "s", "answer");
  draw(p);
  assert.deepEqual(addrs(p.others(null).map((x) => x.a)).sort(), ["r", "s"]);
  p.doLater(ag("r", "idle"), null);
  const mark = globalThis.__stub.shared[LATER][statusKey("r")];
  assert.equal(mark.status, "idle");
  assert.ok(Math.abs(mark.at - Date.now()) < 2000, "the mark carries the time it was made");
  draw(p);
  assert.deepEqual(addrs(p.others(null).map((x) => x.a)), ["s"], "it is gone from the waiting list");
  assert.deepEqual(addrs(p.sessionsOn("review")), ["r"]);
  p.bringBack(ag("r", "idle"), null);
  assert.equal(statusKey("r") in globalThis.__stub.shared[LATER], false, "the mark is gone");
  draw(p);
  assert.deepEqual(addrs(p.others(null).map((x) => x.a)).sort(), ["r", "s"], "listed again");
});

test("a put-aside session that starts again is on Progress at once, and the sweep removes its mark", () => {
  const p = panel();
  Object.assign(globalThis.__stub, { agents: [ag("pa", "working", 3000)], terminals: [{ address: "pa" }] });
  globalThis.__stub.shared[LATER] = { pa: { at: 2000, status: "idle" }, other: { at: Date.now(), status: "idle" } };
  draw(p);
  assert.deepEqual(addrs(p.sessionsOn("progress")), ["pa"]);
  assert.deepEqual(addrs(p.sessionsOn("review")), []);
  p.sweepLater();
  assert.deepEqual(Object.keys(globalThis.__stub.shared[LATER]), ["other"], "only the mark that no longer holds went; a session not in the list keeps its mark");
});

test("a mark whose session is not in the list yet is kept, unless it is over 30 days old", () => {
  const p = panel();
  const day = 24 * 3600 * 1000;
  globalThis.__stub.shared[LATER] = { fresh: { at: Date.now() - day, status: "idle" }, old: { at: Date.now() - 31 * day, status: "idle" } };
  draw(p); // the list is empty: the app has just started
  p.sweepLater();
  assert.deepEqual(Object.keys(globalThis.__stub.shared[LATER]), ["fresh"]);
  const before = globalThis.__stub.shared[LATER];
  draw(p);
  p.sweepLater();
  assert.equal(globalThis.__stub.shared[LATER], before, "nothing to drop: nothing written");
});

test("a finished session that gets a new task is on Progress, not on Complete", () => {
  const p = panel();
  Object.assign(globalThis.__stub, { agents: [ag("d", "idle", 1000)], terminals: [{ address: "d" }] });
  say(p, "d", "done");
  draw(p);
  assert.deepEqual(addrs(p.sessionsOn("complete")), ["d"]);
  globalThis.__stub.agents = [ag("d", "working", 3000)];
  draw(p);
  assert.deepEqual(addrs(p.sessionsOn("complete")), []);
  assert.deepEqual(addrs(p.sessionsOn("progress")), ["d"]);
});

test("one draw reads the put-aside marks once, and Herdr's lists once, however many tabs and sessions it builds", () => {
  const p = panel();
  const list = Array.from({ length: 12 }, (_x, i) => ag(`t${i}`, i % 3 ? "idle" : "done", 1000 + i));
  Object.assign(globalThis.__stub, { agents: list, terminals: list.map((a) => ({ address: a.address })) });
  for (const a of list.slice(0, 6)) say(p, a.address, a.status === "done" ? "done" : "review");
  globalThis.__stub.shared[LATER] = { t1: { at: 5000, status: "idle" } };
  draw(p);
  p.others(null);
  for (const tab of ["progress", "complete", "review"]) p.sessionsOn(tab);
  for (const a of list) { p.isLater(a); p.shelf(a); }
  assert.equal(globalThis.__stub.sharedCalls[LATER], 1, "shared() was read more than once in a draw");
  assert.equal(globalThis.__stub.agentsCalls, 1);
  assert.equal(globalThis.__stub.terminalsCalls, 1);
});

test("the panel asks an idle session on Progress for its plan, never a finished or put-aside one", async () => {
  const p = panel();
  const asked = [];
  const cx = { spawn: (f) => f(cx) };
  Object.assign(p, { tab: () => "progress", recsLoaded: true, busy: false, askedPlan: new Set(), send: async (_cx, a) => { asked.push(a.address); } });
  Object.assign(globalThis.__stub, { agents: [ag("idle1", "idle"), ag("fin", "idle"), ag("aside", "idle")], terminals: [] });
  for (const k of ["idle1", "fin", "aside"]) p.recs.set(`${statusKey(k)}.act`, { text: "x", at: 1 });
  say(p, "fin", "done");
  globalThis.__stub.shared[LATER] = { aside: { at: 2000, status: "idle" } };
  for (let i = 0; i < 5; i++) { draw(p); p.autoAskPlan(cx); }
  assert.deepEqual(asked, ["idle1"], "only the idle one on Progress, and once");
});

// ---- a whole draw of each tab, on the stand-in UI: the real draw(), parts(), sessionCard(), agent(), waiting() ----
const T = new Proxy({}, { get: () => "#000000" });
const whole = () => {
  const p = panel();
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {},
    scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item(i) { p.scrolledTo = i; } }, drawn: [], rows: null });
  p.look = () => T;
  const card = p.sessionCard;
  p.sessionCard = function (t, a, current, shelf) { p.drawn.push(`${a.address}:${shelf}${current ? ":current" : ""}`); return card.call(this, t, a, current, shelf); };
  const waiting = p.waiting;
  p.waiting = function (t, rows) { p.rows = rows.map((r) => r.a.address); return waiting.call(this, t, rows); };
  return p;
};
const drawTab = (p, tab, shown = null) => {
  globalThis.__stub.shared["next-steps.tab"] = tab;
  p.shown = () => shown;
  p.drawn = []; p.rows = null;
  draw(p);
  p.draw({});
  return p.drawn;
};

test("each tab draws, and draws only its own cards", () => {
  const p = whole();
  mixed(p);
  p.recs.set("dl.plan", { summary: "A finished job", rows: [{ title: "r", steps: [{ title: "s", st: "done" }] }], at: 1 });
  assert.deepEqual(drawTab(p, "progress"), ["w:progress", "q:progress"]);
  assert.deepEqual([...drawTab(p, "complete")].sort(), ["dl:complete", "dn:complete"]);
  assert.deepEqual([...drawTab(p, "review")].sort(), ["pa:review", "r:review"]);
  assert.deepEqual(drawTab(p, "next"), [], "the Next steps tab builds no session cards");
  assert.deepEqual(drawTab(p, "bogus"), [], "an unknown saved tab opens Next steps");
});

test("Also waiting for you still lists the review that is not put aside, and not the one that is", () => {
  const p = whole();
  mixed(p);
  drawTab(p, "next");
  assert.ok(p.rows.includes("r"), "the review that is not put aside is listed");
  assert.ok(!p.rows.includes("pa"), "the one put aside is not");
});

test("the Next steps tab lists who waits without the session put aside, also when a session is shown", () => {
  const p = whole();
  mixed(p);
  drawTab(p, "next");
  assert.deepEqual([...p.rows].sort(), ["dn", "q", "r"], "the review that was put aside is not among them; the finished run that waits for a review still is");
  const shown = globalThis.__stub.agents.find((a) => a.address === "pa");
  assert.doesNotThrow(() => drawTab(p, "next", shown), "the put-aside session itself, shown: its card with Bring back");
  assert.deepEqual([...p.rows].sort(), ["dn", "q", "r"]);
});

test("a list tab opens at the shown session's card when it is on that list, else at the top", () => {
  const p = whole();
  mixed(p);
  const q = globalThis.__stub.agents.find((a) => a.address === "q");
  assert.deepEqual(drawTab(p, "progress", q), ["w:progress", "q:progress:current"]);
  assert.equal(p.scrolledTo, 2, "the second card (item 0 is the 1px anchor)");
  drawTab(p, "complete", q);
  assert.equal(p.scrolledTo, 0, "it is not on Complete: the top");
});

test("an open card on Progress, Complete and Review draws too (the buttons under it)", () => {
  const p = whole();
  mixed(p);
  for (const k of ["w", "q", "r", "dl", "dn", "pa"]) p.opened.add(k);
  for (const tab of ["progress", "complete", "review"]) assert.doesNotThrow(() => drawTab(p, tab), tab);
});

test("an empty list says so in words that fit its tab", () => {
  const p = whole();
  const said = [];
  const wrap = p.wrap;
  p.wrap = function (t, text, ...rest) { said.push(text); return wrap.call(this, t, text, ...rest); };
  const last = (tab) => { said.length = 0; drawTab(p, tab); return said[said.length - 1]; };
  for (const tab of ["progress", "complete", "review"]) assert.equal(last(tab), "No agents running.", tab);
  // one session, at work: Progress has it, the two others are empty
  Object.assign(globalThis.__stub, { agents: [ag("w", "working")], terminals: [{ address: "w" }] });
  assert.equal(last("complete"), "No finished runs.");
  assert.equal(last("review"), 'Nothing to review. A finished run that asks you to look, and what you put aside with "Do later", shows here.');
  // one session, finished: Progress is the empty one
  globalThis.__stub.agents = [ag("d", "idle")];
  say(p, "d", "done");
  assert.equal(last("progress"), "Nothing in progress. Finished runs are under Completed, what asks for your look under Later.");
});

test("under Review, only the review not put aside offers Do later, and only the put-aside card offers Bring back; Complete offers neither", () => {
  const p = whole();
  mixed(p);
  for (const k of ["r", "dl", "dn", "pa"]) p.opened.add(k);
  const made = [], chips = [];
  const button = p.button, chip = p.chip;
  p.button = function (t, id, text, ...rest) { made.push(`${id}=${text}`); return button.call(this, t, id, text, ...rest); };
  p.chip = function (t, text, ...rest) { chips.push(text); return chip.call(this, t, text, ...rest); };
  drawTab(p, "complete");
  assert.deepEqual(made.filter((x) => x.includes("ns-later-")), [], "nothing on Complete is put off");
  assert.deepEqual(chips.filter((x) => x === "to review"), [], "no 'to review' chip any more");
  globalThis.__stub.clicks = {};
  drawTab(p, "review");
  assert.deepEqual(made.filter((x) => x.includes("ns-later-")), ["ns-later-r=Do later"], "pa is put aside already");
  const clicks = globalThis.__stub.clicks ?? {};
  assert.ok("ns-back-pa" in clicks, "the put-aside card draws Bring back");
  assert.ok(!("ns-back-r" in clicks), "the review that is not put aside does not");
});

test("a plan that waits for your yes keeps its session on Progress: that run has not finished", () => {
  const p = panel();
  Object.assign(globalThis.__stub, { agents: [ag("pl", "idle"), ag("rv", "idle")], terminals: [{ address: "pl" }, { address: "rv" }] });
  p.declared.set("pl", { kind: "review", text: "Review the plan", at: 1500, source: "plan-review" });
  say(p, "rv", "review");
  draw(p);
  assert.deepEqual(addrs(p.sessionsOn("progress")), ["pl"]);
  assert.deepEqual(addrs(p.sessionsOn("review")), ["rv"]);
});

test("a card under Review that asks for a look wears the review dot, not a tick or an empty circle", () => {
  const p = whole();
  mixed(p);
  p.recs.set("r.plan", { summary: "A finished job", rows: [{ title: "r", steps: [{ title: "s", st: "done" }] }], at: 1 });
  const marks = [], colors = [];
  const stepMark = p.stepMark, color = p.color;
  p.stepMark = function (t, st) { marks.push(st); return stepMark.call(this, t, st); };
  p.color = function (t, kind) { colors.push(kind); return color.call(this, t, kind); };
  drawTab(p, "review");
  assert.deepEqual(colors.filter((k) => k === "review").length, 2, "both cards ask for a look: r, and pa which is put aside");
  assert.deepEqual(marks, [], "no tick although r's plan is finished, and no empty circle");
  marks.length = 0; colors.length = 0;
  drawTab(p, "complete");
  assert.deepEqual(marks, ["done", "done"], "under Complete the tick stays");
  assert.equal(colors.includes("review"), false);
});

// the owner, 2026-12-12: "I don't need these "New" "now" tags - remove them".
test("a step carries no new or now tag; a paused or a stuck step still says so", () => {
  const p = whole();
  const chips = [];
  const chip = p.chip;
  p.chip = function (t, text, ...rest) { chips.push(text); return chip.call(this, t, text, ...rest); };
  const plan = { summary: "A job", at: 1, rows: [{ title: "r", steps: [
    { title: "done step", st: "done", why: "ok" }, { title: "the one in work", st: "work", why: "busy", added: Date.now() },
    { title: "added a second ago", st: "todo", added: Date.now() }, { title: "stuck one", st: "stuck", why: "no access" }] }] };
  const stats = { rows: [{ done: 1, total: 4, queued: false }] };
  p.timeline(T, { address: "w" }, plan, stats, true);
  assert.deepEqual(chips, ["stuck"], "its session is at work: the spinner marks the step, no tag beside it");
  chips.length = 0;
  p.timeline(T, { address: "w" }, plan, stats, false);
  assert.deepEqual(chips, ["paused", "stuck"], "its session has stopped: the step in work says paused");
});

// ---- names: two sessions of one space (seen in a picture of his window, 2026-12-12: two cards "arp-herdr") ----------
const { sessionName, clashingNames } = await import("../../home/mods/next-steps/logic.js");

test("cards tell two sessions of one space apart by their tab, and stay short when there is nothing to tell apart", () => {
  const one = { space_name: "arp-herdr", tab_name: "1" }, two = { space_name: "arp-herdr", tab_name: "2" };
  const other = { space_name: "webshop", tab_name: "1" }, named = { space_name: "arp-herdr", tab_name: "client deal" };
  assert.equal(sessionName(other), "webshop", "a numbered tab is left out");
  assert.equal(sessionName(named), "arp-herdr / client deal", "a tab with a name of its own is shown");
  assert.deepEqual([...clashingNames([one, two, other, named])], ["arp-herdr"]);
  assert.deepEqual([...clashingNames([one, other, named])], [], "one numbered tab in the space: no clash");
  assert.equal(sessionName(one, true), "arp-herdr / 1");
  assert.equal(sessionName(two, true), "arp-herdr / 2");
  assert.equal(sessionName({ space_name: "arp-herdr", tab_name: "" }, true), "arp-herdr", "no tab to tell it by");
  assert.equal(sessionName({}), "");
  assert.deepEqual([...clashingNames(null)], []);
});

test("the panel gives clashing sessions their tab on their cards, and asks Herdr for its list once a draw", () => {
  const p = panel();
  const mk = (address, space_name, tab_name) => ({ address, status: "working", since: 1000, space_name, tab_name });
  Object.assign(globalThis.__stub, { agents: [mk("a", "arp-herdr", "1"), mk("b", "arp-herdr", "2"), mk("c", "webshop", "1")], terminals: [], agentsCalls: 0 });
  draw(p);
  assert.deepEqual(globalThis.__stub.agents.map((a) => p.nameOf(a)), ["arp-herdr / 1", "arp-herdr / 2", "webshop"]);
  for (let i = 0; i < 20; i++) p.nameOf(globalThis.__stub.agents[0]);
  assert.equal(globalThis.__stub.agentsCalls, 1, "the list is read once for the whole draw");
  globalThis.__stub.agents = [mk("a", "arp-herdr", "1"), mk("c", "webshop", "1")];
  draw(p);
  assert.equal(p.nameOf(globalThis.__stub.agents[0]), "arp-herdr", "the other session is gone: the short name again");
});

test("the tab bar reads Next steps, Progress, Review, then Completed set apart at the right end", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../home/mods/next-steps/main.js", import.meta.url), "utf8");
  const bar = src.slice(src.indexOf('"ns-tab-progress", "progress", "Progress", {'));
  const r = bar.indexOf('"ns-tab-review"'), gap = bar.indexOf("div().w(8).flex_none()"), c = bar.indexOf('"ns-tab-complete"');
  assert.ok(r > 0 && r < gap && gap < c, "Review before the gap, Completed after it");
  assert.match(bar.slice(r, r + 40), /"review", "Later"/, "the Review tab is shown as Later");
  assert.doesNotMatch(src, /under Review/, "no sentence still sends him to a tab called Review");
});
