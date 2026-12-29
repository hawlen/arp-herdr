import test from "node:test";
import assert from "node:assert/strict";
import { layers, builderSpot } from "../../home/mods/story/scene.js";
import { slotStates } from "../../home/mods/story/progress.js";
import { assign } from "../../home/mods/story/slots.js";
import { parseBlueprint } from "../../home/mods/story/blueprint.js";
import { loadKit, EXAMPLE, GARBAGE } from "./fixtures/kit.mjs";

const kit = loadKit();
const bpOf = (text) => parseBlueprint("T", text).blueprint;
const states = (text, facts) => {
  const bp = bpOf(text);
  return slotStates(bp, assign(bp), { measured: {}, committedShare: null, clean: false, test: null, ...facts }, kit);
};
const ALL_DONE = EXAMPLE.replace(/^\[.\]/gm, "[x]");
const sizes = Object.fromEntries(parseBlueprint("T", EXAMPLE).blueprint.components.map((c) => [c.id, c.est]));

function check(ls) {
  for (const l of ls) {
    assert.ok(kit.sprites[l.name], "exists in kit: " + l.name);
    assert.equal(l.file, kit.sprites[l.name].file);
    for (const k of ["x", "y", "w", "h"]) assert.equal(l[k], kit.sprites[l.name][k]);
  }
  const names = ls.map((l) => l.name);
  assert.equal(new Set(names).size, names.length, "no sprite twice");
  // keeps kit.order
  let last = -1;
  for (const l of ls) {
    const i = kit.order.findIndex((e) => e.split(".")[0] === l.slot && sprites(e).includes(l.name));
    assert.ok(i >= last, "order at " + l.name);
    last = i;
  }
  return names;
}
function sprites(entry) {
  const [slot, part] = entry.split(".");
  return Object.keys(kit.sprites).filter((n) => n.startsWith(slot + "-") && (part === "scaffold" ? n === slot + "-scaffold" : part ? n.endsWith("-" + part) : !/-(back|far|scaffold)$/.test(n)));
}

test("all ghost: ghost sprites, plot drawn, no scaffold", () => {
  const ls = layers(kit, states(EXAMPLE.replace("[~]", "[ ]")));
  const names = check(ls);
  assert.ok(names.includes("plot-1"));
  assert.ok(names.includes("walls1-ghost"));
  assert.ok(names.includes("walls2-ghost-back"));
  assert.ok(names.includes("fence-ghost-back"));
  assert.ok(names.includes("fence-ghost"));
  assert.ok(names.includes("roof-ghost-far") && names.includes("roof-ghost-back") && names.includes("roof-ghost"));
  assert.ok(!names.some((n) => n.endsWith("-scaffold")));
});

test("mid-build: stage images, back/far variants follow the stage, scaffold only when flagged", () => {
  const s = states(EXAMPLE, { measured: { house: 212, store: 200, view: 100 }, committedShare: null });
  const names = check(layers(kit, s));
  assert.ok(names.includes("walls1-3"), "212/450 of 6 stages -> 3");
  assert.ok(names.includes("foundation-3"), "200/200 lines but not done -> 3");
  assert.ok(names.includes("facade-1"));
  assert.ok(names.includes("walls1-scaffold"), "walls1 is in work");
  assert.ok(!names.includes("walls2-scaffold") === !s.walls2.scaffold);
  assert.ok(!names.includes("walls1-ghost") && !names.includes("walls1-1"));
  assert.ok(names.includes("walls2-ghost-back") === (s.walls2.look === "ghost"));
});

test("all done: last stage everywhere, no scaffold, roof 5", () => {
  const s = states(ALL_DONE, { measured: sizes, committedShare: 1, clean: true });
  const names = check(layers(kit, s));
  for (const [slot, ks] of Object.entries(kit.slots)) {
    if (slot === "plot") continue;
    assert.ok(names.includes(`${slot}-${ks.stages}`), slot);
  }
  assert.ok(names.includes("roof-5-far") && names.includes("roof-5-back"));
  assert.ok(names.includes("walls2-5-back"));
  assert.ok(!names.some((n) => n.endsWith("-scaffold")));
  assert.ok(!names.some((n) => n.includes("ghost")));
});

test("given slots are drawn at the last stage", () => {
  const names = check(layers(kit, states("[ ] x | core | 100 | x")));
  assert.ok(names.includes("sign-2"));
  assert.ok(names.includes("foundation-4"));
});

test("a scaffold entry is included only when states[slot].scaffold", () => {
  const s = states(EXAMPLE, { measured: { house: 100 } });
  assert.ok(layers(kit, s).some((l) => l.name === "walls1-scaffold"));
  s.walls1 = { ...s.walls1, scaffold: false };
  assert.ok(!layers(kit, s).some((l) => l.name === "walls1-scaffold"));
});

test("the plot is always drawn, even with no states", () => {
  assert.deepEqual(layers(kit, {}).map((l) => l.name), ["plot-1"]);
  assert.deepEqual(layers(kit, null).map((l) => l.name), ["plot-1"]);
});

test("names the kit does not have are skipped", () => {
  const s = states(EXAMPLE);
  const thin = { ...kit, sprites: Object.fromEntries(Object.entries(kit.sprites).filter(([n]) => n !== "walls1-ghost")) };
  const got = layers(thin, s).map((l) => l.name);
  assert.ok(got.length > 5 && got.includes("walls2-ghost"), "the rest is still drawn");
  assert.ok(!got.includes("walls1-ghost"));
  s.walls1.stage = 99;
  s.walls1.look = "stage";
  assert.ok(layers(kit, s).some((l) => l.name === "walls1-6"), "stage is clamped to the kit's last");
});

test("builderSpot reads builder and builder_after from the kit", () => {
  assert.deepEqual(builderSpot(kit, "walls1"), { x: kit.slots.walls1.builder[0], y: kit.slots.walls1.builder[1], after: kit.slots.walls1.builder_after });
  assert.equal(builderSpot(kit, "walls1").after, "walls1.scaffold");
  assert.equal(builderSpot(kit, "nope"), null);
  assert.equal(builderSpot(kit, "__proto__"), null);
  assert.equal(builderSpot(kit, "constructor"), null);
  for (const id of Object.keys(kit.slots)) assert.ok(kit.order.includes(builderSpot(kit, id).after), id);
});

test("never throws on null, {} or garbage", () => {
  for (const a of [null, undefined, {}, GARBAGE, 5, { order: [1, null], sprites: {} }, { order: GARBAGE, sprites: GARBAGE }]) {
    for (const b of [null, {}, GARBAGE, { plot: null, walls1: GARBAGE }]) {
      assert.ok(Array.isArray(layers(a, b)));
      assert.doesNotThrow(() => builderSpot(a, b));
    }
  }
  assert.equal(builderSpot(null, null), null);
  assert.deepEqual(layers(null, null), []);
});

test("deterministic", () => {
  const s = states(EXAMPLE, { measured: { house: 212 } });
  assert.deepEqual(layers(kit, s), layers(kit, s));
});
