// The model: everything a Story draw needs, worked out when the data changes. Pure, so tested with plain data and the
// exported kit (kit/cottage/kit.js, kit/builder/builder.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildModel, place, fitFactor, statusText, EMPTY_TEXT, FACTORS } from "../../home/mods/story/model.js";
import { moment, MOMENTS } from "../../home/mods/story/demo.js";
import KIT from "../../home/mods/story/kit/cottage/kit.js";
import BUILDER from "../../home/mods/story/kit/builder/builder.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const POSE = { anim: "work", dir: "dr", slot: "walls1", from: null, walkMs: 0, seq: 3 };

test("the exported kit is the rendered kit.json (export_kit.mjs was run after the last art change)", () => {
  const src = [path.resolve(HERE, "../../../../tools/story-art/kit/cottage/kit.json"), path.resolve(HERE, "../../tools/story-art/kit/cottage/kit.json")].find((p) => fs.existsSync(p));
  assert.ok(src, "kit.json found");
  assert.deepEqual(KIT, JSON.parse(fs.readFileSync(src, "utf8")));
  const dir = path.resolve(HERE, "../../home/mods/story/kit/cottage");
  for (const s of Object.values(KIT.sprites)) assert.ok(fs.existsSync(path.join(dir, s.file)), `${s.file} is in the mod`);
});

test("no blueprint: empty, the plot alone, no builder, and the sentence", () => {
  const m = buildModel({ blueprint: null, state: { act: "write" }, kit: KIT, builder: BUILDER, pose: POSE });
  assert.equal(m.empty, true);
  assert.deepEqual(m.layers.map((l) => l.slot), ["plot"]);
  assert.equal(m.builder, null);
  assert.equal(m.status, EMPTY_TEXT);
  assert.equal(m.status, "The agent has not declared a blueprint yet.");
  assert.deepEqual(m.rows, []);
  assert.deepEqual(m.hotspots, []);
  assert.equal(buildModel({ blueprint: { components: [] }, kit: KIT }).empty, true, "a blueprint with no components is no blueprint");
});

test("a mid build: rows, layers in kit order, the status sentence, the corner", () => {
  const { blueprint, state } = moment(2, 1000); // ground floor framed: store done, house 300 of 450
  const m = buildModel({ blueprint, state, kit: KIT, builder: BUILDER, pose: POSE, selected: null });
  assert.equal(m.empty, false);
  assert.equal(m.title, "Build tab for this setup");
  assert.equal(m.design, "cottage");
  assert.equal(m.archetype, "cottage");
  // layers come in the kit's draw order
  const at = m.layers.map((l) => l.at);
  assert.ok(at.every((x) => x >= 0), "every layer is in kit.order");
  for (let i = 1; i < at.length; i++) assert.ok(at[i] >= at[i - 1], `layer ${m.layers[i].key} drawn before ${m.layers[i - 1].key}`);
  assert.ok(m.layers.some((l) => l.key === "walls1-4"), "house 300 of 450 lines on 6 stages: stage 4");
  assert.ok(m.layers.every((l) => l.file.startsWith("mods/story/kit/cottage/") && l.file.endsWith(".png")));
  // rows
  const house = m.rows.find((r) => r.id === "house");
  assert.deepEqual({ ...house, label: undefined }, { id: "house", name: "house", kind: "core", mark: "work", glyph: "[~]", est: 450, measured: 300, percent: 67, slot: "walls1", label: undefined, numbers: "300 / 450", selected: false });
  assert.equal(m.rows.find((r) => r.id === "store").percent, 100, "done is a full bar");
  assert.equal(m.rows.find((r) => r.id === "view").measured, null, "not measured is null, never 0");
  assert.equal(m.rows.find((r) => r.id === "view").numbers, "- / 500");
  assert.equal(m.status, "Edit home/mods/story/house.js · house 300 of 450 lines");
  assert.deepEqual(m.corner, { built: 1, planned: 8, percent: m.corner.percent, lantern: "dark" });
});

test("over the estimate both numbers show; the lantern follows the last test run", () => {
  const { blueprint, state } = moment(3, 1000);
  const m = buildModel({ blueprint, state, kit: KIT });
  assert.equal(m.rows.find((r) => r.id === "house").numbers, "450 -> 470");
  assert.equal(m.corner.lantern, "red");
  assert.equal(buildModel({ ...moment(4, 1), kit: KIT }).corner.lantern, "green");
});

test("selecting a component marks its row and its part's images, and its click area", () => {
  const { blueprint, state } = moment(3, 1000);
  const m = buildModel({ blueprint, state, kit: KIT, selected: "house" });
  assert.equal(m.rows.find((r) => r.id === "house").selected, true);
  assert.equal(m.rows.filter((r) => r.selected).length, 1);
  const hot = m.layers.filter((l) => l.hot);
  assert.ok(hot.length > 0);
  assert.ok(hot.every((l) => l.slot === "walls1"), hot.map((l) => l.key).join());
  assert.ok(m.hotspots.find((h) => h.slot === "walls1").hot);
  assert.equal(m.hotspots.find((h) => h.slot === "walls1").comp, "house");
  // the smallest click area is drawn last (on top), so a click finds the most precise part
  for (let i = 1; i < m.hotspots.length; i++) assert.ok(m.hotspots[i].w * m.hotspots[i].h <= m.hotspots[i - 1].w * m.hotspots[i - 1].h);
});

test("the builder: frames of the pose, a direction the art has, the spot and where in the stack he is drawn", () => {
  const { blueprint, state } = moment(2, 1000);
  const m = buildModel({ blueprint, state, kit: KIT, builder: BUILDER, pose: { anim: "walk", dir: "ur", slot: "roof", from: "walls1", walkMs: 900, seq: 7 } });
  const b = m.builder;
  assert.equal(b.anim, "walk");
  assert.equal(b.dir, BUILDER.anims.walk.dirs.includes("ur") ? "ur" : "dr");
  assert.deepEqual({ x: b.x, y: b.y }, { x: KIT.slots.roof.builder[0], y: KIT.slots.roof.builder[1] });
  assert.deepEqual(b.from, { x: KIT.slots.walls1.builder[0], y: KIT.slots.walls1.builder[1] });
  assert.equal(b.walkMs, 900);
  assert.equal(b.frames.length, BUILDER.anims.walk.n);
  assert.equal(b.frames[0].file, `mods/story/kit/builder/walk-${b.dir}-0.png`);
  const after = KIT.order.indexOf(KIT.slots.roof.builder_after);
  assert.equal(b.at, m.layers.filter((l) => l.at <= after).length);
  // a pose with no art of its own falls back to idle; a direction the art lacks to the nearest it has
  const odd = buildModel({ blueprint, state, kit: KIT, builder: BUILDER, pose: { anim: "juggle", dir: "ul", slot: "nowhere", seq: 1 } }).builder;
  assert.equal(odd.anim, "idle");
  assert.equal(odd.dir, BUILDER.anims.idle.dirs ? (BUILDER.anims.idle.dirs.includes("ul") ? "ul" : "dl") : null);
  assert.deepEqual({ x: odd.x, y: odd.y }, { x: KIT.slots.plot.builder[0], y: KIT.slots.plot.builder[1] }, "an unknown spot is the plot");
  // no builder art yet: the view works without him
  assert.equal(buildModel({ blueprint, state, kit: KIT, builder: null, pose: POSE }).builder, null);
});

test("the scale is a whole or half factor that fits, and every box lands on whole pixels", () => {
  const c = KIT.canvas;
  assert.equal(fitFactor(c, 2000, 1400), 2);
  assert.equal(fitFactor(c, c.w * 1.5, c.h * 1.5), 1.5);
  assert.equal(fitFactor(c, c.w * 1.49, 9999), 1);
  assert.equal(fitFactor(c, 400, 300), 0.5);
  assert.equal(fitFactor(c, 10, 10), 0.5, "nothing fits: the smallest, clipped");
  const m = buildModel({ ...moment(5, 1), kit: KIT, builder: BUILDER, pose: POSE });
  for (const [w, h] of [[300, 200], [800, 560], [1200, 800], [3000, 2000]]) {
    const p = place(m, { w, h });
    assert.ok(FACTORS.includes(p.f));
    for (const l of [...p.layers, ...p.hotspots]) for (const k of ["x", "y", "w", "h"]) assert.ok(Number.isInteger(l[k]), `${l.key ?? l.slot}.${k} = ${l[k]}`);
    for (const k of ["x", "y", "fw", "fh", "fx", "fy"]) assert.ok(Number.isInteger(p.builder[k]));
    assert.equal(p.layers.length, m.layers.length);
  }
});

test("every demo moment builds, and the house goes up through them", () => {
  let lastBuilt = -1;
  for (let i = 0; i < MOMENTS.length; i++) {
    const m = buildModel({ ...moment(i, 1), kit: KIT, builder: BUILDER, pose: POSE, demo: MOMENTS[i].name });
    assert.equal(m.empty, false);
    assert.ok(m.status.startsWith(`Demo, ${MOMENTS[i].name}: `));
    assert.ok(m.corner.built >= lastBuilt, `moment ${i}`);
    lastBuilt = m.corner.built;
  }
  const done = buildModel({ ...moment(MOMENTS.length - 1, 1), kit: KIT });
  assert.equal(done.corner.built, done.corner.planned);
  assert.ok(done.layers.some((l) => l.key === `roof-${KIT.slots.roof.stages}`), "the roof is on");
  assert.ok(!done.layers.some((l) => l.key.endsWith("-ghost") || l.key.endsWith("scaffold")), "no ghost or scaffold left");
  assert.ok(buildModel({ ...moment(0, 1), kit: KIT }).layers.filter((l) => l.slot !== "plot").every((l) => l.key.includes("ghost")), "the drawing: ghosts only");
});

test("the status sentence for each act", () => {
  const bp = moment(2, 1).blueprint;
  assert.equal(statusText({ act: "read", tool: "Grep", path: null }, bp, {}), "Grep the repo");
  assert.equal(statusText({ act: "test" }, bp, {}), "Running the tests");
  assert.equal(statusText({ act: "ask", waiting: true }, bp, {}), "Waiting for you · waiting on you");
  assert.equal(statusText({ act: "write", tool: "Write", path: "x.js", component: "view" }, bp, {}), "Write x.js · view: 500 lines planned, not measured yet");
  assert.equal(statusText(null, bp, {}), "No activity from the agent yet.");
  assert.equal(statusText({ act: "dance" }, bp, {}), "dance");
});
