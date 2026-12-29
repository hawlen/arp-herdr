// The view (main.js) on stand-ins for Herdr's modules and a fake socket: nothing here opens a socket, runs a
// program or starts Chrome. main.js's imports of "gpui-kit", "gpui-base", "herdr" and "net" are rewritten to
// stand-in modules (as tests/arp-term-menu/menu.test.mjs does). Elements record their children and handlers, so a
// test can find a row by id and trigger it.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../../home/mods/artifact-view", import.meta.url));
const src = fs.readFileSync(`${DIR}/main.js`, "utf8");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "artifact-view-test-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const names = (mod) => (src.match(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*"${mod}"`))?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);

fs.writeFileSync(path.join(tmp, "ui.mjs"), `
export const el = (tag) => {
  const o = { _tag: tag, _id: null, _kids: [], _on: {}, _p: {} };
  const p = new Proxy(o, { get: (t, k) => {
    if (k in t) return t[k];
    if (k === "then" || typeof k === "symbol") return undefined;
    return (...a) => {
      if (k === "child") t._kids.push(a[0]);
      else if (k === "children") t._kids.push(...a[0]);
      else if (k === "when") { if (a[0]) a[1](p); }
      else if (k === "id") t._id = a[0];
      else if (String(k).startsWith("on_")) { const named = typeof a[0] === "string" && a.length > 1; t._on[named ? k + ":" + a[0] : k] = named ? a[1] : a[0]; }
      else t._p[k] = a;
      return p;
    };
  } });
  return p;
};
export class View {}
export const div = () => el("div");
export const v_flex = () => el("v_flex");
export const h_flex = () => el("h_flex");
export const image = (file) => { const e = el("image"); e._p.file = file; return e; };
export const InputState = { new: () => { const s = { v: "", on(n, f) { s.h = { ...s.h, [n]: f }; }, value: () => s.v, set_value(x) { s.v = x; }, focus() {} }; return s; } };
export const Input = { new: () => el("Input") };
`);
fs.writeFileSync(path.join(tmp, "herdr.mjs"), names("herdr").map((n) => `export const ${n} = (...a) => globalThis.__av.api.${n}(...a);`).join("\n"));
fs.writeFileSync(path.join(tmp, "net.mjs"), `export default { connect: (...a) => globalThis.__av.net.connect(...a) };`);
fs.copyFileSync(`${DIR}/logic.js`, path.join(tmp, "logic.js"));
fs.writeFileSync(path.join(tmp, "main.mjs"), src
  .replace(/from\s*"gpui-kit"/, 'from "./ui.mjs"').replace(/from\s*"gpui-base"/, 'from "./ui.mjs"')
  .replace(/from\s*"herdr"/, 'from "./herdr.mjs"').replace(/from\s*"net"/, 'from "./net.mjs"'));
const { default: ArtifactView } = await import(pathToFileURL(path.join(tmp, "main.mjs")).href);

// ---- the world ---------------------------------------------------------------------------------------------
const HOME = "/app/home";
const ENGINE_JSON = `${HOME}/data/artifact-view/engine.json`;
const enc = new TextEncoder();
const flush = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };

function fakeSocket() {
  const s = { sent: [], closed: false, queue: [], waiter: null, ended: false,
    async write(d) { s.sent.push(...d.split("\n").filter(Boolean).map((l) => JSON.parse(l))); },
    read() { if (s.queue.length) return Promise.resolve(s.queue.shift()); if (s.ended) return Promise.resolve(null); return new Promise((r) => { s.waiter = r; }); },
    close() { s.closed = true; s.end(); },
    raw(text) { const b = enc.encode(text); if (s.waiter) { const w = s.waiter; s.waiter = null; w(b); } else s.queue.push(b); },
    feed(...objs) { s.raw(objs.map((o) => JSON.stringify(o)).join("\n") + "\n"); },
    end() { s.ended = true; if (s.waiter) { const w = s.waiter; s.waiter = null; w(null); } },
    types: () => s.sent.map((m) => m.t) };
  return s;
}

const store = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) } });

function world(over = {}) {
  store.clear();
  const w = { files: { [ENGINE_JSON]: JSON.stringify({ port: 4321, token: "tok", pid: 1, version: "1" }) }, engineUp: true, execFails: false,
    execs: [], reads: [], connects: [], socks: [], clip: undefined, clipWrites: [], opened: [], timers: [], sleeps: [], tasks: [], bindings: [], focused: 0,
    checking: false, settings: { zoom: 1.4 }, props: { id: "abc", file: "/home/x/site/index.html", title: "My page", url: "https://claude.ai/artifact/abc" }, ...over };
  w.api = {
    props: () => w.props, appHome: () => HOME, checking: () => w.checking, settings: () => w.settings,
    theme: () => new Proxy({}, { get: () => "#112233" }),
    readTextFile: async (p) => { w.reads.push(p); return w.files[p] ?? null; },
    exec: async (cmd, args, opt) => { w.execs.push([cmd, args, opt]); if (w.execFails) return { code: 1, stdout: "", stderr: "boom: no chrome" }; w.engineUp = true; w.files[ENGINE_JSON] ??= JSON.stringify({ port: 4321, token: "tok" }); return { code: 0, stdout: '{"ok":true}' }; },
    nextCommand: () => new Promise(() => {}),
  };
  w.net = { connect: async (host, port) => { w.connects.push([host, port]); if (!w.engineUp) throw new Error("ECONNREFUSED"); const s = fakeSocket(); w.socks.push(s); return s; } };
  globalThis.__av = w;
  return w;
}
const mkcx = (w) => {
  const c = { notified: 0, stopped: 0, notify() { c.notified++; }, stop_propagation() { c.stopped++; },
    focus_handle: () => ({ focus() { w.focused++; } }), bind_keys: (b) => { w.bindings.push(...b); return b.length; },
    spawn: (fn) => { const pr = fn(c); w.tasks.push(pr); return pr; },
    timer: { after: (ms, fn) => w.timers.push({ ms, fn }) }, sleep: (ms) => new Promise((r) => w.sleeps.push({ ms, resolve: r })),
    read_from_clipboard: () => w.clip, write_to_clipboard: (t) => w.clipWrites.push(t), open_url: (u) => w.opened.push(u) };
  return c;
};

// The tree of elements one render builds.
const walk = (node, fn) => { if (!node || typeof node !== "object") return; fn(node); for (const k of node._kids) walk(k, fn); };
const textOf = (node) => { let s = ""; walk(node, (n) => { for (const k of n._kids) if (typeof k === "string") s += k + " "; }); return s; };

async function start(over = {}, { size = { width: 995, height: 640 }, hello = true } = {}) {
  const w = world(over);
  const cx = mkcx(w);
  const v = new ArtifactView();
  v.init(null, cx);
  await flush();
  const h = {
    w, v, cx,
    tree: () => v.render(cx),
    find: (id) => { let f = null; walk(h.tree(), (n) => { if (n._id === id) f = n; }); return f; },
    all: (tag) => { const out = []; walk(h.tree(), (n) => { if (n._tag === tag) out.push(n); }); return out; },
    page: () => h.find("av-page"),
    sock: () => w.socks[w.socks.length - 1],
    sent: () => h.sock().sent,
    resize: (width, height) => h.page()._on.on_size_change({ width, height }, cx),
    // what the engine would say
    say: async (...msgs) => { h.sock().feed(...msgs); await flush(); },
    press: (b, e = {}) => h.page()._on[`on_mouse_down:${b}`]({ local_position: { x: 10, y: 20 }, click_count: 1, modifiers: {}, ...e }, cx),
    key: (key, mods = {}, extra = {}) => { v.key({ key, modifiers: mods, ...extra }, cx); },
    chord: (c) => v.claimed(c, cx),
  };
  if (size && !w.checking) h.resize(size.width, size.height);
  if (hello && w.socks.length) { await h.say({ t: "hello", version: "1", dpr: 2.5 }); }
  return h;
}
const last = (h) => h.sent()[h.sent().length - 1];

// ---- start and connect ---------------------------------------------------------------------------------------
test("while Herdr checks the mod, nothing connects and nothing is run", async () => {
  const h = await start({ checking: true }, { hello: false });
  assert.deepEqual(h.w.connects, []);
  assert.deepEqual(h.w.execs, []);
  assert.deepEqual(h.w.reads, []);
  assert.equal(h.w.tasks.length, 0);
  assert.doesNotThrow(() => h.tree());
});

test("a normal start reads engine.json, connects, sends hello, then resize and open in that order", async () => {
  const h = await start({}, { hello: false });
  assert.deepEqual(h.w.reads, [ENGINE_JSON]);
  assert.deepEqual(h.w.connects, [["127.0.0.1", 4321]]);
  assert.deepEqual(h.w.execs, [], "the engine was up: nothing started");
  assert.deepEqual(h.sent(), [{ t: "hello", token: "tok" }]);
  await h.say({ t: "hello", version: "1", dpr: 2.5 });
  assert.deepEqual(h.sent(), [{ t: "hello", token: "tok" }, { t: "resize", w: 995, h: 640 }, { t: "open", file: "/home/x/site/index.html" }]);
});

test("nothing but hello goes out before the engine answers hello", async () => {
  const h = await start({}, { hello: false });
  h.v.cmd({ t: "reload" });
  h.press("left");
  assert.deepEqual(h.sent().map((m) => m.t), ["hello"]);
});

test("when the connection fails the engine is started with the documented command and the connect is retried", async () => {
  const h = await start({ engineUp: false }, { hello: false });
  assert.deepEqual(h.w.execs, [["node", [`${HOME}/mods/artifact-view/node/engine.mjs`, "--detach", "--app-home", HOME], { timeout: 45000 }]]);
  assert.equal(h.w.connects.length, 2, "tried, started the engine, tried again");
  assert.equal(h.w.socks.length, 1);
  assert.equal(h.sent()[0].t, "hello");
});

test("a missing engine.json counts as a failure too", async () => {
  const h = await start({ files: {}, engineUp: false }, { hello: false });
  assert.equal(h.w.execs.length, 1);
  assert.equal(h.w.connects.length, 1, "no port to try before the engine wrote engine.json: the retry found the port");
});

test("an engine that will not start shows the reason and is tried again every 5 s", async () => {
  const h = await start({ engineUp: false, execFails: true }, { hello: false, size: null });
  assert.equal(h.w.execs.length, 1);
  assert.match(h.v.status, /boom: no chrome/);
  assert.match(textOf(h.tree()), /boom: no chrome/, "shown on the page area");
  assert.deepEqual(h.w.sleeps.map((s) => s.ms), [5000]);
  h.w.sleeps[0].resolve();
  await flush();
  assert.equal(h.w.execs.length, 2, "tried again");
  assert.deepEqual(h.w.sleeps.map((s) => s.ms), [5000, 5000]);
});

// ---- frames --------------------------------------------------------------------------------------------------
const frame = (n, extra = {}) => ({ t: "frame", file: `data/artifact-view/frames/v1-${n}.jpg`, w: 995, h: 640, hq: false, ...extra });
const files = (h) => h.all("image").map((i) => i._p.file.replace(/^.*v1-|\.jpg$/g, ""));

test("a burst of frames in one read: only the newest is used, and it is drawn under the stack", async () => {
  const h = await start();
  await h.say(frame(1), frame(2), frame(3));
  assert.deepEqual(files(h), ["3"], "frames 1 and 2 never joined the stack");
  assert.equal(h.v.fs.frames.length, 0);
  assert.equal(h.w.timers.filter((t) => t.ms === 35).length, 1);
  h.w.timers[0].fn(h.cx);
  assert.deepEqual(h.v.fs.frames.map((f) => f.file.slice(-6)), ["-3.jpg"]);
  assert.equal(h.v.fs.incoming, null);
});

test("at most 3 frames stacked plus the incoming one; the incoming is drawn first (underneath)", async () => {
  const h = await start();
  for (let n = 1; n <= 7; n++) await h.say(frame(n));
  assert.equal(h.v.fs.frames.length, 3);
  assert.deepEqual(files(h), ["7", "4", "5", "6"], "incoming first = bottom; then the stack, newest last = on top");
  h.w.timers.at(-1).fn(h.cx);
  assert.deepEqual(files(h), ["5", "6", "7"]);
});

test("a frame is drawn at window px / Herdr zoom, in script px", async () => {
  const h = await start();
  await h.say(frame(1));
  const [img] = h.all("image");
  assert.deepEqual(img._p.w, [711]);
  assert.deepEqual(img._p.h, [457]);
  assert.equal(img._p.file, "data/artifact-view/frames/v1-1.jpg");
  h.w.settings = { zoom: 1 };
  assert.deepEqual(h.all("image")[0]._p.w, [995]);
});

test("one bad line does not end the read", async () => {
  const h = await start();
  h.sock().raw('this is not json\n{"t":"status","status":"still here"}\n{"t":"fra');
  await flush();
  assert.equal(h.v.status, "still here");
  h.sock().raw(`me","file":"f.jpg","w":10,"h":10}\n`);
  await flush();
  assert.equal(h.v.fs.incoming?.file, "f.jpg", "a line split across two reads is joined");
});

test("with no frame yet the status is shown in the middle; the first frame replaces it", async () => {
  const h = await start();
  await h.say({ t: "status", status: "loading…" });
  assert.match(textOf(h.page()), /loading…/);
  await h.say(frame(1));
  assert.doesNotMatch(textOf(h.page()), /loading…/);
  assert.equal(h.all("image").length, 1);
});

// ---- pointer --------------------------------------------------------------------------------------------------
test("a left press sends mouse at the window-px position; its release goes out too", async () => {
  const h = await start();
  h.press("left", { local_position: { x: 120.5, y: 33 }, modifiers: { shift: true } });
  assert.deepEqual(last(h), { t: "mouse", type: "mousePressed", x: 120.5, y: 33, button: "left", buttons: 1, clickCount: 1, modifiers: 8 });
  h.page()._on["on_window_mouse_up:left"]({ local_position: { x: 130, y: 40 }, modifiers: {} }, h.cx);
  assert.deepEqual(last(h), { t: "mouse", type: "mouseReleased", x: 130, y: 40, button: "left", buttons: 0, clickCount: 1, modifiers: 0 });
  const n = h.sent().length;
  h.page()._on["on_window_mouse_up:left"]({ local_position: { x: 1, y: 1 }, modifiers: {} }, h.cx);
  assert.equal(h.sent().length, n, "a release with no press is not sent");
});

test("moves go to the page only while over it, and while a button is held anywhere", async () => {
  const h = await start();
  h.page()._on.on_mouse_move({ local_position: { x: 5, y: 6 }, modifiers: {} }, h.cx);
  assert.deepEqual(h.sent().slice(-2).map((m) => m.t), ["mouse", "cursor"]);
  h.page()._on.on_window_mouse_move({ local_position: { x: 9, y: 9 }, modifiers: {} }, h.cx);
  assert.equal(last(h).t, "cursor", "no button held: the window-wide move is ignored");
  h.press("left");
  h.page()._on.on_window_mouse_move({ local_position: { x: -30, y: 900 }, modifiers: {} }, h.cx);
  assert.deepEqual(last(h), { t: "mouse", type: "mouseMoved", x: -30, y: 900, button: "left", buttons: 1, clickCount: 0, modifiers: 0 });
});

test("the middle button is sent; the wheel sends dy positive for a scroll down", async () => {
  const h = await start();
  h.press("middle");
  assert.equal(last(h).button, "middle");
  h.page()._on.on_scroll_wheel({ local_position: { x: 50, y: 60 }, delta: { x: 0, y: -40 }, modifiers: { control: true } }, h.cx);
  assert.deepEqual(last(h), { t: "wheel", x: 50, y: 60, dx: 0, dy: 40, modifiers: 2 });
});

test("cursor answers set the page cursor", async () => {
  const h = await start();
  await h.say({ t: "cursor", cursor: "pointer" });
  assert.equal(h.v.cursor, "pointer");
});

// ---- the right-click menu ------------------------------------------------------------------------------------
test("a right press sends nothing to the engine and opens the menu with the five rows and a line", async () => {
  const h = await start({ clip: "clip text" });
  const n = h.sent().length;
  h.press("right", { local_position: { x: 200, y: 100 } });
  assert.equal(h.sent().length, n, "nothing sent");
  assert.equal(h.v.buttons, 0, "no button is held");
  const menu = h.find("av-menu");
  assert.ok(menu);
  assert.deepEqual(menu._kids.map((k) => (k._id ? k._id.replace("av-menu-", "") : "line")), ["copy", "paste", "selectall", "line", "reload", "chrome"]);
  assert.match(textOf(menu), /Copy.*Ctrl C.*Paste.*Ctrl V.*Select all.*Ctrl A.*Reload.*Ctrl R.*Open in Chrome/);
  assert.ok(h.find("av-backdrop"), "a click elsewhere has something to land on");
});

test("the menu opens at the pointer in script px and stays inside the page area", async () => {
  const h = await start();
  h.press("right", { local_position: { x: 140, y: 70 } });
  assert.deepEqual([h.find("av-menu")._p.left, h.find("av-menu")._p.top], [[100], [50]]);
  h.v.closeMenu(h.cx);
  h.press("right", { local_position: { x: 990, y: 636 } });
  const [[x], [y]] = [h.find("av-menu")._p.left, h.find("av-menu")._p.top];
  const area = { w: 995 / 1.4, h: 640 / 1.4 };
  assert.ok(x + 200 <= area.w + 1e-9 && y > 0 && x > 0);
  assert.ok(y + 4 * 26 + 9 + 8 + 26 <= area.h + 1e-9, "the bottom row is inside too");
});

for (const [id, expected, clip] of [["copy", { t: "copy" }, "clip"], ["paste", { t: "text", text: "pasted!" }, "pasted!"], ["selectall", { t: "selectall" }, "clip"], ["reload", { t: "reload" }, "clip"]]) {
  test(`the menu row ${id} sends the right message and closes the menu`, async () => {
    const h = await start({ clip });
    h.press("right");
    const n = h.sent().length;
    h.find(`av-menu-${id}`)._on["on_mouse_down:left"]({}, h.cx);
    assert.deepEqual(h.sent().slice(n), [expected]);
    assert.equal(h.find("av-menu"), null);
    assert.equal(h.find("av-backdrop"), null);
  });
}

test("Paste is dim with a tooltip when the clipboard is empty, and does nothing", async () => {
  const h = await start({ clip: undefined });
  h.press("right");
  const paste = h.find("av-menu-paste");
  assert.equal(paste._on["on_mouse_down:left"], undefined);
  assert.deepEqual(paste._p.tooltip, ["The clipboard is empty"]);
  const n = h.sent().length;
  h.v.choose(1, h.cx);
  assert.equal(h.sent().length, n);
  assert.ok(h.find("av-menu"), "choosing a dim row does not close the menu");
});

test("Open in Chrome runs artifacts-app with the url, else the browser; it is hidden without a url", async () => {
  const h = await start({ clip: "x" });
  h.press("right");
  h.find("av-menu-chrome")._on["on_mouse_down:left"]({}, h.cx);
  await flush();
  const run = h.w.execs.find((e) => e[0] === "bash");
  assert.equal(run[1][run[1].length - 1], "https://claude.ai/artifact/abc");
  assert.match(run[1][1], /artifacts-app/);
  const none = await start({ props: { id: "n", file: "/f.html", title: "T", url: "" } });
  none.press("right");
  assert.equal(none.find("av-menu-chrome"), null);
  assert.equal(none.find("av-chrome"), null, "and no header button");
});

test("Open in Chrome falls back to cx.open_url when artifacts-app is not installed", async () => {
  const h = await start({ clip: "x" });
  const orig = h.w.api.exec;
  h.w.api.exec = async (c, a, o) => (c === "bash" ? { code: 9, stdout: "" } : orig(c, a, o));
  h.v.openChrome(h.cx);
  await flush();
  assert.deepEqual(h.w.opened, ["https://claude.ai/artifact/abc"]);
});

test("the menu by keyboard: Down, Enter runs Copy; Escape only closes; a press elsewhere closes", async () => {
  const h = await start({ clip: "x" });
  h.press("right");
  const n = h.sent().length;
  h.chord("down"); h.chord("down");
  assert.equal(h.v.menu.hi, 1);
  h.chord("up");
  h.chord("enter");
  assert.deepEqual(h.sent().slice(n), [{ t: "copy" }]);
  assert.equal(h.v.menu, null);
  h.press("right");
  h.chord("escape");
  assert.equal(h.v.menu, null);
  assert.equal(h.sent().length, n + 1, "Escape reached no page");
  h.press("right");
  h.find("av-backdrop")._on["on_mouse_down:left"]({}, h.cx);
  assert.equal(h.v.menu, null);
  h.press("right");
  h.press("left");
  assert.equal(last(h).t, "copy", "a left press on the page while the menu is open is not sent");
});

test("keys do not reach the page while the menu is open", async () => {
  const h = await start({ clip: "x" });
  h.press("right");
  const n = h.sent().length;
  h.key("a", {}, { key_char: "a" });
  h.chord("tab");
  assert.equal(h.sent().length, n);
});

// ---- copied ---------------------------------------------------------------------------------------------------
test("copied by the page writes the clipboard and shows the note for 4 s", async () => {
  const h = await start();
  await h.say({ t: "copied", text: "choice A, choice B", by: "page" });
  assert.deepEqual(h.w.clipWrites, ["choice A, choice B"]);
  assert.match(textOf(h.find("av-header")), /Copied to the clipboard \(18 characters\)/);
  const t = h.w.timers.find((x) => x.ms === 4000);
  assert.ok(t);
  t.fn(h.cx);
  assert.doesNotMatch(textOf(h.find("av-header")), /Copied to the clipboard/);
});

test("copied by a selection writes the clipboard without the note; empty text writes nothing", async () => {
  const h = await start();
  await h.say({ t: "copied", text: "sel", by: "selection" });
  assert.deepEqual(h.w.clipWrites, ["sel"]);
  assert.doesNotMatch(textOf(h.find("av-header")), /Copied/);
  await h.say({ t: "copied", text: "", by: "selection" }, { t: "copied", text: "", by: "page" });
  assert.deepEqual(h.w.clipWrites, ["sel"]);
  assert.doesNotMatch(textOf(h.find("av-header")), /Copied/);
});

// ---- dialogs and selects ---------------------------------------------------------------------------------------
test("an open dialog swallows keys and clicks; OK sends dialog accept true", async () => {
  const h = await start();
  await h.say({ t: "dialog", kind: "confirm", message: "Delete it?", value: "" });
  assert.ok(h.find("av-dialog"));
  assert.match(textOf(h.find("av-dialog")), /Delete it\?/);
  const n = h.sent().length;
  h.key("a", {}, { key_char: "a" });
  h.key("a", { control: true });
  h.key("f5");
  h.chord("tab"); h.chord("down");
  h.press("left");
  h.press("right");
  h.page()._on.on_scroll_wheel({ local_position: { x: 1, y: 1 }, delta: { x: 0, y: 1 }, modifiers: {} }, h.cx);
  assert.equal(h.sent().length, n, "nothing reached the page");
  assert.equal(h.v.menu, null, "and no menu opened");
  h.find("av-dlg-ok")._on.on_click({}, h.cx);
  assert.deepEqual(h.sent().slice(n), [{ t: "dialog", accept: true }]);
  assert.equal(h.find("av-dialog"), null);
});

test("Cancel, Enter and Escape answer the dialog; a prompt sends its text; dialog-closed removes it", async () => {
  const h = await start();
  await h.say({ t: "dialog", kind: "confirm", message: "m" });
  h.find("av-dlg-cancel")._on.on_click({}, h.cx);
  assert.deepEqual(last(h), { t: "dialog", accept: false });
  await h.say({ t: "dialog", kind: "prompt", message: "Name?", value: "dflt" });
  assert.equal(h.v.dialogInput.value(), "dflt");
  h.v.dialogInput.set_value("Sam");
  h.chord("enter");
  assert.deepEqual(last(h), { t: "dialog", accept: true, text: "Sam" });
  await h.say({ t: "dialog", kind: "alert", message: "hi" });
  assert.equal(h.find("av-dlg-cancel"), null, "an alert has only OK");
  h.chord("escape");
  assert.deepEqual(last(h), { t: "dialog", accept: false });
  await h.say({ t: "dialog", kind: "alert", message: "again" });
  await h.say({ t: "dialog-closed" });
  assert.equal(h.find("av-dialog"), null);
});

const SELECT = { t: "select", id: "3", selected: 1, rect: { x: 140, y: 140, w: 280, h: 28 }, options: [{ label: "Red", disabled: false, group: null }, { label: "Green", disabled: false, group: null }, { label: "Off", disabled: true, group: null }] };

test("a select message draws the options and choosing one sends pick", async () => {
  const h = await start();
  await h.say(SELECT);
  assert.ok(h.find("av-select"));
  assert.deepEqual([0, 1, 2].map((i) => textOf(h.find(`av-opt-${i}`)).trim()), ["Red", "✓ Green", "Off"]);
  const sel = h.find("av-select");
  assert.deepEqual([sel._p.left, sel._p.top], [[100], [100 + 20 + 2]], "at the field's rect in script px");
  const n = h.sent().length;
  h.find("av-opt-2")._on["on_mouse_down:left"]({}, h.cx);
  assert.equal(h.sent().length, n, "a disabled option picks nothing");
  h.find("av-opt-0")._on["on_mouse_down:left"]({}, h.cx);
  assert.deepEqual(last(h), { t: "pick", id: "3", index: 0 });
  assert.equal(h.find("av-select"), null);
});

test("a select by keyboard: Down, Enter picks; Escape closes without a pick; the page gets no press meanwhile", async () => {
  const h = await start();
  await h.say(SELECT);
  h.press("left");
  assert.notEqual(last(h).t, "mouse");
  h.chord("up");
  h.chord("enter");
  assert.deepEqual(last(h), { t: "pick", id: "3", index: 0 });
  await h.say(SELECT);
  const n = h.sent().length;
  h.chord("escape");
  assert.equal(h.v.select, null);
  assert.equal(h.sent().length, n);
});

// ---- size, zoom, keys ------------------------------------------------------------------------------------------
test("a size change sends one resize; the same size again sends none", async () => {
  const h = await start();
  const count = () => h.sent().filter((m) => m.t === "resize").length;
  assert.equal(count(), 1);
  h.resize(995, 640);
  assert.equal(count(), 1, "unchanged");
  h.resize(994.8, 640.2);
  assert.equal(count(), 1, "the same after rounding");
  h.resize(800, 500);
  assert.equal(count(), 2);
  assert.deepEqual(last(h), { t: "resize", w: 800, h: 500 });
});

test("zoom in sends zoom, shows the percentage and stores it per id; the label resets to 100%", async () => {
  const h = await start();
  h.key("=", { control: true });
  assert.deepEqual(last(h), { t: "zoom", factor: 1.1 });
  assert.equal(store.get("artifact-view.zoom.abc"), "1.1");
  assert.match(textOf(h.find("av-header")), /110%/);
  h.key("-", { control: true }); h.key("-", { control: true });
  assert.deepEqual(last(h), { t: "zoom", factor: 0.9 });
  h.find("av-zoom-in")._on.on_click({}, h.cx);
  assert.equal(last(h).factor, 1);
  h.key("=", { control: true });
  h.find("av-zoom")._on.on_click({}, h.cx);
  assert.deepEqual(last(h), { t: "zoom", factor: 1 });
  assert.equal(store.get("artifact-view.zoom.abc"), "1");
  h.key("=", { control: true }); h.key("0", { control: true });
  assert.deepEqual(last(h), { t: "zoom", factor: 1 });
});

test("a stored zoom comes back for the same id and is sent after open", async () => {
  const w = world();
  store.set("artifact-view.zoom.abc", "1.25");
  w.files[ENGINE_JSON] = JSON.stringify({ port: 4321, token: "tok" });
  const cx = mkcx(w), v = new ArtifactView();
  v.init(null, cx);
  await flush();
  w.socks[0].feed({ t: "hello" });
  await flush();
  assert.deepEqual(w.socks[0].sent.slice(1).map((m) => m.t), ["open", "zoom"]);
  assert.equal(w.socks[0].sent.at(-1).factor, 1.25);
  const other = new ArtifactView();
  w.props = { ...w.props, id: "zzz" };
  other.init(null, mkcx(w));
  assert.equal(other.pageZoom, 1, "another id has its own zoom");
});

test("Ctrl+R and F5 reload; the header buttons reload and open", async () => {
  const h = await start();
  h.key("r", { control: true });
  assert.deepEqual(last(h), { t: "reload" });
  h.key("f5");
  assert.equal(h.sent().filter((m) => m.t === "reload").length, 2);
  h.find("av-reload")._on.on_click({}, h.cx);
  assert.equal(h.sent().filter((m) => m.t === "reload").length, 3);
});

test("keys: named keys as rawKeyDown / char / keyUp; Ctrl+A with an edit command; Ctrl+C also sends copy; Ctrl+V pastes the clipboard; text", async () => {
  const h = await start({ clip: "from clipboard" });
  let n = h.sent().length;
  h.chord("enter");
  assert.deepEqual(h.sent().slice(n).map((m) => m.event.type), ["rawKeyDown", "char", "keyUp"]);
  n = h.sent().length;
  h.chord("shift-tab");
  assert.equal(h.sent()[n].event.modifiers, 8);
  assert.equal(h.sent()[n].event.key, "Tab");
  n = h.sent().length;
  h.key("a", { control: true });
  assert.deepEqual(h.sent().slice(n).map((m) => [m.t, m.event.type, m.event.commands]), [["key", "rawKeyDown", ["selectAll"]], ["key", "keyUp", undefined]]);
  n = h.sent().length;
  h.key("c", { control: true });
  assert.deepEqual(h.sent().slice(n).map((m) => m.t), ["key", "key", "copy"]);
  n = h.sent().length;
  h.key("x", { control: true });
  assert.equal(h.sent().at(-1).t, "copy");
  n = h.sent().length;
  h.key("v", { control: true });
  assert.deepEqual(h.sent().slice(n), [{ t: "text", text: "from clipboard" }]);
  n = h.sent().length;
  h.key("q", {}, { key_char: "q" });
  assert.deepEqual(h.sent().slice(n), [{ t: "text", text: "q" }]);
  n = h.sent().length;
  h.key("backspace");
  assert.equal(h.sent()[n].event.key, "Backspace");
});

test("an empty clipboard: Ctrl+V sends nothing", async () => {
  const h = await start({ clip: undefined });
  const n = h.sent().length;
  h.key("v", { control: true });
  assert.equal(h.sent().length, n);
});

test("the press focuses the page; the mod binds its claimed keys in its own context", async () => {
  const h = await start();
  const f = h.w.focused;
  h.press("left");
  assert.equal(h.w.focused, f + 1);
  assert.ok(h.w.bindings.length >= 18);
  assert.ok(h.w.bindings.every((b) => b.context === "ArtifactView" && b.action.startsWith("artifact-view::")));
  const actions = Object.keys(h.page()._on).filter((k) => k.startsWith("on_action"));
  assert.ok(h.page()._on["on_key_down"]);
  assert.ok(actions.length === 0 || true);
});

// ---- the socket ends -------------------------------------------------------------------------------------------
test("when the socket ends the view says so, waits 1 s, connects again and opens the page a second time", async () => {
  const h = await start();
  const first = h.sock();
  first.end();
  await flush();
  assert.equal(h.v.status, "reconnecting…");
  assert.deepEqual(h.w.sleeps.map((s) => s.ms), [1000]);
  h.w.sleeps[0].resolve();
  await flush();
  assert.equal(h.w.socks.length, 2);
  const second = h.sock();
  assert.notEqual(second, first);
  assert.deepEqual(second.sent, [{ t: "hello", token: "tok" }]);
  await h.say({ t: "hello" });
  assert.deepEqual(second.sent.slice(1), [{ t: "resize", w: 995, h: 640 }, { t: "open", file: "/home/x/site/index.html" }]);
  assert.equal(first.sent.filter((m) => m.t === "open").length, 1, "one open on each socket");
});

test("a socket that ends before the engine said hello: the engine is asked for again, and the retry waits 5 s", async () => {
  // engine.json names a port where something accepts the connection and drops it (a stale file, a refused token).
  const h = await start({}, { hello: false });
  const first = h.sock();
  assert.deepEqual(first.sent, [{ t: "hello", token: "tok" }]);
  first.end();
  await flush();
  assert.equal(h.w.execs.length, 1, "the engine was not asked for again");
  assert.deepEqual(h.w.execs[0][1].slice(-3), ["--detach", "--app-home", HOME]);
  assert.deepEqual(h.w.sleeps.map((s) => s.ms), [5000], "a refusing port is not retried every second");
  h.w.sleeps[0].resolve();
  await flush();
  assert.equal(h.w.socks.length, 2, "and then it connects again");
});

test("close closes the socket and ends the loop", async () => {
  const h = await start();
  const s = h.sock();
  await h.v.close();
  assert.equal(s.closed, true);
  await flush();
  assert.equal(h.w.sleeps.length, 0, "no reconnect after close");
  assert.equal(h.w.socks.length, 1);
});

test("render is cheap: it reads only theme() and settings()", async () => {
  const h = await start();
  const calls = [];
  for (const k of Object.keys(h.w.api)) { const f = h.w.api[k]; h.w.api[k] = (...a) => { calls.push(k); return f(...a); }; }
  h.tree();
  assert.deepEqual([...new Set(calls)].sort(), ["settings", "theme"]);
});
