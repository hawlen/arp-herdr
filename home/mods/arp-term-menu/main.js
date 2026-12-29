// The terminal's right-click menu (this setup). the owner, 2026-12-11: "when I right click I want to have both copy
// and paste as an option as well. So when I have something to paste I can just right click -> Paste, instead of
// using the key bindings. I also want it for 'mark all' so I can mark all the text" ("Perhaps it's called
// 'Select all'").
//   Copy        the marked text of the terminal clicked (dim while nothing is marked there)
//   Paste       what Ctrl+V does (paste-tray.paste: an image goes to Claude as an image, text is pasted)
//   Select all  what Ctrl+A does in Claude: all the text in its input box. In another program, or when the box
//               is empty, everything on the terminal's screen and in its history (paste-tray.select-all)
// Under them Herdr's own rows for a pane (rename, split, zoom, where right-clicks go, close).
// The layout names this mod as its `terminal_menu`; it opens as a popup at the pointer with
// props { tab: "pane", target: { pane, terminal }, overlay }. Up/Down move, Enter runs, Esc closes.
// The rows are logic.js paneItems (pure, tested); this file only draws and runs them.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, keys, terminals, panes } from "herdr";
import { paneItems, step } from "./logic.js";

export default class TerminalMenu extends View {
  init(_props, cx) {
    this.at = -1; // nothing highlighted until a key is pressed: the pointer does the pointing
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  rows() {
    const p = props() ?? {};
    return paneItems({ target: p.target, terminals: terminals(), panes: panes(), keys: keys() });
  }

  choose(i) {
    const row = this.rows()[i];
    if (!row || row.off) return;
    closeOverlay(props()?.overlay);
    // One row that fails must not leave the others undone silently: each command on its own.
    for (const [name, args] of row.run) { try { run(name, args); } catch (e) { console.log(`arp-term-menu: ${name} failed: ${e?.message ?? e}`); } }
  }

  render(_cx) {
    const t = theme();
    const list = this.rows();
    return v_flex().id("arp-term-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8).overflow_y_scrollbar()
      .on_key_down((e, cx) => {
        const k = e.key ?? e.keystroke;
        if (k === "down") this.at = step(list, this.at < 0 ? list.length - 1 : this.at, 1);
        else if (k === "up") this.at = step(list, this.at < 0 ? 0 : this.at, -1);
        else if (k === "enter") this.choose(this.at);
        else if (k === "escape") closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .children(list.map((row, i) => v_flex().flex_none()
        .when(row.sep, (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`tm-${i}`).h(30).px(8).gap(9).rounded(7).items_center().justify_between()
          .text_color(row.off ? t.dim : t.foreground)
          .when(i === this.at && !row.off, (el) => el.bg(t.selected))
          .when(!row.off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => this.choose(i)))
          .when(Boolean(row.off && row.why), (el) => el.tooltip(row.why))
          .child(svg(row.icon).size(14).flex_none().text_color(row.off ? t.dim : t.muted))
          .child(div().flex_1().min_w(0).truncate().child(row.label))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(row.hint)))));
  }
}
