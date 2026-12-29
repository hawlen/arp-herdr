// "Complete" (the owner, 2026-12-12): a button that moves a whole session to Completed, a button on every part of a card on
// Progress, and a dimmed "shadow" card under Completed for what is still in progress. The real draw() runs on the
// stand-in UI modules; a test clicks a drawn button through globalThis.__stub.clicks by its id.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { stepId, completeHolds, completeOffered, shelfOf, splitSteps, sweepDone, tabStrip, statusKey } = await import("../../home/mods/next-steps/logic.js");

const DONE = "next-steps.done";
const LATER = "next-steps.later";
const TAB = "next-steps.tab";
const T = new Proxy({}, { get: () => "#000000" });
const ag = (address, status, since = 1000) => ({ address, status, since });
const say = (p, address, kind) => p.declared.set(statusKey(address), { kind, text: kind, at: 1500, source: "agent" });
const cxOf = () => { const cx = { stopped: 0, notified: 0, stop_propagation() { cx.stopped++; }, notify() { cx.notified++; }, spawn: (f) => f(cx), timer: { after() {} } }; return cx; };
const PLAN = () => ({ summary: "Ship the thing", at: 1, rows: [
  { title: "Build", steps: [{ title: "Write code", st: "done", why: "it compiles" }, { title: "Write tests", st: "todo" }] },
  { title: "Release", steps: [{ title: "Tag it", st: "todo" }] }] });
const ID = { code: stepId("Build", "Write code"), tests: stepId("Build", "Write tests"), tag: stepId("Release", "Tag it") };

// ---- the rules, on their own ------------------------------------------------------------------------------------

test("a step's id ignores case and spacing, and the same step title in two rows gives two ids", () => {
  assert.equal(stepId("Build", "Write code"), stepId("  build ", "WRITE   code"));
  assert.notEqual(stepId("Build", "Write code"), stepId("Release", "Write code"));
  assert.notEqual(stepId("a", "b c"), stepId("a b", "c"), "the two parts do not run together");
  assert.equal(stepId("", "x").includes("\n"), true);
});

test("a Complete click on a whole session holds until the session works again", () => {
  const mark = { at: 2000, status: "idle" };
  assert.equal(completeHolds(mark, ag("a", "idle", 1500)), true, "idle and not changed since");
  assert.equal(completeHolds(mark, ag("a", "done", 1500)), true);
  assert.equal(completeHolds(mark, ag("a", "working", 1500)), false, "working");
  assert.equal(completeHolds(mark, ag("a", "idle", 2500)), false, "its state changed after the mark");
  assert.equal(completeHolds(undefined, ag("a", "idle")), false, "no mark");
  assert.equal(completeHolds(mark, null), false, "no agent");
});

test("a session he completed is on Completed whatever else is true; with completed false each stays where it was", () => {
  const plan = { rows: [{ title: "r", steps: [{ title: "s", st: "todo" }] }] };
  const review = { section: "queue", kind: "review" };
  const cases = {
    progress: { later: false, need: { section: "quiet", kind: null }, status: "idle", plan },
    review: { later: false, need: review, status: "done", said: "review", plan },
    later: { later: true, need: { section: "quiet", kind: null }, status: "idle", plan },
  };
  assert.equal(shelfOf(cases.progress), "progress");
  assert.equal(shelfOf(cases.review), "review");
  assert.equal(shelfOf(cases.later), "review");
  for (const [name, c] of Object.entries(cases)) {
    assert.equal(shelfOf({ ...c, completed: true }), "complete", `${name}, completed`);
    assert.equal(shelfOf({ ...c, completed: false }), shelfOf(c), `${name}, not completed`);
  }
});

test("Complete is offered for a run on Progress or Review that is not at work and not completed already", () => {
  const idle = { section: "quiet", kind: null };
  assert.equal(completeOffered({ shelf: "progress", need: idle, status: "idle" }), true);
  assert.equal(completeOffered({ shelf: "review", need: { section: "queue", kind: "review" }, status: "done" }), true);
  assert.equal(completeOffered({ shelf: "complete", need: idle, status: "idle" }), false, "already on Completed");
  assert.equal(completeOffered({ shelf: "progress", need: { section: "working", kind: null }, status: "idle" }), false, "working by its section");
  assert.equal(completeOffered({ shelf: "progress", need: idle, status: "working" }), false, "Herdr says working");
  assert.equal(completeOffered({ shelf: "progress", completed: true, need: idle, status: "idle" }), false, "completed already");
});

test("a plan is split into the steps that stay and the steps he completed, in plan order", () => {
  const plan = PLAN();
  const none = splitSteps(plan, {});
  assert.deepEqual(none.moved, []);
  assert.deepEqual(none.rows.map((r) => [r.ri, r.title, r.steps.map((s) => s.si)]), [[0, "Build", [0, 1]], [1, "Release", [0]]]);
  const some = splitSteps(plan, { [ID.tag]: 30, [ID.code]: 10 });
  assert.deepEqual(some.moved.map((m) => [m.ri, m.si, m.id, m.at, m.row, m.step.title]), [[0, 0, ID.code, 10, "Build", "Write code"], [1, 0, ID.tag, 30, "Release", "Tag it"]], "plan order, original indexes");
  assert.deepEqual(some.rows.map((r) => r.steps.map((s) => [s.si, s.step.title])), [[[1, "Write tests"]], []], "a row with nothing left stays as an empty entry; the step keeps its own index");
  assert.equal(some.rows.length, 2, "one entry per row");
  assert.deepEqual(splitSteps(plan, { [stepId("Nowhere", "Nothing")]: 5 }).moved, [], "a mark for a step that is not in the plan is ignored");
  assert.equal(splitSteps(plan, { [ID.code]: 1 }).rows[0].steps.length, 1);
});

test("a plan or marks that are not what they should be move nothing", () => {
  for (const plan of [null, undefined, {}, { rows: "x" }, { rows: [null, { steps: null }] }]) assert.deepEqual(splitSteps(plan, { a: 1 }).moved, []);
  assert.deepEqual(splitSteps(null, null), { rows: [], moved: [] });
  assert.deepEqual(splitSteps({}, {}), { rows: [], moved: [] });
  for (const marks of [null, undefined, "x", 5, [ID.code]]) assert.deepEqual(splitSteps(PLAN(), marks).moved, [], String(marks));
  assert.equal(splitSteps(PLAN(), null).rows.length, 2, "odd marks: the plan whole");
});

const KEEP = 1000;
const NOW = 100000;
const list = [ag("w", "working", 5000), ag("i", "idle", 1000)];
const noPlan = () => null;

test("the sweep drops a whole-session mark that no longer holds and keeps its parts", () => {
  const marks = { w: { all: { at: 2000, status: "idle" }, steps: { [ID.code]: NOW } } };
  const out = sweepDone(marks, list, () => PLAN(), NOW, KEEP);
  assert.deepEqual(out, { w: { steps: { [ID.code]: NOW } } });
  assert.deepEqual(marks.w.all, { at: 2000, status: "idle" }, "the input is not changed");
});

test("the sweep keeps a whole-session mark that still holds", () => {
  const marks = { i: { all: { at: 2000, status: "idle" } } };
  assert.equal(sweepDone(marks, list, noPlan, NOW, KEEP), marks);
});

test("the sweep drops parts that are not in the plan once the plan is known, and keeps the rest", () => {
  const marks = { i: { steps: { [ID.code]: NOW, [stepId("Gone", "Gone")]: NOW } } };
  assert.deepEqual(sweepDone(marks, list, () => PLAN(), NOW, KEEP), { i: { steps: { [ID.code]: NOW } } });
});

test("the sweep keeps every part while no plan is known (the plan files load after the panel starts)", () => {
  const marks = { i: { steps: { [stepId("Gone", "Gone")]: NOW } } };
  assert.equal(sweepDone(marks, list, noPlan, NOW, KEEP), marks, "no plan");
  assert.equal(sweepDone(marks, list, () => ({ rows: [] }), NOW, KEEP), marks, "a plan without rows");
});

test("the sweep drops a session that is not in the list only when every time in it is older than the keep time", () => {
  const old = NOW - 5 * KEEP;
  assert.deepEqual(sweepDone({ gone: { all: { at: old, status: "idle" }, steps: { a: old } } }, list, noPlan, NOW, KEEP), {}, "all old");
  const mixed = { gone: { all: { at: old, status: "idle" }, steps: { a: NOW - 1 } } };
  assert.equal(sweepDone(mixed, list, noPlan, NOW, KEEP), mixed, "one fresh time keeps it, and the old one with it");
  const fresh = { gone: { steps: { a: NOW } } };
  assert.equal(sweepDone(fresh, list, noPlan, NOW, KEEP), fresh, "fresh");
});

test("the sweep removes an entry with neither a whole-session mark nor a part, and gives back the same object when nothing changed", () => {
  const out = sweepDone({ i: { steps: {} }, w: { all: { at: 2000, status: "idle" } }, other: { steps: { a: NOW } } }, list, noPlan, NOW, KEEP);
  assert.deepEqual(out, { other: { steps: { a: NOW } } }, "empty steps and a dead all: gone; a session not in the list: kept");
  const same = { i: { all: { at: 2000, status: "idle" }, steps: { [ID.code]: NOW } } };
  assert.equal(sweepDone(same, list, () => PLAN(), NOW, KEEP), same, "identity");
  assert.notEqual(sweepDone({ ...same, x: {} }, list, () => PLAN(), NOW, KEEP), same);
  assert.deepEqual(sweepDone({}, list, noPlan, NOW, KEEP), {});
  const empty = {};
  assert.equal(sweepDone(empty, list, noPlan, NOW, KEEP), empty);
});

test("the tab strip changes at the new widths: 357, 325 and 295", () => {
  assert.equal(tabStrip(357).next, "Next steps");
  assert.equal(tabStrip(356).next, "Next");
  assert.equal(tabStrip(356).pad, 7);
  assert.equal(tabStrip(325).pad, 7);
  assert.equal(tabStrip(324).pad, 5);
  assert.equal(tabStrip(324).count, true);
  assert.equal(tabStrip(295).count, true);
  assert.equal(tabStrip(294).count, false);
  assert.equal(tabStrip(294).badge, false);
  assert.equal(tabStrip(447).next, "Next steps", "his panel on 2026-12-12");
});

// ---- a whole draw, on the stand-in UI -----------------------------------------------------------------------------

const whole = () => {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, trace() {},
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {},
    drawn: [], shadowsDrawn: [], said: [], rows: null });
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: {}, sharedCalls: {}, clicks: {}, kids: [], agents: [], terminals: [], agentsCalls: 0, terminalsCalls: 0 });
  p.look = () => T;
  const card = p.sessionCard;
  p.sessionCard = function (t, a, current, shelf) { p.drawn.push(`${a.address}:${shelf}`); return card.call(this, t, a, current, shelf); };
  const shadow = p.shadowCard;
  p.shadowCard = function (t, a, plan, moved) { p.shadowsDrawn.push(a.address); return shadow.call(this, t, a, plan, moved); };
  const wrap = p.wrap;
  p.wrap = function (t, text, ...rest) { p.said.push(text); return wrap.call(this, t, text, ...rest); };
  const waiting = p.waiting;
  p.waiting = function (t, rows) { p.rows = rows.map((r) => r.a.address); return waiting.call(this, t, rows); };
  return p;
};
const drawTab = (p, tab, shown = null) => {
  globalThis.__stub.shared[TAB] = tab;
  p.shown = () => shown;
  p.drawn = []; p.shadowsDrawn = []; p.said = []; p.rows = null;
  Object.assign(globalThis.__stub, { clicks: {}, kids: [], tips: {} });
  p.snapshot = { at: Date.now() };
  p.draw({});
  return p.drawn;
};
const click = (id, cx = cxOf()) => {
  const h = globalThis.__stub.clicks[id];
  assert.equal(typeof h, "function", `nothing clickable was drawn with the id ${id}; drawn: ${Object.keys(globalThis.__stub.clicks).filter((k) => k.startsWith("ns-")).join(", ")}`);
  h({}, cx);
  return cx;
};
const ids = () => Object.keys(globalThis.__stub.clicks);
const texts = () => globalThis.__stub.kids.filter((k) => typeof k === "string");
const done = () => globalThis.__stub.shared[DONE] ?? {};
const tips = () => globalThis.__stub.tips ?? {};
const addrs = (l) => l.map((a) => a.address);
const agentOf = (a) => globalThis.__stub.agents.find((x) => x.address === a);

// pr: stopped part-way (open steps, Progress); rv: declared a review; dn: declared done; w: at work
const fleet = (p) => {
  Object.assign(globalThis.__stub, {
    agents: [ag("w", "working"), ag("pr", "idle"), ag("rv", "idle"), ag("dn", "done")],
    terminals: ["w", "pr", "rv", "dn"].map((address) => ({ address })),
  });
  say(p, "rv", "review"); say(p, "dn", "done");
  for (const k of ["w", "pr", "rv", "dn"]) p.recs.set(`${statusKey(k)}.plan`, PLAN());
};

test("the Next steps card of a session that declared a review has a Complete button; a click completes it and the button then brings it back", () => {
  const p = whole();
  fleet(p);
  drawTab(p, "next", agentOf("rv"));
  assert.deepEqual(addrs(p.sessionsOn("review")), ["rv"]);
  assert.ok(ids().includes("ns-complete"));
  assert.ok(texts().includes("Complete"));
  click("ns-complete");
  const mark = done().rv.all;
  assert.equal(mark.status, "idle");
  assert.ok(Math.abs(mark.at - Date.now()) < 2000);
  drawTab(p, "next", agentOf("rv"));
  assert.deepEqual(addrs(p.sessionsOn("complete")).sort(), ["dn", "rv"], "it is on the Completed list (dn said it is done)");
  assert.deepEqual(addrs(p.sessionsOn("review")), [], "not under Review");
  assert.ok(texts().includes("completed"), "the head says so");
  assert.ok(texts().includes("Bring back"), "the chip now brings it back");
  click("ns-complete");
  assert.equal("rv" in done(), false, "the mark is gone");
  drawTab(p, "next", agentOf("rv"));
  assert.deepEqual(addrs(p.sessionsOn("review")), ["rv"]);
});

test("a completed session does not wait for him: it is not in Also waiting for you, nor in another shown session's list, nor in the header count", () => {
  const p = whole();
  fleet(p);
  say(p, "pr", "answer");
  drawTab(p, "next", agentOf("pr"));
  assert.deepEqual([...p.rows].sort(), ["dn", "rv"], "the review and the declared done wait for a look");
  assert.deepEqual(addrs(p.others(agentOf("pr")).map((x) => x.a)).sort(), ["dn", "rv"]);
  p.doComplete(agentOf("rv"), null);
  drawTab(p, "next", agentOf("pr"));
  assert.deepEqual(addrs(p.others(agentOf("pr")).map((x) => x.a)), ["dn"], "rv is gone from the others");
  assert.deepEqual([...p.rows], ["dn"]);
  // the header count: the shown session itself, completed, is not counted
  p.doComplete(agentOf("pr"), null);
  drawTab(p, "next", agentOf("pr"));
  const badge = texts().filter((x) => /^\d+$/.test(x));
  assert.deepEqual(badge, ["1"], "only dn waits: pr is shown but completed, rv is completed");
});

test("completing a put-aside session removes its Do later mark", () => {
  const p = whole();
  fleet(p);
  globalThis.__stub.shared[LATER] = { rv: { at: 2000, status: "idle" }, pr: { at: 2000, status: "idle" } };
  p.snapshot = { at: Date.now() };
  assert.equal(p.isLater(agentOf("rv")), true);
  p.doComplete(agentOf("rv"), null);
  assert.deepEqual(Object.keys(globalThis.__stub.shared[LATER]), ["pr"], "only rv's put-aside mark went");
  assert.ok(done().rv.all);
  drawTab(p, "review");
  assert.ok(addrs(p.sessionsOn("complete")).includes("rv"));
});

test("a completed session that works again is on Progress at once, and the sweep removes its mark", () => {
  const p = whole();
  fleet(p);
  p.doComplete(agentOf("rv"), null);
  drawTab(p, "progress");
  assert.deepEqual(addrs(p.sessionsOn("progress")), ["w", "pr"], "rv is completed, so it is not on Progress");
  globalThis.__stub.agents = globalThis.__stub.agents.map((a) => (a.address === "rv" ? ag("rv", "working", 9000) : a));
  drawTab(p, "progress");
  assert.ok(addrs(p.sessionsOn("progress")).includes("rv"), "back on Progress without waiting for the sweep");
  assert.ok(done().rv, "the sweep has not run yet");
  p.sweepDone();
  assert.equal("rv" in done(), false, "the sweep removed the mark");
});

test("an open card on Progress draws one Complete button per part of its plan, none per step; a card on Review or Completed draws none", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr"); p.opened.add("rv"); p.opened.add("dn");
  drawTab(p, "progress");
  for (const k of ["0", "1"]) assert.ok(ids().includes(`ns-row-done-pr-${k}`), k);
  assert.equal(ids().filter((x) => x.startsWith("ns-row-done-")).length, 2);
  assert.deepEqual(ids().filter((x) => x.startsWith("ns-step-done-")), [], "no Complete on a single step");
  drawTab(p, "review");
  assert.deepEqual(ids().filter((x) => x.startsWith("ns-row-done-")), [], "Review");
  drawTab(p, "complete");
  assert.deepEqual(ids().filter((x) => x.startsWith("ns-row-done-")), [], "Completed");
});

test("a click on a part's Complete takes every step of that part off the card, keeps the other part and the session on Progress, and says how many are under Completed", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  drawTab(p, "progress");
  const cx = click("ns-row-done-pr-0");
  assert.equal(cx.stopped, 1, "the headline's own click (fold) did not run");
  assert.deepEqual(Object.keys(done().pr.steps).sort(), [ID.code, ID.tests].sort(), "both steps of Build");
  assert.equal("all" in done().pr, false, "not the whole session");
  drawTab(p, "progress");
  assert.equal(ids().includes("ns-step-pr-0-0"), false, "the completed part is gone from the card");
  assert.equal(ids().includes("ns-step-pr-0-1"), false);
  assert.equal(ids().includes("ns-row-pr-0"), false, "its headline too");
  assert.ok(ids().includes("ns-step-pr-1-0"));
  assert.ok(ids().includes("ns-moved-pr"));
  assert.ok(texts().includes("2 parts are under Completed"));
  assert.ok(addrs(p.sessionsOn("progress")).includes("pr"), "the session is still on Progress");
  assert.deepEqual(p.drawn.includes("pr:progress"), true);
  click("ns-row-done-pr-1");
  drawTab(p, "progress");
  assert.ok(texts().includes("3 parts are under Completed"));
  assert.equal(ids().includes("ns-step-pr-1-0"), false, "the whole row is gone");
  click("ns-moved-pr");
  assert.equal(globalThis.__stub.shared[TAB], "complete", "the line goes to Completed");
});

test("a part with a step completed earlier on its own: Complete takes only what is still on the card", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  p.completeStep(agentOf("pr"), ID.code, null);
  const first = done().pr.steps[ID.code];
  drawTab(p, "progress");
  click("ns-row-done-pr-0");
  assert.deepEqual(Object.keys(done().pr.steps).sort(), [ID.code, ID.tests].sort());
  assert.equal(done().pr.steps[ID.code], first, "the earlier mark keeps its own time");
});

test("a click on a part's headline folds it to the headline, keeps its Complete, and a second click opens it; the other part stays open", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  drawTab(p, "progress");
  assert.ok(ids().includes("ns-step-pr-0-0"));
  const cx = click("ns-row-pr-0");
  assert.equal(cx.notified, 1, "redrawn");
  drawTab(p, "progress");
  assert.equal(ids().includes("ns-step-pr-0-0"), false, "folded: no steps");
  assert.equal(ids().includes("ns-step-pr-0-1"), false);
  assert.ok(ids().includes("ns-row-pr-0"), "the headline stays");
  assert.ok(texts().includes("1 of 2"), "with its count");
  assert.ok(ids().includes("ns-row-done-pr-0"), "and its Complete");
  assert.ok(ids().includes("ns-step-pr-1-0"), "the other part is open");
  click("ns-row-pr-0");
  drawTab(p, "progress");
  assert.ok(ids().includes("ns-step-pr-0-0"), "open again");
});

test("a folded part stays folded when the plan is reported again with more steps", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  drawTab(p, "progress");
  click("ns-row-pr-1");
  const plan = PLAN();
  plan.rows[1].steps.push({ title: "Announce", st: "todo" });
  p.recs.set("pr.plan", plan);
  drawTab(p, "progress");
  assert.equal(ids().includes("ns-step-pr-1-0"), false);
  assert.equal(ids().includes("ns-step-pr-1-1"), false);
  assert.ok(ids().includes("ns-step-pr-0-0"));
});

test("a hover over a step's mark tells when it finished or started; over the line above the timeline, when the run finished", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  const at = new Date(2026, 11, 10, 15, 4).getTime();
  const plan = PLAN();
  Object.assign(plan.rows[0].steps[0], { doneAt: at, since: at - 3 * 3600000, added: at - 3 * 3600000 }); // the finish time, not when it was planned
  plan.rows[0].steps[1] = { title: "Write tests", st: "work", since: at + 60000 };
  p.recs.set("pr.plan", plan);
  drawTab(p, "progress");
  assert.match(tips()["ns-mark-pr-0-0"], /^Finished 10 Dec, 15:04 \(\d+ [smhd] ago\)$/);
  assert.match(tips()["ns-mark-pr-0-1"], /^Started 10 Dec, 15:05 /);
  assert.equal("ns-mark-pr-1-0" in tips(), false, "a planned step without a time has no hover");
  assert.match(tips()["ns-state-pr"], /^Since 10 Dec, 15:05 /, "On step: ...");
  const all = PLAN();
  all.rows.forEach((r, i) => r.steps.forEach((s, j) => Object.assign(s, { st: "done", doneAt: at + (i * 10 + j) * 60000 })));
  p.recs.set("pr.plan", all);
  drawTab(p, "complete"); // every step done and nothing asked: the run is under Completed
  assert.ok(p.drawn.includes("pr:complete"));
  assert.ok(texts().includes("All finished"));
  assert.match(tips()["ns-state-pr"], /^Finished 10 Dec, 15:14 /, "the last step's time, not the first");
});

test("Completed shows a shadow of a session still in progress with the parts he completed, and Bring back puts one back", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  p.completeStep(agentOf("pr"), ID.code, null);
  // a whole completed session with a part of its own: a normal card, no shadow
  p.doComplete(agentOf("dn"), null);
  p.completeStep(agentOf("dn"), ID.tag, null);
  drawTab(p, "complete");
  assert.deepEqual(p.shadowsDrawn, ["pr"], "only the session in progress; not rv (no moved part), not dn (completed whole), not w");
  assert.ok(ids().includes("ns-shadow-head-pr"));
  assert.ok(texts().includes("Write code"), "the moved part's title");
  assert.ok(texts().includes("1 of 3 · in progress"));
  assert.ok(ids().includes("ns-row-back-pr-0"), "one Bring back for the part");
  assert.equal(ids().some((x) => x.startsWith("ns-step-back-")), false, "none per step");
  assert.match(tips()["ns-shadow-mark-pr-0-0"], /^Completed by you /);
  assert.ok(p.drawn.includes("dn:complete"), "a session whose whole card was completed is a normal card");
  assert.equal(ids().some((x) => x.startsWith("ns-shadow-head-dn")), false);
  assert.equal(p.drawn.includes("pr:complete"), false, "pr itself is not on the Completed list");
  const cx = click("ns-row-back-pr-0");
  assert.equal(cx.stopped, 1);
  assert.equal("pr" in done(), false, "the mark is gone");
  drawTab(p, "complete");
  assert.deepEqual(p.shadowsDrawn, []);
  p.opened.add("pr");
  drawTab(p, "progress");
  assert.ok(ids().includes("ns-step-pr-0-0"), "the part is on Progress again");
  assert.equal(ids().includes("ns-moved-pr"), false);
});

test("Bring back on a part under Completed puts every step of that part back on Progress, and only that part", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  drawTab(p, "progress");
  click("ns-row-done-pr-0");
  click("ns-row-done-pr-1");
  drawTab(p, "complete");
  assert.ok(ids().includes("ns-row-back-pr-0"));
  assert.ok(ids().includes("ns-row-back-pr-1"));
  click("ns-row-back-pr-0");
  assert.deepEqual(Object.keys(done().pr.steps), [ID.tag], "both Build steps are back, Release stays completed");
  p.opened.add("pr");
  drawTab(p, "progress");
  assert.ok(ids().includes("ns-step-pr-0-0"));
  assert.ok(ids().includes("ns-step-pr-0-1"));
  assert.equal(ids().includes("ns-step-pr-1-0"), false);
});

test("a click on a shadow's head goes to Progress", () => {
  const p = whole();
  fleet(p);
  p.completeStep(agentOf("pr"), ID.tests, null);
  drawTab(p, "complete");
  click("ns-shadow-head-pr");
  assert.equal(globalThis.__stub.shared[TAB], "progress");
});

test("the shadows come newest first, and a completed part whose session is on Completed already has no shadow", () => {
  const p = whole();
  fleet(p);
  globalThis.__stub.shared[DONE] = { pr: { steps: { [ID.code]: 100 } }, w: { steps: { [ID.tag]: 900 } }, dn: { steps: { [ID.tag]: 500 } } };
  p.snapshot = { at: Date.now() };
  assert.deepEqual(p.shadows().map((s) => s.a.address), ["w", "pr"]);
});

test("the Completed empty text shows only when there are neither cards nor shadows", () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("pr", "idle")], terminals: [{ address: "pr" }] });
  p.recs.set("pr.plan", PLAN());
  drawTab(p, "complete");
  assert.ok(p.said.includes("No finished runs."), "nothing completed");
  p.completeStep(agentOf("pr"), ID.code, null);
  drawTab(p, "complete");
  assert.equal(p.said.includes("No finished runs."), false, "a shadow is something");
  assert.deepEqual(p.shadowsDrawn, ["pr"]);
  p.bringBackStep(agentOf("pr"), ID.code, null);
  drawTab(p, "complete");
  assert.ok(p.said.includes("No finished runs."));
});

test("the whole-session Complete button on an open card moves the card to Completed, and Bring back on its head moves it back", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr"); p.opened.add("w");
  drawTab(p, "progress");
  assert.ok(ids().includes("ns-done-pr"));
  assert.equal(ids().includes("ns-done-w"), false, "not for a session at work");
  click("ns-done-pr");
  assert.ok(done().pr.all);
  p.opened.add("pr");
  drawTab(p, "complete");
  assert.ok(p.drawn.includes("pr:complete"));
  assert.equal(ids().includes("ns-done-pr"), false, "no Complete button once it is completed");
  const cx = click("ns-undone-pr");
  assert.equal(cx.stopped, 1);
  assert.equal("pr" in done(), false);
  drawTab(p, "progress");
  assert.ok(p.drawn.includes("pr:progress"));
});

test("Bring back on a completed session keeps the parts he completed", () => {
  const p = whole();
  fleet(p);
  p.completeStep(agentOf("pr"), ID.code, null);
  p.doComplete(agentOf("pr"), null);
  assert.ok(done().pr.all && done().pr.steps);
  p.undoComplete(agentOf("pr"), null);
  assert.deepEqual(done(), { pr: { steps: { [ID.code]: done().pr.steps[ID.code] } } });
  p.completeStep(agentOf("pr"), ID.tag, null);
  p.bringBackStep(agentOf("pr"), ID.code, null);
  p.bringBackStep(agentOf("pr"), ID.tag, null);
  assert.deepEqual(done(), {}, "an entry with nothing in it is removed");
});

test("the tab is called Completed in the header and in the failure screen, never Complete", () => {
  const p = whole();
  drawTab(p, "progress");
  assert.ok(texts().includes("Completed"));
  assert.equal(texts().includes("Complete"), false);
  globalThis.__stub.kids = [];
  p.failed(new Error("boom"));
  assert.ok(texts().includes("Completed"), "failed()");
  assert.equal(texts().includes("Complete"), false, "failed()");
  drawTab(p, "progress");
  assert.ok(p.said.includes("Nothing in progress. Finished runs are under Completed, what asks for your look under Later.") || p.said.includes("No agents running."));
});

test("one draw reads the Complete marks once and Herdr's lists once, whatever the tab and however many sessions", () => {
  const p = whole();
  const many = Array.from({ length: 14 }, (_x, i) => ag(`t${i}`, i % 3 ? "idle" : "done", 1000 + i));
  Object.assign(globalThis.__stub, { agents: many, terminals: many.map((a) => ({ address: a.address })) });
  for (const a of many) { p.recs.set(`${a.address}.plan`, PLAN()); p.opened.add(a.address); }
  for (const a of many.slice(0, 6)) say(p, a.address, a.status === "done" ? "done" : "review");
  globalThis.__stub.shared[DONE] = { t1: { steps: { [ID.code]: 5000 } }, t2: { all: { at: 5000, status: "idle" } }, t4: { steps: { [ID.tag]: 5000, [ID.tests]: 5000 } } };
  for (const tab of ["next", "progress", "complete", "review"]) {
    Object.assign(globalThis.__stub, { sharedCalls: {}, agentsCalls: 0, terminalsCalls: 0 });
    drawTab(p, tab, many[1]);
    assert.equal(globalThis.__stub.sharedCalls[DONE], 1, `${tab}: shared(${DONE}) was read more than once in a draw`);
    assert.equal(globalThis.__stub.agentsCalls, 1, `${tab}: agents()`);
    assert.equal(globalThis.__stub.terminalsCalls, 1, `${tab}: terminals()`);
  }
});

test("each small button inside a clickable row stops the click from reaching the row", () => {
  const p = whole();
  fleet(p);
  p.opened.add("pr");
  drawTab(p, "progress");
  assert.equal(click("ns-row-done-pr-0").stopped, 1, "a part's Complete button, inside the part's headline (which folds)");
  p.doComplete(agentOf("dn"), null);
  drawTab(p, "complete");
  assert.equal(click("ns-undone-dn").stopped, 1, "Bring back in a card's head");
  drawTab(p, "complete");
  assert.equal(click("ns-row-back-pr-0").stopped, 1, "Bring back on a shadow's part");
});

test("the panel never asks a completed session for its plan", async () => {
  const p = whole();
  const asked = [];
  const cx = { spawn: (f) => f(cx) };
  Object.assign(p, { tab: () => "progress", recsLoaded: true, busy: false, askedPlan: new Set(), send: async (_cx, a) => { asked.push(a.address); } });
  Object.assign(globalThis.__stub, { agents: [ag("idle1", "idle"), ag("fin", "idle")], terminals: [] });
  for (const k of ["idle1", "fin"]) p.recs.set(`${statusKey(k)}.act`, { text: "x", at: 1 });
  globalThis.__stub.shared[DONE] = { fin: { all: { at: Date.now(), status: "idle" } } };
  for (let i = 0; i < 5; i++) { p.snapshot = { at: Date.now() }; p.autoAskPlan(cx); }
  assert.deepEqual(asked, ["idle1"]);
});
