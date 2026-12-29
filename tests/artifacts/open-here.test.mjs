// "Open here": an artifact with a local .html page opens as a tab of the artifact-view mod (tab.new).
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("../next-steps/stub-loader.mjs", import.meta.url);
const { canOpenHere, viewTab, viewId } = await import("../../home/mods/artifacts/logic.js");
const { default: Artifacts } = await import("../../home/mods/artifacts/main.js");

const PAGE = { url: "https://claude.ai/artifact/abc", title: "A page", file: "/home/x/site/index.html", exists: true };

test("canOpenHere: a local html page that exists", () => {
  assert.equal(canOpenHere(PAGE), true);
  assert.equal(canOpenHere({ ...PAGE, file: "/home/x/old.HTM" }), true);
  assert.equal(canOpenHere({ ...PAGE, exists: false }), false, "the file is gone");
  assert.equal(canOpenHere({ ...PAGE, file: "/home/x/deck.pptx" }), false, "not a page");
  assert.equal(canOpenHere({ ...PAGE, file: "" }), false, "no file");
  assert.equal(canOpenHere({ ...PAGE, file: "/home/x/page.html.bak" }), false);
  assert.equal(canOpenHere(null), false);
});

test("viewTab: the tab.new argument", () => {
  const t = viewTab(PAGE);
  assert.deepEqual(Object.keys(t), ["name", "mod", "props"]);
  assert.equal(t.mod, "artifact-view");
  assert.equal(t.name, "A page");
  assert.deepEqual({ ...t.props, id: "x" }, { id: "x", file: PAGE.file, title: PAGE.title, url: PAGE.url });
});

test("the id is stable for a url, differs for another, and is safe as a key", () => {
  assert.equal(viewTab(PAGE).props.id, viewTab({ ...PAGE, title: "renamed" }).props.id);
  assert.notEqual(viewTab(PAGE).props.id, viewTab({ ...PAGE, url: "https://claude.ai/artifact/abd" }).props.id);
  for (const u of [PAGE.url, "https://x/../?a=b&c=\"d\"", "", "ünï/code"]) assert.match(viewId(u), /^[A-Za-z0-9]+$/);
  assert.ok(viewId(PAGE.url).length <= 20);
});

test("the title is cut to 28 characters with an ellipsis", () => {
  const long = "A very long artifact title that goes on and on";
  const n = viewTab({ ...PAGE, title: long }).name;
  assert.equal(n.length, 28);
  assert.ok(n.endsWith("…"));
  assert.equal(viewTab({ ...PAGE, title: "x".repeat(28) }).name, "x".repeat(28), "exactly 28 is kept");
  assert.equal(viewTab({ ...PAGE, title: long }).props.title, long, "the props keep the whole title");
});

// ---- Enter on the selected row (the mod's own key handler on stand-in UI modules) ----
const mk = (rows) => {
  const p = Object.create(Artifacts.prototype);
  Object.assign(p, { rows, sel: 0, typing: false, zoom: null });
  const calls = [];
  p.openHere = (a) => calls.push(["here", a.url]);
  p.openPage = (a) => calls.push(["page", a.url]);
  return { p, calls };
};
const cx = { n: 0, notify() { this.n++; }, stop_propagation() {} };

test("Enter on a row with a local page opens it here; on a row without one, the published page as before", () => {
  const doc = { url: "https://claude.ai/artifact/doc", title: "Doc", file: "", exists: false };
  const { p, calls } = mk([PAGE, doc]);
  p.key({ keystroke: "enter" }, cx);
  assert.deepEqual(calls, [["here", PAGE.url]]);
  p.sel = 1;
  p.key({ keystroke: "enter" }, cx);
  assert.deepEqual(calls, [["here", PAGE.url], ["page", doc.url]]);
  p.sel = 0; p.typing = true;
  p.key({ keystroke: "enter" }, cx);
  assert.equal(calls.length, 2, "Enter in the search box does not open");
});
// Not covered here: that openHere really calls run("tab.new", viewTab(a)). The stub loader's run() is a no-op
// that records nothing; viewTab's shape is tested above and the call is one line.

// ---- the selected row's buttons: only three (the owner, 2026-12-11) ---------------------------------------------------
const { rowActions } = await import("../../home/mods/artifacts/logic.js");
const fsMod = await import("node:fs");
const LOCAL = { url: "https://claude.ai/artifact/abc", title: "A page", file: "/home/x/site/index.html", exists: true };

test("an artifact with a local page shows exactly Open here, Open Link, Copy Link, in that order", () => {
  const rows = rowActions(LOCAL);
  assert.deepEqual(rows.map((b) => b.label), ["Open here", "Open Link", "Copy Link"]);
  assert.deepEqual(rows.map((b) => b.primary), [true, false, false], "Open here is the one Enter presses");
  assert.equal(rows[2].tip, LOCAL.url, "Copy Link says which link");
});

test("an artifact without a local page shows Open Link and Copy Link, and Open Link is the main one", () => {
  for (const a of [{ ...LOCAL, exists: false }, { ...LOCAL, file: "" }, { ...LOCAL, file: "/home/x/notes.md" }]) {
    const rows = rowActions(a);
    assert.deepEqual(rows.map((b) => b.label), ["Open Link", "Copy Link"]);
    assert.equal(rows[0].primary, true);
  }
});

test("the list draws no other button on a row: none of the four that were removed is left in the mod", () => {
  const src = fsMod.readFileSync(new URL("../../home/mods/artifacts/main.js", import.meta.url), "utf8");
  for (const gone of ['"Open beside"', '"Open page"', '"Open file"', '"Continue"', '"Copy link"']) assert.ok(!src.includes(gone), `${gone} is still drawn`);
  assert.match(src, /rowActions\(a\)\.map/, "the row's buttons come from rowActions");
});

test("each button does its own thing: Open here opens the tab, Open Link the published page, Copy Link copies the link", () => {
  const p = Object.create(Artifacts.prototype);
  const did = [];
  p.openHere = (a) => did.push(["here", a.url]);
  p.openPage = (a) => did.push(["link", a.url]);
  p.copy = (text, what) => did.push(["copy", text, what]);
  for (const b of rowActions(LOCAL)) p.act(b.id, LOCAL, {});
  assert.deepEqual(did, [["here", LOCAL.url], ["link", LOCAL.url], ["copy", LOCAL.url, "Link"]]);
  p.act("nothing", LOCAL, {});
  assert.equal(did.length, 3, "an unknown button does nothing");
});
