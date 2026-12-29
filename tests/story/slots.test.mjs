import test from "node:test";
import assert from "node:assert/strict";
import { archetypeOf, KIND_SLOTS, assign } from "../../home/mods/story/slots.js";
import { parseBlueprint } from "../../home/mods/story/blueprint.js";
import { EXAMPLE, GARBAGE } from "./fixtures/kit.mjs";

const bp = (text) => {
  const r = parseBlueprint("T", text);
  assert.deepEqual(r.errors, []);
  return r.blueprint;
};
const fake = (n, est) => ({ components: Array.from({ length: n }, () => ({ est })) });

test("KIND_SLOTS for the cottage", () => {
  assert.deepEqual(KIND_SLOTS, { data: ["foundation"], core: ["walls1", "walls2"], ui: ["facade"], api: ["porch"], config: ["chimney"], test: ["fence"], docs: ["sign"] });
});

test("archetype table: hut, cottage, townhouse, manor", () => {
  assert.equal(archetypeOf(fake(3, 166)), "hut"); // 498
  assert.equal(archetypeOf(fake(3, 167)), "cottage"); // 501
  assert.equal(archetypeOf(fake(4, 100)), "cottage"); // 4 components, 400 lines: not a hut
  assert.equal(archetypeOf(fake(1, 499)), "hut");
  assert.equal(archetypeOf(fake(1, 500)), "cottage");
  assert.equal(archetypeOf(fake(5, 999)), "cottage"); // 4995
  assert.equal(archetypeOf(fake(5, 1000)), "townhouse"); // 5000
  assert.equal(archetypeOf(fake(4, 4999)), "townhouse"); // 19996
  assert.equal(archetypeOf(fake(4, 5000)), "manor"); // 20000
  assert.equal(archetypeOf(bp(EXAMPLE)), "cottage"); // 2780
});

test("the example: two core components take walls1 and walls2 by size", () => {
  const a = assign(bp(EXAMPLE));
  assert.equal(a.kit, "cottage");
  assert.equal(a.archetype, "cottage");
  assert.deepEqual(Object.keys(a.slots).sort(), ["chimney", "facade", "fence", "foundation", "porch", "sign", "walls1", "walls2"]);
  assert.deepEqual(a.slots.walls1, { given: false, parts: [{ id: "house", from: 0, to: 1 }] });
  assert.deepEqual(a.slots.walls2, { given: false, parts: [{ id: "director", from: 0, to: 1 }] });
  assert.deepEqual(a.slots.foundation.parts, [{ id: "store", from: 0, to: 1 }]);
  assert.deepEqual(a.slots.sign.parts, [{ id: "guide", from: 0, to: 1 }]);
});

test("a kind with no component is given, with no parts", () => {
  const a = assign(bp("[ ] x | core | 100 | x"));
  assert.deepEqual(a.slots.foundation, { given: true, parts: [] });
  assert.deepEqual(a.slots.sign, { given: true, parts: [] });
  assert.equal(a.slots.walls1.given, false);
});

test("one core component spans both wall slots, bottom-up", () => {
  const a = assign(bp("[ ] x | core | 100 | x"));
  assert.deepEqual(a.slots.walls1.parts, [{ id: "x", from: 0, to: 0.5 }]);
  assert.deepEqual(a.slots.walls2.parts, [{ id: "x", from: 0.5, to: 1 }]);
});

test("extra components share the kind's last slot", () => {
  const a = assign(bp("[ ] a | core | 100 | a\n[ ] b | core | 400 | b\n[ ] c | core | 300 | c\n[ ] d | ui | 5 | d\n[ ] e | ui | 7 | e"));
  assert.deepEqual(a.slots.walls1.parts, [{ id: "b", from: 0, to: 1 }]);
  assert.deepEqual(a.slots.walls2.parts, [{ id: "c", from: 0, to: 1 }, { id: "a", from: 0, to: 1 }]);
  assert.deepEqual(a.slots.facade.parts.map((p) => p.id), ["e", "d"]);
});

test("equal estimates tie-break by name", () => {
  const a = assign(bp("[ ] zed | core | 100 | z\n[ ] amy | core | 100 | a"));
  assert.equal(a.slots.walls1.parts[0].id, "amy");
  assert.equal(a.slots.walls2.parts[0].id, "zed");
});

test("100 random shuffles of the lines give the same assign result", () => {
  const lines = EXAMPLE.trim().split("\n").concat(["[ ] extra | core | 300 | extra.js", "[ ] ui2 | ui | 500 | ui2.js", "[ ] t2 | test | 700 | t2/"]);
  const want = JSON.stringify(assign(bp(lines.join("\n"))));
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let k = 0; k < 100; k++) {
    const l = lines.slice();
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    assert.equal(JSON.stringify(assign(bp(l.join("\n")))), want);
  }
});

test("never throws on null, {} or garbage", () => {
  for (const x of [null, undefined, {}, GARBAGE, 5, { components: null }, { components: [null, {}] }]) {
    assert.doesNotThrow(() => archetypeOf(x));
    const a = assign(x);
    assert.equal(a.kit, "cottage");
    assert.equal(typeof a.slots, "object");
  }
  assert.deepEqual(assign(null).slots, {});
  assert.equal(archetypeOf(null), null);
});
