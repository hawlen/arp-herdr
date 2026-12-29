// Artifacts: every artifact the agents published (the Claude Code `Artifact` tool), newest first, as a view
// of the layout stack "main-stack" (the third tab, Agent | Plan | Artifact; the viewbar mod flips to it).
//   Filter   All | Session (the focused agent's Claude session; by folder when the hook knows none) | Space
//            (published from inside the focused space's folder) + a search box.
//   Row      title (the page's <title> while the file exists), description, folder, versions, age, the file marker.
//   Picture  the miniature grows to four times its size while the pointer rests on it (the owner, 2026-12-11), from its
//            own corner, moved to stay inside the view. Space shows the selected row's picture large, and the
//            arrows then flip through the pictures; Esc or Space puts it away. (`artifacts.zoom` does the same.)
//   Actions  Open here (the page as a tab in Herdr, through the artifact-view mod; only for a local .html page that
//            exists) · Open Link (the published page in the Claude Artifacts window, else the browser) · Copy Link.
//            Only these three (logic.js rowActions): the owner found six buttons too many.
//   Keys     up/down/pageup/pagedown/home/end move, enter opens it here when it can, else the page; space shows the picture large, / searches,
//            esc leaves the search, then the tab.
// The data: scan.py reads the Claude Code transcripts incrementally (cache: <app home>/data/artifacts/index.json).
// Which session a terminal runs: <app home>/data/agent-sessions/<terminal>.jsonl, written by the statuses hook.
// `props().root` overrides the transcripts folder (tests).

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { agents, panes, spaces, focused, shared, run, theme, settings, props, appHome, home, exec, readTextFile, nextCommand, checking } from "herdr";
import { MODES, MODE_LABEL, parseArtifacts, sessionFileName, lastSessionId, lastFolder, filterArtifacts, emptyText, age, moveSel, looksLikeUi, fullDate, originText, zoomBox, canOpenHere, viewTab, rowActions } from "./logic.js";

const VIEW_KEY = "plan-review.view"; // the stack side the viewbar flipped to
const MY_VIEW = "artifacts";
const MAX_ROWS = 300;
const POLL_MS = 15000;
const TW = 112, TH = 70; // the miniature
const ZOOM = 4; // how many times larger the picture is while the pointer is on its miniature
const DWELL_MS = 120; // the pointer rests this long on a miniature before it grows (moving across the list shows nothing)
const LAST = (globalThis.__artifactsLast ??= {}); // tab -> the agent last focused there

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

export default class Artifacts extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search title, description, folder" });
    this.list = [];
    this.state = "loading"; // loading | ready | error
    this.error = "";
    this.scanMs = null;
    const m0 = props()?.mode ?? store.get("artifacts.mode", "all"); // props().mode: the layout can pick the start filter (tests)
    this.mode = MODES.includes(m0) ? m0 : "all";
    this.query = "";
    this.sel = 0;
    this.typing = false;
    this.flash = null;
    this.scanning = false;
    this.wasShown = false;
    this.focusing = false;
    this.sessions = new Map(); // terminal -> session id (or null: none recorded)
    this.sessionFor = null;
    this.scrolled = null;
    this.zoom = null; // the picture shown large: { url, src, x, y, w, h, held } (held: by Space, not by the pointer)
    this.pend = null; // the miniature the pointer is resting on, until DWELL_MS has passed
    this.rootBox = null; // where this view is in the window (from the pointer's moves), to place the large picture
    this.size = null; // this view's size
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.sel = 0; cx.notify(); });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.input.on("submit", (_e, cx) => { const a = this.current(); if (a) this.activate(a, cx); });
    if (checking()) return;
    this.scan(cx);
    cx.timer.every(POLL_MS, (cx) => { if (this.isShown()) { this.scan(cx); this.syncSession(cx, true); } });
    cx.timer.every(1000, (cx) => this.syncSession(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^artifacts\./, "");
        if (c === "focus") { this.wantKeys(cx); this.scan(cx); }
        else if (c === "refresh") this.scan(cx);
        else if (c === "zoom") this.toggleZoom();
        cx.notify();
      }
    });
  }

  isShown() {
    const v = shared(VIEW_KEY);
    return v == null || v === MY_VIEW || v === undefined;
  }

  // The keyboard: the element is not in the window yet in the frame the view first shows, so focus() is retried.
  wantKeys(cx) {
    if (this.focusing) return;
    this.focusing = true;
    cx.spawn(async (cx) => {
      const sleep = (ms) => new Promise((ok) => cx.timer.after(ms, ok));
      try {
        for (let i = 0; i < 25; i++) {
          await sleep(40);
          this.handle.focus();
          await sleep(20);
          if (this.handle.is_focused()) break;
        }
      } catch {} finally { this.focusing = false; }
    });
  }

  scan(cx) {
    if (this.scanning) return;
    this.scanning = true;
    const root = props()?.root ?? `${home()}/.claude/projects`;
    cx.spawn(async (cx) => {
      const t0 = Date.now();
      try {
        const r = await exec("python3", ["-I", `${appHome()}/mods/artifacts/scan.py`, "--root", root, "--cache", `${appHome()}/data/artifacts/index.json`,
          "--thumbs", `${appHome()}/data/artifacts/thumbs`, "--thumbs-rel", "data/artifacts/thumbs"], { timeout: 120000 });
        this.list = parseArtifacts(r.stdout);
        this.state = "ready";
        this.error = "";
        this.scanMs = Date.now() - t0;
      } catch (e) {
        this.state = "error";
        this.error = String(e?.message ?? e).split("\n")[0].slice(0, 200);
      }
      this.scanning = false;
      cx.notify();
    });
  }

  // ---- what the focused agent / space are ------------------------------------------------------------------

  scope() {
    const f = focused();
    const all = agents();
    if (f?.terminal && all.some((a) => a.address === f.terminal && a.tab === f.tab)) LAST[f.tab] = f.terminal;
    const mine = f?.tab ? all.filter((a) => a.tab === f.tab) : [];
    const agent = mine.find((a) => a.address === f?.terminal) ?? mine.find((a) => a.address === LAST[f?.tab]) ?? mine[0] ?? null;
    const terminal = agent?.address ?? null;
    const cwd = (terminal && panes().find((p) => p.terminal === terminal)?.cwd) || (f?.terminal === terminal ? f?.cwd : null) || null;
    const folder = f?.space ? spaces().find((s) => s.id === f.space)?.folder ?? null : null;
    this.sessionFor = terminal; // the timer in init reads its session file when it changes
    return { terminal, sessionId: terminal ? this.sessions.get(terminal) ?? null : null, cwd, folder, spaceName: f?.space ? spaces().find((s) => s.id === f.space)?.name ?? "" : "" };
  }

  // The session file of the terminal in scope: read when the terminal changes, and again with every scan
  // (a new session in the same terminal appends a line).
  syncSession(cx, force = false) {
    const terminal = this.sessionFor;
    if (!terminal || (!force && this.loadedFor === terminal) || this.reading) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      let id = null;
      try { id = lastSessionId(await readTextFile(`${appHome()}/data/agent-sessions/${sessionFileName(terminal)}`)); } catch {}
      this.sessions.set(terminal, id);
      this.loadedFor = terminal;
      this.reading = false;
      cx.notify();
    });
  }

  // ---- actions ----------------------------------------------------------------------------------------------

  current() { return this.rows?.[this.sel] ?? null; }

  say(text, cx) {
    const mark = { text };
    this.flash = mark;
    cx.timer.after(2200, (cx) => { if (this.flash === mark) { this.flash = null; cx.notify(); } });
    cx.notify();
  }

  // Enter: the page as a tab in Herdr when there is a local page, else the published page.
  activate(a, cx) { if (canOpenHere(a)) this.openHere(a); else this.openPage(a, cx); }

  openHere(a) { run("tab.new", viewTab(a)); }

  // What a button of the selected row does (logic.js rowActions names them).
  act(id, a, cx) {
    if (id === "here") this.openHere(a);
    else if (id === "link") this.openPage(a, cx);
    else if (id === "copy") this.copy(a.url, "Link", cx);
  }

  // this setup: the Claude Artifacts window (artifacts-app, one window with tabs); the browser when it is missing.
  openPage(a, cx) {
    cx.spawn(async (cx) => {
      const r = await exec("bash", ["-c", 'command -v artifacts-app >/dev/null && { setsid artifacts-app "$1" >/dev/null 2>&1 & exit 0; }; exit 9', "open", a.url]).catch(() => null);
      if (r?.code === 0) { this.say("Opened in Claude Artifacts", cx); return; }
      try { cx.open_url(a.url); this.say("Opened in the browser", cx); } catch (e) { this.say(`Could not open: ${e?.message ?? e}`, cx); }
    });
  }

  copy(text, what, cx) { try { cx.write_to_clipboard(text); this.say(`${what} copied`, cx); } catch (e) { this.say(`Could not copy: ${e?.message ?? e}`, cx); } }

  setMode(mode, cx) { this.mode = mode; store.set("artifacts.mode", mode); this.sel = 0; this.scrolled = null; this.zoom = null; cx.notify(); }

  // ---- the picture, four times as large --------------------------------------------------------------------

  // The pointer moved on a miniature; e.bounds says where the miniature is in the window. It grows once the
  // pointer has rested there for DWELL_MS.
  hover(a, e, cx) {
    if (!a.thumb || (this.zoom?.url === a.url && !this.zoom.held)) return;
    if (this.pend?.url === a.url) { this.pend.bounds = e?.bounds ?? this.pend.bounds; return; }
    const mark = (this.pend = { url: a.url, bounds: e?.bounds ?? null });
    cx.timer.after(DWELL_MS, (cx) => {
      if (this.pend !== mark) return;
      this.pend = null;
      this.showZoom(a, mark.bounds, false);
      cx.notify();
    });
  }

  // The pointer left a miniature: its picture is small again (one held by Space stays).
  unhover(a, cx) {
    if (this.pend?.url === a.url) this.pend = null;
    if (this.zoom?.url === a.url && !this.zoom.held) { this.zoom = null; cx.notify(); }
  }

  // bounds: the miniature in the window (px of the window: divided by the zoom here). Without them (Space, no
  // pointer): beside the list's left edge, half way down. The large picture is the 1600x1000 render when the
  // scanner has made it, else the miniature's own file (soft) until then.
  showZoom(a, bounds, held) {
    const z = Number(settings()?.zoom) || 1;
    const root = this.rootBox;
    const size = root ?? this.size;
    const view = size ? { width: size.width / z, height: size.height / z } : null;
    const thumb = bounds && root
      ? { x: (bounds.x - root.x) / z, y: (bounds.y - root.y) / z, width: bounds.width / z, height: bounds.height / z }
      : view ? { x: 14, y: Math.max(52, (view.height - TH * ZOOM) / 2), width: TW, height: TH } : null;
    const box = thumb && view ? zoomBox(thumb, view, ZOOM) : null;
    this.zoom = box ? { url: a.url, src: a.big || a.thumb, held, ...box } : null;
  }

  // Space (or `artifacts.zoom`): the selected row's picture large, until Space or Esc.
  toggleZoom() {
    const a = this.current();
    if (this.zoom?.held) this.zoom = null;
    else if (a?.thumb) this.showZoom(a, null, true);
  }

  key(e, cx) {
    const k = e.keystroke;
    const n = this.rows?.length ?? 0;
    // With a picture held large, the arrows flip through the pictures.
    const follow = () => { if (this.zoom?.held) { const a = this.current(); if (a?.thumb) this.showZoom(a, null, true); else this.zoom = null; } };
    const move = (d) => { this.sel = moveSel(this.sel, d, n); follow(); cx.stop_propagation(); cx.notify(); };
    if (k === "space" && !this.typing) { this.toggleZoom(); cx.stop_propagation(); return cx.notify(); }
    if (k === "down") return move(1);
    if (k === "up") return move(-1);
    if (k === "pagedown") return move(8);
    if (k === "pageup") return move(-8);
    if (!this.typing && k === "home") { this.sel = n ? 0 : -1; follow(); cx.stop_propagation(); return cx.notify(); }
    if (!this.typing && k === "end") { this.sel = n - 1; follow(); cx.stop_propagation(); return cx.notify(); }
    if (k === "enter" && !this.typing) { const a = this.current(); if (a) this.activate(a, cx); cx.stop_propagation(); return; }
    if (k === "escape") {
      cx.stop_propagation();
      if (this.zoom?.held) this.zoom = null;
      else if (this.typing) { this.input.blur(); this.handle.focus(); }
      else if (this.query) { this.input.set_value(""); this.query = ""; }
      else run("viewbar.agent");
      return cx.notify();
    }
    if (k === "/" && !this.typing) { this.input.focus(); cx.stop_propagation(); }
  }

  // ---- view -------------------------------------------------------------------------------------------------

  button(t, id, label, tip, on, click, primary = false) {
    return h_flex().id(id).h(22).px(8).items_center().rounded(5).text_size(11.5).cursor_pointer().flex_none()
      .border_1().border_color(primary ? t.accent : t.border).text_color(primary ? t.foreground : t.muted)
      .when(primary, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); click(cx); })
      .child(label);
  }

  row(t, a, i, here, home_) {
    const on = i === this.sel;
    const ui = looksLikeUi(a);
    const meta = (txt, tip) => div().flex_none().text_size(11).text_color(t.dim).tooltip(tip).child(txt);
    // The miniature: the page as headless Chrome drew it (scan.py), or a plain tile for an artifact with no local page.
    // With a picture: it grows while the pointer rests on it (hover / unhover). Without: a line saying why.
    const thumb = div().id(`art-thumb-${i}`).flex_none().w(TW).h(TH).rounded(6).overflow_hidden().border_1().border_color(this.zoom?.url === a.url ? t.accent : t.border).bg(t.raised)
      .when(!a.thumb, (el) => el.tooltip(a.file ? "No preview yet: the page is rendered on the next scan" : "A document or deck: no local page to preview"))
      .when(Boolean(a.thumb), (el) => el.on_mouse_move((e, cx) => this.hover(a, e, cx)).on_hover((over, cx) => { if (!over) this.unhover(a, cx); }))
      .child(a.thumb ? image(a.thumb).w(TW).h(TH)
        : v_flex().size_full().items_center().justify_center().gap(3)
          .child(div().text_size(20).font_semibold().text_color(t.dim).child((a.title.trim()[0] ?? "?").toUpperCase()))
          .child(div().text_size(9.5).text_color(t.dim).child(a.file ? "PAGE" : "DOC")));
    const origin = this.mode === "all" ? [fullDate(a.lastAt), originText(a, home_)].filter(Boolean).join("  ·  ") : "";
    return h_flex().id(`art-${i}`).flex_none().px(14).py(8).gap(12).items_start().border_b(1).border_color(t.border).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.sel = i; this.handle.focus(); cx.notify(); })
      .child(thumb)
      .child(v_flex().flex_1().min_w(0).gap(5)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(a.exists ? t.done : "#00000000").border_1().border_color(a.exists ? t.done : t.dim)
          .tooltip(a.exists ? `Source file exists: ${a.file}` : a.file ? `Source file is gone: ${a.file}` : "A document or deck: it has no local file"))
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(a.title))
        .when(ui, (el) => el.child(div().flex_none().px(5).h(16).rounded(4).bg(t.raised).text_size(10).font_semibold().text_color(t.muted).tooltip("Looks like a UI design").child("UI")))
        .child(meta(lastFolder(a.cwd, home_), a.cwd))
        .child(meta(a.versions > 1 ? `v${a.versions}` : "v1", `${a.versions} publish${a.versions === 1 ? "" : "es"}`))
        .child(div().flex_none().w(34).text_size(11).text_color(t.dim).child(age(a.lastAt))))
      .child(div().pl(15).min_w(0).truncate().text_size(11.5).text_color(t.muted).child(a.description || a.file))
      .when(Boolean(origin), (el) => el.child(div().pl(15).min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(`${a.cwd}\nsession ${a.sessionId}`).child(origin)))
      .when(on, (el) => el.child(h_flex().pl(15).pt(2).gap(6).items_center()
        .children(rowActions(a).map((b) => this.button(t, `art-${b.id}-${i}`, b.label, b.tip, true, (cx) => this.act(b.id, a, cx), b.primary))))));
  }

  render(cx) {
    const t = theme();
    const f = focused();
    const shown = shared(VIEW_KEY) === MY_VIEW;
    if (shown && !this.wasShown && !checking()) { this.wantKeys(cx); }
    this.wasShown = shown;
    if (!shown && (this.zoom || this.pend)) { this.zoom = null; this.pend = null; } // flipped away: nothing stays large
    const sc = this.scope();
    const { items, by } = filterArtifacts(this.list, this.mode, sc, this.query);
    this.rows = items;
    if (this.sel >= items.length) this.sel = items.length ? items.length - 1 : 0;
    if (this.zoom && !items.some((a) => a.url === this.zoom.url)) this.zoom = null; // its row is gone from the list
    const z = this.zoom;
    const shownRows = items.slice(0, MAX_ROWS);
    if (shownRows[this.sel] && shownRows[this.sel].url !== this.scrolled) { this.scrolled = shownRows[this.sel].url; this.scroll.scroll_to_item(this.sel); }
    const home_ = home();
    const counts = Object.fromEntries(MODES.map((m) => [m, filterArtifacts(this.list, m, sc, this.query).items.length]));
    const seg = (m) => {
      const on = this.mode === m;
      return h_flex().id(`art-mode-${m}`).h(22).px(9).gap(5).items_center().rounded(5).text_size(12).cursor_pointer()
        .border_1().border_color(on ? t.border : "#00000000")
        .when(on, (el) => el.bg(t.background).text_color(t.foreground)).when(!on, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
        .tooltip(m === "all" ? "Every artifact" : m === "session" ? "Published by the focused agent's session" : `Published from ${sc.spaceName || "the focused space"}'s folder`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.setMode(m, cx); })
        .child(MODE_LABEL[m]).child(div().text_size(10.5).text_color(t.dim).child(String(counts[m])));
    };
    const note = this.mode === "session" && by === "folder" ? "by folder: no session recorded for this terminal" : this.mode === "space" && sc.folder ? sc.folder.replace(home_, "~") : "";
    let body;
    if (this.state === "loading") body = [div().p(18).text_size(12).text_color(t.dim).child("Reading the transcripts…")];
    else if (this.state === "error") body = [div().p(18).text_size(12).text_color(t.blocked).child(`Could not scan the transcripts: ${this.error}`)];
    else if (!items.length) body = [div().p(18).text_size(12).text_color(t.dim).child(emptyText(this.mode, { total: this.list.length, searching: Boolean(this.query.trim()), by, hasSession: Boolean(sc.sessionId), hasFolder: Boolean(sc.folder) }))];
    else body = shownRows.map((a, i) => this.row(t, a, i, sc, home_)).concat(items.length > MAX_ROWS ? [div().p(12).text_size(11.5).text_color(t.dim).child(`${items.length - MAX_ROWS} more: search to narrow the list`)] : []);
    return v_flex().id("artifacts").size_full().bg(t.background).text_color(t.foreground).track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_move((e) => { if (e?.bounds) this.rootBox = e.bounds; })
      .on_size_change((size) => { this.size = size; })
      .child(h_flex().h(44).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Artifacts"))
        .child(h_flex().gap(2).p(2).rounded(8).bg(t.raised).children(MODES.map(seg)))
        .child(h_flex().id("art-search").flex_1().min_w(150).max_w(360).h(28).px(8).gap(6).items_center().rounded(7).border_1().border_color(this.query.trim() ? t.accent : t.border).bg(t.chrome)
          .on_key_down((e, cx) => this.key(e, cx))
          .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12).text_color(t.foreground)))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(this.flash ? t.accent : t.dim).child(this.flash?.text ?? (this.scanMs != null ? `${this.list.length} total · scanned in ${this.scanMs} ms` : "")))
        .child(this.button(t, "art-refresh", "Refresh", "Scan the transcripts again", true, (cx) => this.scan(cx))))
      .when(Boolean(note), (el) => el.child(div().flex_none().px(14).py(4).text_size(11).text_color(t.dim).border_b(1).border_color(t.border).truncate().child(note)))
      .child(v_flex().id("art-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).children(body))
      // The large picture, over the list. No id and no handlers: the pointer goes through it, so the miniature
      // under it stays hovered and the picture does not flicker.
      .when(Boolean(z), (el) => el.child(div().absolute().left(z.x).top(z.y).w(z.w).h(z.h).rounded(8).overflow_hidden().border_1().border_color(t.accent).bg(t.raised).shadow_lg()
        .child(image(z.src).w(z.w).h(z.h))));
  }
}
