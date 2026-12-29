// BuildGame's forest (citymodel.js forestRing + buildWorld): one ring round the whole land, cut into four arcs of 20
// patches; a patch is a cluster of trees; used patches are stumps, from the arc's end nearest the opening.
import test from "node:test";
import assert from "node:assert/strict";
import KIT from "../../home/mods/story/kit/city/city-kit.js";
import {
  buildWorld, forestRing, planHalfOf, worldToLayer, villagesOf, ZOOMS, SIDES, FAINT, THIN, VILLAGE_LOTS, RING_ARCS, RING_OPENING, FAR_LAYOUT,
} from "../../home/mods/story/citymodel.js";
import { woods } from "../../home/mods/story/forest.js";
import { NOW, limits, world } from "./city-fixture.mjs";

const P = VILLAGE_LOTS * KIT.world.pitch;
const W = woods(limits(), NOW); // 5-hour 37 %, weekly 50 %, Opus 90 %
const build = (n, opts = {}) => buildWorld({ city: world(n, 4), blueprints: [], woods: W, kit: KIT, camera: { side: "n", zoom: 3 }, now: NOW, ...opts });
const extent = (n) => { // the grid's half extents, as the model works them out (cells 4 to a row)
  const rows = Math.ceil(n / 4), cols = Math.min(4, n);
  return { hx: ((cols - 1) * P) / 2, hy: ((rows - 1) * P) / 2 };
};
const ringFor = (n, far = null) => { const e = extent(n); return forestRing(KIT, e.hx, e.hy, far); };
const treeOf = (im) => KIT.trees[im.file.split("/").pop().replace(/\.png$/, "")];
const patchKinds = (m, wood) => {
  const by = new Map();
  for (const im of m.images.filter((x) => x.wood === wood)) { if (!by.has(im.index)) by.set(im.index, new Set()); by.get(im.index).add(im.kind); }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, k]) => [...k].join("+"));
};

test("every wood has exactly 20 patches, whatever the land's size; the arcs fill the band end to end in the fixed order", () => {
  for (const n of [1, 5, 12, 40]) {
    const r = ringFor(n);
    assert.deepEqual(r.arcs.map((a) => a.wood), RING_ARCS.map((a) => a[0]), `${n}: the fixed order`);
    assert.ok(Math.abs(r.arcs[0].s0) < 1e-9 && Math.abs(r.arcs[3].s1 - r.total) < 1e-6, `${n}: from one side of the opening to the other`);
    for (let i = 1; i < 4; i++) assert.ok(Math.abs(r.arcs[i].s0 - r.arcs[i - 1].s1) < 1e-9, `${n}: arcs meet`);
    const forest = r.arcs.find((a) => a.wood === "forest");
    assert.ok(Math.abs((forest.s1 - forest.s0) / r.total - 0.5) < 1e-9, "the forest takes half the band");
    for (const a of r.arcs) {
      const ps = r.patches[a.wood];
      assert.equal(ps.length, 20, `${n} ${a.wood}`);
      assert.ok(ps.every((p) => p.trees.length >= 4), `${n} ${a.wood}: every patch is a cluster of trees`);
      // the patches tile the arc: sorted along the band they meet and cover [s0, s1]
      const sorted = [...ps].sort((x, y) => x.s0 - y.s0);
      assert.ok(Math.abs(sorted[0].s0 - a.s0) < 1e-6 && Math.abs(sorted[19].s1 - a.s1) < 1e-6, `${n} ${a.wood}: end to end`);
      for (let i = 1; i < 20; i++) assert.ok(Math.abs(sorted[i].s0 - sorted[i - 1].s1) < 1e-6);
    }
    const m = build(n);
    for (const a of r.arcs) assert.equal(new Set(m.images.filter((im) => im.wood === a.wood).map((im) => im.index)).size, 20, `${n} ${a.wood}: 20 patches drawn`);
  }
});

test("37 % used: the first 7 patches of the grove are stumps (every tree of them), no other; 90 %: 18 stumps, the rest thin", () => {
  for (const side of SIDES) for (const zoom of [1, 3]) {
    const m = build(12, { camera: { side, zoom } });
    assert.deepEqual(patchKinds(m, "grove"), [...Array(7).fill("stumps"), ...Array(13).fill("clump")], `${side} ${zoom}`);
  }
  const m = build(12);
  assert.deepEqual(patchKinds(m, "stand-back-right"), [...Array(18).fill("stumps"), ...Array(2).fill("clump")], "Opus has the autumn tree: the autumn stand");
  assert.ok(m.images.filter((im) => im.wood === "stand-back-right" && im.kind === "clump").every((im) => im.opacity === THIN));
  // a used patch shows stumps in place of every tree it has standing
  const all = ringFor(12).patches.grove;
  for (let i = 0; i < 7; i++) assert.equal(m.images.filter((im) => im.wood === "grove" && im.index === i).length, all[i].trees.length);
});

test("the cleared stretch is one piece, and it starts at the arc's end nearest the opening (along the band)", () => {
  const list = [
    { ...W[0], percent: 37, stumps: 7, standing: 13 },
    { ...W[1], percent: 50, stumps: 10, standing: 10 },
    { ...W[2], percent: 65, stumps: 13, standing: 7, thin: false },
  ];
  for (const n of [1, 12, 40]) {
    const r = ringFor(n);
    const m = build(n, { woods: list });
    for (const a of r.arcs) {
      const used = new Set(m.images.filter((im) => im.wood === a.wood && im.kind === "stumps").map((im) => im.index));
      if (!used.size) continue;
      const ps = r.patches[a.wood].filter((p) => used.has(p.index)).sort((x, y) => x.s0 - y.s0);
      for (let i = 1; i < ps.length; i++) assert.ok(Math.abs(ps[i].s0 - ps[i - 1].s1) < 1e-6, `${n} ${a.wood}: one piece`);
      const nearEnd = Math.min(a.s0, r.total - a.s1) === a.s0 ? a.s0 : a.s1;
      const touches = Math.abs(ps[0].s0 - nearEnd) < 1e-6 || Math.abs(ps[ps.length - 1].s1 - nearEnd) < 1e-6;
      assert.ok(touches, `${n} ${a.wood}: starts at the end nearest the opening`);
    }
  }
  // the grove starts right at the opening; the stand that closes the ring clears from the opening too
  const r = ringFor(12);
  assert.equal(r.patches.grove[0].s0, 0);
  assert.ok(Math.abs(r.patches["stand-back-left"][0].s1 - r.total) < 1e-6);
});

test("the layout is the same on a second run, and a patch keeps its place on the land on every side", () => {
  const strip = (r) => JSON.stringify({ arcs: r.arcs, patches: r.patches });
  assert.equal(strip(ringFor(12)), strip(ringFor(12)));
  assert.deepEqual(build(12).images, build(12).images);
  const r = ringFor(12);
  for (const side of SIDES) {
    const m = build(12, { camera: { side, zoom: 3 } }); // 1:1, so an anchor is the world point to rounding
    for (const im of m.images.filter((x) => x.wood)) {
      const t = r.patches[im.wood][im.index].trees[im.tree];
      const want = worldToLayer(m, t);
      const tr = treeOf(im);
      assert.ok(Math.abs(im.x + tr.ax - want.x) <= 1.5 && Math.abs(im.y + tr.ay - want.y) <= 1.5, `${side} ${im.wood} ${im.index}/${im.tree}`);
    }
  }
});

test("the band never overlaps a village's plan, and its opening is on the gate side (+y), in the middle", () => {
  const half = planHalfOf(KIT);
  for (const n of [1, 3, 5, 12, 13, 40]) {
    const e = extent(n);
    const vs = villagesOf(world(n)).map((v) => ({ x: v.cell.col * P - e.hx, y: v.cell.row * P - e.hy }));
    for (const far of [null, { rows: 2, step: 60, scale: 1 }]) {
      const r = forestRing(KIT, e.hx, e.hy, far);
      for (const ps of Object.values(r.patches)) for (const p of ps) for (const t of far ? p.far : p.trees) {
        // outside every plan square, with 20 world units to spare
        assert.ok(vs.every((v) => Math.abs(t.x - v.x) > half + 20 || Math.abs(t.y - v.y) > half + 20), `${n}: a tree on a plan at ${t.x},${t.y}`);
        // the opening: no tree in front of the land's middle on the +y side
        assert.ok(!(t.y > e.hy + half && Math.abs(t.x) < RING_OPENING / 2 - 40), `${n}: a tree in the opening at ${t.x},${t.y}`);
      }
      const a = r.at(0), b = r.at(r.total);
      assert.ok(a.y > e.hy + half && b.y > e.hy + half && a.ny === 1 && b.ny === 1, "both ends of the band on the +y side");
      assert.ok(Math.abs(a.x + b.x) < 1e-6 && Math.abs(a.x - b.x - RING_OPENING) < 1e-6, "the opening is centred");
    }
  }
});

test("no reading: faint, never stumps, with the words over its arc at every zoom", () => {
  const list = W.map((w) => (w.id === "weekly_all" ? { ...w, reading: false, percent: null, standing: null, stumps: null, saplings: null } : w));
  for (let z = 0; z < ZOOMS.length; z++) {
    const m = build(12, { woods: list, camera: { side: "e", zoom: z } });
    const f = m.images.filter((im) => im.wood === "forest");
    assert.ok(f.length > 0 && f.every((im) => im.kind === "clump" && im.opacity === FAINT), `zoom ${ZOOMS[z]}`);
    assert.ok(m.words.some((w) => w.wood === "forest" && w.text === "no reading"), `zoom ${ZOOMS[z]}: the words`);
    // a known wood has no words
    assert.ok(!m.words.some((w) => w.wood === "grove"));
  }
});

test("draw order: a tree in front of a village is drawn over it, one behind under it; trees among themselves by depth", () => {
  for (const side of SIDES) {
    const m = build(12, { camera: { side, zoom: 3 } });
    const firstBuilding = m.images.findIndex((im) => im.building);
    const lastBuilding = m.images.length - 1 - [...m.images].reverse().findIndex((im) => im.building);
    const trees = m.images.map((im, i) => ({ im, i })).filter((x) => x.im.wood);
    const foot = (im) => im.y + treeOf(im).ay;
    const front = trees.reduce((a, b) => (foot(b.im) > foot(a.im) ? b : a));
    const back = trees.reduce((a, b) => (foot(b.im) < foot(a.im) ? b : a));
    assert.ok(front.i > lastBuilding, `${side}: the front-most tree after every building`);
    assert.ok(back.i < firstBuilding, `${side}: the back-most tree before every building`);
    for (let k = 1; k < trees.length; k++) assert.ok(foot(trees[k].im) >= foot(trees[k - 1].im) - 1, `${side}: trees back to front`);
  }
});

test("level of detail: far out a patch draws a few larger trees, close up all of them; image counts within the budget", () => {
  const counts = {};
  for (const n of [12, 40]) {
    for (let z = 0; z < ZOOMS.length; z++) {
      const m = build(n, { camera: { side: "n", zoom: z } });
      const trees = m.images.filter((im) => im.wood);
      const r = ringFor(n);
      const near = Object.values(r.patches).flat().reduce((s, p) => s + p.trees.length, 0);
      if (m.far) {
        assert.ok(trees.length < near / 3, `${n} at ${ZOOMS[z]}: few trees far out (${trees.length} of ${near})`);
        const scale = FAR_LAYOUT[ZOOMS[z]].scale;
        const im = trees[0], tr = treeOf(im);
        assert.equal(im.w, Math.round(Math.round(tr.w * scale) * m.f));
      } else assert.equal(trees.length, near, `${n} at ${ZOOMS[z]}: every tree close up`);
      counts[`${n}@${ZOOMS[z]}`] = m.images.length;
    }
  }
  // the whole land far out (every image of the model, before any culling)
  assert.ok(counts["12@0.125"] < 250 && counts["12@0.25"] < 350, JSON.stringify(counts));
  assert.ok(counts["40@0.125"] < 400, JSON.stringify(counts));
});
