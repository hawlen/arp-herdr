#!/usr/bin/env node
// artifact-view engine: one hidden Chrome, one page per view, JPEG frames as files, input passed on.
// Protocol: ../PROTOCOL.md. Node 22, standard library only.
// The approach (screencast frames as files, one input event in flight) was learned from herdr-webtab (Apache-2.0).
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as L from "./lib.mjs";

const VERSION = "1.0.0";
const SELF = fileURLToPath(import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");

// ---------------------------------------------------------------- arguments and paths
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const appHomeArg = opt("--app-home");
if (!appHomeArg) { out({ ok: false, error: "--app-home <dir> is required" }); process.exit(2); }
const HOME = path.resolve(appHomeArg);
const REL_FRAMES = "data/artifact-view/frames";
const P = {
  dir: path.join(HOME, "data/artifact-view"), json: path.join(HOME, "data/artifact-view/engine.json"),
  lock: path.join(HOME, "data/artifact-view/engine.lock"), log: path.join(HOME, "data/artifact-view/engine.log"),
  frames: path.join(HOME, REL_FRAMES), pages: path.join(HOME, "data/artifact-view/pages"),
  profile: path.join(HOME, "data/artifact-view/profile"), chromePid: path.join(HOME, "data/artifact-view/chrome.pid"),
};
const IDLE_MS = Number(process.env.ARTIFACT_VIEW_IDLE_MS) > 0 ? Number(process.env.ARTIFACT_VIEW_IDLE_MS) : 10 * 60e3;

// ---------------------------------------------------------------- log
let logBytes = 0;
function log(...a) {
  try {
    const line = new Date().toISOString() + " " + a.map((x) => (x instanceof Error ? x.stack || x.message : typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n";
    fs.mkdirSync(P.dir, { recursive: true });
    if (logBytes === 0) { try { logBytes = fs.statSync(P.log).size; } catch { logBytes = 1; } }
    if (logBytes > 1024 * 1024) { try { fs.renameSync(P.log, P.log.replace(/\.log$/, ".old")); } catch {} logBytes = 1; }
    fs.appendFileSync(P.log, line); logBytes += line.length;
  } catch {}
}

// ---------------------------------------------------------------- process helpers
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const cmdline = (pid) => { try { return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " "); } catch { return ""; } };
const isEngine = (pid) => alive(pid) && cmdline(pid).includes("engine.mjs") && cmdline(pid).includes(HOME);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

/** Ask the engine at port: hello with the token and status:true. The reply, or null. */
function probe(port, token, ms = 2000) {
  return new Promise((resolve) => {
    let done = false, buf = "";
    const s = net.connect({ port, host: "127.0.0.1" });
    const fin = (v) => { if (done) return; done = true; clearTimeout(t); s.destroy(); resolve(v); };
    const t = setTimeout(() => fin(null), ms);
    s.on("error", () => fin(null));
    s.on("connect", () => s.write(JSON.stringify({ t: "hello", token, status: true }) + "\n"));
    s.on("data", (d) => {
      buf += d;
      const i = buf.indexOf("\n");
      if (i < 0) return;
      try { const m = JSON.parse(buf.slice(0, i)); fin(m.t === "hello" ? m : null); } catch { fin(null); }
    });
    s.on("close", () => fin(null));
  });
}

/** engine.json of a live engine for this home that answers the handshake, else null. */
async function existing() {
  const j = readJson(P.json);
  if (!j || !j.port || !j.token || !j.pid || !alive(j.pid)) return null;
  const r = await probe(j.port, j.token);
  return r ? { ...j, reply: r } : null;
}

// ---------------------------------------------------------------- CLI commands that do not run an engine
async function cmdDetach() {
  const ex = await existing();
  if (ex) { out({ ok: true, started: false, port: ex.port }); return 0; }
  fs.mkdirSync(P.dir, { recursive: true });
  const child = spawn(process.execPath, [SELF, "--app-home", HOME], { detached: true, stdio: "ignore", env: process.env });
  let exitCode = null;
  child.on("exit", (c) => { exitCode = c ?? 1; });
  child.unref();
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    await sleep(100);
    const e = await existing();
    if (e) { out({ ok: true, started: true, port: e.port }); return 0; }
    if (exitCode && exitCode !== 0) { out({ ok: false, error: "the engine exited with code " + exitCode + " (see " + P.log + ")" }); return 1; }
  }
  out({ ok: false, error: "the engine did not come up in time (see " + P.log + ")" });
  return 1;
}

async function cmdStatus() {
  const j = readJson(P.json);
  const r = j && j.port && j.token ? await probe(j.port, j.token) : null;
  if (!r) { out({ ok: false, error: "no engine running" }); return 1; }
  out({ ok: true, port: j.port, pid: j.pid, version: r.version, dpr: r.dpr, views: r.views, chrome: r.chrome });
  return 0;
}

async function cmdStop() {
  const j = readJson(P.json);
  if (!j) { out({ ok: true, stopped: false }); return 0; }
  if (j.pid && isEngine(j.pid)) {
    try { process.kill(j.pid, "SIGTERM"); } catch {}
    const t0 = Date.now();
    while (alive(j.pid) && Date.now() - t0 < 15000) await sleep(100);
    if (alive(j.pid)) { try { process.kill(j.pid, "SIGKILL"); } catch {} await sleep(200); }
  }
  try { fs.unlinkSync(P.json); } catch {}
  try { fs.unlinkSync(P.lock); } catch {}
  out({ ok: true, stopped: true });
  return 0;
}

if (flag("--stop")) process.exit(await cmdStop());
if (flag("--status")) process.exit(await cmdStatus());
if (flag("--detach")) process.exit(await cmdDetach());

// ================================================================ the engine proper
fs.mkdirSync(P.dir, { recursive: true });
{
  const ex = await existing();
  if (ex) { log("engine already running on port", ex.port, "- exiting"); process.exit(0); }
  let got = false;
  for (let i = 0; i < 3 && !got; i++) {
    try { fs.writeFileSync(P.lock, String(process.pid), { flag: "wx" }); got = true; }
    catch {
      const other = Number(fs.readFileSync(P.lock, "utf8"));
      if (other && other !== process.pid && isEngine(other)) { log("another engine is starting:", other); process.exit(0); }
      try { fs.unlinkSync(P.lock); } catch {}
    }
  }
  if (!got) { log("could not take the lock"); process.exit(1); }
}

const TOKEN = crypto.randomBytes(24).toString("hex");
let SHUTTING = false;
let realHome = os.homedir();
try { realHome = fs.realpathSync(realHome); } catch {}

function detectDpr() {
  let text = "";
  if (!L.clampDpr(process.env.ARTIFACT_VIEW_DPR)) {
    try { text = execFileSync("kscreen-doctor", ["-o"], { timeout: 3000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch {}
  }
  return L.pickDpr(process.env, text);
}
const DPR = detectDpr();
log("engine start", { pid: process.pid, dpr: DPR, home: HOME });

// ---------------------------------------------------------------- the page-side script (static: nothing is interpolated)
const PAGE_SCRIPT = `(() => {
  if (window.top !== window || window.__avInstalled) return;
  Object.defineProperty(window, "__avInstalled", { value: true });
  const cap = (s) => String(s).slice(0, 1048576);
  const call = (name, v) => { try { const f = window[name]; if (typeof f === "function") f(JSON.stringify(v)); } catch (e) {} };
  const isField = (a) => a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA");
  const sel = () => {
    const a = document.activeElement;
    if (isField(a) && typeof a.selectionStart === "number" && a.selectionEnd > a.selectionStart) return a.value.slice(a.selectionStart, a.selectionEnd);
    const s = String(getSelection());
    if (s) return s;
    if (isField(a) && typeof a.value === "string") return a.value;
    return "";
  };
  Object.defineProperty(window, "__avSel", { value: sel });
  try {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: (t) => { call("__avCopy", { text: cap(t) }); return Promise.resolve(); },
      readText: () => Promise.resolve(""),
    } });
  } catch (e) {}
  const orig = document.execCommand;
  document.execCommand = function (cmd) {
    const c = String(cmd).toLowerCase();
    if (c === "copy" || c === "cut") { call("__avCopy", { text: cap(sel()) }); return true; }
    return orig.apply(this, arguments);
  };
  let last = null;
  const report = () => { const t = document.title; if (t !== last) { last = t; call("__avTitle", { title: cap(t) }); } };
  try { new MutationObserver(report).observe(document, { childList: true, subtree: true, characterData: true }); } catch (e) {}
  document.addEventListener("DOMContentLoaded", report);
})();`;

const SELECT_ALL_EXPR = `(function(){var a=document.activeElement;
if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA')){a.select();return 'field';}
if(a&&a.isContentEditable){var r=document.createRange();r.selectNodeContents(a);var s=getSelection();s.removeAllRanges();s.addRange(r);return 'editable';}
var b=document.body||document.documentElement;var s2=getSelection();s2.removeAllRanges();var r2=document.createRange();r2.selectNodeContents(b);s2.addRange(r2);return 'document';})()`;
const COPY_EXPR = `(window.__avSel?window.__avSel():String(getSelection()))`;

// ---------------------------------------------------------------- Chrome
const chrome = { proc: null, ws: null, ready: null, nextId: 0, pending: new Map(), sessions: new Map(), starts: [], target: null };
const views = new Set();
let viewSeq = 0;

function findChrome() {
  if (process.env.ARTIFACT_VIEW_CHROME) return process.env.ARTIFACT_VIEW_CHROME;
  for (const n of ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"]) {
    for (const d of (process.env.PATH || "").split(":")) {
      if (!d) continue;
      const f = path.join(d, n);
      try { fs.accessSync(f, fs.constants.X_OK); return f; } catch {}
    }
  }
  return null;
}

function killGroup(pid, sig = "SIGKILL") { try { process.kill(-pid, sig); } catch { try { process.kill(pid, sig); } catch {} } }

function killStaleChrome() {
  try {
    const pid = Number(fs.readFileSync(P.chromePid, "utf8"));
    if (pid && alive(pid) && cmdline(pid).includes(P.profile)) { log("killing a stale Chrome", pid); killGroup(pid); }
  } catch {}
  try { fs.unlinkSync(P.chromePid); } catch {}
}

function ensureChrome() {
  if (chrome.ready) return chrome.ready;
  chrome.ready = launchChrome().catch((e) => { chrome.ready = null; throw e; });
  return chrome.ready;
}

async function launchChrome() {
  const exe = findChrome();
  if (!exe) throw new Error("no Chrome or Chromium found on PATH");
  fs.mkdirSync(P.profile, { recursive: true });
  const args = ["--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--user-data-dir=" + P.profile,
    "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions", "--hide-scrollbars", "--mute-audio",
    "--disable-background-networking", "--disable-component-update", "--no-pings", "--force-color-profile=srgb",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    "--disable-features=Translate,MediaRouter,CalculateNativeWinOcclusion",
    "--host-resolver-rules=" + L.hostRules(), "about:blank"];
  log("launching", exe);
  const proc = spawn(exe, args, { detached: true, stdio: ["ignore", "ignore", "pipe"] });
  chrome.proc = proc;
  let exited = false;
  proc.on("exit", (code, sig) => { exited = true; log("chrome exited", code, sig); onChromeExit(proc); });
  proc.on("error", (e) => { exited = true; log("chrome error", e); onChromeExit(proc); });
  try { fs.writeFileSync(P.chromePid, String(proc.pid)); } catch {}
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = "", found = false;
    const t = setTimeout(() => reject(new Error("Chrome did not report its DevTools address")), 45000);
    proc.stderr.on("data", (d) => {
      if (found) return;
      buf += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { found = true; clearTimeout(t); resolve(m[1]); } else if (buf.length > 20000) buf = buf.slice(-5000);
    });
    proc.on("exit", () => { clearTimeout(t); if (!found) reject(new Error("Chrome exited before it was ready: " + buf.slice(-300))); });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("could not connect to Chrome's DevTools")), { once: true });
  });
  chrome.ws = ws;
  ws.addEventListener("message", (ev) => { try { onCdpMessage(JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data))); } catch (e) { log("bad cdp message", e); } });
  ws.addEventListener("close", () => { if (chrome.ws === ws) { chrome.ws = null; for (const [, p] of chrome.pending) p.reject(new Error("DevTools closed")); chrome.pending.clear(); } });
  await cdp("Target.setDiscoverTargets", { discover: true });
  return true;
}

function onChromeExit(proc) {
  if (chrome.proc !== proc) return;
  chrome.proc = null; chrome.ready = null;
  try { chrome.ws?.close(); } catch {}
  chrome.ws = null;
  for (const [, p] of chrome.pending) p.reject(new Error("Chrome exited"));
  chrome.pending.clear(); chrome.sessions.clear();
  try { fs.unlinkSync(P.chromePid); } catch {}
  if (SHUTTING) return;
  const now = Date.now();
  chrome.starts = chrome.starts.filter((t) => now - t < 60000);
  chrome.starts.push(now);
  for (const v of views) v.pageLost();
  const wanting = [...views].filter((v) => v.file);
  if (!wanting.length) return;
  if (chrome.starts.length > 3) { for (const v of wanting) v.emit({ t: "status", status: "error: the browser keeps stopping" }); return; }
  for (const v of wanting) v.reopen();
}

function cdp(method, params = {}, sessionId, ms = 30000) {
  return new Promise((resolve, reject) => {
    const ws = chrome.ws;
    if (!ws || ws.readyState !== 1) return reject(new Error("no browser"));
    const id = ++chrome.nextId;
    const timer = setTimeout(() => { chrome.pending.delete(id); reject(new Error("timeout: " + method)); }, ms);
    chrome.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    try { ws.send(JSON.stringify(msg)); } catch (e) { chrome.pending.delete(id); clearTimeout(timer); reject(e); }
  });
}

function onCdpMessage(m) {
  if (m.id) {
    const p = chrome.pending.get(m.id);
    if (!p) return;
    chrome.pending.delete(m.id);
    if (m.error) p.reject(new Error(m.method + ": " + (m.error.message || JSON.stringify(m.error)))); else p.resolve(m.result || {});
    return;
  }
  if (!m.method) return;
  if (m.sessionId) { const v = chrome.sessions.get(m.sessionId); if (v) v.onEvent(m.method, m.params || {}); return; }
  if (m.method === "Target.targetCreated") {
    const ti = m.params?.targetInfo;
    // A popup (window.open, target=_blank) is never shown: close it.
    if (ti && ti.type === "page" && ti.openerId) cdp("Target.closeTarget", { targetId: ti.targetId }).catch(() => {});
  } else if (m.method === "Target.targetCrashed") {
    for (const v of views) if (v.targetId === m.params?.targetId) v.crashed();
  }
}

// ---------------------------------------------------------------- one view
const REST_MS = 280;        // the page has been still this long: take the sharp picture
const REST_CLICK_MS = 150;  // ... or this long right after a press, so a click shows its result sooner
const MOVING_MS = 600;      // the wheel or a key this recently, or changes without a rest for this long: the page is moving
const MOUSE_TYPES = new Set(["mousePressed", "mouseReleased", "mouseMoved"]);
const BUTTONS = new Set(["left", "right", "middle", "none"]);
const KEY_FIELDS = ["type", "modifiers", "timestamp", "text", "unmodifiedText", "keyIdentifier", "code", "key", "windowsVirtualKeyCode",
  "nativeVirtualKeyCode", "autoRepeat", "isKeypad", "isSystemKey", "location", "commands"];

class View {
  constructor(sock) {
    this.id = ++viewSeq; this.sock = sock;
    this.size = { w: 1000, h: 700 }; this.zoom = 1; this.applied = null;
    this.file = null; this.sid = null; this.targetId = null; this.gen = 0;
    this.chain = Promise.resolve();
    this.q = new L.InputQueue(); this.pumping = false; this.swallow = false; this.capturing = null;
    this.frameN = 0; this.kept = []; this.lastData = null; this.lastOff = null; this.lastWheelAt = 0; this.lastTypeAt = 0; this.lastPressAt = 0; this.writeChain = Promise.resolve();
    this.dirty = false; this.dirtySince = 0; this.hqTimer = null; this.resizeTimer = null;
    this.lastTitle = null; this.opened = false; this.loadingSent = false; this.waitLoad = null;
    this.mainFrame = null; this.screencasting = false; this.closed = false; this.pageFile = null; this.pageSeq = 0;
  }

  emit(o) {
    if (this.closed || this.sock.destroyed) return;
    this.sock.write(JSON.stringify(o) + "\n");
    if (this.sock.writableLength > 8 * 1024 * 1024) { log("view", this.id, "is 8 MB behind: dropped"); this.sock.destroy(); }
  }

  onMessage(m) {
    switch (m.t) {
      case "open": return this.enqueueOp(() => this.doOpen(m.file));
      case "reload": return this.enqueueOp(() => this.doOpen(this.file, true));
      case "resize": {
        const w = Math.round(L.clamp(L.num(m.w), 1, 16384)), h = Math.round(L.clamp(L.num(m.h), 1, 16384));
        this.size = { w, h };
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => this.applyMetrics().catch((e) => log("resize", e)), 120);
        return;
      }
      case "zoom": {
        this.zoom = L.clamp(L.num(m.factor) || 1, 0.5, 3);
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => this.applyMetrics().catch((e) => log("zoom", e)), 30);
        return;
      }
      case "mouse": {
        if (!MOUSE_TYPES.has(m.type)) return;
        const type = m.type;
        const button = BUTTONS.has(m.button) ? m.button : "none";
        return this.push(type === "mouseMoved" ? { k: "move", type, x: L.num(m.x), y: L.num(m.y), button, buttons: L.num(m.buttons) | 0, modifiers: L.num(m.modifiers) | 0 }
          : { k: "mouse", type, x: L.num(m.x), y: L.num(m.y), button, buttons: L.num(m.buttons) | 0, clickCount: L.num(m.clickCount) | 0 || 1, modifiers: L.num(m.modifiers) | 0 });
      }
      case "wheel": this.lastWheelAt = Date.now(); return this.push({ k: "wheel", x: L.num(m.x), y: L.num(m.y), dx: L.num(m.dx), dy: L.num(m.dy), modifiers: L.num(m.modifiers) | 0 });
      case "key": this.lastTypeAt = Date.now(); return m.event && typeof m.event === "object" ? this.push({ k: "key", event: m.event }) : undefined;
      case "text": this.lastTypeAt = Date.now(); return typeof m.text === "string" ? this.push({ k: "text", text: m.text.slice(0, 1048576) }) : undefined;
      case "copy": return this.push({ k: "copy" });
      case "selectall": return this.push({ k: "selectall" });
      case "pick": return this.push({ k: "pick", id: L.num(m.id), index: Math.trunc(L.num(m.index)) });
      case "dialog": return this.page("Page.handleJavaScriptDialog", { accept: !!m.accept, ...(typeof m.text === "string" ? { promptText: m.text } : {}) }).catch(() => {});
      case "cursor": return this.doCursor(L.num(m.x), L.num(m.y)).catch(() => {});
      default: return undefined;
    }
  }

  enqueueOp(fn) { this.chain = this.chain.then(fn).catch((e) => { log("op failed", e); this.emit({ t: "status", status: "error: " + (e.message || e) }); }); }

  push(it) { if (!this.sid) return; this.q.push(it); this.pump(); }

  page(method, params, ms) { return cdp(method, params, this.sid, ms); }

  async evaluate(expression) {
    const t0 = Date.now();
    const r = await this.page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: false }, 10000).catch((e) => { log("evaluate failed after", Date.now() - t0, "ms", expression.slice(0, 40), e.message); throw e; });
    if (process.env.ARTIFACT_VIEW_DEBUG) log("evaluate", Date.now() - t0, "ms", expression.slice(0, 30));
    if (r.exceptionDetails) throw new Error("page script failed: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }

  // ------------------------------------------------------------ open / load
  async doOpen(file, isReload = false) {
    if (this.closed) return;
    if (!file) { this.emit({ t: "status", status: "error: no file is open" }); return; }
    let real;
    try { real = L.checkOpenable(file, realHome); } catch (e) { this.emit({ t: "status", status: "error: " + e.message }); return; }
    this.file = real;
    const gen = ++this.gen;
    this.opened = false; this.loadingSent = true;
    this.openAt = Date.now(); this.firstAt = 0; // for the log: how long the first picture took
    this.emit({ t: "loading" });
    if (!chrome.proc) this.emit({ t: "status", status: "starting the browser…" });
    try {
      await ensureChrome();
      if (this.closed || gen !== this.gen) return;
      await this.ensurePage();
      if (this.closed || gen !== this.gen) return;
      const url = await this.pageUrl(real);
      const loaded = new Promise((resolve) => { this.waitLoad = resolve; setTimeout(resolve, 12000); });
      const r = await this.page("Page.navigate", { url }, 20000);
      if (r.errorText) throw new Error("could not load the file: " + r.errorText);
      await loaded;
      if (this.closed || gen !== this.gen) return;
      if (!this.opened) await this.onLoaded();
    } catch (e) {
      log("open failed", e);
      this.emit({ t: "status", status: "error: " + (e.message || e) });
    }
  }

  async pageUrl(real) {
    let text;
    try { text = (await fsp.readFile(real, "utf8")).replace(/^﻿/, ""); } catch { text = null; }
    if (text === null) throw new Error("cannot read " + real);
    if (!L.isFragment(text.slice(0, 2048))) return pathToFileURL(real).href;
    await fsp.mkdir(P.pages, { recursive: true });
    const f = path.join(P.pages, `v${this.id}-${++this.pageSeq}.html`);
    await fsp.writeFile(f, L.wrapFragment(text.slice(0, 16 * 1024 * 1024), path.dirname(real)));
    const old = this.pageFile; this.pageFile = f;
    if (old) fsp.unlink(old).catch(() => {});
    return pathToFileURL(f).href;
  }

  async ensurePage() {
    if (this.sid) return;
    const { targetId } = await cdp("Target.createTarget", { url: "about:blank", newWindow: true, width: this.size.w, height: this.size.h });
    const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
    this.targetId = targetId; this.sid = sessionId; chrome.sessions.set(sessionId, this);
    if (this.closed) { this.dropPage(); return; }
    await this.page("Page.enable");
    await this.page("Runtime.enable");
    await this.page("Runtime.addBinding", { name: "__avCopy" });
    await this.page("Runtime.addBinding", { name: "__avTitle" });
    await this.page("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SCRIPT });
    await this.page("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await cdp("Target.activateTarget", { targetId }).catch(() => {});
    await this.page("Page.bringToFront").catch(() => {});
    try { const t = await this.page("Page.getFrameTree"); this.mainFrame = t.frameTree?.frame?.id; } catch {}
    this.applied = null;
    await this.applyMetrics(true);
  }

  /** Set the emulated viewport; again after every navigation, because a new renderer process can start without it. */
  setMetrics() {
    const { w, h } = this.size, zoom = this.applied ? this.applied.zoom : this.zoom;
    return this.page("Emulation.setDeviceMetricsOverride", { width: Math.max(1, Math.round(w / zoom)), height: Math.max(1, Math.round(h / zoom)),
      deviceScaleFactor: DPR * zoom, mobile: false });
  }

  async applyMetrics(force = false) {
    if (!this.sid) return;
    const { w, h } = this.size, zoom = this.zoom;
    const a = this.applied;
    if (!force && a && a.w === w && a.h === h && a.zoom === zoom) return;
    this.applied = { w, h, zoom };
    await this.setMetrics();
    if (this.screencasting) await this.startScreencast();
    this.touch();
  }

  async startScreencast() {
    if (!this.sid) return;
    if (this.screencasting) await this.page("Page.stopScreencast").catch(() => {});
    this.screencasting = true; this.lastData = null; this.lastOff = null;
    await this.page("Page.startScreencast", { format: "jpeg", quality: 72, maxWidth: Math.max(1, Math.round(this.size.w * DPR)),
      maxHeight: Math.max(1, Math.round(this.size.h * DPR)), everyNthFrame: 1 });
  }

  async onLoaded() {
    const first = !this.opened;
    if (this.applied) await this.setMetrics().catch(() => {});
    const title = await this.readTitle(true);
    this.loadingSent = false;
    if (first) { this.opened = true; this.emit({ t: "opened", title }); }
    this.emit({ t: "loaded" });
    if (this.waitLoad) { const w = this.waitLoad; this.waitLoad = null; w(); }
    if (!this.screencasting) await this.startScreencast().catch((e) => log("screencast", e));
    this.touch();
  }

  async readTitle(force) {
    let t = "";
    try { t = String((await this.evaluate("document.title")) ?? ""); } catch {}
    if (!t && this.file) t = path.basename(this.file);
    if (force) this.lastTitle = t; else this.noteTitle(t);
    return t;
  }

  noteTitle(t) {
    t = String(t).slice(0, 4096);
    if (!t && this.file) t = path.basename(this.file);
    if (t === this.lastTitle) return;
    this.lastTitle = t;
    if (this.opened) this.emit({ t: "title", title: t });
  }

  // ------------------------------------------------------------ CDP events
  onEvent(method, p) {
    try {
      switch (method) {
        case "Page.frameNavigated":
          if (!p.frame?.parentId) { this.mainFrame = p.frame.id; if (this.applied) this.setMetrics().catch(() => {}); }
          break;
        case "Page.frameStartedLoading":
          if (p.frameId === this.mainFrame && !this.loadingSent && this.opened) { this.loadingSent = true; this.emit({ t: "loading" }); }
          break;
        case "Page.domContentEventFired": this.readTitle(false).catch(() => {}); break;
        case "Page.loadEventFired": this.onLoaded().catch((e) => log("onLoaded", e)); break;
        case "Page.screencastFrame": this.onScreencastFrame(p); break;
        case "Page.javascriptDialogOpening": this.emit({ t: "dialog", kind: p.type, message: String(p.message ?? ""), value: String(p.defaultPrompt ?? "") }); break;
        case "Page.javascriptDialogClosed": this.emit({ t: "dialog-closed" }); break;
        case "Runtime.bindingCalled": this.onBinding(p); break;
        case "Inspector.targetCrashed": this.crashed(); break;
        default: break;
      }
    } catch (e) { log("event", method, e); }
  }

  onBinding(p) {
    let d; try { d = JSON.parse(p.payload); } catch { return; }
    if (process.env.ARTIFACT_VIEW_DEBUG) log("binding", this.id, p.name, p.payload.slice(0, 80), "opened=" + this.opened);
    if (p.name === "__avCopy" && typeof d?.text === "string") this.emit({ t: "copied", text: d.text.slice(0, 1048576), by: "page" });
    else if (p.name === "__avTitle" && typeof d?.title === "string") this.noteTitle(d.title);
  }

  onScreencastFrame(p) {
    this.page("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {});
    if (p.data === this.lastData) return;
    // The first frames after a navigation can still be at the old scale: draw only frames of the pane's device size.
    // Headless Chrome streams frames at scale 1 (CSS px, not device px), and right after the old scale after a navigation:
    // such a frame is not drawn, it only asks for a sharp picture. Each Page.captureScreenshot makes Chrome send one more
    // scale-1 frame, byte for byte the one before it; asking again for that one captured again and again, about twice a
    // second, forever (and a click dispatched during a capture lands in the wrong place, see doHq). So only a scale-1
    // frame that differs from the previous one (the page really changed) asks for the sharp picture.
    const sz = L.jpegSize(Buffer.from(p.data.slice(0, 16384), "base64"));
    const a = this.applied;
    if (sz && a && L.offSize(sz, a, DPR)) {
      if (p.data === this.lastOff) return;
      this.lastOff = p.data;
      // A scale-1 frame is coarse. While the page MOVES, drawing it at once is what makes the page follow the
      // hand: without it nothing changed on screen until the page had been still for REST_MS, and a page that
      // never rests (an animation) was never drawn again at all. A short change on a still page (a click, the
      // pointer passing over a button, a caret blinking) is not drawn coarse: its sharp picture comes soon
      // enough, and a page going soft and sharp again at every move of the pointer would be worse.
      const moving = this.moving();
      this.touch();
      if (moving && this.sock.writableLength <= 256 * 1024) this.writeFrame(Buffer.from(p.data, "base64"), false);
      return;
    }
    this.lastData = p.data;
    this.touch();
    if (this.sock.writableLength > 256 * 1024) return;
    this.writeFrame(Buffer.from(p.data, "base64"), false);
  }

  /** The page is moving: it is being scrolled or typed into, or it has been changing without a rest (it animates). */
  moving() {
    const now = Date.now();
    return now - this.lastWheelAt < MOVING_MS || now - this.lastTypeAt < MOVING_MS || (this.dirtySince > 0 && now - this.dirtySince > MOVING_MS);
  }

  /** What is on screen may have changed: the sharp picture is taken once the page rests. */
  touch() {
    if (!this.dirty) { this.dirty = true; this.dirtySince = Date.now(); }
    this.scheduleHq();
  }

  scheduleHq() {
    clearTimeout(this.hqTimer);
    const rest = Date.now() - this.lastPressAt < 1000 ? REST_CLICK_MS : REST_MS;
    this.hqTimer = setTimeout(() => this.doHq().catch((e) => log("hq", e)), rest);
  }

  /**
   * The sharp still picture. While Page.captureScreenshot runs, Chrome changes the page's emulated scale to take it, and a
   * mouse event dispatched in that time reaches the page at its position divided by the device scale (a click at 200,150
   * lands at 100,75). So a capture never starts while input waits or is in flight, and the input pump waits for a capture.
   */
  async doHq() {
    if (!this.dirty || !this.sid || this.closed || !this.opened) return;
    if (this.pumping || this.q.length) { this.scheduleHq(); return; }
    this.dirty = false; this.dirtySince = 0;
    const shot = this.page("Page.captureScreenshot", { format: "jpeg", quality: 92, fromSurface: true }, 20000);
    const mark = (this.capturing = shot.then(() => {}, () => {}));
    try {
      const r = await shot;
      this.writeFrame(Buffer.from(r.data, "base64"), true);
    } finally { if (this.capturing === mark) this.capturing = null; }
  }

  writeFrame(buf, hq) {
    const n = ++this.frameN, name = `v${this.id}-${n}.jpg`;
    const abs = path.join(P.frames, name);
    const w = this.applied?.w ?? this.size.w, h = this.applied?.h ?? this.size.h;
    this.writeChain = this.writeChain.then(async () => {
      if (this.closed) return;
      await fsp.mkdir(P.frames, { recursive: true });
      await fsp.writeFile(abs, buf);
      if (this.closed) { fsp.unlink(abs).catch(() => {}); return; }
      this.kept.push(abs);
      this.emit({ t: "frame", file: `${REL_FRAMES}/${name}`, w, h, hq });
      // A normal open left no line in the log: after the owner's first real use (2026-12-11, 1 min 45 s, no fault logged)
      // nothing said whether a picture had ever reached the tab. Two lines per view say it: this one and "closed".
      if (!this.firstAt) { this.firstAt = Date.now(); log("view", this.id, "first picture after", this.firstAt - (this.openAt || this.firstAt), "ms:", path.basename(this.file ?? "-")); }
      while (this.kept.length > 12) fsp.unlink(this.kept.shift()).catch(() => {});
    }).catch((e) => log("frame write", e));
  }

  // ------------------------------------------------------------ input
  async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (let it; !this.closed && (it = this.q.shift());) {
        if (this.capturing) await this.waitCapture();
        try { await this.runInput(it); } catch (e) { log("input", it.k, e.message || e); }
      }
    } finally { this.pumping = false; }
  }

  /** Wait for the sharp-picture capture in flight (see doHq), at most 3 s: a capture that hangs must not hold input for long. */
  async waitCapture() {
    const t0 = Date.now();
    await Promise.race([this.capturing, sleep(3000)]);
    if (process.env.ARTIFACT_VIEW_DEBUG) log("input waited", Date.now() - t0, "ms for a capture");
  }

  async runInput(it) {
    const z = this.zoom;
    switch (it.k) {
      case "move": case "mouse": {
        const x = it.x / z, y = it.y / z;
        // A new press means the release of an earlier press on a <select> is not coming: it must not eat this click's release.
        if (it.type === "mousePressed") this.swallow = false;
        if (it.type === "mousePressed" && it.button === "left") {
          const s = await this.probeSelect(x, y);
          if (s) { this.swallow = true; this.emit({ t: "select", id: String(s.id), selected: s.selected, rect: { x: s.rect.x * z, y: s.rect.y * z, w: s.rect.w * z, h: s.rect.h * z }, options: s.options }); return; }
        }
        if (it.type === "mouseReleased" && it.button === "left" && this.swallow) { this.swallow = false; return; }
        await this.dispatch("Input.dispatchMouseEvent", { type: it.type, x, y, button: it.button, buttons: it.buttons, clickCount: it.type === "mouseMoved" ? 0 : it.clickCount, modifiers: it.modifiers });
        return;
      }
      case "wheel":
        await this.dispatch("Input.dispatchMouseEvent", { type: "mouseWheel", x: it.x / z, y: it.y / z, deltaX: it.dx, deltaY: it.dy, modifiers: it.modifiers, button: "none" });
        return;
      case "key": {
        const e = {};
        for (const k of KEY_FIELDS) if (it.event[k] !== undefined) e[k] = it.event[k];
        if (typeof e.type !== "string") return;
        await this.dispatch("Input.dispatchKeyEvent", e);
        return;
      }
      case "text": await this.dispatch("Input.insertText", { text: it.text }); return;
      case "selectall": await this.evaluate(SELECT_ALL_EXPR); this.touch(); return;
      case "copy": { const t = String((await this.evaluate(COPY_EXPR)) ?? ""); this.emit({ t: "copied", text: t.slice(0, 1048576), by: "selection" }); return; }
      case "pick": {
        const id = L.num(it.id), i = L.num(it.index);
        await this.evaluate(`(function(id,i){var s=window.__avSelects&&window.__avSelects.get(id);if(!s||!(i>=0&&i<s.options.length))return false;s.selectedIndex=i;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));return true;})(${id},${i})`);
        this.touch();
        return;
      }
      default: return;
    }
  }

  /** A CDP input call; a page dialog can hold it until answered, so it never blocks the queue for long. */
  async dispatch(method, params) {
    const t0 = Date.now();
    await Promise.race([this.page(method, params, 30000), sleep(4000)]);
    if (process.env.ARTIFACT_VIEW_DEBUG) log("dispatch", method, params.type, params.x, params.y, Date.now() - t0, "ms");
    // A press, a release, a key: look again even if Chrome reports no new frame. A pointer move alone is not a
    // change (when it is one, a hover style, Chrome sends a frame): no sharp picture for every move of the hand.
    if (params.type === "mousePressed" || params.type === "mouseReleased") this.lastPressAt = Date.now();
    if (params.type !== "mouseMoved") this.touch();
  }

  async probeSelect(x, y) {
    const expr = `(function(x,y){var e=document.elementFromPoint(x,y);var s=e&&e.closest?e.closest('select'):null;
if(!s||s.multiple||s.disabled||s.size>1)return null;
var m=window.__avSelects||(window.__avSelects=new Map());var id=(window.__avSelN=(window.__avSelN|0)+1);m.set(id,s);
var r=s.getBoundingClientRect();
return {id:id,selected:s.selectedIndex,rect:{x:r.left,y:r.top,w:r.width,h:r.height},
options:Array.from(s.options).map(function(o){var g=o.parentElement&&o.parentElement.tagName==='OPTGROUP'?o.parentElement:null;
return {label:String(o.label||o.text),disabled:!!(o.disabled||(g&&g.disabled)),group:g?String(g.label):null};})};})(${L.num(x)},${L.num(y)})`;
    try { return await this.evaluate(expr); } catch { return null; }
  }

  async doCursor(x, y) {
    if (!this.sid) return;
    const expr = `(function(x,y){var e=document.elementFromPoint(x,y);if(!e)return 'default';var c=getComputedStyle(e).cursor;
if(c==='pointer')return 'pointer';if(c==='text'||c==='vertical-text')return 'text';if(c!=='auto')return 'default';
if(e.tagName==='TEXTAREA'||e.isContentEditable||(e.tagName==='INPUT'&&/^(text|search|url|email|password|tel|number)$/i.test(e.type||'text')))return 'text';
if(e.closest&&e.closest('a[href]'))return 'pointer';
for(var n=e.firstChild;n;n=n.nextSibling){if(n.nodeType===3&&n.nodeValue.trim()&&getComputedStyle(e).userSelect!=='none')return 'text';}
return 'default';})(${L.num(x) / this.zoom},${L.num(y) / this.zoom})`;
    const c = await this.evaluate(expr);
    this.emit({ t: "cursor", cursor: c === "pointer" || c === "text" ? c : "default" });
  }

  // ------------------------------------------------------------ lifecycle
  pageLost() { this.dropPage(true); }

  dropPage(chromeGone = false) {
    if (this.sid) chrome.sessions.delete(this.sid);
    this.sid = null; this.targetId = null; this.screencasting = false; this.applied = null; this.lastData = null; this.lastOff = null;
    this.q = new L.InputQueue(); this.swallow = false; this.opened = false;
    clearTimeout(this.hqTimer);
    void chromeGone;
  }

  reopen() { if (this.file && !this.closed) this.enqueueOp(() => this.doOpen(this.file)); }

  crashed() {
    log("page crashed, view", this.id);
    const t = this.targetId;
    this.dropPage();
    if (t) cdp("Target.closeTarget", { targetId: t }).catch(() => {});
    this.emit({ t: "status", status: "the page crashed: reloading…" });
    this.reopen();
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    views.delete(this);
    log("view", this.id, "closed:", this.frameN, "pictures in", Math.round((Date.now() - (this.openAt || Date.now())) / 1000), "s:", this.file ? path.basename(this.file) : "nothing was opened");
    clearTimeout(this.hqTimer); clearTimeout(this.resizeTimer);
    const t = this.targetId;
    this.dropPage();
    if (t) cdp("Target.closeTarget", { targetId: t }).catch(() => {});
    try { await this.writeChain; } catch {}
    try {
      for (const f of await fsp.readdir(P.frames)) if (f.startsWith(`v${this.id}-`)) await fsp.unlink(path.join(P.frames, f)).catch(() => {});
      for (const f of await fsp.readdir(P.pages)) if (f.startsWith(`v${this.id}-`)) await fsp.unlink(path.join(P.pages, f)).catch(() => {});
    } catch {}
    noteIdle();
  }
}

// ---------------------------------------------------------------- idle exit
let idleTimer = null;
function noteIdle() {
  clearTimeout(idleTimer); idleTimer = null;
  if (views.size === 0 && !SHUTTING) idleTimer = setTimeout(() => { log("idle: no view for", IDLE_MS, "ms"); shutdown(0); }, IDLE_MS);
}

// ---------------------------------------------------------------- server
const server = net.createServer((sock) => {
  sock.setNoDelay(true);
  sock.setEncoding("utf8");
  let buf = "", view = null, status = false;
  const authTimer = setTimeout(() => { if (!view && !status) sock.destroy(); }, 5000);
  sock.on("error", () => {});
  sock.on("close", () => { clearTimeout(authTimer); if (view) view.close(); });
  sock.on("data", (d) => {
    buf += d;
    if (buf.length > 16 * 1024 * 1024) { sock.destroy(); return; }
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let m;
      try { m = JSON.parse(line); } catch { if (!view) { sock.destroy(); return; } log("bad json from view", view.id); continue; }
      if (!view) {
        const ok = m && m.t === "hello" && typeof m.token === "string" && m.token.length === TOKEN.length
          && crypto.timingSafeEqual(Buffer.from(m.token), Buffer.from(TOKEN));
        if (!ok) { sock.destroy(); return; }
        clearTimeout(authTimer);
        if (m.status === true) {
          status = true;
          sock.end(JSON.stringify({ t: "hello", version: VERSION, dpr: DPR, views: views.size, chrome: chrome.proc ? chrome.proc.pid : null }) + "\n");
          return;
        }
        view = new View(sock);
        views.add(view);
        clearTimeout(idleTimer); idleTimer = null;
        sock.write(JSON.stringify({ t: "hello", version: VERSION, dpr: DPR }) + "\n");
        continue;
      }
      try { view.onMessage(m); } catch (e) { log("message failed", m && m.t, e); }
    }
  });
});

setInterval(() => { for (const v of views) v.emit({ t: "ping" }); }, 10000).unref();

async function shutdown(code = 0) {
  if (SHUTTING) return;
  SHUTTING = true;
  log("shutting down");
  clearTimeout(idleTimer);
  try { server.close(); } catch {}
  const closing = [...views].map((v) => { const s = v.sock; return v.close().finally(() => s.destroy()); });
  await Promise.race([Promise.allSettled(closing), sleep(3000)]);
  const proc = chrome.proc;
  if (proc) {
    const gone = new Promise((r) => proc.once("exit", r));
    try { await cdp("Browser.close", {}, undefined, 3000); } catch {}
    await Promise.race([gone, sleep(4000)]);
    if (alive(proc.pid)) killGroup(proc.pid);
    // a headless Chrome may leave helper processes: end the group
    killGroup(proc.pid);
  }
  try { fs.unlinkSync(P.chromePid); } catch {}
  const j = readJson(P.json);
  if (j && j.pid === process.pid) try { fs.unlinkSync(P.json); } catch {}
  try { fs.unlinkSync(P.lock); } catch {}
  process.exit(code);
}

process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));
process.on("SIGHUP", () => shutdown(0));
process.on("uncaughtException", (e) => log("uncaughtException", e));
process.on("unhandledRejection", (e) => log("unhandledRejection", e));
process.on("exit", () => { if (chrome.proc && alive(chrome.proc.pid)) killGroup(chrome.proc.pid); });

killStaleChrome();
await fsp.rm(P.frames, { recursive: true, force: true });
await fsp.rm(P.pages, { recursive: true, force: true });
await fsp.mkdir(P.frames, { recursive: true });
await fsp.mkdir(P.pages, { recursive: true });

await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
const PORT = server.address().port;
{
  const tmp = P.json + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ port: PORT, token: TOKEN, pid: process.pid, version: VERSION }), { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, P.json);
}
log("listening on", PORT);
noteIdle();
