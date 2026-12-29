// The Story segment of the view bar: logic (hasStory, viewFor, shownView) and the drawn segment order.
import { register } from "node:module";
register("./stub-loader.mjs", import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";

const L = await import("../../home/mods/viewbar/logic.js");
const stack = (...ids) => ({ id: "root", children: [{ id: L.STACK, active: "main", children: ids.map((id) => ({ id })) }] });
const ALL = stack("main", "plan", "story", "documents", "artifacts");

test("hasStory: the stack has a story child, or not", () => {
  assert.equal(L.hasStory(stack("main", "plan", "story")), true);
  assert.equal(L.hasStory(stack("main", "plan", "documents")), false);
  assert.equal(L.hasStory(null), false);
});

test("viewFor story: flips to story, again goes back, null without the block", () => {
  assert.equal(L.viewFor("story", { story: true, view: "main" }), "story");
  assert.equal(L.viewFor("story", { story: true, view: "story" }), "main");
  assert.equal(L.viewFor("story", { story: false, view: "main" }), null);
  assert.equal(L.viewFor("close", { story: true, view: "story" }), "main");
  assert.equal(L.viewFor("agent", { story: true }), "main");
});

test("shownView: story counts only while the stack has it", () => {
  assert.equal(L.shownView(ALL, "story"), "story");
  assert.equal(L.shownView(stack("main", "plan"), "story"), "main");
  const t = stack("main", "story"); t.children[0].active = "story";
  assert.equal(L.shownView(t, null), "story");
});

const draw = async (tree, view) => {
  const S = (globalThis.__stub ??= { execs: [] });
  S.focusedNow = { tab: "tab1", terminal: "t1", pane: "p1" }; S.layoutTree = tree; S.shared = { "plan-review.view": view }; S.agents = [{ address: "t1", tab: "tab1", space: "s", title: "x", program: { name: "claude" } }];
  S.clicks = {}; S.kids = []; S.tips = {};
  const { default: ViewBar } = await import("../../home/mods/viewbar/main.js");
  const v = new ViewBar();
  v.bar({ border: "", background: "", foreground: "", muted: "", raised: "", selected: "", hover: "", dim: "" });
  return Object.keys(S.clicks).filter((k) => /^vb-(agent|story|plan|documents|artifacts)$/.test(k));
};

test("bar: Agent, Story, Plan, Document, Artifact in this order when all exist", async () => {
  const ids = await draw(ALL, "main"); // click registrations come in draw order
  assert.deepEqual(ids, ["vb-agent", "vb-story", "vb-plan", "vb-documents", "vb-artifacts"]);
});

test("bar: without the story block the bar is what it was", async () => {
  const withStory = await draw(ALL, "main");
  const without = await draw(stack("main", "plan", "documents", "artifacts"), "main");
  assert.ok(withStory.includes("vb-story"));
  assert.ok(!without.includes("vb-story"));
  assert.deepEqual(withStory.filter((x) => x !== "vb-story"), without);
});

test("bar: Agent still shows while Story is the shown view; the tooltip is in plain words", async () => {
  const ids = await draw(ALL, "story");
  assert.ok(ids.includes("vb-agent"));
  assert.match(globalThis.__stub.tips["vb-story"], /^Build: this project's builds as a village going up, in BuildGame \(.+\) · click again to go back$/);
});

test("bar: the segment is drawn with the text \"Build\"", async () => {
  await draw(ALL, "main");
  const texts = JSON.stringify(globalThis.__stub.kids);
  assert.ok(texts.includes('"Build"'), "label Build drawn: " + texts.slice(0, 300));
  assert.ok(!texts.includes('"Story"'));
});
