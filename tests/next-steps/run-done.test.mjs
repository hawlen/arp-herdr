// A command run from a card reports back (the owner, 2026-12-25): the Run button turns to "Done" by itself when the
// command ends and the agent is told to check and carry on; a "Done" button appears for when the panel cannot see it.
// The draw runs on the stand-in UI modules; the script the new tab runs is run here for real, with bash.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
register("./stub-loader.mjs", import.meta.url);
const { default: Panel } = await import("../../home/mods/next-steps/main.js");
const { statusKey, runStamp, runState, runReport, doneText } = await import("../../home/mods/next-steps/logic.js");

const TAB = "next-steps.tab";
const T = new Proxy({}, { get: () => "#000000" });
const cxOf = () => { const cx = { notified: 0, stop_propagation() {}, notify() { cx.notified++; }, spawn: (f) => f(cx), timer: { after() {} } }; return cx; };
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const whole = () => {
  const p = Object.create(Panel.prototype);
  const boxes = Array.from({ length: 9 }, () => ({ value: () => "", set_value() {}, blur() {}, focus() {} }));
  Object.assign(p, { recs: new Map(), declared: new Map(), sizes: { ctx: 0, ask: 0, room: 0 }, scroll: { viewport_size: () => ({ height: 400 }), scroll_to_item() {} }, trace() {},
    dialog: null, arts: {}, full: new Set(), suggesting: null, custom: {}, customFocus: null, customFor: "", customInputs: boxes, picks: {}, picksFor: "", cards: [],
    busy: false, shownAt: 0, topAt: 0, place: false, text: "", typing: false, note: null, sig: "", top: "", stepFlip: {}, folded: new Set(), opened: new Set(), askedPlan: new Set(), input: {} });
  Object.assign(globalThis.__stub, { runs: [], execs: [], shared: {}, sharedCalls: {}, clicks: {}, kids: [], agents: [], terminals: [], agentsCalls: 0, terminalsCalls: 0 });
  p.look = () => T;
  return p;
};
// One session "q" whose brief asks for `commands`, as herdr-next writes it.
const asking = (commands = ["apply-earlyoom-protect"], status = "idle") => {
  const p = whole();
  globalThis.__stub.agents = [{ address: "q", status, since: 1000, space: "s1" }];
  globalThis.__stub.terminals = [{ address: "q" }];
  p.declared.set("q", { kind: "blocked", text: "Run one command", at: 1500, source: "agent" });
  p.recs.set("q", { at: 7, turn: "turn-1", agent: { kind: "blocked", title: "Run one command", summary: ["a"], questions: [], replies: [], commands, at: 42 } });
  return p;
};
const draw = (p) => {
  globalThis.__stub.shared[TAB] = "next";
  p.shown = () => globalThis.__stub.agents[0];
  globalThis.__stub.clicks = {}; globalThis.__stub.kids = [];
  p.snapshot = { at: Date.now() };
  p.draw({});
  return globalThis.__stub.kids.filter((k) => typeof k === "string");
};
const click = (id, cx = cxOf()) => {
  const h = globalThis.__stub.clicks[id];
  assert.equal(typeof h, "function", `nothing clickable was drawn with the id ${id}; drawn: ${Object.keys(globalThis.__stub.clicks).filter((k) => k.startsWith("ns-cmd")).join(", ")}`);
  h({}, cx);
  return cx;
};
const sends = () => globalThis.__stub.execs.filter((e) => e[0] === "env" && e[1].includes("send")).map((e) => e[1].slice(e[1].indexOf("send") + 1));
const tabs = () => globalThis.__stub.runs.filter((r) => r[0] === "tab.new");
const ran = (p, i, o) => p.recs.set(`q.run${i}`, { brief: "42", i, state: "done", code: 0, term: "t99", at: 5, ...o });

test("logic: a run belongs to one brief, and its state is read from the exit code", () => {
  assert.equal(runStamp({ at: 7, turn: "turn-1", agent: { commands: ["x"], at: 42 } }), "42");
  assert.equal(runStamp({ at: 7, turn: "turn-1", agent: { commands: [], at: 42 } }), "turn-1", "commands read from the message: the turn");
  assert.equal(runStamp(null), "0");
  assert.equal(runState(null, "42"), "none");
  assert.equal(runState({ brief: "41", state: "done", code: 0 }, "42"), "none", "a run of an earlier brief does not count");
  assert.equal(runState({ brief: "42", state: "running", code: null }, "42"), "running");
  assert.equal(runState({ brief: "42", state: "done", code: 0 }, "42"), "ok");
  assert.equal(runState({ brief: "42", state: "told", code: 0 }, "42"), "ok");
  assert.equal(runState({ brief: "42", state: "done", code: 1 }, "42"), "failed");
  assert.equal(runState({ brief: "42", state: "done", code: 130 }, "42"), "stopped");
  assert.equal(runState({ brief: "42", state: "done", code: 129 }, "42"), "stopped");
});

test("logic: what the agent is told, and when nothing is", () => {
  const ok = { brief: "42", state: "done", code: 0, term: "t99" };
  const one = runReport(["sudo true"], [ok], "42");
  assert.equal(one.ok, true);
  assert.match(one.text, /^Done: I ran `sudo true`.*exit code 0.*hc read t99.*carry on\.$/);
  assert.equal(runReport(["sudo true"], [{ ...ok, state: "told" }], "42"), null, "the agent has heard already");
  assert.equal(runReport(["sudo true"], [{ ...ok, state: "running", code: null }], "42"), null);
  assert.equal(runReport(["sudo true"], [{ ...ok, code: 130 }], "42"), null, "stopped by the person: not a result");
  assert.equal(runReport(["sudo true"], [{ ...ok, brief: "41" }], "42"), null);
  assert.equal(runReport(["a", "b"], [ok, null], "42"), null, "the second command is still to run");
  assert.match(runReport(["a", "b"], [{ ...ok, state: "told" }, ok], "42").text, /all 2 commands.*`a`, `b`/);
  const bad = runReport(["a", "b"], [{ ...ok, code: 3 }, null], "42");
  assert.equal(bad.ok, false);
  assert.match(bad.text, /`a`.*failed \(exit code 3\).*hc read t99/);
  assert.match(doneText(["x"]), /^Done, I ran `x`\./);
});

test("the card: Run in new terminal first, no Done button before anything was started", () => {
  const p = asking();
  const kids = draw(p);
  assert.ok(kids.includes("Run in new terminal"));
  assert.equal(globalThis.__stub.clicks["ns-cmd-done-q"], undefined);
});

test("a click on Run opens the tab with the file to report in, and the button says it runs", () => {
  const p = asking();
  draw(p);
  click("ns-cmd-run-q-0");
  assert.equal(tabs().length, 1);
  const { argv, space } = tabs()[0][1];
  assert.equal(space, "s1");
  assert.deepEqual([argv[0], argv[1], argv[3], argv[4], argv[5], argv[6], argv[7]], ["bash", "-c", "run", "apply-earlyoom-protect", "/tmp/stub-home/data/next-steps/q.run0.json", "42", "0"]);
  const kids = draw(p);
  assert.ok(kids.includes("Running in its tab…"), kids.join(" | "));
  assert.ok(!kids.includes("Run in new terminal"));
  assert.equal(typeof globalThis.__stub.clicks["ns-cmd-done-q"], "function", "the Done button is there once it was started");
  click("ns-cmd-run-q-0"); // a second click while it runs
  assert.equal(tabs().length, 1, "not run twice");
});

test("the script the tab runs writes running, then done with the exit code (real bash)", () => {
  const p = asking();
  draw(p);
  click("ns-cmd-run-q-0");
  const script = tabs()[0][1].argv[2];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ns-run-"));
  const file = path.join(dir, "q.run0.json");
  const go = (cmd) => { const r = spawnSync("bash", ["-c", script, "run", cmd, file, "42", "0"], { encoding: "utf8", env: { ...process.env, HC_TERMINAL_ID: "t99" } }); return { r, rec: JSON.parse(fs.readFileSync(file, "utf8")) }; };
  // While it runs, the file says so: the command reads its own report.
  const mid = go(`cat "${file}"`);
  assert.match(mid.r.stdout, /"state":"running","code":null,"term":"t99"/);
  assert.deepEqual({ ...mid.rec, at: 0 }, { brief: "42", i: 0, state: "done", code: 0, term: "t99", at: 0 });
  assert.ok(mid.rec.at > 1e12, "a time in milliseconds");
  const bad = go("echo 'it is' \"quoted\"; false");
  assert.match(bad.r.stdout, /\$ echo 'it is' "quoted"; false\n\nit is quoted/);
  assert.equal(bad.rec.code, 1);
  assert.equal(bad.r.status, 1);
  assert.equal(go("exit 7").rec.code, 7, "a command that exits the shell itself is still reported");
  assert.equal(go("kill -INT $$; sleep 5").rec.code, 130, "Ctrl+C");
  assert.deepEqual(fs.readdirSync(dir), ["q.run0.json"], "no temporary file is left");
  assert.equal(runState(mid.rec, "42"), "ok");
  fs.rmSync(dir, { recursive: true });
});

test("the command ended without an error: the button is Done and the agent is told once", async () => {
  const p = asking();
  ran(p, 0);
  assert.ok(draw(p).includes("✓ Done"));
  const cx = cxOf();
  p.reportRuns(cx); await tick();
  assert.equal(sends().length, 1);
  assert.equal(sends()[0][0], "q");
  assert.match(sends()[0][1], /^Done: I ran `apply-earlyoom-protect`.*hc read t99/);
  assert.equal(p.recs.get("q.run0").state, "told");
  assert.ok(globalThis.__stub.execs.some((e) => e[0] === "/bin/sh" && e[1].includes("/tmp/stub-home/data/next-steps/q.run0.json")), "the file is marked, so a reload does not tell twice");
  p.reportRuns(cx); await tick();
  p.reportRuns(cx); await tick();
  assert.equal(sends().length, 1, "not said again on later ticks");
  const kids = draw(p);
  assert.ok(kids.includes("✓ Done") && kids.includes("The agent was told. It checks and carries on."));
  assert.equal(globalThis.__stub.clicks["ns-cmd-done-q"], undefined);
  click("ns-cmd-run-q-0");
  assert.equal(tabs().length, 0, "a finished command is not run again by a click");
});

test("a reload of the panel: a run the agent heard of is not said again", async () => {
  const p = asking();
  ran(p, 0, { state: "told" });
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 0);
});

test("it failed: the agent hears the exit code, and the button offers another run", async () => {
  const p = asking();
  ran(p, 0, { code: 1 });
  assert.ok(draw(p).includes("Failed (exit 1) · Run again"));
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 1);
  assert.match(sends()[0][1], /failed \(exit code 1\)/);
  click("ns-cmd-run-q-0");
  assert.equal(tabs().length, 1, "Run again runs it");
});

test("stopped with Ctrl+C: nothing is sent, the button offers another run", async () => {
  const p = asking();
  ran(p, 0, { code: 130 });
  assert.ok(draw(p).includes("Stopped · Run again"));
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 0);
});

test("nothing is sent for an earlier brief's run, into a prompt, or to an agent that works already", async () => {
  let p = asking();
  ran(p, 0, { brief: "41" });
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 0, "an earlier brief");
  assert.ok(draw(p).includes("Run in new terminal"));

  p = asking(undefined, "blocked");
  ran(p, 0);
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 0, "a prompt is on its screen");
  assert.equal(p.recs.get("q.run0").state, "done", "it is said when the prompt is gone");

  p = asking(undefined, "working");
  ran(p, 0);
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 0, "the person told it already");
  assert.equal(p.recs.get("q.run0").state, "told");
});

test("two commands: told when both have run, at once when one fails", async () => {
  let p = asking(["a", "b"]);
  ran(p, 0);
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 0, "the second is still to run");
  ran(p, 1);
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 1);
  assert.match(sends()[0][1], /all 2 commands/);
  assert.deepEqual([p.recs.get("q.run0").state, p.recs.get("q.run1").state], ["told", "told"]);

  p = asking(["a", "b"]);
  ran(p, 0, { code: 2 });
  p.reportRuns(cxOf()); await tick();
  assert.match(sends()[0][1], /`a`.*failed \(exit code 2\)/);
});

test("a send that does not get through is tried three times, then left to the Done button", async () => {
  const p = asking();
  ran(p, 0);
  let tried = 0;
  p.send = async () => { tried++; return false; };
  for (let i = 0; i < 6; i++) { p.reportRuns(cxOf()); await tick(); }
  assert.equal(tried, 3);
  assert.equal(p.recs.get("q.run0").state, "done");
  draw(p);
  assert.equal(typeof globalThis.__stub.clicks["ns-cmd-done-q"], "function");
});

test("Copy, run by hand, then Done: the agent is told, and a late end of a run is not said again", async () => {
  const p = asking();
  draw(p);
  click("ns-cmd-copy-q-0"); await tick();
  draw(p);
  click("ns-cmd-done-q"); await tick();
  assert.equal(sends().length, 0, "a button that only just appeared does not take a click yet");
  p.shownAt = 0;
  click("ns-cmd-done-q"); await tick();
  assert.equal(sends().length, 1);
  assert.match(sends()[0][1], /^Done, I ran `apply-earlyoom-protect`\. Check/);
  assert.ok(draw(p).includes("The agent was told. It checks and carries on."));
  ran(p, 0); // a tab that was also started ends afterwards
  p.reportRuns(cxOf()); await tick();
  assert.equal(sends().length, 1);
  assert.equal(p.recs.get("q.run0").state, "told");
});
