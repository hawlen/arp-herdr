// The little buttons on a Progress card whose session stopped and waits (the owner, 2026-12-12: "Send Go, Open, Go to,
// etc.. Only if there is an actionable real waiting question in Progress"). logic.js quickActions; main.js quickRow, quick.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { quickActions, recommendedOf, QUICK, statusKey } = await import("../../home/mods/next-steps/logic.js");

const q = (kind) => ({ section: "queue", kind, why: kind });
const opts = (...l) => l.map((label) => ({ label, detail: "", recommended: false }));
const brief = (questions = [], extra = {}) => ({ title: "", summary: [], questions, replies: [], commands: [], artifacts: [], ...extra });
const one = (...l) => brief([{ question: "Proceed?", options: opts(...l) }]);
const labels = (x) => x.map((a) => a.label);
const acts = (o) => quickActions({ status: "idle", ...o });

test("a session at work, a quiet one and a finished one get no buttons", () => {
  assert.deepEqual(acts({ need: { section: "working", kind: null }, status: "working" }), []);
  assert.deepEqual(acts({ need: { section: "quiet", kind: null } }), []);
  assert.deepEqual(acts({ need: q("review") }), []);
  assert.deepEqual(acts({ need: q("done") }), []);
  assert.deepEqual(acts({ need: { section: "quiet", kind: "done" } }), []);
  assert.deepEqual(acts({ need: q("answer"), status: "working", brief: one("Yes", "No") }), [], "status working wins over its need");
  assert.deepEqual(acts({}), [], "nothing known");
});

test("a question without choices says Answer, then Go to; for the session being looked at, Answer only", () => {
  const r = acts({ need: q("answer"), brief: brief() });
  assert.deepEqual(labels(r), ["Answer", "Go to"]);
  assert.equal(r[0].primary, true);
  assert.deepEqual(labels(acts({ need: q("answer"), brief: null, current: true })), ["Answer"]);
});

test("one question with two short choices offers Choose, each choice as an answer, and Go to", () => {
  const r = acts({ need: q("answer"), brief: one("Yes", "No") });
  assert.deepEqual(labels(r), ["Choose", "Yes", "No", "Go to"]);
  assert.deepEqual(r.filter((x) => x.send).map((x) => [x.send, x.label]), [["Yes", "Yes"], ["No", "No"]]);
  assert.equal(r[0].primary, true);
});

test("no direct answers for four choices, a long label, two questions, a prompt on screen or a blocked session", () => {
  const first = (r) => { assert.equal(r[0].label, "Choose"); assert.equal(r.some((x) => x.send), false); };
  assert.equal(QUICK.options, 3); assert.equal(QUICK.label, 12);
  first(acts({ need: q("answer"), brief: one("A", "B", "C", "D") }));
  first(acts({ need: q("answer"), brief: one("Yes", "x".repeat(13)) }));
  assert.equal(acts({ need: q("answer"), brief: one("Yes", "x".repeat(12)) }).filter((x) => x.send).length, 2, "12 characters still fit");
  first(acts({ need: q("answer"), brief: brief([{ question: "a", options: opts("Yes", "No") }, { question: "b", options: opts("Yes", "No") }]) }));
  first(acts({ need: q("answer"), brief: one("Yes", "No"), live: "question" }));
  first(acts({ need: q("answer"), brief: one("Yes", "No"), status: "blocked" }));
});

test("a request for a go without choices offers Go", () => {
  const r = acts({ need: q("answer"), brief: brief([], { title: "Need your go to deploy" }) });
  assert.deepEqual(labels(r), ["Answer", "Go", "Go to"]);
  assert.equal(r[1].send, "Go");
});

test("an approval is Decide and a blocked session is See why, never a direct answer", () => {
  assert.deepEqual(labels(acts({ need: q("approve"), brief: one("Yes", "No") })), ["Decide", "Go to"]);
  assert.deepEqual(labels(acts({ need: q("blocked"), brief: one("Yes", "No") })), ["See why", "Go to"]);
});

test("a linked page adds Open with its address, before Go to", () => {
  const r = acts({ need: q("answer"), brief: brief([], { artifacts: ["https://claude.ai/artifact/x"] }) });
  assert.deepEqual(labels(r), ["Answer", "Open", "Go to"]);
  assert.equal(r[1].url, "https://claude.ai/artifact/x");
});

test("a plan that waits for a yes offers Open plan and Go to, nothing else", () => {
  assert.deepEqual(labels(acts({ need: q("review"), planReview: true, brief: one("Yes", "No") })), ["Open plan", "Go to"]);
  assert.deepEqual(labels(acts({ need: q("review"), planReview: true, current: true })), ["Open plan"]);
  assert.equal(acts({ need: q("review"), planReview: true })[0].primary, true);
});

// ---- the view ----
const panel = () => {
  const p = Object.create(Panel.prototype);
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }) }, trace() {} });
  p.flashed = [];
  p.flash = (text) => p.flashed.push(text);
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: {}, sharedCalls: {}, agents: [], terminals: [], agentsCalls: 0, terminalsCalls: 0 });
  return p;
};
const cxOf = () => { const cx = { notified: 0, spawn: (f) => f(cx), notify() { cx.notified++; } }; return cx; };

test("the Next steps button focuses the session and opens that tab; Go to only focuses; Open plan opens its plan", () => {
  const p = panel(), cx = cxOf();
  p.quick(cx, { address: "a1" }, { id: "next" });
  assert.deepEqual(globalThis.__stub.runs.at(-1), ["agent.focus", { terminal: "a1" }]);
  assert.equal(globalThis.__stub.shared["next-steps.tab"], "next");
  globalThis.__stub.shared = {};
  p.quick(cx, { address: "a2" }, { id: "goto" });
  assert.deepEqual(globalThis.__stub.runs.at(-1), ["agent.focus", { terminal: "a2" }]);
  assert.equal(globalThis.__stub.shared["next-steps.tab"], undefined, "the tab is left alone");
  const opened = []; p.openPlan = (x) => opened.push(x);
  p.quick(cx, { address: "a3" }, { id: "plan" });
  assert.deepEqual(opened, ["a3"]);
});

test("an answer button sends once it has been up a moment; not when it just appeared, nor while a send runs", () => {
  const p = panel(), cx = cxOf(), sent = [];
  p.send = async (_cx, a, text) => { sent.push([a.address, text]); };
  const a = { address: "a1" }, act = { id: "send-0", label: "Yes", send: "Yes" };
  p.quickSeen = new Map([["a1", { key: "k", at: Date.now() - 2000 }]]);
  p.quick(cx, a, act);
  assert.deepEqual(sent, [["a1", "Yes"]]);
  p.quickSeen = new Map([["a1", { key: "k", at: Date.now() }]]);
  p.quick(cx, a, act);
  assert.equal(sent.length, 1, "just appeared: not sent");
  assert.match(p.flashed.at(-1), /only just appeared/);
  p.quickSeen = new Map([["a1", { key: "k", at: Date.now() - 2000 }]]);
  p.busy = true; p.flashed = [];
  p.quick(cx, a, act);
  assert.equal(sent.length, 1, "busy: not sent");
  assert.equal(p.flashed.length, 1, "and it says so");
});

const T = new Proxy({}, { get: () => "#000000" });

test("the row remembers when its buttons came up, keeps that while the record is the same, and restarts for a new one", async () => {
  const p = panel();
  const a = { address: "a1", status: "idle" };
  p.recs.set("a1", { at: 1, reply: "hi" });
  p.declared.set("a1", { kind: "answer", text: "Pick", at: 5, source: "agent" });
  const need = q("answer");
  p.snapshot = { at: Date.now() };
  assert.ok(p.quickRow(T, a, need, false));
  const t1 = p.quickSeen.get("a1").at;
  await new Promise((r) => setTimeout(r, 15));
  p.quickRow(T, a, need, false);
  assert.equal(p.quickSeen.get("a1").at, t1, "same record: same time");
  p.recs.set("a1", { at: 2, reply: "hi" });
  p.quickRow(T, a, need, false);
  assert.ok(p.quickSeen.get("a1").at > t1, "a new record: a new time");
  assert.equal(p.quickRow(T, { address: "a1", status: "working" }, need, false), null, "at work: no row");
});


// ---- the recommended option ----
const rq = (...o) => ({ question: "Which way?", options: o });
const ro = (label, recommended = false) => ({ label, detail: "", recommended });
const LONGS = ["Ship it behind a flag and watch the numbers for a week", "Ship it to everybody now and fix what breaks afterwards", "Do not ship it; write the design down first"];
const rec = (o) => recommendedOf({ need: q("answer"), status: "idle", ...o });
const pend = (...questions) => ({ type: "question", questions, at: 1 });
const pq = (...options) => ({ question: "Which?", multi: false, options });
const po = (label, recommended = false) => ({ label, detail: "", recommended });

test("a recommended choice in the brief is offered to be sent as it is, when it is the one question with at least two choices", () => {
  const c = LONGS.map((l, i) => ro(l, i === 1));
  assert.deepEqual(rec({ brief: brief([rq(...c)]) }), { label: LONGS[1], send: LONGS[1] });
  assert.equal(rec({ brief: brief([rq(...LONGS.map((l) => ro(l)))]) }), null, "none marked");
  assert.equal(rec({ brief: brief([rq(...c), rq(...c)]) }), null, "two questions");
  assert.equal(rec({ brief: brief([rq(ro(LONGS[0], true))]) }), null, "one choice only");
  assert.deepEqual(rec({ brief: brief([rq(ro("A"), ro("B", true), ro("C", true))]) }), { label: "B", send: "B" }, "two marked: the first");
  assert.equal(rec({ brief: null }), null);
});

test("a recommended row of a question on the screen is pressed by its digit, with its label as the screen shows it", () => {
  const st = { status: "blocked", live: "question" };
  const p1 = pend(pq(po("Local plan"), po("Shared plan (Recommended)", true), po("Skip")));
  assert.deepEqual(rec({ ...st, pending: p1 }), { label: "Shared plan", press: { n: 2, label: "Shared plan (Recommended)" } });
  assert.deepEqual(rec({ status: "blocked", pending: p1 }), { label: "Shared plan", press: { n: 2, label: "Shared plan (Recommended)" } }, "blocked alone is enough");
  assert.equal(rec({ ...st, pending: pend({ ...pq(po("A"), po("B (Recommended)", true)), multi: true }) }), null, "multi-select");
  assert.equal(rec({ ...st, pending: pend(pq(po("A"), po("B", true)), pq(po("A"), po("B", true))) }), null, "two questions");
  assert.equal(rec({ ...st, pending: null }), null, "no record of the prompt");
  assert.equal(rec({ ...st, pending: { type: "permission", tool: "Bash" } }), null, "a permission");
  assert.equal(rec({ ...st, pending: { ...p1, type: "permission" } }), null, "a record that is not a question is never read as one, whatever it carries");
  assert.equal(rec({ ...st, pending: pend(pq(po("A"), po("B"))) }), null, "none marked");
  assert.equal(rec({ ...st, pending: p1, brief: brief([rq(ro("X"), ro("Y", true))]) }).press.n, 2, "the screen wins over the brief");
});

test("nothing is recommended for a session at work, a plan that waits for a yes, an approval, a block, a review or a quiet one", () => {
  const b = brief([rq(ro("A"), ro("B", true))]);
  assert.equal(rec({ brief: b, status: "working" }), null);
  assert.equal(rec({ brief: b, planReview: true, need: q("review") }), null);
  assert.equal(rec({ brief: b, planReview: true }), null, "a plan waits for a yes: its brief's choices are not what is asked now, even when the need says answer");
  for (const kind of ["approve", "blocked", "review", "done"]) assert.equal(rec({ brief: b, need: q(kind) }), null, kind);
  assert.equal(rec({ brief: b, need: { section: "quiet", kind: null } }), null);
  assert.equal(rec({ brief: b, need: { section: "working", kind: null } }), null);
  assert.ok(rec({ brief: b }), "and with the right need it is there");
});

test("with a recommendation the first button is not the main one; without it is", () => {
  const b = one("Yes", "No");
  assert.equal(acts({ need: q("answer"), brief: b })[0].primary, true);
  const r = acts({ need: q("answer"), brief: b, recommended: { label: "Yes", send: "Yes" } });
  assert.equal(r[0].primary, false);
  assert.deepEqual(labels(r), ["Choose", "Yes", "No", "Go to"], "nothing added to the list");
});

test("a recommended press goes through the same two guards, and an item with neither send nor press does nothing", () => {
  const p = panel(), cx = cxOf(), pressed = [], sent = [];
  p.press = async (_cx, a, o) => { pressed.push([a.address, o]); };
  p.send = async (_cx, a, t) => { sent.push(t); };
  const a = { address: "a1" }, act = { id: "rec", label: "B", press: { n: 2, label: "B (Recommended)" } };
  p.quickSeen = new Map([["a1", { key: "k", at: Date.now() }]]);
  p.quick(cx, a, act);
  assert.equal(pressed.length, 0); assert.match(p.flashed.at(-1), /only just appeared/);
  p.quickSeen = new Map([["a1", { key: "k", at: Date.now() - 2000 }]]);
  p.busy = true; p.quick(cx, a, act);
  assert.equal(pressed.length, 0, "busy");
  p.busy = false; p.quick(cx, a, act);
  assert.deepEqual(pressed, [["a1", { n: 2, label: "B (Recommended)" }]]);
  assert.equal(sent.length, 0);
  p.quick(cx, a, { id: "rec", label: "x" });
  assert.equal(pressed.length, 1); assert.equal(sent.length, 0);
});

test("the row's key changes with the recommended choice, so its buttons count as new", () => {
  const p = panel();
  const a = { address: "a1", status: "idle" };
  const mk = (r, at = 1) => ({ at, agent: { kind: "answer", title: "T", summary: [], questions: [rq(ro("A"), ro("B", r === "B"), ro("C", r === "C"))], replies: [], commands: [], at } });
  p.declared.set("a1", { kind: "answer", text: "Pick", at: 5, source: "agent" });
  p.snapshot = { at: Date.now() };
  p.recs.set("a1", mk("B"));
  p.quickRow(T, a, q("answer"), false);
  const t1 = p.quickSeen.get("a1").at;
  await_(15);
  p.recs.set("a1", mk("B"));
  p.quickRow(T, a, q("answer"), false);
  assert.equal(p.quickSeen.get("a1").at, t1, "same recommendation, same time");
  p.recs.set("a1", mk("C"));
  p.quickRow(T, a, q("answer"), false);
  assert.ok(p.quickSeen.get("a1").at > t1, "another recommended choice: a new time");
});

test("a quiet session with an open plan gets Go (primary, sends Go) and Go to; the one looked at gets Go only", () => {
  const quiet = { section: "quiet", kind: null };
  const r = acts({ need: quiet, planOpen: true });
  assert.deepEqual(labels(r), ["Go", "Go to"]);
  assert.equal(r[0].primary, true); assert.equal(r[0].send, "Go"); assert.equal(r[0].id, "go");
  assert.deepEqual(labels(acts({ need: quiet, planOpen: true, current: true })), ["Go"]);
});

test("no Go when its plan is finished or it has none, it is at work, it declared waiting, or a prompt is on its screen", () => {
  const quiet = { section: "quiet", kind: null };
  assert.deepEqual(acts({ need: quiet, planOpen: false }), [], "finished plan or none");
  assert.deepEqual(acts({ need: quiet }), [], "planOpen left out");
  assert.deepEqual(acts({ need: { section: "working", kind: null }, status: "working", planOpen: true }), [], "at work");
  assert.deepEqual(acts({ need: { section: "working", kind: "waiting" }, planOpen: true }), [], "declared waiting on a job");
  assert.deepEqual(acts({ need: quiet, status: "blocked", planOpen: true }), [], "a prompt is on its screen");
});

test("a session that stopped without a word and has not been looked at also gets Go", () => {
  assert.deepEqual(labels(acts({ need: q("review"), planOpen: true })), ["Go", "Go to"]);
  assert.deepEqual(labels(acts({ need: q("review"), planOpen: false })), []);
});

test("a session that asks a question keeps its own buttons, with no second Go", () => {
  assert.deepEqual(labels(acts({ need: q("answer"), brief: brief(), planOpen: true })), ["Answer", "Go to"]);
  const r = acts({ need: q("answer"), brief: brief([], { title: "Need your go to deploy" }), planOpen: true });
  assert.deepEqual(labels(r), ["Answer", "Go", "Go to"]);
  assert.equal(r.filter((x) => x.id === "go").length, 1);
  assert.deepEqual(labels(acts({ need: q("approve"), brief: brief(), planOpen: true })), ["Decide", "Go to"]);
});

function await_(ms) { const end = Date.now() + ms; while (Date.now() < end); }

const ag = (address, status, since = 1000) => ({ address, status, since });
const say = (p, address, kind) => p.declared.set(statusKey(address), { kind, text: kind, at: 1500, source: "agent" });

test("the card works out its buttons from the session's own brief, its status and what it declared", () => {
  const p = panel();
  // which buttons a row holds is the end of the key it remembers them by
  const ids = (a, current = false) => { p.snapshot = { at: Date.now() }; return p.quickRow(T, a, p.need(a), current) ? p.quickSeen.get(a.address).key.split("|").pop() : null; };
  const brief = (o) => ({ at: 1, agent: { kind: "answer", title: "Ship it?", summary: [], questions: [], replies: [], commands: [], at: 1, ...o } });
  globalThis.__stub.terminals = [{ address: "yn" }, { address: "go" }, { address: "pl" }, { address: "bl", report: { kind: "question", msg: "answer: Ship it?" } }, { address: "wk" }];
  p.recs.set("yn", brief({ questions: [{ question: "Ship it?", options: [{ label: "Yes", detail: "" }, { label: "No", detail: "" }] }] }));
  say(p, "yn", "answer");
  assert.equal(ids({ address: "yn", status: "idle" }), "next,send-0,send-1,goto");
  assert.equal(ids({ address: "yn", status: "idle" }, true), "next,send-0,send-1", "the session being looked at: no Go to");
  p.recs.set("go", brief({ title: "Need your go to deploy" }));
  say(p, "go", "answer");
  assert.equal(ids({ address: "go", status: "idle" }), "next,go,goto");
  p.recs.set("pl", brief({}));
  p.declared.set("pl", { kind: "review", text: "Review the plan", at: 1500, source: "plan-review" });
  assert.equal(ids({ address: "pl", status: "idle" }), "plan,goto");
  p.recs.set("bl", brief({ questions: [{ question: "Ship it?", options: [{ label: "Yes", detail: "" }, { label: "No", detail: "" }] }] }));
  assert.equal(ids({ address: "bl", status: "blocked" }), "next,goto", "a prompt is on its screen: the choices are pressed there, not sent as text");
  p.recs.set("wk", brief({ questions: [{ question: "Ship it?", options: [{ label: "Yes", detail: "" }, { label: "No", detail: "" }] }] }));
  say(p, "wk", "answer");
  assert.equal(ids({ address: "wk", status: "working" }), null, "at work again: no buttons");
});

// ---- whole draws ----
const whole = () => {
  const p = panel();
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {},
    scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, drawn: [], rows: null });
  p.look = () => T;
  p.rowsBuilt = []; p.buttons = [];
  const qr = p.quickRow;
  p.quickRow = function (t, a, need, current) { const r = qr.call(this, t, a, need, current); p.rowsBuilt.push(`${a.address}:${r ? "row" : "none"}`); return r; };
  const button = p.button;
  p.button = function (t, id, ...rest) { p.buttons.push(id); return button.call(this, t, id, ...rest); };
  return p;
};
const drawTab = (p, tab, shown = null) => {
  globalThis.__stub.shared["next-steps.tab"] = tab;
  p.shown = () => shown;
  p.rowsBuilt = []; p.buttons = [];
  p.snapshot = { at: Date.now() };
  p.draw({});
};

test("on Progress only the session that stopped to ask gets a row; Complete and Review build none", () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("w", "working"), ag("q", "idle"), ag("r", "idle"), ag("dn", "done"), ag("pa", "idle")], terminals: ["w", "q", "r", "dn", "pa"].map((address) => ({ address })) });
  say(p, "q", "answer"); say(p, "r", "review"); say(p, "dn", "done"); say(p, "pa", "answer");
  globalThis.__stub.shared["next-steps.later"] = { pa: { at: 2000, status: "idle" } };
  drawTab(p, "progress");
  assert.deepEqual(p.rowsBuilt, ["w:none", "q:row"]);
  drawTab(p, "complete");
  assert.deepEqual(p.rowsBuilt, [], "a finished run that said done gets none");
  drawTab(p, "review");
  assert.deepEqual(p.rowsBuilt, [], "a review and a question put aside get none either");
});

test("the row is put into its card, under the bar, on a closed card and on an open one", () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("w", "working"), ag("q", "idle")], terminals: ["w", "q"].map((address) => ({ address })) });
  say(p, "q", "answer");
  const ROW = { the: "quick row" }; // what quickRow gives back; the stand-in keeps everything put into an element
  const real = p.quickRow;
  p.quickRow = function (t, a, need, current) { return real.call(this, t, a, need, current) ? ROW : null; };
  for (const open of [false, true]) {
    if (open) p.opened.add("q");
    globalThis.__stub.kids = [];
    drawTab(p, "progress");
    assert.equal(globalThis.__stub.kids.filter((x) => x === ROW).length, 1, open ? "open card" : "closed card");
  }
  globalThis.__stub.kids = [];
  drawTab(p, "complete");
  assert.equal(globalThis.__stub.kids.includes(ROW), false);
});

test("an open card that stopped to ask has no big Go to this session button; one without a question keeps it", () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("q", "idle"), ag("i", "idle")], terminals: ["q", "i"].map((address) => ({ address })) });
  say(p, "q", "answer");
  p.opened.add("q"); p.opened.add("i");
  drawTab(p, "progress");
  assert.deepEqual(p.buttons.filter((x) => x.startsWith("ns-goto-")), ["ns-goto-i"]);
});

// ---- send() ----
const sender = (shownAddress) => {
  const p = panel();
  const cleared = [];
  Object.assign(p, { busy: false, picks: { 0: "A" }, clearOwn: () => cleared.push(1), shown: () => ({ address: shownAddress }), trace() {}, flash() {}, shownAt: 0 });
  return { p, cleared };
};

test("sending to another session keeps the picked cards and typed answers of the one shown; sending to the shown one clears them", async () => {
  let { p, cleared } = sender("shown");
  assert.equal(await p.send(cxOf(), { address: "other", status: "idle" }, "Yes"), true);
  const call = globalThis.__stub.execs.find((e) => e[1].includes("send"));
  assert.ok(call && call[1].includes("other") && call[1].includes("Yes"), "it did send to the other session");
  assert.deepEqual(p.picks, { 0: "A" });
  assert.equal(cleared.length, 0);
  ({ p, cleared } = sender("shown"));
  assert.equal(await p.send(cxOf(), { address: "shown", status: "idle" }, "Yes"), true);
  assert.deepEqual(p.picks, {});
  assert.equal(cleared.length, 1);
});

test("drawing twelve waiting cards twice reads no last message again the second time", () => {
  const p = whole();
  const LONG = Array.from({ length: 200 }, (_x, i) => `Line ${i}: text\n- point ${i}`).join("\n");
  const n = 12;
  const list = Array.from({ length: n }, (_x, i) => `t${i}`);
  Object.assign(globalThis.__stub, { agents: list.map((x, i) => ag(x, "idle", 1000 + i)), terminals: list.map((address) => ({ address })) });
  let reads = 0;
  for (const x of list) {
    p.recs.set(x, { get reply() { reads++; return LONG; }, at: 1, turn: "x", parsed: { title: "T", summary: ["s"], questions: [], replies: [] } });
    say(p, x, "answer");
  }
  drawTab(p, "progress");
  assert.equal(p.rowsBuilt.filter((x) => x.endsWith(":row")).length, n, "every one of them got a row");
  const first = reads;
  drawTab(p, "progress");
  assert.equal(reads, first, `the second draw read messages ${reads - first} more times`);
});

const recBrief = (rc) => ({ at: 1, agent: { kind: "answer", title: "Ship it?", summary: [], questions: [rq(...LONGS.map((l, i) => ro(l, i === rc)))], replies: [], commands: [], at: 1 } });

test("the recommended row is drawn for a session whose brief recommends a choice, not for one without, one at work, nor on Complete and Review", () => {
  const p = whole();
  Object.assign(globalThis.__stub, { agents: [ag("w", "working"), ag("q", "idle"), ag("n", "idle"), ag("dn", "done"), ag("pa", "idle")], terminals: ["w", "q", "n", "dn", "pa"].map((address) => ({ address })), clicks: {} });
  for (const x of ["w", "q", "pa"]) { p.recs.set(x, recBrief(1)); say(p, x, "answer"); }
  p.recs.set("n", recBrief(-1)); say(p, "n", "answer");
  say(p, "dn", "done"); p.recs.set("dn", recBrief(1));
  globalThis.__stub.shared["next-steps.later"] = { pa: { at: 2000, status: "idle" } };
  drawTab(p, "progress");
  const ids = () => Object.keys(globalThis.__stub.clicks).filter((k) => k.startsWith("ns-quick-rec-"));
  assert.deepEqual(ids(), ["ns-quick-rec-q"]);
  assert.equal(typeof globalThis.__stub.clicks["ns-quick-next-n"], "function", "n, with no recommendation, keeps its ordinary buttons");
  globalThis.__stub.clicks = {}; drawTab(p, "complete"); assert.deepEqual(ids(), []);
  globalThis.__stub.clicks = {}; drawTab(p, "review"); assert.deepEqual(ids(), []);
});

test("drawing twelve waiting cards that carry a recommendation twice reads no last message again the second time", () => {
  const p = whole();
  const LONG = Array.from({ length: 200 }, (_x, i) => `Line ${i}: text\n- point ${i}`).join("\n");
  const list = Array.from({ length: 12 }, (_x, i) => `t${i}`);
  Object.assign(globalThis.__stub, { agents: list.map((x, i) => ag(x, "idle", 1000 + i)), terminals: list.map((address) => ({ address })) });
  let reads = 0;
  for (const x of list) {
    p.recs.set(x, { get reply() { reads++; return LONG; }, at: 1, turn: "x", parsed: { title: "T", summary: ["s"], questions: [rq(...LONGS.map((l, i) => ro(l, i === 1)))], replies: [] } });
    say(p, x, "answer");
  }
  drawTab(p, "progress");
  assert.equal(Object.keys(globalThis.__stub.clicks).filter((k) => k.startsWith("ns-quick-rec-")).length, 12, "every card got the recommended row");
  const first = reads;
  drawTab(p, "progress");
  assert.equal(reads, first, `the second draw read messages ${reads - first} more times`);
});

// which cards a draw of one tab made: "address:shelf"
const cardsOf = (p, tab) => { const got = []; const sc = p.sessionCard; p.sessionCard = function (t, a, cur, shelf) { got.push(`${a.address}:${shelf}`); return sc.call(this, t, a, cur, shelf); }; drawTab(p, tab); p.sessionCard = sc; return got; };
const stopped = (p, address, status, steps) => {
  Object.assign(globalThis.__stub, { agents: [ag(address, status)], terminals: [{ address }] });
  p.recs.set(`${statusKey(address)}.plan`, { rows: [{ title: "r", steps: steps.map((st, i) => ({ title: `s${i}`, st })) }] });
};

test("a session with status done or idle, nothing declared and an open step is on Progress with Go; a finished plan puts it on Complete with no Go", () => {
  for (const status of ["done", "idle"]) {
    const p = whole();
    stopped(p, "s", status, ["work", "todo"]);
    assert.deepEqual(cardsOf(p, "progress"), ["s:progress"], `${status}: on Progress`);
    assert.deepEqual(p.rowsBuilt, ["s:row"]);
    assert.equal(p.quickSeen.get("s").key.split("|").pop(), "go,goto", `${status}: its buttons`);
    assert.deepEqual(cardsOf(p, "review"), [], `${status}: not under Review`);
  }
  const p = whole();
  stopped(p, "s", "done", ["done", "done"]);
  assert.deepEqual(cardsOf(p, "progress"), [], "not on Progress");
  assert.deepEqual(p.rowsBuilt, []);
  assert.deepEqual(cardsOf(p, "complete"), ["s:complete"], "on Complete");
  assert.deepEqual(p.rowsBuilt, []);
  assert.equal(p.quickSeen?.get("s"), undefined, "no Go");
});

test("a session that declared review is under Review and gets no quick row", () => {
  const p = whole();
  stopped(p, "s", "done", ["done", "todo"]);
  say(p, "s", "review");
  assert.deepEqual(cardsOf(p, "progress"), [], "not on Progress");
  assert.deepEqual(p.rowsBuilt, []);
  assert.deepEqual(cardsOf(p, "review"), ["s:review"], "on Review");
  assert.deepEqual(p.rowsBuilt, []);
});

test("the row itself offers no Go for a plan with every step done, whatever list its card is on", () => {
  const p = panel();
  const steps = (...sts) => ({ summary: "A job", at: 1, rows: [{ title: "r", steps: sts.map((st) => ({ title: "s", st })) }] });
  const quiet = { section: "quiet", kind: null };
  const ids = (address) => { p.snapshot = { at: Date.now() }; return p.quickRow(T, { address, status: "idle" }, quiet, false) ? p.quickSeen.get(address).key.split("|").pop() : null; };
  p.recs.set("fin.plan", steps("done", "done"));
  p.recs.set("open.plan", steps("done", "todo"));
  p.recs.set("empty.plan", { summary: "A job", at: 1, rows: [] });
  assert.equal(ids("fin"), null, "every step done: nothing to carry on with");
  assert.equal(ids("open"), "go,goto");
  assert.equal(ids("empty"), null, "a plan without steps");
  assert.equal(ids("none"), null, "no plan at all");
});
