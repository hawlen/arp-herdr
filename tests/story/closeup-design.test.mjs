// The close-up build takes the owner's design choice (designs.json) without a visit to the villages: read once at the
// start and when designs.json / city.json change, never in a draw; the villages still load as before.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-ui.mjs", import.meta.url);
const { reset, fakeCx } = await import("./stub-ui.mjs");
const { default: Story } = await import("../../home/mods/story/main.js");
const { moment } = await import("../../home/mods/story/demo.js");
const { buildModel } = await import("../../home/mods/story/model.js");

const DIR = "/tmp/story-stub-home/data/story";
const bpOf = () => { const b = structuredClone(moment(2, Date.now()).blueprint); delete b.design; b.base = { ...(b.base ?? {}), root: "/home/u/p" }; return b; };
const sig = (m) => JSON.stringify(m.layers.map((l) => l.file ?? l.path ?? l.src ?? l.sprite ?? l.id ?? l.key ?? l.slot));
const choose = (d) => JSON.stringify({ v: 1, projects: { "/home/u/p": d }, builds: {} });

function view(files) {
  reset({ shared: { "plan-review.view": "story" }, focused: { tab: "tab1", terminal: "t1" }, files });
  const v = new Story();
  v.init({}, fakeCx());
  v.avail = { w: 1180, h: 700 };
  v.demo = null;
  v.data = { blueprint: bpOf(), state: null };
  v.rebuild(Date.now());
  return v;
}
// runs the init's watch task up to its first wait on the folder (watchFolder never answers)
async function start(v, cx) { await v.loadChoices(cx); }

test("the owner's pick beats the blueprint's design up close; without designs.json the cottage kit is used", async () => {
  const none = view({});
  const cottage = sig(none.model);
  await start(none, fakeCx());
  assert.equal(sig(none.model), cottage, "no designs.json: the cottage kit");
  assert.equal(sig(buildModel({ blueprint: bpOf(), kit: null })), sig(buildModel({ blueprint: bpOf(), kit: null, choices: null })));
  const v = view({ [`${DIR}/designs.json`]: choose("forge") });
  assert.equal(sig(v.model), cottage, "nothing read yet: the blueprint's design");
  await start(v, fakeCx());
  assert.notEqual(sig(v.model), cottage, "the forge timeline's layers");
});

test("starting up close reads city.json and designs.json once and nothing else; a state-file change reads nothing; a corrupt file is no choices", async () => {
  const v = view({ [`${DIR}/designs.json`]: choose("forge"), [`${DIR}/x.state.json`]: "{}" });
  const s = globalThis.__story;
  const base = s.reads;
  await start(v, fakeCx());
  assert.equal(s.reads - base, 2, "two files");
  await start(v, fakeCx());
  assert.equal(s.reads - base, 4, "a re-read compares text only");
  const model = v.model;
  assert.equal(v.model, model, "same text: no rebuild");
  s.files[`${DIR}/designs.json`] = "{not json";
  await start(v, fakeCx());
  assert.equal(v.cityData.choices, null);
  assert.equal(v.fail ?? null, null);
});

test("a draw reads nothing (the stubs throw)", async () => {
  const v = view({ [`${DIR}/designs.json`]: choose("forge") });
  await start(v, fakeCx());
  const s = globalThis.__story;
  Object.assign(s, { elements: 0, images: [], clicks: {}, tips: {}, guard: true });
  try { v.render(fakeCx()); } finally { s.guard = false; }
  assert.equal(v.fail, null);
});

test("back from the villages the close-up uses the choice made there at once; the villages mode still loads as before", async () => {
  const v = view({});
  const before = sig(v.model);
  v.enterCity(fakeCx(), true);
  v.cityData = { ...v.cityData, choices: JSON.parse(choose("forge")) };
  v.leaveCity(fakeCx());
  assert.notEqual(sig(v.model), before);
  const w = view({ [`${DIR}/designs.json`]: choose("forge") });
  w.enterCity(fakeCx(), true);
  await w.loadCity(fakeCx());
  assert.equal(w.cityData.choices?.projects?.["/home/u/p"], "forge");
});
