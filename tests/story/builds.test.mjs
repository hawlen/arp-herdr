import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { buildTierOf } from "../../home/mods/story/city.js";
import { mkRepo, mktmp, run, hook, state, statePath, readJson, lines, put, EXAMPLE, SCRIPT } from "./_helpers.mjs";

const buildsPath = (home) => path.join(home, "data/story/builds.json");
const decl = (home, cwd, title, text, extra = {}) => run(["blueprint", title], { home, cwd, input: text, extra });
const recs = (home) => readJson(buildsPath(home)).builds;
const BP = "[~] alpha | core | 100 | src\n[ ] beta | docs | 50 | docs\n";
const mkr = () => mkRepo({ "src/a.js": "one\ntwo\n", "docs/readme.md": "r\n" });
const stop = (home, repo) => { const r = hook("Stop", { cwd: repo }, { home, cwd: repo }); assert.equal(r.status, 0, r.stderr); };
const age = (home) => { const s = state(home); s.measuredAt -= 10000; fs.writeFileSync(statePath(home), JSON.stringify(s)); };
const ageBuild = (home) => { const j = readJson(buildsPath(home)); for (const b of j.builds) b.measuredAt -= 120000; fs.writeFileSync(buildsPath(home), JSON.stringify(j)); };

test("declare makes one record; the same title again updates it; a new title on the same terminal makes a second", () => {
  const home = mktmp("home"), repo = mkr();
  assert.equal(decl(home, repo, "Job", BP).status, 0);
  let b = recs(home);
  assert.equal(b.length, 1);
  assert.equal(b[0].root, repo);
  assert.equal(b[0].title, "Job");
  assert.equal(b[0].est, 150);
  assert.deepEqual(b[0].parts, { done: 0, total: 2 });
  assert.equal(b[0].finished, false);
  assert.equal(b[0].measured, null, "not measured yet is null, never 0");
  assert.match(b[0].id, /^[0-9a-f]{12}$/);
  const id = b[0].id, started = b[0].startedAt;
  assert.equal(decl(home, repo, "Job", "[x] alpha | core | 300 | src\n[ ] beta | docs | 50 | docs\n").status, 0);
  b = recs(home);
  assert.equal(b.length, 1, "same title: still one");
  assert.equal(b[0].id, id);
  assert.equal(b[0].startedAt, started);
  assert.equal(b[0].est, 350, "updated");
  assert.deepEqual(b[0].parts, { done: 1, total: 2 });
  assert.equal(decl(home, repo, "Another job", BP).status, 0);
  b = recs(home);
  assert.equal(b.length, 2, "new title: a second build, the first stays");
  assert.notEqual(b[0].id, b[1].id);
  assert.deepEqual(fs.readdirSync(path.dirname(buildsPath(home))).filter((n) => n.endsWith(".tmp") || n.endsWith(".lock")), []);
});

test("a measuring hook call updates measured, parts and lastAt; finished flips when every part is done", () => {
  const home = mktmp("home"), repo = mkr();
  decl(home, repo, "Job", BP);
  const declaredAt = recs(home)[0].lastAt;
  put(repo, "src/new.js", lines(7)); // 7 untracked lines in alpha
  stop(home, repo);
  let b = recs(home)[0];
  assert.equal(b.measured, 7);
  assert.deepEqual(b.parts, { done: 0, total: 2 });
  assert.equal(b.finished, false);
  assert.ok(b.lastAt >= declaredAt);
  // inside one minute a second measuring does not write again
  put(repo, "src/more.js", lines(5));
  age(home); stop(home, repo);
  assert.equal(recs(home)[0].measured, 7, "at most once a minute");
  ageBuild(home); age(home); stop(home, repo);
  assert.equal(recs(home)[0].measured, 12);
  // all marked done: finished
  decl(home, repo, "Job", "[x] alpha | core | 100 | src\n[x] beta | docs | 50 | docs\n");
  b = recs(home)[0];
  assert.equal(b.finished, true);
  assert.deepEqual(b.parts, { done: 2, total: 2 });
  assert.equal(b.measured, 12, "a re-declare keeps what was measured");
  assert.equal(recs(home).length, 1);
});

test("a corrupt builds.json is replaced, not fatal (declare and hook)", () => {
  const home = mktmp("home"), repo = mkr();
  fs.mkdirSync(path.dirname(buildsPath(home)), { recursive: true });
  fs.writeFileSync(buildsPath(home), "{not json");
  const r = decl(home, repo, "Job", BP);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(recs(home).length, 1);
  fs.writeFileSync(buildsPath(home), JSON.stringify({ v: 1, builds: "nope" }));
  put(repo, "src/new.js", lines(3));
  stop(home, repo);
  assert.equal(recs(home).length, 1);
  assert.equal(recs(home)[0].measured, 3);
  fs.writeFileSync(buildsPath(home), "[]");
  assert.equal(decl(home, repo, "Job", BP).status, 0);
  assert.equal(recs(home).length, 1);
});

test("a blueprint outside a git repo leaves no build (no village to stand in)", () => {
  const home = mktmp("home"), plain = mktmp("plain");
  assert.equal(decl(home, plain, "No repo", EXAMPLE).status, 0);
  assert.equal(fs.existsSync(buildsPath(home)), false);
});

test("herdr-build, an alias of the script, behaves the same and tells agents its own name", () => {
  const home = mktmp("home"), repo = mkr(), bin = mktmp("bin");
  const alias = path.join(bin, "herdr-build");
  fs.symlinkSync(SCRIPT, alias);
  const env = { ...process.env, HERDR_APP_HOME: home, HC_TERMINAL_ID: "t-test" };
  const viaAlias = (args, input = "") => spawnSync(process.execPath, [alias, ...args], { cwd: repo, input, encoding: "utf8", env });
  const c = viaAlias(["context"]);
  assert.equal(c.status, 0, c.stderr);
  assert.equal(c.stdout, run(["context"], { home, cwd: repo }).stdout, "same text under both names");
  assert.match(c.stdout, /herdr-build blueprint "<what is being built>"/);
  const r = viaAlias(["blueprint", "Via alias"], BP);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^blueprint: Via alias \(2 components/);
  assert.equal(recs(home)[0].title, "Via alias");
});

test("a build's lines count source code only; measuredAll keeps the old total; the tier follows the code", () => {
  const home = mktmp("home"), repo = mkr();
  decl(home, repo, "Job", "[~] alpha | core | 100 | src, data, kit\n");
  put(repo, "src/new.js", lines(100)); // tracked-to-be code, untracked
  put(repo, "data/big.json", lines(3000));
  put(repo, "kit/x.js", lines(500)); // generated: under a skipped folder
  stop(home, repo);
  const b = recs(home)[0];
  assert.equal(b.measured, 100);
  assert.equal(b.measuredAll, 3600);
  assert.equal(buildTierOf(b.measured), buildTierOf(100), "the tier follows 100, not 3600");
  assert.notEqual(buildTierOf(b.measured), buildTierOf(b.measuredAll));
  assert.equal(state(home).measured.alpha, 100);
  assert.equal(state(home).measuredAll.alpha, 3600);
  const sh = (...a) => spawnSync("git", a, { cwd: repo, encoding: "utf8" });
  sh("add", "-A"); // tracked changes are filtered too
  put(repo, "src/more.js", lines(10));
  ageBuild(home); age(home); stop(home, repo);
  assert.equal(recs(home)[0].measured, 110);
  assert.equal(recs(home)[0].measuredAll, 3610);
});

test("a re-declare drops the kept numbers of new or re-pathed components; the build's measured is null until all are measured", () => {
  const home = mktmp("home"), repo = mkr();
  decl(home, repo, "A", "[~] x | core | 10 | src\n[ ] y | core | 10 | lib\n");
  put(repo, "src/n.js", lines(7));
  put(repo, "lib/m.js", lines(5));
  stop(home, repo);
  assert.equal(recs(home)[0].measured, 12);
  decl(home, repo, "A", "[~] x | core | 10 | src\n[ ] y | core | 10 | lib2\n[ ] z | core | 10 | other\n");
  assert.equal(recs(home)[0].measured, null, "no partial sum");
  assert.equal(recs(home)[0].measuredAll, null);
  const st = state(home);
  assert.equal(st.measured.x, 7, "x kept");
  assert.equal(st.measured.y, null);
  assert.equal(st.measured.z, null);
  put(repo, "lib2/q.js", lines(4));
  stop(home, repo);
  assert.equal(recs(home)[0].measured, 7 + 4);
});
