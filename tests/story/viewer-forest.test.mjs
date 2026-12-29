// The 3D viewer's forest ring (viewer/logic.js forestRing, forestInstances, forestLabels): the same band, arcs and
// patches as the Herdr view (citymodel.js forestRing + buildWorld), stumps from the opening end, mist for no reading,
// fewer trees far out, one label per wood.
import test from "node:test";
import assert from "node:assert/strict";
import KIT from "../../home/mods/story/kit/city/city-kit.js";
import { buildWorld, forestRing as cmRing, planHalfOf, RING_ARCS, RING_GAP, RING_STEP, RING_ROWS, RING_OPENING, RING_CORNER } from "../../home/mods/story/citymodel.js";
import { woods } from "../../home/mods/story/forest.js";
import { NOW, limits, world } from "./city-fixture.mjs";
import { loadViewer } from "./viewer-load.mjs";

const { StoryViewerLogic: LG, STORY_TOWN: TOWN } = loadViewer("meshes/town.js");
const J = (x) => JSON.parse(JSON.stringify(x)); // the viewer's values live in another realm (vm)
const W = woods(limits(), NOW); // 5-hour 37 %, weekly 50 %, Opus 90 %
const layoutOf = (n) => LG.landLayout(LG.villagesOf(world(n, 4)), TOWN.world, TOWN.woods);
const SW = 1600, SH = 900;
const screen = (m, p) => {
  const c = LG.transform(m, [p[0], p[1], 0, 1]);
  return [(c[0] / c[3] * 0.5 + 0.5) * SW, (0.5 - c[1] / c[3] * 0.5) * SH];
};
const spread = (a) => Math.max(...a) - Math.min(...a);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

test("the ring's numbers are citymodel.js's", () => {
  assert.deepEqual(J(LG.RING_ARCS), RING_ARCS);
  assert.deepEqual([LG.RING_GAP, LG.RING_STEP, LG.RING_ROWS, LG.RING_OPENING, LG.RING_CORNER], [RING_GAP, RING_STEP, RING_ROWS, RING_OPENING, RING_CORNER]);
  assert.ok(Math.abs(LG.RING_PLAN_HALF - planHalfOf(KIT)) < 1e-9, `${LG.RING_PLAN_HALF} vs ${planHalfOf(KIT)}`);
  for (const n of Object.keys(KIT.woods)) assert.deepEqual(J(TOWN.woods[n].sprite), KIT.woods[n].sprite, n);
});

test("every patch stands where the Herdr view puts it: 12 and 40 villages, all four quarter turns", () => {
  for (const n of [12, 40]) {
    const L = layoutOf(n);
    const ring = L.ring;
    // in world units against citymodel.js's ring for the same land
    const cm = cmRing(KIT, L.hx, L.hy);
    assert.ok(Math.abs(ring.total - cm.total) < 1e-6, `${n}: band length`);
    for (const [wood] of RING_ARCS) {
      assert.equal(ring.patches[wood].length, 20);
      ring.patches[wood].forEach((p, i) => {
        const q = cm.patches[wood][i];
        assert.equal(p.trees.length, q.trees.length, `${n} ${wood} ${i}: trees`);
        p.trees.forEach((t, j) => assert.ok(Math.abs(t.x - q.trees[j].x) < 1e-6 && Math.abs(t.y - q.trees[j].y) < 1e-6 && t.sprite === q.trees[j].sprite, `${n} ${wood} ${i}/${j}`));
      });
    }
    // on screen against what the Build tab draws (buildWorld at 1:1), patch centre by patch centre, on every side
    KIT.sides.forEach((side, k) => {
      const m = buildWorld({ city: world(n, 4), blueprints: [], woods: W, kit: KIT, camera: { side, zoom: 3 }, now: NOW });
      const iso = LG.isoMatrix((k * Math.PI) / 2, 2 * KIT.s, [0, 0], SW, SH);
      const dx = [], dy = [];
      for (const [wood] of RING_ARCS) for (const p of ring.patches[wood]) {
        const ims = m.images.filter((im) => im.wood === wood && im.index === p.index);
        assert.equal(ims.length, p.trees.length, `${n} ${side} ${wood} ${p.index}: as many trees`);
        const anchor = (im) => { const tr = KIT.trees[im.file.split("/").pop().replace(/\.png$/, "")]; return [im.x + tr.ax, im.y + tr.ay]; };
        const herdr = [mean(ims.map((im) => anchor(im)[0])), mean(ims.map((im) => anchor(im)[1]))];
        const pts = p.trees.map((t) => screen(iso, [t.x, t.y]));
        dx.push(mean(pts.map((s) => s[0])) - herdr[0]); dy.push(mean(pts.map((s) => s[1])) - herdr[1]);
      }
      // one constant offset for all 80 patches, give or take the Build tab's whole-pixel rounding
      assert.ok(spread(dx) <= 1.01 && spread(dy) <= 1.01, `${n} side ${side}: spread ${spread(dx).toFixed(3)} x ${spread(dy).toFixed(3)} px`);
    });
  }
});

test("37 % used: 7 stump patches, every tree of them stumps, one piece from the arc's end at the opening; at every level", () => {
  const L = layoutOf(12);
  for (let lod = 0; lod < LG.FOREST_LOD.length; lod++) {
    const ring = lod ? LG.forestRing(TOWN.woods, L.hx, L.hy, LG.FOREST_LOD[lod]) : L.ring;
    const inst = J(LG.forestInstances(ring, TOWN.woods, W, lod, null));
    const grove = inst.filter((t) => t.wood === "grove");
    const used = [...new Set(grove.filter((t) => t.look === "stumps").map((t) => t.index))].sort((a, b) => a - b);
    assert.deepEqual(used, [0, 1, 2, 3, 4, 5, 6], `level ${lod}`);
    assert.ok(grove.filter((t) => used.includes(t.index)).every((t) => t.model.startsWith("stumps-")), `level ${lod}: a used patch is all stumps`);
    assert.ok(grove.filter((t) => !used.includes(t.index)).every((t) => t.model.startsWith("clump-") && t.flags === 0), `level ${lod}: the rest stand`);
    // contiguous along the band, touching the arc's end nearest the opening
    const arc = ring.arcs.find((a) => a.wood === "grove");
    const ps = ring.patches.grove.filter((p) => used.includes(p.index)).sort((a, b) => a.s0 - b.s0);
    for (let i = 1; i < ps.length; i++) assert.ok(Math.abs(ps[i].s0 - ps[i - 1].s1) < 1e-6, "one piece");
    const nearEnd = arc.s0 <= ring.total - arc.s1 ? arc.s0 : arc.s1;
    assert.ok(Math.abs(ps[0].s0 - nearEnd) < 1e-6 || Math.abs(ps[ps.length - 1].s1 - nearEnd) < 1e-6, "starts at the opening end");
    assert.equal(nearEnd, 0, "the grove's opening end is the band's start");
  }
  // the stand that closes the ring (90 % used Opus is the autumn stand on the other side): 18 stumps from its end at the opening
  const inst = J(LG.forestInstances(L.ring, TOWN.woods, W, 0, null));
  const opus = inst.filter((t) => t.wood === "stand-back-right");
  assert.deepEqual([...new Set(opus.filter((t) => t.look === "stumps").map((t) => t.index))].sort((a, b) => a - b), [...Array(18).keys()]);
  assert.ok(opus.filter((t) => t.look === "clump").every((t) => t.flags === 8), "over 80 %: thin");
  const back = L.ring.patches["stand-back-left"];
  assert.ok(Math.abs(back[0].s1 - L.ring.total) < 1e-6, "the last arc counts from the opening too");
});

test("no reading: faint (mist), never stumps, says so; a wood with no limit says no limit; no list at all: all mist", () => {
  const L = layoutOf(12);
  const list = W.map((w) => (w.id === "weekly_all" ? { ...w, reading: false, percent: null, standing: null, stumps: null, saplings: null } : w))
    .filter((w) => w.id !== "weekly_scoped:Opus");
  const inst = J(LG.forestInstances(L.ring, TOWN.woods, list, 0, null));
  const forest = inst.filter((t) => t.wood === "forest");
  assert.ok(forest.length > 100 && forest.every((t) => t.look === "clump" && (t.flags & 4)), "the forest in mist");
  assert.ok(!inst.some((t) => t.look === "stumps" && t.flags & 4), "no stumps in mist");
  assert.ok(inst.filter((t) => t.wood === "grove" && t.look === "stumps").length > 0, "the read grove still shows its stumps");
  const labels = J(LG.forestLabels(L.ring, TOWN.woods, list));
  assert.deepEqual(labels.map((l) => l.wood), RING_ARCS.map((a) => a[0]), "one label per wood");
  const by = Object.fromEntries(labels.map((l) => [l.wood, l]));
  assert.equal(by.forest.text, "Weekly: no reading"); assert.equal(by.forest.unknown, true);
  assert.equal(by.grove.text, "5-hour: 63 % left"); assert.equal(by.grove.unknown, false);
  assert.equal(by["stand-back-right"].text, "weekly, one model: no limit");
  // nothing known at all (no woods file): mist everywhere, "no reading"
  assert.ok(J(LG.forestInstances(L.ring, TOWN.woods, null, 0, null)).every((t) => t.flags === 4 && t.look === "clump"));
  assert.ok(J(LG.forestLabels(L.ring, TOWN.woods, null)).every((l) => / no reading$/.test(l.text)));
});

test("a wood's label stands over the middle of its arc, on the band", () => {
  const L = layoutOf(12);
  for (const l of J(LG.forestLabels(L.ring, TOWN.woods, W))) {
    const a = L.ring.arcs.find((x) => x.wood === l.wood);
    const p = L.ring.at((a.s0 + a.s1) / 2);
    assert.ok(Math.abs(l.at[0] - p.x) < 1e-9 && Math.abs(l.at[1] - p.y) < 1e-9 && l.at[2] > 50, l.wood);
  }
});

test("far out a patch has a few larger trees; close in all; culling to a rect keeps only the patches near it", () => {
  for (const n of [12, 40]) {
    const L = layoutOf(n);
    const near = J(LG.forestInstances(L.ring, TOWN.woods, W, 0, null)).length;
    let prev = near;
    for (let lod = 1; lod < LG.FOREST_LOD.length; lod++) {
      const ring = LG.forestRing(TOWN.woods, L.hx, L.hy, LG.FOREST_LOD[lod]);
      const far = J(LG.forestInstances(ring, TOWN.woods, W, lod, null));
      assert.ok(far.length < prev * 0.7, `${n} level ${lod}: ${far.length} after ${prev}`);
      if (lod === LG.FOREST_LOD.length - 1) assert.ok(far.length < near / 2, `${n}: the furthest level ${far.length} of ${near}`);
      prev = far.length;
      assert.equal(new Set(far.map((t) => `${t.wood}:${t.index}`)).size, 80, "every patch keeps a tree");
      assert.ok(far.every((t) => t.scale > 1));
    }
    // a square round the front-right corner of the land: a fraction of the ring
    const c = [L.ring.Cx, L.ring.Cy];
    const some = J(LG.forestInstances(L.ring, TOWN.woods, W, 0, [c[0] - 600, c[1] - 600, c[0] + 600, c[1] + 600]));
    assert.ok(some.length > 0 && some.length < near / 4, `${n}: ${some.length} of ${near}`);
  }
  assert.equal(LG.forestLod(2), 0); assert.equal(LG.forestLod(0.3), 1); assert.equal(LG.forestLod(0.1), 2);
});
