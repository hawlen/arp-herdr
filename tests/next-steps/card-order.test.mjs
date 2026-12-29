// The Next steps card in three parts (the owner, 2026-12-11): the agent's line, "Where things stand", then what is
// asked with its choices right under it. Runs the mod's real agent(), context() and brief() on stand-in UI modules.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");

const T = new Proxy({}, { get: () => "#000000" });
const boxes = () => Array.from({ length: 9 }, () => { const b = { v: "", value: () => b.v, set_value(x) { b.v = x; }, blur() {}, focus() {} }; return b; });
const panel = (rec, declared = null) => {
  const p = Object.create(Panel.prototype);
  Object.assign(p, { recs: new Map([["t1", rec]]), declared: new Map(declared ? [["t1", declared]] : []), dialog: null, arts: {}, full: new Set(), suggesting: null,
    custom: {}, customFocus: null, customFor: "", customInputs: boxes(), picks: {}, cards: [], busy: false, shownAt: 0, sizes: { ctx: 0, ask: 0, room: 0 }, topAt: 0, place: false, calls: [], labels: [] });
  p.report = () => null;
  return p;
};
const spy = (p) => {
  p.context = (_t, b) => { p.calls.push(`context ${b.summary.length}`); return "CTX"; };
  p.brief = (_t, _a, b) => { p.calls.push(`brief ${b.questions.length} ${b.replies.length}`); return "BRIEF"; };
  return p;
};
const brief = (o) => ({ agent: { kind: "answer", title: "Pick one", summary: [], questions: [], replies: [], commands: [], at: 1, ...o }, at: 1 });
const ASKS = { kind: "answer", text: "Pick one", at: 1, source: "agent" };
const Q = [{ question: "Which?", options: [{ label: "Alpha", detail: "", recommended: false }, { label: "Beta", detail: "", recommended: false }] }];
const A = { address: "t1", status: "done" };

test("points and a question: where things stand is its own part, the ask holds the question", () => {
  const p = spy(panel(brief({ summary: ["one", "two"], questions: Q }), ASKS));
  const r = p.agent(T, A);
  assert.equal(r.ctx, "CTX", "where things stand comes back apart from the ask");
  assert.ok(r.head, "the agent's line comes back apart, to stay in place");
  assert.ok(r.el, "the ask");
  assert.deepEqual(p.calls, ["context 2", "brief 1 0"]);
});

test("points only: no question block is drawn; a question only: nothing above the ask", () => {
  const p = spy(panel(brief({ summary: ["one"] }), ASKS));
  assert.equal(p.agent(T, A).ctx, "CTX");
  assert.deepEqual(p.calls, ["context 1"]);
  const q = spy(panel(brief({ questions: Q, replies: ["Go on"] }), ASKS));
  assert.equal(q.agent(T, A).ctx, null);
  assert.deepEqual(q.calls, ["brief 1 1"]);
});

test("a working agent and a prompt on screen have nothing above the ask", () => {
  const w = spy(panel(brief({ summary: ["one"], questions: Q }), ASKS));
  w.live = () => null;
  const r = w.agent(T, { address: "t1", status: "working" });
  assert.equal(r.ctx, null);
  assert.ok(r.head && r.el);
  assert.deepEqual(w.calls, []);
  const b = spy(panel(brief({ summary: ["one"], questions: Q }), ASKS));
  b.report = () => ({ kind: "question", msg: "answer: Which?" });
  b.prompt = () => "PROMPT";
  const live = b.agent(T, { address: "t1", status: "blocked" });
  assert.equal(live.ctx, null);
  assert.ok(live.head && live.el);
  assert.deepEqual(b.calls, []);
});

test("the heading \"Where things stand\" is drawn by context(), never inside the question block", () => {
  const p = panel(brief({}), ASKS);
  p.label = (_t, text) => { p.labels.push(text); return "LABEL"; };
  p.context(T, { summary: ["one", "two"] });
  assert.deepEqual(p.labels, ["Where things stand"]);
  p.labels = [];
  p.brief(T, A, { summary: ["one", "two"], questions: Q, replies: ["Go on"] }, { at: 1 }, { section: "queue", kind: "answer" });
  assert.deepEqual(p.labels, ["Question", "You could answer"]);
});

test("a measured height places the panel again right after another card came up; later it never moves it", () => {
  const p = panel(brief({}), ASKS);
  const cx = { n: 0, notify() { this.n++; } };
  p.topAt = Date.now();
  p.measured(cx, "ctx", { height: 140 });
  assert.equal(p.place, true, "the card just came up: its real height may still move it");
  assert.equal(cx.n, 1);
  assert.ok(p.sizes.ctx > 0);
  p.place = false;
  p.measured(cx, "ctx", { height: 140 });
  assert.equal(cx.n, 1, "the same height again: nothing to do");
  p.topAt = Date.now() - 60000;
  p.measured(cx, "ask", { height: 900 });
  assert.equal(p.place, false, "a full message opened a minute later never moves what you look at");
});

test("a height change costs a draw only when it changes how the card is laid out", () => {
  const cx = { n: 0, notify() { this.n++; } };
  // The Progress tab, or a card with nothing above the ask: heights change nothing, so no draw.
  const plain = panel(brief({}), ASKS);
  Object.assign(plain, { topAt: Date.now() - 60000, hasCtx: false, opens: "top" });
  plain.measured(cx, "room", { height: 500 });
  plain.measured(cx, "ask", { height: 2000 });
  plain.measured(cx, "room", { height: 480 });
  assert.equal(cx.n, 0, "three height changes, no draw");
  // A card with "Where things stand": a draw when the new height moves it between fitting and not fitting.
  const card = panel(brief({}), ASKS);
  Object.assign(card, { topAt: Date.now() - 60000, hasCtx: true, opens: "top", sizes: { ctx: 100, ask: 100, room: 600 } });
  card.measured(cx, "ask", { height: 120 });
  assert.equal(cx.n, 0, "still fits: nothing to draw again");
  card.measured(cx, "ask", { height: 900 });
  assert.equal(cx.n, 1, "no longer fits: the spacer has to come, one draw");
});

test("a draw cut short while another card was being placed is placed again; a later cut never moves the panel", () => {
  const cx = { n: 0, notify() { this.n++; } };
  const p = panel(brief({}), ASKS);
  p.tab = () => "next";
  p.drawing = Date.now() - 950; // the draw that never finished
  p.topAt = p.drawing - 100; // another card had come up just before it
  p.heal(cx, 1);
  assert.equal(p.place, true, "the redraw puts the card where it opens");
  assert.ok(Date.now() - p.topAt < 200, "and its heights get their time again");
  const q = panel(brief({}), ASKS);
  q.tab = () => "next";
  q.drawing = Date.now() - 950;
  q.topAt = q.drawing - 60000; // the card has been on screen for a minute
  q.heal(cx, 1);
  assert.equal(q.place, false);
});
