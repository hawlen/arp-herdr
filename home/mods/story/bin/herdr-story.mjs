#!/usr/bin/env node
// herdr-story: the command line and Claude Code hook of Story (mods/story), part of this setup.
//
// Two files per terminal in <herdr app home>/data/story/ (key = the terminal id with every character
// outside [A-Za-z0-9_.-] replaced by "_"):
//   <key>.blueprint.json   written by `herdr-story blueprint` (the agent's declared build, base commit, slots)
//   <key>.state.json       written by the hook (what the agent is doing, lines measured per component)
//
//   herdr-story blueprint "<title>" [--design <name>] <<'EOF'      the agent declares the build
//       [ ] name | kind | estimated lines | paths                  ([ ] planned [~] work [x] done [!] stuck)
//   (agents are told the name `herdr-build`, an alias of this script: both names behave the same)
//   herdr-story show [terminal]     the stored blueprint and state as JSON
//   herdr-story context             the text the agent is told at the start of a session
//   herdr-story clear               remove both files of this terminal
//   herdr-story city                the City: collects every project (git: head, first commit, files, lines; the
//                                   usage records; the blueprints) into <home>/data/story/city.json, prints one line
//   herdr-story hook <Event>        Claude Code hook (stdin: the hook's JSON). Events handled:
//       SessionStart UserPromptSubmit PreToolUse PostToolUse PostToolUseFailure SubagentStart
//       SubagentStop Stop PermissionRequest Notification SessionEnd
// Outside Herdr (no HC_TERMINAL_ID) the hook does nothing. It never fails a session: any error ends
// with exit 0. Privacy: the state file holds tool names, repo-relative paths, counters and times, never
// prompt text, command text, file contents or absolute paths.

import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseBlueprint, withBase, componentOfPath } from "../blueprint.js";
import { assign } from "../slots.js";
import { buildCity, isCode, COUNTING, EMPTY_TREE } from "../city.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const home = flag("--home") || process.env.HERDR_APP_HOME || path.resolve(HERE, "../../..");
const design = flag("--design");
const terminal = process.env.HC_TERMINAL_ID || null;
export const statusKey = (address) => String(address).replace(/[^\w.-]/g, "_");
const dirOf = () => path.join(home, "data/story");
const blueprintFile = (t) => path.join(dirOf(), `${statusKey(t)}.blueprint.json`);
const stateFile = (t) => path.join(dirOf(), `${statusKey(t)}.state.json`);

const MEASURE_EVERY_MS = 3000;
const GIT_TIMEOUT_MS = 2000;
const CITY_GIT_TIMEOUT_MS = 5000;
const CITY_EVERY_MS = 10 * 60 * 1000;
const cityFile = () => path.join(dirOf(), "city.json");
const buildsFile = () => path.join(dirOf(), "builds.json");
const BUILDS_EVERY_MS = 60 * 1000;

export const CONTEXT = [
  "Herdr's Build tab (BuildGame) shows the person your build as a building going up in the project's village.",
  "When you start a build of more than one component, declare its blueprint once, and again whenever a mark changes:",
  "`herdr-build blueprint \"<what is being built>\" <<'EOF'` then one line per component",
  "`[ ] name | kind | estimated lines | paths` and `EOF`. Marks: `[ ]` planned, `[~]` in work, `[x]` done, `[!]`",
  "stuck. Kinds: data, core, ui, api, config, test, docs. Paths are files or folders in the repo, comma separated.",
  "Always send the whole blueprint. Estimates may be rough; the building follows the lines you really write.",
].join("\n");

// ---------- small helpers ----------
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
function writeAtomic(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, f);
}
// JSON that is safe as the body of a script: no literal "</script>" and no line separators.
const scriptJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
// <f> = "window.<name> = <json>;\n", for the 3D page (a file:// page cannot fetch JSON, it loads this as a script).
function writeScriptData(f, name, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `window.${name} = ${scriptJson(v)};\n`);
  fs.renameSync(tmp, f);
}
// ---------- the builds record (data/story/builds.json, v 1) ----------
// One entry per declared build: {id, root, title, design, base: {commit, at}, startedAt, lastAt, terminal, est, measured,
// parts: {done, total}, finished, measuredAt}. id = a short hash of repo root, title and the base's time. A broken or
// missing file counts as empty and is rewritten (a broken one is first moved aside to builds.json.corrupt).
export const buildId = (root, title, baseAt) => createHash("sha1").update(`${root}\0${title}\0${baseAt ?? ""}`).digest("hex").slice(0, 12);
function readBuilds() {
  const f = buildsFile();
  const j = readJson(f);
  if (j && typeof j === "object" && !Array.isArray(j) && Array.isArray(j.builds)) return j.builds.filter((b) => b && typeof b === "object" && !Array.isArray(b) && typeof b.id === "string");
  try { if (fs.existsSync(f)) fs.renameSync(f, `${f}.corrupt`); } catch {}
  return [];
}
const partsOf = (bp) => ({ done: bp.components.filter((c) => c.mark === "done").length, total: bp.components.length });
// Creates or updates the build the blueprint `bp` declares. patch(entry) may change it further. Never throws.
function upsertBuild(bp, terminalId, now, patch) {
  try {
    const root = bp?.base?.root;
    if (!root || typeof bp.title !== "string" || !Array.isArray(bp.components) || !bp.components.length) return;
    const id = buildId(root, bp.title, bp.base.at);
    withLock(buildsFile(), () => {
      const list = readBuilds();
      let b = list.find((x) => x.id === id);
      if (!b) {
        b = { id, root, title: bp.title, design: null, base: { commit: bp.base.commit ?? null, at: bp.base.at ?? null }, startedAt: bp.base.at ?? now, lastAt: now, terminal: terminalId, est: 0, measured: null, measuredAll: null, parts: { done: 0, total: 0 }, finished: false, measuredAt: null };
        list.push(b);
      }
      b.terminal = terminalId;
      b.est = bp.components.reduce((n, c) => n + (Number.isFinite(c.est) ? c.est : 0), 0);
      b.parts = partsOf(bp);
      b.finished = b.parts.total > 0 && b.parts.done === b.parts.total;
      patch(b);
      writeAtomic(buildsFile(), { v: 1, builds: list });
    });
  } catch {}
}
// The build's sums from the kept per-component numbers: null while any component of the blueprint is unmeasured.
function sumsOf(bp, st) {
  const one = (map) => {
    let n = 0;
    for (const c of bp.components) {
      const v = map && typeof map === "object" ? map[c.id] : null;
      if (!Number.isFinite(v)) return null;
      n += v;
    }
    return n;
  };
  return { sum: one(st.measured), sumAll: one(st.measuredAll) };
}
// The hook measured: write the sum, the parts and the time, at most once a minute per build.
function recordMeasure(bp, st, terminalId, now) {
  try {
    const root = bp?.base?.root;
    if (!root || typeof bp.title !== "string") return;
    const prior = readJson(buildsFile())?.builds;
    const had = Array.isArray(prior) ? prior.find((x) => x && x.id === buildId(root, bp.title, bp.base.at)) : null;
    if (had && typeof had.measuredAt === "number" && now >= had.measuredAt && now - had.measuredAt < BUILDS_EVERY_MS) return;
    const { sum, sumAll } = sumsOf(bp, st);
    upsertBuild(bp, terminalId, now, (b) => { b.measured = sum; b.measuredAll = sumAll; b.measuredAt = now; b.lastAt = now; if (!b.design && typeof bp.design === "string") b.design = bp.design; });
  } catch {}
}

const unlink = (f) => { try { fs.unlinkSync(f); } catch {} };
const wait = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };

// Piped, socket or file stdin only (a hook child gets a pipe or socket): a terminal or /dev/null gives "".
function stdinText() {
  try {
    if (process.stdin.isTTY) return "";
    const st = fs.fstatSync(0);
    if (!st.isFIFO() && !st.isFile() && !st.isSocket()) return ""; // not /dev/null
    return fs.readFileSync(0, "utf8");
  } catch { return ""; }
}
function stdinJson() {
  try {
    const v = JSON.parse(stdinText() || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

// One writer at a time per terminal (hooks overlap). Waits up to 3 s, then goes on without the lock.
function withLock(f, fn) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const lock = `${f}.lock`;
  let fd = null;
  const t0 = Date.now();
  for (;;) {
    try { fd = fs.openSync(lock, "wx"); break; } catch (e) {
      if (e.code !== "EEXIST") break;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 8000) { unlink(lock); continue; } } catch {}
      if (Date.now() - t0 > 3000) break;
      wait(15);
    }
  }
  try { return fn(); } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} unlink(lock); }
  }
}

// ---------- git ----------
// stdout of a git call, or null when it failed or timed out. Never throws.
function git(args, cwd, timeout = GIT_TIMEOUT_MS) {
  try {
    const r = spawnSync("git", ["--literal-pathspecs", ...args], {
      cwd, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, stdio: ["ignore", "pipe", "ignore"],
    });
    if (r.error || r.status !== 0 || typeof r.stdout !== "string") return null;
    return r.stdout;
  } catch { return null; }
}

// "added\tdeleted\tpath\0..." -> [{file, added}] (binary files, shown as "-", are left out)
function parseNumstatZ(out) {
  const files = [];
  for (const rec of out.split("\0")) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(rec);
    if (m && m[1] !== "-") files.push({ file: m[3], added: Number(m[1]) });
  }
  return files;
}

// Lines of an untracked text file; null when it is binary, too big or not a plain file.
function countLines(abs) {
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile() || st.size > 5 * 1024 * 1024) return null;
    const buf = fs.readFileSync(abs);
    if (buf.length === 0) return 0;
    if (buf.subarray(0, 8000).includes(0)) return null;
    let n = 0;
    for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
    return buf[buf.length - 1] === 10 ? n : n + 1;
  } catch { return null; }
}

// Lines added per component since the base commit. Fills `st` only with what could be measured.
function measure(st, bp, now) {
  const root = bp?.base?.root;
  const base = bp?.base?.commit;
  if (!root || !base || !Array.isArray(bp.components)) return;
  st.measuredAt = now; // an attempt counts, so a failing git is not retried at once
  const specs = [...new Set(bp.components.flatMap((c) => (c.paths || []).map((p) => (p === "" ? "." : p))))];
  if (!specs.length) return;
  const diff = git(["diff", "--numstat", "-z", "--no-renames", base, "--", ...specs], root);
  const others = git(["ls-files", "--others", "--exclude-standard", "-z", "--", ...specs], root);
  if (diff === null || others === null) return;
  const measured = {}, measuredAll = {};
  for (const c of bp.components) { measured[c.id] = 0; measuredAll[c.id] = 0; }
  let total = 0;
  const add = (file, n) => {
    const id = componentOfPath(bp, file);
    if (id === null || !(id in measured)) return;
    measuredAll[id] += n; total += n;
    if (isCode(file)) measured[id] += n; // only the project's own source counts as the build's lines
  };
  for (const { file, added } of parseNumstatZ(diff)) add(file, added);
  for (const file of others.split("\0")) {
    if (!file) continue;
    const n = countLines(path.join(root, file));
    if (n !== null) add(file, n);
  }
  st.measured = measured;
  st.measuredAll = measuredAll;
  const committedOut = git(["diff", "--numstat", "-z", "--no-renames", base, "HEAD", "--", ...specs], root);
  if (committedOut !== null) {
    let committed = 0;
    for (const { file, added } of parseNumstatZ(committedOut)) if (componentOfPath(bp, file) !== null) committed += added;
    st.committedShare = total > 0 ? Math.round(Math.min(1, committed / total) * 10000) / 10000 : null;
  }
  const status = git(["status", "--porcelain", "-z", "--", ...specs], root);
  if (status !== null) st.clean = status === "";
}

// ---------- what a tool is ----------
const READ = new Set(["Read", "Grep", "Glob", "LS", "NotebookRead", "LSP", "ToolSearch"]);
const WRITE = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const WEB = new Set(["WebSearch", "WebFetch"]);

// Only real commands count: heredoc bodies and quoted strings are dropped, a command must start the
// line or follow ; & | (
const AT = String.raw`(?:^|[;&|(]\s*)(?:\w+=\S+\s+)*`;
const TEST_RE = new RegExp(AT + String.raw`(?:(?:npm|pnpm|yarn|bun|bunx|npx)\s+(?:run\s+)?(?:test|vitest|jest|playwright)|vitest|jest|pytest|(?:python3?\s+-m\s+)pytest|playwright\s+test|cargo\s+test|go\s+test|rspec|phpunit|mix\s+test|deno\s+test|node\s+(?:\S+\s+)*--test|make\s+test|ctest|tox)\b`, "m");
const BUILD_RE = new RegExp(AT + String.raw`(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|install|i|ci|add)|make|cmake|cargo\s+(?:build|check|install)|go\s+build|tsc|vite\s+build|webpack|next\s+build|pip3?\s+install|uv\s+(?:sync|pip)|poetry\s+install|bundle\s+install|gradle|mvn|docker\s+build|nix\s+build|nix-build|nixos-rebuild)\b`, "m");
const COMMIT_RE = new RegExp(AT + String.raw`git\s+(?:-C\s+\S+\s+)?commit\b`, "m");

function classifyBash(cmd) {
  if (typeof cmd !== "string") return "run";
  let c = cmd.replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\b/g, " ");
  c = c.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");
  if (COMMIT_RE.test(c)) return "commit";
  if (TEST_RE.test(c)) return "test";
  if (BUILD_RE.test(c)) return "build";
  return "run";
}

// { act, kind } of one tool call; act is null when the tool leaves the scene as it is.
function toolInfo(ev) {
  const tool = typeof ev.tool_name === "string" ? ev.tool_name : "";
  if (WRITE.has(tool)) return { tool, act: "write", kind: "write" };
  if (READ.has(tool)) return { tool, act: "read", kind: "read" };
  if (tool === "Bash") { const k = classifyBash(ev.tool_input?.command); return { tool, act: k, kind: k }; }
  if (tool === "AskUserQuestion") return { tool, act: "ask", kind: "ask" };
  if (WEB.has(tool) || (tool.startsWith("mcp__") && /search|fetch|scrape|exa|firecrawl|context7|docs/.test(tool))) return { tool, act: "web", kind: "web" };
  return { tool, act: null, kind: "other" };
}

// The file a tool touched, relative to the repo root; null when there is none or it is outside.
function relPathOf(ev, root) {
  try {
    if (!root) return null;
    const ti = ev.tool_input && typeof ev.tool_input === "object" ? ev.tool_input : {};
    const tool = ev.tool_name;
    const raw = typeof ti.file_path === "string" ? ti.file_path
      : typeof ti.notebook_path === "string" ? ti.notebook_path
      : (tool === "Grep" || tool === "Glob" || tool === "LS") && typeof ti.path === "string" ? ti.path : null;
    if (!raw) return null;
    const cwd = typeof ev.cwd === "string" && path.isAbsolute(ev.cwd) ? ev.cwd : root;
    const abs = path.resolve(cwd, raw);
    const roots = [root];
    try { const real = fs.realpathSync(root); if (real !== root) roots.push(real); } catch {}
    for (const r of roots) {
      const rel = path.relative(r, abs);
      if (rel === "" || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) continue;
      return rel.split(path.sep).join("/");
    }
    return null;
  } catch { return null; }
}

// ---------- the state ----------
function blankState(t) {
  return {
    v: 1, terminal: t, at: 0, act: "idle", since: 0, tool: null, path: null, component: null,
    counts: { edits: 0, reads: 0, runs: 0, fails: 0 }, failAt: null, subs: 0, waiting: false,
    test: null, commit: null, measured: {}, measuredAll: {}, measuredAt: null, committedShare: null, clean: null,
  };
}
function loadState(t) {
  const blank = blankState(t);
  const old = readJson(stateFile(t));
  if (!old || typeof old !== "object" || Array.isArray(old)) return blank;
  const st = { ...blank, ...old, terminal: t, v: 1 };
  st.counts = { ...blank.counts, ...(old.counts && typeof old.counts === "object" ? old.counts : {}) };
  if (!st.measured || typeof st.measured !== "object" || Array.isArray(st.measured)) st.measured = {};
  if (!st.measuredAll || typeof st.measuredAll !== "object" || Array.isArray(st.measuredAll)) st.measuredAll = {};
  return st;
}

// Applies one hook event to the state. ev is the hook's JSON; nothing of it is kept except what is named here.
function step(st, event, ev, bp, now) {
  const root = bp?.base?.root ?? null;
  const sub = typeof ev.agent_id === "string" && ev.agent_id !== "";
  const setAct = (a) => { if (st.act !== a) { st.act = a; st.since = now; } };
  const point = (info) => {
    st.tool = info.tool || null;
    st.path = relPathOf(ev, root);
    st.component = st.path !== null && bp ? componentOfPath(bp, st.path) : null;
  };
  const askOpen = () => { st.waiting = true; setAct("ask"); };
  const askClosed = (fallback) => { if (st.waiting || st.act === "ask") { st.waiting = false; setAct(fallback); } };
  let measureWanted = false;

  switch (event) {
    case "SessionStart":
      if (ev.source !== "compact" && ev.source !== "resume") {
        Object.assign(st, blankState(st.terminal), { measured: st.measured, measuredAll: st.measuredAll, measuredAt: st.measuredAt, committedShare: st.committedShare, clean: st.clean });
        st.since = now;
      }
      break;
    case "PermissionRequest": askOpen(); break;
    case "Notification":
      if (ev.notification_type === "permission_prompt" || ev.notification_type === "elicitation_dialog") askOpen();
      break;
    case "SubagentStart": st.subs += 1; break;
    case "SubagentStop": st.subs = Math.max(0, st.subs - 1); break;
    case "UserPromptSubmit":
      st.counts = { edits: 0, reads: 0, runs: 0, fails: 0 };
      st.waiting = false;
      st.tool = null; st.path = null; st.component = null;
      setAct("think");
      break;
    case "PreToolUse": {
      if (sub) break;
      const info = toolInfo(ev);
      if (info.kind === "ask") askOpen(); else { st.waiting = false; if (info.act) setAct(info.act); }
      point(info);
      break;
    }
    case "PostToolUse": {
      const info = toolInfo(ev);
      if (!sub) {
        if (info.kind === "write") st.counts.edits += 1;
        else if (info.kind === "read") st.counts.reads += 1;
        else if (["test", "build", "commit", "run"].includes(info.kind)) st.counts.runs += 1;
        if (info.kind === "test") st.test = { ok: true, at: now };
        if (info.kind === "commit") st.commit = { at: now };
        point(info);
      }
      askClosed(!sub && info.act && info.act !== "ask" ? info.act : "think");
      measureWanted = info.kind === "write" || info.tool === "Bash";
      break;
    }
    case "PostToolUseFailure": {
      const info = toolInfo(ev);
      if (!sub) {
        st.counts.fails += 1;
        st.failAt = now;
        if (info.kind === "test") st.test = { ok: false, at: now };
        point(info);
      } else { st.counts.fails += 1; st.failAt = now; }
      askClosed("think");
      break;
    }
    case "Stop":
      st.subs = 0; st.waiting = false; setAct("idle");
      measureWanted = true;
      break;
    default: break;
  }
  st.at = now;
  if (measureWanted && bp && (st.measuredAt === null || now - st.measuredAt >= MEASURE_EVERY_MS)) measure(st, bp, now);
}

// ---------- the hook ----------
function hook(arg) {
  if (!terminal) return;
  if (process.env.HERDR_STATUS_CHILD || process.env.HERDR_NEXT_CHILD || process.env.HERDR_STORY_CHILD) return;
  const ev = stdinJson();
  const event = typeof arg === "string" && arg ? arg : typeof ev.hook_event_name === "string" ? ev.hook_event_name : "";
  if (event === "SessionStart") {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: CONTEXT } }));
  } else {
    console.log(JSON.stringify({ async: true }));
  }
  if (!event) return;
  const sf = stateFile(terminal);
  if (event === "SessionEnd") return withLock(sf, () => unlink(sf));
  const bp = readJson(blueprintFile(terminal));
  let measured = null;
  const now = Date.now();
  withLock(sf, () => {
    const st = loadState(terminal);
    const before = st.measured;
    step(st, event, ev, bp, now);
    writeAtomic(sf, st);
    if (st.measured !== before && bp) measured = st; // measure() ran and git answered
  });
  if (measured) recordMeasure(bp, measured, terminal, now);
  if (event === "Stop") cityIfStale();
}

// ---------- the City ----------
// The owner's design choices: data/story/designs.json (written by the Build tab's picker). Missing or corrupt: none.
const designsFile = () => path.join(dirOf(), "designs.json");
// The designs the mod can draw: the keys of kit/designs/index.js (written by tools/story-art/export_kit.mjs). With no
// index, only the cottage. Loaded only by the `city` command (the hook never pays for it).
async function knownDesigns() {
  try {
    const m = await import(new URL("../kit/designs/index.js", import.meta.url).href);
    const names = Object.keys(m.default ?? {});
    return names.includes("cottage") ? names : ["cottage", ...names];
  } catch { return ["cottage"]; }
}

const NO_GIT ={ head: null, firstCommit: null, files: null, ext: null, lines: null, allLines: null, codeFiles: null };

// What git says of one repo root, each call with a 5 s timeout; a part that failed is null.
function gitFacts(root, head) {
  const g = { ...NO_GIT, head };
  const roots = git(["rev-list", "--max-parents=0", "HEAD"], root, CITY_GIT_TIMEOUT_MS);
  if (roots !== null) g.firstCommit = roots.split("\n").map((l) => l.trim()).filter(Boolean).sort()[0] ?? null;
  const ls = git(["ls-files", "-z"], root, CITY_GIT_TIMEOUT_MS);
  if (ls !== null) {
    const names = ls.split("\0").filter(Boolean);
    g.files = names.length;
    const by = {}; // dominant language: the code files only
    for (const n of names) {
      if (!isCode(n)) continue;
      const e = n.slice(n.lastIndexOf(".") + 1).toLowerCase();
      by[e] = (by[e] || 0) + 1;
    }
    g.ext = Object.entries(by).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
  }
  // one call: added lines per tracked text file against the empty tree; lines = the code files only
  const stat = git(["diff", "--numstat", "-z", "--no-renames", EMPTY_TREE, "HEAD"], root, CITY_GIT_TIMEOUT_MS);
  if (stat !== null) {
    g.lines = 0; g.allLines = 0; g.codeFiles = 0;
    for (const { file, added } of parseNumstatZ(stat)) {
      g.allLines += added;
      if (isCode(file)) { g.lines += added; g.codeFiles += 1; }
    }
  }
  return g;
}

function collectCity(designs = ["cottage"]) {
  const t0 = Date.now();
  const f = cityFile();
  fs.mkdirSync(dirOf(), { recursive: true });
  const lock = `${f}.lock`;
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 5 * 60 * 1000) unlink(lock); } catch {}
  let fd;
  try { fd = fs.openSync(lock, "wx"); } catch { return "city: another collector is running"; }
  try {
    const usageDir = path.join(home, "data/usage");
    const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
    const usage = { cache: obj(readJson(path.join(usageDir, "cache.json"))), repos: obj(readJson(path.join(usageDir, "repos.json"))), commits: obj(readJson(path.join(usageDir, "commits.json"))) };
    const buildList = readJson(buildsFile())?.builds;
    const builds = Array.isArray(buildList) ? buildList : [];
    const blueprints = [];
    try {
      for (const n of fs.readdirSync(dirOf()).sort()) {
        if (!n.endsWith(".blueprint.json")) continue;
        const b = readJson(path.join(dirOf(), n));
        const root = typeof b?.base?.root === "string" ? b.base.root : null;
        if (root) blueprints.push({ root, design: typeof b.design === "string" ? b.design : null, at: typeof b.at === "number" ? b.at : null, baseAt: typeof b.base.at === "number" ? b.base.at : null });
      }
    } catch {}
    const prev = obj(readJson(f));
    const sameRule = prev.counting === COUNTING; // a city counted by another rule is recounted once
    const prevByRoot = new Map((Array.isArray(prev.projects) ? prev.projects : []).filter((p) => p && typeof p.root === "string").map((p) => [p.root, p]));
    const wanted = new Set([...Object.values(usage.repos), ...blueprints.map((b) => b.root), ...builds.map((b) => b && b.root)].filter((r) => typeof r === "string" && path.isAbsolute(r)).map((r) => (r.length > 1 ? r.replace(/\/+$/, "") : r)));
    const roots = [], gits = {};
    for (const root of [...wanted].sort()) {
      let exists = false;
      try { exists = fs.statSync(root).isDirectory(); } catch {}
      const old = prevByRoot.get(root);
      if (!exists && !old) continue; // gone and never in the city: not a building
      roots.push(root);
      const kept = old ? { head: old.head ?? null, firstCommit: old.firstCommit ?? null, files: old.files ?? null, ext: old.ext ?? null, lines: old.lines ?? null, allLines: old.allLines ?? null, codeFiles: old.codeFiles ?? null } : null;
      if (!exists) { gits[root] = kept; continue; }
      const head = git(["rev-parse", "HEAD"], root, CITY_GIT_TIMEOUT_MS);
      const h = head ? head.trim() : null;
      if (kept && sameRule && (h === null || (kept.head === h && kept.lines !== null))) gits[root] = kept; // HEAD unmoved, or git silent: the last numbers stand
      else gits[root] = h ? gitFacts(root, h) : { ...NO_GIT };
    }
    const choices = readJson(designsFile()); // buildCity cleans it: anything malformed is no choice
    const city = buildCity(prev, { roots, git: gits, usage, blueprints, builds, choices, designs }, Date.now());
    writeAtomic(f, city);
    writeScriptData(path.join(dirOf(), "city-data.js"), "STORY_CITY", city);
    const streets = new Set(city.projects.map((p) => p.street)).size;
    const lines = city.projects.reduce((n, p) => n + (p.lines || 0), 0);
    const n = city.projects.length;
    return `city: ${n} project${n === 1 ? "" : "s"}, ${streets} street${streets === 1 ? "" : "s"}, ${lines.toLocaleString("en-US")} lines`;
  } finally { try { fs.closeSync(fd); } catch {} unlink(lock); }
}

// From the hook's Stop: start a collector in the background when the city file is older than 10 minutes.
function cityIfStale() {
  try {
    const at = readJson(cityFile())?.at;
    if (typeof at === "number" && Date.now() >= at && Date.now() - at < CITY_EVERY_MS) return;
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "city", "--home", home], {
      detached: true, stdio: "ignore", env: { ...process.env, HERDR_STORY_CHILD: "1" },
    });
    child.on("error", () => {});
    child.unref();
  } catch {}
}

// ---------- the commands ----------
// A declare forgets the kept measured numbers of every component that is new or whose paths changed (null until the
// next measure). Returns the build's sums from what is kept (null while one is missing), or null when there is no state.
function dropStale(prev, stored, t) {
  try {
    const sf = stateFile(t);
    return withLock(sf, () => {
      const st = readJson(sf);
      if (!st || typeof st !== "object" || Array.isArray(st)) return null;
      const was = new Map((Array.isArray(prev?.components) ? prev.components : []).map((c) => [c.id, JSON.stringify(c.paths ?? [])]));
      const keep = (map) => {
        const out = {};
        for (const c of stored.components) {
          const v = map && typeof map === "object" ? map[c.id] : null;
          out[c.id] = was.get(c.id) === JSON.stringify(c.paths ?? []) && Number.isFinite(v) ? v : null;
        }
        return out;
      };
      st.measured = keep(st.measured);
      st.measuredAll = keep(st.measuredAll);
      const sums = sumsOf(stored, st);
      if (sums.sum === null) st.measuredAt = null; // measure again at the next event
      writeAtomic(sf, st);
      return sums;
    });
  } catch { return null; }
}
function declare() {
  if (!terminal) { console.error("herdr-story: not inside a Herdr terminal (HC_TERMINAL_ID is not set)."); process.exit(1); }
  const title = argv.slice(1).join(" ").trim();
  const { blueprint, errors, warnings } = parseBlueprint(title, stdinText());
  for (const w of warnings) console.error(`warning: ${w}`);
  if (errors.length || !blueprint) {
    for (const e of errors) console.error(`herdr-story: ${e}`);
    console.error('herdr-story: nothing was stored. Usage: herdr-story blueprint "<title>" <<\'EOF\' with lines like "[ ] name | kind | estimated lines | paths" EOF');
    process.exit(1);
  }
  const cwd = process.cwd();
  const top = git(["rev-parse", "--show-toplevel"], cwd);
  const root = top ? top.trim() : null;
  const head = root ? git(["rev-parse", "HEAD"], cwd) : null;
  const newBase = { commit: head ? head.trim() : null, root, at: Date.now() };
  const prev = readJson(blueprintFile(terminal));
  let bp = withBase(blueprint, prev, newBase);
  // a kept base that never had a commit (empty repo then) gives way to a real one
  if (bp && bp.base && bp.base.commit === null && newBase.commit !== null) bp = { ...bp, base: newBase };
  if (!bp) { console.error("herdr-story: the blueprint could not be stored."); process.exit(1); }
  const assignment = assign(bp);
  const stored = { ...bp, terminal, cwd, design: design || null, at: Date.now(), assignment };
  writeAtomic(blueprintFile(terminal), stored);
  const dropped = dropStale(prev, stored, terminal);
  upsertBuild(stored, terminal, stored.at, (b) => {
    b.lastAt = stored.at; if (stored.design) b.design = stored.design;
    if (dropped) { b.measured = dropped.sum; b.measuredAll = dropped.sumAll; if (dropped.sum === null) b.measuredAt = null; }
  });
  const lines = bp.components.reduce((n, c) => n + c.est, 0);
  const n = bp.components.length;
  console.log(`blueprint: ${bp.title} (${n} component${n === 1 ? "" : "s"}, ${lines.toLocaleString("en-US")} estimated lines, ${assignment.archetype})`);
}

function main() {
  const cmd = argv[0];
  if (cmd === "hook") {
    process.on("uncaughtException", () => process.exit(0));
    try { hook(argv[1]); } catch {}
    process.exit(0);
  }
  if (cmd === "context") { console.log(CONTEXT); return; }
  if (cmd === "show") {
    const t = argv[1] || terminal;
    if (!t) { console.error("herdr-story: not inside a Herdr terminal (HC_TERMINAL_ID is not set)."); process.exit(1); }
    console.log(JSON.stringify({ terminal: t, blueprint: readJson(blueprintFile(t)), state: readJson(stateFile(t)) }, null, 2));
    return;
  }
  if (cmd === "blueprint") return declare();
  if (cmd === "city") { knownDesigns().then((d) => console.log(collectCity(d))); return; }
  if (cmd === "clear") {
    if (!terminal) { console.error("herdr-story: not inside a Herdr terminal (HC_TERMINAL_ID is not set)."); process.exit(1); }
    unlink(blueprintFile(terminal)); unlink(stateFile(terminal));
    console.log("cleared");
    return;
  }
  console.error('herdr-story: commands are blueprint "<title>", show, context, clear, city, hook <Event>.');
  process.exit(1);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
