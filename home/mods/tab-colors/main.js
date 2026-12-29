// Agent colours for one tab (this setup). Opened as a popup by arp-menu's tab menu with
// props { tab }. Lists "Follow Settings" and every scheme from ~/.local/bin/herdr-agent-colors
// (one source for the colours), marks the tab's current choice, and on a click runs
// `herdr-agent-colors set-tab <tab> <scheme|default>`, which saves the choice and recolours the
// agents already running in that tab. ↑/↓ move, Enter picks, Esc closes.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, exec, home, notify, checking } from "herdr";

const tool = () => `${home()}/.local/bin/herdr-agent-colors`;

export default class TabColors extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.schemes = null; // [{ name, label, bg, fg }]
    this.current = null; // the tab's choice, "default" when it follows Settings
    this.at = 0;
    this.busy = false;
    if (checking()) { this.schemes = []; return; }
    cx.spawn(async (cx) => {
      const tab = props()?.tab ?? "";
      const [list, cur] = await Promise.all([
        exec(tool(), ["list"]).catch(() => null),
        tab ? exec(tool(), ["get-tab", tab]).catch(() => null) : null,
      ]);
      this.schemes = (list?.stdout ?? "").split("\n").filter(Boolean).map((l) => {
        const [name, label, bg, fg] = l.split("\t");
        return { name, label, bg, fg };
      });
      this.current = cur?.stdout.trim() || "default";
      const i = this.rows().findIndex((r) => r.name === this.current);
      this.at = i < 0 ? 0 : i;
      cx.notify();
    });
  }

  rows() {
    return [{ name: "default", label: "Follow Settings", bg: null, fg: null }, ...(this.schemes ?? [])];
  }

  pick(i, cx) {
    const r = this.rows()[i];
    const tab = props()?.tab;
    if (!r || !tab || this.busy) return;
    this.busy = true;
    cx.spawn(async () => {
      const res = await exec(tool(), ["set-tab", tab, r.name]).catch((e) => ({ code: 1, stderr: String(e) }));
      if (res.code !== 0) notify({ title: "Agent colours not changed", body: (res.stderr || res.stdout || "").trim().slice(0, 300), level: "error", timeout: 4000 });
      closeOverlay(props()?.overlay);
    });
  }

  render(cx) {
    const t = theme();
    const rows = this.rows();
    const swatch = (r) => r.bg
      ? div().size(26).flex_none().rounded(6).border_1().border_color(t.border).bg(r.bg).flex().items_center().justify_center()
          .text_size(11).font_weight(600).text_color(r.fg).child("Aa")
      : div().size(26).flex_none().rounded(6).border_1().border_color(t.border).flex().items_center().justify_center()
          .child(svg("mods/workspace-chrome/settings.svg").size(14).text_color(t.muted));
    return v_flex().id("tab-colors").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % rows.length;
        else if (e.key === "up") this.at = (this.at + rows.length - 1) % rows.length;
        else if (e.key === "enter") this.pick(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(4).pb(6).text_size(11.5).text_color(t.dim).child("Agent colours for this tab"))
      .when(this.schemes == null, (el) => el.child(div().px(8).py(6).text_color(t.muted).child("Reading…")))
      .children(rows.map((r, i) =>
        v_flex()
          .when(i === 1, (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
          .child(h_flex().id(`tc-${i}`).h(34).px(8).gap(10).rounded(7).items_center().text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.pick(i, cx))
            .child(swatch(r))
            .child(div().flex_1().truncate().child(r.label))
            .when(r.name === this.current, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.accent))))));
  }
}
