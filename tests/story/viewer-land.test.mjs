// The 3D viewer's land: a village per project, where citymodel.js (the Build tab) puts it, on every side; version 1
// input; picking a building in the right village; the fly to a village; scaffolds and the build card's words.
import test from "node:test";
import assert from "node:assert/strict";
import KIT from "../../home/mods/story/kit/city/city-kit.js";
import { buildWorld, villagesOf as cmVillagesOf } from "../../home/mods/story/citymodel.js";
import { loadViewer } from "./viewer-load.mjs";

const { StoryViewerLogic: LG, STORY_TOWN: TOWN } = loadViewer("meshes/town.js");
const W = 1600, H = 900;
const screen = (m, p) => {
  const c = LG.transform(m, [p[0], p[1], p[2] || 0, 1]);
  return [(c[0] / c[3] * 0.5 + 0.5) * W, (0.5 - c[1] / c[3] * 0.5) * H];
};
const spread = (a) => Math.max(...a) - Math.min(...a);
const J = (x) => JSON.parse(JSON.stringify(x)); // the viewer's values live in another realm (vm)

// six villages with a gap in the grid, buildings on assorted lots, one build not finished, one with no word on it
const b = (id, kind, row, col, extra = {}) => ({ id, kind, title: id, lot: { row, col }, lines: 3000, tier: kind === "hall" ? 3 : 2, ...extra });
const CITY = {
  v: 2, world: { cols: 4 }, projects: [],
  villages: [
    { id: "/p/a", name: "a", cell: { row: 0, col: 0 }, buildings: [b("a#hall", "hall", 2, 2), b("a1", "build", 2, 3, { finished: true }), b("a2", "build", 0, 5, { finished: false, parts: { done: 2, total: 6 } })] },
    { id: "/p/b", name: "b", cell: { row: 0, col: 1 }, buildings: [b("b#hall", "hall", 2, 2), b("b1", "build", 5, 0, { finished: true })] },
    { id: "/p/c", name: "c", cell: { row: 0, col: 3 }, buildings: [b("c#hall", "hall", 2, 2)] },
    { id: "/p/d", name: "d", cell: { row: 1, col: 0 }, buildings: [b("d#hall", "hall", 2, 2), b("d1", "build", 5, 5, { finished: true })] },
    { id: "/p/e", name: "e", cell: { row: 2, col: 2 }, buildings: [b("e#hall", "hall", 2, 2), b("e1", "build", 1, 4)] },
    { id: "/p/f", name: "f", cell: { row: 1, col: 3 }, buildings: [b("f#hall", "hall", 2, 2), b("f1", "build", 3, 1, { finished: true })] },
  ],
};
const layoutOf = (city) => LG.landLayout(LG.villagesOf(city), TOWN.world, TOWN.woods);

test("the land matches the Build tab's: every village's middle and every building's lot, on all four sides", () => {
  const L = layoutOf(CITY);
  assert.equal(L.villages.length, 6);
  KIT.sides.forEach((side, k) => {
    const m = buildWorld({ city: CITY, blueprints: [], woods: [], kit: KIT, camera: { side, zoom: 3 } }); // zoom 1: kit px
    assert.equal(m.empty, false, m.status);
    const iso = LG.isoMatrix((k * Math.PI) / 2, 2 * KIT.s, [0, 0], W, H);
    const pairs = [];
    for (const v of L.villages) pairs.push([screen(iso, [v.x, v.y, 0]), m.focusOf[`v:${v.id}`]]);
    for (const bl of L.buildings) {
      const img = m.images.find((i) => i.building === bl.id && (i.kind === "finished" || i.kind === "ghost"));
      assert.ok(img, `side ${side}: no image for ${bl.id}`);
      const t = KIT.tiers[String(bl.tier)].sides[side][img.kind];
      pairs.push([screen(iso, [bl.x, bl.y, 0]), { x: img.x - t.dx, y: img.y - t.dy }]);
    }
    const dx = pairs.map(([s, c]) => s[0] - c.x), dy = pairs.map(([s, c]) => s[1] - c.y);
    // one constant offset for everything, give or take the kit's whole-pixel rounding
    assert.ok(spread(dx) <= 2.01 && spread(dy) <= 2.01, `side ${side}: spread ${spread(dx).toFixed(2)} x ${spread(dy).toFixed(2)} px`);
    assert.ok(spread(pairs.map((p) => p[0][0])) > 2000, "the villages really spread over the land");
  });
});

test("the land's box holds the whole forest ring (the camera's limits)", () => {
  const L = layoutOf(CITY);
  const [x0, y0, x1, y1] = L.box;
  for (const ps of Object.values(L.ring.patches)) for (const p of ps) for (const t of p.trees) assert.ok(t.x > x0 && t.x < x1 && t.y > y0 && t.y < y1, `${p.wood} ${p.index}`);
  // and the ring stands where the Herdr view puts it (patch by patch: viewer-forest.test.mjs)
  assert.equal(Object.keys(L.ring.patches).length, 4);
});

test("a version 1 file (projects only) gives villages holding only their hall, in the Build tab's order and cells", () => {
  const projects = [
    { id: "/p/late", name: "late", lines: 70000, tier: 5, facts: { first: 3000 } },
    { id: "/p/early", name: "early", lines: 500, tier: 1, facts: { first: 1000 } },
    { id: "/p/none", name: "none", lines: null, facts: {} },
    { id: "/p/mid", name: "mid", lines: 5000, facts: { first: 2000 } },
    { id: "/p/x", name: "x", lines: 5, facts: { first: 4000 } },
  ];
  const vs = LG.villagesOf({ v: 1, projects });
  const cm = cmVillagesOf({ v: 1, projects });
  assert.deepEqual(J(vs.map((v) => [v.id, v.cell.row, v.cell.col])), cm.map((v) => [v.id, v.cell.row, v.cell.col]));
  assert.deepEqual(J(vs.map((v) => v.name)), ["early", "mid", "late", "x", "none"]);
  assert.deepEqual(J(vs[4].cell), { row: 1, col: 0 });
  for (const v of vs) {
    assert.equal(v.buildings.length, 1);
    const h = v.buildings[0];
    assert.equal(h.kind, "hall"); assert.equal(h.id, `${v.id}#hall`); assert.deepEqual(J([h.row, h.col]), [2, 2]);
    assert.equal(h.finished, true); assert.equal(LG.needsScaffold(h), false);
  }
  assert.equal(vs.find((v) => v.name === "mid").buildings[0].tier, 3, "tier from the lines when the file has none");
  // the card of a version 1 village is its project's facts
  assert.equal(LG.factsRows(vs[2].p).find((r) => r[0] === "Lines of code")[1], "70,000");
});

test("version 2: one village per cell and per id, one building per lot, bad entries dropped", () => {
  const vs = LG.villagesOf({ v: 2, villages: [
    { id: "/a", cell: { row: 0, col: 0 }, buildings: [b("h", "hall", 2, 2), b("dup", "build", 2, 2), b("off", "build", 6, 0), { kind: "build", lot: { row: 1, col: 1 } }] },
    { id: "/b", cell: { row: 0, col: 0 }, buildings: [] }, // the cell is taken
    { id: "/a", cell: { row: 0, col: 1 }, buildings: [] }, // the id is taken
    { id: "/c", cell: { row: -1, col: 0 } }, // no cell
    { id: "/d", cell: { row: 3, col: 2 } },
  ] });
  assert.deepEqual(J(vs.map((v) => v.id)), ["/a", "/d"]);
  assert.deepEqual(J(vs[0].buildings.map((x) => x.id)), ["h"]);
  assert.equal(vs[0].name, "a", "the name falls back to the folder");
  assert.deepEqual(J(LG.villagesOf(null)), []);
  assert.deepEqual(J(LG.villagesOf({})), []);
});

test("a click on a building picks that building, in the right village, from every side and in the free view", () => {
  const L = layoutOf(CITY);
  const bbox = (x) => [-30, -30, 0, 30, 30, 40 + x.tier * 10];
  const items = LG.buildingBoxes(L, bbox);
  assert.equal(items.length, L.buildings.length);
  const cams = [];
  for (let k = 0; k < 4; k++) {
    const f = LG.fitIso((k * Math.PI) / 2, LG.landPoints(L), W, H, 0.06);
    cams.push([`locked ${"nesw"[k]}`, LG.isoMatrix((k * Math.PI) / 2, f.scale * 2.2, f.target, W, H, 8000)]);
  }
  cams.push(["free", LG.freeMatrix([0, 0, 0], LG.yawOfSide(0) + 0.5, 0.7, 3600, W, H, 8000)]);
  for (const [name, m] of cams) {
    let hits = 0;
    for (const it of items) {
      const top = [(it.box[0] + it.box[3]) / 2, (it.box[1] + it.box[4]) / 2, it.box[5] - 0.1];
      const [px, py] = screen(m, top);
      if (px < 0 || px > W || py < 0 || py > H) continue;
      const got = LG.pick(LG.pickRay(m, px, py, W, H), items);
      assert.equal(got, it.id, `${name}: ${it.id}`);
      assert.equal(items.find((x) => x.id === got).vid, it.vid);
      hits++;
    }
    assert.ok(hits >= 6, `${name}: only ${hits} buildings on screen`);
  }
  // the ground of a village picks that village; the grass between villages picks none
  for (const v of L.villages) assert.equal(LG.villageAt(L, v.x + 100, v.y - 300, TOWN.world.town_half).id, v.id);
  assert.equal(LG.villageAt(L, L.villages[0].x + L.P / 2, L.villages[0].y, TOWN.world.town_half), null);
});

test("the fly to a village: about 0.6 s, eased, and it ends framing that village (beside the card) on every side", () => {
  const L = layoutOf(CITY);
  const heights = { 1: 56, 2: 104, 3: 126, 4: 129, 5: 181 };
  for (let k = 0; k < 4; k++) {
    const th = (k * Math.PI) / 2;
    const land = LG.fitIso(th, LG.landPoints(L), W, H, 0.06);
    for (const v of L.villages) {
      for (const cover of [0, 420]) {
        const f = LG.fitIso(th, LG.villagePoints(v, TOWN.world, heights), W, H, 0.14, cover);
        const from = { tx: land.target[0], ty: land.target[1], scale: land.scale, dist: 3000 };
        const to = { tx: f.target[0], ty: f.target[1], scale: f.scale, dist: 900 };
        const start = LG.flyAt(from, to, 0), mid = LG.flyAt(from, to, 0.3), end = LG.flyAt(from, to, LG.FLY_S);
        assert.ok(Math.abs(start.tx - from.tx) < 1e-9 && start.done === false);
        assert.ok(mid.scale > from.scale && mid.scale < to.scale && !mid.done);
        assert.ok(end.done && Math.abs(end.tx - to.tx) < 1e-9 && Math.abs(end.ty - to.ty) < 1e-9 && Math.abs(end.scale - to.scale) < 1e-9);
        assert.ok(LG.FLY_S >= 0.5 && LG.FLY_S <= 0.7);
        // where it ends: every corner of the village and every roof on screen, left of the card; the village large
        const m = LG.isoMatrix(th, end.scale, [end.tx, end.ty], W, H, 8000);
        const pts = LG.villagePoints(v, TOWN.world, heights).map((p) => screen(m, p));
        for (const [x, y] of pts) assert.ok(x >= 0 && x <= W - cover && y >= 0 && y <= H, `side ${k} ${v.id} cover ${cover}: ${x.toFixed(0)}, ${y.toFixed(0)}`);
        assert.ok(spread(pts.map((p) => p[0])) > 0.6 * (W - cover) || spread(pts.map((p) => p[1])) > 0.6 * H, "the village fills the view");
        // and the village in the middle is this one: its middle is nearer the free view's middle than any other's
        const mx = (W - cover) / 2, my = H / 2;
        const d = (u) => { const [x, y] = screen(m, [u.x, u.y, 0]); return Math.hypot(x - mx, y - my); };
        for (const o of L.villages) if (o !== v) assert.ok(d(v) < d(o));
      }
    }
  }
});

test("an unfinished build stands in a scaffold round its box, and its card says how far it is", () => {
  const L = layoutOf(CITY);
  const byId = Object.fromEntries(L.buildings.map((x) => [x.id, x]));
  assert.equal(LG.needsScaffold(byId.a2), true);
  for (const id of ["a#hall", "a1", "e1"]) assert.equal(LG.needsScaffold(byId[id]), false, id); // e1 says nothing: not shown as unfinished
  const bb = [-45.7, -32.1, 0, 42.9, 50, 104.3];
  const boxes = LG.scaffoldBoxes(bb);
  const posts = boxes.filter((x) => x[6] === "post"), planks = boxes.filter((x) => x[6] === "plank");
  assert.ok(posts.length >= 8 && planks.length >= 8, `${posts.length} posts, ${planks.length} planks`);
  // the frame stands round the building, outside its walls, no higher than it
  for (const p of posts) {
    const cx = (p[0] + p[3]) / 2, cy = (p[1] + p[4]) / 2;
    assert.ok(cx < bb[0] || cx > bb[3] || cy < bb[1] || cy > bb[4], "a post outside the walls");
    assert.ok(p[3] - p[0] < 3 && p[4] - p[1] < 3, "thin");
    assert.ok(p[5] <= bb[5] && p[5] > bb[5] * 0.5);
  }
  for (const corner of [[bb[0], bb[1]], [bb[3], bb[1]], [bb[0], bb[4]], [bb[3], bb[4]]])
    assert.ok(posts.some((p) => Math.hypot((p[0] + p[3]) / 2 - corner[0], (p[1] + p[4]) / 2 - corner[1]) < 8), "a post at every corner");
  const geo = LG.quadsGeometry(LG.boxQuads(boxes), () => [176, 130, 80]);
  assert.equal(geo.tris, boxes.length * 10);
  // the card
  const rows = Object.fromEntries(LG.buildRows(byId.a2));
  assert.equal(rows.Finished, "Not finished: 2 of 6 parts done");
  assert.equal(rows["Parts done"], "2 of 6");
  assert.equal(rows["Lines of code"], "3,000 added");
  assert.equal(rows.Building, "tier 2, cottage");
  assert.equal(Object.fromEntries(LG.buildRows(byId.a1)).Finished, "yes");
});

test("a build's card: every unknown reads \"not recorded\", never 0", () => {
  const vs = LG.villagesOf({ v: 2, villages: [{ id: "/q", cell: { row: 0, col: 0 }, buildings: [{ id: "x", kind: "build", lot: { row: 0, col: 0 } }, { id: "y", kind: "build", lot: { row: 0, col: 1 }, finished: false, parts: { done: 1 } }] }] });
  const [x, y] = vs[0].buildings;
  const rows = Object.fromEntries(LG.buildRows(x));
  for (const k of ["Lines of code", "Design", "Started", "Last worked on", "Parts done", "Finished"]) assert.equal(rows[k], "not recorded", k);
  assert.equal(rows.Building, "tier 1, hut", "no lines: the smallest building, as the Build tab draws it");
  assert.equal(x.title, "Untitled build");
  assert.equal(Object.fromEntries(LG.buildRows(y)).Finished, "Not finished: parts not recorded");
  assert.equal(LG.finishedText({ kind: "build", finished: false, parts: { done: 0, total: 0 } }), "Not finished: 0 of 0 parts done");
  assert.deepEqual(J(LG.buildRows(null)), []);
});

test("framing the whole land shows every village; the labels that would cover one another give way", () => {
  const L = layoutOf(CITY);
  for (let k = 0; k < 4; k++) {
    const th = (k * Math.PI) / 2, f = LG.fitIso(th, LG.landPoints(L), W, H, 0.06);
    const m = LG.isoMatrix(th, f.scale, f.target, W, H, 8000);
    for (const p of LG.landPoints(L)) { const [x, y] = screen(m, p); assert.ok(x >= -0.5 && x <= W + 0.5 && y >= -0.5 && y <= H + 0.5); }
  }
  assert.deepEqual(J(LG.labelsShown([{ x: 0, y: 0, w: 50, h: 10 }, { x: 40, y: 5, w: 50, h: 10 }, { x: 100, y: 0, w: 20, h: 10 }, { x: 200, y: 0, w: 5, h: 5, hide: true }])), [true, false, true, false]);
  assert.equal(LG.villageLabelAlpha(100, 1000), 1);
  assert.equal(LG.villageLabelAlpha(900, 1000), 0);
  assert.ok(LG.villageLabelAlpha(650, 1000) > 0 && LG.villageLabelAlpha(650, 1000) < 1);
  assert.equal(LG.buildingLabelsOn(300, 1000), false);
  assert.equal(LG.buildingLabelsOn(700, 1000), true);
});

test("plain grass fills only the cells with no village (never over a plan, nor over the empty land's one plan)", () => {
  const L = layoutOf(CITY);
  assert.equal(LG.landGrass(L).length, 4 + (3 * 4 - 6), "the frame round the grid and the six empty cells");
  const empty = layoutOf(null);
  assert.equal(LG.landGrass(empty).length, 4);
});

// the 3D page's design index as export_kit.mjs writes it (meshes/designs/index.js)
const DESIGNS = { forge: { label: "Smithy", tiers: { 1: { id: "forge-t1", file: "designs/forge/forge-t1.js" }, 2: { id: "forge-t2", file: "designs/forge/forge-t2.js" } } },
  watchtower: { label: "Watchtower", tiers: { 2: { id: "watchtower-t2", file: "designs/watchtower/watchtower-t2.js" } } } };

test("a building is drawn with its design's mesh of its tier; a design that is not there falls back to the cottage and says so", () => {
  const forge = LG.modelFor({ kind: "build", tier: 2, design: "forge" }, DESIGNS);
  assert.equal(forge.model, "forge-t2"); assert.equal(forge.file, "designs/forge/forge-t2.js"); assert.equal(forge.fellBack, false);
  assert.equal(LG.modelFor({ kind: "build", tier: 1, design: "forge" }, DESIGNS).model, "forge-t1");
  assert.equal(LG.modelFor({ kind: "build", tier: 2, design: "watchtower" }, DESIGNS).model, "watchtower-t2");
  const cot = LG.modelFor({ kind: "hall", tier: 4, design: "cottage" }, DESIGNS);
  assert.equal(cot.model, "t4"); assert.equal(cot.fellBack, false);
  assert.equal(LG.modelFor({ kind: "hall", tier: 3 }, DESIGNS).model, "t3", "no design: the cottage");
  for (const [b, why] of [[{ tier: 3, design: "mill" }, "unknown design"], [{ tier: 5, design: "forge" }, "the design lacks the tier"], [{ tier: 2, design: "forge" }, "no design index"]]) {
    const m = LG.modelFor(b, why === "no design index" ? undefined : DESIGNS);
    assert.equal(m.model, `t${b.tier}`, why); assert.equal(m.fellBack, true, why);
  }
  // the card
  const row = (b, d) => Object.fromEntries(LG.buildRows({ kind: "build", ...b }, d)).Design;
  assert.equal(row({ tier: 2, design: "forge" }, DESIGNS), "Smithy");
  assert.equal(row({ tier: 2, design: "cottage" }, DESIGNS), "Cottage");
  assert.equal(row({ tier: 3, design: "mill" }, DESIGNS), "design mill is not installed, drawn as a cottage");
  assert.equal(row({ tier: 2 }, DESIGNS), "not recorded");
  // the design survives the reading of city.json, and the layout carries it to the draw
  const L = layoutOf({ v: 2, villages: [{ id: "/q", cell: { row: 0, col: 0 }, buildings: [{ id: "f", kind: "build", tier: 2, design: "forge", lot: { row: 1, col: 1 } }] }] });
  assert.equal(LG.modelFor(L.buildings[0], DESIGNS).model, "forge-t2");
});

test("the shadow square follows the view inside the land and keeps still for small moves", () => {
  const land = [-3000, -2000, 3000, 2000];
  const far = LG.shadowSquare(null, land, null);
  assert.ok(far.half >= 3000, "no ground edge in view: the whole land");
  const near = LG.shadowSquare([-200, -150, 200, 150], land, null);
  assert.ok(near.half >= LG.SHADOW_MIN && near.half < 700);
  assert.equal(LG.shadowSquare([-190, -150, 210, 150], land, near), near, "a small pan keeps the map");
  assert.notEqual(LG.shadowSquare([1000, 500, 1400, 800], land, near), near, "a long pan moves it");
});
