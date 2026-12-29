// BuildGame talk panel (talkview.js), drawn with the stub UI: every choice with its meaning and its exact text, the
// preview before any send, and each click calling the right handler with the right data. Nothing is read or run.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-ui.mjs", import.meta.url);
register("./talk-fixture.mjs", import.meta.url); // registered last, so its "gpui-base" (with a Textarea) wins
const { reset } = await import("./stub-ui.mjs");
const F = await import("./talk-fixture.mjs");
const { sessionsOf, messageFor, bubbleFor } = await import("../../home/mods/story/talk.js");
const V = await import("../../home/mods/story/talkview.js");

const T = new Proxy({}, { get: (_t, k) => (typeof k === "string" ? `#${k}` : undefined) });
const byT = () => Object.fromEntries(sessionsOf(F.input()).map((s) => [s.terminal, s]));

// Every string drawn inside an element, in order; and the element with an id.
function texts(el, out = []) {
  const st = el?.__st;
  if (!st) { if (typeof el === "string") out.push(el); return out; }
  for (const [k, ...args] of st.calls) {
    if (k === "child") texts(args[0], out);
    else if (k === "children") for (const c of args[0] ?? []) texts(c, out);
  }
  return out;
}
function find(el, id) {
  const st = el?.__st;
  if (!st) return null;
  if (st.id === id) return el;
  for (const [k, ...args] of st.calls) {
    const kids = k === "child" ? [args[0]] : k === "children" ? args[0] ?? [] : [];
    for (const c of kids) { const f = find(c, id); if (f) return f; }
  }
  return null;
}
function spy() {
  const got = [];
  const h = {};
  for (const n of ["onOpen", "onChoice", "onReply", "onSend", "onGoto", "onClose"]) h[n] = (d) => got.push([n, d]);
  return { h, got };
}
// Draws with the stub's guard on: agents(), readTextFile() and exec() throw if called.
function draw(fn) {
  reset({ guard: true });
  const el = fn();
  assert.deepEqual(globalThis.__story.runs, []);
  assert.equal(globalThis.__story.execs, 0);
  assert.equal(globalThis.__story.reads, 0);
  return el;
}
const click = (id) => { const f = globalThis.__story.clicks[id]; assert.ok(f, `no click on ${id}`); f(null, { stop_propagation() {}, notify() {} }); };

test("the panel draws every choice with what it means and the exact text it types", () => {
  const s = byT().t1;
  const el = draw(() => V.talkPanel(T, s, { text: "" }, spy().h));
  const all = texts(el).join("\n");
  for (const c of s.question.choices) {
    const box = find(el, `talk-choice-${c.n}`);
    assert.ok(box, `choice ${c.n} drawn`);
    const words = texts(box);
    assert.ok(words.includes(c.label) && words.includes(c.means), words.join(" | "));
    assert.ok(words.includes(`Types: ${c.label} (then Enter)`), words.join(" | "));
  }
  assert.ok(all.includes("Which crate should the gizmo use?"));
  assert.ok(all.includes("The widget parser is finished") && all.includes("make gizmo"));
  assert.ok(all.includes("orchard / apples"));
  assert.ok(all.includes("RECOMMENDED"));
  assert.ok(find(el, "talk-reply-0") && find(el, "talk-reply-1"));
  assert.ok(find(el, "talk-goto") && find(el, "talk-close"));
});

test("the preview line is there before any send; Send is not clickable until there is something valid to send", () => {
  const s = byT().t1;
  let el = draw(() => V.talkPanel(T, s, { text: "" }, spy().h));
  assert.match(texts(find(el, "talk-preview")).join(""), /^Nothing typed yet\. A message goes to t1 only when you click Send\./);
  assert.equal(globalThis.__story.clicks["talk-send"], undefined);

  const msg = messageFor(s, { text: "Add a test for it" }, F.agents);
  el = draw(() => V.talkPanel(T, s, { text: "Add a test for it", msg }, spy().h));
  assert.equal(texts(find(el, "talk-preview")).join(""), "Will type into t1 (orchard / apples): Add a test for it (then Enter)");
  assert.ok(globalThis.__story.clicks["talk-send"]);

  // a refused message: its reason is the preview, and Send stays dead
  const bad = messageFor(s, { text: "hi" }, []);
  el = draw(() => V.talkPanel(T, s, { text: "hi", msg: bad }, spy().h));
  assert.match(texts(find(el, "talk-preview")).join(""), /gone/);
  assert.equal(globalThis.__story.clicks["talk-send"], undefined);

  // a message worked out for another terminal is never sent from this panel
  const other = messageFor(byT().t4, { text: "hi" }, F.agents);
  draw(() => V.talkPanel(T, s, { text: "hi", msg: other }, spy().h));
  assert.equal(globalThis.__story.clicks["talk-send"], undefined);
});

test("each click calls the right handler with the right plain data", () => {
  const s = byT().t1;
  const { h, got } = spy();
  const msg = messageFor(s, { text: "Go on" }, F.agents);
  draw(() => V.talkPanel(T, s, { text: "Go on", msg, state: { id: "box" } }, h));
  for (const id of ["talk-choice-2", "talk-reply-1", "talk-send", "talk-goto", "talk-close"]) click(id);
  assert.deepEqual(got, [
    ["onChoice", { terminal: "t1", choice: 2, text: "Flywheel" }],
    ["onReply", { terminal: "t1", reply: 1, text: "Stop here, I will look tomorrow" }],
    ["onSend", { terminal: "t1", text: "Go on" }],
    ["onGoto", { terminal: "t1" }],
    ["onClose", { terminal: "t1" }],
  ]);
});

test("the text box is Herdr's multi-line Textarea on the state the mounting view keeps", () => {
  const state = { id: "kept-state" };
  const el = draw(() => V.talkPanel(T, byT().t1, { text: "", state }, spy().h));
  const box = find(el, "talk-input");
  const inner = box.__st.calls.find(([k]) => k === "child")[1];
  assert.equal(inner.__st.kind, "textarea");
  assert.equal(inner.__st.state, state);
});

test("a prompt on its screen: the choices are shown but not clickable, and the panel says to answer it there", () => {
  const s = byT().t7;
  const el = draw(() => V.talkPanel(T, s, { text: "" }, spy().h));
  assert.ok(find(el, "talk-choice-1") && find(el, "talk-choice-2"));
  assert.equal(globalThis.__story.clicks["talk-choice-1"], undefined);
  assert.match(texts(find(el, "talk-prompt-note")).join(""), /Answer it in its terminal/);
  assert.ok(globalThis.__story.clicks["talk-goto"]);
});

test("while a send is on its way nothing else can be sent", () => {
  const s = byT().t1;
  const msg = messageFor(s, { text: "x" }, F.agents);
  draw(() => V.talkPanel(T, s, { text: "x", msg, busy: true }, spy().h));
  for (const id of ["talk-send", "talk-choice-1", "talk-reply-0"]) assert.equal(globalThis.__story.clicks[id], undefined, id);
});

test("an unknown session says plainly that it cannot tell", () => {
  const el = draw(() => V.talkPanel(T, byT().t6, { text: "" }, spy().h));
  assert.ok(texts(el).some((x) => /cannot tell what this session needs/i.test(x)));
});

test("bubble: its text, and a click opens that session's panel", () => {
  const s = byT().t1;
  const { h, got } = spy();
  const el = draw(() => V.bubble(T, bubbleFor(s), s, h));
  assert.ok(texts(el).includes("Needs you: Which crate should the gizmo use?"));
  assert.ok(el.__st.calls.some(([k]) => k === "loop")); // it pulses
  click("talk-open-t1");
  assert.deepEqual(got, [["onOpen", { terminal: "t1" }]]);
  const quiet = draw(() => V.bubble(T, bubbleFor(byT().t2)));
  assert.ok(!quiet.__st.calls.some(([k]) => k === "loop"));
  assert.equal(Object.keys(globalThis.__story.clicks).length, 0);
});

test("sessionList: every session, the ones that need him first; a row opens its panel", () => {
  const { h, got } = spy();
  const shuffled = sessionsOf(F.input()).reverse();
  const el = draw(() => V.sessionList(T, shuffled, h));
  const ids = [];
  (function walk(e) { const st = e?.__st; if (!st) return; if (st.id?.startsWith("talk-row-")) ids.push(st.id); for (const [k, ...a] of st.calls) (k === "child" ? [a[0]] : k === "children" ? a[0] : []).forEach(walk); })(el);
  assert.equal(ids.length, F.agents.length);
  const moods = ids.map((id) => byT()[id.slice("talk-row-".length)].mood);
  assert.equal(moods[0], "needs-you");
  assert.equal(moods[moods.length - 1], "unknown");
  click("talk-row-t3");
  assert.deepEqual(got, [["onOpen", { terminal: "t3" }]]);
  assert.ok(texts(draw(() => V.sessionList(T, [], h))).includes("No agent sessions are running."));
});

test("the preview shows the text exactly: spaces kept, newlines marked", () => {
  const s = byT().t1;
  const text = "a  b\n  c";
  const msg = messageFor(s, { text }, F.agents);
  const el = draw(() => V.talkPanel(T, s, { text, msg }, spy().h));
  assert.equal(texts(find(el, "talk-preview")).join(""), "Will type into t1 (orchard / apples): a  b ⏎   c (then Enter)");
});
