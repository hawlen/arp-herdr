// "Go to present": a small pill for a floating block at the bottom of a terminal. It shows only while a
// terminal of the shown tab is scrolled up into its history; a click jumps it back to the end.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, focused, run, theme } from "herdr";
import { awayFromPresent } from "./logic.js";

export default class GoPresent extends View {
  // One read of each of Herdr's lists per draw.
  world() { return { panes: panes(), focused: focused() }; }

  render(cx) {
    try {
      const away = awayFromPresent(this.world());
      if (!away.length) return div();
      const t = theme();
      return h_flex()
        .id("go-present")
        .px(10).h(22).gap(6).items_center().cursor_pointer()
        .text_size(11.5).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground))
        .tooltip("Jump to the end of this terminal")
        .child(svg("mods/go-present/down.svg").size(12).flex_none())
        .child(div().child("Go to present"))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          for (const terminal of away) run("terminal.scroll", { to: "bottom", terminal });
        });
    } catch {
      return div();
    }
  }
}
