// The design picker in main.js, on the stand-in UI (stub-ui.mjs): "Change" on a card opens it in place of the card, a
// tile saves the choice into data/story/designs.json (read-modify-write, once, outside any draw) and the next draw shows
// the chosen design, "Use the project's design" drops only that build's choice, and nothing is read, written or parsed
// in a draw. Plus a timed draw of a village with the picker open.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-ui.mjs", import.meta.url);
const { reset, fakeCx } = await import("./stub-ui.mjs");
const { default: Story } = await import("../../home/mods/story/main.js");
const { default: DESIGNS } = await import("../../home/mods/story/kit/designs/index.js");
const { buildingKey, villageKey } = await import("../../home/mods/story/citymodel.js");
const { world, limits } = await import("./city-fixture.mjs");

const S = () => globalThis.__story;
const FILE = "/tmp/story-stub-home/data/story/designs.json";
const V0 = "/home/u/p/vil-0";
// a design of the kit other than the cottage (export_kit.mjs put the rendered ones into the staged mod)
const OTHER = Object.keys(DESIGNS).find((n) => n !== "cottage");

function cityView({ city = world(2, 4), zoom = 3 } = {}) {
  globalThis.__buildSync && Object.assign(globalThis.__buildSync, { seq: 0, cam: null, sel: null });
  reset({ shared: { "plan-review.view": "story", "usage-limits.state": limits(Date.now()) }, focused: { tab: "tab1", terminal: "t1" } });
  const v = new Story();
  v.init({}, fakeCx());
  v.avail = { w: 1180, h: 700 };
  v.cityData = { raw: {}, parsed: {}, city, blueprints: [], states: {} };
  v.cityLoaded = true;
  v.camera = { ...v.camera, zoom, cx: null, cy: null };
  v.enterCity(fakeCx(), true);
  return v;
}

// One draw with Herdr's lists, files and processes, the writes and JSON.parse made to throw.
function draw(v) {
  const s = S();
  Object.assign(s, { elements: 0, images: [], clicks: {}, tips: {}, guard: true });
  const writes = (s.writes ?? []).length, reads = s.reads;
  const parse = JSON.parse;
  JSON.parse = () => { throw new Error("JSON.parse called during a draw"); };
  const model = v.city;
  try { v.render(fakeCx()); } finally { JSON.parse = parse; s.guard = false; }
  assert.equal(v.fail, null, `the draw failed: ${v.fail}`);
  assert.equal(v.city, model, "the model is not rebuilt in a draw");
  assert.equal((s.writes ?? []).length, writes, "nothing written in a draw");
  assert.equal(s.reads, reads, "nothing read in a draw");
  return Object.keys(s.clicks);
}
const click = (id, cx = fakeCx()) => { assert.ok(S().clicks[id], `no ${id} to click`); S().clicks[id](null, cx); return cx; };
const imagesOf = (re) => S().images.filter((i) => re.test(i.path));

test("the kit holds at least one design besides the cottage (run tools/story-art/export_kit.mjs)", () => {
  assert.ok(OTHER, `designs in the staged kit: ${Object.keys(DESIGNS).join(", ")}`);
});

test("Change opens the picker in place of a build's card; a tile saves the choice once and the next draw shows it", async () => {
  const v = cityView();
  const b = `${V0}#b2`; // tier 3
  v.citySel = buildingKey(b);
  v.rebuildCity();
  let ids = draw(v);
  assert.ok(ids.includes("design-change"));
  assert.ok(!ids.some((k) => k.startsWith("design-pick-")));
  const side = v.city.side;
  const before = imagesOf(new RegExp(`/kit/designs/${OTHER}/t3-${side}\\.png$`)).length;
  click("design-change");
  ids = draw(v);
  assert.ok(!ids.includes("city-card-close"), "the picker stands in place of the card");
  assert.deepEqual(ids.filter((k) => k.startsWith("design-pick-")).sort(), Object.keys(DESIGNS).map((n) => `design-pick-${n}`).sort());
  assert.ok(ids.includes("design-back"));
  assert.ok(!ids.includes("design-inherit"), "no choice of its own yet: nothing to drop");
  const tiles = imagesOf(/t3-s\.png$/);
  assert.equal(tiles.length, Object.keys(DESIGNS).length, "one picture per design: tier 3, side s");
  for (const im of tiles) {
    const w = im.calls.find((c) => c[0] === "w")[1], h = im.calls.find((c) => c[0] === "h")[1];
    assert.ok(w <= 136 && h <= 112, `${im.path}: ${w} x ${h}`);
  }
  // the file as it is: other choices that must survive
  const cur = JSON.stringify({ v: 1, projects: { "/else/where": "cottage" }, builds: { "other#b": OTHER } });
  S().files = { [FILE]: cur };
  S().writes = [];
  click(`design-pick-${OTHER}`);
  await v.choiceQ;
  assert.equal(S().writes.length, 1, "written once");
  assert.deepEqual(S().writes[0], { path: FILE, text: `${JSON.stringify({ v: 1, projects: { "/else/where": "cottage" }, builds: { "other#b": OTHER, [b]: OTHER } }, null, 1)}\n`, expected: cur });
  ids = draw(v);
  assert.ok(ids.includes("design-change"), "back on the card");
  assert.ok(!ids.some((k) => k.startsWith("design-pick-")));
  assert.equal(imagesOf(new RegExp(`/kit/designs/${OTHER}/t3-${side}\\.png$`)).length, before + 1, "the scene shows the chosen design at once");
  assert.equal(v.city.card.rows.find((r) => r.label === "Design").value, DESIGNS[OTHER].label);
});

test("Use the project's design removes only that build's choice; Back changes nothing", async () => {
  const v = cityView();
  const b = `${V0}#b1`;
  const cur = JSON.stringify({ v: 1, projects: { [V0]: "cottage" }, builds: { [b]: OTHER, [`${V0}#b0`]: OTHER } });
  v.cityData = { ...v.cityData, choices: JSON.parse(cur) };
  v.citySel = buildingKey(b);
  v.rebuildCity();
  draw(v);
  click("design-change");
  let ids = draw(v);
  S().writes = [];
  click("design-back");
  ids = draw(v);
  assert.ok(ids.includes("design-change") && !ids.includes("design-inherit"));
  assert.equal(S().writes.length, 0);
  click("design-change");
  ids = draw(v);
  assert.ok(ids.includes("design-inherit"));
  S().files = { [FILE]: cur };
  click("design-inherit");
  await v.choiceQ;
  assert.equal(S().writes.length, 1);
  assert.deepEqual(JSON.parse(S().writes[0].text), { v: 1, projects: { [V0]: "cottage" }, builds: { [`${V0}#b0`]: OTHER } });
  draw(v);
  assert.equal(v.city.card.rows.find((r) => r.label === "Design").value, "Cottage (from the project)");
});

test("a village's Change sets the project's design: its hall and every build without a choice of its own follow", async () => {
  const v = cityView();
  v.cityData = { ...v.cityData, choices: { v: 1, projects: {}, builds: { [`${V0}#b0`]: "cottage" } } };
  v.citySel = villageKey(V0);
  v.rebuildCity();
  draw(v);
  click("design-change");
  draw(v);
  S().files = {};
  S().writes = [];
  click(`design-pick-${OTHER}`);
  await v.choiceQ;
  assert.deepEqual(S().writes.map((w) => [w.path, JSON.parse(w.text), w.expected]), [[FILE, { v: 1, projects: { [V0]: OTHER }, builds: {} }, null]], "no file yet: created");
  const of = (id) => v.city.images.find((im) => im.building === id && im.kind === "finished").file;
  assert.match(of(`${V0}#hall`), new RegExp(`/kit/designs/${OTHER}/`));
  assert.match(of(`${V0}#b1`), new RegExp(`/kit/designs/${OTHER}/`));
  assert.match(of(`${V0}#b0`), /\/kit\/city\//, "its own choice stands");
  assert.match(of("/home/u/p/vil-1#hall"), /\/kit\/city\//, "another village is not touched");
  v.citySel = buildingKey(`${V0}#b1`);
  v.rebuildCity();
  assert.equal(v.city.card.rows.find((r) => r.label === "Design").value, `${DESIGNS[OTHER].label} (from the project)`);
});

test("a stale designs.json (changed between the read and the write) is read again; the other writer's choice is kept", async () => {
  const v = cityView();
  v.citySel = buildingKey(`${V0}#b0`);
  v.rebuildCity();
  draw(v);
  click("design-change");
  draw(v);
  // the first read finds no file; before the write lands another copy of the view writes one, so Herdr rejects the
  // write (stale snapshot); the second read sees it
  const later = JSON.stringify({ v: 1, projects: { "/x": OTHER }, builds: {} });
  let n = 0;
  S().files = new Proxy({}, { get: (_o, k) => (k === FILE ? (n++ === 0 ? null : later) : undefined) });
  const writes = (S().writes = []);
  let first = true;
  writes.push = (w) => { Array.prototype.push.call(writes, w); if (first) { first = false; throw new Error("stale snapshot"); } return writes.length; };
  click(`design-pick-${OTHER}`);
  await v.choiceQ;
  assert.equal(writes.length, 2, "one stale try, then one write");
  assert.equal(writes[0].expected, null);
  assert.deepEqual(JSON.parse(writes[1].text), { v: 1, projects: { "/x": OTHER }, builds: { [`${V0}#b0`]: OTHER } });
  assert.equal(writes[1].expected, later);
});

test("timed draw of a village with the picker open: p10 of 200 under 4 ms", () => {
  const v = cityView({ city: world(12, 4), zoom: 3 });
  v.citySel = villageKey(V0);
  v.rebuildCity();
  draw(v);
  click("design-change");
  draw(v);
  const elements = S().elements;
  const ms = [];
  for (let i = 0; i < 200; i++) {
    S().images = [];
    S().elements = 0;
    const t0 = performance.now();
    v.render(fakeCx());
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  console.log(`# villages draw with the design picker open (${Object.keys(DESIGNS).length} designs, factor ${v.picker.factor}): median ${ms[100].toFixed(3)} ms, p95 ${ms[190].toFixed(3)} ms, ${elements} elements`);
  assert.ok(ms[20] < 4, `p10 ${ms[20].toFixed(3)} ms (median ${ms[100].toFixed(3)})`);
});
