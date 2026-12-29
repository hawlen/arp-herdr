// The terminal's right-click menu (mods/arp-term-menu): which rows it shows and what each runs.
// the owner, 2026-12-11: Copy, Paste and Select all on right-click, so pasting needs no key.
// ARP_TERM_MENU=<folder> runs the tests against another copy of the mod.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = process.env.ARP_TERM_MENU ?? fileURLToPath(new URL("../../home/mods/arp-term-menu", import.meta.url));
const { paneItems, hintFor, keyLabel, step } = await import(pathToFileURL(`${DIR}/logic.js`).href);
const COMMANDS = JSON.parse(fs.readFileSync(new URL("../paste-tray/fixtures/commands.json", import.meta.url), "utf8"));
const TRAY = fs.readFileSync(new URL("../../home/mods/paste-tray/main.js", import.meta.url), "utf8");

const KEYS = [
  { section: "terminal", keys: "ctrl-c", action: "paste-tray.copy-or-interrupt" },
  { section: "terminal", keys: "ctrl-shift-c", action: "terminal.copy" },
  { section: "terminal", keys: "ctrl-v", action: "paste-tray.paste" },
  { section: "terminal", keys: "ctrl-a", action: "paste-tray.select-input" },
  { section: "global", keys: "ctrl-shift-t", action: "tab.new" },
];
const world = (over = {}) => ({
  target: { pane: "p1", terminal: "t1" },
  terminals: [{ address: "t1", selection: null, labels: {} }, { address: "t2", selection: null }],
  panes: [{ pane: "p1", terminal: "t1" }],
  keys: KEYS,
  ...over,
});
const labels = (rows) => rows.map((r) => r.label);

test("a terminal's menu starts with Copy, Paste and Select all, then Herdr's own rows", () => {
  const rows = paneItems(world());
  assert.deepEqual(labels(rows), ["Copy", "Paste", "Select all", "Rename", "Split right", "Split down", "Zoom", "Send right-clicks to pane", "Close pane"]);
  assert.deepEqual(rows.filter((r) => r.sep).map((r) => r.label), ["Rename", "Close pane"], "a line under the three, and above Close");
});

test("each of the three gives the clicked terminal the keyboard first, then does what its key does", () => {
  const rows = paneItems(world());
  const by = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.deepEqual(by.Copy.run, [["pane.focus", { terminal: "t1" }], ["paste-tray.copy", {}]]);
  assert.deepEqual(by.Paste.run, [["pane.focus", { terminal: "t1" }], ["paste-tray.paste", {}]]);
  assert.deepEqual(by["Select all"].run, [["pane.focus", { terminal: "t1" }], ["paste-tray.select-all", {}]]);
  assert.deepEqual([by.Copy.hint, by.Paste.hint, by["Select all"].hint], ["Ctrl C", "Ctrl V", "Ctrl A"]);
});

test("Copy is dim while nothing is marked in that terminal, and says why; Paste and Select all never are", () => {
  const none = paneItems(world());
  assert.equal(none[0].off, true);
  assert.match(none[0].why, /Nothing is marked/);
  assert.deepEqual([none[1].off, none[2].off], [false, false]);
  const marked = paneItems(world({ terminals: [{ address: "t1", selection: { start: { row: 1, col: 1 }, end: { row: 1, col: 5 } } }] }));
  assert.equal(marked[0].off, false);
  // marked in ANOTHER terminal does not light Copy here
  const other = paneItems(world({ terminals: [{ address: "t1", selection: null }, { address: "t2", selection: { start: { row: 1, col: 1 }, end: { row: 1, col: 5 } } }] }));
  assert.equal(other[0].off, true);
});

test("every command a row runs is one the app or the key handler knows, with arguments it accepts", () => {
  const variants = [world(), world({ panes: [] }), world({ terminals: [{ address: "t1", parent: "t0", labels: { "herdr.right-click": "program" } }, { address: "t0", name: "boss" }] })];
  let seen = 0;
  for (const v of variants) for (const row of paneItems(v)) for (const [name, args] of row.run) {
    seen++;
    if (name.startsWith("paste-tray.")) { assert.ok(TRAY.includes(`c === "${name.slice(11)}"`), `${row.label}: the key handler has no "${name.slice(11)}"`); continue; }
    assert.ok(COMMANDS[name], `${row.label}: unknown command ${name}`);
    const unknown = Object.keys(args).filter((k) => !COMMANDS[name].includes(k));
    assert.deepEqual(unknown, [], `${row.label}: ${name} does not accept ${unknown.join(", ")}`);
  }
  assert.ok(seen > 20, "the reader found too few commands to mean anything");
});

test("a terminal outside a tab keeps the three and drops the pane rows; a helper can be sent back", () => {
  assert.deepEqual(labels(paneItems(world({ panes: [] }))), ["Copy", "Paste", "Select all", "Send right-clicks to pane"]);
  const kept = paneItems(world({ terminals: [{ address: "t1", parent: "t0", labels: { "herdr.right-click": "program" } }, { address: "t0", name: "boss" }] }));
  assert.ok(labels(kept).includes("Use Herdr right-click menu"));
  assert.ok(labels(kept).includes("Send back to boss"));
  assert.deepEqual(paneItems({}), [], "no target: no rows, and no error");
});

test("key hints read as on the keyboard; a row without a key shows none", () => {
  assert.equal(keyLabel("ctrl-shift-c"), "Ctrl ⇧ C");
  assert.equal(keyLabel("shift-insert"), "⇧ Ins");
  assert.equal(hintFor(KEYS, ["nothing.bound"]), "");
  assert.equal(hintFor(null, ["terminal.copy"]), "");
  assert.equal(hintFor(KEYS, ["tab.new"]), "Ctrl ⇧ T", "a global key counts when the terminal section has none");
});

test("the arrow keys skip a dim row", () => {
  const rows = paneItems(world()); // Copy is dim
  assert.equal(step(rows, rows.length - 1, 1), 1, "down from the last row lands on Paste, not on dim Copy");
  assert.equal(step(rows, 1, -1), rows.length - 1);
  assert.equal(step([{ off: true }], 0, 1), 0);
});

test("the layout names this mod as its terminal menu, and the mod folder has what it draws", () => {
  const layout = JSON.parse(fs.readFileSync(new URL("../../home/layouts/main-flat.json", import.meta.url), "utf8"));
  assert.equal(layout.terminal_menu, "arp-term-menu");
  for (const f of ["mod.json", "main.js", "logic.js", "copy.svg", "paste.svg", "select-all.svg"]) assert.ok(fs.existsSync(`${DIR}/${f}`), `${f} is missing`);
  assert.equal(JSON.parse(fs.readFileSync(`${DIR}/mod.json`, "utf8")).place, "none");
});

// ---- the mod itself: draws without error, and a click runs the row's commands in order ---------------------
// main.js imports from "gpui-kit", "gpui-base" and "herdr", which only exist inside the app: a copy of the
// source gets them pointed at stand-ins (the same way tests/paste-tray does).
import os from "node:os";
import path from "node:path";
import { after } from "node:test";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "arp-term-menu-test-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const src = fs.readFileSync(`${DIR}/main.js`, "utf8");
const names = (mod) => (src.match(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*"${mod}"`))?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
// Elements record what was put on them, so the test can find a row and click it.
const ui = (list) => `const el = (tag) => { const o = { tag, kids: [], on: {} }; const p = new Proxy(o, { get: (t, k) => k in t ? t[k] : k === "then" ? undefined
  : (...a) => { if (k === "child") t.kids.push(a[0]); else if (k === "children") t.kids.push(...a[0]); else if (k === "when") { if (a[0]) a[1](p); } else if (k === "id") t.id = a[0]; else if (String(k).startsWith("on_")) t.on[k] = a[0]; return p; } }); return p; };\n`
  + list.map((n) => (n === "View" ? "export class View {}" : `export const ${n} = (...a) => el("${n}");`)).join("\n");
fs.writeFileSync(path.join(tmp, "kit.mjs"), ui(names("gpui-kit")));
fs.writeFileSync(path.join(tmp, "base.mjs"), ui(names("gpui-base")));
fs.writeFileSync(path.join(tmp, "herdr.mjs"), names("herdr").map((n) => `export const ${n} = (...a) => globalThis.__menu.${n}(...a);`).join("\n"));
fs.copyFileSync(`${DIR}/logic.js`, path.join(tmp, "logic.js"));
fs.writeFileSync(path.join(tmp, "main.mjs"), src.replace(/from\s*"gpui-kit"/, 'from "./kit.mjs"').replace(/from\s*"gpui-base"/, 'from "./base.mjs"').replace(/from\s*"herdr"/, 'from "./herdr.mjs"'));
const { default: TerminalMenu } = await import(pathToFileURL(path.join(tmp, "main.mjs")).href);

const open = (over = {}) => {
  const w = { calls: [], closed: [], ...world(over) };
  globalThis.__menu = {
    props: () => ({ tab: "pane", target: w.target, overlay: "ov1" }),
    terminals: () => w.terminals, panes: () => w.panes, keys: () => w.keys,
    theme: () => new Proxy({}, { get: () => "#000000" }),
    closeOverlay: (id) => w.closed.push(id),
    run: (name, args = {}) => {
      if (!name.startsWith("paste-tray.")) {
        if (!COMMANDS[name]) throw new Error(`unknown command ${name}`);
        const unknown = Object.keys(args).filter((k) => !COMMANDS[name].includes(k));
        if (unknown.length) throw new Error(`${name}: unknown argument(s): ${unknown.join(", ")}`);
      }
      w.calls.push([name, args]);
    },
  };
  const menu = new TerminalMenu();
  menu.init(null, { focus_handle: () => ({ focus() {} }) });
  return { w, menu };
};
const rowsOf = (root) => root.kids.map((wrap) => wrap.kids.find((k) => String(k.id ?? "").startsWith("tm-")));

test("the menu draws a row for each item, and a click on Paste closes it and pastes into the clicked terminal", () => {
  const { w, menu } = open();
  const drawn = rowsOf(menu.render({}));
  assert.equal(drawn.length, 9);
  drawn[1].on.on_click();
  assert.deepEqual(w.closed, ["ov1"]);
  assert.deepEqual(w.calls, [["pane.focus", { terminal: "t1" }], ["paste-tray.paste", {}]]);
});

test("dim Copy takes no click; with text marked it copies; Select all runs the key handler's select-all", () => {
  const dim = open();
  const copy = rowsOf(dim.menu.render({}))[0];
  assert.equal(copy.on.on_click, undefined, "a dim row must not be clickable");
  dim.menu.choose(0);
  assert.deepEqual(dim.w.calls, [], "and choosing it by key does nothing");
  assert.deepEqual(dim.w.closed, []);
  const lit = open({ terminals: [{ address: "t1", selection: { start: { row: 1, col: 1 }, end: { row: 1, col: 4 } } }] });
  rowsOf(lit.menu.render({}))[0].on.on_click();
  assert.deepEqual(lit.w.calls, [["pane.focus", { terminal: "t1" }], ["paste-tray.copy", {}]]);
  const all = open();
  rowsOf(all.menu.render({}))[2].on.on_click();
  assert.deepEqual(all.w.calls, [["pane.focus", { terminal: "t1" }], ["paste-tray.select-all", {}]]);
});

test("the keyboard works too: Down skips dim Copy, Enter runs the row, Esc only closes", () => {
  const { w, menu } = open();
  const cx = { notify() {} };
  const press = (key) => menu.render({}).on.on_key_down({ key }, cx);
  press("down");
  assert.equal(menu.at, 1, "the first Down lands on Paste (Copy is dim)");
  press("down");
  press("enter");
  assert.deepEqual(w.calls, [["pane.focus", { terminal: "t1" }], ["paste-tray.select-all", {}]]);
  const esc = open();
  esc.menu.render({}).on.on_key_down({ key: "escape" }, cx);
  assert.deepEqual([esc.w.closed, esc.w.calls], [["ov1"], []]);
});
