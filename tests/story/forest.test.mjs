import test from "node:test";
import assert from "node:assert/strict";
import { woods } from "../../home/mods/story/forest.js";

const T = 1_800_000_000; // epoch seconds
const win = (percent, extra = {}) => ({ id: "weekly_all", short: "wk", long: "Weekly", percent, resetsAt: T + 3600, durationSec: 604800, ...extra });
const ok = (windows, observedAt = T) => ({ report: { status: "ok", observedAt, windows }, lastGood: null });
const one = (percent, now = T * 1000, extra = {}) => woods(ok([win(percent, extra)]), now)[0];

test("percent used gives stumps in clumps of 5 %", () => {
  const want = [[0, 20, 0], [4, 20, 0], [5, 19, 1], [37, 13, 7], [80, 4, 16], [81, 4, 16], [100, 0, 20], [250, 0, 20]];
  for (const [p, standing, stumps] of want) {
    const w = one(p);
    assert.deepEqual([w.reading, w.standing, w.stumps, w.saplings, w.clumps], [true, standing, stumps, 0, 20], `${p} %`);
    assert.equal(w.standing + w.stumps, 20);
  }
  assert.equal(one(-10).stumps, 0);
});

test("thin only over 80 % used", () => {
  assert.equal(one(80).thin, false);
  assert.equal(one(81).thin, true);
  assert.equal(one(250).thin, true);
  assert.equal(one(0).thin, false);
});

test("kinds, trees and labels", () => {
  const w = woods(ok([
    win(10, { id: "session", short: "5h", long: "5-hour" }), win(10),
    win(10, { id: "weekly_scoped:Sonnet", short: "Sonnet", long: "Weekly · Sonnet" }),
    win(10, { id: "weekly_scoped:Opus", short: "Opus", long: "Weekly · Opus" }),
    win(10, { id: "weekly_scoped:Other", short: "Other", long: "Weekly · Other" }),
  ]), T * 1000);
  assert.deepEqual(w.map((x) => x.kind), ["grove", "forest", "stand", "stand", "stand"]);
  assert.deepEqual(w.map((x) => x.tree), ["oak", "pine", "oak", "autumn", "pine"]);
  assert.equal(w[0].label, "5-hour");
  assert.equal(w[0].resetsAt, T + 3600);
});

test("a passed reset regrows the wood: saplings for 60 s, then full trees", () => {
  const reset = T + 3600, observed = T;
  const at = (s) => woods(ok([win(37, { resetsAt: reset })], observed), (reset + s) * 1000)[0];
  const before = at(-1);
  assert.deepEqual([before.stumps, before.standing, before.saplings], [7, 13, 0]);
  const young = at(30);
  assert.deepEqual([young.reading, young.stumps, young.standing, young.saplings, young.thin], [true, 0, 20, 7, false]);
  const old = at(90);
  assert.deepEqual([old.reading, old.stumps, old.standing, old.saplings], [true, 0, 20, 0]);
  // a reading taken after the reset is trusted as it is
  const fresh = woods(ok([win(37, { resetsAt: reset })], reset + 10), (reset + 90) * 1000)[0];
  assert.deepEqual([fresh.stumps, fresh.saplings], [7, 0]);
  // no observation time: nothing says the reading is older than the reset
  assert.equal(woods(ok([win(37, { resetsAt: reset })], null), (reset + 90) * 1000)[0].stumps, 7);
});

test("no reading is never empty and never full", () => {
  const bad = [null, NaN, "37", "", undefined, {}, [], Infinity, true];
  for (const percent of bad) {
    const w = woods(ok([win(percent)]), T * 1000)[0];
    assert.equal(w.reading, false, String(percent));
    assert.equal(w.standing, null);
    assert.equal(w.stumps, null);
    assert.equal(w.saplings, null);
    assert.equal(w.thin, false);
  }
  const named = [
    { report: { status: "error", message: "x", observedAt: T, windows: [] }, lastGood: { windows: [win(37)] } },
    { report: { status: "unavailable", windows: [] }, lastGood: { windows: [win(0), win(100, { id: "session" })] } },
    { report: { status: "ok", observedAt: T, windows: [win(50)] }, lastGood: null, extra: 1 },
  ];
  for (const w of woods(named[0], T * 1000)) assert.deepEqual([w.reading, w.standing, w.stumps, w.saplings], [false, null, null, null]);
  assert.equal(woods(named[0], T * 1000).length, 1);
  assert.equal(woods(named[1], T * 1000).length, 2);
  for (const w of woods(named[1], T * 1000)) assert.equal(w.reading, false);
  assert.equal(woods(named[2], T * 1000)[0].reading, true);
  for (const s of [undefined, null, 5, "x", [], {}, { report: null }, { report: { status: "ok" } }, { claude: null }]) {
    assert.deepEqual(woods(s, T * 1000), [], String(s));
  }
});

test("the whole shared map is accepted, and bad windows are skipped", () => {
  assert.equal(woods({ claude: ok([win(37)]) }, T * 1000)[0].stumps, 7);
  const w = woods(ok([null, 3, win(37)]), T * 1000);
  assert.equal(w.length, 1);
  assert.doesNotThrow(() => woods(ok([win(37)]), NaN));
  assert.equal(woods(ok([win(37)]), undefined)[0].stumps, 7);
});
