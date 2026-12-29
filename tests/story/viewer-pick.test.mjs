// Clicking a building: the ray under a pixel, against the buildings' boxes, in both cameras.
import test from "node:test";
import assert from "node:assert/strict";
import { loadViewer } from "./viewer-load.mjs";

const { StoryViewerLogic: LG } = loadViewer();
const W = 1600, H = 900;
const toPx = (m, p) => {
  const c = LG.transform(m, [p[0], p[1], p[2], 1]);
  return [(c[0] / c[3] * 0.5 + 0.5) * W, (0.5 - c[1] / c[3] * 0.5) * H];
};
const box = (x, y, hw, h) => [x - hw, y - hw, 0, x + hw, y + hw, h];
const P = 900 / 7;
// a row of buildings on lots, as the page builds them
const town = [];
for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) { const [x, y] = LG.lotCentre(r, c, P); town.push({ id: `p-${r}-${c}`, box: box(x, y, 30, 60) }); }

const cams = [];
for (let k = 0; k < 4; k++) cams.push([`locked ${"nesw"[k]}`, LG.isoMatrix((k * Math.PI) / 2, 1.2, [0, 0], W, H)]);
cams.push(["free, turned and low", LG.freeMatrix([0, 0, 0], LG.yawOfSide(2) + 2.27, 0.3, 1400, W, H)]);
cams.push(["free, from above", LG.freeMatrix([0, 0, 0], 0.4, 1.5, 1800, W, H)]);

test("the ray under a building's middle picks that building, in every camera", () => {
  for (const [name, m] of cams) {
    let hits = 0;
    for (const b of town) {
      // the middle of the roof: at these angles nothing in front (all 60 high, a lot apart) can cover it
      const top = [(b.box[0] + b.box[3]) / 2, (b.box[1] + b.box[4]) / 2, b.box[5] - 0.1];
      const [px, py] = toPx(m, top);
      if (px < 0 || px > W || py < 0 || py > H) continue;
      assert.equal(LG.pick(LG.pickRay(m, px, py, W, H), town), b.id, `${name}: ${b.id}`);
      hits++;
    }
    assert.ok(hits >= 12, `${name}: only ${hits} buildings on screen`);
  }
});

test("the nearest of two boxes on the ray wins; empty ground picks nothing", () => {
  const m = LG.isoMatrix(Math.PI, 1.2, [0, 0], W, H); // side s: the eye is on the -x -y side
  const far = { id: "far", box: box(40, 40, 10, 20) }, near = { id: "near", box: box(-40, -40, 10, 200) };
  const [px, py] = toPx(m, [40, 40, 10]);
  const ray = LG.pickRay(m, px, py, W, H);
  assert.equal(LG.pick(ray, [far]), "far");
  // the near box is tall enough to cover the far one on screen
  assert.ok(LG.rayBox(ray, near.box) !== null, "the tall box is on the ray");
  assert.equal(LG.pick(ray, [far, near]), "near");
  assert.equal(LG.pick(ray, [near, far]), "near");
  const [ex, ey] = toPx(m, [600, -600, 0]);
  assert.equal(LG.pick(LG.pickRay(m, ex, ey, W, H), town), null);
});

test("rayBox: inside, behind, parallel", () => {
  const b = [0, 0, 0, 10, 10, 10];
  assert.equal(LG.rayBox({ o: [5, 5, 5], d: [1, 0, 0] }, b), 0); // starts inside
  assert.equal(LG.rayBox({ o: [20, 5, 5], d: [1, 0, 0] }, b), null); // box behind
  assert.equal(LG.rayBox({ o: [-5, 5, 20], d: [1, 0, 0] }, b), null); // parallel, above
  assert.equal(LG.rayBox({ o: [-5, 5, 5], d: [1, 0, 0] }, b), 5);
});

test("the ground under the pointer: the pixel of a ground point leads back to it (drag and zoom use this)", () => {
  for (const [name, m] of cams) {
    const p = [123, -77, 0];
    const [px, py] = toPx(m, p);
    const g = LG.rayGround(LG.pickRay(m, px, py, W, H), 0);
    assert.ok(g && Math.hypot(g[0] - p[0], g[1] - p[1]) < 0.05, `${name}: ${g}`);
  }
});
