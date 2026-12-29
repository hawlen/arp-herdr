// A session that waits for his go or his choice, and wrote no brief (the owner, 2026-12-28: "make it so that when this is the
// case = there is a "Go" button I can click to send it immediately"). The fixture is the real message his panel showed
// as REVIEW with no choice and no button.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { parseReply, briefOf, askOf, asksGo, classify, recordAsks, PARSE_V, CARRY_ON } = await import("../../home/mods/next-steps/logic.js");

const REAL = fs.readFileSync(new URL("./fixtures/your-call-20261228.txt", import.meta.url), "utf8");
const GO = "The new card is built and tested.\n\nIt needs your go to merge.";
const LABELS = ["Go live now", "Page only", "Wait"];
// herdr-kit's own status: the message cut at 160 characters, kind guessed.
const fallback = (reply) => ({ kind: "review", text: `${reply.slice(0, 159)}…`, at: 2000, source: "fallback" });
const asked = (need) => [need.section, need.kind];

test("the real message: one question, three choices, and a lead that keeps \"needs your go\" whole", () => {
  const p = parseReply(REAL);
  assert.equal(p.v, PARSE_V);
  assert.equal(p.questions.length, 1);
  assert.equal(p.questions[0].question, "Your call is the same as before");
  assert.deepEqual(p.questions[0].options.map((o) => o.label), LABELS);
  assert.match(p.questions[0].options[0].detail, /^rerun the tests, backup, merge/);
  assert.match(p.questions[0].options[2].detail, /stays on the branch/);
  assert.equal(p.lead.length, 2);
  assert.match(p.lead[0], /going live still needs your go\.$/);
  assert.match(p.lead[1], /^Since then main has moved 15 commits.*before anything goes live\.$/);
  assert.equal(p.points, undefined, "the choices are not also points");
  assert.ok(!p.summary.some((s) => /Go live now|Page only|Wait:/.test(s)));
  assert.equal(p.go, undefined, "choices are the buttons");
});

test("a go without a list: asks for a go, no choices", () => {
  const rec = { reply: GO, parsed: parseReply(GO), at: 1 };
  const need = classify("done", null, fallback(GO), null, recordAsks(rec));
  assert.deepEqual(asked(need), ["queue", "answer"]);
  const b = briefOf(rec, fallback(GO));
  assert.equal(asksGo(b, need), true);
  assert.deepEqual(b.questions, []);
  assert.equal(askOf(rec, fallback(GO), need, b), "It needs your go to merge.");
});

test("the ways of asking for a go, and the sentences that only speak of one", () => {
  for (const s of ["It is waiting for your go.", "I will merge on your go.", "Say go and I push it.", "Give me the go and it ships.", "Awaiting your go-ahead.",
    "Awaiting your approval to proceed.", "Going live still needs your go.", "Nothing is live without your go."]) {
    assert.equal(parseReply(`Built and tested.\n\n${s}`).go, true, s);
  }
  for (const s of ["I got your go and it is live.", "After your go, I merged it.", "This no longer needs your go.", "Nothing needs your go.", "The Go compiler was updated.", "All done and pushed."]) {
    assert.equal(parseReply(`Built and tested.\n\n${s}`).go, undefined, s);
  }
});

test("an ordinary numbered list of what was done stays points and asks nothing", () => {
  for (const head of ["What was done:", "Three things changed:", "New options added:", "Here is the report."]) {
    const p = parseReply(`All finished.\n\n${head}\n1. Read the logs\n2. Fixed the cache\n3. Ran the tests`);
    assert.deepEqual(p.questions, [], head);
    assert.deepEqual(p.points, ["Read the logs", "Fixed the cache", "Ran the tests"], head);
    assert.equal(recordAsks({ parsed: p }), false);
  }
});

test("other lines that hand him the decision, with a recommendation marked", () => {
  for (const head of ["Your call.", "Up to you:", "Options:", "Pick one:", "How to proceed:"]) {
    const p = parseReply(`Checked.\n\n${head}\n\nA) Merge it (recommended)\nB) Leave it`);
    assert.deepEqual(p.questions[0]?.options.map((o) => [o.label, o.recommended]), [["Merge it", true], ["Leave it", false]], head);
  }
});

test("the agent's own brief and its own status still decide", () => {
  const parsed = parseReply(REAL);
  assert.equal(recordAsks({ parsed, agent: { title: "t" } }), false);
  assert.equal(recordAsks({ parsed, pending: { type: "question" } }), false);
  assert.equal(recordAsks({ parsed: { ...parsed, v: undefined } }), false);
  assert.equal(classify("done", null, { kind: "review", text: "x", at: 1, source: "agent" }, null, true).kind, "review");
  assert.equal(classify("working", null, fallback(REAL), null, true).section, "working");
  assert.equal(classify("idle", null, null, 5, true).kind, "answer");
});

test("the carry-on asks to be told where things stand and what is needed", () => {
  assert.match(CARRY_ON, /ask for my go in your herdr-next brief\.$/);
});

// ---- the panel, on the stand-in UI -----------------------------------------------------------------------------

const T = new Proxy({}, { get: () => "#000000" });
const cxOf = () => { const cx = { spawned: [], stop_propagation() {}, notify() {}, spawn: (f) => f(cx), timer: { after: (_ms, f) => f() } }; return cx; };
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const whole = () => {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, trace() {},
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {} });
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: {}, sharedCalls: {}, clicks: {}, kids: [], agentsCalls: 0, terminalsCalls: 0, execResult: null, focus: null,
    agents: [{ address: "q", status: "done", since: 1000, space: "s1" }], terminals: [{ address: "q" }] });
  p.look = () => T;
  return p;
};
// The record as the old hook left it: parsed without a version, the choices as points.
const OLD = (reply) => ({ reply, at: 1, turn: "x", parsed: { title: reply.slice(0, 80), summary: ["old point"], questions: [], replies: [] } });
// The panel takes it in the way it takes every record: through follow(), from the folder's dump.
const arrive = async (p, reply) => {
  globalThis.__stub.execResult = () => ({ code: 0, stdout: `q.json\t${JSON.stringify(OLD(reply))}\n` });
  const stop = new Error("taken in");
  await p.follow({ spawn: (f) => f({ notify() { throw stop; } }).catch((e) => { if (e !== stop) throw e; }) }, "/records", p.recs);
  await settle();
  globalThis.__stub.execResult = null;
  globalThis.__stub.execs = [];
  p.declared.set("q", fallback(reply));
};
const draw = (p, tab) => {
  globalThis.__stub.shared["next-steps.tab"] = tab;
  p.shown = () => (tab === "next" ? globalThis.__stub.agents[0] : null);
  Object.assign(globalThis.__stub, { clicks: {}, kids: [], tips: {} });
  p.render({ timer: { after() {} } });
  p.shownAt = 0;
  p.quickSeen?.clear();
  return globalThis.__stub.kids.filter((k) => typeof k === "string");
};
const click = async (id) => {
  const h = globalThis.__stub.clicks[id];
  assert.equal(typeof h, "function", `nothing clickable was drawn with the id ${id}; drawn: ${Object.keys(globalThis.__stub.clicks).filter((k) => k.startsWith("ns-")).join(", ")}`);
  h({}, cxOf());
  await settle();
};
const sends = () => globalThis.__stub.execs.filter((e) => e[0] === "env" && e[1].includes("send")).map((e) => e[1].slice(e[1].indexOf("send") + 1));

test("an old record is read again as it arrives, not in a draw", async () => {
  const p = whole();
  await arrive(p, REAL);
  assert.equal(p.recs.get("q").parsed.v, PARSE_V);
  assert.equal(p.recs.get("q").parsed.questions[0].options.length, 3);
});

test("Next tab, the real record: where things stand in full, three cards, a click sends the label", async () => {
  const p = whole();
  await arrive(p, REAL);
  const texts = draw(p, "next");
  assert.deepEqual(asked(p.need(globalThis.__stub.agents[0])), ["queue", "answer"]);
  assert.ok(texts.some((x) => x.endsWith("going live still needs your go.")), "the first paragraph, uncut");
  assert.ok(texts.some((x) => x.startsWith("Since then main has moved")));
  assert.ok(texts.includes("Your call is the same as before"));
  assert.ok(!texts.some((x) => x.includes("goi…") || x === "old point"));
  assert.ok(["ns-q0-0", "ns-q0-1", "ns-q0-2"].every((id) => globalThis.__stub.clicks[id]));
  assert.equal(globalThis.__stub.clicks["ns-go"], undefined);
  await click("ns-q0-0");
  assert.deepEqual(sends(), [["q", "Go live now"]]);
});

test("Next tab, a go without choices: one Go button that sends Go, and no second Go among the replies", async () => {
  const p = whole();
  const reply = "Built and tested.\n\nSay go and I merge it.";
  await arrive(p, reply);
  const texts = draw(p, "next");
  assert.ok(texts.includes("It waits for your go."));
  assert.equal(globalThis.__stub.clicks["ns-reply-0"], undefined);
  assert.equal(globalThis.__stub.clicks["ns-q0-0"], undefined);
  await click("ns-go");
  assert.deepEqual(sends(), [["q", "Go"]]);
});

test("Progress: the same record offers its choices, or Go, as little buttons", async () => {
  const p = whole();
  await arrive(p, REAL);
  draw(p, "progress");
  assert.ok([0, 1, 2].every((i) => globalThis.__stub.clicks[`ns-quick-send-${i}-q`]));
  await click("ns-quick-send-1-q");
  assert.deepEqual(sends(), [["q", "Page only"]]);

  const g = whole();
  await arrive(g, GO);
  draw(g, "progress");
  await click("ns-quick-go-q");
  assert.deepEqual(sends(), [["q", "Go"]]);
});

test("it counts as waiting: among the others, with the ask as its line", async () => {
  const p = whole();
  await arrive(p, REAL);
  p.snapshot = { at: Date.now() };
  const rows = p.others(null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].need.kind, "answer");
  assert.equal(p.askFor(p.recs.get("q"), p.declared.get("q"), rows[0].need), "Your call is the same as before");
});
