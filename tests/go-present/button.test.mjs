import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
register("../next-steps/stub-loader.mjs", import.meta.url);
const { default: Mod } = await import("../../home/mods/go-present/main.js");
const { awayFromPresent } = await import("../../home/mods/go-present/logic.js");
const COMMANDS = JSON.parse(fs.readFileSync(new URL("../paste-tray/fixtures/commands.json", import.meta.url), "utf8"));

const pane = (terminal, tab, from_bottom, extra = {}) => ({ pane: "p-" + terminal, terminal, tab, focused: false, scroll: from_bottom === null ? null : { total: 100, offset: 0, len: 20, from_bottom }, ...extra });
const cxOf = () => { const cx = { stopped: 0, stop_propagation() { cx.stopped++; } }; return cx; };

// The real draw on the stand-in UI modules; `world` is the seam.
const draw = (world) => {
  const v = Object.create(Mod.prototype);
  let reads = 0;
  v.world = typeof world === "function" ? () => { reads++; return world(); } : () => { reads++; return world; };
  Object.assign(globalThis.__stub, { clicks: {}, kids: [], runs: [] });
  let out, threw = null;
  try { out = v.render({}); } catch (e) { threw = e; }
  return { reads, out, threw };
};
const drawn = () => globalThis.__stub.kids.some((k) => k === "Go to present");
const FOC = { tab: "A", pane: "p-t1", terminal: "t1" };

test("logic: at the end of the history nothing is offered", () => {
  assert.deepEqual(awayFromPresent({ panes: [pane("t1", "A", 0)], focused: FOC }), []);
});
test("logic: scrolled up in the shown tab offers that terminal", () => {
  assert.deepEqual(awayFromPresent({ panes: [pane("t1", "A", 12)], focused: FOC }), ["t1"]);
});
test("logic: scrolled up only in another tab offers nothing", () => {
  assert.deepEqual(awayFromPresent({ panes: [pane("t1", "A", 0), pane("t2", "B", 12)], focused: FOC }), []);
});
test("logic: the alternate screen (no scroll numbers) offers nothing", () => {
  assert.deepEqual(awayFromPresent({ panes: [pane("t1", "A", null)], focused: FOC }), []);
});
test("logic: a mod pane (no terminal) offers nothing", () => {
  assert.deepEqual(awayFromPresent({ panes: [pane(null, "A", 5)], focused: FOC }), []);
});
test("logic: two scrolled panes in the shown tab give both, once each", () => {
  const a = pane("t1", "A", 3), b = pane("t2", "A", 9), dup = pane("t1", "A", 3);
  assert.deepEqual(awayFromPresent({ panes: [a, b, dup], focused: FOC }), ["t1", "t2"]);
});
test("logic: with no tab known only the focused pane counts", () => {
  const panes = [pane("t1", "A", 3, { focused: true }), pane("t2", "A", 3)];
  assert.deepEqual(awayFromPresent({ panes, focused: null }), ["t1"]);
  assert.deepEqual(awayFromPresent({ panes, focused: {} }), ["t1"]);
});
test("logic: garbage input gives [] without throwing", () => {
  for (const w of [undefined, null, {}, { panes: null }, { panes: "x" }, { panes: [null, 1, "a", {}, { terminal: "t", scroll: "up" }, pane("t1", "A", "7"), pane("t1", "A", NaN), pane("t1", "A", -1)], focused: FOC }, { panes: [pane("t1", "A", 1)], focused: 5 }])
    assert.deepEqual(awayFromPresent(w), []);
});

test("draw at the end: nothing clickable and no label", () => {
  const { threw } = draw({ panes: [pane("t1", "A", 0)], focused: FOC });
  assert.equal(threw, null);
  assert.equal(globalThis.__stub.clicks["go-present"], undefined);
  assert.equal(drawn(), false);
});
test("draw when scrolled up: the label shows and a click jumps to the end", () => {
  draw({ panes: [pane("t1", "A", 12)], focused: FOC });
  assert.equal(drawn(), true);
  const h = globalThis.__stub.clicks["go-present"];
  assert.equal(typeof h, "function");
  const cx = cxOf();
  h({}, cx);
  assert.deepEqual(globalThis.__stub.runs, [["terminal.scroll", { to: "bottom", terminal: "t1" }]]);
  assert.equal(cx.stopped, 1);
});
test("two scrolled panes: one click sends one jump per terminal", () => {
  draw({ panes: [pane("t1", "A", 4), pane("t2", "A", 8)], focused: FOC });
  globalThis.__stub.clicks["go-present"]({}, cxOf());
  assert.deepEqual(globalThis.__stub.runs, [["terminal.scroll", { to: "bottom", terminal: "t1" }], ["terminal.scroll", { to: "bottom", terminal: "t2" }]]);
});
test("every command the click runs is one the app knows, with arguments it accepts", () => {
  draw({ panes: [pane("t1", "A", 4), pane("t2", "A", 8)], focused: FOC });
  globalThis.__stub.clicks["go-present"]({}, cxOf());
  let seen = 0;
  for (const [name, args] of globalThis.__stub.runs) {
    seen++;
    assert.ok(COMMANDS[name], `unknown command ${name}`);
    const unknown = Object.keys(args).filter((k) => !COMMANDS[name].includes(k));
    assert.deepEqual(unknown, [], `${name} does not accept ${unknown.join(", ")}`);
  }
  assert.ok(seen > 0, "no command was run, so nothing was checked");
});
test("a world() that throws: render does not throw and draws nothing clickable", () => {
  const { threw } = draw(() => { throw new Error("boom"); });
  assert.equal(threw, null);
  assert.equal(globalThis.__stub.clicks["go-present"], undefined);
  assert.equal(drawn(), false);
});
test("main.js asks Herdr for its panes and for the focus in one place only", () => {
  const src = fs.readFileSync(new URL("../../home/mods/go-present/main.js", import.meta.url), "utf8");
  assert.equal(src.split("panes()").length - 1, 1, "panes() is read in more than one place");
  assert.equal(src.split("focused()").length - 1, 1, "focused() is read in more than one place");
});
test("the draw reads Herdr's lists once", () => {
  assert.equal(draw({ panes: [pane("t1", "A", 4), pane("t2", "A", 8)], focused: FOC }).reads, 1);
  assert.equal(draw({ panes: [pane("t1", "A", 0)], focused: FOC }).reads, 1);
});
