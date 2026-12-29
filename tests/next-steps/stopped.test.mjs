// A session that stopped in a terminal that stays open (the owner, 2026-12-28): "make this into a button in the Next section
// ... so that I can restart the session with this command line with one click". The real draw() runs on the stand-in UI
// modules; what goes to hc is read from the stand-in exec, so nothing is ever typed into a real terminal.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { resumeOnScreen, resumeCommand, statusKey, CARRY_ON, stoppedFlat, quickActions } = await import("../../home/mods/next-steps/logic.js");

const SID = "44444444-5555-4666-8777-888888888888";
const SID2 = "11111111-2222-3333-4444-555555555555";
const HIDDEN = "next-steps.stopped-hidden";
const TAB = "next-steps.tab";
const T = new Proxy({}, { get: () => "#000000" });
const PROMPT = "[user@host:~/Projects/webshop]$";
const screen = (id = SID, ...after) => [
  "  DEMO SHELL | ready | Fable 5.2 | webshop | main",
  "  ▶▶ bypass permissions on (shift+tab to cycle) · esc to interrupt",
  "", "Resume this session with:", `claude --resume ${id}`, "", ...(after.length ? after : [PROMPT]),
].join("\n") + "\n";

test("resumeOnScreen: the resume line at the end of the screen, over an empty prompt or nothing", () => {
  assert.equal(resumeOnScreen(screen()), SID);
  assert.equal(resumeOnScreen(screen(SID, "")), SID, "the shell has not drawn its prompt yet");
  assert.equal(resumeOnScreen(screen() + "\n\n\n"), SID, "blank rows under the prompt");
  assert.equal(resumeCommand(SID), `claude --resume ${SID}`);
});

test("resumeOnScreen: nothing that could be pasted into is matched", () => {
  assert.equal(resumeOnScreen(screen(SID, `${PROMPT} git sta`)), null, "something typed at the prompt");
  assert.equal(resumeOnScreen(screen(SID, `${PROMPT} echo a >`)), null, "typed text that ends like a prompt");
  assert.equal(resumeOnScreen(screen(SID, `${PROMPT} ls`, "a.txt", PROMPT)), null, "a command was run since");
  assert.equal(resumeOnScreen(screen(SID, PROMPT, PROMPT)), null, "more than one line under it");
  assert.equal(resumeOnScreen(screen(SID, "Password:")), null, "a program is asking for something");
  assert.equal(resumeOnScreen(`${PROMPT}\n`), null, "no line");
  assert.equal(resumeOnScreen(""), null);
  assert.equal(resumeOnScreen(null), null);
  assert.equal(resumeOnScreen(screen("not-a-session-id")), null);
  assert.equal(resumeOnScreen(screen(`${SID}; rm -rf ~`)), null);
  assert.equal(resumeOnScreen(screen() + Array.from({ length: 12 }, (_x, i) => `line ${i}`).join("\n") + `\n${PROMPT}\n`), null, "an old resume line far up");
});

test("resumeOnScreen: a command a narrow terminal broke once is put together", () => {
  for (const at of [24, 40, 6, 15]) {
    const cmd = `claude --resume ${SID}`;
    const s = `Resume this session with:\n${cmd.slice(0, at).trimEnd()}\n${cmd.slice(at).trimStart()}\n${PROMPT}\n`;
    assert.equal(resumeOnScreen(s), SID, `broken after ${at} characters`);
  }
});

// ---- the panel, on the stand-in UI -----------------------------------------------------------------------------

const cxOf = () => { const cx = { notified: 0, spawned: [], stop_propagation() {}, notify() { cx.notified++; }, spawn: (f) => { const p = f(cx); cx.spawned.push(p); return p; }, timer: { after: (ms, f) => (ms === 1000 ? looks.push(f) : f()) } }; return cx; };
// The carry-on's one-second looks at the agent list wait here until a test lets them happen.
let looks = [];
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const ag = (address, status = "idle") => ({ address, status, since: Date.now() - 10000, space: "s1", space_name: "Client work", tab_name: "1" });
const term = (address) => ({ address, cwd: "/home/user/Projects/webshop", labels: { "herdr.space": "s1" } });
let screens = {};
const hc = (cmd, args) => {
  if (cmd !== "env") return null;
  if (args.includes("sweep")) return { code: 0, stdout: args.slice(args.indexOf("sweep") + 1).map((a) => `\x1e${a}\n${screens[a] ?? ""}`).join("") };
  const i = args.indexOf("read");
  return i >= 0 ? { code: 0, stdout: screens[args[i + 1]] ?? "" } : { code: 0, stdout: "" };
};
const sends = () => globalThis.__stub.execs.filter((e) => e[0] === "env" && e[1].includes("send")).map((e) => e[1].slice(e[1].indexOf("send")));
const whole = () => {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, trace() {},
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {} });
  screens = {};
  looks = [];
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: {}, sharedCalls: {}, clicks: {}, kids: [], agents: [], terminals: [], agentsCalls: 0, terminalsCalls: 0,
    execResult: hc, focus: { terminal: "t1", tab: "tab1", space: "s1" }, spacesList: [{ id: "s1", name: "Client work" }] });
  p.look = () => T;
  return p;
};
const draw = (p) => {
  globalThis.__stub.shared[TAB] ??= "next";
  Object.assign(globalThis.__stub, { clicks: {}, kids: [], tips: {} });
  p.snapshot = null;
  p.render({ timer: { after() {} } });
  p.shownAt = 0; // as if it had been on screen for a moment (the guard has its own message)
};
const texts = () => globalThis.__stub.kids.filter((k) => typeof k === "string");
const click = async (id) => {
  const h = globalThis.__stub.clicks[id];
  assert.equal(typeof h, "function", `nothing clickable was drawn with the id ${id}; drawn: ${Object.keys(globalThis.__stub.clicks).filter((k) => k.startsWith("ns-")).join(", ")}`);
  const cx = cxOf();
  await h({}, cx);
  await settle();
  return cx;
};
// Terminals t1.. with no agent, each showing a resume line, found by the sweep as after a start.
const stoppedPanel = async (ids = [SID]) => {
  const p = whole();
  globalThis.__stub.terminals = ids.map((_id, i) => term(`t${i + 1}`));
  ids.forEach((id, i) => { screens[`t${i + 1}`] = screen(id); });
  p.watchStopped(cxOf(), 3);
  await settle();
  return p;
};

test("the stopped terminal you look at has the card; Resume types exactly the resume command there", async () => {
  const p = await stoppedPanel();
  draw(p);
  assert.ok(texts().includes("SESSION STOPPED"));
  assert.ok(texts().includes(`claude --resume ${SID}`), "the command is on the card");
  assert.ok(texts().includes("webshop"), "found at the start: the folder's name");
  assert.ok(!texts().some((x) => x.startsWith("No agent")));
  assert.equal(globalThis.__stub.tips["ns-resume-t1"], `Types "claude --resume ${SID}" in this terminal and presses Enter`);
  await click("ns-resume-t1");
  assert.deepEqual(sends(), [["send", "t1", `claude --resume ${SID}`]]);
  assert.equal(p.note.text, "Resuming webshop.");
  draw(p);
  assert.equal(globalThis.__stub.clicks["ns-resume-t1"], undefined, "out of the list while Claude starts");
  p.resumed.set(SID, Date.now() - 4 * 60 * 1000);
  draw(p);
  assert.ok(globalThis.__stub.clicks["ns-resume-t1"], "still stopped minutes later: back");
});

test("a screen that changed before the click sends nothing", async () => {
  for (const changed of [screen(SID, `${PROMPT} vim no`), screen(SID2)]) {
    const p = await stoppedPanel();
    draw(p);
    screens.t1 = changed;
    await click("ns-resume-t1");
    assert.deepEqual(sends(), []);
    assert.equal(p.note.text, "That terminal has changed since. Resume it there by hand.");
    assert.equal(p.note.level, "warn");
    assert.equal(p.stopped.has("t1"), false);
  }
});

test("a terminal that has an agent again by the time of the click sends nothing", async () => {
  const p = await stoppedPanel();
  draw(p);
  globalThis.__stub.agents = [ag("t1", "working")];
  await click("ns-resume-t1");
  assert.deepEqual(sends(), []);
});

test("when hc fails the error is said and nothing is hidden", async () => {
  const p = await stoppedPanel();
  draw(p);
  globalThis.__stub.execResult = (cmd, args) => (args.includes("send") ? { code: 1, stderr: "core is away" } : hc(cmd, args));
  await click("ns-resume-t1");
  assert.equal(p.note.text, "Not sent: core is away");
  assert.equal(p.busy, false);
  draw(p);
  assert.ok(globalThis.__stub.clicks["ns-resume-t1"]);
});

test("Hide takes the card away, is kept in the shared value, and drops entries older than 30 days", async () => {
  const p = await stoppedPanel();
  globalThis.__stub.shared[HIDDEN] = { old: Date.now() - 31 * 24 * 3600 * 1000 };
  draw(p);
  await click("ns-resume-hide-t1");
  assert.deepEqual(Object.keys(globalThis.__stub.shared[HIDDEN]), [SID]);
  draw(p);
  assert.equal(globalThis.__stub.clicks["ns-resume-t1"], undefined);
  assert.ok(texts().some((x) => x.startsWith("No agent") || x === "No agents running."), "the usual line is back");
  assert.deepEqual(sends(), []);
});

test("the other stopped sessions are listed under Stopped, at most eight, and a row goes to its terminal", async () => {
  const ids = Array.from({ length: 11 }, (_x, i) => `${String(i).padStart(8, "0")}-2222-3333-4444-555555555555`);
  const p = await stoppedPanel(ids);
  [...p.stopped.values()].forEach((e, i) => { e.at = 1000 - i; }); // newest first: t1, t2, ...
  draw(p);
  assert.ok(texts().includes("STOPPED · 10"), "the one looked at has the card, not a row");
  assert.equal(Object.keys(globalThis.__stub.clicks).filter((k) => /^ns-stopped-/.test(k)).length, 8);
  assert.ok(texts().includes("+ 2 more stopped"));
  assert.ok(texts().includes("webshop · Client work"), "name and space");
  await click("ns-stopped-t2");
  assert.deepEqual(globalThis.__stub.runs.at(-1), ["pane.focus", { terminal: "t2" }]);
  assert.deepEqual(sends(), []);
  await click("ns-resume-t2");
  assert.deepEqual(sends(), [["send", "t2", `claude --resume ${ids[1]}`]]);
});

test("a terminal that is an agent again, or is gone, has no card; a sweep without the line drops it", async () => {
  const p = await stoppedPanel([SID, SID2]);
  globalThis.__stub.agents = [ag("t1", "working")];
  draw(p);
  assert.equal(globalThis.__stub.clicks["ns-resume-t1"], undefined, "not even before the next tick");
  p.watchStopped(cxOf(), 4);
  assert.equal(p.stopped.has("t1"), false);
  globalThis.__stub.terminals = [term("t1")];
  p.snapshot = null;
  p.watchStopped(cxOf(), 5);
  assert.equal(p.stopped.size, 0, "t2 is gone");

  const q = await stoppedPanel();
  screens.t1 = screen(SID, `${PROMPT} ls`, "a", PROMPT);
  q.sweptAt = 0;
  q.snapshot = null;
  q.watchStopped(cxOf(), 40);
  await settle();
  assert.equal(q.stopped.size, 0);
});

test("an agent that leaves while its terminal stays is read, and keeps the name and sentence it had", async () => {
  const p = whole();
  globalThis.__stub.terminals = [term("t1")];
  globalThis.__stub.agents = [ag("t1", "working")];
  p.recs.set(`${statusKey("t1")}.plan`, { summary: "Ship the shop page", rows: [] });
  p.sweptAt = Date.now();
  p.watchStopped(cxOf(), 4);
  assert.equal(globalThis.__stub.execs.length, 0);
  globalThis.__stub.agents = [];
  screens.t1 = screen();
  p.snapshot = null;
  const cx = cxOf();
  p.watchStopped(cx, 5);
  await settle();
  assert.equal(globalThis.__stub.execs.filter((e) => e[1].includes("read")).length, 2, "at 1.5 s and at 5 s");
  draw(p);
  assert.ok(texts().includes("Client work"));
  assert.ok(texts().includes("Ship the shop page"));
});

test("found at the start: the session's own record gives the sentence, another session's does not", async () => {
  for (const [session, has] of [[SID, true], [SID2, false]]) {
    const p = whole();
    globalThis.__stub.terminals = [term("t1")];
    screens.t1 = screen();
    p.recs.set(statusKey("t1"), { session });
    p.recs.set(`${statusKey("t1")}.plan`, { summary: "Ship the shop page", rows: [] });
    p.watchStopped(cxOf(), 3);
    await settle();
    draw(p);
    assert.equal(texts().includes("Ship the shop page"), has);
  }
});

test("the sweep is one exec for all terminals without an agent, none when there is none, and not before 30 s", async () => {
  const p = await stoppedPanel([SID, SID2]);
  const sweeps = () => globalThis.__stub.execs.filter((e) => e[1].includes("sweep"));
  assert.equal(sweeps().length, 1);
  assert.deepEqual(sweeps()[0][1].slice(sweeps()[0][1].indexOf("sweep") + 1), ["t1", "t2"]);
  p.watchStopped(cxOf(), 4);
  await settle();
  assert.equal(sweeps().length, 1);
  p.sweptAt = 0;
  globalThis.__stub.agents = [ag("t1"), ag("t2")];
  p.snapshot = null;
  p.watchStopped(cxOf(), 50);
  await settle();
  assert.equal(sweeps().length, 1, "every terminal is an agent");
});

test("the sweep's shell loop, run for real with a stand-in hc, gives each screen back and leaves out a failed read", async () => {
  const p = await stoppedPanel();
  const script = globalThis.__stub.execs.find((e) => e[1].includes("sweep"))[1];
  const sh = script[script.indexOf("-c") + 1];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ns-sweep-"));
  fs.writeFileSync(path.join(dir, "hc"), '#!/bin/sh\n[ "$2" = bad ] && exit 1\nprintf "screen of %s\\nsecond\\n" "$2"\n', { mode: 0o755 });
  const r = spawnSync("sh", ["-c", sh, "sweep", "t1", "bad", "box/t2"], { env: { PATH: `${dir}:${process.env.PATH}` }, encoding: "utf8" });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "\x1et1\nscreen of t1\nsecond\n\x1ebox/t2\nscreen of box/t2\nsecond\n");
  assert.equal(p.stopped.size, 1);
});

test("a draw with stopped sessions runs nothing and reads Herdr's lists once", async () => {
  const p = await stoppedPanel([SID, SID2]);
  globalThis.__stub.shared[TAB] = "next";
  Object.assign(globalThis.__stub, { execs: [], agentsCalls: 0, terminalsCalls: 0, sharedCalls: {} });
  draw(p);
  assert.ok(globalThis.__stub.clicks["ns-resume-t1"] && globalThis.__stub.clicks["ns-resume-t2"]);
  assert.equal(globalThis.__stub.execs.length, 0);
  assert.equal(globalThis.__stub.agentsCalls, 1);
  assert.equal(globalThis.__stub.terminalsCalls, 1);
  assert.equal(globalThis.__stub.sharedCalls[HIDDEN], 1);
});

// ---- Resume means the work goes on (round 2) -------------------------------------------------------------------

const look = async (n = 1) => { for (let i = 0; i < n; i++) { for (const f of looks.splice(0)) f(); await settle(); } };
const carried = () => sends().filter((x) => x[2] === CARRY_ON);

test("after Resume the idle agent is told to carry on, once, after the resume command, and not before it is up", async () => {
  const p = await stoppedPanel();
  draw(p);
  await click("ns-resume-t1");
  assert.equal(p.busy, false, "the panel is not held");
  await look(5);
  assert.deepEqual(carried(), [], "not an agent yet");
  globalThis.__stub.agents = [ag("t1", "idle")];
  screens.t1 = "> \n";
  await look(3);
  assert.deepEqual(sends(), [["send", "t1", `claude --resume ${SID}`], ["send", "t1", CARRY_ON]]);
  assert.equal(looks.length, 0, "nothing keeps running");
  assert.equal(p.carrying.size, 0);
});

test("a session that comes up working or blocked is sent nothing more", async () => {
  for (const status of ["working", "blocked"]) {
    const p = await stoppedPanel();
    const traced = [];
    p.trace = (x) => traced.push(x);
    draw(p);
    await click("ns-resume-t1");
    globalThis.__stub.agents = [ag("t1", status)];
    await look();
    globalThis.__stub.agents = [ag("t1", "idle")];
    await look(3);
    assert.deepEqual(carried(), []);
    assert.ok(traced.includes(`carry-on not sent: came up ${status} by itself (t1)`), traced.join("; "));
  }
});

test("a second Resume while the first still waits is not refused, and each gets its own words", async () => {
  const p = await stoppedPanel([SID, SID2]);
  draw(p);
  await click("ns-resume-t1");
  draw(p);
  await click("ns-resume-t2");
  assert.deepEqual(sends().map((x) => x[1]), ["t1", "t2"]);
  globalThis.__stub.agents = [ag("t1", "done"), ag("t2", "idle")];
  await look();
  assert.deepEqual(carried().map((x) => x[1]).sort(), ["t1", "t2"]);
});

test("a session that never comes up, a chooser on its screen, or an hc error: a warning, and why in the log", async () => {
  const NOT = "webshop started, but I could not tell it to carry on. Say so in its terminal.";
  const run = async (set) => {
    const p = await stoppedPanel();
    const traced = [];
    p.trace = (x) => traced.push(x);
    draw(p);
    await click("ns-resume-t1");
    set();
    await look(200);
    assert.equal(p.note.text, NOT);
    assert.equal(p.note.level, "warn");
    return traced.at(-1);
  };
  assert.equal(await run(() => {}), "carry-on not sent: it never came up (t1)");
  assert.deepEqual(carried(), []);
  assert.equal(await run(() => {
    globalThis.__stub.agents = [ag("t1")];
    screens.t1 = " 1. Resume from summary\n 2. Resume full session\n\n Enter to select · Esc to cancel\n";
  }), "carry-on not sent: a prompt is on its screen (t1)");
  assert.deepEqual(carried(), []);
  assert.equal(await run(() => {
    globalThis.__stub.agents = [ag("t1")];
    globalThis.__stub.execResult = (cmd, args) => (args.includes("send") ? { code: 1, stderr: "core is away" } : hc(cmd, args));
  }), "carry-on not sent: hc error, core is away (t1)");
});

// ---- the Progress tab ------------------------------------------------------------------------------------------

const progress = (p) => { globalThis.__stub.shared[TAB] = "progress"; draw(p); };

test("Progress: a stopped session is a card there, with Resume, Hide and a click to its terminal", async () => {
  const p = await stoppedPanel();
  progress(p);
  assert.ok(texts().includes("stopped") || texts().includes("STOPPED"), texts().join("|"));
  assert.ok(!texts().some((x) => x.startsWith("Nothing in progress") || x === "No agents running."));
  assert.equal(globalThis.__stub.clicks["ns-resume-t1"], undefined);
  assert.ok(globalThis.__stub.clicks["ns-presume-hide-t1"]);
  await click("ns-pcard-t1");
  assert.deepEqual(globalThis.__stub.runs.at(-1), ["pane.focus", { terminal: "t1" }]);
  await click("ns-presume-t1");
  assert.deepEqual(sends(), [["send", "t1", `claude --resume ${SID}`]]);
});

// One live session "q" without an agent record unless a test adds one.
const live = (status = "idle") => {
  const p = whole();
  globalThis.__stub.agents = [ag("q", status)];
  globalThis.__stub.terminals = [term("q")];
  globalThis.__stub.focus = { terminal: "elsewhere" };
  p.shown = () => null;
  return p;
};
const carryDrawn = () => Boolean(globalThis.__stub.clicks["ns-carry-q"]);

test("Progress: a session that stopped flat has Resume on its small and its open card, and it sends the carry-on", async () => {
  for (const status of ["idle", "done"]) {
    for (const open of [false, true]) {
      const p = live(status);
      if (open) p.opened.add("q");
      progress(p);
      assert.ok(carryDrawn(), `${status}, ${open ? "open" : "small"} card`);
      assert.equal(globalThis.__stub.tips["ns-carry-q"], "Tells this session to check where it stopped and carry on");
      if (open) assert.ok(globalThis.__stub.clicks["ns-goto-q"], "beside Go to this session");
      p.quickSeen?.clear();
      await click("ns-carry-q");
      assert.deepEqual(sends(), [["send", "q", CARRY_ON]]);
    }
  }
});

test("Progress: no Resume for a session at work, with a plan, with a question, or put on Later or completed", async () => {
  const none = (set, status) => {
    for (const open of [false, true]) {
      const p = live(status);
      if (open) p.opened.add("q");
      set(p);
      progress(p);
      assert.equal(carryDrawn(), false);
    }
  };
  none(() => {}, "working");
  none(() => {}, "blocked");
  none((p) => p.recs.set("q.plan", { summary: "x", rows: [{ title: "A", steps: [{ title: "s", st: "todo" }] }] }));
  none((p) => p.recs.set("q", { at: 1, agent: { title: "t", summary: ["s"], questions: [{ question: "Which?", options: [] }], replies: [] } }));
  none((p) => p.declared.set("q", { kind: "answer", text: "Which?", at: 1 }));
  none(() => { globalThis.__stub.shared["next-steps.later"] = { q: { at: Date.now(), status: "idle" } }; });
  none(() => { globalThis.__stub.shared["next-steps.done"] = { q: { all: { at: Date.now(), status: "idle" } } }; });
  none((p) => { p.carrying = new Set(["q"]); });
});

test("stoppedFlat and its quick button", () => {
  const need = { section: "quiet", kind: null };
  assert.equal(stoppedFlat({ status: "idle", need }), true);
  assert.equal(stoppedFlat({ status: "working", need }), false);
  assert.equal(stoppedFlat({ status: "idle", need, planRows: 2 }), false);
  assert.equal(stoppedFlat({ status: "idle", need, pending: { type: "question" } }), false);
  assert.deepEqual(quickActions({ need, status: "idle", flat: true }).map((x) => [x.id, x.send]), [["resume", CARRY_ON], ["goto", undefined]]);
  assert.deepEqual(quickActions({ need, status: "idle" }), []);
});

test("a Progress draw with stopped sessions runs nothing and reads Herdr's lists once", async () => {
  const p = await stoppedPanel([SID, SID2]);
  globalThis.__stub.shared[TAB] = "progress";
  Object.assign(globalThis.__stub, { execs: [], agentsCalls: 0, terminalsCalls: 0, sharedCalls: {} });
  draw(p);
  assert.ok(globalThis.__stub.clicks["ns-presume-t1"] && globalThis.__stub.clicks["ns-presume-t2"]);
  assert.equal(globalThis.__stub.execs.length, 0);
  assert.equal(globalThis.__stub.agentsCalls, 1);
  assert.equal(globalThis.__stub.terminalsCalls, 1);
  assert.equal(globalThis.__stub.sharedCalls[HIDDEN], 1);
});
