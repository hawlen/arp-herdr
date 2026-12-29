// His last three prompts above "Where things stand", and the jump to each (the owner, 2026-12-29: "I want to see the three
// last ones as small cards and when I click one -> It jumps to that prompt in the chat"). The hook script runs for real
// on a home of its own; the panel on the stand-in UI, so nothing scrolls a real terminal.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { promptPreview, promptRow, scrollUp, readRows, transcriptPrompts, CARRY_ON, PLAN_REQUEST } = await import("../../home/mods/next-steps/logic.js");

const NEXT = fileURLToPath(new URL("../../home/mods/next-steps/bin/herdr-next.mjs", import.meta.url));
const TRANSCRIPT = fileURLToPath(new URL("./fixtures/transcript.jsonl", import.meta.url));
const SID = "44444444-5555-4666-8777-888888888888";

test("preview: short stays whole; three sentences stay whole; more, or too long, ends in ...", () => {
  assert.deepEqual(promptPreview("Go"), { text: "Go", cut: false });
  assert.deepEqual(promptPreview("One.  Two!\nThree?"), { text: "One. Two! Three?", cut: false });
  assert.deepEqual(promptPreview("One. Two. Three. Four."), { text: "One. Two. Three...", cut: true });
  assert.deepEqual(promptPreview("Use e.g. the 1.5 version. Then two. Then three. Four"), { text: "Use e.g. the 1.5 version. Then two. Then three...", cut: true });
  assert.deepEqual(promptPreview("no end at all here"), { text: "no end at all here", cut: false });
  const long = promptPreview(`${"word ".repeat(100)}end.`);
  assert.equal(long.cut, true);
  assert.ok(long.text.length <= 263 && long.text.endsWith("word..."), long.text);
  assert.deepEqual(promptPreview(""), { text: "", cut: false });
});

const RULE = "─".repeat(69);
const P = (text) => ({ at: 1, text });
const ROWS = [
  "● Hello", "",
  "❯ Go", "", "● Done the first thing.", "",
  "❯ When I run many session simultaneously, I find myself scrolling in", "  the chat in order to go up and check what I prompted last time in", "  each one.", "",
  "● Working on it.", "  ❯ 1. Yes", "❯ 1. Yes", "",
  "❯ Go", "", "● Done.", "",
  RULE, "❯ When I run many session simultaneously", RULE, "  ⏵⏵ bypass permissions on",
];
const LONG = "When I run many session simultaneously, I find myself scrolling in the chat in order to go up and check what I prompted last time in each one.";

test("promptRow: a wrapped prompt, the same words twice by their order, never the draft in the input box", () => {
  const list = [P("Go"), P(LONG), P("Go")];
  assert.equal(promptRow(ROWS, list, 2), 14);
  assert.equal(promptRow(ROWS, list, 1), 6);
  assert.equal(promptRow(ROWS, list, 0), 2);
  assert.equal(promptRow(ROWS, [P(LONG.replace(/, /, ",\n"))], 0), 6, "its own line breaks do not count");
  assert.equal(promptRow([RULE, "❯ Only a draft here, not sent", RULE], [P("Only a draft here, not sent")], 0), -1);
  assert.equal(promptRow([RULE, "❯ Only a draft here, not sent", "  and its second row", "", RULE], [P("Only a draft here, not sent and its second row")], 0), -1);
  assert.equal(promptRow([RULE, "❯ Sent, under a left-over rule", "  wrapped", "", "● ok"], [P("Sent, under a left-over rule wrapped")], 0), 1);
  assert.equal(promptRow(ROWS, [P("Something that was cleared away")], 0), -1);
  assert.equal(promptRow(["❯ Go live now"], [P("Go")], 0), -1, "a short prompt is matched whole");
  assert.equal(promptRow([], list, 0), -1);
});

test("scrollUp: the prompt is the second row, never past the top; rows as hc read gives them", () => {
  assert.equal(scrollUp(859, 790, 25), 45, "measured on a real terminal: 45 up");
  assert.equal(scrollUp(859, 0, 25), 834, "the very first row: as far as it goes");
  assert.equal(scrollUp(859, 850, 25), 0, "on the screen already");
  assert.equal(scrollUp(3, 1, 3), 0);
  assert.deepEqual(readRows(JSON.stringify({ complete: true, how: "history", text: "a\nb" })), ["a", "b"]);
  assert.deepEqual(readRows("a\nb\n[hc] incomplete: older output may be missing\n"), ["a", "b"]);
});

test("the transcript: only what he typed, also while it worked", () => {
  const got = transcriptPrompts(fs.readFileSync(TRANSCRIPT, "utf8").split("\n"), 9);
  assert.deepEqual(got.map((p) => p.text), ["First real prompt.", "[Image #1] look at this", "Typed while it worked", "Go"]);
  assert.equal(got[0].at, Date.parse("2026-12-29T00:00:01.000Z"));
});

// ---- the hook script, run for real ------------------------------------------------------------------------------

const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), "ns-prompts-"));
const next = (dir, args, input = null) => spawnSync("node", [NEXT, ...args, "--home", dir],
  { input: input ? JSON.stringify(input) : "", encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, HC_TERMINAL_ID: "t9", HERDR_NEXT_NO_CONTEXT: "1" } });
const file = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "data/next-steps/t9.prompts.json"), "utf8")); } catch { return null; } };
const say = (dir, prompt, session = SID) => next(dir, ["hook", "UserPromptSubmit"], { prompt, session_id: session });
const texts = (dir) => file(dir).prompts.map((p) => p.text);

test("hook: the last five are kept, the panel's own messages are not; a new session starts again", () => {
  const dir = fresh();
  for (let i = 1; i <= 6; i++) say(dir, `prompt ${i}`);
  say(dir, CARRY_ON);
  say(dir, `${PLAN_REQUEST}: run herdr-next plan`);
  say(dir, "<task-notification>\nx");
  assert.deepEqual(texts(dir), ["prompt 2", "prompt 3", "prompt 4", "prompt 5", "prompt 6"]);
  say(dir, "x".repeat(5000));
  assert.equal(file(dir).prompts.at(-1).text.length, 4000);
  next(dir, ["hook", "SessionEnd"], { session_id: SID });
  next(dir, ["hook", "SessionStart"], { source: "resume", session_id: SID });
  assert.equal(file(dir).prompts.length, 5, "a stopped session keeps them for its resume");
  say(dir, "in another session", "11111111-2222-3333-4444-555555555555");
  assert.deepEqual(texts(dir), ["in another session"]);
  next(dir, ["hook", "SessionStart"], { source: "clear", session_id: SID });
  assert.equal(file(dir), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("backfill: the list from the transcript, only when there is none for that session", () => {
  const dir = fresh();
  fs.mkdirSync(path.join(dir, ".claude/projects/p"), { recursive: true });
  fs.copyFileSync(TRANSCRIPT, path.join(dir, ".claude/projects/p", `${SID}.jsonl`));
  assert.equal(next(dir, ["prompts", "t9", SID]).status, 0);
  assert.deepEqual(texts(dir), ["First real prompt.", "[Image #1] look at this", "Typed while it worked", "Go"]);
  assert.equal(file(dir).session, SID);
  say(dir, "one more");
  next(dir, ["prompts", "t9", SID]);
  assert.equal(texts(dir).at(-1), "one more", "not overwritten");
  assert.equal(next(dir, ["prompts", "t9", "x; rm -rf ~"]).status, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- the panel, on the stand-in UI -----------------------------------------------------------------------------

const T = new Proxy({}, { get: () => "#000000" });
const cxOf = () => { const cx = { notified: 0, stop_propagation() {}, notify() { cx.notified++; }, spawn: (f) => f(cx), timer: { after: (_ms, f) => f() } }; return cx; };
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const SCREEN = 6;
const hc = (rows) => (cmd, args) => (cmd === "env" && args.includes("read") ? { code: 0, stdout: JSON.stringify({ text: (args.includes("--lines") ? rows : rows.slice(-SCREEN)).join("\n") }) } : { code: 0, stdout: "" });
const whole = async (prompts = ["Go", LONG, "Go"], status = "done") => {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} },
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {} });
  p.traced = [];
  p.trace = (x) => p.traced.push(x);
  p.look = () => T;
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: { "next-steps.tab": "next" }, sharedCalls: {}, clicks: {}, kids: [], agentsCalls: 0, terminalsCalls: 0, focus: { terminal: "q" }, panes: [],
    agents: [{ address: "q", status, since: 1000, space: "s1" }], terminals: [{ address: "q" }], execResult: null });
  // The list arrives as every record does, through follow().
  const dump = `q.prompts.json\t${JSON.stringify({ v: 1, session: SID, prompts: prompts.map((text, i) => ({ at: Date.now() - (prompts.length - i) * 60000, text })) })}\n`;
  globalThis.__stub.execResult = () => ({ code: 0, stdout: dump });
  const stop = new Error("taken in");
  await p.follow({ spawn: (f) => f({ notify() { throw stop; } }).catch((e) => { if (e !== stop) throw e; }) }, "/records", p.recs);
  await settle();
  globalThis.__stub.execResult = hc(ROWS);
  globalThis.__stub.execs = [];
  return p;
};
const draw = (p) => {
  Object.assign(globalThis.__stub, { clicks: {}, kids: [], tips: {} });
  p.render({ timer: { after() {} } });
  return globalThis.__stub.kids.filter((k) => typeof k === "string");
};
const click = async (id) => {
  const h = globalThis.__stub.clicks[id];
  assert.equal(typeof h, "function", `nothing clickable was drawn with the id ${id}; drawn: ${Object.keys(globalThis.__stub.clicks).join(", ")}`);
  h({}, cxOf());
  await settle();
};
const scrolls = () => globalThis.__stub.runs.filter((r) => r[0] === "terminal.scroll").map((r) => r[1]);

test("three cards, newest first, above Where things stand; nothing is read in the draw", async () => {
  const p = await whole(["oldest", "second", "third", "newest. Two. Three. Four."]);
  p.recs.set("q", { at: 1, agent: { kind: "done", title: "t", summary: ["a point"], questions: [], replies: [] } });
  const seen = [];
  const above = p.above, context = p.context;
  p.above = function (t, address, ctx, cards) { seen.push(["above", address, Boolean(ctx)]); return above.call(this, t, address, ctx, cards); };
  p.context = function (t, b) { seen.push(["context"]); return context.call(this, t, b); };
  const promptCards = p.promptCards;
  let section = null;
  p.promptCards = function (...a) { section = promptCards.apply(this, a); return section; };
  const t = draw(p);
  const at = (s) => t.indexOf(s);
  assert.ok(at("YOUR LAST PROMPTS") >= 0 && at("newest. Two. Three...") > at("YOUR LAST PROMPTS"), t.join("|"));
  assert.ok(at("newest. Two. Three...") < at("third") && at("third") < at("second"), t.join("|"));
  assert.ok(!t.includes("oldest"));
  assert.ok(["ns-prompt-0", "ns-prompt-1", "ns-prompt-2"].every((id) => globalThis.__stub.clicks[id]) && !globalThis.__stub.clicks["ns-prompt-3"]);
  // The block above the ask takes what "Where things stand" built, and puts the section before it.
  assert.deepEqual(seen, [["context"], ["above", "q", true]]);
  const block = globalThis.__stub.kids.filter((k) => typeof k !== "string");
  assert.ok(section && block.includes(section), "the section is put into the block");
  assert.equal(globalThis.__stub.execs.length, 0);
});

test("the section is what sits above the ask, also without Where things stand, and is absent with no prompts", async () => {
  const p = await whole(["one"], "working");
  const seen = [];
  const parts = p.parts;
  p.parts = (...a) => { seen.push(Boolean(a[2]?.ctx)); return parts.apply(p, a); };
  assert.ok(draw(p).includes("YOUR LAST PROMPTS"));
  p.recs.delete("q.prompts");
  assert.ok(!draw(p).includes("YOUR LAST PROMPTS"));
  assert.deepEqual(seen, [true, false]);
});

test("a click scrolls to the bottom, then up to the prompt", async () => {
  const p = await whole();
  draw(p);
  globalThis.__stub.panes = [{ terminal: "q", scroll: { from_bottom: 11 } }];
  await click("ns-prompt-1"); // the long one, row 6 of 22, screen 6
  assert.deepEqual(scrolls(), [{ to: "bottom", terminal: "q" }, { lines: -11, terminal: "q" }]);
  assert.ok(globalThis.__stub.execs.some((e) => e[1].includes("20000")));
  assert.ok(p.traced.includes("prompt found in q: 11 lines up"), p.traced.join("; "));
  assert.ok(!globalThis.__stub.runs.some((r) => r[0] === "agent.focus"), "already the terminal he looks at");
});

test("not there any more: the card opens with the whole text, and the next click folds it", async () => {
  const gone = "Cleared away long ago. Two. Three. Four is only in the whole text.";
  for (const [prompt, rows, view] of [[gone, ["● nothing here"], null], [LONG, ROWS, { from_bottom: 2 }]]) {
    const p = await whole([prompt]);
    globalThis.__stub.execResult = hc(rows);
    globalThis.__stub.panes = view ? [{ terminal: "q", scroll: view }] : [];
    draw(p);
    await click("ns-prompt-0");
    const t = draw(p);
    assert.ok(t.includes("Not in this terminal's history any more"), p.traced.join("; "));
    assert.ok(t.includes(prompt), "the whole text");
    assert.ok(p.traced.at(-1).startsWith("prompt not found in q"));
    if (view) assert.deepEqual(scrolls().at(-1), { to: "bottom", terminal: "q" }, "not left half way");
    await click("ns-prompt-0");
    assert.ok(!draw(p).includes("Not in this terminal's history any more"));
  }
});

test("a shown session without a list is backfilled once", async () => {
  const p = await whole();
  p.recs.delete("q.prompts");
  p.recs.set("q.act", { session: SID });
  p.recsLoaded = true;
  p.shown = () => globalThis.__stub.agents[0];
  globalThis.__stub.execResult = null;
  p.backfillPrompts(cxOf());
  p.backfillPrompts(cxOf());
  const runs = globalThis.__stub.execs.filter((e) => e[0] === "node");
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0][1].slice(1, 4), ["prompts", "q", SID]);
});

// ---- always in sight (the owner, 2026-12-29) ------------------------------------------------------------------------

const measure = (p, ctx, ask, room = 600, panel = { height: 800, width: 420 }) => {
  const cx = cxOf();
  p.measured(cx, "panel", panel);
  p.measured(cx, "room", { height: room });
  p.sizes.ctx = 0; p.sizes.ask = 0; // as a fresh layout: both events arrive, then the check
  const real = cx.timer.after;
  const later = [];
  cx.timer.after = (_ms, f) => later.push(f);
  p.measured(cx, "ctx", { height: ctx });
  p.measured(cx, "ask", { height: ask });
  cx.timer.after = real;
  for (const f of later) f(cx);
  return cx;
};
const review = (p) => p.recs.set("q", { at: 1, agent: { kind: "review", title: "Press Ctrl+F5", summary: [], questions: [], replies: ["It works"] } });
// What the draw put where: the placement calls are watched, their results are what goes into the panel.
const watch = (p) => {
  const seen = { pinned: null, scrolled: null };
  const place = p.placePrompts;
  p.placePrompts = function (t, address, view) { place.call(this, t, address, view); seen.pinned = view.pinned; seen.scrolled = view.ctx; };
  return seen;
};
const put = (x) => globalThis.__stub.kids.includes(x);

test("fits: the cards with their previews scroll with the rest; does not fit: one line each in the part that does not scroll", async () => {
  const p = await whole(["One. Two. Three. Four."]);
  review(p);
  const seen = watch(p);
  draw(p);
  measure(p, 150, 300);
  let t = draw(p);
  assert.equal(seen.pinned, null);
  assert.ok(seen.scrolled && put(seen.scrolled));
  assert.ok(t.includes("1 m ago"));

  measure(p, 400, 300);
  t = draw(p);
  assert.ok(seen.pinned, "moved to the head");
  assert.ok(put(seen.pinned), "it is put into the panel, in the fixed part");
  assert.equal(seen.scrolled, null, "no Where things stand: nothing left above the ask");
  assert.ok(t.includes("1 m") && !t.includes("1 m ago"), "one line: age and preview");
  assert.ok(t.includes("One. Two. Three..."));
  assert.ok(globalThis.__stub.clicks["ns-prompt-0"]);
});

test("no flip-flop: the tight layout's own heights never bring the full one back; a new ask or a resized panel does", async () => {
  const p = await whole(["one"]);
  review(p);
  draw(p);
  measure(p, 400, 300);
  for (let i = 0; i < 5; i++) {
    draw(p);
    assert.equal(p.promptState.tight, true, `draw ${i}`);
    measure(p, 0, 300, 520); // what is left above the ask is small now, and the head took from the scroll area
    p.modeAt = 0;
    p.fitPrompts(cxOf(), true);
  }
  p.recs.set("q", { at: 2, agent: { kind: "review", title: "Another", summary: [], questions: [], replies: [] } });
  p.declared.set("q", { kind: "review", text: "new", at: 9 });
  draw(p);
  assert.equal(p.promptState.tight, false, "another ask: the full layout is tried again");
  measure(p, 400, 300);
  draw(p);
  assert.equal(p.promptState.tight, true);
  measure(p, 0, 300, 600, { height: 1200, width: 420 });
  draw(p);
  assert.equal(p.promptState.tight, false, "a taller panel");
});

test("a height that sends no event is judged at the tick, once the draw has been laid out", async () => {
  const p = await whole(["one"]);
  review(p);
  p.sizes = { ctx: 400, ask: 300, room: 600 };
  draw(p);
  p.fitPrompts(cxOf(), true);
  assert.equal(p.tight, undefined, "too soon after the draw");
  p.modeAt = 0;
  p.fitPrompts(cxOf(), true);
  draw(p);
  assert.equal(p.promptState.tight, true);
});

test("a click works in both layouts, and one not found opens in the head too", async () => {
  for (const tight of [false, true]) {
    const p = await whole(["Cleared away long ago and gone from the terminal."]);
    review(p);
    globalThis.__stub.execResult = hc(["nothing here"]);
    draw(p);
    if (tight) measure(p, 400, 300);
    draw(p);
    assert.equal(p.promptState.tight, tight);
    await click("ns-prompt-0");
    assert.ok(draw(p).includes("Not in this terminal's history any more"));
  }
});

test("the probe says once per change what the layout is", async () => {
  const p = await whole(["one"]);
  review(p);
  draw(p);
  p.probePrompts();
  p.probePrompts();
  measure(p, 400, 300);
  draw(p);
  p.probePrompts();
  assert.equal(p.traced.length, 2, p.traced.join("; "));
  assert.match(p.traced[0], /^prompt cards q: 1 cards, opens top, sizes 0\/0\/0, mode full$/);
  assert.match(p.traced[1], /, mode tight$/);
});

test("a list written after the panel loaded arrives through the folder watch, with its cards", async () => {
  const p = await whole([]);
  p.recs.clear();
  review(p);
  const v = { v: 1, session: SID, prompts: [{ at: Date.now() - 60000, text: "written later. Two. Three. Four." }] };
  let asked = 0;
  globalThis.__stub.execResult = () => ({ code: 0, stdout: "" }); // the first dump: nothing yet
  globalThis.__stub.watch = () => (asked++ ? new Promise(() => {}) : Promise.resolve(["/records/q.prompts.json"]));
  globalThis.__stub.readFile = () => Promise.resolve(JSON.stringify(v));
  p.follow({ spawn: (f) => f({ notify() {} }), }, "/records", p.recs);
  await settle();
  globalThis.__stub.watch = globalThis.__stub.readFile = null;
  review(p);
  assert.equal(p.recs.get("q.prompts")?.cards?.length, 1);
  assert.ok(draw(p).includes("written later. Two. Three..."));
  assert.ok(globalThis.__stub.clicks["ns-prompt-0"]);
});
