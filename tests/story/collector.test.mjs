import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mkRepo, mktmp, git, put, lines, run, readJson } from "./_helpers.mjs";

const cityPath = (home) => path.join(home, "data/story/city.json");
const city = (home, extra = {}) => run(["city"], { home, cwd: home, extra: { HC_TERMINAL_ID: null, ...extra } });
const write = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === "string" ? o : JSON.stringify(o)); };

// outer repo (src/*.js), a repo nested inside it, a clone of the outer (same first commit)
function world() {
  const outer = mkRepo({ "src/a.js": lines(1200, "a"), "src/b.js": lines(300, "b"), "README.md": lines(5000, "doc") });
  const nested = mkRepo({ "x.py": lines(40), "y.py": lines(10) });
  const nestedHere = path.join(outer, "vendor-nested");
  fs.cpSync(nested, nestedHere, { recursive: true });
  const cloneParent = mktmp("clones");
  const clone = path.join(cloneParent, "clone");
  git(cloneParent, "clone", "-q", outer, clone);
  const home = mktmp("home");
  let seq = 0;
  const w = (cwd, start = 1000) => ({ h: "claude", id: `${cwd}#${++seq}`, cwd, sub: false, start, end: start + 60000, tin: 5, tout: 7, cost: 1.5, models: { m: 12 }, commits: 1, commitLog: [] });
  write(path.join(home, "data/usage/repos.json"), { [outer + "/src"]: outer, [nestedHere]: nestedHere, [clone]: clone, "/nowhere/gone": "/nowhere/gone" });
  write(path.join(home, "data/usage/cache.json"), { v: 8, files: { f: { r: [w(outer + "/src"), w(outer + "/src"), w(nestedHere), w(clone, 5000)] } } });
  write(path.join(home, "data/usage/commits.json"), { v: 1, counts: {} });
  return { outer, nestedHere, clone, home };
}
const byId = (c, id) => c.projects.find((p) => p.id === id);

test("the collector prints one receipt and stores the city file", () => {
  const { outer, nestedHere, clone, home } = world();
  const r = city(home);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout.trim(), /^city: 3 projects, 2 streets, [\d,]+ lines$/);
  const c = readJson(cityPath(home));
  assert.equal(c.v, 2);
  assert.equal(c.projects.length, 3, "a folder that is gone is no building");
  const o = byId(c, outer);
  assert.equal(o.allLines, 6500, "all tracked text: README.md counts, the empty tree is the base");
  assert.equal(o.lines, 1500, "code lines: README.md does not");
  assert.equal(o.files, 3);
  assert.equal(o.tier, 2);
  assert.equal(o.material, "timber");
  assert.match(o.head, /^[0-9a-f]{40}$/);
  assert.equal(o.facts.sessions, 2);
  assert.equal(byId(c, nestedHere).material, "stone");
  assert.equal(byId(c, nestedHere).street, o.street, "nested: the outer project's street");
  assert.equal(byId(c, clone).twinOf, outer);
  assert.equal(byId(c, clone).family, o.family);
  assert.equal(fs.readdirSync(path.join(home, "data/story")).filter((n) => n.endsWith(".tmp") || n.endsWith(".lock")).length, 0);
  const total = c.projects.reduce((n, p) => n + p.lines, 0);
  assert.equal(r.stdout.trim(), `city: 3 projects, 2 streets, ${total.toLocaleString("en-US")} lines`);
});

test("without HC_TERMINAL_ID or any usage files it still works", () => {
  const home = mktmp("home");
  const r = city(home);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "city: 0 projects, 0 streets, 0 lines");
  assert.deepEqual(readJson(cityPath(home)).projects, []);
});

test("malformed usage files and a malformed city file do not crash it", () => {
  const { outer, home } = world();
  for (const n of ["cache.json", "repos.json", "commits.json"]) write(path.join(home, "data/usage", n), "{not json");
  write(cityPath(home), "][");
  write(path.join(home, "data/story/bad.blueprint.json"), "nope");
  write(path.join(home, "data/story/odd.blueprint.json"), { base: { root: 5 } });
  const r = city(home);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "city: 0 projects, 0 streets, 0 lines");
  // wrong types inside valid json
  write(path.join(home, "data/usage/repos.json"), { [outer]: outer, a: 5, b: null, "rel/path": "rel" });
  write(path.join(home, "data/usage/cache.json"), { files: { f: "x", g: { r: "y" }, h: { r: [null, 3, { cwd: outer }] } } });
  write(path.join(home, "data/usage/commits.json"), []);
  const r2 = city(home);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(r2.stdout.trim(), "city: 1 project, 1 street, 1,500 lines");
});

test("blueprints give builds, design and dates", () => {
  const { outer, clone, home } = world();
  const bp = (name, root, design, at) => write(path.join(home, `data/story/${name}.blueprint.json`), { base: { root, commit: "x", at: at - 5 }, design, at });
  bp("t1", outer, "tavern", 1000); bp("t2", outer, "forge", 2000); bp("t3", clone, null, 3000);
  assert.equal(city(home).status, 0);
  const c = readJson(cityPath(home));
  const o = byId(c, outer);
  assert.deepEqual([o.builds, o.design, o.firstBuildAt, o.lastBuildAt], [2, "forge", 995, 2000]);
  assert.equal(byId(c, clone).design, "forge", "a twin takes its family's design when it chose none");
});

test("lots stay put on a second run after a third repo appears; cached numbers are reused while HEAD is unchanged", () => {
  const { outer, nestedHere, clone, home } = world();
  assert.equal(city(home).status, 0);
  const c1 = readJson(cityPath(home));
  const third = mkRepo({ "z.rs": lines(2000) });
  const repos = readJson(path.join(home, "data/usage/repos.json"));
  write(path.join(home, "data/usage/repos.json"), { ...repos, [third]: third });
  // git unavailable for the clone on the second run: a PATH without git, only the clone's numbers can come from the cache
  const noGit = mktmp("nogit");
  const r = city(home, { PATH: noGit });
  assert.equal(r.status, 0, r.stderr);
  const c2 = readJson(cityPath(home));
  assert.equal(c2.projects.length, 4);
  assert.equal(byId(c2, third).lines, null, "a new repo that git cannot measure is a building of unknown size, not of size 0");
  assert.equal(byId(c2, third).tierKnown, false);
  for (const p of c1.projects) {
    const q = byId(c2, p.id);
    assert.deepEqual(q.lot, p.lot);
    assert.equal(q.lines, p.lines, "numbers kept when git cannot answer");
  }
  // git back: the third repo appears, the old lots do not move
  assert.equal(city(home).status, 0);
  const c3 = readJson(cityPath(home));
  assert.equal(c3.projects.length, 4);
  for (const p of c1.projects) assert.deepEqual(byId(c3, p.id).lot, p.lot);
  assert.equal(byId(c3, third).lines, 2000);
  // HEAD unchanged for `clone`: git calls beyond rev-parse would find a different number if they ran. Plant a wrong
  // cached value and a shim git that answers only `rev-parse HEAD`; the planted value must survive.
  const planted = readJson(cityPath(home));
  byId(planted, clone).lines = 424242;
  write(cityPath(home), planted);
  const bin = mktmp("shim");
  fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh\nfor a in "$@"; do case "$a" in rev-parse) exec ${realGit()} "$@";; esac; done\nexit 1\n`, { mode: 0o755 });
  const r4 = city(home, { PATH: `${bin}:${process.env.PATH}` });
  assert.equal(r4.status, 0, r4.stderr);
  const c4 = readJson(cityPath(home));
  assert.equal(byId(c4, clone).lines, 424242, "HEAD unchanged: the cached lines are reused, git is not asked");
  assert.equal(byId(c4, outer).lines, byId(c3, outer).lines);
  // HEAD moved: the number is measured again
  put(clone, "more.js", lines(7, "m")); git(clone, "add", "-A"); git(clone, "commit", "-q", "-m", "more");
  assert.equal(city(home).status, 0);
  assert.equal(byId(readJson(cityPath(home)), clone).lines, 1507);
});

test("a building's size follows the project's own code, not data, type files or vendored sources", () => {
  const repo = mkRepo({
    "src/app.js": lines(100),
    "home/data/big.json": lines(5000, "j"),
    "types/api.d.ts": lines(2000, "t"),
    "vendor/lib/x.js": lines(3000, "v"),
    "README.md": lines(50, "r"),
  });
  const home = mktmp("home");
  write(path.join(home, "data/usage/repos.json"), { [repo]: repo });
  assert.equal(city(home).status, 0);
  const p = byId(readJson(cityPath(home)), repo);
  assert.equal(p.lines, 100);
  assert.equal(p.codeFiles, 1);
  assert.equal(p.allLines, 100 + 5000 + 2000 + 3000 + 50);
  assert.equal(p.files, 5);
  assert.equal(p.tier, 1);
  assert.equal(p.ext, "js");
  assert.equal(readJson(cityPath(home)).counting, 2);
});

test("a city counted by an older rule is recounted once, even with HEAD unchanged", () => {
  const repo = mkRepo({ "src/a.js": lines(10), "data/x.json": lines(900, "j") });
  const home = mktmp("home");
  write(path.join(home, "data/usage/repos.json"), { [repo]: repo });
  assert.equal(city(home).status, 0);
  const c = readJson(cityPath(home));
  const old = { ...c, counting: 1, projects: c.projects.map((p) => ({ ...p, lines: 910, allLines: undefined })) };
  write(cityPath(home), old);
  assert.equal(city(home).status, 0);
  const p = byId(readJson(cityPath(home)), repo);
  assert.equal(p.lines, 10);
  assert.equal(p.allLines, 910);
});

function realGit() {
  for (const d of (process.env.PATH || "").split(":")) if (d && fs.existsSync(path.join(d, "git"))) return path.join(d, "git");
  return "git";
}

test("a collector run is not started twice at once, and the stale lock of a dead run is cleared", () => {
  const { home } = world();
  write(cityPath(home) + ".lock", "");
  const r = city(home);
  assert.match(r.stdout, /another collector is running/);
  const old = new Date(Date.now() - 10 * 60 * 1000);
  fs.utimesSync(cityPath(home) + ".lock", old, old);
  assert.match(city(home).stdout, /^city: 3 projects/);
});

test("the hook's Stop starts the collector at most once in 10 minutes and never fails the hook", async () => {
  const { home, outer } = world();
  const stop = () => run(["hook", "Stop"], { home, cwd: outer, input: JSON.stringify({ hook_event_name: "Stop" }) });
  const waitFor = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  assert.equal(stop().status, 0);
  assert.ok(await waitFor(() => { try { return readJson(cityPath(home)).projects.length === 3; } catch { return false; } }), "no city file after a Stop");
  const c = readJson(cityPath(home));
  assert.equal(stop().status, 0);
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(readJson(cityPath(home)).at, c.at, "fresh city file: not collected again");
  fs.writeFileSync(cityPath(home), JSON.stringify({ ...c, at: Date.now() - 11 * 60 * 1000 }));
  assert.equal(stop().status, 0);
  assert.ok(await waitFor(() => readJson(cityPath(home)).at > Date.now() - 5000), "stale city file: collected again");
  // a broken city file does not break the hook
  fs.writeFileSync(cityPath(home), "][");
  assert.equal(stop().status, 0);
});

// ---- city-data.js: the same city, as a script the 3D page loads from file:// ----
import vm from "node:vm";
const dataJs = (home) => path.join(home, "data/story/city-data.js");
const evalData = (text) => { const ctx = { window: {} }; vm.runInNewContext(text, ctx); return ctx.window.STORY_CITY; };

test("city-data.js carries the same city as city.json, as a script", () => {
  const { home } = world();
  assert.equal(city(home).status, 0);
  const text = fs.readFileSync(dataJs(home), "utf8");
  assert.ok(text.startsWith("window.STORY_CITY = "));
  assert.ok(text.endsWith(";\n"));
  assert.deepEqual(JSON.parse(JSON.stringify(evalData(text))), readJson(cityPath(home)));
  assert.deepEqual(fs.readdirSync(path.dirname(cityPath(home))).filter((f) => f.endsWith(".tmp")), []);
});

test("a project named like a closing script tag comes back intact and cannot close the script", () => {
  const evil = "</script><script>alert(1)\u2028x\u2029y";
  const src = mkRepo({ "m.py": lines(30) });
  const dir = path.join(mktmp("evil"), "<b>town"); // a folder name cannot hold a slash: the full string rides in a blueprint's design
  fs.cpSync(src, dir, { recursive: true });
  const home = mktmp("home");
  write(path.join(home, "data/usage/repos.json"), { [dir]: dir });
  write(path.join(home, "data/usage/cache.json"), { v: 8, files: { f: { r: [{ h: "claude", id: "e#1", cwd: dir, sub: false, start: 1000, end: 61000, tin: 5, tout: 7, cost: 1.5, models: { m: 12 }, commits: 1, commitLog: [] }] } } });
  write(path.join(home, "data/usage/commits.json"), { v: 1, counts: {} });
  write(path.join(home, "data/story/e.blueprint.json"), { base: { root: dir, commit: "x", at: 1 }, design: evil, at: 2 });
  assert.equal(city(home).status, 0);
  const text = fs.readFileSync(dataJs(home), "utf8");
  assert.ok(!text.includes("</script>"), "a literal </script> in the data file");
  assert.ok(!text.includes("\u2028") && !text.includes("\u2029"), "a raw line separator in the data file");
  const c = readJson(cityPath(home));
  assert.deepEqual(c.projects.map((p) => [p.name, p.design]), [["<b>town", evil]], "the project and its design are in the town");
  assert.deepEqual(JSON.parse(JSON.stringify(evalData(text))), c);
});

test("a repo with two builds gives a village with a hall and two buildings of the right tiers; the record is read", () => {
  const { outer, home } = world();
  const rec = (id, title, measured, startedAt, finished) => ({ id, root: outer, title, design: null, base: { commit: "x", at: startedAt }, startedAt, lastAt: startedAt + 1, terminal: "t", est: 1, measured, parts: { done: finished ? 2 : 1, total: 2 }, finished });
  write(path.join(home, "data/story/builds.json"), { v: 1, builds: [rec("b2", "Big", 2500, 200, true), rec("b1", "Small", 120, 100, false)] });
  const r = city(home);
  assert.equal(r.status, 0, r.stderr);
  const c = readJson(cityPath(home));
  assert.equal(c.v, 2);
  assert.deepEqual(c.world, { cols: 4 });
  assert.equal(c.villages.length, 3);
  const v = c.villages.find((q) => q.id === outer);
  assert.deepEqual(v.buildings.map((b) => [b.kind, b.title, b.lines, b.tier, b.finished]), [["hall", path.basename(outer), 1500, 2, true], ["build", "Small", 120, 1, false], ["build", "Big", 2500, 3, true]]);
  assert.deepEqual(v.buildings.map((b) => b.lot), [{ row: 2, col: 2 }, { row: 2, col: 3 }, { row: 3, col: 3 }]);
  for (const other of c.villages.filter((q) => q.id !== outer)) assert.deepEqual(other.buildings.map((b) => b.kind), ["hall"]);
  assert.equal(new Set(c.villages.map((q) => `${q.cell.row},${q.cell.col}`)).size, 3);
  // city-data.js carries version 2 too
  assert.deepEqual(JSON.parse(JSON.stringify(evalData(fs.readFileSync(dataJs(home), "utf8")))), c);
  // a second run keeps every lot and cell; a build from a repo no usage record names still gets its village
  const again = readJson((city(home), cityPath(home)));
  assert.deepEqual(again.villages.map((q) => [q.id, q.cell, q.buildings.map((b) => b.lot)]), c.villages.map((q) => [q.id, q.cell, q.buildings.map((b) => b.lot)]));
  const lone = mkRepo({ "m.py": lines(30) });
  write(path.join(home, "data/story/builds.json"), { v: 1, builds: [rec("b1", "Small", 120, 100, false), { ...rec("b9", "Solo", 9, 300, false), root: lone }] });
  assert.equal(city(home).status, 0);
  const c3 = readJson(cityPath(home));
  assert.deepEqual(c3.villages.find((q) => q.id === lone).buildings.map((b) => b.title), [path.basename(lone), "Solo"]);
  assert.deepEqual(c3.villages.find((q) => q.id === outer).buildings.map((b) => b.title), [path.basename(outer), "Small"], "a build gone from the record leaves the village but the lot of Small is kept");
  // a broken record is just empty
  write(path.join(home, "data/story/builds.json"), "][");
  assert.equal(city(home).status, 0);
  assert.equal(readJson(cityPath(home)).villages.find((q) => q.id === outer).buildings.length, 1);
});
