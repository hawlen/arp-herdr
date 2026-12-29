// paste-tray: thumbnails of the images you paste into an agent, before you send them.
// Bound to Ctrl+V in terminals (keys.json: "ctrl-v": "paste-tray.paste"). On each Ctrl+V it
// saves the clipboard image (wl-paste) under <appHome>/data/paste-tray/, adds a thumbnail for
// the focused terminal, then passes Ctrl+V on to the program exactly as before (Claude Code
// reads the clipboard itself and adds [Image #N]). Clipboard without an image: Ctrl+V only.
// The tray belongs to one terminal; it empties when you send the prompt (the [Image #N] marks leave
// Claude's input box: watchSent), when that agent starts working (sweep: programs without that box),
// or with its Clear button. Click a thumbnail for a large view.
// Shown as a floating block: it draws nothing while the focused terminal has no pastes.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { focused, agents, spaces, run, exec, theme, appHome, home, nextCommand, openOverlay, closeOverlay, props, placement, checking, terminals, panes, writeTextFile, readTextFile, watchFolder } from "herdr";

const DIR = "data/paste-tray"; // under appHome(); image() takes this relative path
const KEEP_DAYS = 2;            // older files are deleted on start
// A colour a little lighter (dark grounds) or darker (light grounds): frames on the viewer's ground.
const lift = (c, k = 1) => {
  if (!/^#[0-9a-f]{6}$/i.test(c ?? "")) return c;
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const light = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] > 128;
  return "#" + v.map((x) => Math.max(0, Math.min(255, Math.round(light ? x * (1 - 0.08 * k) : x + (255 - x) * 0.08 * k))).toString(16).padStart(2, "0")).join("");
};
// The terminal row of `hc read`'s first line. Herdr counts rows from the oldest retained history row;
// `hc read` prints the screen. Inline (pane.scroll set): max(0, total - screen rows - 1), measured
// 2026-12-09 (total 31/len 31 -> 0; 73/24 -> 48; 73/31 -> 41, each matching the cursor row). Full-screen
// Claude (no scroll): anchored on the cursor, which sits on the input box's last line (E).
const rowOffset = (pane, cur, E) =>
  pane?.scroll ? Math.max(0, pane.scroll.total - pane.scroll.len - 1) : (cur && E != null ? cur.row - E : null);
// Claude's input box: a rule line above and below; the rule above may carry a label
// ("─── History 32/32 ───" while a recalled prompt shows). The box's first line starts with the
// prompt mark: "\u276f " (normal) or "! " (shell mode).
const isRule = (l) => /^\s*\u2500{3,}/.test(l ?? "");
const isPromptLine = (l) => /^(\u276f|!)[\s\u00a0]/.test(l ?? "");
const SENT_CHECK = 500; // ms between looks at the input box while a strip shows (watchSent)
const SENT_AGAIN = 80;  // ms before the second look that must agree before a strip goes (checkSent)
// Claude wraps its input at spaces, so "[Image" and "#4]" can sit on two lines; inputText joins the lines
// with "\n" and continuation lines are indented: hence \s+.
const IMAGE_MARK = /\[Image\s+#\d+\]/;
const KEY_WAIT = 4000;  // ms one key may take before the loop moves on to the next (see init)
const MARK_PAUSE = 1500; // ms without a Shift+arrow press before the cursor is checked again (markMove)
const THUMB = 144; // this setup: a strip at the top of the agent pane, 3x the 48 px it had (the owner, 2026-12-08)

// Saves the clipboard's image as PNG to $1; prints its pixel size, or nothing (exit 3) when the
// clipboard holds no image. Paths go in as arguments, never into the script text.
const SAVE = `
set -e
t=$(wl-paste --list-types 2>/dev/null | grep -m1 -E '^image/(png|jpeg|jpg|webp|gif|bmp|tiff)$' || true)
[ -n "$t" ] || exit 3
mkdir -p -- "$(dirname -- "$1")"
if [ "$t" = image/png ]; then wl-paste --type image/png > "$1"
else wl-paste --type "$t" > "$1.src" && (magick "$1.src" "png:$1" 2>/dev/null || convert "$1.src" "png:$1" 2>/dev/null || mv -- "$1.src" "$1"); rm -f -- "$1.src"; fi
[ -s "$1" ] || exit 4
python3 -I -c 'import struct,sys; d=open(sys.argv[1],"rb").read(24); print(*struct.unpack(">II",d[16:24])) if d[:8]==b"\\x89PNG\\r\\n\\x1a\\n" else print(0,0)' "$1"
`;


export default class PasteTray extends View {
  init(_props, cx) {
    this.st = { by: {}, status: {}, seen: {} }; // by terminal: [{path, w, h, at}]; last agent status; seen[term]: the [Image #N] mark has been seen in its input box since the strip began
    if (props()?.preview) {
      // The large-view dialog: every pasted image of that terminal ({ list, index }), arrows to step
      // through them, a strip of all of them underneath (this setup, the owner 2026-12-08).
      const p = props();
      this.list = Array.isArray(p.preview.list) ? p.preview.list : [p.preview];
      this.idx = Math.min(Math.max(0, p.preview.index ?? 0), this.list.length - 1);
      this.handle = cx.focus_handle();
      this.handle.focus();
      // The window's colour behind it (the owner): the focused pane's background (Agent colours), read
      // from Herdr, else the tab's scheme (herdr-agent-colors tab-bgs), else the theme's.
      const f = focused();
      const pane = panes().find((x) => x.pane === f?.pane);
      this.bg = pane?.program_background ?? null;
      if (!this.bg && f?.tab && !checking()) {
        cx.spawn(async (cx) => {
          const r = await exec(`${home()}/.local/bin/herdr-agent-colors`, ["tab-bgs"]).catch(() => null);
          let m = null;
          try { m = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { m = null; }
          const isAgent = agents().some((a) => a.address === f.terminal);
          const c = m ? (m[f.tab] ?? (isAgent ? m.default : null)) : null;
          if (c) { this.bg = c; cx.notify(); }
        });
      }
      return;
    }
    if (checking()) return;
    // Old pastes go after KEEP_DAYS (Claude Code has its own copy once sent).
    exec("bash", ["-c", 'find "$1" -maxdepth 1 -type f -name "*.png" -mtime +"$2" -delete 2>/dev/null || true', "_", `${appHome()}/${DIR}`, String(KEEP_DAYS)]).catch(() => {});
    // Probe: a terminal address written to data/paste-tray/probe runs Ctrl+A's search there without sending or marking anything.
    cx.spawn(async (cx) => {
      for (;;) {
        let changed = null;
        try { changed = await watchFolder(`${appHome()}/${DIR}`); } catch { changed = null; }
        if (changed == null) return; // no folder to watch: no probe, the keys are untouched
        let t = "";
        try { t = String((await readTextFile(`${appHome()}/${DIR}/probe`)) ?? "").trim(); } catch { t = ""; }
        if (!t) continue;
        try { await exec("rm", ["-f", `${appHome()}/${DIR}/probe`]); } catch {}
        try { await this.selectInput(cx, t); } catch (e) { this.keyLog("probe", { why: `failed: ${e?.message ?? e}` }); }
      }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^paste-tray\./, "");
        // One failing key must never stop the others: this loop is the only listener for Ctrl+C, Ctrl+V,
        // Ctrl+A, Backspace, Delete, Down, Shift+arrows and Ctrl+Up/Down in every terminal. (2026-12-10: a rejected run() argument in
        // paste() ended the loop, and all six keys were dead until the next reload.)
        // Nor may one key that never answers (a read that hangs) hold the others: after KEY_WAIT ms the
        // loop takes the next key and the slow one is written to keys.log.
        const work = (async () => {
          if (c === "paste") await this.paste(cx);
          if (c === "clear") { this.clear(focused()?.terminal); }
          if (c === "recent") await this.openRecent();
          if (c === "select-input") await this.selectInput(cx);
          if (c === "erase-back") await this.eraseOr(cx, "backspace");
          if (c === "erase-del") await this.eraseOr(cx, "delete");
          if (c === "copy-or-interrupt") this.copyOr();
          if (c === "copy") this.copyOr(false);
          if (c === "select-all") await this.selectAll(cx);
          if (c === "down-smart") await this.downSmart(cx);
          if (c === "mark-left") await this.markMove(cx, "left", "shift-left");
          if (c === "mark-right") await this.markMove(cx, "right", "shift-right");
          if (c === "mark-start") await this.markEdge(cx, "left", "shift-up");
          if (c === "mark-end") await this.markEdge(cx, "right", "shift-down");
          if (c === "effort-up") this.effortKey("ctrl-up", "shift-up");
          if (c === "effort-down") this.effortKey("ctrl-down", "shift-down");
        })().catch((e) => {
          console.log(`paste-tray: ${c} failed: ${e?.stack ?? e}`);
          try { this.keyLog(c, { why: `failed: ${String(e?.message ?? e).slice(0, 200)}` }); } catch {}
        });
        let slow = false;
        try { slow = (await Promise.race([work.then(() => false), new Promise((ok) => cx.timer.after(KEY_WAIT, () => ok(true)))])) === true; } catch {}
        if (slow) { try { this.keyLog(c, { why: `no answer after ${KEY_WAIT} ms; the next key is not held up` }); } catch {} }
        cx.notify();
      }
    });
  }

  // What each key press came to, one line each, in data/paste-tray/keys.log (the last ~400): when a key
  // "stops working" the reason is on file instead of guessed.
  keyLog(key, o) {
    const line = JSON.stringify({ at: new Date().toISOString(), key, ...o });
    Promise.resolve(exec("sh", ["-c", 'printf "%s\\n" "$1" >> "$2"; n=$(wc -l < "$2"); [ "$n" -gt 800 ] && tail -n 400 "$2" > "$2.tmp" && mv "$2.tmp" "$2"; true', "log", line, `${appHome()}/${DIR}/keys.log`])).catch(() => null);
  }

  // The terminal row of screen line 0, for an input box found on lines P..E, or null when the cursor is
  // not in that box. Herdr's row count is not a fixed distance from the screen: measured 2026-12-11 on
  // eleven Claude terminals, ten had the screen top at total - len - 1 and one at total - len - 2, and
  // there Ctrl+A missed the box by one row and did nothing. So the cursor decides, not the formula:
  //   a one-line box    the cursor is on that line: exact, and the shift from the formula is remembered
  //   a longer box      the shift (at most 3 rows) that puts the cursor at the end of the text; else the
  //                     shift last measured for this terminal, else the smallest that fits
  //   full-screen       no history rows: the cursor sits on the last line of the text
  anchor(term, pane, cur, lines, P, E) {
    let L = E;
    while (L > P && !lines[L].trim()) L--;
    if (!pane?.scroll) return cur.row - L;
    const base = rowOffset(pane, null, null);
    const len = pane.scroll.len;
    this.cal ??= {};
    if (E === P) {
      const d = cur.row - P - base;
      if (Math.abs(d) > 3) return null;
      this.cal[term] = { d, len };
      return base + d;
    }
    const fits = (d) => { const l = cur.row - base - d; return l >= P && l <= E; };
    const order = [0, -1, 1, -2, 2, -3, 3].filter(fits);
    if (!order.length) return null;
    const atEnd = order.find((d) => { const l = cur.row - base - d; return l === L && Math.abs(cur.col - lines[l].replace(/\s+$/, "").length) <= 1; });
    if (atEnd !== undefined) return base + atEnd;
    const c = this.cal[term]; // the shift comes and goes (t56: -1, and 0 a minute later), so this is only a hint
    return base + (c && c.len === len && fits(c.d) ? c.d : order[0]);
  }

  // Ctrl+A (keys.json: "ctrl-a": "paste-tray.select-input"): in an agent running Claude Code inline,
  // highlight all the text in its input box: from after "\u276f " on the box's first line to the last
  // character before the rule under it. Rows: Herdr counts from the oldest retained history row;
  // `hc read` prints the screen, so a screen line i is row i + (history total - lines read)
  // (measured 2026-12-08: cursor row 68 = line 20 + (73 - 25)). The cursor must sit inside the box
  // found, else (another program, Claude full-screen, no box) the key goes to the program as Ctrl+A.
  // `miss`: what to do where there is no text to mark, in place of sending Ctrl+A on (selectAll, the menu).
  async selectInput(cx, probe = null, miss = null) {
    const dry = Boolean(probe); // a probe (data/paste-tray/probe) only measures: no key is sent, nothing stays marked
    const term = probe ?? focused()?.terminal;
    const pass = () => (miss ? miss(term) : term && run("terminal.send_key", { terminal: term, keys: "ctrl-a" }));
    const pane = panes().find((p) => p.terminal === term);
    const isClaude = agents().some((a) => a.address === term && a.program?.key === "claude");
    if (!term || !isClaude) { this.keyLog("select-input", { why: "not Claude", term, program: agents().find((a) => a.address === term)?.program?.key ?? null }); return dry ? null : pass(); }
    run("terminal.select", { terminal: term, at: "cursor" });
    await new Promise((ok) => cx.timer.after(60, () => ok()));
    const cur = terminals().find((x) => x.address === term)?.selection?.start ?? null;
    const r = await exec("hc", ["read", term]).catch(() => null);
    const lines = String(r?.stdout ?? "").split("\n");
    // Inline Claude: screen line i is row i + (history total - lines read). Full-screen Claude (the
    // alternate screen, no history, pane.scroll null): anchored on the cursor, which sits on the
    // input box's last line while typing (fixed below once the box is found).
    let off = null;
    let P = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (isPromptLine(lines[i]) && isRule(lines[i - 1])) { P = i; break; }
    let E = P;
    while (P >= 0 && E + 1 < lines.length && !isRule(lines[E + 1])) E++;
    if (cur && P >= 0) off = this.anchor(term, pane, cur, lines, P, E);
    const note = (why) => this.keyLog("select-input", { why, term, cur, P, E, off, shift: this.cal?.[term]?.d ?? null, total: pane?.scroll?.total ?? null, len: pane?.scroll?.len ?? null, lines: lines.length, hc: r?.code ?? null });
    if (!cur || P < 0 || off === null || cur.row < P + off || cur.row > E + off) { run("terminal.clear_selection", { terminal: term }); note("no box at the cursor"); return dry ? null : pass(); }
    while (E > P && !lines[E].trim()) E--;
    const last = Math.max(2, lines[E].replace(/\s+$/, "").length - 1);
    if (E === P && lines[P].replace(/\s+$/, "").length <= 2) { run("terminal.clear_selection", { terminal: term }); note("empty input"); if (miss && !dry) miss(term); return; } // empty input
    note("selected");
    if (dry) { run("terminal.clear_selection", { terminal: term }); return; }
    run("terminal.select", { terminal: term, at: { row: P + off, col: 2 }, to: { row: E + off, col: last } });
    // Remembered, so Backspace / Delete can wipe it all and Ctrl+C can copy it while it stays highlighted.
    this.armed = { term, text: lines.slice(P, E + 1).join("\n") };
    this.mark = null;
  }

  // Shift+Left / Shift+Right (keys.json: "shift-left": "paste-tray.mark-left", "shift-right":
  // "paste-tray.mark-right"; the owner, 2026-12-11): in Claude, mark text from the cursor, one character per
  // press, and holding the key keeps going (key repeat). The first press starts at the cursor: left marks
  // the character before it, right the one on it. Later presses move the far end, so the other arrow
  // takes the last step back. Shift+Up / Shift+Down take the far end all the way (markEdge). The mark
  // is Herdr's selection: Ctrl+C copies it, Backspace / Delete remove it (eraseOr). Claude's own cursor
  // never moves. Other programs get the key itself. Claude Code binds Shift+Up / Shift+Down to its
  // effort level: that is on Ctrl+Up / Ctrl+Down now (effortKey).
  async markMove(cx, dir, key) {
    const term = focused()?.terminal;
    if (!term) return;
    if (!agents().some((a) => a.address === term && a.program?.key === "claude")) { run("terminal.send_key", { terminal: term, keys: key }); return; }
    const selOf = () => terminals().find((x) => x.address === term)?.selection ?? null;
    const cursor = async () => {
      run("terminal.select", { terminal: term, at: "cursor" });
      await new Promise((ok) => cx.timer.after(60, () => ok()));
      return selOf()?.start ?? null;
    };
    const m = this.mark;
    const sel = selOf();
    // Ours to extend: the selection still starts where this mark started (not a mouse selection or
    // Ctrl+A). After a pause the cursor is checked too: a mark left over from before more typing or a
    // sent prompt starts again at the cursor instead of growing from its old place.
    let mine = Boolean(m && m.term === term && sel && sel.start.row === m.anchor.row && sel.start.col === m.anchor.col);
    if (mine && Date.now() - m.at > MARK_PAUSE) {
      const cur = await cursor();
      mine = Boolean(cur && cur.row === m.cur.row && cur.col === m.cur.col);
    }
    if (mine) {
      // One cell per press, set by position: terminal.adjust_selection jumps over the cells Claude leaves
      // empty for spaces (measured 2026-12-11: col 8 -> 6 across the space in "hello w"). Only the step
      // off the start of a row is left to it.
      const end = sel.end;
      if (dir === "left" && end.col === 0) run("terminal.adjust_selection", { terminal: term, direction: "left" });
      else run("terminal.select", { terminal: term, at: sel.start, to: { row: end.row, col: end.col + (dir === "left" ? -1 : 1) } });
      m.at = Date.now();
      return;
    }
    this.armed = null;
    this.mark = null;
    const cur = await cursor(); // leaves the cursor's own cell marked: the first step to the right
    if (!cur) { run("terminal.clear_selection", { terminal: term }); return; }
    let anchor = cur;
    if (dir === "left" && cur.col > 0) {
      anchor = { row: cur.row, col: cur.col - 1 };
      run("terminal.select", { terminal: term, at: anchor, to: anchor });
    } else if (dir === "left") run("terminal.adjust_selection", { terminal: term, direction: "left" });
    this.mark = { term, cur, anchor, at: Date.now() };
  }

  // Shift+Up / Shift+Down (keys.json: "shift-up": "paste-tray.mark-start", "shift-down":
  // "paste-tray.mark-end"; the owner, 2026-12-11): mark all the way to the left / to the right: from the
  // cursor (or from where a Shift+arrow mark started) to the start / the end of the line of the input
  // box the mark's end is on. Pressed again there, in an input of several lines: on to the start / the
  // end of the whole input. Claude with no input box on screen, and other programs: the key itself.
  async markEdge(cx, dir, key) {
    const term = focused()?.terminal;
    if (!term) return;
    const pass = () => run("terminal.send_key", { terminal: term, keys: key });
    if (!agents().some((a) => a.address === term && a.program?.key === "claude")) return pass();
    const m = this.mark;
    const sel = terminals().find((x) => x.address === term)?.selection ?? null;
    const b = await this.inputBox(cx, term); // reads the cursor; takes the highlight down for a moment
    if (!b) { this.mark = null; return pass(); }
    const { cur, lines, P, E, off } = b;
    // A line of the input box, by terminal row: its text starts at col 2 (after the prompt mark or the
    // indent) and ends on its last character.
    const first = P + off, last = E + off;
    const endCol = (row) => Math.max(2, (lines[row - off] ?? "").replace(/\s+$/, "").length - 1);
    const mine = Boolean(m && m.term === term && sel && sel.start.row === m.anchor.row && sel.start.col === m.anchor.col
      && cur.row === m.cur.row && cur.col === m.cur.col && sel.end.row >= first && sel.end.row <= last);
    this.armed = null;
    this.mark = null;
    let anchor = null, from = null; // where the mark starts; where its far end is now
    if (mine) { anchor = m.anchor; from = sel.end; }
    else if (dir === "left") {
      // Nothing before the cursor on its line: the mark starts at the end of the line above.
      if (cur.col > 2) { anchor = { row: cur.row, col: Math.min(cur.col - 1, endCol(cur.row)) }; from = { row: cur.row, col: cur.col }; }
      else if (cur.row > first) { anchor = { row: cur.row - 1, col: endCol(cur.row - 1) }; from = { row: cur.row, col: 2 }; }
    } else {
      // Nothing from the cursor on: the mark starts at the start of the line below.
      const empty = (lines[cur.row - off] ?? "").replace(/\s+$/, "").length <= 2;
      if (cur.col <= endCol(cur.row) && !empty) { anchor = { row: cur.row, col: Math.max(2, cur.col) }; from = { row: cur.row, col: cur.col - 1 }; }
      else if (cur.row < last) { anchor = { row: cur.row + 1, col: 2 }; from = { row: cur.row, col: endCol(cur.row) }; }
    }
    if (!anchor) return; // nothing on that side of the cursor
    let to = dir === "left" ? { row: from.row, col: 2 } : { row: from.row, col: endCol(from.row) };
    if (to.row === from.row && to.col === from.col) to = dir === "left" ? { row: first, col: 2 } : { row: last, col: endCol(last) };
    run("terminal.select", { terminal: term, at: anchor, to: to });
    this.mark = { term, cur, anchor, at: Date.now() };
  }

  // Ctrl+Up / Ctrl+Down (keys.json): Claude's effort level, up and down. Claude Code 2.1.332 has it on
  // Shift+Up / Shift+Down (chat:increaseEffort / chat:decreaseEffort), so in Claude those are sent; any
  // other program gets Ctrl+Up / Ctrl+Down as pressed.
  effortKey(own, claudeKey) {
    const term = focused()?.terminal;
    if (!term) return;
    const isClaude = agents().some((a) => a.address === term && a.program?.key === "claude");
    if (isClaude) run("terminal.send_key", { terminal: term, keys: claudeKey });
    else run("terminal.send_key", { terminal: term, keys: own });
  }

  // Backspace / Delete on a Shift+arrow mark: remove the marked characters. Only when it is safe to
  // count them: the mark is on the cursor's line inside the input box, the cursor is where the mark
  // started, and the line is plain one-cell characters. Then: Backspace once per marked character
  // before the cursor, Delete once per marked character from the cursor on. True when it did.
  async eraseMark(cx, term, m, sel) {
    const [a, z] = [sel.start, sel.end];
    const b = await this.inputBox(cx, term); // also clears the highlight
    if (!b || a.row !== z.row || a.row !== b.cur.row || b.cur.row !== m.cur.row || b.cur.col !== m.cur.col) return false;
    const text = (b.lines[b.cur.row - b.off] ?? "").replace(/\s+$/, "");
    if (/[^\x20-\x7e]/.test(text.slice(2))) return false;
    const lo = Math.max(2, Math.min(a.col, z.col));
    const hi = Math.min(text.length - 1, Math.max(a.col, z.col));
    const back = Math.max(0, Math.min(b.cur.col, hi + 1) - lo);
    const del = Math.max(0, hi - Math.max(b.cur.col, lo) + 1);
    for (let i = 0; i < back; i++) run("terminal.send_key", { terminal: term, keys: "backspace" });
    for (let i = 0; i < del; i++) run("terminal.send_key", { terminal: term, keys: "delete" });
    return back + del > 0;
  }

  // The input box text now ("\u276f" line to the rule under it), as selectInput reads it; null when none.
  async inputText(term, timeout) {
    const r = await exec("hc", ["read", term], timeout ? { timeout } : undefined).catch(() => null);
    const lines = String(r?.stdout ?? "").split("\n");
    let P = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (isPromptLine(lines[i]) && isRule(lines[i - 1])) { P = i; break; }
    if (P < 0) return null;
    let E = P;
    while (E + 1 < lines.length && !isRule(lines[E + 1])) E++;
    while (E > P && !lines[E].trim()) E--;
    return lines.slice(P, E + 1).join("\n");
  }

  // Backspace / Delete (keys.json): right after Ctrl+A, with the highlight still up and the input
  // unchanged, wipe the whole input; otherwise the key itself. Claude Code 2.1.332's keys, measured
  // 2026-12-09: Ctrl+U empties the current line, Backspace on an empty line joins it to the one above,
  // so: go to the end of the last line, then Ctrl+U (+ Backspace) per line. (Ctrl+L does not clear.)
  async eraseOr(cx, key) {
    const term = focused()?.terminal;
    const a = this.armed;
    this.armed = null;
    const sel = term && terminals().find((x) => x.address === term)?.selection;
    const m = this.mark;
    this.mark = null;
    if (m && m.term === term && sel && sel.start.row === m.anchor.row && sel.start.col === m.anchor.col) {
      if (await this.eraseMark(cx, term, m, sel)) return;
      run("terminal.clear_selection", { terminal: term });
      run("terminal.send_key", { terminal: term, keys: key });
      return;
    }
    if (a && a.term === term && sel && (await this.inputText(term)) === a.text) {
      const b = await this.inputBox(cx, term); // also clears the highlight
      // Safe only from the end of the text, with no menu open: no navigation keys are ever sent (End or
      // Down into a slash-command list accepted it once, 2026-12-09). A "/" input (suggestions open) or
      // a cursor elsewhere: leave the text alone.
      const endCol = b ? b.lines[b.E].replace(/\s+$/, "").length : -1;
      const atEnd = b && b.cur.row === b.E + b.off && b.cur.col >= endCol;
      const slash = b && /^.[\s\u00a0]\//.test(b.lines[b.P]);
      if (b && atEnd && !slash) {
        const send = (k) => run("terminal.send_key", { terminal: term, keys: k });
        const n = b.E - b.P + 1;
        for (let i = 0; i < n; i++) { send("ctrl-u"); if (i < n - 1) send("backspace"); }
      }
      return;
    }
    if (a && sel) run("terminal.clear_selection", { terminal: term });
    if (term) run("terminal.send_key", { terminal: term, keys: key });
  }

  // Where Claude's input box is and where the cursor is in it: { cur, lines, P, E, off } or null.
  // Same rules as selectInput (rows: inline = history total - lines read; full-screen = from the cursor).
  async inputBox(cx, term) {
    const pane = panes().find((p) => p.terminal === term);
    run("terminal.select", { terminal: term, at: "cursor" });
    await new Promise((ok) => cx.timer.after(80, () => ok()));
    const cur = terminals().find((x) => x.address === term)?.selection?.start ?? null;
    run("terminal.clear_selection", { terminal: term });
    const r = await exec("hc", ["read", term]).catch(() => null);
    const lines = String(r?.stdout ?? "").split("\n");
    let P = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (isPromptLine(lines[i]) && isRule(lines[i - 1])) { P = i; break; }
    if (!cur || P < 0) return null;
    let E = P;
    while (E + 1 < lines.length && !isRule(lines[E + 1])) E++;
    if (E + 1 >= lines.length) return null; // no rule under it: not the input box
    const off = this.anchor(term, pane, cur, lines, P, E);
    while (E > P && !lines[E].trim()) E--;
    if (off === null || cur.row < P + off || cur.row > E + off) return null;
    return { cur, lines, P, E, off };
  }

  // Down arrow (keys.json, layout:main-flat): in Claude's input box, on the last line of the text and
  // not yet at its end, go to the end first (End); at the end, or on an earlier line, Down as always.
  // Anything else (another program, a menu, no box): Down untouched.
  async downSmart(cx) {
    const term = focused()?.terminal;
    const pass = () => term && run("terminal.send_key", { terminal: term, keys: "down" });
    if (!term || !agents().some((a) => a.address === term && a.program?.key === "claude")) return pass();
    const b = await this.inputBox(cx, term);
    if (!b) return pass();
    const endCol = b.lines[b.E].replace(/\s+$/, "").length;
    const slash = /^.[\s\u00a0]\//.test(b.lines[b.P]); // a slash command: its suggestion list owns Down
    if (!slash && b.cur.row === b.E + b.off && b.cur.col < endCol) { run("terminal.send_key", { terminal: term, keys: "end" }); return; }
    pass();
  }

  // Ctrl+C (keys.json): copies marked text (the Ctrl+A highlight or a mouse selection); with nothing
  // marked, Ctrl+C goes to the program as always (interrupt).
  // "Select all" in the terminal's right-click menu (mods/arp-term-menu; the owner, 2026-12-11): in Claude, all the
  // text in its input box, as Ctrl+A. Where there is no such text (another program, an empty box, no box on
  // screen): everything on the terminal's screen and in its history. Never a click that marks nothing.
  async selectAll(cx) {
    await this.selectInput(cx, null, (term) => { if (term) run("terminal.select_all", { terminal: term }); });
  }

  // Ctrl+C (interrupt = true), and "Copy" in the right-click menu (interrupt = false: with nothing marked it
  // does nothing, it never sends Ctrl+C to the program).
  copyOr(interrupt = true) {
    const term = focused()?.terminal;
    const sel = term && terminals().find((x) => x.address === term)?.selection;
    if (this.armed?.term === term && sel) { run("terminal.copy"); return; }
    // Any marked text: Ctrl+C copies it (the owner, 2026-12-09: Ctrl+C = copy, Ctrl+V = paste), then drops the
    // mark so the next Ctrl+C interrupts again.
    if (sel) { run("terminal.copy"); run("terminal.clear_selection", { terminal: term }); return; }
    if (term && interrupt) run("terminal.send_key", { terminal: term, keys: "ctrl-c" });
  }

  // The colour of the pane the strip sits on: Herdr's reading of the focused pane, else the tab's
  // Agent colours scheme (herdr-agent-colors tab-bgs, read every 3 s while the strip shows), else null.
  paneGround() {
    const f = focused();
    const pane = panes().find((x) => x.pane === f?.pane);
    if (pane?.program_background) return pane.program_background;
    const m = this.tabBg ?? {};
    const isAgent = agents().some((a) => a.address === f?.terminal);
    return f?.tab ? (m[f.tab] ?? (isAgent ? m.default : null) ?? null) : null;
  }

  readTabBg(cx) {
    cx.spawn(async (cx) => {
      const r = await exec(`${home()}/.local/bin/herdr-agent-colors`, ["tab-bgs"]).catch(() => null);
      let m = null;
      try { m = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { m = null; }
      if (m && JSON.stringify(m) !== JSON.stringify(this.tabBg ?? {})) { this.tabBg = m; cx.notify(); }
    });
  }

  // paste-tray.recent: the large view on the last pasted images (newest last), from any terminal.
  async openRecent(n = 8) {
    const r = await exec("python3", ["-I", "-c", `
import os, struct, sys, json
d = sys.argv[1]
fs = sorted(f for f in os.listdir(d) if f.endswith(".png"))[-int(sys.argv[2]):]
out = []
for f in fs:
    h = open(os.path.join(d, f), "rb").read(24)
    if h[:8] == b"\\x89PNG\\r\\n\\x1a\\n":
        w, hh = struct.unpack(">II", h[16:24]); out.append({"path": "${DIR}/" + f, "w": w, "h": hh, "at": 0})
print(json.dumps(out))`, `${appHome()}/${DIR}`, String(n)]).catch(() => null);
    let list = [];
    try { list = JSON.parse(r?.stdout ?? "[]"); } catch { list = []; }
    if (list.length) openOverlay({ mod: "paste-tray", kind: "dialog", width: 0.9, height: 0.88, props: { preview: { list, index: list.length - 1 } } });
  }

  // Ctrl+V: keep a copy of the image (if any), then let the program have the key.
  async paste(cx) {
    const f = focused();
    const term = f?.terminal;
    const space = spaces().find((s) => s.id === f?.space);
    if (!term || space?.machine) { run("terminal.paste_image"); return; } // another machine: Herdr's own copy-over
    const name = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`;
    const rel = `${DIR}/${name}`;
    let image = false;
    try {
      const r = await exec("bash", ["-c", SAVE, "_", `${appHome()}/${rel}`], { timeout: 10000 });
      const [w, h] = r.stdout.trim().split(/\s+/).map(Number);
      if (r.code === 0) {
        image = true;
        const s = this.st;
        (s.by[term] ??= []).push({ path: rel, w: w || 1, h: h || 1, at: Date.now() });
        this.watchSent(cx);
      }
    } catch (_e) { /* no image, or wl-paste missing: paste as text */ }
    // An image: the program gets Ctrl+V and reads the clipboard itself (Claude Code attaches it).
    // Text: Herdr pastes it, so Ctrl+V works in bash and every other program too (a raw Ctrl+V in bash
    // is "insert next key literally", which printed ^[[200~ instead of pasting).
    // terminal.paste takes no arguments (it pastes into the focused terminal; passing one is rejected and
    // throws), so only paste while the terminal the key was pressed in still has the keyboard.
    if (image) run("terminal.send_key", { keys: "ctrl-v", terminal: term });
    else if (focused()?.terminal === term) run("terminal.paste");
  }

  // Takes one image off a terminal's strip (the x on a thumbnail).
  removeImage(term, i) {
    const list = this.st.by[term];
    if (!list) return;
    list.splice(i, 1);
    if (!list.length) this.clear(term);
  }

  clear(term) {
    if (!term) return;
    delete this.st.by[term];
    delete this.st.seen[term];
  }

  // Has the prompt been sent? After Ctrl+V Claude shows [Image #N] in its input box; sending the prompt
  // (at once or queued) empties the box. sweep() cannot see a queued prompt: the agent is already
  // working and stays "working" (measured 2026-12-15: working since 15:48:49, images pasted 15:51:33 and
  // 15:52:02, prompt queued, strip still showing at 15:54). So the box itself is read, 500 ms apart while
  // a strip exists, and the strip goes once a mark that was seen there is gone. True when it emptied it.
  async checkSent(cx, term) {
    if (!term || !this.st.by[term]) return false;
    if (!agents().some((a) => a.address === term && a.program?.key === "claude")) return false;
    const text = await this.inputText(term, 3000);
    if (!this.st.by[term] || text == null) return false; // gone meanwhile; or no input box on screen (a menu, a dialog): cannot tell, keep
    if (IMAGE_MARK.test(text)) { this.st.seen[term] = true; return false; }
    if (!this.st.seen[term]) return false; // Claude has not drawn the mark yet
    // Read once more before it goes: a read could land while Claude redraws its box. (Not seen in 600
    // reads of four Claude terminals, two of them working, 2026-12-15; two reads in a row make it rarer still.)
    await new Promise((ok) => cx.timer.after(SENT_AGAIN, () => ok()));
    const again = await this.inputText(term, 3000);
    if (!this.st.by[term] || again == null || IMAGE_MARK.test(again)) return false;
    this.clear(term);
    return true;
  }

  // The loop behind checkSent: one at a time (this.watching), ends when no strip is left. It looks at the
  // focused terminal, and once more at the one that had focus on the tick before (he sends and switches
  // tab at once). One read that fails or hangs (KEY_WAIT) never ends or stalls the loop.
  watchSent(cx) {
    if (this.watching) return;
    this.watching = true;
    cx.spawn(async (cx) => {
      try {
        while (Object.keys(this.st.by).length) {
          await new Promise((ok) => cx.timer.after(SENT_CHECK, () => ok()));
          const now = focused()?.terminal;
          const look = [now];
          if (this.lastFocus && this.lastFocus !== now) look.push(this.lastFocus);
          this.lastFocus = now;
          let changed = false;
          for (const t of look) {
            let late = null; // the wait for a read that never answers; taken down again so they do not pile up
            try {
              const r = await Promise.race([this.checkSent(cx, t), new Promise((ok) => { late = cx.timer.after(KEY_WAIT, () => ok(false)); })]);
              if (r) changed = true;
            } catch { /* one failing read must not end the loop */ }
            try { late?.cancel?.(); } catch {}
          }
          if (changed) cx.notify();
        }
      } finally { this.watching = false; }
    });
  }

  // A prompt was sent: the agent went from waiting (idle/blocked/done) to working.
  sweep() {
    const s = this.st;
    for (const a of agents()) {
      const was = s.status[a.address];
      if (a.status === "working" && was && was !== "working") this.clear(a.address);
      s.status[a.address] = a.status;
    }
  }

  render(cx) {
    const t = theme();
    const p = props();
    if (p?.preview) return this.renderPreview(p, t);
    this.sweep();
    const term = focused()?.terminal;
    const list = (term && this.st.by[term]) || [];
    if (!list.length) return div();
    if (!this.tabBgTimer && !checking()) {
      this.tabBgTimer = true;
      this.readTabBg(cx);
      cx.timer.every(3000, (cx) => { if ((this.st.by[focused()?.terminal] ?? []).length) this.readTabBg(cx); });
    }
    // Two shades of the pane's colour (the owner): the images on the pane's own colour, the box around them
    // a lighter tint (darker on a light ground); theme colours when the pane has none.
    const ground = this.paneGround();
    const cell = ground ?? t.surface;
    const boxBg = ground ? lift(ground, 2.2) : null;
    const vertical = !!placement()?.vertical;
    const thumbs = list.map((img, i) => {
      const scale = THUMB / Math.max(img.w, img.h);
      const key = `${i}-${img.at}`;
      const hovered = this.hoverThumb === key;
      return v_flex().id(`pt-${key}`).relative().flex_none().items_center().gap(2).cursor_pointer()
        .on_hover((on, cx) => { if (on) this.hoverThumb = key; else if (this.hoverThumb === key) this.hoverThumb = null; cx.notify(); })
        .tooltip("Click for a large view")
        .on_click(() => openOverlay({ mod: "paste-tray", kind: "dialog", width: 0.9, height: 0.88, props: { preview: { list, index: i } } }))
        .child(div().size(THUMB).flex().items_center().justify_center().rounded(6).overflow_hidden().bg(cell).border_1().border_color(t.border)
          .hover((s) => s.border_color(t.accent))
          .child(image(img.path).w(Math.max(8, img.w * scale)).h(Math.max(8, img.h * scale))))
        // this setup: no "#N" label; on hover an x in the top-right corner takes the image off the strip.
        .when(hovered, (el) => el.child(div().id(`pt-x-${key}`).absolute().top(4).right(4).size(22).flex().items_center().justify_center()
          .rounded(11).bg("#000000b3").text_color("#ffffff").cursor_pointer().hover((st) => st.bg("#000000e6"))
          .tooltip("Remove this image from the strip")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.removeImage(term, i); this.hoverThumb = null; cx.notify(); })
          .child(svg("mods/workspace-chrome/x.svg").size(12))));
    });
    const head = h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
      .child(div().font_semibold().child(`${list.length} image${list.length === 1 ? "" : "s"} to send`))
      .child(div().id("pt-clear").px(5).rounded(4).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Hide these thumbnails (does not remove them from the prompt)")
        .on_click((_e, cx) => { this.clear(term); cx.notify(); }).child("Clear"));
    const row = (vertical ? v_flex() : h_flex()).gap(8).items_start().children(thumbs);
    // this setup: one horizontal strip (label and Clear on the left, thumbnails after) so it stays
    // low and never covers the prompt; vertical docking keeps the stacked look.
    // No text on the strip (the owner): only the images and a small x that hides them.
    const close = div().id("pt-clear").size(22).flex_none().flex().items_center().justify_center().rounded(11).cursor_pointer()
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Hide these thumbnails (does not remove them from the prompt)")
      .on_click((_e, cx) => { this.clear(term); cx.notify(); }).child(svg("mods/workspace-chrome/x.svg").size(13));
    if (!vertical) return h_flex().id("pt-root").px(6).py(4).gap(8).items_start().when(Boolean(boxBg), (el) => el.bg(boxBg).rounded(6)).child(row).child(close);
    return v_flex().id("pt-root").px(8).py(4).gap(6).child(head).child(row);
  }

  step(d, cx) {
    const n = this.list.length;
    if (n < 2) return;
    this.idx = (this.idx + d + n) % n;
    cx.notify();
  }

  renderPreview(p, t) {
    const list = this.list ?? [p.preview];
    const img = list[this.idx ?? 0];
    const many = list.length > 1;
    // Fit the image to the room the dialog has (its size share of the window; measured below):
    // minus the top row, the strip and the arrows.
    const box = this.box ?? { width: 900, height: 600 };
    const maxW = Math.max(120, box.width - 32 - 2 * (44 + 12));
    const maxH = Math.max(120, box.height - 32 - 28 - 12 - (many ? 64 + 4 + 12 : 0) - 12);
    const s = Math.min(1, maxW / img.w, maxH / img.h);
    const arrow = (id, icon, d) => div().id(id).size(44).flex_none().flex().items_center().justify_center().rounded(22)
      .bg(t.raised).text_color(t.foreground).cursor_pointer().hover((st) => st.bg(t.hover))
      .when(!many, (el) => el.opacity(0.3))
      .on_click((_e, cx) => this.step(d, cx))
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(20));
    const MINI = 64;
    const strip = h_flex().id("pt-strip").gap(8).justify_center().flex_wrap().children(list.map((m, i) => {
      const k = MINI / Math.max(m.w, m.h);
      return div().id(`pt-mini-${i}`).size(MINI).flex_none().flex().items_center().justify_center().rounded(6).overflow_hidden()
        .bg(lift(this.bg ?? t.background)).border_2().border_color(i === this.idx ? t.accent : t.border).cursor_pointer()
        .hover((st) => st.border_color(t.accent))
        .on_click((_e, cx) => { this.idx = i; cx.notify(); })
        .child(image(m.path).w(Math.max(6, m.w * k)).h(Math.max(6, m.h * k)));
    }));
    const ground = this.bg ?? t.background;
    return v_flex().id("pt-preview").track_focus(this.handle).size_full().p(16).gap(12).items_center().justify_center().bg(ground)
      .on_size_change((size, cx) => { this.box = size; cx.notify(); })
      .on_key_down((e, cx) => {
        if (e.key === "left") this.step(-1, cx);
        else if (e.key === "right") this.step(1, cx);
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().w_full().justify_between().items_center().text_size(12).text_color(t.dim)
        .child(div().child(`${(this.idx ?? 0) + 1} / ${list.length}  ·  ${img.w} x ${img.h}`))
        .child(div().id("pt-close").size(28).flex().items_center().justify_center().rounded(14).cursor_pointer()
          .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click(() => closeOverlay(p.overlay))
          .child(svg("mods/workspace-chrome/x.svg").size(15))))
      .child(h_flex().flex_1().min_h(0).w_full().gap(12).items_center().justify_between()
        .child(arrow("pt-prev", "chevron-left", -1))
        .child(div().flex_1().min_w(0).flex().items_center().justify_center().child(image(img.path).w(img.w * s).h(img.h * s)))
        .child(arrow("pt-next", "chevron-right", 1)))
      .when(many, (el) => el.child(strip));
  }

}
