// What the person gets when they click: the header tabs, "Do later" / "Bring back" in each place that offers it,
// the little buttons on a Progress card, and a card's head. The real draw() runs on the stand-in UI modules; the
// stand-in keeps each drawn element's click handler by its id (globalThis.__stub.clicks), and a test calls it as the app would.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { statusKey } = await import("../../home/mods/next-steps/logic.js");

const LATER = "next-steps.later";
const TAB = "next-steps.tab";
const T = new Proxy({}, { get: () => "#000000" });
const ag = (address, status, since = 1000) => ({ address, status, since });
const say = (p, address, kind, text = kind) => p.declared.set(statusKey(address), { kind, text, at: 1500, source: "agent" });
const cxOf = () => { const cx = { stopped: 0, notified: 0, stop_propagation() { cx.stopped++; }, notify() { cx.notified++; }, spawn: (f) => f(cx), timer: { after() {} } }; return cx; };
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

// A panel that draws for real: the same way shelves.test.mjs and quick.test.mjs build one without init().
const whole = () => {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, trace() {},
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {},
    drawn: [], rows: null });
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: {}, sharedCalls: {}, clicks: {}, agents: [], terminals: [], agentsCalls: 0, terminalsCalls: 0 });
  p.look = () => T;
  const card = p.sessionCard;
  p.sessionCard = function (t, a, current, shelf) { p.drawn.push(`${a.address}:${shelf}`); return card.call(this, t, a, current, shelf); };
  const waiting = p.waiting;
  p.waiting = function (t, rows) { p.rows = rows.map((r) => r.a.address); return waiting.call(this, t, rows); };
  return p;
};
const drawTab = (p, tab, shown = null) => {
  globalThis.__stub.shared[TAB] = tab;
  p.shown = () => shown;
  p.drawn = []; p.rows = null;
  globalThis.__stub.clicks = {};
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
const marks = () => globalThis.__stub.shared[LATER] ?? {};
const focused = () => globalThis.__stub.runs.filter((r) => r[0] === "agent.focus");

const fleet = (p) => {
  Object.assign(globalThis.__stub, {
    agents: [ag("w", "working"), ag("q", "idle"), ag("r", "idle"), ag("dn", "done"), ag("pa", "idle")],
    terminals: ["w", "q", "r", "dn", "pa"].map((address) => ({ address })),
  });
  say(p, "q", "answer", "Need your go to deploy"); say(p, "r", "review"); say(p, "dn", "done"); say(p, "pa", "review");
  p.recs.set("q", { at: 1, agent: { kind: "answer", title: "Need your go to deploy", summary: [], questions: [], replies: [], commands: [], at: 1 } });
  globalThis.__stub.shared[LATER] = { pa: { at: 2000, status: "idle" } };
};
const shownOf = (address) => globalThis.__stub.agents.find((a) => a.address === address);

test("1. clicking each header tab sets the shown tab, and the next draw draws that tab", () => {
  const p = whole(); fleet(p);
  const want = { next: [], progress: ["w:progress", "q:progress"], complete: ["dn:complete"], review: ["pa:review", "r:review"] };
  drawTab(p, "review"); // start on a tab that is none of the first ones clicked
  for (const tab of ["next", "progress", "complete", "review"]) {
    click(`ns-tab-${tab}`);
    assert.equal(globalThis.__stub.shared[TAB], tab, `the ${tab} button sets the tab`);
    p.shown = () => null; p.drawn = []; globalThis.__stub.clicks = {}; p.snapshot = { at: Date.now() }; p.draw({});
    assert.deepEqual([...p.drawn].sort(), [...want[tab]].sort(), `the draw after the ${tab} click`);
  }
});

test("2. the small Later button on a waiting row puts that session aside, does not also go there, and the row is gone", () => {
  const p = whole(); fleet(p);
  drawTab(p, "next");
  assert.ok(p.rows.includes("r"), "r waits and is listed");
  const cx = click("ns-wait-later-r");
  assert.equal(cx.stopped, 1, "stop_propagation, so the row's own click does not fire");
  assert.deepEqual(focused(), [], "no session was focused");
  const mark = marks()[statusKey("r")];
  assert.ok(mark && Math.abs(mark.at - Date.now()) < 2000 && mark.status === "idle", "the mark is stored under next-steps.later");
  assert.ok(globalThis.__stub.sharedCalls[LATER] >= 1);
  drawTab(p, "next");
  assert.ok(!p.rows.includes("r"), "the row is gone");
  assert.deepEqual(drawTab(p, "review").sort(), ["pa:review", "r:review"], "its card is on Review");
});

test("3. clicking the waiting row itself goes to that session and stores no mark", () => {
  const p = whole(); fleet(p);
  drawTab(p, "next");
  const before = JSON.stringify(marks());
  const cx = click("ns-wait-r");
  assert.deepEqual(globalThis.__stub.runs.filter((r) => r[0] === "agent.focus"), [["agent.focus", { terminal: "r" }]]);
  assert.equal(JSON.stringify(marks()), before, "no mark made");
  assert.equal(cx.stopped, 0);
});

test("4. on the Next steps tab with a review shown, the chip puts it aside, then the same id brings it back", () => {
  const p = whole(); fleet(p);
  drawTab(p, "next", shownOf("r"));
  const cx = click("ns-later");
  assert.ok(marks()[statusKey("r")], "Do later stored the mark");
  assert.equal(cx.notified, 1);
  drawTab(p, "next", shownOf("r"));
  click("ns-later");
  assert.equal(statusKey("r") in marks(), false, "the second click on the same id took the mark away (Bring back)");
  assert.ok(marks()[statusKey("pa")], "the other mark is untouched");
});

test("5. on Review, Bring back in a card's head takes the mark away, stops the click, and a review stays under Review", () => {
  const p = whole(); fleet(p);
  assert.deepEqual(drawTab(p, "review").sort(), ["pa:review", "r:review"]);
  assert.ok("ns-back-pa" in globalThis.__stub.clicks && !("ns-back-r" in globalThis.__stub.clicks), "only the put-aside card has Bring back");
  const cx = click("ns-back-pa");
  assert.equal(cx.stopped, 1);
  assert.equal(statusKey("pa") in marks(), false);
  assert.deepEqual(drawTab(p, "review").sort(), ["pa:review", "r:review"], "pa is a review too: it stays under Review");
  assert.ok(!("ns-back-pa" in globalThis.__stub.clicks), "and is not put aside any more: no Bring back");
});

test("6. Send Go sends Go to that session once the buttons have been up a moment, and leaves the card as it was", async () => {
  const p = whole(); fleet(p);
  drawTab(p, "progress");
  assert.ok(p.quickSeen.get("q"), "the buttons of q came up");
  p.quickSeen.get("q").at -= 2000;
  drawTab(p, "progress");
  const opened = [...p.opened], folded = [...p.folded];
  const cx = click("ns-quick-go-q");
  await tick();
  assert.equal(cx.stopped, 1);
  const call = globalThis.__stub.execs.find((e) => e[1].includes("send"));
  assert.ok(call, `no send was made; execs: ${JSON.stringify(globalThis.__stub.execs)}`);
  for (const w of ["hc", "send", "q", "Go"]) assert.ok(call[1].includes(w), `the argument list holds ${w}: ${JSON.stringify(call[1])}`);
  assert.deepEqual([...p.opened], opened);
  assert.deepEqual([...p.folded], folded);
});

test("7. the same click in the first moment sends nothing and says why", async () => {
  const p = whole(); fleet(p);
  drawTab(p, "progress");
  const cx = click("ns-quick-go-q");
  await tick();
  assert.equal(cx.stopped, 1);
  assert.equal(globalThis.__stub.execs.filter((e) => e[1].includes("send")).length, 0, "nothing sent");
  assert.match(p.note?.text ?? "", /only just appeared/);
});

test("8. the first little button goes to the session and opens Next steps; Go to goes there and keeps Progress", () => {
  const p = whole(); fleet(p);
  drawTab(p, "progress");
  click("ns-quick-goto-q");
  assert.deepEqual(focused(), [["agent.focus", { terminal: "q" }]]);
  assert.equal(globalThis.__stub.shared[TAB], "progress", "the tab is left on Progress");
  globalThis.__stub.runs = [];
  click("ns-quick-next-q");
  assert.deepEqual(focused(), [["agent.focus", { terminal: "q" }]]);
  assert.equal(globalThis.__stub.shared[TAB], "next");
});

test("9. with two short choices, the second button sends the second choice", async () => {
  const p = whole(); fleet(p);
  const opt = (label) => ({ label, detail: "" });
  p.recs.set("q", { at: 1, agent: { kind: "answer", title: "Ship it?", summary: [], questions: [{ question: "Ship it?", options: [opt("Yes"), opt("No")] }], replies: [], commands: [], at: 1 } });
  drawTab(p, "progress");
  p.quickSeen.get("q").at -= 2000;
  drawTab(p, "progress");
  click("ns-quick-send-1-q");
  await tick();
  const sends = globalThis.__stub.execs.filter((e) => e[1].includes("send"));
  assert.equal(sends.length, 1, "one send");
  assert.ok(sends[0][1].includes("q") && sends[0][1].includes("No"), JSON.stringify(sends[0][1]));
  assert.ok(!sends[0][1].includes("Yes"));
});

test("10. in an open Progress card that asks nothing, the big Do later stores the mark and the card moves to Review", () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("idl", "idle")], terminals: [{ address: "idl" }] });
  p.recs.set("idl.plan", { summary: "A job", rows: [{ title: "r", steps: [{ title: "s", st: "todo" }] }], at: 1 });
  p.opened.add("idl");
  assert.deepEqual(drawTab(p, "progress"), ["idl:progress"]);
  const cx = click(`ns-later-${statusKey("idl")}`);
  assert.ok(marks()[statusKey("idl")], "mark stored");
  assert.equal(cx.notified, 1);
  assert.deepEqual(drawTab(p, "progress"), [], "not on Progress");
  assert.deepEqual(drawTab(p, "review"), ["idl:review"]);
});

test("11. clicking a card's head on Complete opens it in place, a second click closes it, and nothing is sent or focused", () => {
  const p = whole(); fleet(p);
  drawTab(p, "complete");
  const cx = click("ns-head-dn");
  assert.equal(p.opened.has("dn"), true);
  assert.equal(cx.notified, 1);
  drawTab(p, "complete");
  click("ns-head-dn");
  assert.equal(p.opened.has("dn"), false);
  assert.deepEqual(globalThis.__stub.execs, []);
  assert.deepEqual(focused(), []);
  assert.deepEqual(marks(), { [statusKey("pa")]: { at: 2000, status: "idle" } }, "no mark changed");
});

test("12. a click on one session's Later button never touches another waiting session", () => {
  const p = whole(); fleet(p);
  drawTab(p, "next");
  assert.ok(p.rows.includes("q") && p.rows.includes("r"));
  click("ns-wait-later-r");
  assert.deepEqual(Object.keys(marks()).sort(), [statusKey("pa"), statusKey("r")].sort(), "only r was added");
  drawTab(p, "next");
  assert.ok(p.rows.includes("q"), "q is still listed");
  assert.ok(!(statusKey("q") in marks()), "q has no mark");
  assert.ok(!(statusKey("dn") in marks()), "dn has no mark");
});

test("13. clicking ns-tab-review sets the tab; on Review the open card of a review draws the big Do later, which puts it aside and brings Bring back", () => {
  const p = whole(); fleet(p);
  drawTab(p, "progress");
  click("ns-tab-review");
  assert.equal(globalThis.__stub.shared[TAB], "review");
  p.shown = () => null; p.drawn = []; globalThis.__stub.clicks = {}; p.snapshot = { at: Date.now() }; p.draw({});
  assert.deepEqual([...p.drawn].sort(), ["pa:review", "r:review"], "the next draw draws the Review cards");
  p.opened.add("r");
  drawTab(p, "review");
  assert.ok(`ns-later-${statusKey("r")}` in globalThis.__stub.clicks, "the open card of r has the big Do later");
  assert.ok(!("ns-back-r" in globalThis.__stub.clicks), "no Bring back while it is not put aside");
  const cx = click(`ns-later-${statusKey("r")}`);
  assert.ok(marks()[statusKey("r")], "the mark is stored");
  assert.equal(cx.notified, 1);
  assert.deepEqual(drawTab(p, "review").sort(), ["pa:review", "r:review"], "r is still under Review");
  assert.ok("ns-back-r" in globalThis.__stub.clicks, "now with Bring back");
  assert.ok(!(`ns-later-${statusKey("r")}` in globalThis.__stub.clicks), "and no Do later");
  drawTab(p, "next");
  assert.ok(!p.rows.includes("r"), "gone from the waiting rows");
  drawTab(p, "review");
  const cx2 = click("ns-back-r");
  assert.equal(cx2.stopped, 1);
  assert.equal(statusKey("r") in marks(), false, "Bring back removed the mark");
  assert.deepEqual(drawTab(p, "review").sort(), ["pa:review", "r:review"], "r is still under Review");
  drawTab(p, "next");
  assert.ok(p.rows.includes("r"), "and listed under Also waiting for you again");
});

test("14. a question put aside, from its waiting row or from its open Progress card, is under Review; Bring back puts it on Progress", () => {
  for (const how of ["row", "card"]) {
    const p = whole(); fleet(p);
    if (how === "row") { drawTab(p, "next"); click("ns-wait-later-q"); }
    else { p.opened.add("q"); drawTab(p, "progress"); click(`ns-later-${statusKey("q")}`); }
    assert.ok(marks()[statusKey("q")], `${how}: mark stored`);
    assert.ok(!drawTab(p, "progress").includes("q:progress"), `${how}: gone from Progress`);
    assert.ok(drawTab(p, "review").includes("q:review"), `${how}: under Review`);
    click("ns-back-q");
    assert.equal(statusKey("q") in marks(), false, `${how}: mark removed`);
    assert.ok(drawTab(p, "progress").includes("q:progress"), `${how}: back on Progress`);
    assert.ok(!drawTab(p, "review").includes("q:review"), `${how}: and not under Review`);
  }
});

const LONGS = ["Ship it behind a flag and watch the numbers for a week", "Ship it to everybody now and fix what breaks afterwards", "Do not ship it; write the design down first"];

test("15. the recommended row sends exactly the recommended choice once it has been up a moment, and in the first moment sends nothing", async () => {
  const p = whole(); fleet(p);
  const questions = [{ question: "What now?", options: LONGS.map((label, i) => ({ label, detail: "", recommended: i === 1 })) }];
  p.recs.set("q", { at: 1, agent: { kind: "answer", title: "What now?", summary: [], questions, replies: [], commands: [], at: 1 } });
  drawTab(p, "progress");
  const cx0 = click("ns-quick-rec-q");
  await tick();
  assert.equal(cx0.stopped, 1);
  assert.equal(globalThis.__stub.execs.filter((e) => e[1].includes("send")).length, 0, "nothing sent in the first moment");
  assert.match(p.note?.text ?? "", /only just appeared/);
  p.quickSeen.get("q").at -= 2000;
  drawTab(p, "progress");
  const cx = click("ns-quick-rec-q");
  await tick();
  assert.equal(cx.stopped, 1);
  const sends = globalThis.__stub.execs.filter((e) => e[1].includes("send"));
  assert.equal(sends.length, 1, JSON.stringify(sends));
  for (const w of ["hc", "send", "q", LONGS[1]]) assert.ok(sends[0][1].includes(w), `the argument list holds ${w}: ${JSON.stringify(sends[0][1])}`);
  assert.ok(!sends[0][1].includes(LONGS[0]) && !sends[0][1].includes(LONGS[2]), "the other choices are not sent");
});

test("16. with a question on its screen the recommended row presses that row's digit and sends no text", async () => {
  const p = whole(); fleet(p);
  const OPT = { n: 2, label: "Shared plan (Recommended)" };
  Object.assign(globalThis.__stub, { agents: [ag("q", "blocked")], terminals: [{ address: "q", report: { kind: "question", msg: "answer: Which?" } }] });
  p.recs.set("q", { at: 1, pending: { type: "question", at: 1, questions: [{ question: "Which?", multi: false, options: [{ label: "Local plan", detail: "" }, { label: OPT.label, detail: "", recommended: true }, { label: "Skip", detail: "" }] }] } });
  p.declared.clear();
  const pressed = [], sent = [];
  p.press = async (_cx, a, o) => { pressed.push([a.address, o]); };
  p.send = async (_cx, a, t) => { sent.push(t); return true; };
  drawTab(p, "progress");
  p.quickSeen.get("q").at -= 2000;
  drawTab(p, "progress");
  const cx = click("ns-quick-rec-q");
  await tick();
  assert.equal(cx.stopped, 1);
  assert.deepEqual(pressed, [["q", OPT]]);
  assert.deepEqual(sent, [], "no text is sent");
});

test("17. a session that stopped part-way and said nothing: Go sends Go once the buttons have been up a moment, and not in the first moment", async () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("st", "idle")], terminals: [{ address: "st" }] });
  p.recs.set("st.plan", { rows: [{ title: "r", steps: [{ title: "a", st: "work" }, { title: "b", st: "todo" }] }] });
  drawTab(p, "progress");
  let cx = click("ns-quick-go-st");
  await tick();
  assert.equal(cx.stopped, 1);
  assert.equal(globalThis.__stub.execs.filter((e) => e[1].includes("send")).length, 0, "nothing sent in the first moment");
  assert.match(p.note?.text ?? "", /only just appeared/);
  p.quickSeen.get("st").at -= 2000;
  drawTab(p, "progress");
  cx = click("ns-quick-go-st");
  await tick();
  assert.equal(cx.stopped, 1);
  const sends = globalThis.__stub.execs.filter((e) => e[1].includes("send"));
  assert.equal(sends.length, 1, JSON.stringify(globalThis.__stub.execs));
  for (const w of ["hc", "send", "st", "Go"]) assert.ok(sends[0][1].includes(w), `the argument list holds ${w}: ${JSON.stringify(sends[0][1])}`);
});
