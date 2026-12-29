// Engine tests: a real hidden Chrome, a temporary app home. Run: node --test tests/artifact-view/engine.test.mjs
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as L from "../../home/mods/artifact-view/node/lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.join(here, "../../home/mods/artifact-view/node/engine.mjs");
const FIX = (n) => path.join(here, "fixtures", n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), "artifact-view-" + tag + "-"));
const HOMES = [];
const newHome = (tag) => { const d = mk(tag); HOMES.push(d); return d; };

function runEngine(args, env = {}) {
  const r = spawnSync(process.execPath, [ENGINE, ...args], { encoding: "utf8", timeout: 60000, env: { ...process.env, ...env } });
  let json = null;
  try { json = JSON.parse(r.stdout.trim().split("\n").pop()); } catch {}
  return { code: r.status, json, out: r.stdout, err: r.stderr };
}
const pgrepHome = (home) => { try { return execFileSync("pgrep", ["-f", home], { encoding: "utf8" }).split("\n").filter(Boolean).map(Number).filter((p) => p !== process.pid); } catch { return []; } };

class Client {
  constructor(sock) {
    this.sock = sock; this.msgs = []; this.buf = ""; this.waiters = []; this.closed = false;
    sock.setEncoding("utf8");
    sock.on("data", (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf("\n")) >= 0) { const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1); if (line) this.msgs.push({ ...JSON.parse(line), _at: Date.now() }); }
      this.poke();
    });
    sock.on("close", () => { this.closed = true; this.poke(); });
    sock.on("error", () => {});
  }
  static async connect(info, token = info.token) {
    const sock = net.connect({ port: info.port, host: "127.0.0.1" });
    await new Promise((res, rej) => { sock.once("connect", res); sock.once("error", rej); });
    const c = new Client(sock);
    c.send({ t: "hello", token });
    return c;
  }
  send(o) { this.sock.write(JSON.stringify(o) + "\n"); }
  poke() { for (const w of [...this.waiters]) w(); }
  mark() { return this.msgs.length; }
  /** First message at or after index `from` that satisfies pred; rejects on timeout. */
  wait(pred, ms = 15000, from = 0) {
    return new Promise((resolve, reject) => {
      const check = () => { const m = this.msgs.slice(from).find(pred); if (m) { done(); resolve(m); } else if (this.closed) { done(); reject(new Error("socket closed; saw " + this.summary())); } };
      const done = () => { clearTimeout(t); this.waiters = this.waiters.filter((x) => x !== check); };
      const t = setTimeout(() => { done(); reject(new Error("timeout; saw " + this.summary(from))); }, ms);
      this.waiters.push(check); check();
    });
  }
  summary(from = 0) { return JSON.stringify(this.msgs.slice(from).map((m) => m.t + (m.title !== undefined ? ":" + m.title : "") + (m.status ? ":" + m.status : "")).slice(-25)); }
  waitTitle(text, from = 0, ms = 15000) { return this.wait((m) => (m.t === "title" || m.t === "opened") && m.title === text, ms, from); }
  click(x, y) {
    this.send({ t: "mouse", type: "mouseMoved", x, y, button: "none", buttons: 0, modifiers: 0 });
    this.send({ t: "mouse", type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, modifiers: 0 });
    this.send({ t: "mouse", type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, modifiers: 0 });
  }
  close() { this.sock.destroy(); }
}

describe("lib", () => {
  test("kscreen output with colour codes gives the scale; clamps; env order", () => {
    const sample = "\x1b[01;32mOutput: \x1b[0;0m1 eDP-1 abc\n\t\x1b[01;32menabled\x1b[0;0m\n\t\x1b[01;33mGeometry: \x1b[0;0m0,0 1536x864\n\t\x1b[01;33mScale: \x1b[0;0m2.5\n";
    assert.equal(L.parseKscreenScale(sample), 2.5);
    assert.equal(L.parseKscreenScale("Output: 1 A\n\tdisabled\n\tScale: 1\nOutput: 2 B\n\tenabled\n\tScale: 1.5\n"), 1.5);
    assert.equal(L.parseKscreenScale("Scale: 9"), 4);
    assert.equal(L.pickDpr({ ARTIFACT_VIEW_DPR: "1.5" }, sample), 1.5);
    assert.equal(L.pickDpr({}, sample), 2.5);
    assert.equal(L.pickDpr({ GDK_SCALE: "2" }, ""), 2);
    assert.equal(L.pickDpr({}, ""), 2);
  });
  test("input queue collapses moves and adds wheel events, keeps press order", () => {
    const q = new L.InputQueue();
    q.push({ k: "mouse", type: "mousePressed" });
    q.push({ k: "move", x: 1 }); q.push({ k: "move", x: 2 });
    q.push({ k: "wheel", x: 0, y: 0, dx: 1, dy: 10 }); q.push({ k: "wheel", x: 5, y: 5, dx: 2, dy: 20 });
    q.push({ k: "mouse", type: "mouseReleased" });
    assert.equal(q.length, 4);
    assert.equal(q.shift().type, "mousePressed");
    assert.equal(q.shift().x, 2);
    const w = q.shift(); assert.deepEqual([w.dx, w.dy], [3, 30]);
  });
  test("a stream frame of the pane size passes at any page zoom; one at another scale does not", () => {
    // pane 999 x 640 window px, display scale 4, page zoom 2.5: viewport round(999/2.5) = 400 CSS px at 10 -> 4000 device px,
    // 4 px off the pane's 3996 (the old fixed 3 px tolerance dropped every such frame)
    assert.equal(L.offSize({ w: 4000, h: 2560 }, { w: 999, h: 640, zoom: 2.5 }, 4), false);
    assert.equal(L.offSize({ w: 2484, h: 1600 }, { w: 995, h: 640, zoom: 1 }, 2.5), false);
    assert.equal(L.offSize({ w: 995, h: 640 }, { w: 995, h: 640, zoom: 1 }, 2.5), true); // the scale-1 frame a capture causes
    assert.equal(L.offSize({ w: 1960, h: 1400 }, { w: 980, h: 700, zoom: 1.1 }, 2), false);
  });
  test("a number for a script is finite",() => { assert.equal(L.num("12"), 12); assert.equal(L.num("1);alert(1"), 0); assert.equal(L.num(Infinity), 0); });
});

describe("engine with a real Chrome", { concurrency: false }, () => {
  let HOME, info, startedMs;
  before(async () => {
    HOME = newHome("main");
    const t0 = Date.now();
    const r = runEngine(["--detach", "--app-home", HOME]);
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(r.json.started, true);
    startedMs = Date.now() - t0;
    info = JSON.parse(fs.readFileSync(path.join(HOME, "data/artifact-view/engine.json"), "utf8"));
  });
  after(async () => {
    const r = runEngine(["--stop", "--app-home", HOME]);
    await sleep(300);
    for (const home of HOMES) for (const pid of pgrepHome(home)) { try { process.kill(pid, "SIGKILL"); } catch {} }
  });

  /** A fresh view with its own page; closes at the end of the test body via t.after. */
  async function view(t, size = [800, 600]) {
    const c = await Client.connect(info);
    await c.wait((m) => m.t === "hello");
    t.after(() => c.close());
    c.send({ t: "resize", w: size[0], h: size[1] });
    return c;
  }
  const open = (c, file) => c.send({ t: "open", file });

  test("1. wrong token is closed; right token gets hello with a dpr", async () => {
    const bad = await Client.connect(info, "0".repeat(48));
    await bad.wait(() => bad.closed, 8000).catch(() => {});
    assert.ok(bad.closed, "socket with a wrong token must be closed");
    assert.equal(bad.msgs.filter((m) => m.t === "hello").length, 0);
    const none = net.connect({ port: info.port, host: "127.0.0.1" });
    none.on("error", () => {}); none.write('{"t":"open","file":"/etc/hostname"}\n');
    await new Promise((r) => none.once("close", r));
    const good = await Client.connect(info);
    const h = await good.wait((m) => m.t === "hello");
    assert.ok(h.dpr >= 1 && h.dpr <= 4, "dpr " + h.dpr);
    assert.equal(typeof h.version, "string");
    good.close();
    assert.equal((fs.statSync(path.join(HOME, "data/artifact-view/engine.json")).mode & 0o777), 0o600);
    assert.match(info.token, /^[0-9a-f]{48}$/);
    console.log(`# engine --detach took ${startedMs} ms; dpr ${h.dpr}`);
  });

  test("the log says what a view came to: its first picture and, when it closes, how many it showed", async () => {
    const logFile = path.join(HOME, "data/artifact-view/engine.log");
    const c = await Client.connect(info);
    await c.wait((m) => m.t === "hello");
    c.send({ t: "resize", w: 640, h: 480 });
    open(c, FIX("single.html"));
    await c.wait((m) => m.t === "frame", 30000);
    await sleep(300);
    const mine = () => fs.readFileSync(logFile, "utf8").split("\n").filter((l) => l.includes("single.html"));
    const first = mine().filter((l) => / view \d+ first picture after \d+ ms: single\.html$/.test(l));
    assert.equal(first.length, 1, "one line for the first picture:\n" + mine().join("\n"));
    assert.equal(mine().filter((l) => l.includes("closed:")).length, 0, "not closed yet");
    c.close();
    for (let i = 0; i < 40 && !mine().some((l) => l.includes("closed:")); i++) await sleep(100);
    const closed = mine().filter((l) => / view \d+ closed: \d+ pictures in \d+ s: single\.html$/.test(l));
    assert.equal(closed.length, 1, "one line when it closes:\n" + mine().join("\n"));
    assert.ok(Number(/closed: (\d+) pictures/.exec(closed[0])[1]) >= 1, "it counts the pictures it showed");
    assert.equal(mine().filter((l) => l.includes("first picture")).length, 1, "the first picture is logged once, not per picture");
  });

  test("2. open + resize: opened, then a JPEG frame at the pane size", async (t) => {
    const c = await view(t);
    const hello = c.msgs.find((m) => m.t === "hello");
    const t0 = Date.now();
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "loading");
    const opened = await c.wait((m) => m.t === "opened");
    assert.equal(opened.title, "Interactive");
    const frame = await c.wait((m) => m.t === "frame", 30000);
    const firstMs = Date.now() - t0;
    assert.ok(c.msgs.findIndex((m) => m.t === "frame") > c.msgs.findIndex((m) => m.t === "opened"), "frames come after opened");
    const hq = await c.wait((m) => m.t === "frame" && m.hq === true, 20000);
    for (const f of [frame, hq]) {
      assert.equal(f.w, 800); assert.equal(f.h, 600);
      const abs = path.join(HOME, f.file);
      assert.ok(fs.existsSync(abs), abs);
      const buf = fs.readFileSync(abs);
      assert.equal(buf[0], 0xff); assert.equal(buf[1], 0xd8);
      const sz = L.jpegSize(buf);
      assert.ok(Math.abs(sz.w - 800 * hello.dpr) <= 4, `jpeg width ${sz.w} vs ${800 * hello.dpr}`);
      assert.ok(Math.abs(sz.h - 600 * hello.dpr) <= 4, `jpeg height ${sz.h} vs ${600 * hello.dpr}`);
    }
    console.log(`# open -> first frame ${firstMs} ms (dpr ${hello.dpr}, ${L.jpegSize(fs.readFileSync(path.join(HOME, hq.file))).w}px wide)`);
  });

  test("3. a fragment is wrapped and a relative script next to it loads", async (t) => {
    const c = await view(t);
    open(c, FIX("fragment.html"));
    const o = await c.wait((m) => m.t === "opened");
    assert.equal(o.title, "from script file");
    const pages = fs.readdirSync(path.join(HOME, "data/artifact-view/pages"));
    assert.ok(pages.some((f) => f.endsWith(".html")), "wrapped copy under pages/: " + pages);
    assert.ok(!fs.existsSync(path.join(here, "fixtures/page.html")));
  });

  test("4. a click reaches the page (title) and shows in a frame", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark(), t0 = Date.now();
    c.click(200, 70);
    await c.waitTitle("clicked", mk0);
    const f = await c.wait((m) => m.t === "frame", 15000, mk0);
    console.log(`# click -> title ${c.msgs.slice(mk0).find((m) => m.title === "clicked")._at - t0} ms, -> frame ${f._at - t0} ms`);
  });

  test("5. the page's own copy button reports its text", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.click(200, 150);
    const m = await c.wait((x) => x.t === "copied", 15000, mk0);
    assert.equal(m.text, "picked: B"); assert.equal(m.by, "page");
  });

  test("6. selectall then copy gives the page text by selection", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.send({ t: "selectall" }); c.send({ t: "copy" });
    const m = await c.wait((x) => x.t === "copied", 15000, mk0);
    assert.equal(m.by, "selection");
    assert.match(m.text, /Hello selectable world/);
  });

  test("7. a press on a select emits select; pick sets the value", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.click(200, 300);
    const s = await c.wait((x) => x.t === "select", 15000, mk0);
    assert.equal(s.selected, 0);
    assert.deepEqual(s.options.map((o) => o.label), ["Alpha", "Beta", "Gamma"]);
    assert.deepEqual(s.options.map((o) => o.disabled), [false, false, true]);
    assert.ok(Math.abs(s.rect.x - 100) < 2 && Math.abs(s.rect.y - 280) < 2 && Math.abs(s.rect.w - 200) < 2 && Math.abs(s.rect.h - 40) < 2, JSON.stringify(s.rect));
    c.send({ t: "pick", id: s.id, index: 1 });
    await c.waitTitle("picked b", mk0);
  });

  test("8. alert -> dialog; answering -> dialog-closed", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.click(200, 230);
    const d = await c.wait((x) => x.t === "dialog", 15000, mk0);
    assert.equal(d.kind, "alert"); assert.equal(d.message, "hi");
    c.send({ t: "dialog", accept: true });
    await c.wait((x) => x.t === "dialog-closed", 15000, mk0);
    await c.waitTitle("after alert", mk0);
  });

  test("9. typing into an input", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.click(250, 380);
    c.send({ t: "text", text: "abc" });
    await c.waitTitle("typed:abc", mk0);
    c.send({ t: "key", event: { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 } });
    c.send({ t: "key", event: { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 } });
    await c.waitTitle("typed:ab", mk0);
  });

  test("10. the wheel scrolls a tall page", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.send({ t: "wheel", x: 400, y: 300, dx: 0, dy: 200, modifiers: 0 });
    await c.waitTitle("scroll:1", mk0);
    await c.wait((m) => m.t === "frame", 15000, mk0);
  });

  test("11. zoom 2: a click at window px still hits the (doubled) button", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.send({ t: "zoom", factor: 2 });
    await c.wait((m) => m.t === "frame", 15000, mk0);
    await sleep(600);
    const mk1 = c.mark();
    c.click(400, 140); // css (200,70) * 2
    await c.waitTitle("clicked", mk1);
    // the frame is still the pane's size in window px, at device size dpr*800
    const f = await c.wait((m) => m.t === "frame" && m.hq, 20000, mk1);
    assert.equal(f.w, 800);
    const hello = c.msgs.find((m) => m.t === "hello");
    const sz = L.jpegSize(fs.readFileSync(path.join(HOME, f.file)));
    assert.ok(Math.abs(sz.w - 800 * hello.dpr) <= 4, `width ${sz.w}`);
  });

  test("12. the network is blocked", async (t) => {
    const c = await view(t);
    open(c, FIX("blocked.html"));
    await c.waitTitle("blocked");
    assert.equal(c.msgs.some((m) => m.title === "reached"), false);
  });

  test("13. files outside home (or not regular) are refused", async (t) => {
    const c = await view(t);
    open(c, "/etc/hostname");
    const s = await c.wait((m) => m.t === "status" && m.status.startsWith("error:"));
    assert.match(s.status, /home/);
    open(c, os.tmpdir());
    await c.wait((m) => m.t === "status" && m.status.startsWith("error:") && /regular/.test(m.status));
    const outside = path.join(HOME, "x.html"); // inside the temp dir, which is outside the home folder
    fs.writeFileSync(outside, "<p>x</p>");
    open(c, outside);
    await c.wait((m) => m.t === "status" && /home/.test(m.status), 15000, 2);
    await sleep(500);
    assert.equal(c.msgs.some((m) => m.t === "opened"), false);
  });

  test("closing a view removes its frame files; Chrome can be driven by many views", async () => {
    const left = fs.readdirSync(path.join(HOME, "data/artifact-view/frames"));
    const deadline = Date.now() + 8000;
    let files = left;
    while (files.length && Date.now() < deadline) { await sleep(300); files = fs.readdirSync(path.join(HOME, "data/artifact-view/frames")); }
    assert.deepEqual(files, [], "frame files of closed views are gone");
  });

  test("14. --detach twice starts one engine; --stop removes engine.json and every process", async () => {
    const home = newHome("life");
    const a = runEngine(["--detach", "--app-home", home]);
    const b = runEngine(["--detach", "--app-home", home]);
    assert.equal(a.json.started, true, a.out + a.err);
    assert.equal(b.json.started, false, b.out + b.err);
    assert.equal(a.json.port, b.json.port);
    const st = runEngine(["--status", "--app-home", home]);
    assert.equal(st.code, 0); assert.equal(st.json.port, a.json.port);
    // a stale engine.json must not block a start: stop, plant a stale file, start again
    const ej = path.join(home, "data/artifact-view/engine.json");
    assert.ok(fs.existsSync(ej));
    const s = runEngine(["--stop", "--app-home", home]);
    assert.equal(s.code, 0);
    assert.equal(fs.existsSync(ej), false);
    assert.equal(runEngine(["--status", "--app-home", home]).code, 1);
    fs.writeFileSync(ej, JSON.stringify({ port: 1, token: "x", pid: 999999, version: "0" }));
    const c = runEngine(["--detach", "--app-home", home]);
    assert.equal(c.json.started, true, c.out + c.err);
    runEngine(["--stop", "--app-home", home]);
    await sleep(500);
    assert.deepEqual(pgrepHome(home), [], "no process of that home is left");
  });

  test("15. idle exit with no view", async () => {
    const home = newHome("idle");
    const a = runEngine(["--detach", "--app-home", home], { ARTIFACT_VIEW_IDLE_MS: "1500" });
    assert.equal(a.json.started, true, a.out + a.err);
    const ej = path.join(home, "data/artifact-view/engine.json");
    const t0 = Date.now();
    while (fs.existsSync(ej) && Date.now() - t0 < 15000) await sleep(200);
    assert.equal(fs.existsSync(ej), false, "engine.json removed after idle exit");
    await sleep(300);
    assert.deepEqual(pgrepHome(home), []);
  });

  // ---- clicks that must not be lost ------------------------------------------------------------------------------
  // The engine takes a sharp picture (Page.captureScreenshot) 280 ms after the last change. While that capture runs, Chrome
  // changes the page's emulated scale, and a mouse event dispatched then reaches the page at its position divided by the
  // device scale. Input sent ~310 ms after the last change arrives while that capture is in flight. A press at half its
  // position misses every control of count.html, so a lost click shows as a count that does not go up.
  const GAP = 310;
  const countTo = (c, n, from) => c.wait((m) => (m.t === "title" || m.t === "opened") && m.title === "n:" + n, 15000, from);

  test("17. a click on an input right after selectall focuses it, and typing lands there", async (t) => {
    const c = await view(t);
    open(c, FIX("count.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    for (let i = 0; i < 4; i++) {
      c.click(700, 600); // a blank spot: nothing focused, so selectall selects the whole document
      await sleep(700);
      const mk = c.mark();
      c.send({ t: "selectall" });
      await sleep(GAP);
      c.click(200, 380);
      c.send({ t: "text", text: "r" + i });
      await c.wait((m) => m.t === "title" && m.title.startsWith("typed:") && m.title.endsWith("r" + i), 8000, mk)
        .catch(() => assert.fail(`round ${i}: the click on the input after selectall did not focus it; saw ${c.summary(mk)}`));
    }
  });

  test("18. clicks after a zoom change all reach the button", async (t) => {
    const c = await view(t);
    open(c, FIX("count.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.send({ t: "zoom", factor: 1.1 });
    await c.wait((m) => m.t === "frame" && m.hq, 15000, mk0);
    // Each click repaints the button, so the next capture starts ~280 ms after the repaint, not after the click. Click a
    // little after each sharp picture instead: an engine that keeps capturing is capturing again by then.
    for (let i = 1; i <= 6; i++) {
      const mk = c.mark();
      await c.wait((m) => m.t === "frame" && m.hq, 1500, mk).catch(() => {});
      await sleep(370);
      c.click(200 * 1.1, 70 * 1.1);
      await countTo(c, i, mk0).catch(() => assert.fail(`click ${i} at the zoomed button was lost: ` + c.summary(mk0)));
    }
  });

  test("19. a press on a <select> whose release never comes does not eat the next click", async (t) => {
    const c = await view(t);
    open(c, FIX("count.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    c.send({ t: "mouse", type: "mouseMoved", x: 200, y: 300, button: "none", buttons: 0, modifiers: 0 });
    c.send({ t: "mouse", type: "mousePressed", x: 200, y: 300, button: "left", buttons: 1, clickCount: 1, modifiers: 0 });
    await c.wait((m) => m.t === "select", 15000, mk0);
    await sleep(700);
    c.click(200, 70);
    await countTo(c, 1, mk0).catch(() => assert.fail("the click after an unreleased <select> press was lost: " + c.summary(mk0)));
  });

  test("20. clicks right after opened all reach the button", async (t) => {
    const c = await view(t);
    open(c, FIX("count.html"));
    await c.wait((m) => m.t === "opened", 30000);
    for (let i = 1; i <= 6; i++) { await sleep(GAP); c.click(200, 70); }
    await countTo(c, 6).catch(() => assert.fail("6 clicks right after opened, the page counted fewer: " + c.summary()));
  });

  test("21. an idle page is not captured again and again", async (t) => {
    const c = await view(t);
    open(c, FIX("count.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    await sleep(1500);
    const mk0 = c.mark();
    await sleep(3000);
    const hq = c.msgs.slice(mk0).filter((m) => m.t === "frame" && m.hq).length;
    assert.equal(hq, 0, `an idle page got ${hq} sharp captures in 3 s`);
  });

  test("22. a page that changes by itself, with no input, still gets new pictures", async (t) => {
    const c = await view(t);
    open(c, FIX("ticker.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const mk0 = c.mark();
    await sleep(3500); // the page changes once a second
    const frames = c.msgs.slice(mk0).filter((m) => m.t === "frame");
    assert.ok(frames.length >= 2, `only ${frames.length} new frames in 3.5 s of a page that changes every second`);  });

  test("23. while the page scrolls, coarse pictures come at once; the sharp one follows when it rests", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    await sleep(700); // the page is still
    const mk0 = c.mark();
    for (let i = 0; i < 10; i++) { c.send({ t: "wheel", x: 400, y: 300, dx: 0, dy: 60, modifiers: 0 }); await sleep(70); }
    const sharp = await c.wait((m) => m.t === "frame" && m.hq, 20000, mk0);
    const frames = c.msgs.slice(mk0).filter((m) => m.t === "frame");
    const coarse = frames.filter((m) => !m.hq);
    assert.ok(coarse.length >= 1, `no picture arrived while the page was scrolling (frames: ${frames.map((m) => (m.hq ? "sharp" : "coarse")).join(", ")})`);
    assert.ok(coarse[0]._at < sharp._at, "the coarse picture comes before the sharp one");
    // a coarse picture is drawn at the same size on screen as a sharp one
    assert.deepEqual([coarse[0].w, coarse[0].h], [sharp.w, sharp.h]);
    await sleep(900);
    const last = c.msgs.filter((m) => m.t === "frame").pop();
    assert.equal(last.hq, true, "once the page rests, the last picture drawn is the sharp one");
  });

  test("24. one change on a still page is shown sharp, never coarse first", async (t) => {
    const c = await view(t);
    open(c, FIX("single.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    await sleep(700);
    for (const n of [1, 2]) {
      const mk0 = c.mark();
      c.click(200, 70);
      await c.waitTitle("pressed:" + n, mk0);
      await c.wait((m) => m.t === "frame" && m.hq, 20000, mk0);
      await sleep(500);
      const frames = c.msgs.slice(mk0).filter((m) => m.t === "frame");
      // Chrome sometimes streams a frame at full device size too; that one is as sharp as the still picture. What
      // must not be drawn for a single change is a scale-1 frame (the pane's size in CSS px, blown up on screen).
      const hello = c.msgs.find((m) => m.t === "hello");
      const widths = frames.map((m) => { try { return L.jpegSize(fs.readFileSync(path.join(HOME, m.file)))?.w ?? 0; } catch { return -1; } });
      const soft = widths.filter((w) => w >= 0 && w < 800 * hello.dpr - 8);
      assert.equal(soft.length, 0, `press ${n}: a coarse picture was drawn for a single change (picture widths ${widths.join(", ")}, sharp is ${800 * hello.dpr})`);
      assert.ok(frames.some((m) => m.hq), `press ${n}: no sharp picture followed the click`);
      await sleep(400);
    }
  });

  test("25. a page that never rests (an animation) is still drawn, coarse, while it moves", async (t) => {
    const c = await view(t);
    const mk0 = c.mark();
    open(c, FIX("spin.html"));
    await c.wait((m) => m.t === "opened", 30000, mk0);
    await sleep(3000);
    const frames = c.msgs.slice(mk0).filter((m) => m.t === "frame");
    assert.ok(frames.length >= 3, `only ${frames.length} pictures in 3 s of a page that moves all the time`);
  });

  test("26. the pointer moving over a still page costs no sharp picture", async (t) => {
    const c = await view(t);
    open(c, FIX("single.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    await sleep(900);
    const mk0 = c.mark();
    for (let i = 0; i < 12; i++) { c.send({ t: "mouse", type: "mouseMoved", x: 400 + i * 10, y: 300 + i * 5, button: "none", buttons: 0, modifiers: 0 }); await sleep(40); }
    await sleep(1200);
    const frames = c.msgs.slice(mk0).filter((m) => m.t === "frame");
    assert.equal(frames.length, 0, `${frames.length} pictures were taken for a pointer that moved over nothing`);
  });

  test("16. Chrome that dies is relaunched and the file is opened again", async (t) => {
    const c = await view(t);
    open(c, FIX("interactive.html"));
    await c.wait((m) => m.t === "frame" && m.hq, 30000);
    const st = runEngine(["--status", "--app-home", HOME]);
    assert.ok(st.json.chrome > 0, "status shows Chrome's pid");
    const mk0 = c.mark();
    process.kill(-st.json.chrome, "SIGKILL");
    await c.wait((m) => m.t === "opened", 40000, mk0);
    await c.wait((m) => m.t === "frame", 30000, mk0);
    const mk1 = c.mark();
    c.click(200, 70);
    await c.waitTitle("clicked", mk1);
  });
});
