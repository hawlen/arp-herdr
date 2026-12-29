// A draw of the Next steps panel must be cheap. Herdr cuts a draw that runs too long and lays its banner over
// the panel ("This view could not be re-rendered ... interrupted"). 2026-12-11: draws took 90 to 150 ms on a
// busy machine, because every draw asked Herdr for its terminal list once per agent and read every waiting
// agent's last message again; cut draws went from 9 an hour to 300 an hour. These tests fail if a draw goes
// back to doing that work.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { briefOf, askOf } = await import("../../home/mods/next-steps/logic.js");

const T = new Proxy({}, { get: () => "#000000" });
const panel = () => {
  const p = Object.create(Panel.prototype);
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }) } });
  return p;
};
const fleet = (n) => {
  const agents = Array.from({ length: n }, (_x, i) => ({ address: `t${i}`, status: "done", since: 1000 + i }));
  const terminals = Array.from({ length: n + 4 }, (_x, i) => ({ address: `t${i}`, report: { msg: "finished" } }));
  Object.assign(globalThis.__stub, { agents, terminals, agentsCalls: 0, terminalsCalls: 0 });
  return agents;
};
const LONG = Array.from({ length: 400 }, (_x, i) => `Line ${i}: some text with a list item\n- point ${i}\n1. Option ${i} | what it means`).join("\n");
const record = () => ({ reply: LONG, parsed: { title: "A long answer", summary: ["one"], questions: [], replies: [] }, at: 1, turn: "x" });

test("one draw reads Herdr's terminal list and agent list once, however many agents there are", () => {
  const p = panel();
  fleet(12);
  p.snapshot = { at: Date.now() }; // as render() does at the start of a draw
  const rows = p.others(null);
  assert.equal(rows.length, 12, "all twelve wait for the person");
  for (const a of globalThis.__stub.agents) p.need(a); // the header count, the rail and the cards ask again
  assert.equal(globalThis.__stub.terminalsCalls, 1, "terminals() was read more than once in a draw");
  assert.equal(globalThis.__stub.agentsCalls, 1, "agents() was read more than once in a draw");
});

test("the next draw reads the lists anew, so the panel never shows old statuses", () => {
  const p = panel();
  fleet(3);
  p.snapshot = { at: Date.now() };
  assert.equal(p.others(null).length, 3);
  globalThis.__stub.terminals = [];
  globalThis.__stub.agents = [];
  p.snapshot = { at: Date.now() }; // the next draw
  assert.equal(p.others(null).length, 0);
  assert.equal(globalThis.__stub.terminalsCalls + globalThis.__stub.agentsCalls > 2, true);
});

test("a record's brief is worked out once, and again only when the record or the declared status changes", () => {
  const p = panel();
  const rec = record(), declared = { kind: "review", text: "Look at it", at: 5 };
  const first = p.briefFor(rec, declared);
  assert.deepEqual(first, briefOf(rec, declared), "the kept brief is the real one");
  assert.equal(p.briefFor(rec, declared), first, "the same record again: the very same object, nothing re-read");
  assert.notEqual(p.briefFor(record(), declared), first, "a new record object (its file changed): read again");
  assert.notEqual(p.briefFor(rec, { ...declared }), first, "a new declared status: read again");
  assert.deepEqual(p.briefFor(null, null), briefOf(null, null), "no record at all still gives an empty brief");
  assert.equal(p.briefFor(null, null), p.briefFor(null, null));
});

test("the line of a waiting agent comes from the kept brief and says what askOf says", () => {
  const p = panel();
  const rec = record(), declared = { kind: "answer", text: "Pick one", at: 5 };
  const need = { section: "queue", kind: "answer", why: "Pick one" };
  assert.equal(p.askFor(rec, declared, need), askOf(rec, declared, need));
  assert.equal(p.askFor(undefined, undefined, { section: "queue", kind: "approve", why: "Bash" }), "Allow Bash?");
  // Drawing the waiting list twenty times reads each message once. Counted, not timed: the machine this runs on
  // is often too busy for a timing to mean anything.
  let reads = 0;
  const rows = Array.from({ length: 6 }, (_x, i) => {
    const r = { get reply() { reads++; return LONG; }, at: 1, turn: "x" };
    p.recs.set(`t${i}`, r); p.declared.set(`t${i}`, declared);
    return { a: { address: `t${i}` }, need };
  });
  p.waiting(T, rows);
  const first = reads;
  assert.ok(first >= 6, "each of the six messages is read for the first draw");
  for (let i = 0; i < 20; i++) p.waiting(T, rows);
  assert.equal(reads, first, `twenty more draws read the messages ${reads - first} more times`);
});

test("the Progress tab builds its cards and nothing else; the Next tab builds the others' asks once", () => {
  const p = panel();
  let waited = 0, cards = 0;
  p.waiting = () => { waited++; return "WAITING"; };
  p.sessionCard = () => { cards++; return "CARD"; };
  const everyone = [{ address: "t1" }, { address: "t2" }, { address: "t3" }];
  const rows = [{ a: { address: "t2" }, need: { section: "queue", kind: "review" } }];
  const prog = p.parts(T, everyone[0], null, rows, true, everyone);
  assert.deepEqual([cards, waited], [3, 0], "Progress: three cards, and the others' asks are not built");
  assert.equal(prog.body.length, 3);
  assert.equal(prog.mark, null);
  const next = p.parts(T, everyone[0], { ctx: null, el: "ASK" }, rows, false, []);
  assert.deepEqual([cards, waited], [3, 1]);
  assert.equal(next.body.length, 1, "the ask and the others' asks sit in one block");
  assert.equal(p.parts(T, null, null, [], false, []).body.length, 0, "nothing to show: an empty body, no error");
});

test("the render log line says where a draw spent its time", () => {
  const p = panel();
  p.tab = () => "next";
  p.trail = [["start", 1000], ["others", 1003], ["agent", 1010], ["frame", 1042]];
  p.drawMs = [4, 9, 6];
  p.draws = 3;
  assert.match(p.timing(), /stages: start\+0 others\+3 agent\+10 frame\+42 \| 3 draws, 0 height changes \| finished draws: n=3 median 6 ms, max 9 ms/);
});

test("when draws get slow the Now lines are redrawn less often, and at full pace again when draws are quick", () => {
  const p = panel();
  assert.equal(p.pace(), 1, "no draw measured yet: every tick");
  p.drawMs = [12, 9, 14];
  assert.equal(p.pace(), 1);
  p.drawMs.push(55);
  assert.equal(p.pace(), 3, "a 55 ms draw: every third tick");
  p.drawMs.push(86);
  assert.equal(p.pace(), 6, "an 86 ms draw: every sixth tick");
  p.drawMs.push(18);
  assert.equal(p.pace(), 1, "quick again: every tick");
});

test("a brief takes the message's choices from the parse the hook stored, and reads the message only when none is stored", () => {
  const choices = "Which one?\n1. Alpha | the first\n2. Beta | the second";
  // No stored parse (a record from an older hook): the message is read.
  const fresh = briefOf({ reply: choices, at: 1 }, null);
  assert.equal(fresh.questions.at(-1).options.length, 2, "the two numbered lines are the choices");
  assert.match(fresh.questions.at(-1).options[0].label, /^Alpha/);
  // A stored parse wins over the text: the message is not read again (here the two disagree on purpose).
  const stored = briefOf({ reply: choices, parsed: { title: "T", summary: ["s"], questions: [], replies: [] }, at: 1 }, null);
  assert.equal(stored.questions.length, 0, "the message was parsed again although its parse is stored");
  const withStored = briefOf({ reply: "no choices in this text", parsed: { title: "T", summary: [], questions: [{ question: "Pick", options: [{ label: "Gamma", detail: "", recommended: false }] }], replies: [] }, at: 1 }, null);
  assert.deepEqual(withStored.questions.at(-1).options.map((o) => o.label), ["Gamma"]);
});
