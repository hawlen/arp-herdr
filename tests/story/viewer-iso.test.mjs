// The 3D viewer's locked camera is the kit's projection: every lot centre and every clump lands where the City kit
// puts its sprite (up to one scale and one offset), on all four sides; the free camera agrees on left and right.
import test from "node:test";
import assert from "node:assert/strict";
import KIT from "../../home/mods/story/kit/city/city-kit.js";
import { loadViewer } from "./viewer-load.mjs";

const { StoryViewerLogic: LG, STORY_TOWN: TOWN } = loadViewer("meshes/town.js");
const W = 1600, H = 900;
const screen = (m, p) => {
  const c = LG.transform(m, [p[0], p[1], p[2] || 0, 1]);
  return [(c[0] / c[3] * 0.5 + 0.5) * W, (0.5 - c[1] / c[3] * 0.5) * H, c[2] / c[3]];
};
// the kit's pixels are 2 * round(0.7 * u): at scale 1.4 the viewer's pixel differs from the kit's by one constant,
// give or take the kit's rounding (under 1 px each way)
function offsets(pairs) {
  const dx = pairs.map(([s, k]) => s[0] - k[0]), dy = pairs.map(([s, k]) => s[1] - k[1]);
  const spread = (a) => Math.max(...a) - Math.min(...a);
  return { sx: spread(dx), sy: spread(dy) };
}

test("lot centres land on the kit's lot anchors on all four sides (scale 1.4 = the kit's 2 px per art px x 0.7)", () => {
  const P = KIT.world.pitch;
  KIT.sides.forEach((side, k) => {
    const m = LG.isoMatrix((k * Math.PI) / 2, 2 * KIT.s, [0, 0], W, H);
    const pairs = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) pairs.push([screen(m, LG.lotCentre(r, c, P)), KIT.lots[side][r][c]]);
    const o = offsets(pairs);
    assert.ok(o.sx <= 2.01 && o.sy <= 2.01, `side ${side}: spread ${o.sx.toFixed(2)} x ${o.sy.toFixed(2)} px`);
    // and it is not a fluke of a degenerate map: the lots really spread over hundreds of pixels
    const xs = pairs.map((p) => p[0][0]);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 600);
  });
});

test("every clump of every wood lands on the kit's clump position on all four sides", () => {
  for (const [name, kw] of Object.entries(KIT.woods)) {
    KIT.sides.forEach((side, k) => {
      const m = LG.isoMatrix((k * Math.PI) / 2, 2 * KIT.s, [0, 0], W, H);
      const pairs = kw.world.map((p, i) => [screen(m, p), [kw.sides[side][i].x, kw.sides[side][i].y]]);
      const lots = offsets([[screen(m, LG.lotCentre(0, 0, KIT.world.pitch)), KIT.lots[side][0][0]], ...pairs]);
      assert.ok(lots.sx <= 2.01 && lots.sy <= 2.01, `${name} side ${side}: spread ${lots.sx} x ${lots.sy}`);
    });
  }
});

test("a wrong turn is caught: side e's matrix does not fit side n's anchors", () => {
  const m = LG.isoMatrix(Math.PI / 2, 2 * KIT.s, [0, 0], W, H);
  const pairs = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) pairs.push([screen(m, LG.lotCentre(r, c, KIT.world.pitch)), KIT.lots.n[r][c]]);
  const o = offsets(pairs);
  assert.ok(o.sx > 100 || o.sy > 100);
});

test("depth: the kit's back-to-front lot order runs from far to near in the locked view", () => {
  KIT.sides.forEach((side, k) => {
    const m = LG.isoMatrix((k * Math.PI) / 2, 1.4, [0, 0], W, H);
    const z = KIT.lot_order[side].map(([r, c]) => screen(m, LG.lotCentre(r, c, KIT.world.pitch))[2]);
    for (let i = 1; i < z.length; i++) assert.ok(z[i] <= z[i - 1] + 1e-9, `side ${side} at ${i}`);
    for (const v of z) assert.ok(v > -1 && v < 1, "inside the depth range");
  });
});

test("the town export matches the kit: woods, positions, sprites, town sizes", () => {
  assert.deepEqual(Object.keys(TOWN.woods).sort(), Object.keys(KIT.woods).sort());
  for (const [n, kw] of Object.entries(KIT.woods)) {
    assert.equal(TOWN.woods[n].world.length, 20);
    TOWN.woods[n].world.forEach((p, i) => { assert.ok(Math.abs(p[0] - kw.world[i][0]) < 1e-3 && Math.abs(p[1] - kw.world[i][1]) < 1e-3); });
    assert.deepEqual([...TOWN.woods[n].sprite], [...kw.sprite]);
  }
  for (const k of ["lot", "pitch", "town_half"]) assert.ok(Math.abs(TOWN.world[k] - KIT.world[k]) < 1e-3, k);
});

test("yaw and side: the default side s, quarter turns, and the nearest side of any yaw", () => {
  for (let k = 0; k < 4; k++) {
    assert.equal(LG.sideOfYaw(LG.yawOfSide(k)), k);
    assert.equal(LG.sideOfYaw(LG.yawOfSide(k) + 0.6), k);
    assert.equal(LG.sideOfYaw(LG.yawOfSide(k) + 2 * Math.PI), k);
  }
  // a quarter turn to the left (yaw - 90 degrees) is the next side
  assert.equal(LG.sideOfYaw(LG.yawOfSide(2) - Math.PI / 2), 3);
});

test("the free camera at the isometric pitch shows the same town as the locked one: same left-right, same up-down", () => {
  const P = KIT.world.pitch;
  for (let k = 0; k < 4; k++) {
    const iso = LG.isoMatrix((k * Math.PI) / 2, 1.4, [0, 0], W, H);
    const free = LG.freeMatrix([0, 0, 0], LG.yawOfSide(k), LG.ISO_PITCH, 40000, W, H);
    const a = LG.lotCentre(0, 5, P), b = LG.lotCentre(5, 0, P), c = LG.lotCentre(0, 0, P), d = LG.lotCentre(5, 5, P);
    for (const [p, q] of [[a, b], [c, d], [a, c], [b, d]]) {
      // only pairs a pixel or more apart in the locked view (two lots can sit at the very same height there)
      const sg = (d) => (Math.abs(d) < 1 ? 0 : Math.sign(d));
      const si = sg(screen(iso, p)[0] - screen(iso, q)[0]), sf = Math.sign(screen(free, p)[0] - screen(free, q)[0]);
      const ti = sg(screen(iso, p)[1] - screen(iso, q)[1]), tf = Math.sign(screen(free, p)[1] - screen(free, q)[1]);
      if (si) assert.equal(sf, si, `side ${k}: left-right`);
      if (ti) assert.equal(tf, ti, `side ${k}: up-down`);
    }
  }
});

test("the locked sun is engine.py's sun turned with the view: on side n it is the sprites' sun itself", () => {
  const L = TOWN.light;
  const s0 = LG.sunOf(L, 0);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(s0[i] - L[i]) < 1e-12);
  // in the turned frame the sun of every side is the same
  for (let k = 0; k < 4; k++) {
    const th = (k * Math.PI) / 2, s = LG.sunOf(L, th);
    const c = Math.cos(th), sn = Math.sin(th);
    const back = [s[0] * c - s[1] * sn, s[0] * sn + s[1] * c, s[2]];
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(back[i] - L[i]) < 1e-12, `side ${k}`);
  }
});
