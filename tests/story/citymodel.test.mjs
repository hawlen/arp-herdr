// BuildGame's world model (citymodel.js): a village per project on a world grid, its builds on their lots, the four
// woods round the whole land, zoom about a point, level of detail, culling.
import test from "node:test";
import assert from "node:assert/strict";
import KIT from "../../home/mods/story/kit/city/city-kit.js";
import {
  buildWorld, cull, villagesOf, assignWoods, clumpLook, project as proj, unproject, zoomCentre, worldToLayer, layerToWorld,
  ZOOMS, SIDES, FAINT, NOT_RECORDED, EMPTY_CITY_TEXT, CITY_DIR, VILLAGE_LOTS, IN_WORK_MS, sideAfter, clampZoom, villageKey, buildingKey,
} from "../../home/mods/story/citymodel.js";
import { woods } from "../../home/mods/story/forest.js";
import { NOW, project, fullCity, blueprint, limits, state, village, build, world } from "./city-fixture.mjs";

const W = woods(limits(), NOW);
const K = KIT.scale * KIT.s;
const P = VILLAGE_LOTS * KIT.world.pitch;
const model = (opts = {}) => buildWorld({ city: world(12), blueprints: [], woods: W, kit: KIT, camera: { side: "n", zoom: 3 }, now: NOW, ...opts });
const ground = (m, vid) => m.images.find((im) => im.kind === "ground" && m.villages.find((v) => v.vi === im.v)?.id === vid);
const of = (m, bid) => m.images.filter((im) => im.building === bid);

test("zoom steps: 0.125, 0.25, 0.5, 1, 2; clamped; every box whole pixels", () => {
  assert.deepEqual(ZOOMS, [0.125, 0.25, 0.5, 1, 2]);
  assert.equal(clampZoom(-1), 0);
  assert.equal(clampZoom(9), 4);
  for (let z = 0; z < 5; z++) {
    const m = model({ camera: { side: "s", zoom: z } });
    assert.equal(m.f, ZOOMS[z]);
    for (const im of m.images) for (const k of ["x", "y", "w", "h"]) assert.ok(Number.isInteger(im[k]), `${im.file} ${k}=${im[k]}`);
  }
});

test("a village never changes cell, and keeps its place among its neighbours turned, on every side and zoom", () => {
  const c = world(12);
  for (const side of SIDES) for (const z of [0, 3]) {
    const m = buildWorld({ city: c, woods: W, kit: KIT, camera: { side, zoom: z }, now: NOW });
    assert.equal(m.villages.length, 12);
    const g0 = ground(m, "/home/u/p/vil-0");
    for (const v of c.villages) {
      const g = ground(m, v.id);
      // the offset from village 0 is the cell offset in the world, turned with the land and drawn at the zoom
      const [sx, sy] = proj(side, K, v.cell.col * P, v.cell.row * P);
      assert.ok(Math.abs(g.x - g0.x - sx * m.f) <= 1 && Math.abs(g.y - g0.y - sy * m.f) <= 1, `${side} ${z} ${v.id}: ${g.x - g0.x},${g.y - g0.y} vs ${sx * m.f},${sy * m.f}`);
    }
  }
  // the right-hand neighbour of side n is down-right; a quarter turn later it is down-left (turned with the land)
  const n = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "n", zoom: 3 }, now: NOW });
  const e = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "e", zoom: 3 }, now: NOW });
  const d = (m) => { const a = ground(m, "/home/u/p/vil-0"), b = ground(m, "/home/u/p/vil-1"); return [Math.sign(b.x - a.x), Math.sign(b.y - a.y)]; };
  assert.deepEqual(d(n), [1, 1]);
  assert.deepEqual(d(e), [-1, 1]);
});

test("a building keeps its lot: it stands at its lot's anchor on its village's plan, on every side", () => {
  const c = world(5);
  for (const side of SIDES) {
    const m = buildWorld({ city: c, woods: W, kit: KIT, camera: { side, zoom: 3 }, now: NOW });
    for (const v of c.villages) {
      const g = ground(m, v.id);
      for (const b of v.buildings) {
        const im = of(m, b.id)[0];
        const a = KIT.lots[side][b.lot.row][b.lot.col];
        const fin = KIT.tiers[String(b.tier)].sides[side].finished;
        assert.deepEqual([im.x - g.x, im.y - g.y], [a[0] + fin.dx, a[1] + fin.dy], `${side} ${b.id}`);
      }
    }
    assert.equal(m.buildings, 5 * 4);
  }
});

test("version 1 input: one village per project, holding only its hall, cells in order of first activity", () => {
  const c = fullCity(); // 36 projects; facts.first is the same for all, so by name
  const vs = villagesOf(c);
  assert.equal(vs.length, 36);
  assert.ok(vs.every((v) => v.buildings.length === 1 && v.buildings[0].kind === "hall" && v.buildings[0].row === 2 && v.buildings[0].col === 2));
  assert.deepEqual(vs.slice(0, 5).map((v) => [v.name, v.cell.row, v.cell.col]), [["proj-0-0", 0, 0], ["proj-0-1", 0, 1], ["proj-0-2", 0, 2], ["proj-0-3", 0, 3], ["proj-0-4", 1, 0]]);
  const early = { projects: [project(0, 0), project(0, 1, { facts: { ...project(0, 1).facts, first: NOW - 99 * 86400000 } })] };
  assert.deepEqual(villagesOf(early).map((v) => v.name), ["proj-0-1", "proj-0-0"], "the earliest first");
  const m = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "n", zoom: 2 }, now: NOW });
  assert.equal(m.count, 36);
  assert.equal(m.buildings, 36);
  assert.match(of(m, "/home/u/p/proj-0-4#hall")[0].file, /\/t5-n\.png$/, "the hall is sized by the codebase");
  // a version 1 project under a fresh unfinished blueprint still gets its scaffold, as the City did
  const one = { projects: [project(2, 2)] };
  const w = buildWorld({ city: one, blueprints: [blueprint(project(2, 2).root, ["done", "work"], "t-9")], states: { "t-9": state("t-9", 60000) }, woods: W, kit: KIT, camera: { side: "n", zoom: 3 }, now: NOW });
  assert.deepEqual(of(w, `${project(2, 2).id}#hall`).map((i) => i.kind), ["finished", "scaffold", "logs"]);
});

test("zoom about the pointer keeps the world point under it fixed, for every step in both directions", () => {
  const c = world(12);
  for (const side of SIDES) {
    const ms = ZOOMS.map((_, z) => buildWorld({ city: c, woods: W, kit: KIT, camera: { side, zoom: z }, now: NOW }));
    let centre = { x: 37.5, y: -120.25 };
    const d = { x: 211, y: -97 }; // the pointer, from the middle of the view, screen px
    for (const [z0, z1] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 3], [3, 2], [2, 1], [1, 0]]) {
      const m0 = ms[z0], m1 = ms[z1];
      const f0 = worldToLayer(m0, centre);
      const under = layerToWorld(m0, { x: f0.x + d.x, y: f0.y + d.y });
      const c1 = zoomCentre(side, m0.K, centre, d, m0.f, m1.f);
      const f1 = worldToLayer(m1, c1);
      const after = layerToWorld(m1, { x: f1.x + d.x, y: f1.y + d.y });
      assert.ok(Math.abs(after.x - under.x) < 1e-6 && Math.abs(after.y - under.y) < 1e-6, `${side} ${z0}->${z1}`);
      centre = c1;
    }
    assert.ok(Math.abs(centre.x - 37.5) < 1e-9 && Math.abs(centre.y + 120.25) < 1e-9, "in and out again: the same centre");
  }
  // a real building under the pointer stays under it (to the pixel) from 0.125 to 2
  // (the pointer is put on the building's middle as the finest zoom draws it: at 0.125 half a drawn pixel is 4 kit px)
  const m0 = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "w", zoom: 0 }, now: NOW });
  const m4 = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "w", zoom: 4 }, now: NOW });
  const key = buildingKey("/home/u/p/vil-5#b1");
  const wp = layerToWorld(m4, m4.focusOf[key]);
  let centre = layerToWorld(m0, { x: m0.W / 2, y: m0.H / 2 });
  let fo = worldToLayer(m0, centre);
  const at0 = worldToLayer(m0, wp);
  const d = { x: at0.x - fo.x, y: at0.y - fo.y };
  for (let z = 1; z < 5; z++) {
    const prev = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "w", zoom: z - 1 }, now: NOW });
    const m = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "w", zoom: z }, now: NOW });
    centre = zoomCentre("w", m.K, centre, d, prev.f, m.f);
    fo = worldToLayer(m, centre);
    const b = m.focusOf[key];
    // whole pixels: the box and its half width are each rounded, so up to 1.5 px
    assert.ok(Math.abs(b.x - fo.x - d.x) <= 1.5 && Math.abs(b.y - fo.y - d.y) <= 1.5, `zoom ${m.f}: the building moved ${b.x - fo.x - d.x}, ${b.y - fo.y - d.y}`);
  }
  // project / unproject round trip
  for (const side of SIDES) { const [sx, sy] = proj(side, K, 123, -45); const [x, y] = unproject(side, K, sx, sy); assert.ok(Math.abs(x - 123) < 1e-9 && Math.abs(y + 45) < 1e-9); }
});

test("level of detail: at 0.25 and below ground, buildings and one name per village; above, names, scaffolds, logs, words", () => {
  const c = world(4);
  c.villages[1].buildings[2] = { ...c.villages[1].buildings[2], finished: false, terminal: "t-w" };
  const states = { "t-w": state("t-w", 60000) };
  for (let z = 0; z < 5; z++) {
    const m = buildWorld({ city: c, states, woods: woods(limits(NOW, { status: "error" }), NOW), kit: KIT, camera: { side: "n", zoom: z }, now: NOW });
    const kinds = new Set(m.images.map((i) => i.kind));
    assert.equal(m.villages.length, 4, "a name for every village at every zoom");
    if (ZOOMS[z] <= 0.25) {
      assert.equal(m.far, true);
      assert.ok(!kinds.has("scaffold") && !kinds.has("logs"), `zoom ${ZOOMS[z]}`);
      assert.equal(m.hits.length, 0, "no building names far out");
      // far out only the words of woods nobody has a reading for: 3 limits with no reading, 1 wood with no limit
      assert.deepEqual(m.words.map((w) => w.text).sort(), ["no limit", "no reading", "no reading", "no reading"]);
    } else {
      assert.equal(m.far, false);
      assert.ok(kinds.has("scaffold") && kinds.has("logs"), `zoom ${ZOOMS[z]}`);
      assert.equal(m.hits.length, 16, "one name per building");
      assert.ok(m.words.length > 0);
    }
    assert.equal(m.images.filter((i) => i.building).filter((i) => i.kind === "finished" || i.kind === "ghost").length, 16, "the buildings at every zoom");
  }
});

test("culling: a village off screen is left out, one half on it is kept, the woods by their own boxes", () => {
  const m = model({ camera: { side: "n", zoom: 2 } });
  const a = m.villages.find((v) => v.id === "/home/u/p/vil-0");
  const far = m.villages.find((v) => v.id === "/home/u/p/vil-11");
  // a view whose left half covers the right half of vil-0's box
  const rect = { x: a.x + Math.round(a.w / 2), y: a.y, w: a.w, h: a.h };
  const d = cull(m, rect);
  const ids = d.villages.map((v) => v.id);
  assert.ok(ids.includes(a.id), "half on: kept");
  assert.ok(!ids.includes(far.id), "off screen: left out");
  assert.ok(d.images.some((im) => im.v === a.vi && im.kind === "ground"));
  assert.ok(!d.images.some((im) => im.v === far.vi), "none of its images either");
  assert.ok(d.images.filter((im) => im.v === -1).every((im) => im.x < rect.x + rect.w && im.x + im.w > rect.x && im.y < rect.y + rect.h && im.y + im.h > rect.y));
  // the order of what is kept is the model's order
  const order = m.images.filter((im) => d.images.includes(im));
  assert.deepEqual(d.images, order);
  // the whole layer keeps everything
  assert.equal(cull(m, { x: 0, y: 0, w: m.W, h: m.H }).images.length, m.images.length);
});

test("draw order: every ground first, then back to front", () => {
  const m = model();
  const firstOther = m.images.findIndex((im) => im.kind !== "ground");
  assert.equal(m.images.slice(0, firstOther).length, 12);
  assert.ok(m.images.slice(firstOther).every((im) => im.kind !== "ground"));
  // a scaffold and its logs come right after their building
  const c = world(2);
  c.villages[0].buildings[1] = { ...c.villages[0].buildings[1], finished: false, terminal: "tw" };
  const w = buildWorld({ city: c, states: { tw: state("tw", 1000) }, woods: W, kit: KIT, camera: { side: "e", zoom: 3 }, now: NOW });
  const b = of(w, c.villages[0].buildings[1].id);
  assert.deepEqual(b.map((i) => i.kind), ["finished", "scaffold", "logs"]);
  const at = w.images.indexOf(b[0]);
  assert.deepEqual(w.images.slice(at, at + 3), b);
});

// the forest ring itself (patches, the cleared stretch, the opening, turning, budgets): forest-ring.test.mjs

test("no reading: the woods stand faint with the words over their arc (at every zoom), never stumps", () => {
  const unknown = woods(limits(NOW, { status: "error" }), NOW);
  const m = model({ woods: unknown, camera: { side: "e", zoom: 3 } });
  const clumps = m.images.filter((im) => im.wood);
  assert.ok(clumps.every((im) => im.kind === "clump" && im.opacity === FAINT));
  assert.equal(m.words.filter((w) => w.text === "no reading").length, 3);
  assert.deepEqual(model({ woods: unknown }).corner, ["5-hour: no reading", "Weekly: no reading", "Weekly · Opus: no reading"]);
  assert.match(model().corner[0], /^5-hour: 63 % left, resets \d\d:\d\d$/);
  const a = assignWoods(KIT, W);
  assert.equal(a.grove.id, "session");
  assert.equal(a["stand-back-left"], null);
  assert.deepEqual(clumpLook(null, 0), { look: "clump", opacity: FAINT, unknown: true });
});

// ---- the look of a build: planned (ghost), in work (scaffold + logs, the 6-hour rule), finished ----
function looks({ b = {}, states = null, blueprints = [], zoom = 3 } = {}) {
  const c = world(1, 1);
  c.villages[0].buildings[1] = { ...c.villages[0].buildings[1], ...b };
  const m = buildWorld({ city: c, blueprints, states, woods: W, kit: KIT, camera: { side: "n", zoom }, now: NOW, selected: buildingKey(c.villages[0].buildings[1].id), terminalKey: "t_9" });
  return { kinds: of(m, c.villages[0].buildings[1].id).map((i) => i.kind), card: m.card, id: c.villages[0].buildings[1].id };
}

test("a build's look: planned is a ghost, in work has scaffold and logs, a stale or finished one has neither", () => {
  assert.equal(IN_WORK_MS, 6 * 3600000);
  assert.deepEqual(looks({ b: { finished: false, lines: null, terminal: "t/9" } }).kinds, ["ghost"]);
  assert.deepEqual(looks({ b: { finished: false, lines: 800, terminal: "t/9" }, states: { t_9: state("t/9", 5 * 60000) } }).kinds, ["finished", "scaffold", "logs"]);
  assert.deepEqual(looks({ b: { finished: false, lines: 800, terminal: "t/9" }, states: { t_9: state("t/9", 7 * 3600000) } }).kinds, ["finished"]);
  assert.deepEqual(looks({ b: { finished: true, terminal: "t/9" }, states: { t_9: state("t/9", 60000) } }).kinds, ["finished"]);
  // the live blueprint says every part is done (city.json not collected yet): no scaffold
  const bp = { ...blueprint("/home/u/p/vil-0", ["done", "done"], "t/9"), title: "build 0 of vil-0" };
  assert.deepEqual(looks({ b: { finished: false, lines: 800, terminal: "t/9" }, states: { t_9: state("t/9", 60000) }, blueprints: [bp] }).kinds, ["finished"]);
  // far out: no scaffold
  assert.deepEqual(looks({ b: { finished: false, lines: 800, terminal: "t/9" }, states: { t_9: state("t/9", 60000) }, zoom: 1 }).kinds, ["finished"]);
});

test("a building's card: title, lines, tier name, started, last worked, parts, state; Open its build for this terminal's build", () => {
  const r = looks({ b: { finished: false, lines: 1500, tier: 2, parts: { done: 2, total: 5 }, terminal: "t/9" }, states: { t_9: state("t/9", 60000) } });
  const v = Object.fromEntries(r.card.rows.map((x) => [x.label, x.value]));
  assert.equal(r.card.kind, "building");
  assert.equal(r.card.title, "build 0 of vil-0");
  assert.equal(v["Lines added"], "1,500");
  assert.equal(v.Size, "cottage: 500 to 2,000 lines");
  assert.match(v.Started, /^\d+ \w{3} 2026$/);
  assert.match(v["Last worked"], /^\d+ \w{3} 2026$/);
  assert.equal(v.Parts, "2 of 5 done");
  assert.equal(v.State, "in work");
  assert.equal(r.card.ownBuild, true, "terminal t/9 is this terminal (key t_9)");
  assert.equal(looks({ b: { terminal: "t/8" } }).card.ownBuild, false);
  const unknown = looks({ b: { lines: null, parts: null, startedAt: null, lastAt: null, tier: null, finished: false } });
  const u = Object.fromEntries(unknown.card.rows.map((x) => [x.label, x.value]));
  for (const k of ["Lines added", "Started", "Last worked", "Parts"]) assert.equal(u[k], NOT_RECORDED, k);
  assert.equal(u.State, "planned");
});

test("a village's card: the project's facts as before; the list largest first; every unknown 'not recorded'", () => {
  const c = world(5);
  const m = buildWorld({ city: c, woods: W, kit: KIT, camera: { side: "n", zoom: 2 }, now: NOW, selected: villageKey("/home/u/p/vil-4"), building: "/home/u/p/vil-4" });
  const v = Object.fromEntries(m.card.rows.map((r) => [r.label, r.value]));
  assert.equal(m.card.kind, "village");
  assert.equal(m.card.title, "vil-4");
  assert.equal(v.Size, "tier 5, hall with a tower: 64,000 lines and over");
  assert.match(v.Builds, /^3, first /);
  assert.equal(m.card.ownBuild, true);
  assert.equal(m.rows[0].name, "vil-4", "120,000 lines first");
  assert.equal(m.rows[0].detail, "120,000 lines · 3 builds · 4 sessions");
  const bare = buildWorld({ city: { v: 2, villages: [{ id: "/x", cell: { row: 0, col: 0 }, buildings: [] }] }, kit: KIT, camera: { side: "n", zoom: 2 }, selected: "v:/x", now: NOW });
  assert.ok(bare.card.rows.filter((r) => !["Size", "Builds"].includes(r.label)).every((r) => r.value === NOT_RECORDED), JSON.stringify(bare.card.rows));
});

test("no city.json yet: one empty plan and the sentence; bad input never throws", () => {
  for (const c of [null, {}, { projects: [] }, { v: 2, villages: [] }]) {
    const m = buildWorld({ city: c, woods: [], kit: KIT, camera: { side: "w", zoom: 2 }, now: NOW });
    assert.equal(m.status, EMPTY_CITY_TEXT);
    assert.equal(m.empty, true);
    assert.equal(m.images[0].kind, "ground");
    assert.equal(m.images[0].file, `${CITY_DIR}/${KIT.plan.w.file}`);
    assert.equal(m.hits.length, 0);
  }
  for (const c of [undefined, 7, { villages: [null, 3, { id: 5 }, { id: "/a", cell: { row: -1, col: 0 } }, { id: "/b", cell: { row: 0, col: 0 }, buildings: [null, { id: "x", lot: { row: 9, col: 0 } }] }] }]) {
    const m = buildWorld({ city: c, blueprints: [null, 1], woods: [null, 4], kit: KIT, camera: { side: "q", zoom: "x" }, now: NOW });
    assert.equal(m.side, "n");
    assert.ok(m.count <= 1);
  }
  assert.equal(buildWorld({ kit: null }).status, "The villages' art is missing.");
  // two villages on one cell: the first stays; two buildings on one lot: the first stays
  const twice = { v: 2, villages: [village(0), { ...village(1), cell: { row: 0, col: 0 } }] };
  assert.equal(villagesOf(twice).length, 1);
  const lot = village(0, 2);
  lot.buildings[2] = { ...lot.buildings[2], lot: lot.buildings[1].lot };
  assert.equal(villagesOf({ v: 2, villages: [lot] })[0].buildings.length, 2);
});

test("turning: four quarter turns come back; a world point keeps its world place across turns", () => {
  let s = "n";
  for (let i = 0; i < 4; i++) s = sideAfter(s, 1);
  assert.equal(s, "n");
  const p = { x: 812, y: -333 };
  for (const side of SIDES) {
    const m = model({ camera: { side, zoom: 2 } });
    const back = layerToWorld(m, worldToLayer(m, p));
    assert.ok(Math.abs(back.x - p.x) < 1e-9 && Math.abs(back.y - p.y) < 1e-9);
  }
  void build;
});

test("a building with no stored tier is sized by its own limits: a build by the build limits, a hall by the hall's", () => {
  const v = village(0, 2);
  v.buildings[0] = { ...v.buildings[0], lines: 600, tier: null }; // the hall: 600 lines, under 1,000
  v.buildings[1] = { ...v.buildings[1], lines: 600, tier: null }; // a build: 600 lines, 500 to 2,000
  v.buildings[2] = { ...v.buildings[2], lines: 600, tier: 4 }; // a stored tier wins
  const [b0, b1, b2] = villagesOf({ v: 2, villages: [v] })[0].buildings;
  assert.equal(b0.kind, "hall");
  assert.equal(b0.tier, 1, "hall, 600 lines");
  assert.equal(b1.kind, "build");
  assert.equal(b1.tier, 2, "build, 600 lines");
  assert.equal(b2.tier, 4, "stored tier kept");
});
