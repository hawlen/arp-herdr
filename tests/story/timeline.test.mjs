// The close-up view of a build whose design has a build timeline (kit/designs/<name>/build, design_kit.py timeline):
// the plot, the faint blueprint under an unfinished frame, ONE frame for the overall progress, the builder at that
// frame's spot. The cottage keeps its part kit, byte for byte.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { buildModel, frameIndex, timelineOf, designOfBlueprint } from "../../home/mods/story/model.js";
import { moment, MOMENTS } from "../../home/mods/story/demo.js";
import KIT from "../../home/mods/story/kit/cottage/kit.js";
import BUILDER from "../../home/mods/story/kit/builder/builder.js";
import DESIGNS from "../../home/mods/story/kit/designs/index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = path.resolve(HERE, "../../home");
const POSE = { anim: "work", dir: "dr", slot: "walls1", from: null, walkMs: 0, seq: 3 };
const TL = DESIGNS.forge && DESIGNS.forge.build;
const LAST = TL ? TL.frames.length - 1 : 0;

// a build of `design` with one component per entry: [est, measured, mark]
function build(design, comps, extra = {}) {
  const blueprint = {
    v: 1,
    title: "A build",
    design,
    components: comps.map(([est, , mark], i) => ({ id: `c${i}`, name: `part ${i}`, kind: ["core", "UI", "data", "API", "tests", "docs"][i % 6], est, paths: [`src/c${i}.js`], mark: mark || "work" })),
    ...extra,
  };
  const state = { v: 1, act: "write", tool: "Edit", path: "src/c0.js", component: "c0", measured: Object.fromEntries(comps.map(([, m], i) => [`c${i}`, m])) };
  return { blueprint, state };
}
const SIX = (m, mark) => [0, 1, 2, 3, 4, 5].map(() => [100, m, mark]);

test("the forge has an exported build timeline, every image in the mod, progress rising to a done last frame", () => {
  assert.ok(TL, "designs.forge.build");
  assert.ok(timelineOf(DESIGNS, "forge"));
  assert.ok(timelineOf(DESIGNS, "watchtower"), "the watchtower too");
  assert.equal(timelineOf(DESIGNS, "cottage"), null, "the cottage keeps its part kit");
  for (const name of ["forge", "watchtower"]) {
    const t = DESIGNS[name].build;
    for (const im of [t.ghost, ...t.frames]) assert.ok(fs.existsSync(path.join(HOME, im.file)), im.file);
    assert.equal(t.frames[0].from, 0);
    for (let i = 1; i < t.frames.length; i++) assert.ok(t.frames[i].from >= t.frames[i - 1].from, `${name} frame ${i}`);
    assert.equal(t.frames.at(-1).done, true);
    assert.equal(t.frames.filter((f) => f.done).length, 1);
  }
});

test("a forge build at 0 %, 40 %, 99 % (not all done) and all done picks the expected frame; the last only when all done", () => {
  const exp = (p) => { let k = 0; if (p > 0) TL.frames.forEach((f, i) => { if (i > 0 && i < LAST && f.from <= p / 100) k = i; }); return k; };
  assert.equal(frameIndex(TL, 0, false), 0, "0 %: the plot");
  assert.equal(frameIndex(TL, null, false), 0, "no percent: the plot");
  const k40 = frameIndex(TL, 40, false);
  assert.equal(k40, exp(40));
  assert.ok(k40 > 1 && k40 < LAST - 1, `40 %: a frame part-way (${k40})`);
  assert.ok(TL.frames[k40].from <= 0.4 && TL.frames[k40 + 1].from > 0.4);
  assert.equal(frameIndex(TL, 99, false), LAST - 1, "99 %: the frame before the finished one");
  assert.equal(frameIndex(TL, 100, false), LAST - 1, "100 % without every done mark: still not the finished one");
  assert.equal(frameIndex(TL, 100, true), LAST, "all done: the finished building");
  // and through the model, from the corner's own percent
  const zero = buildModel({ ...build("forge", SIX(0)), kit: KIT, builder: BUILDER, pose: POSE });
  assert.equal(zero.corner.percent, 0);
  assert.deepEqual(zero.layers.map((l) => l.key), ["plot", "ghost"], "nothing measured: the plot and the blueprint");
  const mid = buildModel({ ...build("forge", SIX(40)), kit: KIT, builder: BUILDER, pose: POSE });
  assert.ok(mid.corner.percent > 0 && mid.corner.percent < 100);
  assert.equal(mid.frame.index, exp(mid.corner.percent));
  assert.equal(mid.layers.at(-1).file, TL.frames[mid.frame.index].file);
  const nearly = buildModel({ ...build("forge", [...SIX(100, "done").slice(0, 5), [100, 100, "work"]]), kit: KIT, builder: BUILDER, pose: POSE });
  assert.notEqual(nearly.frame.index, LAST, "one component not marked done: never the finished frame");
  assert.ok(nearly.layers.some((l) => l.key === "ghost"));
  const done = buildModel({ ...build("forge", SIX(100, "done")), kit: KIT, builder: BUILDER, pose: POSE });
  assert.equal(done.corner.percent, 100);
  assert.equal(done.frame.index, LAST);
  assert.deepEqual(done.layers.map((l) => l.key), ["plot", `frame-${LAST}`], "finished: no blueprint");
  // rows, status and corner are the cottage path's
  const cot = buildModel({ ...build("cottage", SIX(40)), kit: KIT, builder: BUILDER, pose: POSE });
  for (const k of ["rows", "status", "corner", "title", "archetype", "empty", "demo"]) assert.deepEqual(mid[k], cot[k], k);
});

test("the blueprint is under every unfinished frame, the frame over it, the plot first; one image each", () => {
  const seen = new Set();
  for (let m = 0; m <= 100; m += 2) {
    const md = buildModel({ ...build("forge", SIX(m)), kit: KIT, builder: BUILDER, pose: POSE });
    const keys = md.layers.map((l) => l.key);
    seen.add(md.frame.index);
    assert.equal(keys[0], "plot");
    assert.equal(md.layers[0].file, TL.frames[0].file);
    assert.ok(md.frame.index < LAST);
    assert.equal(keys[1], "ghost", `${m}: the blueprint`);
    assert.equal(md.layers[1].file, TL.ghost.file);
    if (md.frame.index > 0) assert.deepEqual(keys.slice(2), [`frame-${md.frame.index}`]);
    else assert.equal(keys.length, 2);
    for (let i = 1; i < md.layers.length; i++) assert.ok(md.layers[i].at > md.layers[i - 1].at);
    assert.deepEqual(md.canvas, TL.canvas);
  }
  assert.ok(seen.size >= 8, `the frames shown over 0..100 % of one part: ${[...seen].join(" ")}`);
});

test("the builder stands at the frame's spot, facing its way, drawn over the frame; a walk is shown as work", () => {
  for (const m of [0, 30, 70]) {
    const md = buildModel({ ...build("forge", SIX(m)), kit: KIT, builder: BUILDER, pose: POSE });
    const f = TL.frames[md.frame.index];
    assert.deepEqual([md.builder.x, md.builder.y], f.builder);
    assert.deepEqual(md.builder.from, { x: f.builder[0], y: f.builder[1] });
    assert.equal(md.builder.dir, f.face);
    assert.equal(md.builder.at, md.layers.length, "drawn last");
  }
  const walk = buildModel({ ...build("forge", SIX(30)), kit: KIT, builder: BUILDER, pose: { anim: "walk", dir: "ul", slot: "roof", from: "walls1", walkMs: 900, seq: 2 } }).builder;
  assert.equal(walk.anim, "work");
  assert.equal(walk.walkMs, 0);
  assert.equal(buildModel({ ...build("forge", SIX(30)), kit: KIT, builder: null, pose: POSE }).builder, null);
});

test("an unknown design, or one without a timeline, is the cottage kit", () => {
  const unknown = buildModel({ ...build("palace", SIX(40)), kit: KIT, builder: BUILDER, pose: POSE });
  assert.equal(unknown.design, "cottage");
  assert.ok(unknown.layers.every((l) => l.file.startsWith("mods/story/kit/cottage/")));
  const noTl = { ...DESIGNS, forge: { ...DESIGNS.forge, build: undefined } };
  const plain = buildModel({ ...build("forge", SIX(40)), kit: KIT, builder: BUILDER, pose: POSE, designs: noTl });
  assert.equal(plain.design, "forge");
  assert.ok(plain.layers.every((l) => l.file.startsWith("mods/story/kit/cottage/")));
  assert.equal(plain.frame, undefined);
  const broken = { ...DESIGNS, forge: { ...DESIGNS.forge, build: { ...TL, frames: [TL.frames[0]] } } };
  assert.ok(buildModel({ ...build("forge", SIX(40)), kit: KIT, designs: broken }).layers.every((l) => l.file.startsWith("mods/story/kit/cottage/")));
  assert.ok(buildModel({ ...build("forge", SIX(40)), kit: KIT, designs: null }).layers.every((l) => l.file.startsWith("mods/story/kit/cottage/")), "no designs index");
});

test("the design comes from the villages' rule: the owner's choice for the build beats the blueprint's", () => {
  const root = "/home/me/proj";
  const { blueprint, state } = build("cottage", SIX(40), { base: { root, at: 5 } });
  const city = { v: 2, villages: [{ id: root, root, familyDesign: null, buildings: [
    { id: `${root}#hall`, kind: "hall", title: "proj", design: "cottage", designFrom: "default" },
    { id: "b1", kind: "build", title: "A build", design: "cottage", designFrom: "blueprint", declaredDesign: "cottage", lastAt: 9 },
  ] }] };
  assert.equal(designOfBlueprint(blueprint, DESIGNS, city, null), "cottage");
  assert.equal(designOfBlueprint(blueprint, DESIGNS, city, { builds: { b1: "forge" } }), "forge");
  assert.equal(designOfBlueprint(blueprint, DESIGNS, city, JSON.stringify({ projects: { [root]: "watchtower" } })), "cottage", "the blueprint's own design beats the project's");
  assert.equal(designOfBlueprint({ ...blueprint, design: undefined }, DESIGNS, null, { projects: { [root]: "watchtower" } }), "watchtower", "no record yet: the project's choice");
  const m = buildModel({ blueprint, state, kit: KIT, builder: BUILDER, pose: POSE, city, choices: { builds: { b1: "forge" } } });
  assert.equal(m.design, "forge");
  assert.ok(m.layers[0].file.startsWith("mods/story/kit/designs/forge/build/"));
});

test("the cottage model is byte for byte what it was for the existing fixtures", () => {
  const poses = [null, POSE, { anim: "walk", dir: "ur", slot: "roof", from: "walls1", walkMs: 900, seq: 7 }, { anim: "juggle", dir: "ul", slot: "nowhere", seq: 1 }];
  const out = [buildModel({ blueprint: null, state: { act: "write" }, kit: KIT, builder: BUILDER, pose: POSE })];
  for (let i = 0; i < MOMENTS.length; i++) for (const pose of poses) for (const selected of [null, "house"]) {
    const m = moment(i, 1000);
    out.push(buildModel({ blueprint: m.blueprint, state: m.state, kit: KIT, builder: BUILDER, pose, selected, now: 1000, demo: i % 2 ? MOMENTS[i].name : null }));
  }
  // the sha256 of these 49 models from model.js as it was before build timelines (taken again for the shared
  // copy: only the demo's title differs)
  assert.equal(createHash("sha256").update(JSON.stringify(out)).digest("hex"), "8387b0011f13830278d963bc54662c0222ba208e35167b5aef8846d7f1f86842");
});

test("building the model of a forge build is cheap (it runs on a data change, never in a draw)", () => {
  const inp = { ...build("forge", SIX(40)), kit: KIT, builder: BUILDER, pose: POSE };
  for (let i = 0; i < 20; i++) buildModel(inp);
  const ms = [];
  for (let i = 0; i < 200; i++) { const t0 = performance.now(); buildModel(inp); ms.push(performance.now() - t0); }
  ms.sort((a, b) => a - b);
  assert.ok(ms[20] < 4, `p10 ${ms[20].toFixed(3)} ms (median ${ms[100].toFixed(3)})`);
});
