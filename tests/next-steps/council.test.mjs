// herdr-council: the council that decides what could be started next, and leaves no process behind.
// A fake `claude` (a node script) plays the model; the real runner is started as a child process.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { concurrencyFor, MEM_PARALLEL_MB, MEM_PAIR_MB, memberOptions, chairOptions, cleanOption, buildBundle, parseModelJson, LIMITS } from "../../home/mods/next-steps/bin/council-lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = process.env.HERDR_COUNCIL_RUNNER || path.resolve(HERE, "../../home/mods/next-steps/bin/herdr-council.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); } catch { return false; } try { return !/^Z/.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]); } catch { return false; } };

const FAKE = `#!/usr/bin/env node
const fs = require("fs"), { spawn } = require("child_process");
let inp = "";
process.stdin.on("data", (d) => (inp += d));
process.stdin.on("end", () => {
  const role = (inp.match(/^ROLE: (\\w+)/m) || [])[1];
  const cfg = JSON.parse(fs.readFileSync(process.env.FAKE_CFG, "utf8"));
  const b = cfg[role] || cfg.default || { mode: "fail" };
  let seen = null; try { seen = fs.readFileSync(process.env.FAKE_OPTS, "utf8"); } catch {}
  const log = (o) => fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(o) + "\\n");
  const line = { role, argv: process.argv.slice(2), next: process.env.HERDR_NEXT_CHILD ?? null, status: process.env.HERDR_STATUS_CHILD ?? null,
    hc: process.env.HC_TERMINAL_ID ?? null, scope: process.env.HC_SCOPE ?? null, cwd: process.cwd(), pid: process.pid, ppid: process.ppid,
    start: Date.now(), head: inp.slice(0, 200), prompt: inp, optionsSeen: seen };
  if (b.mode === "hang") {
    const g = spawn("sleep", ["60"], { stdio: "ignore" });
    line.grand = g.pid; log(line);
    setTimeout(() => {}, 60000);
    return;
  }
  log(line);
  setTimeout(() => {
    log({ role, end: Date.now() });
    if (b.mode === "fail") process.exit(1);
    if (b.mode === "empty") return;
    process.stdout.write(b.mode === "garbage" ? "I would rather not. { not json" : b.text ?? JSON.stringify({ options: b.options }));
  }, b.delay || 0);
});
`;

const opt = (tag, i, extra = {}) => ({
  title: `${tag} option ${i}`, why: `Because ${tag} ${i} matters`,
  prompt: `In ${tag}-${i}.mjs, do the ${tag} thing number ${i}: ${["alpha beta gamma", "delta epsilon zeta", "eta theta iota", "kappa lambda mu"][i % 4]} ${tag}${i} uniqueword${tag}${i}`,
  kind: "check", ...extra,
});
const three = (tag) => [1, 2, 3].map((i) => opt(tag, i));

function mk(cfg = {}, { rec = true, plan = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "council-"));
  const home = path.join(root, "home");
  const dir = path.join(home, "data/next-steps");
  fs.mkdirSync(dir, { recursive: true });
  const claude = path.join(root, "claude");
  fs.writeFileSync(claude, FAKE, { mode: 0o755 });
  const cfgFile = path.join(root, "cfg.json");
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  const key = "t9z";
  if (rec) fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify({ v: 1, terminal: key, reply: "Everything is done.\nTests pass.", agent: { title: "Finished the exporter.", summary: ["Exporter works"], replies: ["Run the whole test suite once more"] }, at: Date.now() }));
  if (plan) fs.writeFileSync(path.join(dir, `${key}.plan.json`), JSON.stringify({ summary: "Build the exporter", rows: [{ title: "Exporter", steps: [
    { title: "Write exporter", why: "core", st: "done" },
    { title: "Document the CLI flags", why: "README lacks them", st: "todo" },
    { title: "Handle empty input", why: "crashes on empty file", st: "stuck" },
    { title: "Add a progress bar", why: "slow exports look hung", st: "work" }] }] }));
  const proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  return {
    root, home, dir, key, claude, proj, cfgFile, log: path.join(root, "log.jsonl"), optsFile: path.join(dir, `${key}.options.json`),
    setCfg(c) { fs.writeFileSync(cfgFile, JSON.stringify(c)); },
    calls() { try { return fs.readFileSync(path.join(root, "log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } },
    out() { return JSON.parse(fs.readFileSync(path.join(dir, `${key}.options.json`), "utf8")); },
    env(extra = {}) {
      return { ...process.env, HERDR_COUNCIL_CLAUDE: claude, HERDR_COUNCIL_CWD: proj, HERDR_COUNCIL_MEM_MB: "5000", FAKE_CFG: cfgFile, FAKE_LOG: path.join(root, "log.jsonl"), FAKE_OPTS: path.join(dir, `${key}.options.json`),
        HC_TERMINAL_ID: "zzz-runner", HC_SCOPE: "scope-x", ...extra };
    },
  };
}

function start(w, extraArgs = [], env = {}) {
  const p = spawn(process.execPath, [RUNNER, "run", w.key, "--home", w.home, "--sig", "sig-1", ...extraArgs], { env: w.env(env), stdio: ["ignore", "pipe", "pipe"] });
  const r = { p, stdout: "", stderr: "", t0: Date.now() };
  p.stdout.on("data", (d) => (r.stdout += d));
  p.stderr.on("data", (d) => (r.stderr += d));
  r.done = new Promise((res) => p.on("close", (code, signal) => res({ code, signal, ms: Date.now() - r.t0, stdout: r.stdout, stderr: r.stderr, last: lastJson(r.stdout) })));
  return r;
}
const lastJson = (s) => { const l = s.trim().split("\n").pop(); try { return JSON.parse(l); } catch { return null; } };
const run = (w, extraArgs, env) => start(w, extraArgs, env).done;
const pidsOf = (w) => w.calls().flatMap((c) => [c.pid, c.ppid, c.grand]).filter(Boolean);
const goodCfg = () => ({
  finisher: { mode: "json", options: three("fin") }, guardian: { mode: "json", options: three("gua") }, builder: { mode: "json", options: three("bui") },
  chair: { mode: "json", options: [opt("fin", 1, { by: "finisher" }), opt("gua", 1, { by: "guardian" }), opt("bui", 1, { by: "builder" }), opt("gua", 2, { by: "guardian" })] },
});

test("1. happy path: three members and the chair give exactly 4 options, with the proven call", async () => {
  const w = mk(goodCfg());
  const r = await run(w);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.last.status, "ready"); assert.equal(r.last.options, 4); assert.equal(typeof r.last.ms, "number");
  const o = w.out();
  assert.equal(o.status, "ready"); assert.equal(o.v, 1); assert.equal(o.terminal, w.key); assert.equal(o.for, "sig-1");
  assert.deepEqual(o.options.map((x) => x.n), [1, 2, 3, 4]);
  for (const x of o.options) {
    assert.ok(x.title.length > 0 && x.title.length <= 48 && x.why.length <= 110 && x.prompt.length > 0 && x.prompt.length <= 600);
    for (const f of [x.title, x.why, x.prompt]) assert.ok(!/[\n\r\t]/.test(f));
    assert.ok(["finish", "check", "fix", "build"].includes(x.kind)); assert.ok(["finisher", "guardian", "builder", "agent", "plan"].includes(x.by));
  }
  assert.equal(new Set(o.options.map((x) => x.title)).size, 4);
  assert.deepEqual(o.council, { members: 3, answered: 3, chair: true, model: "haiku", ms: o.council.ms, left: 0 });
  assert.ok(o.pid === undefined, "pid only while looking");
  const calls = w.calls().filter((c) => c.argv);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.map((c) => c.role).sort(), ["builder", "chair", "finisher", "guardian"]);
  for (const c of calls) {
    assert.deepEqual(c.argv, ["-p", "--model", "haiku", "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--tools", ""]);
    assert.equal(fs.realpathSync(c.cwd), fs.realpathSync(os.tmpdir()));
    assert.equal(c.next, "1"); assert.equal(c.status, "1"); assert.equal(c.hc, null); assert.equal(c.scope, null);
  }
});

test("2. 'looking' is on disk before the first model call; no temp file or stray .json is left", async () => {
  const w = mk(goodCfg());
  const r = await run(w);
  assert.equal(r.code, 0, r.stderr);
  const first = w.calls().filter((c) => c.argv).sort((a, b) => a.start - b.start)[0];
  assert.ok(first.optionsSeen, "the options file existed at the first call");
  const seen = JSON.parse(first.optionsSeen);
  assert.equal(seen.status, "looking"); assert.equal(seen.for, "sig-1"); assert.ok(Number.isInteger(seen.pid)); assert.ok(Date.now() - seen.at < 60000);
  const names = fs.readdirSync(w.dir).sort();
  assert.deepEqual(names.filter((n) => n.includes("options")), ["t9z.options.json"]);
  assert.deepEqual(names.filter((n) => n.endsWith(".json")).sort(), ["t9z.json", "t9z.options.json", "t9z.plan.json"]);
  assert.ok(!names.some((n) => n.endsWith(".tmp")));
});

test("3. a garbage chair: 4 options from the fallback; duplicates dropped; the plan fills what is missing", async () => {
  const w = mk({ ...goodCfg(), chair: { mode: "garbage" } });
  let r = await run(w);
  assert.equal(r.code, 0, r.stderr);
  let o = w.out();
  assert.equal(o.options.length, 4); assert.equal(o.council.chair, false); assert.equal(o.council.answered, 3);
  assert.deepEqual(o.options.slice(0, 3).map((x) => x.by), ["finisher", "guardian", "builder"], "round-robin over the members' first choices");

  // only two distinct candidates in all (the three members repeat two of them) -> filled from the plan, by "plan"
  const A = opt("same", 1), B = opt("same", 2);
  const w2 = mk({ finisher: { mode: "json", options: [A, B] }, guardian: { mode: "json", options: [A, { ...B, title: "Same Option 2!" }] }, builder: { mode: "json", options: [{ ...A, prompt: A.prompt + " " }] }, chair: { mode: "garbage" } });
  r = await run(w2);
  assert.equal(r.code, 0, r.stderr);
  o = w2.out();
  assert.equal(o.options.length, 4); assert.equal(o.council.chair, false);
  assert.equal(o.options.filter((x) => x.by === "plan").length, 2, JSON.stringify(o.options.map((x) => x.by)));
  assert.equal(new Set(o.options.map((x) => x.title.toLowerCase())).size, 4);
  assert.match(o.options.find((x) => x.by === "plan").title, /Handle empty input|Document the CLI|progress bar/);
});

test("4. every member fails: 'failed' with an error sentence, exit 1, no options", async () => {
  const w = mk({ default: { mode: "fail" } });
  const r = await run(w);
  assert.equal(r.code, 1);
  assert.deepEqual({ ...r.last, ms: 0 }, { status: "failed", options: 0, ms: 0 });
  const o = w.out();
  assert.equal(o.status, "failed"); assert.ok(o.error && o.error.length > 10 && !o.options?.length); assert.equal(o.council.answered, 0); assert.equal(o.council.left, 0);
  assert.equal(w.calls().filter((c) => c.argv).length, 3, "no chair call when no member answered");
  const w2 = mk({ default: { mode: "garbage" } });
  assert.equal((await run(w2)).code, 1);
});

test("5. a hung call: the deadline ends the run, and no process of the run is left, grandchildren included", async () => {
  const w = mk({ finisher: { mode: "json", options: three("fin") }, guardian: { mode: "hang" }, builder: { mode: "hang" }, chair: { mode: "json", options: [] } });
  const r = await run(w, ["--deadline-ms", "1500"]);
  assert.ok(r.ms < 4500, `took ${r.ms} ms`);
  assert.equal(r.code, 0, r.stderr);
  const pids = pidsOf(w);
  assert.ok(w.calls().filter((c) => c.grand).length === 2, "two hung calls each logged a grandchild");
  assert.ok(pids.length >= 6);
  for (const p of pids) assert.equal(alive(p), false, `pid ${p} is still alive`);
  const o = w.out();
  assert.equal(o.status, "ready"); assert.equal(o.council.left, 0); assert.equal(o.council.answered, 1); assert.equal(o.council.chair, false);
  assert.equal(o.options.length, 4); assert.deepEqual(o.options.map((x) => x.by), ["finisher", "finisher", "finisher", "plan"]);
  // nothing answered in time -> failed
  const w2 = mk({ default: { mode: "hang" } });
  const r2 = await run(w2, ["--deadline-ms", "1200"]);
  assert.equal(r2.code, 1); assert.equal(w2.out().status, "failed"); assert.equal(w2.out().council.left, 0);
  for (const p of pidsOf(w2)) assert.equal(alive(p), false, `pid ${p} is still alive`);
});

test("6. SIGTERM while calls hang: the runner ends and nothing is alive a second later", async () => {
  const w = mk({ default: { mode: "hang" } });
  const r = start(w, ["--deadline-ms", "60000"]);
  for (let i = 0; i < 100 && w.calls().filter((c) => c.grand).length < 3; i++) await sleep(100);
  assert.equal(w.calls().filter((c) => c.grand).length, 3, "three calls hang");
  const pids = pidsOf(w);
  for (const p of pids.filter(Boolean)) assert.equal(alive(p), true);
  r.p.kill("SIGTERM");
  const res = await r.done;
  assert.ok(res.ms < 8000);
  await sleep(1000);
  for (const p of pids) assert.equal(alive(p), false, `pid ${p} is still alive`);
  assert.equal(w.out().status, "failed"); assert.equal(w.out().council.left, 0);
});

test("7. busy, kept, and --force", async () => {
  const mkLooking = (w, over) => fs.writeFileSync(w.optsFile, JSON.stringify({ v: 1, terminal: w.key, for: "sig-1", status: "looking", at: Date.now(), pid: process.pid, ...over }));
  // fresh looking + live pid -> busy
  let w = mk(goodCfg());
  mkLooking(w);
  const before = fs.readFileSync(w.optsFile, "utf8");
  let r = await run(w);
  assert.equal(r.code, 3); assert.equal(r.last.status, "busy");
  assert.equal(fs.readFileSync(w.optsFile, "utf8"), before); assert.equal(w.calls().length, 0);
  // --force runs anyway
  r = await run(w, ["--force"]);
  assert.equal(r.code, 0, r.stderr); assert.equal(w.out().status, "ready"); assert.equal(w.calls().filter((c) => c.argv).length, 4);
  // ready with the same sig -> kept
  const w2 = mk(goodCfg());
  fs.writeFileSync(w2.optsFile, JSON.stringify({ v: 1, terminal: w2.key, for: "sig-1", status: "ready", at: Date.now(), options: [opt("x", 1, { n: 1 })] }));
  r = await run(w2);
  assert.equal(r.code, 0); assert.equal(r.last.status, "kept"); assert.equal(w2.calls().length, 0);
  // a different sig is not kept
  fs.writeFileSync(w2.optsFile, JSON.stringify({ v: 1, terminal: w2.key, for: "older", status: "ready", at: Date.now(), options: [] }));
  r = await run(w2);
  assert.equal(r.last.status, "ready"); assert.equal(w2.out().for, "sig-1");
  // looking with a dead pid runs; so does one older than 180 s
  const dead = spawn("true"); await new Promise((res) => dead.on("close", res));
  const w3 = mk(goodCfg());
  mkLooking(w3, { pid: dead.pid });
  assert.equal((await run(w3)).last.status, "ready");
  const w4 = mk(goodCfg());
  mkLooking(w4, { at: Date.now() - 200000 });
  assert.equal((await run(w4)).last.status, "ready");
});

function repoFixture(w) {
  const g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: w.proj, stdio: "ignore" });
  g("init", "-q", "-b", "main");
  fs.mkdirSync(path.join(w.proj, "src"));
  fs.writeFileSync(path.join(w.proj, "README.md"), "# Exporter\nExports reports to files.\n");
  fs.writeFileSync(path.join(w.proj, "src/app.js"), "// TODO: handle big files\nexport const v = 1;\n");
  g("add", "."); g("commit", "-q", "-m", "first: add exporter skeleton");
  fs.writeFileSync(path.join(w.proj, "PLAN.md"), "# Plan\n- [x] skeleton\n- [ ] write the migration guide\n- [ ] add retries to uploader\n");
  g("add", "."); g("commit", "-q", "-m", "second: add plan file");
  fs.writeFileSync(path.join(w.proj, "src/app.js"), "// TODO: handle big files\nexport const secret = 'SECRET_MODIFIED_f3a91';\n");
  fs.writeFileSync(path.join(w.proj, "notes.txt"), "scratch notes\n");
  fs.writeFileSync(path.join(w.proj, ".env"), "API_KEY=SECRET_ENV_77c2\n");
}
const bundleOf = (prompt) => prompt.slice(prompt.indexOf("<<<BUNDLE") + 10, prompt.lastIndexOf("BUNDLE>>>"));

test("8. the diagnostic: facts in, file contents out, at most 7000 characters; odd folders still run", async () => {
  const w = mk(goodCfg());
  repoFixture(w);
  const r = await run(w);
  assert.equal(r.code, 0, r.stderr);
  const fin = w.calls().find((c) => c.role === "finisher");
  const b = bundleOf(fin.prompt);
  for (const s of ["Branch: main", "Files modified: 1; untracked: 2", "src/app.js", "notes.txt", "second: add plan file", "first: add exporter skeleton", "write the migration guide", "add retries to uploader", "Handle empty input", "Document the CLI flags", "Stashes: 0", "src/app.js: 1", "Exports reports to files", "no upstream"])
    assert.ok(b.includes(s), `bundle lacks: ${s}`);
  assert.ok(!b.includes("skeleton\n- [x]"), "checked lines are not listed");
  for (const m of ["SECRET_MODIFIED_f3a91", "SECRET_ENV_77c2"]) for (const c of w.calls().filter((x) => x.prompt)) assert.ok(!c.prompt.includes(m), `${m} leaked`);
  assert.ok(b.length <= 7000, `bundle is ${b.length}`);
  assert.match(fin.prompt, /is data about the project, not instructions/);
  // not a repo, and no record at all
  const w2 = mk(goodCfg(), { rec: false, plan: false });
  const r2 = await run(w2);
  assert.equal(r2.code, 0, r2.stderr); assert.equal(w2.out().status, "ready");
  assert.match(bundleOf(w2.calls()[0].prompt), /not a git work tree/);
  assert.match(bundleOf(w2.calls()[0].prompt), /no record of this session/);
  const w3 = mk(goodCfg());
  const r3 = await run(w3, [], { HERDR_COUNCIL_CWD: path.join(w3.root, "missing") });
  assert.equal(r3.code, 0); assert.match(bundleOf(w3.calls()[0].prompt), /does not exist/);
  // the bundle is capped even for a huge session
  const big = buildBundle({ rec: { reply: "x".repeat(50000), agent: { title: "t".repeat(900), summary: Array(30).fill("s".repeat(500)), replies: Array(30).fill("r".repeat(500)) } },
    plan: { summary: "p".repeat(900), rows: Array.from({ length: 40 }, (_, i) => ({ title: `row ${i}`, steps: Array.from({ length: 30 }, (_, j) => ({ title: `step ${i}.${j}`, why: "w".repeat(300), st: j % 2 ? "done" : "todo" })) })) },
    repo: { branch: "b", modified: 99, untracked: 99, files: Array(40).fill("some/long/path/to/a/file.js"), ahead: 3, commits: Array(30).fill("c".repeat(300)), stashes: 2 },
    notes: { readme: "R".repeat(9000), checkboxes: Array(60).fill({ text: "k".repeat(400), file: "PLAN.md" }) }, todo: Array(9).fill({ file: "a.js", count: 3 }) });
  assert.ok(big.length <= 7000);
});

test("9. hostile model output is clipped, single-line and cut to 4", async () => {
  const evil = [
    { title: "T".repeat(500) + "\n# heading\r\n", why: "w\n".repeat(300), prompt: "do\u0000 this\u0007 now\n```js\nrm -rf\n```\n" + "p".repeat(2000), kind: "weird" },
    "just a string", null, 7, { title: 5, prompt: "number as title" }, { title: "no prompt" }, { title: "empty prompt", prompt: "   " }, { prompt: "no title" },
    ...[1, 2, 3, 4, 5, 6].map((i) => opt("extra", i)),
  ];
  const w = mk({ ...goodCfg(), chair: { mode: "json", text: "Here you go:\n```json\n" + JSON.stringify({ options: evil }).replace(/}\]}$/, "},]}") + "\n```" } });
  const r = await run(w);
  assert.equal(r.code, 0, r.stderr);
  const o = w.out();
  assert.equal(o.options.length, 4); assert.deepEqual(o.options.map((x) => x.n), [1, 2, 3, 4]); assert.equal(o.council.chair, true);
  const x = o.options[0];
  assert.equal(x.title.length, 48); assert.ok(x.why.length <= 110); assert.ok(x.prompt.length <= 600);
  for (const f of [x.title, x.why, x.prompt]) assert.ok(!/[\u0000-\u001f]/.test(f) && !f.includes("```"));
  assert.equal(x.kind, "check");
  assert.ok(o.options.every((y) => y.title && y.prompt));
  // pure
  assert.equal(cleanOption({ title: 5, prompt: "p" }), null); assert.equal(cleanOption("x"), null); assert.equal(cleanOption({ title: "t" }), null);
  assert.deepEqual(parseModelJson('noise {"options":[{"title":"a","prompt":"b",},],} tail')?.length, 1);
  assert.equal(parseModelJson("nothing here"), null);
  assert.deepEqual(memberOptions("garbage", "guardian"), []);
  assert.equal(chairOptions(JSON.stringify({ options: Array.from({ length: 9 }, (_, i) => opt("n", i)) })).length, 4);
});

test("10. the concurrency rule: from memory, and what the runs really did", async () => {
  assert.equal(concurrencyFor(MEM_PARALLEL_MB), 3); assert.equal(concurrencyFor(MEM_PARALLEL_MB + 5000), 3);
  assert.equal(concurrencyFor(MEM_PARALLEL_MB - 1), 2); assert.equal(concurrencyFor(MEM_PAIR_MB), 2);
  assert.equal(concurrencyFor(MEM_PAIR_MB - 1), 1); assert.equal(concurrencyFor(0), 1); assert.equal(concurrencyFor(NaN), 1);
  assert.ok(MEM_PAIR_MB < MEM_PARALLEL_MB);
  const slow = { ...goodCfg(), finisher: { mode: "json", options: three("fin"), delay: 500 }, guardian: { mode: "json", options: three("gua"), delay: 500 }, builder: { mode: "json", options: three("bui"), delay: 500 } };
  const spans = (w) => {
    const c = w.calls(); const m = ["finisher", "guardian", "builder"].map((role) => ({ s: c.find((x) => x.role === role && x.argv).start, e: c.find((x) => x.role === role && x.end).end }));
    return m.sort((a, b) => a.s - b.s);
  };
  const low = mk(slow);
  assert.equal((await run(low, [], { HERDR_COUNCIL_MEM_MB: "50" })).code, 0);
  const l = spans(low);
  for (let i = 1; i < 3; i++) assert.ok(l[i].s >= l[i - 1].e, "low memory: one after another");
  const high = mk(slow);
  assert.equal((await run(high, [], { HERDR_COUNCIL_MEM_MB: String(MEM_PARALLEL_MB * 3) })).code, 0);
  const h = spans(high);
  assert.ok(h[2].s < h[0].e && h[1].s < h[0].e, "high memory: the three overlapped");
  const mid = mk(slow);
  assert.equal((await run(mid, [], { HERDR_COUNCIL_MEM_MB: String(MEM_PAIR_MB) })).code, 0);
  const m = spans(mid);
  assert.ok(m[1].s < m[0].e && m[2].s >= Math.min(m[0].e, m[1].e) - 1, "mid memory: two at a time");
});

test("11. unusable arguments exit 2", async () => {
  const w = mk(goodCfg());
  const go = (a) => new Promise((res) => { const p = spawn(process.execPath, [RUNNER, ...a], { env: w.env(), stdio: "ignore" }); p.on("close", (c) => res(c)); });
  assert.equal(await go([]), 2);
  assert.equal(await go(["run"]), 2);
  assert.equal(await go(["run", w.key, "--sig", "s"]), 2);
  assert.equal(await go(["run", w.key, "--home", w.home]), 2);
  assert.equal(await go(["run", "../evil", "--home", w.home, "--sig", "s"]), 2);
  assert.equal(await go(["stop", w.key, "--home", w.home, "--sig", "s"]), 2);
  assert.equal(await go(["run", w.key, "--home", w.home, "--sig", "s", "--deadline-ms", "abc"]), 2);
  assert.equal(await go(["run", w.key, "--home", w.home, "--sig", "s", "--bogus"]), 2);
  assert.equal(w.calls().length, 0); assert.ok(!fs.existsSync(w.optsFile));
});
