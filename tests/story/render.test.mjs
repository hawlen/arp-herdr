// The Story view's draw, run on stand-in UI modules (stub-ui.mjs): every layer image placed once and in kit order,
// clicks, the empty state, no file / process / list / JSON work in a draw, and a timed draw.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-ui.mjs", import.meta.url);
const { reset, fakeCx } = await import("./stub-ui.mjs");
const { default: Story } = await import("../../home/mods/story/main.js");
const { place } = await import("../../home/mods/story/model.js");
const { moment } = await import("../../home/mods/story/demo.js");
const { push, advance } = await import("../../home/mods/story/director.js");
const KIT = (await import("../../home/mods/story/kit/cottage/kit.js")).default;

const SIZE = { w: 1180, h: 700 };

// A view as Herdr makes it: init with a stand-in cx (its timers and tasks are kept, not run), the given data.
function view(data, { selected = null, motion = "bands" } = {}) {
  reset({ shared: { "plan-review.view": "story" }, focused: { tab: "tab1", terminal: "t1" } });
  const v = new Story();
  v.init({}, fakeCx());
  v.motion = motion;
  v.avail = { ...SIZE };
  v.data = data;
  v.selected = selected;
  const now = Date.now();
  if (data.state) {
    push(v.director, { act: data.state.act, slot: "walls1", at: now - 5000 }, now - 5000);
    advance(v.director, now - 5000);
  }
  v.rebuild(now);
  return v;
}

// One draw with Herdr's lists, files, processes and JSON.parse made to throw: a draw must never touch them.
function draw(v) {
  const s = globalThis.__story;
  Object.assign(s, { elements: 0, images: [], clicks: {}, tips: {}, guard: true });
  const parse = JSON.parse;
  JSON.parse = () => { throw new Error("JSON.parse called during a draw"); };
  let el;
  try { el = v.render(fakeCx()); } finally { JSON.parse = parse; s.guard = false; }
  assert.equal(v.fail, null, `the draw failed: ${v.fail}`);
  assert.ok(!v.logQ.some((l) => l.startsWith("draw failed")), v.logQ.join("\n"));
  return el;
}

const kitImages = () => globalThis.__story.images.filter((i) => i.path.startsWith("mods/story/kit/cottage/"));
const call = (img, name) => img.calls.find((c) => c[0] === name);

for (const [label, i] of [["all drawing", 0], ["mid build", 2], ["finished", 5]]) {
  test(`${label}: every layer image is placed once, in kit order, at its kit offset`, () => {
    const v = view(moment(i, Date.now()));
    draw(v);
    const p = place(v.model, { w: SIZE.w - 236 - 16, h: SIZE.h - 26 - 16 });
    const imgs = kitImages();
    assert.equal(imgs.length, v.model.layers.length, "one image per layer");
    assert.deepEqual(imgs.map((x) => x.path), v.model.layers.map((l) => l.file), "in the model's order");
    assert.equal(new Set(imgs.map((x) => x.path)).size, imgs.length, "no image twice");
    const order = v.model.layers.map((l) => l.at);
    for (let k = 1; k < order.length; k++) assert.ok(order[k] >= order[k - 1], "the model's order is the kit's order");
    imgs.forEach((img, k) => {
      const l = p.layers[k];
      assert.ok(call(img, "absolute"));
      assert.deepEqual([call(img, "left")[1], call(img, "top")[1], call(img, "w")[1], call(img, "h")[1]], [l.x, l.y, l.w, l.h], l.key);
    });
    // and the plot is first, the front fence last among the house's parts
    assert.ok(imgs[0].path.includes("/plot-"));
    assert.ok(/\/fence-(ghost|\d)\.png$/.test(imgs[imgs.length - 1].path), imgs[imgs.length - 1].path);
  });
}

test("the builder is drawn among the layers right after his kit layer, on band loops, from a 0x0 anchor with transitions", () => {
  const v = view(moment(2, Date.now()));
  draw(v);
  const all = globalThis.__story.images.map((x) => x.path);
  const firstB = all.findIndex((p) => p.startsWith("mods/story/kit/builder/"));
  assert.ok(firstB > 0, "the builder is drawn");
  const before = all.slice(0, firstB).filter((p) => p.startsWith("mods/story/kit/cottage/")).length;
  assert.equal(before, v.model.builder.at);
  const frames = globalThis.__story.images.filter((x) => x.path.startsWith("mods/story/kit/builder/"));
  assert.equal(frames.length, v.model.builder.frames.length);
  const loops = frames.filter((f) => call(f, "loop"));
  assert.ok(loops.length >= frames.length - 1, "every frame but the last carries its inner loop");
  for (const f of loops) assert.equal(call(f, "loop")[2].easing, "linear");
  // the click area follows him with the same transition, and takes him back to the agent
  assert.ok(globalThis.__story.clicks["story-builder-click"]);
  globalThis.__story.clicks["story-builder-click"](null, fakeCx());
  assert.deepEqual(globalThis.__story.runs.at(-1), ["viewbar.agent"]);
});

test("motion tick: one frame shown by opacity, no loops; still: one image", () => {
  const v = view(moment(2, Date.now()), { motion: "tick" });
  draw(v);
  let frames = globalThis.__story.images.filter((x) => x.path.startsWith("mods/story/kit/builder/"));
  assert.ok(frames.every((f) => !call(f, "loop")));
  assert.equal(frames.filter((f) => call(f, "opacity")[1] === 1).length, 1);
  v.motion = "still";
  draw(v);
  frames = globalThis.__story.images.filter((x) => x.path.startsWith("mods/story/kit/builder/"));
  assert.equal(frames.length, 1);
});

test("clicking a row selects its part (its images pulse); clicking a part selects its row; again clears", () => {
  const v = view(moment(3, Date.now()));
  draw(v);
  const cx = fakeCx();
  globalThis.__story.clicks["story-row-house"](null, cx);
  assert.equal(v.selected, "house");
  assert.equal(cx.notified, 1);
  draw(v);
  const hot = kitImages().filter((img) => call(img, "loop"));
  assert.ok(hot.length > 0, "the part's images got the soft highlight");
  assert.ok(hot.every((img) => img.path.includes("/walls1-")), hot.map((i) => i.path).join());
  assert.equal(v.model.rows.find((r) => r.id === "house").selected, true);
  // a click on the facade selects the view component's row
  globalThis.__story.clicks["story-part-facade"](null, fakeCx());
  assert.equal(v.selected, "view");
  assert.equal(v.model.rows.find((r) => r.id === "view").selected, true);
  globalThis.__story.clicks["story-part-facade"](null, fakeCx());
  assert.equal(v.selected, null);
});

test("the empty state: the plot alone and the sentence, no rows, no builder", () => {
  const v = view({ blueprint: null, state: null });
  draw(v);
  assert.deepEqual(kitImages().map((x) => x.path), [`mods/story/kit/cottage/${KIT.sprites["plot-1"].file}`]);
  assert.equal(globalThis.__story.images.filter((x) => x.path.includes("/builder/")).length, 0);
  assert.equal(v.model.status, "The agent has not declared a blueprint yet.");
  assert.equal(Object.keys(globalThis.__story.clicks).filter((k) => k.startsWith("story-row-")).length, 0);
});

test("a draw never reads Herdr's agent list, a file, a process or JSON (the stubs throw if it does)", () => {
  for (const i of [0, 2, 5]) draw(view(moment(i, Date.now())));
  draw(view({ blueprint: null, state: null }));
  // the guard works: a draw that does read a file is caught by it
  const v = view(moment(2, Date.now()));
  const real = v.list;
  v.list = function (...a) { JSON.parse("{}"); return real.apply(this, a); };
  assert.throws(() => draw(v), /the draw failed: JSON\.parse called during a draw/);
});

test("a draw that throws shows the notice and is logged, never Herdr's banner; a slow draw is queued for the log, not written in the draw", () => {
  const v = view(moment(2, Date.now()));
  v.draw = () => { throw new Error("boom\nat x"); };
  reset({ shared: { "plan-review.view": "story" } });
  const el = v.render(fakeCx());
  assert.ok(el);
  assert.equal(v.fail, "boom");
  assert.ok(v.logQ.some((l) => l === "draw failed: boom"));
  assert.equal(globalThis.__story.execs, 0, "nothing written during the draw");
  v.flushLog();
  assert.equal(globalThis.__story.execs, 1, "written by the clock afterwards");
});

test("a render cut short is noticed by the clock, logged and drawn again", () => {
  const v = view(moment(2, Date.now()));
  v.drawing = Date.now() - 900;
  const cx = fakeCx();
  v.heal(cx);
  assert.equal(cx.notified, 1);
  assert.equal(v.drawing, 0);
  assert.equal(globalThis.__story.execs, 1);
});

test("timed draw of the finished house: p10 of 200 under 4 ms; the element count", () => {
  const v = view(moment(5, Date.now()));
  draw(v);
  const elements = globalThis.__story.elements;
  const ms = [];
  for (let i = 0; i < 200; i++) {
    globalThis.__story.images = [];
    globalThis.__story.elements = 0;
    const t0 = performance.now();
    v.render(fakeCx());
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  const median = ms[100];
  console.log(`# story draw: median ${median.toFixed(3)} ms, p95 ${ms[190].toFixed(3)} ms, max ${ms[199].toFixed(3)} ms, ${elements} elements, ${v.model.layers.length} layers, ${v.model.rows.length} rows`);
  assert.ok(ms[20] < 4, `p10 ${ms[20].toFixed(3)} ms (median ${median.toFixed(3)})`);
  assert.ok(elements < 120, `${elements} elements in one draw`);
});

// A build of a design with a build timeline (the forge): the plot, the faint blueprint, ONE frame, the builder over it.
const forgeAt = (i) => { const m = moment(i, Date.now()); return { ...m, blueprint: { ...m.blueprint, design: "forge" } }; };

test("a forge build draws its timeline: plot, blueprint, one frame, then the builder; a timed draw under 4 ms", () => {
  const v = view(forgeAt(2));
  draw(v);
  assert.equal(v.model.design, "forge");
  const all = globalThis.__story.images.map((x) => x.path);
  const tl = all.filter((p) => p.startsWith("mods/story/kit/designs/forge/build/"));
  assert.deepEqual(tl, v.model.layers.map((l) => l.file), "every layer once, in order");
  assert.ok(tl[0].endsWith("/f00.png") && tl[1].endsWith("/ghost.png") && /\/f\d\d\.png$/.test(tl[2]));
  assert.ok(!all.some((p) => p.startsWith("mods/story/kit/cottage/")), "no cottage part");
  const firstB = all.findIndex((p) => p.startsWith("mods/story/kit/builder/"));
  assert.ok(firstB > all.indexOf(tl[2]), "the builder over the frame");
  const ms = [];
  for (let i = 0; i < 200; i++) {
    globalThis.__story.images = [];
    globalThis.__story.elements = 0;
    const t0 = performance.now();
    v.render(fakeCx());
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  console.log(`# story forge draw: median ${ms[100].toFixed(3)} ms, p95 ${ms[190].toFixed(3)} ms, ${v.model.layers.length} layers`);
  assert.ok(ms[20] < 4, `p10 ${ms[20].toFixed(3)} ms (median ${ms[100].toFixed(3)})`);
  const done = view(forgeAt(5));
  draw(done);
  const fin = globalThis.__story.images.map((x) => x.path).filter((p) => p.includes("/forge/build/"));
  assert.ok(!fin.some((p) => p.endsWith("/ghost.png")), "finished: no blueprint");
});
