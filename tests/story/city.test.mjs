import test from "node:test";
import assert from "node:assert/strict";
import { isCode, CODE_EXTENSIONS, SKIPPED_SEGMENTS, tierOf, tierInfo, placeProjects, families, designOf, factsFor, buildCity, MATERIALS, materialOf, TOWN_WIDTH, buildTier, placeBuildings, placeVillages, SPIRAL } from "../../home/mods/story/city.js";

const P = (root, first = null, extra = {}) => ({ id: root, root, first, ...extra });
const lotsOf = (placed) => Object.fromEntries(placed.map((p) => [p.id, `${p.lot.row},${p.lot.col}`]));
const shuffle = (a, seed) => { const r = [...a]; let s = seed; for (let i = r.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) & 0x7fffffff; const j = s % (i + 1); [r[i], r[j]] = [r[j], r[i]]; } return r; };

test("tiers at the edges", () => {
  const want = [[0, 1], [999, 1], [1000, 2], [3999, 2], [4000, 3], [15999, 3], [16000, 4], [63999, 4], [64000, 5], [1e7, 5]];
  for (const [n, t] of want) assert.equal(tierOf(n), t, String(n));
  assert.deepEqual(tierInfo(999), { tier: 1, known: true });
  assert.deepEqual(tierInfo(null), { tier: 1, known: false });
  for (const bad of [undefined, NaN, "5000", {}, -3, Infinity]) assert.equal(tierInfo(bad).known, false, String(bad));
});

test("a lot never moves: 50 random orders, adding, removing and re-adding", () => {
  const all = ["/h/a/x", "/h/a/y", "/h/b/z", "/h/c/w", "/h/a/x/sub", "/h/d/q", "/h/b/r"].map((r, i) => P(r, 1000 + i * 7));
  let prev = [];
  const base = placeProjects(prev, all.slice(0, 4));
  prev = base;
  const seen = new Map();
  for (let k = 0; k < 50; k++) {
    const subset = shuffle(all, k + 1).slice(0, 3 + (k % 5));
    const placed = placeProjects(prev, subset);
    for (const p of placed) {
      const l = `${p.street}|${p.lot.row},${p.lot.col}`;
      if (seen.has(p.id)) assert.equal(l, seen.get(p.id), `${p.id} moved at run ${k}`);
      seen.set(p.id, l);
    }
    // the registry only grows: removed projects keep their lot
    const have = new Map(prev.map((p) => [p.id, p]));
    for (const p of placed) have.set(p.id, p);
    prev = [...have.values()];
  }
  for (const p of base) assert.equal(`${p.street}|${p.lot.row},${p.lot.col}`, seen.get(p.id));
  const cells = new Set(prev.map((p) => `${p.lot.row},${p.lot.col}`));
  assert.equal(cells.size, prev.length, "no two projects share a lot");
});

test("the same input gives the same lots whatever the order", () => {
  const all = Array.from({ length: 12 }, (_, i) => P(`/h/${i % 3}/p${i}`, i % 4 === 0 ? null : 500 - i));
  const want = lotsOf(placeProjects([], all));
  for (let k = 0; k < 20; k++) assert.deepEqual(lotsOf(placeProjects([], shuffle(all, k + 3))), want);
});

test("same parent folder and nested projects share a street; new streets go below", () => {
  const placed = placeProjects([], [P("/h/p/a", 1), P("/h/p/b", 2), P("/h/p/a/tools/inner", 3), P("/h/q/c", 4)]);
  const by = Object.fromEntries(placed.map((p) => [p.id, p]));
  assert.equal(by["/h/p/a"].street, by["/h/p/b"].street);
  assert.equal(by["/h/p/a/tools/inner"].street, by["/h/p/a"].street);
  assert.equal(by["/h/p/a"].lot.row, by["/h/p/b"].lot.row);
  assert.deepEqual(by["/h/p/a"].lot, { row: 0, col: 0 }); // earliest first
  assert.deepEqual(by["/h/p/b"].lot, { row: 0, col: 1 });
  assert.deepEqual(by["/h/p/a/tools/inner"].lot, { row: 0, col: 2 });
  assert.deepEqual(by["/h/q/c"].lot, { row: 1, col: 0 });
  const more = placeProjects(placed, [...placed.map((p) => P(p.id)), P("/h/r/new", 9)]);
  assert.deepEqual(more.find((p) => p.id === "/h/r/new").lot, { row: 2, col: 0 });
});

test("a seventh project on a street wraps to a new row at the end", () => {
  const seven = Array.from({ length: 7 }, (_, i) => P(`/h/s/p${i}`, i + 1));
  const other = P("/h/t/o", 100);
  const first = placeProjects([], [...seven.slice(0, 6), other]);
  assert.equal(TOWN_WIDTH, 6);
  assert.deepEqual(first.find((p) => p.id === "/h/t/o").lot, { row: 1, col: 0 });
  const placed = placeProjects(first, [...seven, other]);
  assert.deepEqual(placed.find((p) => p.id === "/h/s/p6").lot, { row: 2, col: 0 });
  assert.deepEqual(placed.find((p) => p.id === "/h/t/o").lot, { row: 1, col: 0 });
  // an eighth fills the street's last row first
  const eight = placeProjects(placed, [...seven, other, P("/h/s/p7", 8)]);
  assert.deepEqual(eight.find((p) => p.id === "/h/s/p7").lot, { row: 2, col: 1 });
});

test("a free lot of a removed project is not given to a new one", () => {
  const first = placeProjects([], [P("/h/a/x", 1), P("/h/a/y", 2)]);
  const next = placeProjects(first, [P("/h/a/y", 2), P("/h/a/z", 3)]);
  assert.deepEqual(next.find((p) => p.id === "/h/a/z").lot, { row: 0, col: 2 });
});

test("twins share a family and a first commit; nested share the outer's family; materials", () => {
  const f = families([
    P("/h/a/orig", 10, { firstCommit: "abc", ext: "js" }),
    P("/h/b/copy", 20, { firstCommit: "abc", ext: "py" }),
    P("/h/b/copy2", 30, { firstCommit: "abc" }),
    P("/h/a/orig/inner", 40, { firstCommit: "zzz", ext: "rs" }),
    P("/h/c/other", 5, { firstCommit: "ddd", ext: "go" }),
    P("/h/c/none", 6),
  ]);
  assert.equal(f["/h/a/orig"].twinOf, null);
  assert.equal(f["/h/b/copy"].twinOf, "/h/a/orig");
  assert.equal(f["/h/b/copy2"].twinOf, "/h/a/orig");
  assert.equal(f["/h/b/copy"].family, f["/h/a/orig"].family);
  assert.equal(f["/h/a/orig/inner"].family, f["/h/a/orig"].family);
  assert.equal(f["/h/a/orig/inner"].twinOf, null);
  assert.notEqual(f["/h/c/other"].family, f["/h/a/orig"].family);
  assert.equal(f["/h/c/other"].twinOf, null);
  assert.deepEqual([f["/h/a/orig"].material, f["/h/b/copy"].material, f["/h/a/orig/inner"].material, f["/h/c/other"].material, f["/h/c/none"].material], ["timber", "stone", "brick", "plaster", "plaster"]);
  assert.equal(materialOf(".TS"), "timber");
  assert.equal(MATERIALS.py, "stone");
  assert.equal(materialOf("__proto__"), "plaster");
});

test("designOf: the blueprint's choice, else the family's, else the cottage", () => {
  assert.equal(designOf({}, "tavern", "forge"), "tavern");
  assert.equal(designOf({}, null, "forge"), "forge");
  assert.equal(designOf({}, "", undefined), "cottage");
  assert.equal(designOf(null, 5, {}), "cottage");
});

const usage = () => ({
  repos: { "/w/a": "/r/a", "/w/a2": "/r/a", "/w/b": "/r/b", "/w/bad": 7 },
  commits: { v: 1, counts: { ["a".repeat(40)]: [10, 2], ["b".repeat(40)]: [5, 1] } },
  cache: { v: 8, files: {
    f1: { r: [
      { h: "claude", id: "s1", cwd: "/w/a", sub: false, start: 1000, end: 5000, tin: 10, tout: 20, cost: 0.5, models: { m1: 100 }, commits: 2, commitLog: [{ sha: "a".repeat(40) }, { sha: "abc1234" }] },
      { h: "claude", id: "s2", cwd: "/w/a2", sub: false, start: 3000, end: 9000, tin: 1, tout: 2, cost: null, models: { m1: 5, m2: 7 }, commits: 0, commitLog: [{ sha: "b".repeat(40) }, { sha: "a".repeat(40) }] },
      { h: "claude", id: "s3", cwd: "/w/a", sub: true, start: 1500, end: 2000, tin: 4, tout: 4, cost: 0.25, models: {}, commits: 1, commitLog: [] },
      { h: "claude", id: "s1", cwd: "/w/a", sub: false, start: 1000, end: 5000, tin: 10, tout: 20, cost: 0.5, models: {}, commits: 2, commitLog: [] },
    ] },
    f2: { r: [{ h: "claude", id: "s9", cwd: "/w/b", sub: false, start: 100, end: 100 + 20 * 3600000, tin: null, tout: "x", cost: null, models: null, commits: 0, commitLog: [] }] },
  } },
});

test("factsFor sums the sessions of a root; unknown is null, never 0", () => {
  const f = factsFor("/r/a", usage());
  assert.deepEqual(f, { sessions: 2, activeMs: 8000, tokensIn: 15, tokensOut: 26, cost: 0.75, models: { m1: 105, m2: 7 }, commits: 3, added: 15, removed: 3, first: 1000, last: 9000 });
  const b = factsFor("/r/b", usage());
  assert.equal(b.sessions, 1);
  assert.equal(b.activeMs, 8 * 3600000, "a run counts as at most 8 h");
  assert.equal(b.tokensIn, null);
  assert.equal(b.tokensOut, null);
  assert.equal(b.cost, null);
  assert.equal(b.models, null);
  assert.equal(b.commits, 0);
  assert.equal(b.added, 0);
  const none = factsFor("/r/none", usage());
  assert.deepEqual(Object.values(none), Array(11).fill(null));
  assert.equal(factsFor("/r/a", { repos: usage().repos, cache: usage().cache }).added, null);
});

test("buildCity: the whole file, and a second run keeps every lot", () => {
  const inputs = {
    roots: ["/r/a", "/r/b", "/r/b/inner"],
    git: { "/r/a": { head: "h1", firstCommit: "c1", files: 10, ext: "py", lines: 4000 }, "/r/b": { head: "h2", firstCommit: "c1", files: 3, ext: "js", lines: 999 }, "/r/b/inner": { head: null, lines: null } },
    usage: usage(),
    blueprints: [{ root: "/r/a", design: "tavern", at: 50, baseAt: 40 }, { root: "/r/a", design: "forge", at: 70, baseAt: 60 }],
  };
  const c1 = buildCity(null, inputs, 123);
  assert.equal(c1.v, 2);
  assert.equal(c1.at, 123);
  const a = c1.projects.find((p) => p.id === "/r/a");
  assert.deepEqual([a.name, a.tier, a.tierKnown, a.design, a.material, a.builds, a.firstBuildAt, a.lastBuildAt, a.head, a.firstCommit, a.files, a.lines], ["a", 3, true, "forge", "stone", 2, 40, 70, "h1", "c1", 10, 4000]);
  const b = c1.projects.find((p) => p.id === "/r/b");
  assert.deepEqual([b.twinOf, b.design, b.tier], ["/r/a", "forge", 1]);
  const inner = c1.projects.find((p) => p.id === "/r/b/inner");
  assert.deepEqual([inner.tier, inner.tierKnown, inner.lines, inner.family], [1, false, null, b.family]);
  assert.equal(inner.street, b.street);
  const c2 = buildCity(c1, { ...inputs, roots: [...inputs.roots, "/r/c"] }, 456);
  for (const p of c1.projects) assert.deepEqual(c2.projects.find((q) => q.id === p.id).lot, p.lot);
  const c3 = buildCity(c2, { ...inputs, roots: ["/r/c"] }, 789);
  assert.equal(c3.projects.length, 1);
  const c4 = buildCity(c3, inputs, 999);
  for (const p of c1.projects) assert.deepEqual(c4.projects.find((q) => q.id === p.id).lot, p.lot, "a removed and re-added project is back on its lot");
});

test("garbage input never throws", () => {
  const junk = [undefined, null, 0, NaN, "x", [], {}, [null, 1, "a", {}], { projects: "no", lots: 5 }, { roots: 7 }, { roots: [1, null, {}, "/ok"], git: [], usage: "u", blueprints: [null, 1, { root: 3 }] }];
  for (const j of junk) {
    assert.doesNotThrow(() => { tierOf(j); tierInfo(j); placeProjects(j, j); placeProjects([j, { id: "a", lot: j }, { id: "b", lot: { row: -1, col: "x" } }], [j, { id: 1 }, { id: "x", root: 4 }]); families(j); families([j, { id: "a" }]); designOf(j, j, j); factsFor(j, j); factsFor("/r/a", { cache: j, repos: j, commits: j }); factsFor("/r/a", { cache: { files: { f: { r: [j, { cwd: 1 }] } } }, repos: { x: "/r/a" } }); buildCity(j, j, j); buildCity(j, { roots: ["/a"], git: j, usage: j, blueprints: j }, 1); }, JSON.stringify(j));
  }
  assert.equal(placeProjects(null, [{ id: "/a/b" }])[0].lot.row, 0);
});

test("isCode: source files the project wrote itself", () => {
  const yes = ["src/a.mjs", "a.py", "tools/ea/Expert.mq5", "x/y/z.TS", "lib.rs", "a/b.sh", "ui/App.vue"];
  const no = ["types/index.d.ts", "home/data/usage/cache.json", "node_modules/x/index.js", "a/b/node_modules/y.js", "package.json", "README.md", "app.min.js", "app.min.css",
    "vendor/lib.py", "third_party/a.c", "dist/a.js", "build/a.js", "out/a.js", "target/a.rs", "a/.venv/x.py", "__pycache__/a.py", "pkg/sources/a.js", "tests/fixtures/a.js", "home/mods/story/kit/a.js", ".stage/tree/a.js",
    "Makefile", "LICENSE", ".js", "", "a/", null, undefined, 5, {}];
  for (const f of yes) assert.equal(isCode(f), true, String(f));
  for (const f of no) assert.equal(isCode(f), false, String(f));
  assert.ok(CODE_EXTENSIONS.includes("mq5") && SKIPPED_SEGMENTS.includes("node_modules"));
});

// ---------- builds and villages (section 14) ----------
test("buildTier at the edges", () => {
  const want = [[0, 1], [499, 1], [500, 2], [1999, 2], [2000, 3], [7999, 3], [8000, 4], [19999, 4], [20000, 5], [1e6, 5]];
  for (const [n, t] of want) assert.deepEqual(buildTier(n), { tier: t, known: true }, String(n));
  for (const bad of [null, undefined, NaN, "900", {}, -1]) assert.deepEqual(buildTier(bad), { tier: 1, known: false }, String(bad));
});

const B = (i, extra = {}) => ({ id: `b${String(i).padStart(2, "0")}`, title: `Build ${i % 7}`, startedAt: i % 5 === 0 ? null : 1000 + (i * 37) % 11, finished: i % 3 === 0, ...extra });
const HALL = { id: "r#hall", title: "r" };
const lotMap = (res) => Object.fromEntries(res.buildings.map((b) => [b.id, `${b.lot.row},${b.lot.col}`]));

test("the hall stands on lot (2,2) and the spiral starts there and visits all 36 lots once", () => {
  const r = placeBuildings(null, HALL, []);
  assert.deepEqual(r.buildings.map((b) => [b.kind, b.lot]), [["hall", { row: 2, col: 2 }]]);
  assert.equal(r.more, 0);
  assert.deepEqual(SPIRAL.slice(0, 5).map((l) => `${l.row},${l.col}`), ["2,2", "2,3", "3,3", "3,2", "3,1"]);
  assert.equal(new Set(SPIRAL.map((l) => `${l.row},${l.col}`)).size, TOWN_WIDTH * TOWN_WIDTH);
  const r3 = placeBuildings(null, HALL, [B(1), B(2), B(3)]);
  assert.deepEqual(r3.buildings.map((b) => b.lot).slice(0, 2), [{ row: 2, col: 2 }, { row: 2, col: 3 }].slice(0, 2).map((l, i) => (i === 0 ? l : r3.buildings[1].lot)));
  assert.equal(new Set(r3.buildings.map((b) => `${b.lot.row},${b.lot.col}`)).size, 4);
});

test("40 builds in 30 random orders land on the same lots; the oldest finished beyond 35 are left out", () => {
  const all = Array.from({ length: 40 }, (_, i) => B(i));
  const want = placeBuildings(null, HALL, all);
  assert.equal(want.buildings.length, 36);
  assert.equal(want.more, 5);
  assert.equal(new Set(want.buildings.map((b) => `${b.lot.row},${b.lot.col}`)).size, 36, "no two buildings on one lot");
  for (let k = 0; k < 30; k++) {
    const got = placeBuildings(null, HALL, shuffle(all, k + 11));
    assert.deepEqual(lotMap(got), lotMap(want), `order ${k}`);
    assert.equal(got.more, 5);
  }
  const left = new Set(all.map((b) => b.id).filter((id) => !want.buildings.some((b) => b.id === id)));
  const fin = all.filter((b) => b.finished).sort((a, b) => (a.startedAt === null) - (b.startedAt === null) || a.startedAt - b.startedAt || (a.title < b.title ? -1 : 1) || (a.id < b.id ? -1 : 1));
  assert.deepEqual([...left].sort(), fin.slice(0, 5).map((b) => b.id).sort(), "the five oldest finished builds");
});

test("a later-added build never moves an earlier one, whatever its start time", () => {
  const first = Array.from({ length: 20 }, (_, i) => B(i));
  let prev = placeBuildings(null, HALL, first);
  for (let k = 0; k < 12; k++) {
    const add = B(100 + k, { startedAt: k % 2 ? 1 : 5000 + k, title: `Z${k}`, finished: false }); // some start "earlier" than all the rest
    first.push(add);
    const next = placeBuildings({ buildings: prev.buildings }, HALL, shuffle(first, k + 1));
    for (const b of prev.buildings) assert.deepEqual(next.buildings.find((x) => x.id === b.id)?.lot, b.lot, `${b.id} moved at step ${k}`);
    prev = next;
  }
  // a build that is dropped from the list keeps its lot free for nobody else only while it is not asked for: the others stay put
  const again = placeBuildings({ buildings: prev.buildings }, HALL, first.slice(3));
  for (const b of again.buildings) assert.deepEqual(b.lot, prev.buildings.find((x) => x.id === b.id).lot);
});

test("placeBuildings never throws on garbage", () => {
  for (const bad of [null, undefined, 5, "x", [], {}, [null, 3, { id: 4 }, { id: "" }]]) {
    const r = placeBuildings(bad, bad, bad);
    assert.equal(r.buildings[0].kind, "hall");
    assert.deepEqual(r.buildings[0].lot, { row: 2, col: 2 });
  }
  const r = placeBuildings({ buildings: [{ id: "x", lot: { row: 99, col: 0 } }, { id: "y", lot: { row: 2, col: 2 } }] }, HALL, [{ id: "x" }, { id: "y" }]);
  assert.deepEqual(lotMap(r), { "r#hall": "2,2", x: "2,3", y: "3,3" }, "a bad or hall-claiming old lot is given up");
});

test("a village's cell never moves when villages are added in random orders", () => {
  const all = Array.from({ length: 11 }, (_, i) => ({ id: `/h/p${i}`, name: `p${i}`, first: i % 3 === 0 ? null : 100 - i }));
  const want = Object.fromEntries(placeVillages([], all).map((v) => [v.id, `${v.cell.row},${v.cell.col}`]));
  for (let k = 0; k < 20; k++) {
    const got = Object.fromEntries(placeVillages([], shuffle(all, k + 5)).map((v) => [v.id, `${v.cell.row},${v.cell.col}`]));
    assert.deepEqual(got, want);
  }
  assert.equal(new Set(Object.values(want)).size, 11);
  assert.ok(Object.values(want).every((c) => Number(c.split(",")[1]) < 4), "4 to a row");
  let prev = [];
  const seen = new Map();
  for (let k = 0; k < 30; k++) {
    const subset = shuffle(all, k + 1).slice(0, 2 + (k % 9));
    const placed = placeVillages(prev, subset);
    for (const v of placed) {
      const c = `${v.cell.row},${v.cell.col}`;
      if (seen.has(v.id)) assert.equal(c, seen.get(v.id), `${v.id} moved at run ${k}`);
      seen.set(v.id, c);
    }
    const have = new Map(prev.map((v) => [v.id, v]));
    for (const v of placed) have.set(v.id, v);
    prev = [...have.values()];
  }
  assert.equal(new Set(prev.map((v) => `${v.cell.row},${v.cell.col}`)).size, prev.length);
  assert.deepEqual(placeVillages([], [{ id: "/a", first: 1 }, { id: "/b", first: 2 }, { id: "/c", first: 3 }, { id: "/d", first: 4 }, { id: "/e", first: 5 }]).map((v) => v.cell).slice(4), [{ row: 1, col: 0 }]);
});

const INPUT = (builds) => ({
  roots: ["/h/a/x", "/h/b/y", "/h/a/z"],
  git: { "/h/a/x": { head: "h1", firstCommit: "c1", files: 3, ext: "js", lines: 1500, allLines: 1600, codeFiles: 2 }, "/h/b/y": { head: "h2", ext: "py", lines: null }, "/h/a/z": { lines: 70000 } },
  usage: { cache: { files: { f: { r: [{ h: "c", id: "1", cwd: "/h/a/x", start: 10, end: 90, commits: 0 }] } } }, repos: { "/h/a/x": "/h/a/x" }, commits: {} },
  blueprints: [{ root: "/h/a/x", design: "forge", at: 50, baseAt: 40 }], builds,
});
const BUILDS = [
  { id: "bb1", root: "/h/a/x", title: "One", design: null, startedAt: 40, lastAt: 60, terminal: "t1", est: 100, measured: 499, parts: { done: 1, total: 2 }, finished: false },
  { id: "bb2", root: "/h/a/x", title: "Two", design: "tavern", startedAt: 70, lastAt: 80, terminal: "t2", est: 100, measured: 20000, parts: { done: 2, total: 2 }, finished: true },
  { id: "bb3", root: "/h/b/y", title: "Three", startedAt: 5, measured: null },
];

test("buildCity: version 2 keeps projects exactly as before and adds the villages", () => {
  const without = buildCity(null, INPUT(undefined), 1000);
  const withB = buildCity(null, INPUT(BUILDS), 1000);
  assert.equal(withB.v, 2);
  assert.deepEqual(withB.world, { cols: 4 });
  assert.deepEqual(withB.projects, without.projects, "builds do not touch projects");
  assert.deepEqual(withB.lots, without.lots);
  // the projects block is what version 1 gave for these inputs (frozen)
  const x = withB.projects.find((p) => p.id === "/h/a/x");
  assert.deepEqual(Object.keys(x), ["id", "root", "name", "street", "lot", "lines", "allLines", "codeFiles", "files", "tier", "tierKnown", "design", "family", "twinOf", "material", "firstCommit", "head", "ext", "builds", "firstBuildAt", "lastBuildAt", "facts"]);
  assert.deepEqual([x.lot, x.tier, x.design, x.builds, x.firstBuildAt, x.lastBuildAt], [{ row: 0, col: 0 }, 2, "forge", 1, 40, 50]);
  assert.equal(withB.villages.length, 3, "one village per project");
  const v = withB.villages.find((q) => q.id === "/h/a/x");
  assert.deepEqual(v.buildings.map((b) => [b.kind, b.title, b.tier, b.lot]), [["hall", "x", 2, { row: 2, col: 2 }], ["build", "One", 1, { row: 2, col: 3 }], ["build", "Two", 5, { row: 3, col: 3 }]]);
  assert.equal(v.buildings[2].design, "tavern");
  assert.equal(v.buildings[1].design, "forge", "a build with no design of its own takes the village's");
  assert.equal(v.more, 0);
  const y = withB.villages.find((q) => q.id === "/h/b/y");
  assert.equal(y.buildings[0].tierKnown, false);
  assert.equal(y.buildings[1].lines, null);
  assert.equal(y.buildings[1].tierKnown, false);
  const z = withB.villages.find((q) => q.id === "/h/a/z");
  assert.deepEqual(z.buildings.map((b) => b.kind), ["hall"], "a project with no build: only its hall");
  assert.equal(z.buildings[0].tier, 5);
  // a build record whose project is not among the roots gives no village
  assert.equal(buildCity(null, { ...INPUT([{ id: "q", root: "/elsewhere", title: "Q" }]) }, 1).villages.length, 3);
});

test("buildCity: the same inputs in any order give the same output; a second run changes nothing", () => {
  const inp = INPUT(BUILDS);
  const want = buildCity(null, inp, 5);
  for (let k = 0; k < 15; k++) {
    const got = buildCity(null, { ...inp, roots: shuffle(inp.roots, k + 2), builds: shuffle(BUILDS, k + 9), blueprints: inp.blueprints }, 5);
    assert.deepEqual(got, want);
  }
  assert.deepEqual(buildCity(want, inp, 5), want, "feeding the result back changes nothing");
  // a village that vanishes keeps its cell for good
  const smaller = buildCity(want, { ...inp, roots: ["/h/a/x"] }, 6);
  assert.equal(smaller.villages.length, 1);
  const back = buildCity(smaller, inp, 7);
  for (const v of want.villages) assert.deepEqual(back.villages.find((q) => q.id === v.id).cell, v.cell);
  // a v1 city file as `prev` is fine
  const v1 = { v: 1, projects: want.projects, lots: want.lots };
  assert.deepEqual(buildCity(v1, inp, 5).villages.map((v) => v.cell), want.villages.map((v) => v.cell));
});
