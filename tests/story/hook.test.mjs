import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mkRepo, mktmp, git, put, lines, run, hook, blueprintPath, statePath, state, readJson, TERMINAL } from "./_helpers.mjs";

// A repo with a blueprint declared: alpha = src/, beta = docs/
const BP = "[~] alpha | core | 100 | src\n[ ] beta | docs | 50 | docs\n";
function setup(text = BP) {
  const home = mktmp("home"), repo = mkRepo({ "src/a.js": "one\ntwo\n", "docs/readme.md": "r\n", "other/x.txt": "x\n" });
  const r = run(["blueprint", "Job"], { home, cwd: repo, input: text });
  assert.equal(r.status, 0, r.stderr);
  return { home, repo };
}
const send = (ctx, event, payload = {}) => {
  const r = hook(event, { cwd: ctx.repo, ...payload }, { home: ctx.home, cwd: ctx.repo });
  assert.equal(r.status, 0, r.stderr);
  return r;
};
const age = (home, ms = 10000) => {
  const s = state(home); s.measuredAt -= ms; fs.writeFileSync(statePath(home), JSON.stringify(s));
};
const edit = (ctx, rel = "src/a.js") => send(ctx, "PostToolUse", { tool_name: "Edit", tool_input: { file_path: path.join(ctx.repo, rel) } });

test("outside Herdr (no HC_TERMINAL_ID) a hook prints nothing and writes nothing", () => {
  const home = mktmp("home"), repo = mkRepo();
  for (const ev of ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "SessionEnd"]) {
    const r = hook(ev, { tool_name: "Edit" }, { home, cwd: repo, extra: { HC_TERMINAL_ID: null } });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "", ev);
  }
  assert.equal(fs.existsSync(path.join(home, "data")), false);
});

test("SessionStart prints the session text as additional context and no async line", () => {
  const ctx = setup();
  const r = send(ctx, "SessionStart", { source: "startup" });
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
  assert.match(out.hookSpecificOutput.additionalContext, /herdr-build blueprint/);
  assert.equal(r.stdout.trim().split("\n").length, 1);
  assert.equal(state(ctx.home).act, "idle");
});

test("every other event answers {\"async\": true} first", () => {
  const ctx = setup();
  for (const ev of ["UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart", "SubagentStop", "Stop", "PermissionRequest", "Notification", "SessionEnd"]) {
    const r = send(ctx, ev, { tool_name: "Read", tool_input: {} });
    assert.equal(JSON.parse(r.stdout.split("\n")[0]).async, true, ev);
  }
});

test("the act for each event", () => {
  const ctx = setup();
  const act = (ev, payload) => { send(ctx, ev, payload); return state(ctx.home); };
  assert.equal(act("UserPromptSubmit", { prompt: "hi" }).act, "think");
  const pre = (tool, tool_input = {}) => act("PreToolUse", { tool_name: tool, tool_input }).act;
  assert.equal(pre("Read", { file_path: "src/a.js" }), "read");
  assert.equal(pre("Grep"), "read");
  assert.equal(pre("Glob"), "read");
  assert.equal(pre("Edit", { file_path: "src/a.js" }), "write");
  assert.equal(pre("Write", { file_path: "src/a.js" }), "write");
  assert.equal(pre("MultiEdit", { file_path: "src/a.js" }), "write");
  assert.equal(pre("WebFetch"), "web");
  assert.equal(pre("Bash", { command: "npm test" }), "test");
  assert.equal(pre("Bash", { command: "cd x && node --test tests/a.test.mjs" }), "test");
  assert.equal(pre("Bash", { command: "FOO=1 pytest -q" }), "test");
  assert.equal(pre("Bash", { command: "npm run build" }), "build");
  assert.equal(pre("Bash", { command: "pip install foo" }), "build");
  assert.equal(pre("Bash", { command: "git commit -m 'x'" }), "commit");
  assert.equal(pre("Bash", { command: "ls -la" }), "run");
  assert.equal(pre("Bash", { command: "echo \"npm test\"" }), "run", "a test command inside quotes is not a test");
  assert.equal(pre("Bash", { command: "cat <<'EOF'\nnpm test\nEOF" }), "run", "nor inside a heredoc");
  assert.equal(pre("TodoWrite"), "run", "an unrelated tool leaves the act as it was");
  let s = act("PreToolUse", { tool_name: "AskUserQuestion", tool_input: {} });
  assert.deepEqual([s.act, s.waiting], ["ask", true]);
  s = act("PostToolUse", { tool_name: "AskUserQuestion", tool_input: {} });
  assert.deepEqual([s.act, s.waiting], ["think", false]);
  s = act("PermissionRequest", { tool_name: "Bash" });
  assert.deepEqual([s.act, s.waiting], ["ask", true]);
  s = act("PostToolUse", { tool_name: "Bash", tool_input: { command: "ls" } });
  assert.deepEqual([s.act, s.waiting], ["run", false]);
  s = act("Notification", { notification_type: "permission_prompt" });
  assert.deepEqual([s.act, s.waiting], ["ask", true]);
  s = act("Stop", {});
  assert.deepEqual([s.act, s.waiting], ["idle", false]);
  s = act("Notification", { notification_type: "idle_prompt" });
  assert.deepEqual([s.act, s.waiting], ["idle", false], "an idle notice is not a question");
});

test("counters, test result, failures, commit and subagents", () => {
  const ctx = setup();
  send(ctx, "UserPromptSubmit", { prompt: "go" });
  send(ctx, "PostToolUse", { tool_name: "Read", tool_input: { file_path: "src/a.js" } });
  send(ctx, "PostToolUse", { tool_name: "Edit", tool_input: { file_path: "src/a.js" } });
  send(ctx, "PostToolUse", { tool_name: "Edit", tool_input: { file_path: "src/a.js" } });
  send(ctx, "PostToolUse", { tool_name: "Bash", tool_input: { command: "npm test" } });
  let s = state(ctx.home);
  assert.deepEqual(s.counts, { edits: 2, reads: 1, runs: 1, fails: 0 });
  assert.equal(s.test.ok, true);
  assert.equal(typeof s.test.at, "number");
  assert.equal(s.commit, null);
  send(ctx, "PostToolUseFailure", { tool_name: "Bash", tool_input: { command: "npm test" } });
  s = state(ctx.home);
  assert.equal(s.counts.fails, 1);
  assert.equal(typeof s.failAt, "number");
  assert.equal(s.test.ok, false);
  send(ctx, "PostToolUseFailure", { tool_name: "Bash", tool_input: { command: "ls /nope" } });
  assert.equal(state(ctx.home).test.ok, false, "a failed non-test command leaves the test result");
  send(ctx, "PostToolUse", { tool_name: "Bash", tool_input: { command: "git commit -m x" } });
  assert.equal(typeof state(ctx.home).commit.at, "number");
  send(ctx, "SubagentStart", { agent_id: "a1" });
  send(ctx, "SubagentStart", { agent_id: "a2" });
  assert.equal(state(ctx.home).subs, 2);
  send(ctx, "SubagentStop", { agent_id: "a1" });
  send(ctx, "SubagentStop", { agent_id: "a2" });
  send(ctx, "SubagentStop", { agent_id: "a3" });
  assert.equal(state(ctx.home).subs, 0, "never below 0");
  send(ctx, "UserPromptSubmit", { prompt: "again" });
  s = state(ctx.home);
  assert.deepEqual(s.counts, { edits: 0, reads: 0, runs: 0, fails: 0 }, "a prompt resets the counters");
  assert.equal(s.test.ok, false, "but not the test result");
});

test("a subagent's own tool calls do not change the act or the counters", () => {
  const ctx = setup();
  send(ctx, "UserPromptSubmit", {});
  send(ctx, "PreToolUse", { tool_name: "Read", tool_input: { file_path: "src/a.js" } });
  const before = state(ctx.home);
  send(ctx, "PreToolUse", { agent_id: "sub1", tool_name: "Bash", tool_input: { command: "npm test" } });
  send(ctx, "PostToolUse", { agent_id: "sub1", tool_name: "Bash", tool_input: { command: "npm test" } });
  send(ctx, "PostToolUseFailure", { agent_id: "sub1", tool_name: "Edit", tool_input: {} });
  const after = state(ctx.home);
  assert.equal(after.act, "read");
  assert.equal(after.tool, "Read");
  assert.equal(after.test, null);
  assert.equal(after.counts.runs, before.counts.runs);
  assert.equal(after.counts.edits, before.counts.edits);
});

test("path and component: inside the repo, outside it, relative", () => {
  const ctx = setup();
  const at = (tool_input, tool_name = "Edit") => { send(ctx, "PreToolUse", { tool_name, tool_input }); const s = state(ctx.home); return [s.path, s.component, s.tool]; };
  assert.deepEqual(at({ file_path: path.join(ctx.repo, "src/deep/a.js") }), ["src/deep/a.js", "alpha", "Edit"]);
  assert.deepEqual(at({ file_path: path.join(ctx.repo, "docs/readme.md") }, "Read"), ["docs/readme.md", "beta", "Read"]);
  assert.deepEqual(at({ file_path: "src/a.js" }), ["src/a.js", "alpha", "Edit"], "relative to the hook's cwd");
  assert.deepEqual(at({ file_path: path.join(ctx.repo, "other/x.txt") }), ["other/x.txt", null, "Edit"], "in the repo but in no component");
  assert.deepEqual(at({ file_path: "/etc/hosts" }, "Read"), [null, null, "Read"]);
  assert.deepEqual(at({ file_path: path.join(ctx.repo, "../elsewhere/a.js") }), [null, null, "Edit"]);
  assert.deepEqual(at({ command: "ls" }, "Bash"), [null, null, "Bash"]);
});

test("path and component are null without a blueprint, and nothing is measured", () => {
  const home = mktmp("home"), repo = mkRepo();
  hook("PostToolUse", { cwd: repo, tool_name: "Edit", tool_input: { file_path: path.join(repo, "src/a.js") } }, { home, cwd: repo });
  const s = state(home);
  assert.equal(s.path, null);
  assert.equal(s.component, null);
  assert.equal(s.measuredAt, null);
  assert.deepEqual(s.measured, {});
  assert.equal(s.counts.edits, 1);
});

test("measuring counts added lines in tracked and untracked files, per component", () => {
  const ctx = setup();
  fs.appendFileSync(path.join(ctx.repo, "src/a.js"), lines(3, "t"));        // tracked: +3
  put(ctx.repo, "src/new.js", lines(4, "n"));                                // untracked in alpha: +4
  put(ctx.repo, "docs/new.md", "no trailing newline\nline two");             // untracked in beta: 2
  put(ctx.repo, "other/ignored.txt", lines(50));                             // outside every component
  edit(ctx);
  const s = state(ctx.home);
  assert.deepEqual(s.measured, { alpha: 7, beta: 0 }, "docs/new.md is not source code");
  assert.deepEqual(s.measuredAll, { alpha: 7, beta: 2 });
  assert.equal(typeof s.measuredAt, "number");
  assert.equal(s.clean, false);
  assert.equal(s.committedShare, 0);
});

test("measuring only follows a write or a Bash command", () => {
  const ctx = setup();
  fs.appendFileSync(path.join(ctx.repo, "src/a.js"), lines(3));
  send(ctx, "PostToolUse", { tool_name: "Read", tool_input: { file_path: "src/a.js" } });
  assert.equal(state(ctx.home).measuredAt, null);
  send(ctx, "PostToolUse", { tool_name: "Bash", tool_input: { command: "ls" } });
  assert.equal(state(ctx.home).measured.alpha, 3);
});

test("measuring runs at most once every 3 seconds", () => {
  const ctx = setup();
  fs.appendFileSync(path.join(ctx.repo, "src/a.js"), lines(3));
  edit(ctx);
  const first = state(ctx.home);
  assert.equal(first.measured.alpha, 3);
  fs.appendFileSync(path.join(ctx.repo, "src/a.js"), lines(5));
  edit(ctx);
  const second = state(ctx.home);
  assert.equal(second.measured.alpha, 3, "inside 3 s: kept");
  assert.equal(second.measuredAt, first.measuredAt);
  age(ctx.home, 3500);
  edit(ctx);
  assert.equal(state(ctx.home).measured.alpha, 8, "after 3 s: measured again");
});

test("an unmeasurable value stays as it was, never 0: bad base commit, and no repo", () => {
  const ctx = setup();
  fs.appendFileSync(path.join(ctx.repo, "src/a.js"), lines(3));
  edit(ctx);
  assert.equal(state(ctx.home).measured.alpha, 3);
  const bpf = blueprintPath(ctx.home, TERMINAL);
  const bp = readJson(bpf); bp.base.commit = "0".repeat(40); fs.writeFileSync(bpf, JSON.stringify(bp));
  age(ctx.home);
  edit(ctx);
  const s = state(ctx.home);
  assert.equal(s.measured.alpha, 3, "git failed: the old value is kept");
  assert.ok(Date.now() - s.measuredAt < 5000, "the attempt is still counted");
  // blueprint declared outside a git repo: nothing is measured at all
  const home = mktmp("home"), plain = mktmp("plain");
  run(["blueprint", "Job"], { home, cwd: plain, input: BP });
  hook("PostToolUse", { cwd: plain, tool_name: "Edit", tool_input: {} }, { home, cwd: plain });
  const p = state(home);
  assert.equal(p.measuredAt, null);
  assert.deepEqual(p.measured, {});
  assert.equal(p.committedShare, null);
  assert.equal(p.clean, null);
});

test("committedShare is 0 before a commit and 1 after; a later new file lowers it; clean follows", () => {
  const ctx = setup();
  fs.appendFileSync(path.join(ctx.repo, "src/a.js"), lines(6));
  edit(ctx);
  let s = state(ctx.home);
  assert.equal(s.committedShare, 0);
  assert.equal(s.clean, false);
  git(ctx.repo, "add", "-A"); git(ctx.repo, "commit", "-q", "-m", "work");
  age(ctx.home);
  send(ctx, "PostToolUse", { tool_name: "Bash", tool_input: { command: "git commit -m work" } });
  s = state(ctx.home);
  assert.equal(s.committedShare, 1);
  assert.equal(s.clean, true);
  assert.equal(s.measured.alpha, 6, "committed lines still count from the base");
  put(ctx.repo, "src/more.js", lines(6));
  age(ctx.home);
  edit(ctx, "src/more.js");
  s = state(ctx.home);
  assert.equal(s.committedShare, 0.5);
  assert.equal(s.clean, false);
});

test("committedShare is null when nothing is added", () => {
  const ctx = setup();
  edit(ctx);
  const s = state(ctx.home);
  assert.deepEqual(s.measured, { alpha: 0, beta: 0 });
  assert.equal(s.committedShare, null);
  assert.equal(s.clean, true);
});

test("PRIVACY: the state file holds no prompt, command, absolute path or contents", () => {
  const ctx = setup();
  const SECRET = "SECRET-TOKEN-123";
  const abs = `/home/user/private/${SECRET}/notes.txt`;
  send(ctx, "SessionStart", { source: "startup", prompt: SECRET });
  send(ctx, "UserPromptSubmit", { prompt: `please use ${SECRET} at ${abs}` });
  const cmds = [`deploytool --header "Authorization: ${SECRET}" ${abs}`, `npm test -- --token ${SECRET} ${ctx.repo}/src/a.js`, `git commit -m "${SECRET}"`, `cat <<'EOF'\n${SECRET}\nEOF`];
  for (const command of cmds) {
    for (const ev of ["PreToolUse", "PostToolUse", "PostToolUseFailure"]) send(ctx, ev, { tool_name: "Bash", tool_input: { command, description: SECRET } });
  }
  fs.appendFileSync(path.join(ctx.repo, "src/a.js"), `const key = "${SECRET}";\n`);
  for (const ev of ["PreToolUse", "PostToolUse"]) {
    send(ctx, ev, { tool_name: "Edit", tool_input: { file_path: path.join(ctx.repo, "src/a.js"), old_string: SECRET, new_string: SECRET } });
    send(ctx, ev, { tool_name: "Read", tool_input: { file_path: `/etc/${SECRET}` } });
    send(ctx, ev, { tool_name: "Grep", tool_input: { pattern: SECRET, path: ctx.repo } });
  }
  send(ctx, "PermissionRequest", { tool_name: "Bash", tool_input: { command: cmds[0] } });
  send(ctx, "Notification", { notification_type: "permission_prompt", message: SECRET });
  send(ctx, "Stop", { last_assistant_message: SECRET });
  const text = fs.readFileSync(statePath(ctx.home), "utf8");
  assert.ok(text.length > 100, "a state was written");
  assert.equal(text.includes(SECRET), false, "secret");
  assert.equal(text.includes(ctx.repo), false, "repo absolute path");
  assert.equal(text.includes("/home/user"), false);
  assert.equal(text.includes("/etc"), false);
  assert.equal(text.includes("deploytool"), false, "command text");
  const strings = [];
  (function walk(v) { if (typeof v === "string") strings.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); })(JSON.parse(text));
  assert.deepEqual(strings.filter((x) => x.startsWith("/")), []);
  // exactly the fields of the design note
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ["act", "at", "clean", "commit", "committedShare", "component", "counts", "failAt", "measured", "measuredAll", "measuredAt", "path", "since", "subs", "terminal", "test", "tool", "v", "waiting"]);
  assert.equal(fs.readdirSync(path.dirname(statePath(ctx.home))).filter((f) => /tmp|lock/.test(f)).length, 0, "no tmp or lock file left");
});

test("SessionEnd removes the state file and keeps the blueprint", () => {
  const ctx = setup();
  send(ctx, "UserPromptSubmit", {});
  assert.ok(fs.existsSync(statePath(ctx.home)));
  send(ctx, "SessionEnd", {});
  assert.equal(fs.existsSync(statePath(ctx.home)), false);
  assert.ok(fs.existsSync(blueprintPath(ctx.home, TERMINAL)));
});

test("garbage on stdin never produces a non-zero exit", () => {
  const ctx = setup();
  const garbage = ["", "not json", "{", "[]", "null", "123", '"str"', '{"tool_input": 5, "tool_name": {"a":1}, "agent_id": 7, "cwd": 3}', "\u0000\u0001ÿ", "x".repeat(200000)];
  for (const ev of ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart", "SubagentStop", "Stop", "PermissionRequest", "Notification", "SessionEnd", "NoSuchEvent"]) {
    for (const raw of garbage) {
      const r = hook(ev, {}, { home: ctx.home, cwd: ctx.repo, raw });
      assert.equal(r.status, 0, `${ev} <- ${raw.slice(0, 20)}`);
    }
  }
  // a corrupt state file and a corrupt blueprint are survived too
  fs.writeFileSync(statePath(ctx.home), "{{{ not json");
  fs.writeFileSync(blueprintPath(ctx.home, TERMINAL), "[1,2");
  send(ctx, "PostToolUse", { tool_name: "Edit", tool_input: { file_path: "src/a.js" } });
  assert.equal(state(ctx.home).counts.edits, 1);
  // an unwritable home does not fail the hook either
  const blocked = mktmp("blocked"); fs.writeFileSync(path.join(blocked, "data"), "a file where a folder should be");
  assert.equal(hook("Stop", {}, { home: blocked, cwd: ctx.repo }).status, 0);
});
