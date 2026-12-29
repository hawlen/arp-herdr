// BuildGame talk (talk.js): which session needs what, what a click types, and the Herdr call that types it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sessionsOf, messageFor, sendPlan, bubbleFor, previewOf, clean, briefOf, TEXT_MAX, SAYS_MAX } from "../../home/mods/story/talk.js";
import * as F from "./talk-fixture.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const byT = () => Object.fromEntries(sessionsOf(F.input()).map((s) => [s.terminal, s]));
const live = F.agents;

test("every mood comes out of the data it should", () => {
  const s = byT();
  assert.equal(s.t1.mood, "needs-you"); // its own brief: answer
  assert.equal(s.t2.mood, "working"); // Herdr: working
  assert.equal(s.t3.mood, "blocked"); // its own brief: blocked
  assert.equal(s.t4.mood, "done"); // its own brief: done
  assert.equal(s.t5.mood, "idle"); // nothing but Herdr's idle
  assert.equal(s.t6.mood, "unknown"); // nothing at all
  assert.equal(s.t7.mood, "needs-you"); // a prompt on its screen
  assert.equal(s.t8.mood, "needs-you"); // no record; the Story state waits
  assert.equal(s.t9.mood, "working"); // no record; the Story state runs tests
  assert.equal(s.t10.mood, "needs-you"); // the hook's guess has choices
  assert.equal(s.t6.says, "cannot tell what it needs");
});

test("the ones that need him come first; one entry per live session, nothing for a gone one", () => {
  const list = sessionsOf(F.input());
  assert.equal(list.length, F.agents.length);
  const moods = list.map((s) => s.mood);
  assert.deepEqual(moods.slice(0, 4), ["needs-you", "needs-you", "needs-you", "needs-you"]);
  assert.equal(moods.indexOf("unknown"), moods.length - 1);
  // a record for a terminal that is not an agent any more is not a session
  const extra = { ...F.input(), nextSteps: { ...F.nextSteps, t99: { terminal: "t99", agent: { kind: "answer", title: "x" } } } };
  assert.ok(!sessionsOf(extra).some((x) => x.terminal === "t99"));
});

test("a question with choices: number, label, what it means; replies, points and commands", () => {
  const s = byT().t1;
  assert.equal(s.name, "orchard / apples");
  assert.equal(s.question.text, "Which crate should the gizmo use?");
  assert.deepEqual(s.question.choices.map((c) => [c.n, c.label, c.means, c.recommended]), [[1, "Sprocket", "Small and fast, no async", true], [2, "Flywheel", "Larger, has async", false]]);
  assert.deepEqual(s.question.replies, ["Use Sprocket and carry on", "Stop here, I will look tomorrow"]);
  assert.deepEqual(s.points, ["The widget parser is finished", "Two crates fit; they differ in size"]);
  assert.deepEqual(s.commands, ["make gizmo"]);
  assert.equal(s.prompt, null);
});

test("a session without a Next steps file: mood and words from the Story state; project and building found", () => {
  const s = byT();
  assert.equal(s.t2.says, "editing home/mods/story/main.js");
  assert.equal(s.t2.project, "/home/someone/Projects/pear-tool");
  assert.equal(s.t2.build, "b-new"); // the building it worked on last
  assert.equal(s.t9.says, "running tests");
  assert.equal(s.t8.says, "waiting for you");
  assert.equal(s.t5.project, null);
  assert.equal(s.t5.build, null);
  // a long path keeps its file name and the line keeps its limit
  const long = sessionsOf({ agents: [F.agents[1]], states: { t2: { act: "write", path: `${"deep/".repeat(30)}file.js` } } })[0];
  assert.ok(long.says.length <= SAYS_MAX && long.says.endsWith("file.js"), long.says);
});

test("says is one plain line of at most 60 characters, for every session", () => {
  const longTitle = { ...F.input(), nextSteps: { ...F.nextSteps, t4: { agent: { kind: "done", title: `**Done** with \`a\` ${"very ".repeat(40)}long job\n\u001b[31mred` } } } };
  for (const s of sessionsOf(longTitle)) {
    assert.ok(s.says.length <= SAYS_MAX, `${s.terminal}: ${s.says}`);
    assert.ok(!/[\u0000-\u001f*`]/.test(s.says), `${s.terminal}: ${JSON.stringify(s.says)}`);
  }
});

test("sessionsOf never throws on bad input", () => {
  for (const bad of [undefined, null, 1, "x", [], { agents: "x" }, { agents: [null, 1, { address: "" }, { address: "a b" }] }, { agents: F.agents, nextSteps: 5, states: "x", blueprints: [null], city: { villages: [null, { buildings: [null] }] } }, { agents: F.agents, nextSteps: { t1: { agent: { kind: "answer", questions: [null, { options: [null, { label: 5 }] }] } } } }]) {
    assert.doesNotThrow(() => sessionsOf(bad));
    assert.ok(Array.isArray(sessionsOf(bad)));
  }
  assert.equal(briefOf(null), null);
});

test("messageFor: a choice types its label, as the Next steps panel does", () => {
  const m = messageFor(byT().t1, { choice: 2 }, live);
  assert.deepEqual(m, { ok: true, terminal: "t1", text: "Flywheel", enter: true, why: "" });
});

test("messageFor: a choice when several questions are asked types '<question> <label>' (composeAnswer)", () => {
  const two = { ...F.input(), nextSteps: { t1: { agent: { kind: "answer", title: "Two things", questions: [{ question: "Size?", options: [{ label: "Big" }, { label: "Small" }] }, { question: "Colour?", options: [{ label: "Red" }] }] } } } };
  const s = sessionsOf(two).find((x) => x.terminal === "t1");
  assert.equal(s.question.of, 2);
  assert.equal(messageFor(s, { choice: 2 }, live).text, "Size? Small");
});

test("messageFor: a suggested reply and a free message", () => {
  const s = byT().t1;
  assert.equal(messageFor(s, { reply: 1 }, live).text, "Stop here, I will look tomorrow");
  const m = messageFor(s, { text: "  Please also add a test\nfor the empty case  " }, live);
  assert.equal(m.ok, true);
  assert.equal(m.text, "Please also add a test\nfor the empty case");
  assert.equal(m.terminal, "t1");
  // a working session takes a message too (queued by Claude Code), as in the Next steps panel
  assert.equal(messageFor(byT().t2, { text: "go on" }, live).ok, true);
});

test("messageFor refuses: unknown terminal, gone terminal, no live list, empty, spaces, too long, a prompt, no such choice or reply", () => {
  const s = byT().t1;
  const cases = [
    [messageFor({ ...s, terminal: undefined }, { text: "hi" }, live), /no terminal/],
    [messageFor({ ...s, terminal: "t1; rm -rf ~" }, { text: "hi" }, live), /no terminal/],
    [messageFor(s, { text: "hi" }, F.agents.filter((a) => a.address !== "t1")), /gone/],
    [messageFor(s, { text: "hi" }), /Cannot tell whether/],
    [messageFor(s, { text: "" }, live), /empty/],
    [messageFor(s, { text: "   \n\t  " }, live), /empty/],
    [messageFor(s, { text: "\u001b\u0007" }, live), /empty/],
    [messageFor(s, { text: "x".repeat(TEXT_MAX + 1) }, live), /at most 4000/],
    [messageFor(byT().t7, { choice: 1 }, live), /prompt/],
    [messageFor(byT().t7, { text: "Red" }, live), /prompt/],
    [messageFor(s, { text: "hi" }, [{ ...F.agents[0], status: "blocked" }]), /prompt/], // blocked at click time
    [messageFor(s, { choice: 7 }, live), /no choice 7/],
    [messageFor(s, { reply: 9 }, live), /no reply 9/],
    [messageFor(s, {}, live), /Nothing to send/],
    [messageFor(null, null, null), /no terminal/],
  ];
  for (const [m, why] of cases) {
    assert.equal(m.ok, false, JSON.stringify(m));
    assert.equal(m.text, "");
    assert.equal(m.enter, false);
    assert.match(m.why, why);
    assert.deepEqual(sendPlan(m), []);
  }
  assert.equal(messageFor(s, { text: "x".repeat(TEXT_MAX) }, live).ok, true); // exactly the limit goes
});

test("control characters are stripped, newlines kept", () => {
  const m = messageFor(byT().t1, { text: "a\u001b[31mb\u0007c\r\nd\te\u0000f\u009bg‮h" }, live);
  assert.equal(m.ok, true);
  assert.equal(m.text, "a[31mbc\ndefgh");
  assert.equal(clean("x\ry"), "x\ny");
});

test("sendPlan is the call the Next steps panel makes: hc send with the identity variables unset", () => {
  const m = messageFor(byT().t1, { choice: 1 }, live);
  const plan = sendPlan(m);
  assert.deepEqual(plan, [{ run: "exec", args: { command: "env", argv: ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "hc", "send", "t1", "Sprocket"], timeout: 120000 } }]);
  // the same words as in mods/next-steps/main.js: core() and send()'s plain path
  const src = fs.readFileSync(path.resolve(HERE, "../../home/mods/next-steps/main.js"), "utf8");
  assert.ok(src.includes('exec("env", ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "hc", ...args], options)'), "next-steps core() changed: check sendPlan");
  assert.ok(src.includes('let args = ["send", a.address, message];'), "next-steps send() changed: check sendPlan");
  assert.ok(src.includes("const message = String(text ?? \"\").trim();"), "next-steps trims: so does messageFor");
  // a message that was changed after messageFor (or never came from it) is not sent
  assert.deepEqual(sendPlan({ ...m, text: "Sprocket\u001b[2J" }), []);
  assert.deepEqual(sendPlan({ ...m, terminal: "t1 t2" }), []);
  assert.deepEqual(sendPlan({ ...m, ok: "yes" }), []);
  assert.deepEqual(sendPlan(null), []);
  // the plan types into the terminal the message names, and no other
  assert.equal(sendPlan(messageFor(byT().t4, { text: "thanks" }, live))[0].args.argv[6], "t4");
});

test("the preview says exactly what will be typed and where", () => {
  const s = byT().t1;
  assert.equal(previewOf(messageFor(s, { text: "one\ntwo" }, live), s), "Will type into t1 (orchard / apples): one ⏎ two (then Enter)");
  assert.match(previewOf(messageFor(s, { text: "" }, live), s), /empty/);
});

test("bubbleFor: the line, its tone, a pulse only when he is needed", () => {
  const s = byT();
  assert.deepEqual(bubbleFor(s.t1), { text: "Needs you: Which crate should the gizmo use?", tone: "attention", pulse: true });
  assert.deepEqual(bubbleFor(s.t2), { text: "editing home/mods/story/main.js", tone: "working", pulse: false });
  assert.equal(bubbleFor(s.t3).tone, "blocked");
  assert.equal(bubbleFor(s.t3).pulse, true);
  assert.equal(bubbleFor(s.t4).tone, "done");
  assert.equal(bubbleFor(s.t6).tone, "quiet");
  assert.deepEqual(bubbleFor(null), { text: "Cannot tell what it needs", tone: "quiet", pulse: false });
  for (const x of Object.values(s)) assert.ok(bubbleFor(x).text.length <= SAYS_MAX);
});

test("talk.js and talkview.js read, write and run nothing", () => {
  for (const f of ["talk.js", "talkview.js"]) {
    const src = fs.readFileSync(path.resolve(HERE, "../../home/mods/story", f), "utf8");
    const imports = [...src.matchAll(/^import\s.*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
    for (const i of imports) assert.ok(["gpui-kit", "gpui-base", "./talk.js"].includes(i), `${f} imports ${i}`);
    const code = src.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const bad of [/\bexec\(/, /\brun\(/, /\bhc\(/, /readTextFile|writeTextFile|watchFolder/, /\bfetch\(/, /\brequire\(/, /\bprocess\./, /\bimport\(/, /\beval\(/, /new Function/, /localStorage/]) {
      assert.ok(!bad.test(code), `${f} contains ${bad}`);
    }
  }
});
