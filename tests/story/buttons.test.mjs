// The Story view's buttons: the empty state's demo button, the corner's Demo / Stop demo / Draw count.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-ui.mjs", import.meta.url);
const { reset, fakeCx } = await import("./stub-ui.mjs");
const { default: Story } = await import("../../home/mods/story/main.js");

function view() {
  reset({ shared: { "plan-review.view": "story" }, focused: { tab: "tab1", terminal: "t1" } });
  const v = new Story();
  v.init({}, fakeCx());
  v.avail = { w: 1180, h: 700 };
  v.rebuild(Date.now());
  return v;
}
function draw(v) {
  Object.assign(globalThis.__story, { elements: 0, images: [], clicks: {}, tips: {} });
  v.render(fakeCx());
  assert.equal(v.fail, null);
  return Object.keys(globalThis.__story.clicks);
}
const click = (id) => globalThis.__story.clicks[id](null, fakeCx());

test("empty state: the demo button starts the demo; the next draw has Stop demo and no Demo", () => {
  const v = view();
  let ids = draw(v);
  assert.ok(ids.includes("story-demo-empty") && ids.includes("story-demo-start") && ids.includes("story-debug-toggle"));
  assert.ok(!ids.includes("story-demo-stop"));
  assert.equal(globalThis.__story.tips["story-demo-start"], "Play six moments of a build");
  assert.equal(globalThis.__story.tips["story-debug-toggle"], "Show how often this view redraws");
  click("story-demo-empty");
  assert.ok(v.demo, "the demo runs");
  ids = draw(v);
  assert.ok(ids.includes("story-demo-stop") && !ids.includes("story-demo-start") && !ids.includes("story-demo-empty"));
  assert.match(v.model.status, /^Demo, 1 of 6, /);
});

test("Stop demo ends the demo and returns to the real (empty) state", () => {
  const v = view();
  draw(v); click("story-demo-start");
  assert.ok(v.demo);
  draw(v); click("story-demo-stop");
  assert.equal(v.demo, null);
  assert.equal(v.model.empty, true);
  const ids = draw(v);
  assert.ok(ids.includes("story-demo-start") && !ids.includes("story-demo-stop"));
});

test("Draw count toggles the debug line on and off", () => {
  const v = view();
  draw(v); click("story-debug-toggle");
  assert.equal(v.debug, true);
  draw(v);
  const withDebug = globalThis.__story.elements;
  click("story-debug-toggle");
  assert.equal(v.debug, false);
  draw(v);
  assert.equal(withDebug, globalThis.__story.elements + 1, "the debug line is one more element");
});
