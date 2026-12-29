#!/usr/bin/env node
// herdr-council: what could be started next in a session whose work is all completed.
// Part of this setup, mod next-steps (the Next steps panel runs it once per completed state).
//
//   herdr-council run <key> --home <appHome> --sig <text> [--force] [--deadline-ms <n, default 120000>]
//
// It gathers a diagnostic of the session's project (no model), asks three small model calls (finisher,
// guardian, builder) and one chair call, decides on 4 options and writes them to
//   <appHome>/data/next-steps/<key>.options.json     { v, terminal, for, status: looking|ready|failed, at, pid,
//                                                      options[{n,title,why,prompt,kind,by}], council{...}, error }
// (always through a temp name that does not end in .json, then one rename). The last stdout line is one JSON
// object { status: ready|failed|busy|kept, options, ms }; exit 0 ready/kept, 1 failed, 3 busy, 2 bad arguments.
//
// Leaving nothing behind: every model call is its own process group, started through
// `timeout --kill-after=2`, so it ends by itself even if this runner is killed with SIGKILL. The runner kills
// every group when it has decided, at the deadline, on SIGINT/SIGTERM/SIGHUP, on an uncaught error and at
// exit, then counts what is still alive (council.left, must be 0), and ends with no timer or handle open.
//
// Test hooks (env): HERDR_COUNCIL_CLAUDE, HERDR_COUNCIL_CWD, HERDR_COUNCIL_HC, HERDR_COUNCIL_MEM_MB.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { buildBundle, memberPrompt, chairPrompt, memberOptions, chairOptions, chairCandidates, finalOptions, concurrencyFor, LENSES, LIMITS, clip } from "./council-lib.mjs";

const T0 = Date.now();
const statusKey = (address) => String(address).replace(/[^\w.-]/g, "_");
const CLAUDE_ARGS = ["-p", "--model", "haiku", "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--tools", ""];
const SIZE_CAP = 200000;

// ---- arguments ------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
function usage(msg) {
  console.error(`herdr-council: ${msg}\nusage: herdr-council run <key> --home <appHome> --sig <text> [--force] [--deadline-ms <n>]`);
  console.log(JSON.stringify({ status: "failed", options: 0, ms: Date.now() - T0, error: msg }));
  process.exit(2);
}
function parseArgs(a) {
  const o = { force: false, deadline: 120000 };
  const pos = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === "--force") o.force = true;
    else if (x === "--home" || x === "--sig" || x === "--deadline-ms") {
      if (i + 1 >= a.length) usage(`${x} needs a value`);
      const v = a[++i];
      if (x === "--home") o.home = v; else if (x === "--sig") o.sig = v;
      else { if (!/^\d+$/.test(v) || Number(v) < 100) usage("--deadline-ms must be a whole number of at least 100"); o.deadline = Number(v); }
    } else if (x.startsWith("--")) usage(`unknown option ${x}`);
    else pos.push(x);
  }
  o.cmd = pos[0]; o.key = pos[1];
  if (o.cmd !== "run") usage("the command is `run`");
  if (pos.length !== 2 || !/^[\w.-]+$/.test(o.key)) usage("run needs one <key> (letters, digits, . _ -)");
  if (!o.home) usage("--home is required");
  if (typeof o.sig !== "string") usage("--sig is required");
  return o;
}
const args = parseArgs(argv);
const dataDir = path.join(args.home, "data/next-steps");
const outFile = path.join(dataDir, `${args.key}.options.json`);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

// ---- the options file -----------------------------------------------------------------------------
function writeOut(rec) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = `${outFile}.${process.pid}.tmp`; // does not end in .json: the panel parses every *.json it sees
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, terminal: args.key, for: args.sig, at: Date.now(), ...rec }));
  fs.renameSync(tmp, outFile);
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

function earlyExit(status, code) {
  console.log(JSON.stringify({ status, options: 0, ms: Date.now() - T0 }));
  process.exit(code);
}
if (!args.force) {
  const cur = readJson(outFile);
  if (cur && cur.status === "looking" && Date.now() - cur.at < 180000 && Number.isInteger(cur.pid) && alive(cur.pid)) earlyExit("busy", 3);
  if (cur && (cur.status === "ready" || cur.status === "failed") && cur.for === args.sig) {
    console.log(JSON.stringify({ status: "kept", options: Array.isArray(cur.options) ? cur.options.length : 0, ms: Date.now() - T0 }));
    process.exit(0);
  }
}

// ---- processes: every child is its own group, and all of them are killed ----------------------------
const children = []; // { pid, role }
let finished = false;
function killAll() {
  for (const c of children) {
    try { process.kill(-c.pid, "SIGKILL"); } catch {}
    try { process.kill(c.pid, "SIGKILL"); } catch {}
  }
}
/** Live (not zombie) processes in a process group, read from /proc. */
function groupAlive(pgid) {
  let n = 0;
  let names;
  try { names = fs.readdirSync("/proc"); } catch { return alive(pgid) ? 1 : 0; }
  for (const d of names) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const st = fs.readFileSync(`/proc/${d}/stat`, "utf8");
      const f = st.slice(st.lastIndexOf(")") + 2).split(" "); // state ppid pgrp ...
      if (f[0] !== "Z" && Number(f[2]) === pgid) n++;
    } catch {}
  }
  return n;
}
const leftCount = () => children.filter((c) => groupAlive(c.pid) > 0).length;
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); });
async function settle() { // wait up to 2 s for the killed groups to go
  for (let i = 0; i < 40 && leftCount() > 0; i++) await sleep(50);
  return leftCount();
}

let doneSync = false;
function failSync(error) { // signals and crashes: kill, write "failed", leave
  if (doneSync) return;
  doneSync = true;
  killAll();
  try { writeOut({ status: "failed", error, council: { members: 3, answered: 0, chair: false, model: "haiku", ms: Date.now() - T0, left: leftCount() } }); } catch {}
  process.exit(1);
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => failSync(`the council was stopped (${s})`));
process.on("uncaughtException", (e) => failSync(`the council crashed: ${clip(e?.message || e, 100)}`));
process.on("unhandledRejection", (e) => failSync(`the council crashed: ${clip(e?.message || e, 100)}`));
process.on("exit", () => { killAll(); });

const have = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore", timeout: 2000 }).status === 0;
const HAVE_TIMEOUT = have("timeout"), HAVE_NICE = have("nice");
const CLAUDE = process.env.HERDR_COUNCIL_CLAUDE || "claude";
const childEnv = () => {
  const e = { ...process.env, HERDR_STATUS_CHILD: "1", HERDR_NEXT_CHILD: "1" };
  delete e.HC_TERMINAL_ID; delete e.HC_SCOPE;
  return e;
};

/** One model call: prompt on stdin, its own process group, ended by `timeout` on its own. -> { ok, text, start, end } */
function callModel(role, prompt, secs) {
  return new Promise((resolve) => {
    const start = Date.now();
    let cmd = CLAUDE, a = CLAUDE_ARGS;
    if (HAVE_TIMEOUT) { a = ["--kill-after=2", String(secs), cmd, ...a]; cmd = "timeout"; }
    if (HAVE_NICE) { a = ["-n", "10", cmd, ...a]; cmd = "nice"; }
    let out = "", settled = false;
    const done = (ok) => { if (!settled) { settled = true; resolve({ ok, text: out, start, end: Date.now() }); } };
    let p;
    try { p = spawn(cmd, a, { detached: true, cwd: os.tmpdir(), env: childEnv(), stdio: ["pipe", "pipe", "ignore"] }); }
    catch { return done(false); }
    if (p.pid) children.push({ pid: p.pid, role });
    p.on("error", () => done(false));
    p.on("close", (code) => done(code === 0));
    p.stdout.on("data", (d) => { if (out.length < SIZE_CAP) out += d; });
    p.stdout.on("error", () => {});
    p.stdin.on("error", () => {});
    p.stdin.end(prompt);
  });
}

// ---- the diagnostic (no model) ----------------------------------------------------------------------
const GIT_BUDGET_MS = 3000;
function git(cwd, gitArgs, t0) {
  const left = GIT_BUDGET_MS - (Date.now() - t0);
  if (left < 100) return null;
  const r = spawnSync("git", gitArgs, { cwd, encoding: "utf8", timeout: Math.min(3000, left), maxBuffer: 2e6, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
  return r.status === 0 ? String(r.stdout) : null;
}

function projectFolder() {
  if (process.env.HERDR_COUNCIL_CWD) return process.env.HERDR_COUNCIL_CWD;
  const e = { ...process.env }; delete e.HC_TERMINAL_ID; delete e.HC_SCOPE;
  const r = spawnSync(process.env.HERDR_COUNCIL_HC || "hc", ["ls", "--json"], { encoding: "utf8", timeout: 3000, env: e, stdio: ["ignore", "pipe", "ignore"] });
  try {
    const rows = JSON.parse(r.stdout).terminals || [];
    return rows.find((t) => statusKey(t.address) === args.key)?.cwd || null;
  } catch { return null; }
}

function diagnose(cwd) {
  const t0 = Date.now();
  const out = { repo: null, notes: null, todo: null };
  if (!cwd) { out.repo = { note: "the project folder of this session is not known." }; return out; }
  let st; try { st = fs.statSync(cwd); } catch {}
  if (!st?.isDirectory()) { out.repo = { note: `the project folder ${cwd} does not exist.` }; return out; }
  const top = git(cwd, ["rev-parse", "--show-toplevel"], t0)?.trim();
  if (!top) { out.repo = { note: `${cwd} is not a git work tree.` }; return out; }
  const r = { branch: (git(cwd, ["branch", "--show-current"], t0) || "").trim() };
  const lines = (git(cwd, ["status", "--porcelain", "--untracked-files=normal"], t0) || "").split("\n").filter(Boolean);
  r.untracked = lines.filter((l) => l.startsWith("??")).length;
  r.modified = lines.length - r.untracked;
  r.files = lines.slice(0, 20).map((l) => l.slice(3).trim());
  const ahead = git(cwd, ["rev-list", "--count", "@{u}..HEAD"], t0);
  r.ahead = ahead == null ? null : Number(ahead.trim());
  r.commits = (git(cwd, ["log", "-8", "--format=%s"], t0) || "").split("\n").filter(Boolean);
  r.stashes = (git(cwd, ["stash", "list"], t0) || "").split("\n").filter(Boolean).length;
  out.repo = r;
  // project notes: the README head and unchecked items of PLAN*/TODO*/ROADMAP* at the repo root. Nothing else is read.
  const notes = { readme: "", checkboxes: [] };
  let names = [];
  try { names = fs.readdirSync(top); } catch {}
  const readme = names.find((n) => /^README(\.md)?$/i.test(n));
  const readHead = (f, n) => { try { const fd = fs.openSync(path.join(top, f), "r"); const b = Buffer.alloc(n * 4); const k = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); return b.slice(0, k).toString("utf8").slice(0, n); } catch { return ""; } };
  if (readme) notes.readme = readHead(readme, 1500);
  for (const n of names.filter((x) => /^(plan|todo|roadmap)[^/]*(\.md)?$/i.test(x)).sort()) {
    try {
      const f = path.join(top, n);
      const s = fs.statSync(f);
      if (!s.isFile() || s.size > 1e6) continue;
      for (const line of fs.readFileSync(f, "utf8").split("\n")) {
        const m = line.match(/^\s*[-*]\s*\[ \]\s+(.+)$/);
        if (m && notes.checkboxes.length < 30) notes.checkboxes.push({ text: m[1], file: n });
      }
    } catch {}
  }
  out.notes = notes;
  const g = git(cwd, ["grep", "-c", "-I", "-E", "TODO|FIXME", "--", ".", ":!*.env", ":!.env*", ":!*.pem", ":!*.key", ":!*.lock"], t0) || "";
  out.todo = g.split("\n").filter(Boolean).map((l) => { const i = l.lastIndexOf(":"); return { file: l.slice(0, i), count: Number(l.slice(i + 1)) }; })
    .filter((x) => x.file && x.count > 0).sort((a, b) => b.count - a.count).slice(0, 5);
  return out;
}

// ---- memory -----------------------------------------------------------------------------------------
function memAvailableMb() {
  if (process.env.HERDR_COUNCIL_MEM_MB) return Number(process.env.HERDR_COUNCIL_MEM_MB);
  try { const m = fs.readFileSync("/proc/meminfo", "utf8").match(/^MemAvailable:\s+(\d+) kB/m); return m ? Number(m[1]) / 1024 : 0; } catch { return 0; }
}

/** Runs the jobs `width` at a time. */
async function pool(jobs, width, fn) {
  let next = 0;
  const worker = async () => { while (next < jobs.length) { const j = jobs[next++]; await fn(j); } };
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, worker));
}

// ---- the run ----------------------------------------------------------------------------------------
async function run() {
  const tracked = args.deadline;
  writeOut({ status: "looking", pid: process.pid });
  const rec = readJson(path.join(dataDir, `${args.key}.json`));
  const plan = readJson(path.join(dataDir, `${args.key}.plan.json`));
  const diag = diagnose(projectFolder());
  const bundle = buildBundle({ rec, plan, repo: diag.repo, notes: diag.notes, todo: diag.todo });
  const width = concurrencyFor(memAvailableMb());

  const members = {}; // lens -> cleaned options (only the ones that answered)
  let answered = 0, chairDone = false, chairList = [];
  const state = { stop: false };
  const memberSecs = Math.max(2, Math.min(70, Math.floor(tracked * 0.4 / 1000)));
  const chairSecs = Math.max(2, Math.min(60, Math.floor(tracked * 0.3 / 1000)));

  const work = (async () => {
    await pool(LENSES, width, async (lens) => {
      if (state.stop) return;
      const r = await callModel(lens, memberPrompt(lens, bundle), memberSecs);
      const list = r.ok ? memberOptions(r.text, lens) : [];
      if (list.length) { members[lens] = list; answered++; }
    });
    if (state.stop || !answered) return;
    const cands = chairCandidates(members, plan, rec);
    const r = await callModel("chair", chairPrompt(bundle, cands), chairSecs);
    if (r.ok) { chairList = chairOptions(r.text, cands); chairDone = chairList.length > 0; }
  })();
  const deadline = new Promise((resolve) => { const t = setTimeout(resolve, tracked, "deadline"); work.finally(() => clearTimeout(t)); });
  const how = await Promise.race([work.then(() => "done"), deadline]);
  state.stop = true;
  finished = true;
  killAll();
  const left = await settle();
  const options = answered ? finalOptions(chairDone ? chairList : [], members, plan, rec) : [];
  const council = { members: 3, answered, chair: chairDone, model: "haiku", ms: Date.now() - T0, left };
  if (!options.length) {
    const error = how === "deadline" ? "No council member answered before the deadline." : "No council member gave a usable answer.";
    writeOut({ status: "failed", error, council });
    console.log(JSON.stringify({ status: "failed", options: 0, ms: Date.now() - T0 }));
    return 1;
  }
  writeOut({ status: "ready", options, council });
  console.log(JSON.stringify({ status: "ready", options: options.length, ms: Date.now() - T0 }));
  return 0;
}

run().then((code) => { doneSync = true; process.exit(code); }, (e) => failSync(`the council crashed: ${clip(e?.message || e, 100)}`));
