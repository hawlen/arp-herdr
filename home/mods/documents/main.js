// Documents: what the agents wrote up (research, notes, findings), read like a plan, as a view of the layout
// stack "main-stack" (Agent | Plan | Document | Artifact; the viewbar mod flips to it).
//   Filter   All | Session (written by the focused agent's session) | Space (written inside the focused
//            space's folder) + a search box (title, folder, text).
//   Left     the documents, newest first. Right: the selected one, drawn from its markdown.
//   Corners  the "deck" design: a bracket in each corner of the document. Top corners grow it (the document
//            alone, then full screen), bottom corners shrink it back, one level per click. Esc shrinks too.
//   Actions  Export .odt · Export .pdf (LibreOffice, into ~/Documents/Herdr Documents) · Open the exported file ·
//            Open .md (the source, xdg-open) · Copy path · Continue (copies a prompt for an agent; nothing is typed).
//   Keys     up/down/pageup/pagedown/home/end move, / searches, esc leaves the search, then the tab.
// The data: <app home>/data/documents/docs/<id>.md + <id>.json, written by herdr-doc (bin/herdr-doc.mjs).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle, TextView } from "gpui-base";
import { agents, panes, spaces, focused, shared, run, theme, props, appHome, home, exec, readTextFile, watchFolder, nextCommand, window, checking, settings, layout, setShared } from "herdr";
import { MODES, MODE_LABEL, STORE_DIR, dragWidth, toHide, EXPAND_LABEL, CORNERS, cornerLook, parseMeta, filterDocs, emptyText, age, fullDate, moveSel, continuePrompt } from "./logic.js";

const VIEW_KEY = "plan-review.view"; // the stack side the viewbar flipped to
const MY_VIEW = "documents";
const LIST_W = 300; // the list's width until the divider is dragged (then remembered)
const LIST_MIN = 150;
const READER_MIN = 320; // the reader keeps at least this much when the list is dragged wide
const MAX_TEXT = 400000; // characters drawn; a longer document says so and opens in full as .md
const LAST = (globalThis.__documentsLast ??= {}); // tab -> the agent last focused there
const ICON = (n) => `mods/viewbar/icons/${n}.svg`;
const EXPAND_KEY = "documents.expand"; // shared: { level, hidden, fs } while a document is expanded

function findNode(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.id === id) return tree;
  for (const c of tree.children ?? []) { const r = findNode(c, id); if (r) return r; }
  return null;
}
const isOpen = (id) => { const n = findNode(layout(), id); return Boolean(n) && !n.hidden; };

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

export default class Documents extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search title, folder, text" });
    this.dir = props()?.root ?? `${appHome()}/${STORE_DIR}`; // props().root: tests
    this.list = [];
    this.texts = new Map(); // id -> markdown
    this.state = "loading"; // loading | ready | error
    this.error = "";
    const m0 = props()?.mode ?? store.get("documents.mode", "all");
    this.mode = MODES.includes(m0) ? m0 : "all";
    this.query = "";
    this.selId = store.get("documents.sel", null);
    this.typing = false;
    this.flash = null;
    this.busy = null; // "odt" | "pdf" while an export runs
    this.listW = Math.max(LIST_MIN, Number(store.get("documents.listW", LIST_W)) || LIST_W);
    this.drag = null; // { x, w } while the divider is held
    // Expand: 0 normal, 1 the reader alone in the work area, 2 full screen. `hidden`: what each step hid (to show
    // again); `fs`: we made the window full screen. Kept in the home-wide shared store (not this copy's localStorage:
    // a restart can bring the view back as another copy), so a restart while expanded gives it all back.
    this.level = 0;
    this.hidden = { 1: [], 2: [] };
    this.fs = false;
    this.hc = null; // the corner mark under the pointer
    this.drawing = 0; // when the render in progress started (0: none); see render()
    this.cuts = 0;
    this.wasShown = false;
    this.focusing = false;
    this.sessions = new Map(); // terminal -> session id (or null)
    this.scrolled = null;
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (checking()) return;
    cx.timer.after(1500, (cx) => this.restoreSaved(cx)); // once the layout is up
    this.watch(cx);
    cx.timer.every(1000, (cx) => { this.heal(cx); this.syncSession(cx); });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^documents\./, "");
        if (c === "focus") { this.wantKeys(cx); this.load(cx); }
        else if (c === "refresh") this.load(cx);
        else if (c === "expand") this.expand(cx);
        else if (c === "shrink") this.shrink(cx);
        else if (c === "export-odt" || c === "export-pdf") { const d = this.current(); if (d) this.exportDoc(d, c.slice(7), cx); }
        cx.notify();
      }
    });
  }

  // The store: read once, then again whenever the folder changes (a 10 s poll when watching is not possible).
  watch(cx) {
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", this.dir]).catch(() => null);
      await this.load(cx);
      for (;;) {
        const changed = await watchFolder(this.dir).catch(() => null);
        if (!changed) await new Promise((ok) => cx.timer.after(10000, ok));
        else if (!changed.some((f) => /\.(json|md)$/.test(f) || f === this.dir || f === `${this.dir}/`)) continue;
        await this.load(cx);
      }
    });
  }

  async load(cx) {
    if (this.loading) return;
    this.loading = true;
    try {
      const r = await exec("ls", ["-1", this.dir]);
      const names = String(r?.stdout ?? "").split("\n").filter((n) => /\.json$/.test(n) && !n.startsWith("."));
      const list = [];
      for (const n of names) {
        const id = n.slice(0, -5);
        const meta = parseMeta(await readTextFile(`${this.dir}/${n}`).catch(() => ""), id);
        if (!meta) continue;
        const old = this.list.find((d) => d.id === id);
        if (!old || old.updatedAt !== meta.updatedAt || !this.texts.has(id)) this.texts.set(id, await readTextFile(`${this.dir}/${id}.md`).catch(() => ""));
        list.push(meta);
      }
      for (const id of [...this.texts.keys()]) if (!list.some((d) => d.id === id)) this.texts.delete(id);
      this.list = list;
      this.state = "ready";
      this.error = "";
    } catch (e) {
      this.state = "error";
      this.error = String(e?.message ?? e).split("\n")[0].slice(0, 200);
    }
    this.loading = false;
    cx.notify();
  }

  isShown() { return shared(VIEW_KEY) === MY_VIEW; }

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

  // ---- what the focused agent / space are ------------------------------------------------------------------

  scope() {
    const f = focused();
    const all = agents();
    if (f?.terminal && all.some((a) => a.address === f.terminal && a.tab === f.tab)) LAST[f.tab] = f.terminal;
    const mine = f?.tab ? all.filter((a) => a.tab === f.tab) : [];
    const agent = mine.find((a) => a.address === f?.terminal) ?? mine.find((a) => a.address === LAST[f?.tab]) ?? mine[0] ?? null;
    const terminal = agent?.address ?? null;
    const space = f?.space ? spaces().find((s) => s.id === f.space) : null;
    this.sessionFor = terminal;
    return { terminal, sessionId: terminal ? this.sessions.get(terminal) ?? null : null, folder: space?.folder ?? null, spaceName: space?.name ?? "" };
  }

  // The session the scoped terminal runs (the statuses hook's file), so Session follows a restarted agent's documents too.
  syncSession(cx) {
    const terminal = this.sessionFor;
    if (!terminal || this.loadedFor === terminal || this.reading) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      let id = null;
      try {
        const lines = String(await readTextFile(`${appHome()}/data/agent-sessions/${String(terminal).replace(/[^\w.-]/g, "_")}.jsonl`)).trim().split("\n");
        for (let i = lines.length - 1; i >= 0 && !id; i--) { try { id = JSON.parse(lines[i])?.sessionId || null; } catch {} }
      } catch {}
      this.sessions.set(terminal, id);
      this.loadedFor = terminal;
      this.reading = false;
      cx.notify();
    });
  }

  // ---- actions ----------------------------------------------------------------------------------------------

  current() { return this.rows?.find((d) => d.id === this.selId) ?? this.rows?.[0] ?? null; }
  mdPath(d) { return `${this.dir}/${d.id}.md`; }

  select(id, cx) { this.selId = id; store.set("documents.sel", id); cx.notify(); }

  say(text, cx, ms = 3500) {
    const mark = { text };
    this.flash = mark;
    cx.timer.after(ms, (cx) => { if (this.flash === mark) { this.flash = null; cx.notify(); } });
    cx.notify();
  }

  exportDoc(d, to, cx) {
    if (this.busy) return;
    this.busy = to;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("node", [`${appHome()}/mods/documents/bin/herdr-doc.mjs`, "--home", appHome(), "export", d.id, "--to", to], { timeout: 150000 });
        const file = String(r?.stdout ?? "").trim().split("\n").pop();
        if (r?.code && r.code !== 0 || !file) throw new Error(String(r?.stderr ?? "").trim() || `exit ${r?.code}`);
        await this.load(cx);
        this.say(`Saved ${file.replace(home(), "~")}`, cx, 6000);
      } catch (e) {
        this.say(`Export failed: ${String(e?.message ?? e).replace(/^herdr-doc: /, "").split("\n")[0].slice(0, 160)}`, cx, 8000);
      }
      this.busy = null;
      cx.notify();
    });
  }

  openFile(file, cx) {
    exec(window()?.platform === "macos" ? "open" : "xdg-open", [file]).catch((e) => this.say(`Could not open: ${String(e?.message ?? e).split("\n")[0]}`, cx));
    this.say(`Opening ${file.split("/").pop()}`, cx);
  }

  copy(text, what, cx) { try { cx.write_to_clipboard(text); this.say(`${what} copied`, cx); } catch (e) { this.say(`Could not copy: ${e?.message ?? e}`, cx); } }

  setMode(mode, cx) { this.mode = mode; store.set("documents.mode", mode); this.scrolled = null; cx.notify(); }

  key(e, cx) {
    const k = e.keystroke;
    const rows = this.rows ?? [];
    const n = rows.length;
    const at = Math.max(0, rows.findIndex((d) => d.id === this.current()?.id));
    const move = (d) => { const i = moveSel(at, d, n); if (i >= 0) this.select(rows[i].id, cx); cx.stop_propagation(); };
    if (k === "down") return move(1);
    if (k === "up") return move(-1);
    if (k === "pagedown") return move(8);
    if (k === "pageup") return move(-8);
    if (!this.typing && k === "home") return move(-n);
    if (!this.typing && k === "end") return move(n);
    if (k === "escape") {
      cx.stop_propagation();
      if (this.typing) { this.input.blur(); this.handle.focus(); }
      else if (this.level > 0) this.shrink(cx);
      else if (this.query) { this.input.set_value(""); this.query = ""; }
      else run("viewbar.agent");
      return cx.notify();
    }
    if (k === "/" && !this.typing) { this.input.focus(); cx.stop_propagation(); }
  }

  // ---- expand: two steps up, back one step at a time ------------------------------------------------------------

  saveExpand() { setShared(EXPAND_KEY, this.level ? { level: this.level, hidden: this.hidden, fs: this.fs } : null); }

  // A restart while expanded: show again what we hid (the layout keeps hidden nodes hidden across restarts) and
  // leave full screen if we entered it. Skipped when this copy is itself expanded (a reload, not a restart).
  restoreSaved(cx) {
    const v = shared(EXPAND_KEY);
    if (!v?.level || this.level > 0) return;
    for (const id of [...(v.hidden?.[2] ?? []), ...(v.hidden?.[1] ?? [])]) run("layout.show", { id });
    if (v.fs) this.fullscreen(false);
    setShared(EXPAND_KEY, null);
    cx.notify();
  }

  fullscreen(on) {
    try {
      const w = globalThis.window;
      if (typeof w?.toggle_fullscreen === "function" && Boolean(window()?.fullscreen) !== on) { w.toggle_fullscreen(); return true; }
    } catch {}
    return false;
  }

  expand(cx) {
    if (this.level >= 2) return;
    const level = this.level + 1;
    this.hidden[level] = toHide(level, isOpen);
    for (const id of this.hidden[level]) run("layout.hide", { id });
    if (level === 2) this.fs = this.fullscreen(true);
    this.level = level;
    this.saveExpand();
    this.wantKeys(cx);
    cx.notify();
  }

  shrink(cx) {
    if (this.level <= 0) return;
    const level = this.level;
    for (const id of this.hidden[level]) run("layout.show", { id });
    this.hidden[level] = [];
    if (level === 2 && this.fs) { this.fullscreen(false); this.fs = false; }
    this.level = level - 1;
    this.saveExpand();
    cx.notify();
  }

  // One corner mark (deck design): a 16 px hit area 3 px in from the corner, holding a small two-sided bracket.
  corner(t, c) {
    const look = cornerLook(c, this.level, this.hc === c);
    const color = { grow: t.accent, shrink: t.muted, ok: t.done, warn: t.ansi3 ?? t.working }[look.tone];
    const top = c[0] === "t", left = c[1] === "l";
    const mark = div().size(look.size).border_color(color).opacity(look.opacity);
    (top ? mark.border_t(1.5) : mark.border_b(1.5));
    (left ? mark.border_l(1.5) : mark.border_r(1.5));
    const box = h_flex().id(`doc-corner-${c}`).absolute().size(16).cursor_pointer()
      .tooltip(look.kind === "grow" ? EXPAND_LABEL.up[this.level] : `${EXPAND_LABEL.down[this.level]}${this.level > 0 ? " (Esc)" : ""}`)
      .on_hover((on, cx) => { const next = on ? c : this.hc === c ? null : this.hc; if (next !== this.hc) { this.hc = next; cx.notify(); } })
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); look.kind === "grow" ? this.expand(cx) : this.shrink(cx); })
      .child(mark);
    (top ? box.top(3).items_start() : box.bottom(3).items_end());
    (left ? box.left(3).justify_start() : box.right(3).justify_end());
    return box;
  }

  // ---- the divider between the list and the reader ---------------------------------------------------------
  // Press on it, drag, release: the list gets narrower or wider. Positions come in window pixels; layout is in
  // logical pixels (window px / zoom). A release outside Herdr is missed, so a move with no button held ends it.

  dragMove(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (!e.pressed_button) return this.dragEnd(cx);
    this.listW = dragWidth(d.w, e.position.x - d.x, { zoom: settings().zoom || 1, viewPx: e.bounds?.width ?? 0, min: LIST_MIN, readerMin: READER_MIN });
    cx.notify();
  }

  dragEnd(cx) {
    if (!this.drag) return;
    this.drag = null;
    store.set("documents.listW", String(this.listW));
    cx.notify();
  }

  divider(t) {
    const on = Boolean(this.drag);
    return div().id("doc-divider").w(7).h_full().flex_none().cursor_col_resize().flex().justify_center()
      .tooltip("Drag to resize the list · double-click for the default width")
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        if (e.click_count >= 2) { this.drag = null; this.listW = LIST_W; store.set("documents.listW", String(LIST_W)); return cx.notify(); }
        this.drag = { x: e.position.x, w: this.listW };
        cx.notify();
      })
      .child(div().w(on ? 3 : 1).h_full().bg(on ? t.accent : t.border).hover((s) => s.bg(t.accent)));
  }

  // ---- view -------------------------------------------------------------------------------------------------

  button(t, id, label, tip, click, { primary = false, disabled = false } = {}) {
    return h_flex().id(id).h(24).px(9).items_center().rounded(6).text_size(11.5).flex_none()
      .border_1().border_color(primary ? t.accent : t.border).text_color(disabled ? t.dim : primary ? t.foreground : t.muted)
      .when(primary, (el) => el.bg(t.selected))
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); click(cx); }))
      .tooltip(tip)
      .child(label);
  }

  row(t, d, i, on, home_) {
    const where = d.folder ? d.folder.replace(home_, "~").split("/").pop() || "~" : "";
    return v_flex().id(`doc-${i}`).flex_none().px(12).py(8).gap(3).border_b(1).border_color(t.border).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.select(d.id, cx); this.handle.focus(); })
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(d.title))
        .child(div().flex_none().text_size(11).text_color(t.dim).tooltip(fullDate(d.updatedAt)).child(age(d.updatedAt))))
      .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
        .child(div().flex_none().px(4).h(15).rounded(3).bg(t.raised).text_size(9.5).font_semibold().text_color(t.muted)
          .tooltip(d.scope === "space" ? "Written for the space" : d.scope === "all" ? "A general document" : "Written in an agent's session")
          .child(d.scope === "all" ? "GENERAL" : d.scope.toUpperCase()))
        .child(div().flex_1().min_w(0).truncate().tooltip(d.folder || "").child(where))
        .when(d.words != null, (el) => el.child(div().flex_none().child(`${d.words.toLocaleString("en")} words`)))
        .when(Boolean(d.exports?.pdf || d.exports?.odt), (el) => el.child(div().flex_none().text_color(t.done).tooltip(Object.values(d.exports).join("\n")).child("exported"))));
  }

  reader(t, d, home_) {
    if (!d) return v_flex().flex_1().min_w(0).h_full().items_center().justify_center().text_size(12).text_color(t.dim).child("Select a document");
    const text = this.texts.get(d.id) ?? "";
    const long = text.length > MAX_TEXT;
    const exp = d.exports ?? {};
    const lastExport = exp.pdf || exp.odt ? (exp.pdf && exp.odt ? null : exp.pdf || exp.odt) : null;
    const meta = [fullDate(d.updatedAt), d.folder ? d.folder.replace(home_, "~") : "", d.words != null ? `${d.words.toLocaleString("en")} words` : ""].filter(Boolean).join("  ·  ");
    return v_flex().flex_1().min_w(0).h_full().min_h(0).relative()
      .children(CORNERS.map((c) => this.corner(t, c)))
      .child(v_flex().flex_none().px(18).pt(10).pb(8).gap(6).border_b(1).border_color(t.border)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(d.title)))
        .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(`${d.id}\n${this.mdPath(d)}`).child(meta))
        .child(h_flex().gap(6).items_center().flex_wrap()
          .child(this.button(t, "doc-odt", this.busy === "odt" ? "Exporting .odt..." : "Export .odt", "Save as an OpenDocument text file (LibreOffice Writer) in ~/Documents/Herdr Documents", (cx) => this.exportDoc(d, "odt", cx), { primary: true, disabled: Boolean(this.busy) }))
          .child(this.button(t, "doc-pdf", this.busy === "pdf" ? "Exporting .pdf..." : "Export .pdf", "Save as a PDF in ~/Documents/Herdr Documents", (cx) => this.exportDoc(d, "pdf", cx), { primary: true, disabled: Boolean(this.busy) }))
          .when(Boolean(exp.odt), (el) => el.child(this.button(t, "doc-open-odt", "Open .odt", exp.odt, (cx) => this.openFile(exp.odt, cx))))
          .when(Boolean(exp.pdf), (el) => el.child(this.button(t, "doc-open-pdf", "Open .pdf", exp.pdf, (cx) => this.openFile(exp.pdf, cx))))
          .child(div().w(6))
          .child(this.button(t, "doc-md", "Open .md", `Open the markdown source: ${this.mdPath(d)}`, (cx) => this.openFile(this.mdPath(d), cx)))
          .child(this.button(t, "doc-path", "Copy path", this.mdPath(d), (cx) => this.copy(this.mdPath(d), "Path", cx)))
          .child(this.button(t, "doc-cont", "Continue", "Copy a prompt that has an agent continue this document; paste it into the agent", (cx) => this.copy(continuePrompt(d, this.mdPath(d)), "Prompt", cx)))))
      .child(div().id(`doc-body-${d.id}`).flex_1().min_h(0).overflow_y_scrollbar()
        .child(h_flex().w_full().items_start()
          .when(this.level > 0, (el) => el.child(div().flex_1().min_w(0))) // centred when expanded: equal space each side
          .child(v_flex().flex_shrink_1().min_w(0).w(this.level > 0 ? 1000 : 820).px(28).py(18).gap(10)
          .child(div().w_full().min_w(0).text_size(this.level > 0 ? 15 : 14).line_height(this.level > 0 ? "24px" : "22px").text_color(t.foreground)
            .child(TextView.markdown(`doc-md-${d.id}-${d.updatedAt}`, long ? text.slice(0, MAX_TEXT) : text).selectable(true).on_link_click((url, cx) => cx.open_url(url))))
          .when(long, (el) => el.child(div().text_size(12).text_color(t.dim).child(`The document is ${text.length.toLocaleString("en")} characters; the first ${MAX_TEXT.toLocaleString("en")} are shown. Open .md for the rest.`))))
          .when(this.level > 0, (el) => el.child(div().flex_1().min_w(0)))));
  }

  // Drawing never leaves Herdr's failure banner on the view (see next-steps/main.js): an error thrown while
  // drawing shows here as a notice; a render Herdr cut short is noticed by the tick and drawn again.
  render(cx) {
    this.drawing = Date.now();
    let el;
    try { el = this.draw(cx); }
    catch (e) {
      const t = theme();
      const text = String(e?.message ?? e).split("\n")[0].slice(0, 300);
      el = v_flex().id("documents").size_full().p(16).gap(8).bg(t.background)
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child("The Document tab could not be shown"))
        .child(div().w_full().min_w(0).text_size(12).line_height("17px").text_color(t.muted).child(text))
        .child(h_flex().child(this.button(t, "doc-fail-retry", "Try again", "Draw the tab again", (cx) => cx.notify())));
    }
    this.drawing = 0;
    this.cuts = 0;
    return el;
  }

  heal(cx) {
    if (!this.drawing || Date.now() - this.drawing < 300) return;
    this.cuts = (this.cuts ?? 0) + 1;
    if (this.cuts > 5 && this.cuts % 10) return; // cut again and again: retry only now and then
    this.drawing = 0;
    cx.notify();
  }

  draw(cx) {
    const t = theme();
    const shown = this.isShown();
    if (shown && !this.wasShown && !checking()) this.wantKeys(cx);
    // props().expand: the layout can open the tab expanded (tests), once, the first time it shows.
    if (shown && !this.propExpanded && Number(props()?.expand) > 0 && !checking()) {
      this.propExpanded = true;
      const n = Math.min(2, Number(props().expand));
      cx.timer.after(300, (cx) => { for (let i = 0; i < n; i++) this.expand(cx); });
    }
    if (!shown && this.level > 0 && !this.leaving) { // flipped away while expanded: give everything back
      this.leaving = true;
      cx.timer.after(0, (cx) => { while (this.level > 0) this.shrink(cx); this.leaving = false; });
    }
    this.wasShown = shown;
    const sc = this.scope();
    const items = filterDocs(this.list, this.mode, sc, this.query, this.texts);
    this.rows = items;
    const cur = this.current();
    const at = items.findIndex((d) => d.id === cur?.id);
    if (cur && cur.id !== this.scrolled && at >= 0) { this.scrolled = cur.id; this.scroll.scroll_to_item(at); }
    const home_ = home();
    const counts = Object.fromEntries(MODES.map((m) => [m, filterDocs(this.list, m, sc, this.query, this.texts).length]));
    const seg = (m) => {
      const on = this.mode === m;
      return h_flex().id(`doc-mode-${m}`).h(22).px(9).gap(5).items_center().rounded(5).text_size(12).cursor_pointer()
        .border_1().border_color(on ? t.border : "#00000000")
        .when(on, (el) => el.bg(t.background).text_color(t.foreground)).when(!on, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
        .tooltip(m === "all" ? "Every document" : m === "session" ? "Written by the focused agent's session" : `Written in ${sc.spaceName || "the focused space"}'s folder`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.setMode(m, cx); })
        .child(MODE_LABEL[m]).child(div().text_size(10.5).text_color(t.dim).child(String(counts[m])));
    };
    let list;
    if (this.state === "loading") list = [div().p(16).text_size(12).text_color(t.dim).child("Reading the documents...")];
    else if (this.state === "error") list = [div().p(16).text_size(12).text_color(t.blocked).child(`Could not read the documents: ${this.error}`)];
    else if (!items.length) list = [div().p(16).text_size(12).line_height("18px").text_color(t.dim).child(emptyText(this.mode, { total: this.list.length, searching: Boolean(this.query.trim()), hasSession: Boolean(sc.terminal), hasFolder: Boolean(sc.folder) }))];
    else list = items.map((d, i) => this.row(t, d, i, d.id === cur?.id, home_));
    return v_flex().id("documents").size_full().bg(t.background).text_color(t.foreground).track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .when(Boolean(this.drag), (el) => el.cursor_col_resize()
        .on_mouse_move((e, cx) => this.dragMove(e, cx))
        .on_mouse_up("left", (_e, cx) => this.dragEnd(cx)))
      .when(this.level === 0, (el) => el.child(h_flex().h(44).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
        .child(svg(ICON("document")).size(15).flex_none().text_color(t.muted))
        .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Documents"))
        .child(h_flex().gap(2).p(2).rounded(8).bg(t.raised).children(MODES.map(seg)))
        .child(h_flex().id("doc-search").flex_1().min_w(150).max_w(360).h(28).px(8).gap(6).items_center().rounded(7).border_1().border_color(this.query.trim() ? t.accent : t.border).bg(t.chrome)
          .on_key_down((e, cx) => this.key(e, cx))
          .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12).text_color(t.foreground)))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(this.flash ? t.accent : t.dim).child(this.flash?.text ?? `${this.list.length} total`))
        .child(this.button(t, "doc-refresh", "Refresh", "Read the documents again", (cx) => this.load(cx)))))
      .child(h_flex().flex_1().min_h(0).items_start()
        .when(this.level === 0, (el) => el
          .child(v_flex().id("doc-list").w(this.listW).flex_none().h_full().overflow_y_scrollbar().track_scroll(this.scroll).children(list))
          .child(this.divider(t)))
        .child(this.reader(t, cur, home_)));
  }
}
