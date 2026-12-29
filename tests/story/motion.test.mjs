// The band trick (design section 9): an n-frame forward-and-back cycle made of clamped opacity loops, so the builder
// animates with no redraw. Herdr runs a loop as value(s) = from + (to - from) * s over one swing (s: 0 -> 1, linear
// easing), clamps opacity into 0..1, and a child's opacity is multiplied by its parent's. This simulates exactly that.
import test from "node:test";
import assert from "node:assert/strict";
import { bands, bandPeriod, pingpong } from "../../home/mods/story/director.js";

const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const at = (loop, s) => (loop ? clamp(loop.from + (loop.to - loop.from) * s) : 1);
const opacities = (bs, s) => bs.map((b) => at(b.outer, s) * at(b.inner, s));
const PHASES = 1000;

for (let n = 2; n <= 8; n++) {
  test(`bands(${n}): at each of ${PHASES + 1} phases of one swing exactly one frame is visible`, () => {
    const bs = bands(n);
    assert.equal(bs.length, n);
    const seen = [];
    const time = new Array(n).fill(0);
    for (let k = 0; k <= PHASES; k++) {
      const s = k / PHASES;
      const op = opacities(bs, s);
      const visible = op.map((o, i) => (o > 0.5 ? i : -1)).filter((i) => i >= 0);
      assert.equal(visible.length, 1, `n=${n} phase ${s}: visible frames ${JSON.stringify(visible)} (opacities ${op.map((o) => o.toFixed(3)).join(" ")})`);
      // away from a boundary the others are fully hidden: no ghost of a second frame
      const others = op.filter((_o, i) => i !== visible[0]);
      assert.ok(others.every((o) => o < 0.5));
      seen.push(visible[0]);
      time[visible[0]]++;
    }
    // forward on the way up: 0, 1, .. n-1, never back
    for (let k = 1; k < seen.length; k++) assert.ok(seen[k] >= seen[k - 1], `went back at phase ${k}`);
    assert.deepEqual([...new Set(seen)], [...Array(n).keys()], "every frame shows, in order");
    // the inner frames show twice as long per swing as the end ones (which show again just after each turn)
    const unit = PHASES / (2 * (n - 1));
    for (let i = 0; i < n; i++) {
      const want = i === 0 || i === n - 1 ? unit : 2 * unit;
      assert.ok(Math.abs(time[i] - want) <= 2, `frame ${i} shown ${time[i]} phases, want about ${want}`);
    }
    // the swing back is the same function: the same frames, reversed
    const back = [];
    for (let k = PHASES; k >= 0; k--) back.push(opacities(bs, k / PHASES).findIndex((o) => o > 0.5));
    assert.deepEqual(back, [...seen].reverse());
  });
}

test("every from/to is a whole number and the first frame has no outer loop, the last no inner one", () => {
  for (let n = 2; n <= 8; n++) {
    const bs = bands(n);
    assert.equal(bs[0].outer, null);
    assert.equal(bs[n - 1].inner, null);
    for (const b of bs) for (const l of [b.outer, b.inner]) if (l) assert.ok(Number.isInteger(l.from) && Number.isInteger(l.to), JSON.stringify(l));
  }
  assert.deepEqual(bands(1), [{ a: 0, b: 1, outer: null, inner: null }]);
  assert.equal(bands(0).length, 1);
});

test("the period plays each frame for its ms: 2(n - 1) frame times there and back, at least Herdr's 100 ms", () => {
  assert.equal(bandPeriod(2, 600), 1200);
  assert.equal(bandPeriod(4, 110), 660);
  assert.equal(bandPeriod(8, 100), 1400);
  assert.equal(bandPeriod(2, 20), 100);
});

test("the tick fallback walks the same forward-and-back order", () => {
  assert.deepEqual(Array.from({ length: 8 }, (_x, k) => pingpong(4, k)), [0, 1, 2, 3, 2, 1, 0, 1]);
  assert.deepEqual(Array.from({ length: 4 }, (_x, k) => pingpong(2, k)), [0, 1, 0, 1]);
  assert.equal(pingpong(1, 7), 0);
});
