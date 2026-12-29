// The two halves together: the real view (main.js, on stand-ins for Herdr's modules) talking over a real socket
// to the real engine (node/engine.mjs) driving a real hidden Chrome. Nothing is faked on the wire.
// Run: node --test tests/artifact-view/together.test.mjs
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import nodeNet from "node:net";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";

const STAGE = fileURLToPath(new URL("../../home/mods/artifact-view", import.meta.url));
const FIXTURE = fileURLToPath(new URL("./fixtures/interactive.html", import.meta.url));
const src = fs.readFileSync(`${STAGE}/main.js`, "utf8");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "artifact-view-together-"));   // the stand-in modules
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "artifact-view-home-"));        // the app home the engine writes into
fs.mkdirSync(path.join(HOME, "mods/artifact-view"), { recursive: true });
fs.symlinkSync(`${STAGE}/node`, path.join(HOME, "mods/artifact-view/node"));
const ENGINE = path.join(HOME, "mods/artifact-view/node/engine.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(pred, ms = 15000, what = "condition") {
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await pred(); } catch { v = false; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timeout after ${ms} ms waiting for ${what}`);
    await sleep(50);
  }
}

// ---- stand-in modules (same technique as view.test.mjs) ----------------------------------------------------
const names = (mod) => (src.match(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*"${mod}"`))?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
fs.writeFileSync(path.join(work, "ui.mjs"), `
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
export const InputState = { new: () => { const s = { v: "", on() {}, value: () => s.v, set_value(x) { s.v = x; }, focus() {} }; return s; } };
export const Input = { new: () => el("Input") };
`);
fs.writeFileSync(path.join(work, "herdr.mjs"), names("herdr").map((n) => `export const ${n} = (...a) => globalThis.__tg.api.${n}(...a);`).join("\n"));
fs.writeFileSync(path.join(work, "net.mjs"), `export default { connect: (...a) => globalThis.__tg.net.connect(...a) };`);
fs.copyFileSync(`${STAGE}/logic.js`, path.join(work, "logic.js"));
fs.writeFileSync(path.join(work, "main.mjs"), src
  .replace(/from\s*"gpui-kit"/, 'from "./ui.mjs"').replace(/from\s*"gpui-base"/, 'from "./ui.mjs"')
  .replace(/from\s*"herdr"/, 'from "./herdr.mjs"').replace(/from\s*"net"/, 'from "./net.mjs"'));
const { default: ArtifactView } = await import(pathToFileURL(path.join(work, "main.mjs")).href);

// ---- the real world ------------------------------------------------------------------------------------------
const wire = { out: [], inn: [], socks: [] }; // every message either way, as JSON objects, with a time
const rawLines = (buf, cb) => { let s = buf.s; const parts = s.split("\n"); buf.s = parts.pop(); for (const l of parts) if (l) cb(JSON.parse(l)); };

const realNet = {
  async connect(host, port) {
    const sock = nodeNet.connect({ host, port });
    await new Promise((res, rej) => { sock.once("connect", res); sock.once("error", rej); });
    const a = { sock, queue: [], waiter: null, ended: false, closed: false, inbuf: { s: "" }, outbuf: { s: "" } };
    const wake = () => { if (a.waiter) { const w = a.waiter; a.waiter = null; w(); } };
    sock.on("data", (d) => { a.queue.push(new Uint8Array(d)); a.inbuf.s += d.toString("utf8"); rawLines(a.inbuf, (m) => wire.inn.push({ ...m, _at: Date.now() })); wake(); });
    sock.on("end", () => { a.ended = true; wake(); });
    sock.on("close", () => { a.ended = true; a.closed = true; wake(); });
    sock.on("error", () => { a.ended = true; wake(); });
    wire.socks.push(a);
    return {
      write: (s) => new Promise((res, rej) => { a.outbuf.s += s; rawLines(a.outbuf, (m) => wire.out.push({ ...m, _at: Date.now() })); sock.write(s, (e) => (e ? rej(e) : res())); }),
      async read() {
        for (;;) {
          if (a.queue.length) return a.queue.shift();
          if (a.ended) return null;
          await new Promise((r) => { a.waiter = r; });
        }
      },
      close: () => { sock.destroy(); },
    };
  },
};

const execs = [];
const realExec = (cmd, args, opts = {}) => new Promise((resolve) => {
  execs.push([cmd, args]);
  const p = spawn(cmd, args, { env: { ...process.env, ARTIFACT_VIEW_DPR: "2" }, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "", done = false;
  const fin = (code) => { if (done) return; done = true; clearTimeout(to); resolve({ code, stdout, stderr }); };
  const to = setTimeout(() => { try { p.kill("SIGKILL"); } catch {} fin(-1); }, opts.timeout || 60000);
  p.stdout.on("data", (d) => (stdout += d)); p.stderr.on("data", (d) => (stderr += d));
  p.on("error", (e) => { stderr += String(e); fin(-1); });
  p.on("close", (code) => fin(code));
  p.on("exit", (code) => setTimeout(() => fin(code), 1500)); // a detached child may hold the pipes
});

const w = { clip: undefined, clipWrites: [], timers: [] };
globalThis.__tg = {
  net: realNet,
  api: {
    props: () => ({ id: "t1", file: FIXTURE, title: "", url: "" }),
    appHome: () => HOME, checking: () => false, settings: () => ({ zoom: 1.4 }),
    theme: () => new Proxy({}, { get: () => "#112233" }),
    readTextFile: async (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } },
    exec: realExec,
    nextCommand: () => new Promise(() => {}),
  },
};
const store = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) } });

const cx = {
  notify() {}, stop_propagation() {},
  focus_handle: () => ({ focus() {} }), bind_keys: (b) => b.length,
  spawn: (fn) => fn(cx),
  timer: { after: (ms, fn) => { setTimeout(() => fn(cx), ms); } },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  read_from_clipboard: () => w.clip, write_to_clipboard: (t) => w.clipWrites.push(t), open_url() {},
};

// ---- helpers over the rendered tree --------------------------------------------------------------------------
const walk = (node, fn) => { if (!node || typeof node !== "object") return; fn(node); for (const k of node._kids) walk(k, fn); };
let view;
const tree = () => view.render(cx);
const find = (id) => { let f = null; walk(tree(), (n) => { if (n._id === id) f = n; }); return f; };
const images = () => { const out = []; walk(tree(), (n) => { if (n._tag === "image") out.push(n); }); return out; };
const page = () => find("av-page");
const pt = (x, y) => ({ local_position: { x, y }, click_count: 1, modifiers: {} });
const click = (x, y) => {
  page()._on.on_mouse_move(pt(x, y), cx);
  page()._on["on_mouse_down:left"](pt(x, y), cx);
  page()._on["on_window_mouse_up:left"](pt(x, y), cx);
};
const rightClick = (x, y) => page()._on["on_mouse_down:right"](pt(x, y), cx);
const choose = (id) => find("av-menu-" + id)._on["on_mouse_down:left"]({}, cx);
const key = (k, extra = {}, modifiers = {}) => view.key({ key: k, modifiers, ...extra }, cx);
const sentTypes = () => wire.out.map((m) => m.t);
const frameCount = () => wire.inn.filter((m) => m.t === "frame").length;
const newestFile = () => (view.fs.incoming || view.fs.frames[view.fs.frames.length - 1] || {}).file;

// Fixture positions (CSS px = window px at page zoom 1): .a boxes at left 100, width 200.
const BTN = { clicker: [200, 70], copy: [200, 150], alert: [200, 230], select: [200, 300], input: [200, 380] };

const procsOf = (home) => { try { return execFileSync("pgrep", ["-f", home], { encoding: "utf8" }).split("\n").filter(Boolean).map(Number).filter((p) => p !== process.pid); } catch { return []; } };

before(async () => {
  view = new ArtifactView();
  view.init(null, cx);
  page()._on.on_size_change({ width: 980, height: 700 }, cx); // the page area, window px
});

after(async () => {
  try { await view?.close(); } catch {}
  try { spawnSync(process.execPath, [ENGINE, "--stop", "--app-home", HOME], { timeout: 30000 }); } catch {}
  await sleep(500);
  for (const pid of procsOf(HOME)) { try { process.kill(pid, "SIGKILL"); } catch {} }
  fs.rmSync(work, { recursive: true, force: true });
  fs.rmSync(HOME, { recursive: true, force: true });
});

const T = 20000;

test("1. start: the view starts the engine, connects, and a JPEG frame arrives at the right size", { timeout: 60000 }, async () => {
  const t0 = Date.now();
  await until(() => view.fs.frames.length > 0 || view.fs.incoming, 40000, "a first frame");
  console.log(`# start to first frame: ${Date.now() - t0} ms`);
  assert.ok(execs.some(([c, a]) => c === "node" && a.includes("--detach") && a.includes(HOME)), "the view started the engine itself: " + JSON.stringify(execs));
  const f = view.fs.incoming || view.fs.frames[view.fs.frames.length - 1];
  const file = path.join(HOME, f.file);
  assert.ok(fs.existsSync(file), "frame file exists: " + file);
  const head = fs.readFileSync(file).subarray(0, 2);
  assert.deepEqual([...head], [0xff, 0xd8]);
  await until(() => images().length > 0, 5000, "an image in the tree");
  const im = images()[images().length - 1];
  assert.ok(Math.abs(im._p.w[0] - 980 / 1.4) <= 2 && Math.abs(im._p.h[0] - 700 / 1.4) <= 2, "drawn at " + JSON.stringify([im._p.w, im._p.h]) + ", frame says " + f.w + "x" + f.h);
  assert.equal(view.status, "");
  // the order the protocol promises: hello, then resize and open
  assert.deepEqual(sentTypes().slice(0, 3), ["hello", "resize", "open"]);
});

test("2. a left click on the title button changes the page title and the view follows", { timeout: T + 10000 }, async () => {
  await until(() => view.pageTitle === "Interactive", T, "the opened title");
  const t0 = Date.now();
  click(...BTN.clicker);
  await until(() => view.pageTitle === "clicked", T, "title 'clicked' (now: " + view.pageTitle + ")");
  console.log(`# click to title: ${Date.now() - t0} ms`);
});

test("3. the page's copy button reaches the clipboard and the view says so", { timeout: T + 10000 }, async () => {
  w.clipWrites.length = 0;
  click(...BTN.copy);
  await until(() => w.clipWrites.length > 0, T, "a clipboard write");
  assert.deepEqual(w.clipWrites, ["picked: B"]);
  assert.equal(view.note?.text, "Copied to the clipboard (9 characters)");
});

test("4. right-click opens our menu and sends nothing; Select all then Copy gives page text", { timeout: T * 2 + 10000 }, async () => {
  const before = wire.out.length;
  rightClick(300, 300);
  assert.ok(find("av-menu"), "menu open");
  await sleep(200);
  assert.deepEqual(wire.out.slice(before), [], "nothing went to the page");
  choose("selectall");
  await until(() => sentTypes().includes("selectall"), 5000, "selectall sent");
  await sleep(300);
  w.clipWrites.length = 0;
  rightClick(300, 300);
  choose("copy");
  await until(() => w.clipWrites.length > 0, T, "copied text (sent: " + sentTypes().slice(-4) + ")");
  assert.match(w.clipWrites[0], /Hello selectable world/);
});

test("5. Paste from the menu puts the clipboard text into the page's input", { timeout: T * 2 + 10000 }, async () => {
  w.clip = "hello";
  const paste = async () => {
    click(...BTN.input);
    await sleep(300);
    rightClick(500, 500);
    assert.ok(find("av-menu-paste")?._on["on_mouse_down:left"], "paste row is live");
    choose("paste");
    await until(() => view.pageTitle === "typed:hello", 6000, "title typed:hello (now: " + view.pageTitle + ")");
  };
  let err = null;
  try { await paste(); } catch (e) { err = e; }
  if (err) {
    // Known disagreement (see the report): after "Select all" (case 4) the document is selected, and a press on
    // the input does not focus it, although the view sends the press and release as asked. A click elsewhere
    // clears the selection; do that so the later cases can still run, then fail this case.
    click(700, 600);
    await sleep(300);
    await paste();
    assert.fail("a click on the input right after Select all does not focus it: " + err.message);
  }
});

test("6. typed keys reach the focused input; Backspace removes one", { timeout: T * 2 + 10000 }, async () => {
  key("a", { key_char: "a" });
  key("b", { key_char: "b" });
  await until(() => view.pageTitle === "typed:helloab", T, "typed:helloab (now: " + view.pageTitle + ")");
  key("backspace");
  await until(() => view.pageTitle === "typed:hello" + "a", T, "typed:helloa after Backspace (now: " + view.pageTitle + ")");
});

test("7. a press on the <select> gives the view its options; picking one changes the page", { timeout: T * 2 + 10000 }, async () => {
  click(...BTN.select);
  await until(() => view.select, T, "a select message");
  assert.deepEqual(view.select.options.map((o) => o.label), ["Alpha", "Beta", "Gamma"]);
  assert.equal(view.select.options[2].disabled, true);
  assert.ok(find("av-opt-1"), "menu drawn");
  find("av-opt-1")._on["on_mouse_down:left"]({}, cx);
  assert.equal(view.select, null);
  await until(() => view.pageTitle === "picked b", T, "title picked b (now: " + view.pageTitle + ")");
});

test("8. the alert button shows a dialog; OK closes it and the page goes on", { timeout: T * 2 + 10000 }, async () => {
  click(...BTN.alert);
  await until(() => view.dialog, T, "a dialog");
  assert.equal(view.dialog.kind, "alert");
  assert.equal(view.dialog.message, "hi");
  find("av-dlg-ok")._on.on_click({}, cx);
  assert.equal(view.dialog, null);
  await until(() => view.pageTitle === "after alert", T, "title after alert (now: " + view.pageTitle + ")");
  click(...BTN.clicker);
  await until(() => view.pageTitle === "clicked", T, "a later click still works (now: " + view.pageTitle + ")");
});

test("9. zoom in: the engine is told, a new frame arrives, a click at the zoomed position still hits", { timeout: T * 2 + 10000 }, async () => {
  const frames0 = frameCount(), file0 = newestFile();
  find("av-zoom-in")._on.on_click({}, cx);
  assert.equal(view.pageZoom, 1.1);
  await until(() => sentTypes().includes("zoom"), 5000, "zoom sent");
  assert.equal(wire.out.filter((m) => m.t === "zoom").pop().factor, 1.1);
  await until(() => frameCount() > frames0 && newestFile() !== file0, T, "a new frame after zoom");
  // change the title away first so a hit is visible
  click(BTN.input[0] * 1.1, BTN.input[1] * 1.1); // the input at its zoomed position; the title is untouched until a key
  await sleep(300);
  key("x", { key_char: "x" });
  await until(() => /^typed:/.test(view.pageTitle) && view.pageTitle.endsWith("x"), T, "typing marks the title (now: " + view.pageTitle + ")");
  await sleep(300);
  click(BTN.clicker[0] * 1.1, BTN.clicker[1] * 1.1);
  await until(() => view.pageTitle === "clicked", T, "zoomed click hits the button (now: " + view.pageTitle + ")");
});

test("10. closing the view closes the socket; stopping the engine leaves no process of this home", { timeout: 60000 }, async () => {
  const sock = wire.socks[wire.socks.length - 1];
  await view.close();
  await until(() => sock.closed, 5000, "socket closed");
  const r = spawnSync(process.execPath, [ENGINE, "--stop", "--app-home", HOME], { encoding: "utf8", timeout: 30000 });
  console.log("# stop:", (r.stdout || "").trim(), (r.stderr || "").trim());
  await until(() => procsOf(HOME).length === 0, 15000, "no process of the temp home: " + procsOf(HOME));
  assert.deepEqual(procsOf(HOME), []);
});
