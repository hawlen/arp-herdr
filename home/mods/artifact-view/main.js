// artifact-view: a published artifact's local page as a Herdr tab.
//
// Herdr cannot show a web page, only pictures. The engine (node/engine.mjs, see PROTOCOL.md) owns a hidden Chrome
// and writes what the page looks like as JPEG files; this view draws the newest one with image() and sends the
// pointer, the wheel and the keys back over a local socket. The technique (frames as files, a new frame drawn
// under the old ones) was learned from herdr-webtab (Apache-2.0); this code is our own and smaller.
//
// props: { id, file, title, url }
//   id     makes this copy's saved state (the page zoom) its own
//   file   the absolute path of the local page          title  its name       url  the published link ("Open in Chrome")
//   herdr-app do tab.new '{"name":"Page","mod":"artifact-view","props":{"id":"a1","file":"/home/x/index.html","title":"Page","url":"https://claude.ai/artifact/…"}}'
// Right-click is ours: Copy, Paste, Select all, Reload, Open in Chrome. It never reaches the page.
// Keys: Ctrl+R / F5 reload; Ctrl+= / Ctrl+- / Ctrl+0 zoom the page; Ctrl+A/C/X/V/Z/Y as in a browser.
// Pixels (PROTOCOL.md "Sizes"): the engine gets window px; frames are drawn at window px / Herdr's zoom (script px).
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, settings, exec, appHome, readTextFile, checking, nextCommand, props } from "herdr";
import net from "net";
import {
  CLAIMED, KEYS, modifierBits, chordParts, keyEvents, ctrlKeyEvents, editCommand, zoomIn, zoomOut, zoomLabel, normZoom, frameBox, sizeToSend, sameSize,
  menuPlace, menuRows, menuSize, menuStep, selectBox, emptyFrames, pushFrame, promote, splitLines, parseMessage, foldBurst, copiedNote,
} from "./logic.js";

const BIT = { left: 1, right: 2, middle: 4 };
const memoryStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const short = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s || "");
const decoder = () => {
  try { const d = new TextDecoder(); return (bytes) => d.decode(bytes, { stream: true }); }
  catch { return (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); try { return decodeURIComponent(escape(s)); } catch { return s; } }; }
};

export default class ArtifactView extends View {
  init(_p, cx) {
    const pr = props() || {};
    this.pr = pr; this.url = String(pr.url || ""); this.file = String(pr.file || ""); this.pageTitle = ""; this.title = String(pr.title || "");
    this.fs = emptyFrames(); this.status = "starting the browser…"; this.note = null; this.loading = false;
    this.size = null; this.sentSize = null; this.cursor = "default"; this.buttons = 0; this.lastPos = null; this.lastCursorAsk = 0;
    this.sock = null; this.ready = false; this.closed = false;
    this.menu = null; this.select = null; this.dialog = null;
    this.focus = cx.focus_handle();
    try { cx.bind_keys(CLAIMED.map((k) => ({ keystroke: k, action: "artifact-view::" + k, context: "ArtifactView" }))); } catch {}
    this.dialogInput = InputState.new({ placeholder: "" });
    this.dialogInput.on("submit", () => this.answer(true));
    try { this.store = localStorage; this.store.getItem("x"); } catch { this.store = memoryStore(); }
    this.zoomKey = `artifact-view.zoom.${pr.id || "x"}`;
    this.pageZoom = normZoom(this.read(this.zoomKey));
    if (checking()) { this.status = "artifact view"; return; } // herdr-app check runs init for real: start nothing
    cx.spawn(async (cx) => this.run(cx));
    // "focusable": pane.go and closing a popup over this copy send "focus".
    cx.spawn(async (cx) => { for (;;) { const c = await nextCommand(); if (c === "focus") { this.focus.focus(); cx.notify(); } } });
  }

  read(k) { try { return this.store.getItem(k); } catch { return null; } }

  // ---- the engine ----
  cmd(o) { if (this.sock && this.ready) this.sock.write(JSON.stringify(o) + "\n").catch(() => {}); }

  async startEngine() {
    const r = await exec("node", [`${appHome()}/mods/artifact-view/node/engine.mjs`, "--detach", "--app-home", appHome()], { timeout: 45000 })
      .catch((e) => ({ code: -1, stdout: "", stderr: String(e) }));
    if (r.code !== 0) {
      const why = (r.stderr || r.stdout || "").split("\n").map((s) => s.trim()).filter(Boolean).pop() || `exit ${r.code}`;
      this.status = `the browser did not start: ${short(why, 120)}`;
      return false;
    }
    return true;
  }

  async connect(cx) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const cfg = JSON.parse((await readTextFile(`${appHome()}/data/artifact-view/engine.json`)) || "{}");
        if (cfg.port && cfg.token) {
          const sock = await net.connect("127.0.0.1", cfg.port);
          await sock.write(JSON.stringify({ t: "hello", token: cfg.token }) + "\n");
          return sock;
        }
      } catch {}
      if (attempt === 2) break;
      this.status = "starting the browser…"; cx.notify();
      if (!(await this.startEngine())) return null;
    }
    this.status = this.status.startsWith("the browser did not start") ? this.status : "the browser did not answer; trying again…";
    return null;
  }

  async run(cx) {
    while (!this.closed) {
      const sock = await this.connect(cx);
      if (this.closed) { try { sock?.close(); } catch {} return; }
      if (!sock) { cx.notify(); await cx.sleep(5000); continue; } // keep trying: the person may fix the setup
      this.sock = sock; this.ready = false; this.sentSize = null;
      // A reload retires this copy: its next cx use throws. Close the socket on the way out.
      try { await this.readLoop(cx, sock); } catch (e) { try { sock.close(); } catch {} throw e; }
      const answered = this.ready;
      this.sock = null; this.ready = false;
      if (this.closed) return;
      // The socket ended before the engine said hello: what listens on the port in engine.json is not our engine
      // (a stale file, another program on that port), or it refused the token. Ask for an engine again
      // (--detach does nothing when a live one answers, and writes a fresh engine.json when none does), and
      // wait longer, so a port that keeps refusing is not asked every second.
      if (answered) this.status = "reconnecting…";
      else { this.status = "starting the browser…"; cx.notify(); await this.startEngine(); if (this.closed) return; }
      cx.notify();
      await cx.sleep(answered ? 1000 : 5000);
    }
  }

  async readLoop(cx, sock) {
    const text = decoder();
    let buf = "";
    for (;;) {
      const chunk = await sock.read(1 << 20).catch(() => null);
      if (!chunk || this.closed) return;
      const { lines, rest } = splitLines(buf + text(chunk));
      buf = rest;
      const msgs = foldBurst(lines.map(parseMessage).filter(Boolean)); // one bad line is dropped; only the newest frame of a burst
      for (const m of msgs) { try { this.onMsg(m, cx); } catch (e) { this.status = "error: " + (e?.message ?? e); } }
      if (msgs.length) cx.notify();
    }
  }

  onMsg(m, cx) {
    switch (m.t) {
      case "hello": {
        this.ready = true;
        this.sendSize(true);
        this.cmd({ t: "open", file: this.file });
        if (this.pageZoom !== 1) this.cmd({ t: "zoom", factor: this.pageZoom });
        break;
      }
      case "status": this.status = String(m.status ?? ""); break;
      case "opened": this.status = ""; this.loading = false; if (m.title) this.pageTitle = String(m.title); break;
      case "title": this.pageTitle = String(m.title ?? ""); break;
      case "loading": this.loading = true; break;
      case "loaded": this.loading = false; break;
      case "frame": {
        const f = { file: m.file, w: m.w, h: m.h };
        this.fs = pushFrame(this.fs, f);
        if (!/^error/.test(this.status)) this.status = "";
        // A new frame loads underneath, covered; it moves to the top on the next frame or after 35 ms.
        cx.timer.after(35, (cx) => { if (this.fs.incoming === f) { this.fs = promote(this.fs); cx.notify(); } });
        break;
      }
      case "cursor": this.cursor = m.cursor; break;
      case "copied":
        if (m.text) {
          cx.write_to_clipboard(m.text);
          if (m.by === "page") this.say(copiedNote(m.text), cx, 4000);
        }
        break;
      case "select": this.select = { ...m, hi: Math.max(0, m.selected | 0) }; this.menu = null; break;
      case "dialog": {
        this.dialog = m; this.menu = null; this.select = null;
        if (m.kind === "prompt") { this.dialogInput.set_value(m.value || ""); this.dialogInput.focus(); }
        break;
      }
      case "dialog-closed": this.dialog = null; break;
      // "ping": nothing to do; the read itself is the point
    }
  }

  say(text, cx, ms = 4000) {
    const mark = (this.note = { text });
    cx.timer.after(ms, (cx) => { if (this.note === mark) { this.note = null; cx.notify(); } });
  }

  // ---- sizes, zoom ----
  sendSize(force) {
    const s = sizeToSend(this.size);
    if (!s || (!force && sameSize(s, this.sentSize))) return;
    if (!this.ready) return; // sent after the handshake
    this.sentSize = s;
    this.cmd({ t: "resize", w: s.w, h: s.h });
  }
  herdrZoom() { return Number(settings()?.zoom) || 1; }
  setZoom(z) {
    this.pageZoom = normZoom(z);
    try { this.store.setItem(this.zoomKey, String(this.pageZoom)); } catch {}
    this.cmd({ t: "zoom", factor: this.pageZoom });
  }

  // ---- input ----
  mouse(type, e, button) {
    const p = e.local_position || (type === "mouseReleased" ? this.lastPos : null);
    if (!p) return;
    this.lastPos = p;
    const bit = BIT[button] || 0;
    if (type === "mousePressed") this.buttons |= bit;
    if (type === "mouseReleased") this.buttons &= ~bit;
    this.cmd({ t: "mouse", type, x: p.x, y: p.y, button: button || (this.buttons & 1 ? "left" : this.buttons & 4 ? "middle" : "none"), buttons: this.buttons,
      clickCount: type === "mouseMoved" ? 0 : (e.click_count || 1), modifiers: modifierBits(e.modifiers) });
    if (type === "mouseMoved" && !this.buttons) {
      const now = Date.now();
      if (now - this.lastCursorAsk > 120) { this.lastCursorAsk = now; this.cmd({ t: "cursor", x: p.x, y: p.y }); }
    }
  }
  blocked() { return Boolean(this.dialog || this.menu || this.select); }
  sendEvents(list) { for (const event of list) this.cmd({ t: "key", event }); }

  // Tab, arrows, Enter, Escape ... arrive here through the claimed key bindings.
  claimed(chord, cx) {
    const { name, bits } = chordParts(chord);
    if (this.dialog) { if (name === "enter" || name === "escape") { this.answer(name === "enter"); cx.notify(); } return; }
    if (this.menu) return this.menuKey(name, cx);
    if (this.select) return this.selectKey(name, cx);
    this.sendEvents(keyEvents(name, bits));
  }

  key(e, cx) {
    if (this.dialog || this.menu) return; // the page waits; Enter / Escape / arrows reach the dialog or menu as claimed keys
    const m = e.modifiers || {}, bits = modifierBits(m), ctl = m.control || m.platform, k = String(e.key ?? "");
    if (this.select) {
      if (k === "space") { this.pick(this.select.hi); cx.notify(); return; }
      if (k.length === 1 && !ctl) {
        const i = this.select.options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(k.toLowerCase()));
        if (i >= 0) this.select.hi = i;
        cx.notify();
      }
      return;
    }
    if ((ctl && k === "r") || k === "f5") { this.cmd({ t: "reload" }); return; }
    if (ctl && (k === "=" || k === "+")) { this.setZoom(zoomIn(this.pageZoom)); cx.notify(); return; }
    if (ctl && k === "-") { this.setZoom(zoomOut(this.pageZoom)); cx.notify(); return; }
    if (ctl && k === "0") { this.setZoom(1); cx.notify(); return; }
    if (ctl && k === "v") { const text = cx.read_from_clipboard(); if (text) this.cmd({ t: "text", text }); return; }
    if (ctl && editCommand(k)) {
      this.sendEvents(ctrlKeyEvents(k, bits));
      if (k === "c" || k === "x") this.cmd({ t: "copy" });
      return;
    }
    if (KEYS[k]) this.sendEvents(keyEvents(k, bits));
    else if (ctl && k.length === 1) this.sendEvents(ctrlKeyEvents(k, bits));
    else if (e.key_char) this.cmd({ t: "text", text: e.key_char });
  }

  // ---- the right-click menu ----
  openMenu(e, cx) {
    const z = this.herdrZoom(), p = e.local_position || { x: 0, y: 0 };
    const rows = menuRows({ clipboardText: cx.read_from_clipboard() || "", hasUrl: Boolean(this.url) });
    const area = this.size ? { w: this.size.width / z, h: this.size.height / z } : { w: 1e6, h: 1e6 };
    const at = menuPlace({ x: p.x / z, y: p.y / z }, menuSize(rows), area);
    this.menu = { ...at, rows, hi: -1 };
    this.select = null;
    cx.notify();
  }
  closeMenu(cx) { this.menu = null; this.select = null; cx.notify(); }
  menuKey(name, cx) {
    const m = this.menu, n = m.rows.length;
    if (name === "down") m.hi = menuStep(m.rows, m.hi < 0 ? n - 1 : m.hi, 1);
    else if (name === "up") m.hi = menuStep(m.rows, m.hi < 0 ? 0 : m.hi, -1);
    else if (name === "enter") { if (m.hi >= 0) return this.choose(m.hi, cx); }
    else if (name === "escape" || name === "tab") this.menu = null;
    cx.notify();
  }
  choose(i, cx) {
    const row = this.menu?.rows[i];
    if (!row || !row.label || row.disabled) return;
    this.menu = null;
    switch (row.id) {
      case "copy": this.cmd({ t: "copy" }); break;
      case "paste": { const text = cx.read_from_clipboard(); if (text) this.cmd({ t: "text", text }); break; }
      case "selectall": this.cmd({ t: "selectall" }); break;
      case "reload": this.cmd({ t: "reload" }); break;
      case "chrome": this.openChrome(cx); break;
    }
    this.focus.focus();
    cx.notify();
  }
  // The same as the Artifact list's "Open page": the Claude Artifacts window, else the browser.
  openChrome(cx) {
    if (!this.url) return;
    const url = this.url;
    cx.spawn(async (cx) => {
      const r = await exec("bash", ["-c", 'command -v artifacts-app >/dev/null && { setsid artifacts-app "$1" >/dev/null 2>&1 & exit 0; }; exit 9', "open", url]).catch(() => null);
      if (r?.code === 0) { this.say("Opened in Claude Artifacts", cx, 3000); cx.notify(); return; }
      try { cx.open_url(url); this.say("Opened in the browser", cx, 3000); } catch (e) { this.say(`Could not open: ${e?.message ?? e}`, cx, 3000); }
      cx.notify();
    });
  }

  // ---- a page <select> and the page's dialogs ----
  selectKey(name, cx) {
    const s = this.select, n = s.options.length;
    const step = (d) => { let i = s.hi; for (let k = 0; k < n; k++) { i = (i + d + n) % n; if (!s.options[i].disabled) break; } s.hi = i; };
    if (name === "down") step(1); else if (name === "up") step(-1);
    else if (name === "home") { s.hi = -1; step(1); } else if (name === "end") { s.hi = n; step(-1); }
    else if (name === "enter" || name === "space") this.pick(s.hi);
    else if (name === "escape" || name === "tab") this.select = null;
    cx.notify();
  }
  pick(i) { if (!this.select || !this.select.options[i] || this.select.options[i].disabled) return; this.cmd({ t: "pick", id: this.select.id, index: i }); this.select = null; }
  answer(accept) {
    if (!this.dialog) return;
    this.cmd({ t: "dialog", accept, ...(this.dialog.kind === "prompt" && accept ? { text: this.dialogInput.value() } : {}) });
    this.dialog = null; this.focus.focus();
  }

  // ---- drawing ----
  btn(t, id, label, tip, fn) {
    return div().id(id).h(22).px(8).flex().items_center().flex_none().rounded(5).text_size(11.5).cursor_pointer().text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((e, cx) => { fn(cx); cx.notify(); }).child(label);
  }

  header(t) {
    const note = this.note?.text || (this.loading && this.fs.frames.length ? "loading…" : this.status);
    return h_flex().id("av-header").h(34).w_full().flex_none().px(10).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().flex_1().min_w(0).gap(10).items_center()
        .child(div().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(this.title || this.pageTitle || "Artifact"))
        .child(div().flex_none().max_w(320).truncate().text_size(11).text_color(t.dim).child(note || " ")))
      .child(h_flex().flex_none().gap(2).items_center()
        .child(this.btn(t, "av-zoom-out", "−", "Zoom out (Ctrl -)", () => this.setZoom(zoomOut(this.pageZoom))))
        .child(this.btn(t, "av-zoom", zoomLabel(this.pageZoom), "Back to 100% (Ctrl 0)", () => this.setZoom(1)))
        .child(this.btn(t, "av-zoom-in", "+", "Zoom in (Ctrl =)", () => this.setZoom(zoomIn(this.pageZoom))))
        .child(this.btn(t, "av-reload", "Reload", "Load the page again (Ctrl R)", () => this.cmd({ t: "reload" })))
        .when(Boolean(this.url), (el) => el.child(this.btn(t, "av-chrome", "Open in Chrome", "Open the published page in Chrome", (cx) => this.openChrome(cx)))));
  }

  menuBox(t) {
    const m = this.menu; if (!m) return null;
    const size = menuSize(m.rows);
    const rows = m.rows.map((r, i) => {
      if (!r.label) return div().h(9).flex().items_center().child(div().h(1).w_full().bg(t.border));
      const el = h_flex().id("av-menu-" + r.id).h(26).px(10).gap(16).items_center().justify_between().rounded(5).text_size(12.5)
        .bg(i === m.hi ? t.selected : t.popover).text_color(r.disabled ? t.dim : t.foreground)
        .child(div().child(r.label)).child(div().text_size(11).text_color(t.dim).child(r.hint || ""));
      return r.disabled ? el.tooltip(r.tip || "") : el.cursor_pointer().hover((x) => x.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.choose(i, cx); });
    });
    return v_flex().id("av-menu").absolute().left(m.x).top(m.y).w(size.w).p(4).rounded(8).bg(t.popover).border_1().border_color(t.border).shadow_lg().children(rows);
  }

  selectMenu(t) {
    const s = this.select; if (!s || !this.size) return null;
    const z = this.herdrZoom(), box = selectBox(s, { w: this.size.width / z, h: this.size.height / z }, z);
    let group = null; const rows = [];
    s.options.forEach((o, i) => {
      if (o.group && o.group !== group) { group = o.group; rows.push(div().h(22).px(8).flex().items_end().text_size(10.5).text_color(t.dim).child(o.group)); }
      rows.push(div().id("av-opt-" + i).h(26).px(10).flex().items_center().rounded(5).text_size(12.5).truncate()
        .bg(i === s.hi ? t.selected : t.popover).text_color(o.disabled ? t.dim : t.foreground)
        .when(!o.disabled, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pick(i); cx.notify(); })
        .child((i === s.selected ? "✓ " : "   ") + o.label));
    });
    // The position sits on a plain outer box and the scrolling list inside it: a scrollbar wrapper drops absolute positioning.
    return div().id("av-select").absolute().left(box.x).top(box.y).w(box.w).h(box.h).rounded(8).bg(t.popover).border_1().border_color(t.border).shadow_lg()
      .child(v_flex().id("av-select-scroll").size_full().p(4).overflow_y_scrollbar().children(rows));
  }

  dialogBox(t) {
    const d = this.dialog; if (!d) return null;
    const leave = d.kind === "beforeunload";
    const btn = (id, label, primary, fn) => div().id(id).h(28).px(14).flex().items_center().rounded(6).text_size(12.5).cursor_pointer()
      .bg(primary ? t.accent : t.raised).text_color(primary ? t.accent_foreground : t.foreground).hover((s) => s.opacity(0.85))
      .on_click((e, cx) => { fn(); cx.notify(); }).child(label);
    const stop = (e, cx) => cx.stop_propagation();
    return div().id("av-dialog").absolute().top(0).left(0).size_full().flex().items_start().justify_center().pt(48).bg("#00000066")
      .on_mouse_down("left", stop).on_mouse_down("right", stop).on_mouse_down("middle", stop)
      .child(v_flex().w(420).p(16).gap(10).rounded(10).bg(t.popover).border_1().border_color(t.border).shadow_lg()
        .child(div().text_size(11).text_color(t.dim).child("This page says"))
        .child(div().text_size(13).text_color(t.foreground).child(leave ? "Leave this page? Changes you made may not be saved." : d.message || " "))
        .when(d.kind === "prompt", (el) => el.child(Input.new(this.dialogInput).h(28).text_size(12.5)))
        .child(h_flex().gap(8).justify_end()
          .when(d.kind !== "alert", (el) => el.child(btn("av-dlg-cancel", leave ? "Stay" : "Cancel", false, () => this.answer(false))))
          .child(btn("av-dlg-ok", leave ? "Leave" : "OK", true, () => this.answer(true)))));
  }

  render(cx) {
    const t = theme(), z = this.herdrZoom();
    // Bottom: the incoming frame (loading, covered). Above it: frames GPUI already drew, newest on top.
    const layer = (f) => { const b = frameBox(f, z); return image(f.file).absolute().top(0).left(0).w(b.w).h(b.h); };
    const layers = [...(this.fs.incoming ? [layer(this.fs.incoming)] : []), ...this.fs.frames.map(layer)];
    const overlay = this.menu || this.select;
    const closeAll = (e, cx) => { cx.stop_propagation(); this.closeMenu(cx); };
    const page = div().id("av-page").relative().flex_1().w_full().overflow_hidden().bg(this.fs.frames.length ? "#ffffff" : t.background)
      .when(this.cursor === "pointer", (el) => el.cursor_pointer())
      .when(this.cursor === "text", (el) => el.cursor_text())
      .on_size_change((size, cx) => { this.size = size; this.sendSize(false); })
      .track_focus(this.focus)
      .key_context("ArtifactView")
      .when(true, (el) => CLAIMED.reduce((el, k) => el.on_action("artifact-view::" + k, (_e, cx) => this.claimed(k, cx)), el))
      .on_mouse_down("left", (e) => { if (this.dialog) return; this.focus.focus(); if (!this.blocked()) this.mouse("mousePressed", e, "left"); })
      .on_mouse_down("middle", (e) => { if (this.dialog) return; this.focus.focus(); if (!this.blocked()) this.mouse("mousePressed", e, "middle"); })
      .on_mouse_down("right", (e, cx) => { if (this.dialog) return; this.focus.focus(); this.openMenu(e, cx); }) // ours: never sent to the page
      // While a button is held, follow the pointer and catch its release anywhere in the window.
      .on_window_mouse_up("left", (e) => { if (this.buttons & 1) this.mouse("mouseReleased", e, "left"); })
      .on_window_mouse_up("middle", (e) => { if (this.buttons & 4) this.mouse("mouseReleased", e, "middle"); })
      .on_window_mouse_move((e) => { if (this.buttons) this.mouse("mouseMoved", e); })
      .on_mouse_move((e) => { if (!this.buttons && !this.blocked()) this.mouse("mouseMoved", e); })
      .on_scroll_wheel((e) => { const p = e.local_position; if (p && !this.blocked()) this.cmd({ t: "wheel", x: p.x, y: p.y, dx: -e.delta.x, dy: -e.delta.y, modifiers: modifierBits(e.modifiers) }); })
      .on_key_down((e, cx) => { this.key(e, cx); cx.stop_propagation(); })
      .children(layers.length ? layers : [div().size_full().flex().items_center().justify_center().px(24).text_size(13).text_color(t.muted).child(this.status || "loading…")])
      .when(Boolean(overlay), (el) => el.child(div().id("av-backdrop").absolute().top(0).left(0).size_full()
        .on_mouse_down("left", closeAll).on_mouse_down("right", closeAll).on_mouse_down("middle", closeAll)))
      .when(Boolean(this.menu), (el) => el.child(this.menuBox(t)))
      .when(Boolean(this.select), (el) => el.child(this.selectMenu(t)))
      .when(Boolean(this.dialog), (el) => el.child(this.dialogBox(t)));
    return v_flex().id("av-root").size_full().bg(t.background).child(this.header(t)).child(page);
  }

  async close() {
    this.closed = true;
    try { this.sock?.close(); } catch {}
  }
}
