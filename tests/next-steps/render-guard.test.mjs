// The Next steps panel never leaves Herdr's failure banner up: a thrown error becomes an in-panel notice, and a
// render cut short is noticed by the tick and drawn again. Runs the mod's real main.js on stand-in UI modules.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const make = () => { const p = Object.create(Panel.prototype); p.tab = () => "progress"; return p; };
const cx = () => { const c = { notified: 0, notify() { c.notified++; } }; return c; };

test("a draw that throws gives the in-panel notice, not an exception", () => {
  const p = make();
  p.draw = () => { throw new Error("expected a number, got nil\nat somewhere"); };
  const el = p.render(cx());
  assert.ok(el, "render returned something to show");
  assert.equal(p.fail.text, "expected a number, got nil");
  assert.equal(p.fail.closed, false);
  assert.equal(p.drawing, 0, "the render counts as finished");
  p.fail.closed = true;
  p.render(cx());
  assert.equal(p.fail.closed, true, "closed stays closed while the same error repeats");
  p.draw = () => "fine";
  assert.equal(p.render(cx()), "fine");
  assert.equal(p.fail, null, "a good draw clears the notice");
});

test("a render cut short is drawn again by the tick and logged", () => {
  const p = make(), c = cx();
  p.drawing = Date.now() - 950; // render started and never finished
  globalThis.__stub.execs.length = 0;
  p.heal(c, 1);
  assert.equal(c.notified, 1, "asked for a redraw");
  assert.equal(p.drawing, 0);
  assert.equal(globalThis.__stub.execs.length, 1);
  assert.match(globalThis.__stub.execs[0][1][3], /render cut short, noticed after \d+ ms, 1 in a row, tab progress/);
  assert.match(globalThis.__stub.execs[0][1][4], /next-steps-render\.log$/);
});

test("no redraw for a render in progress or none; a panel cut over and over is retried only every tenth tick", () => {
  const p = make(), c = cx();
  p.heal(c, 1);
  p.drawing = Date.now() - 50;
  p.heal(c, 2);
  assert.equal(c.notified, 0);
  p.cuts = 5;
  p.drawing = Date.now() - 2000;
  p.heal(c, 3);
  assert.equal(c.notified, 0, "sixth in a row waits");
  p.heal(c, 10);
  assert.equal(c.notified, 1, "and is retried on a tenth tick");
});

// ---- the person's own answer to a question (the boxes under the cards) ----------------------------------

const boxes = () => Array.from({ length: 9 }, () => { const b = { v: "", blurred: 0, value: () => b.v, set_value(x) { b.v = x; }, blur() { b.blurred++; }, focused: 0, focus() { b.focused++; } }; return b; });
const withOwn = (questions) => {
  const p = make();
  Object.assign(p, { custom: {}, customFocus: null, customInputs: boxes(), picks: {}, asked: questions, sent: [], notes: [] });
  p.shown = () => ({ address: "t1", status: "idle" });
  p.send = async (_cx, _a, text) => { p.sent.push(text); return true; };
  p.flash = (text) => p.notes.push(text);
  return p;
};

test("own answer, one question: Enter sends the typed text", async () => {
  const p = withOwn([{ question: "Which size?", options: [] }]);
  p.custom[0] = "  Medium, but wide ";
  await p.submitOwn(cx(), 0);
  assert.deepEqual(p.sent, ["Medium, but wide"]);
  p.custom = {};
  await p.submitOwn(cx(), 0);
  assert.equal(p.sent.length, 1, "an empty box sends nothing");
});

test("own answer, several questions: Enter keeps it and moves to the open question; with all answered, Enter sends them all", async () => {
  const p = withOwn([{ question: "A?", options: [] }, { question: "B?", options: [] }]);
  p.custom[1] = "my own B";
  await p.submitOwn(cx(), 1);
  assert.deepEqual(p.sent, [], "question 1 is still open: nothing goes yet");
  assert.match(p.notes[0], /1 of 2 answered\. Answer question 1, then Enter sends them all/);
  assert.equal(p.customInputs[1].blurred, 1);
  assert.equal(p.customInputs[0].focused, 1, "the cursor went to the open question's box");
  p.picks[0] = "Card A";
  await p.submitOwn(cx(), 1);
  assert.deepEqual(p.sent, ["A? Card A\nB? my own B"]);
  // Both typed: Enter in the last one sends both.
  const p2 = withOwn([{ question: "A?", options: [] }, { question: "B?", options: [] }]);
  p2.custom[0] = "own A";
  await p2.submitOwn(cx(), 0);
  assert.deepEqual(p2.sent, []);
  p2.custom[1] = "own B";
  await p2.submitOwn(cx(), 1);
  assert.equal(p2.sent.length, 1);
  assert.match(p2.sent[0], /own A[\s\S]*own B/);
});

test("the bottom box gives way while an own-answer box is in use, and comes back when they are cleared", () => {
  const p = withOwn([{ question: "A?", options: [] }]);
  assert.equal(p.ownActive(), false);
  p.customFocus = 0;
  assert.equal(p.ownActive(), true, "clicked");
  p.customFocus = null;
  p.custom[0] = "text";
  p.customInputs[0].v = "text";
  assert.equal(p.ownActive(), true, "holding text");
  p.clearOwn();
  assert.equal(p.ownActive(), false);
  assert.equal(p.customInputs[0].v, "");
});
