// node --test tests/paste-tray/keys.test.mjs   (from the repo root)
// The paste-tray mod is the only listener for six terminal keys (keys.json: Ctrl+C, Ctrl+V, Ctrl+A,
// Backspace, Delete, Down). 2026-12-10: a text Ctrl+V called terminal.paste with an argument the app
// rejects; run() threw, the command loop ended, and all six keys were dead until the next reload.
// These tests run the real mod source against a stand-in for the app whose run() rejects unknown
// commands and arguments the way the app does (fixtures/commands.json: `herdr-app commands`, 0.1.20).
// PASTE_TRAY_SRC=<file> runs them against another copy of the source (to see them fail on an old one).
import { test, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = process.env.PASTE_TRAY_SRC ?? fileURLToPath(new URL("../../home/mods/paste-tray/main.js", import.meta.url));
const COMMANDS = JSON.parse(fs.readFileSync(new URL("./fixtures/commands.json", import.meta.url), "utf8"));
const source = fs.readFileSync(SRC, "utf8");

// The mod imports from "gpui-kit", "gpui-base" and "herdr", which only exist inside the app. A copy of
// the source gets those three imports pointed at stand-ins that hand every call to globalThis.__world.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paste-tray-test-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const names = (mod) => {
  const m = source.match(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*"${mod}"`));
  return m ? m[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
};
const ui = (list) => `const el = () => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : el()), apply: () => el() });\n`
  + list.map((n) => (n === "View" ? "export class View {}" : `export const ${n} = el();`)).join("\n");
fs.writeFileSync(path.join(dir, "kit.mjs"), ui(names("gpui-kit")));
fs.writeFileSync(path.join(dir, "base.mjs"), ui(names("gpui-base")));
fs.writeFileSync(path.join(dir, "herdr.mjs"), names("herdr").map((n) => `export const ${n} = (...a) => globalThis.__world.api.${n}?.(...a);`).join("\n"));
fs.writeFileSync(path.join(dir, "main.mjs"), source
  .replace(/from\s*"gpui-kit"/, 'from "./kit.mjs"')
  .replace(/from\s*"gpui-base"/, 'from "./base.mjs"')
  .replace(/from\s*"herdr"/, 'from "./herdr.mjs"'));
const { default: PasteTray } = await import(pathToFileURL(path.join(dir, "main.mjs")).href);

// run() as the app's: an unknown command or argument throws at once, before anything happens.
const appRun = (w) => (name, args = {}) => {
  const valid = COMMANDS[name];
  if (!valid) throw new Error(`\`herdr.run\`: unknown command ${name}`);
  const unknown = Object.keys(args ?? {}).filter((k) => !valid.includes(k));
  if (unknown.length) throw new Error(`\`herdr.run\`: ${name}: unknown argument(s): ${unknown.join(", ")}; valid arguments: ${valid.join(", ") || "none"}`);
  if (w.failOn === name) throw new Error(`\`herdr.run\`: ${name}: failed`);
  w.calls.push([name, args ?? {}]);
  // The selection commands act as the app's: cells are inclusive, start is where it began, end moves.
  if (args?.terminal === "t1" && w.cursor) {
    if (name === "terminal.select") w.selection = args.at === "cursor" ? { start: { ...w.cursor }, end: { ...w.cursor } } : { start: { ...args.at }, end: { ...(args.to ?? args.at) } };
    if (name === "terminal.clear_selection") w.selection = null;
    if (name === "terminal.adjust_selection" && w.selection) w.selection = { start: w.selection.start, end: { row: w.selection.end.row, col: w.selection.end.col + (args.direction === "left" ? -1 : 1) } };
  }
};

// Every mod a test started loses its strips when the test ends, passed or failed: a strip left behind keeps
// that mod's look at the input box running, and it would read the next test's screen (they share __world).
const started = [];
afterEach(() => { for (const m of started.splice(0)) for (const t of Object.keys(m.st?.by ?? {})) m.clear(t); });

// Starts the mod on a plain shell terminal "t1", feeds it the key commands in order and waits until
// it asks for the next one (or its loop has ended). Returns what it did.
const press = async (queue, over = {}) => {
  const w = { calls: [], reads: 0, ended: null, waiting: false, focus: "t1", image: false, selection: null, failOn: null, moveFocus: null, ...over };
  w.api = {
    focused: () => ({ terminal: w.focus, space: "s1", tab: "tab1", pane: "p1" }),
    agents: () => (w.claude ? [{ address: "t1", program: { key: "claude" }, status: w.status ?? "working" }] : []),
    spaces: () => [{ id: "s1", machine: null }],
    terminals: () => [{ address: "t1", selection: w.selection }, { address: "t2", selection: null }],
    panes: () => [{ pane: "p1", terminal: "t1", scroll: w.scroll ?? null }],
    props: () => null,
    placement: () => null,
    checking: () => false,
    theme: () => new Proxy({}, { get: () => "#000000" }),
    appHome: () => "/nonexistent/app-home",
    home: () => "/nonexistent/home",
    run: appRun(w),
    // The clipboard script (bash -c ...): exit 0 and a size with an image, exit 3 without one.
    // (The mod also runs bash once at start to delete old pastes: that one is not the clipboard script.)
    exec: async (cmd, args) => {
      if (cmd === "hc" && args?.[0] === "read") w.reads++;
      // w.once: a screen that one read only gets (a read that lands while the program redraws).
      if (cmd === "hc" && args?.[0] === "read" && w.once && !w.hang) { const s = w.once; w.once = null; return { code: 0, stdout: s.join("\n") }; }
      if (cmd === "hc" && args?.[0] === "read") return w.hang ? new Promise(() => {}) : { code: 0, stdout: (w.screen ?? []).join("\n") };
      if (cmd !== "bash" || !String(args?.[1] ?? "").includes("wl-paste")) return { code: 0, stdout: "" };
      if (w.moveFocus) w.focus = w.moveFocus;
      return w.image ? { code: 0, stdout: "640 480\n" } : { code: 3, stdout: "" };
    },
    nextCommand: () => {
      if (queue.length) return Promise.resolve(queue.shift());
      w.waiting = true;
      return new Promise(() => {});
    },
  };
  globalThis.__world = w;
  const cx = {
    notify() {},
    focus_handle: () => ({ focus() {} }),
    // Short waits fire at once; the loop's own patience for a slow key (seconds) is kept, shortened.
    // A SENT_CHECK wait (500 ms) is a few real ms, so the watcher does not spin hot.
    timer: { every() {}, after: (ms, fn) => setTimeout(() => fn(cx), ms >= 1000 ? 150 : ms >= 400 ? 5 : 0).unref?.() },
    // As the app: a task that throws ends, and nothing restarts it.
    spawn: (fn) => { Promise.resolve().then(() => fn(cx)).catch((e) => { w.ended = e; }); },
  };
  w.cx = cx;
  const mod = new PasteTray();
  w.mod = mod;
  started.push(mod);
  mod.init(null, cx);
  const deadline = Date.now() + 2000;
  while (!w.waiting && !w.ended && Date.now() < deadline) await new Promise((ok) => setTimeout(ok, 2));
  return w;
};
const RULE2 = "\u2500".repeat(30);
const inputBox = (...text) => ["  earlier output", RULE2, ...text.map((l, i) => (i ? `  ${l}` : `\u276f ${l}`)), RULE2, "  status line"];
const sent = (w, key) => w.calls.some(([n, a]) => n === "terminal.send_key" && a.keys === key && a.terminal === "t1");

test("Ctrl+V with text on the clipboard pastes, with arguments the app accepts", async () => {
  const w = await press(["paste-tray.paste"]);
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.deepEqual(w.calls, [["terminal.paste", {}]]);
});

test("after a text paste, Backspace, Delete, Down and Ctrl+C still reach the terminal", async () => {
  const w = await press(["paste-tray.paste", "paste-tray.erase-back", "paste-tray.erase-del", "paste-tray.down-smart", "paste-tray.copy-or-interrupt"]);
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  for (const key of ["backspace", "delete", "down", "ctrl-c"]) assert.ok(sent(w, key), `${key} was not sent; calls: ${JSON.stringify(w.calls)}`);
  assert.ok(w.waiting, "the mod is not listening for the next key");
});

test("a key whose command fails does not stop the keys after it", async () => {
  // Marked text, so Ctrl+C copies; the copy is made to fail.
  const w = await press(["paste-tray.copy-or-interrupt", "paste-tray.erase-back", "paste-tray.down-smart"],
    { selection: { start: { row: 0, col: 0 }, end: { row: 0, col: 3 } }, failOn: "terminal.copy" });
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.ok(sent(w, "backspace"), `backspace was not sent; calls: ${JSON.stringify(w.calls)}`);
  assert.ok(sent(w, "down"), `down was not sent; calls: ${JSON.stringify(w.calls)}`);
  assert.ok(w.waiting, "the mod is not listening for the next key");
});

test("Ctrl+V with an image on the clipboard goes to the program", async () => {
  const w = await press(["paste-tray.paste"], { image: true });
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.deepEqual(w.calls, [["terminal.send_key", { keys: "ctrl-v", terminal: "t1" }]]);
});

test("a text paste never lands in another terminal than the one the key was pressed in", async () => {
  const w = await press(["paste-tray.paste"], { moveFocus: "t2" });
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.deepEqual(w.calls, []);
});

// Shift+Left / Shift+Right mark text in Claude one character at a time, Shift+Up / Shift+Down all the way;
// Ctrl+Up / Ctrl+Down are Claude's effort keys (the owner, 2026-12-11).
// Claude full-screen: its input box is lines 1..1 of the screen and the cursor sits after "world".
const RULE = "\u2500".repeat(40);
const claude = (over = {}) => ({ claude: true, screen: [RULE, "\u276f hello world", RULE, "  ? for shortcuts"], cursor: { row: 1, col: 13 }, ...over });
const keysSent = (w) => w.calls.filter(([n]) => n === "terminal.send_key").map(([, a]) => a.keys);

test("Shift+Left in Claude marks the character before the cursor, then one more to the left per press", async () => {
  const w = await press(["paste-tray.mark-left", "paste-tray.mark-left", "paste-tray.mark-left"], claude());
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.deepEqual(w.selection, { start: { row: 1, col: 12 }, end: { row: 1, col: 10 } });
  assert.deepEqual(keysSent(w), [], "a key reached Claude: its effort level would change");
});

test("Shift+Right in Claude marks from the cursor to the right, and Shift+Left takes the last step back", async () => {
  const w = await press(["paste-tray.mark-right", "paste-tray.mark-right", "paste-tray.mark-right", "paste-tray.mark-left"], claude({ cursor: { row: 1, col: 2 } }));
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.deepEqual(w.selection, { start: { row: 1, col: 2 }, end: { row: 1, col: 3 } });
  assert.deepEqual(keysSent(w), []);
});

test("Shift+Left starts a new mark at the cursor when the marked text is not its own (a mouse selection)", async () => {
  const w = await press(["paste-tray.mark-left"], claude({ selection: { start: { row: 0, col: 0 }, end: { row: 0, col: 5 } } }));
  assert.deepEqual(w.selection, { start: { row: 1, col: 12 }, end: { row: 1, col: 12 } });
});

test("Shift+arrows outside Claude go to the program as pressed", async () => {
  const w = await press(["paste-tray.mark-left", "paste-tray.mark-right", "paste-tray.mark-start", "paste-tray.mark-end"]);
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.deepEqual(keysSent(w), ["shift-left", "shift-right", "shift-up", "shift-down"]);
  assert.equal(w.calls.length, 4);
});

test("Shift+Up marks from the cursor all the way to the start of the line, Shift+Down to its end", async () => {
  // Cursor on the "w" of "world" (col 8): before it "hello " (cols 2..7), from it "world" (cols 8..12).
  const up = await press(["paste-tray.mark-start"], claude({ cursor: { row: 1, col: 8 } }));
  assert.equal(up.ended, null, `the key loop ended: ${up.ended}`);
  assert.deepEqual(up.selection, { start: { row: 1, col: 7 }, end: { row: 1, col: 2 } });
  assert.deepEqual(keysSent(up), [], "a key reached Claude: its effort level would change");
  const down = await press(["paste-tray.mark-end"], claude({ cursor: { row: 1, col: 8 } }));
  assert.deepEqual(down.selection, { start: { row: 1, col: 8 }, end: { row: 1, col: 12 } });
  assert.deepEqual(keysSent(down), []);
});

test("Shift+Up after Shift+Left keeps where the mark started; Shift+Down then swings it to the end", async () => {
  const w = await press(["paste-tray.mark-left", "paste-tray.mark-left", "paste-tray.mark-start"], claude({ cursor: { row: 1, col: 8 } }));
  assert.deepEqual(w.selection, { start: { row: 1, col: 7 }, end: { row: 1, col: 2 } });
  const v = await press(["paste-tray.mark-left", "paste-tray.mark-end"], claude({ cursor: { row: 1, col: 8 } }));
  assert.deepEqual(v.selection, { start: { row: 1, col: 7 }, end: { row: 1, col: 12 } });
});

test("Shift+Up with nothing before the cursor, and Shift+Down with nothing after it, mark nothing", async () => {
  const up = await press(["paste-tray.mark-start"], claude({ cursor: { row: 1, col: 2 } }));
  assert.equal(up.selection, null);
  const down = await press(["paste-tray.mark-end"], claude());
  assert.equal(down.selection, null);
  assert.deepEqual([...keysSent(up), ...keysSent(down)], []);
});

test("in an input of two lines, Shift+Up marks to the start of the line, and pressed again to the start of the input", async () => {
  const two = { screen: [RULE, "\u276f first line", "  second one", RULE], cursor: { row: 2, col: 12 } };
  const once = await press(["paste-tray.mark-start"], claude(two));
  assert.deepEqual(once.selection, { start: { row: 2, col: 11 }, end: { row: 2, col: 2 } });
  const twice = await press(["paste-tray.mark-start", "paste-tray.mark-start"], claude(two));
  assert.deepEqual(twice.selection, { start: { row: 2, col: 11 }, end: { row: 1, col: 2 } });
});

test("Backspace after Shift+Up removes everything before the cursor on its line", async () => {
  const w = await press(["paste-tray.mark-start", "paste-tray.erase-back"], claude({ cursor: { row: 1, col: 8 } }));
  assert.deepEqual(keysSent(w), Array(6).fill("backspace"));
});

test("Shift+Up in Claude with no input box on screen goes to Claude as pressed", async () => {
  const w = await press(["paste-tray.mark-start"], claude({ screen: ["  Pick a model", "  1. one", "  2. two"], cursor: { row: 1, col: 2 } }));
  assert.deepEqual(keysSent(w), ["shift-up"]);
});

test("Ctrl+Up / Ctrl+Down send Claude its effort keys, and other programs the keys as pressed", async () => {
  const c = await press(["paste-tray.effort-up", "paste-tray.effort-down"], claude());
  assert.deepEqual(keysSent(c), ["shift-up", "shift-down"]);
  const sh = await press(["paste-tray.effort-up", "paste-tray.effort-down"]);
  assert.deepEqual(keysSent(sh), ["ctrl-up", "ctrl-down"]);
});

test("Backspace on a Shift+Left mark removes exactly the marked characters", async () => {
  const w = await press(["paste-tray.mark-left", "paste-tray.mark-left", "paste-tray.mark-left", "paste-tray.erase-back"], claude());
  assert.equal(w.ended, null, `the key loop ended: ${w.ended}`);
  assert.deepEqual(keysSent(w), ["backspace", "backspace", "backspace"]);
  assert.equal(w.selection, null, "the mark is still shown");
});

test("Delete on a Shift+Right mark removes the marked characters after the cursor, never past the text", async () => {
  // Cursor on the "w" of "world" (col 8); 9 presses run 4 cells past the last letter (col 12).
  const w = await press([...Array(9).fill("paste-tray.mark-right"), "paste-tray.erase-del"], claude({ cursor: { row: 1, col: 8 } }));
  assert.deepEqual(keysSent(w), ["delete", "delete", "delete", "delete", "delete"]);
});

test("a mark that crosses the cursor is removed on both sides of it", async () => {
  // Cursor between "hello" and " world" (col 7): Shift+Left once marks col 6, Shift+Right three times ends on col 9.
  const w = await press(["paste-tray.mark-left", ...Array(3).fill("paste-tray.mark-right"), "paste-tray.erase-back"], claude({ cursor: { row: 1, col: 7 } }));
  assert.deepEqual(w.calls.filter(([n]) => n === "terminal.send_key").map(([, a]) => a.keys), ["backspace", "delete", "delete", "delete"]);
});

test("Backspace on a mark that is not safe to count (it left the cursor's line) only sends Backspace", async () => {
  const w = await press(["paste-tray.mark-left", "paste-tray.erase-back"], claude({ cursor: { row: 1, col: 0 } }));
  assert.deepEqual(keysSent(w), ["backspace"]);
});

// Every run("name", { ... }) written in the mod, with the argument names of its object literal.
const runCalls = (text) => {
  const out = [];
  for (let i = text.indexOf('run("'); i >= 0; i = text.indexOf('run("', i + 1)) {
    const q = text.indexOf('"', i + 5);
    const name = text.slice(i + 5, q);
    const line = text.slice(0, i).split("\n").length;
    let j = q + 1;
    while (/\s/.test(text[j])) j++;
    const keys = [];
    if (text[j] === ",") {
      j++;
      while (/\s/.test(text[j])) j++;
      if (text[j] !== "{") { out.push({ name, line, keys: null }); continue; } // not a literal: cannot be read here
      let depth = 0, part = "", quote = null;
      const flush = () => { const k = part.trim().match(/^([A-Za-z_$][\w$]*)\s*(:|$)/); if (k) keys.push(k[1]); part = ""; };
      for (; j < text.length; j++) {
        const c = text[j];
        if (quote) { if (c === "\\") j++; else if (c === quote) quote = null; continue; }
        if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
        if ("{[(".includes(c)) { depth++; if (depth === 1) continue; }
        if ("}])".includes(c)) { depth--; if (depth === 0) { flush(); break; } }
        if (depth === 1 && c === ",") flush(); else if (depth === 1) part += c;
      }
    }
    out.push({ name, line, keys });
  }
  return out;
};

test("every run() call in the mod names a command and arguments the app accepts", () => {
  const calls = runCalls(source);
  assert.ok(calls.length >= 15, `only ${calls.length} run() calls were found: the reader is broken, not the mod`);
  for (const c of calls) {
    assert.ok(COMMANDS[c.name], `line ${c.line}: unknown command ${c.name}`);
    assert.notEqual(c.keys, null, `line ${c.line}: ${c.name} takes its arguments from a variable; write them as a literal`);
    const unknown = c.keys.filter((k) => !COMMANDS[c.name].includes(k));
    assert.deepEqual(unknown, [], `line ${c.line}: ${c.name} does not accept ${unknown.join(", ")} (it accepts: ${COMMANDS[c.name].join(", ") || "none"})`);
  }
});

// ---- Durable keys (2026-12-11: Ctrl+A had stopped in one terminal) -----------------------------------------


test("Ctrl+A finds the input box when Herdr's row count is a row further from the screen than usual", async () => {
  // Screen line 2 holds the text. Usual: screen top = total - len - 1 = 94, cursor row 96. Here the top is 93.
  for (const top of [94, 93, 95]) {
    const w = await press(["paste-tray.select-input"], { claude: true, screen: inputBox("hello world"), scroll: { total: 100, len: 5 }, selection: { start: { row: top + 2, col: 13 }, end: { row: top + 2, col: 13 } } });
    assert.equal(w.ended, null);
    const sel = w.calls.filter(([n, a]) => n === "terminal.select" && a.to).pop();
    assert.ok(sel, `screen top ${top}: nothing was marked`);
    assert.deepEqual([sel[1].at, sel[1].to], [{ row: top + 2, col: 2 }, { row: top + 2, col: 12 }], `screen top ${top}`);
    assert.ok(!sent(w, "ctrl-a"), "the key must not fall through to the program");
  }
});

test("Ctrl+A on a text of several lines, shifted row count: the cursor at the end of the text places it", async () => {
  const w = await press(["paste-tray.select-input"], { claude: true, screen: inputBox("first line", "second"), scroll: { total: 100, len: 6 }, selection: { start: { row: 92 + 3, col: 8 }, end: { row: 92 + 3, col: 8 } } });
  const sel = w.calls.filter(([n, a]) => n === "terminal.select" && a.to).pop();
  assert.deepEqual([sel?.[1].at, sel?.[1].to], [{ row: 94, col: 2 }, { row: 95, col: 7 }]); // usual top would be 93: one row off
});

test("Ctrl+A with the cursor far from the box (a menu, another screen) still goes to the program", async () => {
  const w = await press(["paste-tray.select-input"], { claude: true, screen: inputBox("hello"), scroll: { total: 100, len: 5 }, selection: { start: { row: 60, col: 3 }, end: { row: 60, col: 3 } } });
  assert.ok(sent(w, "ctrl-a"));
});

test("a key that never answers does not hold the keys after it", async () => {
  const w = await press(["paste-tray.select-input", "paste-tray.copy-or-interrupt"], { claude: true, hang: true, selection: { start: { row: 1, col: 1 }, end: { row: 1, col: 1 } } });
  assert.equal(w.ended, null);
  assert.ok(w.waiting, "the loop never came back for the next key");
  assert.ok(w.calls.some(([n]) => n === "terminal.copy" || n === "terminal.send_key"), "the second key did nothing");
});

test("keys.json and the mod agree: every paste-tray key has its handler, and the agreed keys are bound", () => {
  const keys = JSON.parse(fs.readFileSync(new URL("../../home/keys.json", import.meta.url), "utf8"));
  const bound = Object.entries(keys.terminal).filter(([, v]) => typeof v === "string" && v.startsWith("paste-tray.")).map(([k, v]) => [k, v.slice(11)]);
  for (const [k, cmd] of bound) assert.ok(source.includes(`c === "${cmd}"`), `${k} is bound to paste-tray.${cmd}, which the mod does not handle`);
  const want = { "ctrl-a": "select-input", "ctrl-v": "paste", "ctrl-c": "copy-or-interrupt", backspace: "erase-back", delete: "erase-del", down: "down-smart", "shift-left": "mark-left", "shift-right": "mark-right", "shift-up": "mark-start", "shift-down": "mark-end", "ctrl-up": "effort-up", "ctrl-down": "effort-down" };
  assert.deepEqual(Object.fromEntries(bound.filter(([k]) => k in want)), want);
});

// ---- The right-click menu's rows (mods/arp-term-menu; the owner, 2026-12-11: Copy, Paste, Select all) -----------

const selectedAll = (w) => w.calls.some(([n, a]) => n === "terminal.select_all" && a.terminal === "t1");

test("menu Copy copies the marked text, and with nothing marked it never interrupts the program", async () => {
  const marked = await press(["paste-tray.copy"], { selection: { start: { row: 3, col: 1 }, end: { row: 3, col: 9 } } });
  assert.equal(marked.ended, null);
  assert.ok(marked.calls.some(([n]) => n === "terminal.copy"), "the marked text was not copied");
  const none = await press(["paste-tray.copy"]);
  assert.equal(none.ended, null);
  assert.ok(!sent(none, "ctrl-c"), "Copy with nothing marked sent Ctrl+C to the program");
  assert.ok(!none.calls.some(([n]) => n === "terminal.copy"));
  // Ctrl+C itself still interrupts when nothing is marked.
  assert.ok(sent(await press(["paste-tray.copy-or-interrupt"]), "ctrl-c"));
});

test("menu Select all in Claude marks all the text in its input box, as Ctrl+A does", async () => {
  const w = await press(["paste-tray.select-all"], { claude: true, screen: inputBox("hello world"), scroll: { total: 100, len: 5 }, selection: { start: { row: 96, col: 13 }, end: { row: 96, col: 13 } } });
  assert.equal(w.ended, null);
  const sel = w.calls.filter(([n, a]) => n === "terminal.select" && a.to).pop();
  assert.deepEqual([sel?.[1].at, sel?.[1].to], [{ row: 96, col: 2 }, { row: 96, col: 12 }]);
  assert.ok(!selectedAll(w), "with text in the box, only the box is marked");
  assert.ok(!sent(w, "ctrl-a"));
});

test("menu Select all with no input text to mark marks the whole terminal, and never sends Ctrl+A on", async () => {
  const shell = await press(["paste-tray.select-all"]);
  assert.ok(selectedAll(shell), "a plain shell: the screen and its history");
  assert.ok(!sent(shell, "ctrl-a"));
  const empty = await press(["paste-tray.select-all"], { claude: true, screen: inputBox(""), scroll: { total: 100, len: 5 }, selection: { start: { row: 96, col: 2 }, end: { row: 96, col: 2 } } });
  assert.ok(selectedAll(empty), "Claude with an empty box");
  const away = await press(["paste-tray.select-all"], { claude: true, screen: inputBox("hello"), scroll: { total: 100, len: 5 }, selection: { start: { row: 60, col: 3 }, end: { row: 60, col: 3 } } });
  assert.ok(selectedAll(away), "Claude with the cursor outside the box");
  assert.ok(!sent(away, "ctrl-a"));
  // Ctrl+A itself is unchanged: in a plain shell it goes to the program.
  const key = await press(["paste-tray.select-input"]);
  assert.ok(sent(key, "ctrl-a") && !selectedAll(key));
});

// ---- The strip empties when the prompt is sent, also when it is queued (2026-12-15) -------------------------
// Claude shows [Image #N] in its input box after Ctrl+V; sending the prompt empties the box. The agent's
// status stays "working" for a queued prompt, so the old rule (not working -> working) never fired.

const until = async (cond, ms = 1500) => {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((ok) => setTimeout(ok, 5));
  return cond();
};
const strip = (w, t = "t1") => w.mod.st.by[t]?.length ?? 0;
const pasted = (over = {}) => press(["paste-tray.paste"], { claude: true, image: true, ...over });

test("a prompt sent while the agent works (queued) empties the strip", async () => {
  const w = await pasted({ screen: inputBox("look at [Image #1]") });
  assert.equal(strip(w), 1, "the pasted image is on the strip");
  assert.ok(await until(() => w.mod.st.seen.t1), "the mark was never seen in the input box");
  w.screen = inputBox("");
  assert.ok(await until(() => strip(w) === 0), "the strip stayed after the input box emptied");
  assert.equal(w.mod.st.seen.t1, undefined, "seen was not dropped with the strip");
  w.mod.clear("t1");
});

test("the strip stays while the mark is still in the input box", async () => {
  const w = await pasted({ screen: inputBox("look at [Image #1]") });
  assert.ok(await until(() => w.reads >= 3), "the box was not read");
  assert.equal(strip(w), 1);
  w.mod.clear("t1");
});

test("an input box that has not shown the mark yet does not empty the strip", async () => {
  const w = await pasted({ screen: inputBox("") });
  assert.ok(await until(() => w.reads >= 3), "the box was not read");
  assert.equal(strip(w), 1);
  w.mod.clear("t1");
});

test("no input box on screen (a menu) keeps the strip; when the empty box comes back it goes", async () => {
  const w = await pasted({ screen: inputBox("a [Image #1]") });
  assert.ok(await until(() => w.mod.st.seen.t1));
  w.screen = ["  Do you want to proceed?", "  1. Yes"];
  const r = w.reads;
  assert.ok(await until(() => w.reads >= r + 3), "the box was not read");
  assert.equal(strip(w), 1, "a menu is not a sent prompt");
  w.screen = inputBox("");
  assert.ok(await until(() => strip(w) === 0), "the strip stayed after the empty box came back");
  w.mod.clear("t1");
});

test("one read that misses the mark (the box being redrawn) does not empty the strip", async () => {
  const w = await pasted({ screen: inputBox("look at [Image #1]") });
  assert.ok(await until(() => w.mod.st.seen.t1));
  w.once = inputBox(""); // one read sees an empty box; the next sees the text again
  assert.ok(await until(() => w.once === null), "the empty screen was never read");
  const r = w.reads;
  assert.ok(await until(() => w.reads >= r + 3), "the box was not read again");
  assert.equal(strip(w), 1, "one read without the mark emptied the strip");
  w.mod.clear("t1");
});

test("a read that never answers does not stop the look at the input box", async () => {
  const w = await pasted({ screen: inputBox("look at [Image #1]") });
  assert.ok(await until(() => w.mod.st.seen.t1));
  w.hang = true;
  const r = w.reads;
  assert.ok(await until(() => w.reads >= r + 2, 3000), "after a read that hung, the box was not read again");
  w.hang = false;
  w.screen = inputBox("");
  assert.ok(await until(() => strip(w) === 0, 3000), "the strip stayed after the hung read");
  w.mod.clear("t1");
});

test("a mark wrapped over two lines counts", async () => {
  const w = await pasted({ screen: inputBox("some words [Image", "#1] more") });
  assert.ok(await until(() => w.mod.st.seen.t1), "the wrapped mark was not seen");
  const r = w.reads;
  assert.ok(await until(() => w.reads >= r + 3));
  assert.equal(strip(w), 1);
  w.mod.clear("t1");
});

test("when no strip is left the terminal is no longer read", async () => {
  const w = await pasted({ screen: inputBox("[Image #1]") });
  assert.ok(await until(() => w.mod.st.seen.t1));
  w.mod.clear("t1");
  await new Promise((ok) => setTimeout(ok, 60)); // a read already under way may still finish
  const r = w.reads;
  await new Promise((ok) => setTimeout(ok, 150));
  assert.equal(w.reads, r, "the terminal was read with no strip");
  assert.equal(w.mod.watching, false, "the loop is still running");
});

test("a terminal that is not Claude is never read for this", async () => {
  const w = await pasted({ claude: false, screen: inputBox("[Image #1]") });
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal(w.reads, 0, "hc read ran for a program that is not Claude");
  assert.equal(strip(w), 1);
  w.mod.clear("t1");
});

test("focus moving away right after sending: the strip still goes (one parting look)", async () => {
  const w = await pasted({ screen: inputBox("[Image #1]") });
  assert.ok(await until(() => w.mod.st.seen.t1));
  w.focus = "t2";
  w.screen = inputBox("");
  assert.ok(await until(() => strip(w) === 0), "the strip stayed after focus moved away");
  w.mod.clear("t1");
});

test("the old rule holds: an agent going from waiting to working empties its strip", async () => {
  const w = await pasted({ status: "idle", screen: inputBox("[Image #1]") });
  w.mod.sweep(); // records "idle"
  assert.equal(strip(w), 1);
  w.status = "working";
  w.mod.sweep(); // render() calls sweep() first; called directly here: render builds gpui elements the stand-in only fakes
  assert.equal(strip(w), 0);
  assert.equal(w.mod.st.seen.t1, undefined);
  w.mod.clear("t1");
});

test("after the x on the last thumbnail and a new paste, the strip waits for the new mark", async () => {
  const w = await pasted({ screen: inputBox("[Image #1]") });
  assert.ok(await until(() => w.mod.st.seen.t1));
  w.mod.removeImage("t1", 0);
  assert.equal(strip(w), 0);
  assert.equal(w.mod.st.seen.t1, undefined, "seen was kept after the strip went");
  w.screen = inputBox(""); // the mark is gone from the box, the new one is not drawn yet
  await w.mod.paste(w.cx);
  assert.equal(strip(w), 1);
  const r = w.reads;
  assert.ok(await until(() => w.reads >= r + 3), "the box was not read");
  assert.equal(strip(w), 1, "the strip went before the new mark was seen");
  w.mod.clear("t1");
});
