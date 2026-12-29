// The layout is what shows the pill: the mod can be installed and pass every test of its own and still never
// be drawn, when no block floats it. This pins the one line in layouts/main-flat.json that does.
// GO_PRESENT_LAYOUT=<file> reads another layout file (to see this test fail on a layout without the line).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = process.env.GO_PRESENT_LAYOUT ?? fileURLToPath(new URL("../../home/layouts/main-flat.json", import.meta.url));
const LAYOUT = JSON.parse(fs.readFileSync(FILE, "utf8"));
const find = (n, hit, out = []) => { if (n && typeof n === "object") { if (hit(n)) out.push(n); for (const c of n.children ?? []) find(c, hit, out); } return out; };
const floats = (n) => (Array.isArray(n.floating) ? n.floating : []).filter((f) => f?.content?.mod === "go-present");

test("the layout floats the pill over the block that shows the tab's terminals, and nowhere else", () => {
  const holders = find(LAYOUT, (n) => floats(n).length > 0);
  assert.equal(holders.length, 1, `${holders.length} blocks float go-present; it must be exactly one`);
  assert.equal(holders[0].content?.tab, "active", `it floats over "${holders[0].id}", which is not the terminal block: the pill would sit over the side panels too`);
  const [f] = floats(holders[0]);
  assert.equal(f.id, "go-present");
  assert.ok(["top", "right", "bottom", "left"].includes(f.edge), `"${f.edge}" is not an edge`);
});

test("the mod stays out of the dock: Herdr shows it only where the layout floats it", () => {
  const m = JSON.parse(fs.readFileSync(new URL("../../home/mods/go-present/mod.json", import.meta.url), "utf8"));
  assert.equal(m.place, "none");
});
