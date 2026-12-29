// BuildGame's villages in main.js, on the stand-in UI (stub-ui.mjs): villages and buildings drawn and clicked, the
// wheel zoom about the pointer, the drag, turning, culling, full screen, the shared camera, nothing read or parsed in
// a draw, and timed draws of 12 and 40 villages at every zoom.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-ui.mjs", import.meta.url);
const { reset, fakeCx } = await import("./stub-ui.mjs");
const { default: Story, CityTown, CityPan } = await import("../../home/mods/story/main.js");
const { moment } = await import("../../home/mods/story/demo.js");
const { ZOOMS, layerToWorld, buildingKey, villageKey } = await import("../../home/mods/story/citymodel.js");
const { NOW, fullCity, limits, state, world } = await import("./city-fixture.mjs");

const SIZE = { w: 1180, h: 700 };
const S = () => globalThis.__story;

// A cx that makes nested views the way Herdr's cx.new does (an entity the parent mounts), and records notifies.
function nestingCx() {
  const c = fakeCx();
  c.entities = [];
  c.notifiedEnts = [];
  c.new = (Cls, props) => { const view = new Cls(); view.init(props); const ent = { view, cls: Cls, release() { return true; }, set_props(p) { view.update(p); } }; c.entities.push(ent); return ent; };
  const plain = c.notify;
  c.notify = (ent) => { if (ent) c.notifiedEnts.push(ent); else plain(); };
  return c;
}

// A Build view showing the villages of `city`; nested views when cx can make them, else inline.
function cityView({ city = world(12), blueprints = [], states = {}, lim = limits(Date.now()), story = null, cx = fakeCx(), zoom = 2, props = {}, keep = false } = {}) {
  if (!keep) globalThis.__buildSync && Object.assign(globalThis.__buildSync, { seq: 0, cam: null, sel: null });
  reset({ shared: { "plan-review.view": "story", "usage-limits.state": lim }, focused: { tab: "tab1", terminal: "t1" }, props });
  const v = new Story();
  v.init({}, fakeCx());
  v.avail = { ...SIZE };
  if (story) v.data = story;
  v.cityData = { raw: {}, parsed: {}, city, blueprints, states };
  v.cityLoaded = true;
  v.camera = { ...v.camera, zoom, cx: null, cy: null };
  v.enterCity(cx, true);
  return v;
}

// One draw of everything shown (this view, and its nested views when it has them), with Herdr's lists, files,
// processes, the limit readings and JSON.parse made to throw.
function draw(v) {
  const s = S();
  Object.assign(s, { elements: 0, images: [], clicks: {}, tips: {}, guard: true });
  const shared = s.shared;
  s.shared = new Proxy(shared, { get(o, k) { if (k === "usage-limits.state") throw new Error("shared(usage-limits.state) read during a draw"); return o[k]; } });
  const parse = JSON.parse;
  JSON.parse = () => { throw new Error("JSON.parse called during a draw"); };
  const model = v.city, drawn = v.drawn;
  try {
    v.render(fakeCx());
    if (v.ents) { v.ents.pan.view.render(fakeCx()); v.ents.town.view.render(fakeCx()); }
  } finally { JSON.parse = parse; s.guard = false; s.shared = shared; }
  assert.equal(v.fail, null, `the draw failed: ${v.fail}`);
  assert.equal(v.city, model, "the model is not rebuilt in a draw");
  assert.equal(v.drawn, drawn, "nothing is culled in a draw");
  return Object.keys(s.clicks);
}
const click = (id, cx = fakeCx()) => { assert.ok(S().clicks[id], `no ${id} to click`); S().clicks[id](null, cx); return cx; };
const buildingImages = () => S().images.filter((i) => /\/kit\/city\/t\d-/.test(i.path) && !i.path.includes("scaffold"));
// the world point at the middle of the view
const mid = (v) => ({ x: v.camera.cx, y: v.camera.cy });

test("every village the view reaches is drawn: its ground, its buildings, its click area and its name", () => {
  const v = cityView({ city: world(4, 3), zoom: 1 }); // 0.25: far out, the whole land in view
  const ids = draw(v);
  assert.equal(v.drawn.villages.length, 4);
  assert.equal(S().images.filter((i) => i.path.includes("/plan-")).length, 4);
  assert.equal(buildingImages().length, 16);
  assert.equal(ids.filter((k) => k.startsWith("vil-name-")).length, 4);
  assert.equal(ids.filter((k) => k.startsWith("vil-/")).length, 4);
  assert.equal(ids.filter((k) => k.startsWith("bld-")).length, 0, "far out: no building names");
  assert.equal(ids.filter((k) => k.startsWith("city-row-")).length, 4);
  // close up: every building of the villages in reach has its click area and name
  const n = cityView({ city: world(4, 3), zoom: 3 });
  const nids = draw(n);
  const want = n.drawn.villages.length * 4;
  assert.equal(nids.filter((k) => k.startsWith("bld-")).length, want);
  assert.ok(want >= 4);
});

test("a village off screen is not drawn; it comes into the drawn list when the view reaches it", () => {
  const v = cityView({ city: world(40, 2), zoom: 3 });
  draw(v);
  const total = v.city.count;
  assert.ok(v.drawn.villages.length < total, `${v.drawn.villages.length} of ${total} drawn`);
  const far = v.city.villages.find((x) => !v.drawn.villages.includes(x));
  // fly there through the list
  click(`city-row-${far.id}`);
  draw(v);
  assert.ok(v.drawn.villages.some((x) => x.id === far.id), "selected and flown to: drawn");
});

test("a village's ground, its name or its list row open its card and fly to it", () => {
  const v = cityView({ city: world(12), zoom: 1 });
  draw(v);
  click("vil-/home/u/p/vil-5");
  assert.equal(v.citySel, villageKey("/home/u/p/vil-5"));
  assert.equal(v.city.card.title, "vil-5");
  const f = v.city.focusOf[villageKey("/home/u/p/vil-5")];
  assert.deepEqual([Math.round(v.focus.x), Math.round(v.focus.y)], [f.x + 160, f.y], "the village in the middle of what the card leaves free");
  let ids = draw(v);
  assert.ok(ids.includes("city-card-close"));
  click("city-card-close");
  assert.equal(v.citySel, null);
  draw(v);
  click("vil-name-/home/u/p/vil-2");
  assert.equal(v.city.card.title, "vil-2");
  draw(v);
  click("city-row-/home/u/p/vil-7");
  assert.equal(v.city.card.title, "vil-7");
  ids = draw(v);
  assert.ok(ids.includes("city-card-close"));
});

test("a building's click opens the building's card, not its village's (whichever of the two handlers runs first)", () => {
  const v = cityView({ city: world(2, 3), zoom: 3 });
  draw(v);
  const bid = "/home/u/p/vil-0#b1";
  // building first, then the ground under it in the same press
  click(`bld-${bid}`);
  click("vil-/home/u/p/vil-0");
  assert.equal(v.citySel, buildingKey(bid));
  assert.equal(v.city.card.kind, "building");
  assert.equal(v.city.card.title, "build 1 of vil-0");
  // ground first, then the building
  v.pickedAt = 0;
  draw(v);
  click("vil-/home/u/p/vil-0");
  click(`bld-${bid}`);
  assert.equal(v.citySel, buildingKey(bid));
  const ids = draw(v);
  assert.ok(ids.includes("city-card-village"));
  assert.ok(!ids.includes("city-card-build"), "not this terminal's build");
  v.pickedAt = 0;
  click("city-card-village");
  assert.equal(v.city.card.kind, "village");
});

test("the card of this terminal's build offers Open its build, which goes back to the single build", () => {
  const c = world(2, 2);
  c.villages[1].buildings[2] = { ...c.villages[1].buildings[2], terminal: "t1", finished: false };
  const v = cityView({ city: c, zoom: 3, states: { t1: { ...state("t1", 0), at: Date.now() - 60000 } } });
  v.key = "t1";
  v.rebuildCity();
  draw(v);
  v.selectBuilding(buildingKey(c.villages[1].buildings[2].id), fakeCx());
  const ids = draw(v);
  assert.ok(ids.includes("city-card-build"));
  click("city-card-build");
  assert.equal(v.mode, "story");
});

test("the wheel: one notch is one step, up then down returns to the same zoom and centre, about the pointer", () => {
  const v = cityView({ city: world(12), zoom: 2 });
  draw(v);
  const z0 = v.camera.zoom, c0 = mid(v);
  const vp = v.viewport();
  const at = { x: vp.w / 2 + 180, y: vp.h / 2 - 90 };
  const under0 = layerToWorld(v.city, { x: v.focus.x + 180, y: v.focus.y - 90 });
  v.wheel({ delta: { x: 0, y: 40 }, delta_lines: { x: 0, y: 1 }, local_position: at }, fakeCx());
  assert.equal(v.camera.zoom, z0 + 1, "one notch, one step");
  const under1 = layerToWorld(v.city, { x: v.focus.x + 180, y: v.focus.y - 90 });
  assert.ok(Math.abs(under1.x - under0.x) < 1e-6 && Math.abs(under1.y - under0.y) < 1e-6, "the point under the pointer stays under it");
  v.wheel({ delta: { x: 0, y: -40 }, delta_lines: { x: 0, y: -1 }, local_position: at }, fakeCx());
  assert.equal(v.camera.zoom, z0);
  assert.ok(Math.abs(v.camera.cx - c0.x) < 1e-6 && Math.abs(v.camera.cy - c0.y) < 1e-6, "the same centre");
  // a trackpad's small deltas add up: 4 x 20 px is no step, 6 x 20 px is one, never one per event
  const w = cityView({ city: world(12), zoom: 2 });
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => t;
  try {
    for (let i = 0; i < 4; i++) { t += 16; w.wheel({ delta: { x: 0, y: 20 }, local_position: at }, fakeCx()); }
    assert.equal(w.camera.zoom, 2, "80 px: no step yet");
    for (let i = 0; i < 2; i++) { t += 16; w.wheel({ delta: { x: 0, y: 20 }, local_position: at }, fakeCx()); }
    assert.equal(w.camera.zoom, 3, "100 px: one step");
    t += 1000; // a new gesture
    for (let i = 0; i < 4; i++) { t += 16; w.wheel({ delta: { x: 0, y: -20 }, local_position: at }, fakeCx()); }
    assert.equal(w.camera.zoom, 3, "the old gesture's rest does not count");
  } finally { Date.now = realNow; }
  // clamped at both ends
  for (let i = 0; i < 9; i++) v.wheel({ delta: { x: 0, y: 1 }, delta_lines: { x: 0, y: 1 } }, fakeCx());
  assert.equal(v.camera.zoom, 4);
  for (let i = 0; i < 9; i++) v.wheel({ delta: { x: 0, y: -1 }, delta_lines: { x: 0, y: -1 } }, fakeCx());
  assert.equal(v.camera.zoom, 0);
});

test("the zoom buttons do the same steps about the middle", () => {
  const v = cityView({ city: world(12), zoom: 2 });
  draw(v);
  const c0 = mid(v);
  click("city-zoom-in");
  assert.equal(v.city.f, 1);
  assert.ok(Math.abs(v.camera.cx - c0.x) < 1e-6 && Math.abs(v.camera.cy - c0.y) < 1e-6, "the middle stays put");
  draw(v);
  click("city-zoom-out");
  click("city-zoom-out");
  assert.equal(v.city.f, 0.25);
});

test("turn left then right: the same side, the same world point in the middle", () => {
  const v = cityView();
  draw(v);
  const side = v.camera.side, c0 = mid(v);
  click("city-turn-left");
  assert.notEqual(v.camera.side, side);
  assert.ok(Math.abs(v.camera.cx - c0.x) < 1e-6, "the middle is the same place on the land");
  draw(v);
  click("city-turn-right");
  assert.equal(v.camera.side, side);
  assert.equal(v.city.side, side);
});

test("dragging: with nested views a move redraws only the pan view, the land is neither rebuilt nor redrawn", () => {
  const cx = nestingCx();
  const v = cityView({ cx });
  assert.ok(v.ents, "nested views made");
  assert.equal(cx.entities.map((e) => e.cls).join(), [CityTown, CityPan].join());
  draw(v);
  const model = v.city, drawn = v.drawn;
  const hcx = nestingCx();
  const f0 = { ...v.focus };
  v.dragStart({ position: { x: 500, y: 300 } }, hcx);
  v.dragMove({ position: { x: 502, y: 301 } }, hcx); // under DRAG_PX: nothing moves
  assert.deepEqual(v.focus, f0);
  for (let i = 1; i <= 60; i++) v.dragMove({ position: { x: 500 + i * 3, y: 300 + i } }, hcx);
  assert.equal(hcx.notified, 0, "this view is not redrawn while dragging");
  assert.ok(hcx.notifiedEnts.every((e) => e === v.ents.pan), "only the pan view");
  assert.equal(hcx.notifiedEnts.length, 59);
  assert.equal(v.city, model, "the scene is not rebuilt");
  assert.equal(v.drawn, drawn, "the drawn list is kept while the view stays inside it");
  assert.deepEqual(v.focus, { x: f0.x - 180, y: f0.y - 60 });
  v.dragEnd({ position: { x: 680, y: 360 } }, hcx);
  assert.equal(v.drag, null);
  // a click right at the end of a drag is the end of the drag
  S().clicks["vil-/home/u/p/vil-0"](null, hcx);
  assert.equal(v.citySel, null);
  // the drag end stores the camera
  assert.ok(Math.abs(JSON.parse(globalThis.__buildSync.cam).cx - v.camera.cx) < 1e-6);
});

test("dragging inline (no nested views): redraws are throttled to one per 33 ms", () => {
  const v = cityView();
  assert.equal(v.ents ?? null, null);
  draw(v);
  const cx = fakeCx();
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => t;
  try {
    v.dragStart({ position: { x: 0, y: 0 } }, cx);
    for (let i = 1; i <= 100; i++) { t += 10; v.dragMove({ position: { x: i * 2, y: 0 } }, cx); }
  } finally { Date.now = realNow; }
  assert.ok(cx.notified >= 25 && cx.notified <= 31, `${cx.notified} redraws in one second`);
});

test("build-fullscreen asks for the overlay; the full copy draws BuildGame, its close button and Esc close it", () => {
  const v = cityView();
  const ids = draw(v);
  assert.ok(ids.includes("build-fullscreen"));
  click("build-fullscreen");
  assert.deepEqual(S().overlays, [{ mod: "story", kind: "dialog", width: 1, height: 1 }]);
  // the copy Herdr opens: props().overlay is its id
  const f = cityView({ props: { overlay: "ov-7" }, keep: true });
  assert.equal(f.full, true);
  assert.equal(f.mode, "city");
  const fids = draw(f);
  assert.ok(fids.includes("build-fullscreen-close") && !fids.includes("build-fullscreen"));
  click("build-fullscreen-close");
  assert.deepEqual(S().closed, ["ov-7"]);
  f.onKey({ key: "escape", keystroke: "escape" }, fakeCx());
  assert.deepEqual(S().closed, ["ov-7", "ov-7"]);
  f.onKey({ key: "a", keystroke: "a" }, fakeCx());
  assert.equal(S().closed.length, 2, "other keys do nothing");
  // the full copy can switch to the single build and back
  click("city-back");
  assert.equal(f.mode, "story");
  const sids = draw(f);
  assert.ok(sids.includes("city-open") && sids.includes("build-fullscreen-close"));
});

test("the camera and the selection are shared: what the full screen does, the tab takes over on its clock", () => {
  const tab = cityView({ zoom: 2 });
  draw(tab);
  const full = cityView({ props: { overlay: "ov-1" }, keep: true, zoom: 2 });
  // the full-screen copy started where the tab was
  assert.ok(Math.abs(full.camera.cx - tab.camera.cx) < 1e-6 && full.camera.zoom === tab.camera.zoom);
  full.zoomBy(1, fakeCx());
  full.selectVillage(villageKey("/home/u/p/vil-3"), fakeCx());
  assert.equal(tab.syncShared(fakeCx()), true);
  assert.equal(tab.camera.zoom, full.camera.zoom);
  assert.ok(Math.abs(tab.camera.cx - full.camera.cx) < 1e-6 && Math.abs(tab.camera.cy - full.camera.cy) < 1e-6);
  assert.equal(tab.citySel, villageKey("/home/u/p/vil-3"));
  assert.equal(tab.syncShared(fakeCx()), false, "nothing new: nothing done");
});

test("names: Villages, Back to the build, Build; no 'Story' or 'City' a person reads", () => {
  reset({ shared: { "plan-review.view": "story" }, focused: { tab: "tab1", terminal: "t1" } });
  const v = new Story();
  v.init({}, fakeCx());
  v.mode = "story";
  v.avail = { ...SIZE };
  v.data = moment(5, Date.now());
  v.rebuild(Date.now());
  draw(v);
  assert.equal(S().tips["city-open"], "Zoom out to the villages: a village per project, its builds as buildings");
  const c = cityView();
  draw(c);
  const tips = Object.values(S().tips).join("\n");
  assert.ok(!/\bStory\b|\bCity\b/.test(tips), tips);
  assert.equal(c.failed(new Error("x")) && c.fail, "x");
});

test("nothing is read or parsed in a draw (the stubs throw), and the guard catches a draw that does", () => {
  draw(cityView());
  draw(cityView({ city: null }));
  draw(cityView({ cx: nestingCx() }));
  draw(cityView({ city: fullCity() })); // version 1
  const v = cityView();
  const real = v.townElement;
  v.townElement = function (...a) { JSON.parse("{}"); return real.apply(this, a); };
  assert.throws(() => draw(v), /the draw failed: JSON\.parse called during a draw/);
  const w = cityView();
  const realList = w.cityList;
  w.cityList = function (...a) { this.readLimits(Date.now() + 120000); return realList.apply(this, a); };
  assert.throws(() => draw(w), /shared\(usage-limits\.state\) read during a draw/);
});

test("the limit readings are read on the clock: a new reading rebuilds the woods, an unchanged one does nothing", () => {
  const v = cityView();
  const m = v.city;
  v.cityTick(fakeCx(), Date.now());
  assert.equal(v.city, m);
  S().shared["usage-limits.state"] = limits(Date.now(), { status: "error" });
  v.cityTick(fakeCx(), Date.now());
  assert.notEqual(v.city, m);
  assert.ok(v.city.corner.every((l) => l.endsWith("no reading")));
});

// ---- timed draws -------------------------------------------------------------------------------------------------
function timed(v, label) {
  draw(v);
  const elements = S().elements;
  const ms = [];
  for (let i = 0; i < 200; i++) {
    S().images = [];
    S().elements = 0;
    const t0 = performance.now();
    v.render(fakeCx());
    if (v.ents) { v.ents.pan.view.render(fakeCx()); v.ents.town.view.render(fakeCx()); }
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  console.log(`# villages draw, ${label}: median ${ms[100].toFixed(3)} ms, p95 ${ms[190].toFixed(3)} ms, ${elements} elements (${v.drawn.images.length} images, ${v.drawn.villages.length} of ${v.city.count} villages drawn)`);
  return { median: ms[100], p10: ms[20], elements };
}

for (const n of [12, 40]) {
  test(`timed draws of ${n} villages (4 builds each, one in work, the card open) at every zoom: p10 of 200 under 4 ms`, () => {
    const c = world(n, 4);
    c.villages[0].buildings[2] = { ...c.villages[0].buildings[2], finished: false, terminal: "t1" };
    for (let z = 0; z < ZOOMS.length; z++) {
      const v = cityView({ city: c, zoom: z, states: { t1: { ...state("t1", 0), at: Date.now() - 60000 } } });
      v.citySel = villageKey("/home/u/p/vil-0");
      v.rebuildCity();
      const r = timed(v, `${n} villages at zoom ${ZOOMS[z]}`);
      if (n === 40 && (ZOOMS[z] === 0.125 || ZOOMS[z] === 1)) assert.ok(r.p10 < 4, `p10 ${r.p10.toFixed(3)} ms (median ${r.median.toFixed(3)})`);
      assert.ok(r.p10 < 4, `${n} at ${ZOOMS[z]}: p10 ${r.p10.toFixed(3)} ms (median ${r.median.toFixed(3)})`);
      // far out the forest is a few trees a patch: a draw stays under 400 images even for 40 villages
      if (ZOOMS[z] <= 0.25) assert.ok(v.drawn.images.length < 400, `${n} at ${ZOOMS[z]}: ${v.drawn.images.length} images in a draw`);
    }
  });
}

test("with nested views a drag step draws one element", () => {
  const n = cityView({ city: world(40, 4), cx: nestingCx() });
  draw(n);
  S().elements = 0;
  n.ents.pan.view.render(fakeCx());
  assert.equal(S().elements, 1);
});

// ---- the 3D page: the woods snapshot and the "3D" button ----
const woodsWrites = () => (S().writes ?? []).filter((w) => w.path.endsWith("/woods-data.js"));
const openingCx = () => { const c = fakeCx(); c.opened = []; c.open_url = (u) => c.opened.push(u); return c; };

test("the woods snapshot is written once when the woods change, not on an unchanged redraw, never in a draw", async () => {
  const v = cityView();
  S().writes = [];
  v.cityTick(fakeCx(), Date.now());
  await v.woodsOut.busy;
  assert.equal(woodsWrites().length, 1);
  const o = JSON.parse(woodsWrites()[0].text.slice("window.STORY_WOODS = ".length, -2));
  assert.deepEqual(o.woods, v.limits.list);
  draw(v);
  v.cityTick(fakeCx(), Date.now() + 5000);
  await v.woodsOut.busy;
  assert.equal(woodsWrites().length, 1, "unchanged woods are not written again");
  v.cityTick(fakeCx(), Date.now() + 61000);
  await v.woodsOut.busy;
  assert.equal(woodsWrites().length, 2, "60 seconds without a write writes one");
});

test("city-3d is drawn when the page is there and opens file:// after writing the woods; absent: not drawn", async () => {
  const v = cityView();
  draw(v);
  assert.ok(!S().clicks["city-3d"]);
  S().execCode = 1;
  await v.checkPage();
  assert.ok(!draw(v).includes("city-3d"));
  S().execCode = 0;
  await v.checkPage();
  assert.ok(draw(v).includes("city-3d"));
  assert.equal(S().tips["city-3d"], "Open BuildGame in 3D in your browser: free 360 view");
  const cx = openingCx();
  S().writes = [];
  S().clicks["city-3d"](null, cx);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(woodsWrites().length, 1);
  assert.deepEqual(cx.opened, ["file:///tmp/story-stub-home/mods/story/viewer/index.html"]);
});

void NOW;
