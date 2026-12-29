// Clicking the numbered cards of a question, on the mod's real brief(): what a click sends, and when.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");

const T = new Proxy({}, { get: () => "#000000" });
const boxes = () => Array.from({ length: 9 }, () => { const b = { v: "", value: () => b.v, set_value(x) { b.v = x; }, blur() {}, focus() {} }; return b; });
const panel = () => {
  const p = Object.create(Panel.prototype);
  Object.assign(p, { custom: {}, customFocus: null, customFor: "", customInputs: boxes(), picks: {}, cards: [], busy: false, shownAt: 0, sent: [], notes: [] });
  p.send = async (_cx, _a, text) => { p.sent.push(text); p.picks = {}; p.clearOwn(); return true; };
  p.flash = (text) => p.notes.push(text);
  return p;
};
const cx = () => ({ notify() {}, spawn(fn) { return fn(this); }, timer: { after() {} } });
const A = { address: "t1", status: "done" };
const NEED = { section: "queue", kind: "answer" };
const opts = (...l) => l.map((label) => ({ label, detail: "", recommended: false }));
const draw = (p, questions) => { p.cards = []; p.brief(T, A, { summary: [], questions, replies: [] }, { at: 1 }, NEED); return p.cards; };

test("one question: a click on a card sends its label", async () => {
  const p = panel();
  const cards = draw(p, [{ question: "Which?", options: opts("Alpha", "Beta") }]);
  assert.equal(cards.length, 2);
  await cards[1](cx());
  assert.deepEqual(p.sent, ["Beta"]);
});

test("one question, an own answer typed and left: a card click still sends the card", async () => {
  const p = panel();
  const q = [{ question: "Which?", options: opts("Alpha", "Beta") }];
  draw(p, q);
  p.custom[0] = "half a thought";
  p.customFocus = 0;
  await draw(p, q)[0](cx());
  assert.deepEqual(p.sent, ["Alpha"]);
});

test("a click right after the card appeared is not swallowed in silence", async () => {
  const p = panel();
  p.shownAt = Date.now();
  await draw(p, [{ question: "Which?", options: opts("Alpha") }])[0](cx());
  assert.ok(p.sent.length === 1 || p.notes.length === 1, "neither sent nor explained");
});

test("two questions: the click that answers the last open question sends both", async () => {
  const p = panel();
  const q = [{ question: "First?", options: opts("A1", "A2") }, { question: "Second?", options: opts("B1", "B2") }];
  await draw(p, q)[0](cx());
  assert.deepEqual(p.sent, [], "one of two answered: nothing goes yet");
  assert.equal(p.picks[0], "A1");
  await draw(p, q)[3](cx());
  assert.deepEqual(p.sent, ["First? A1\nSecond? B2"]);
});

test("two questions: own text for one, a card for the other: the card click sends both", async () => {
  const p = panel();
  const q = [{ question: "First?", options: opts("A1", "A2") }, { question: "Second?", options: opts("B1", "B2") }];
  draw(p, q);
  p.custom[0] = "my own first";
  await draw(p, q)[2](cx());
  assert.deepEqual(p.sent, ["First? my own first\nSecond? B1"]);
});
