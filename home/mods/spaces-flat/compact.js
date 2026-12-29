// this setup: a space as one compact line (the owner, 2026-12-08: "one line per folder so that it's easy to
// see it without taking up a lot of vertical space", "keep the Claude/codex icons beside them as well
// as a loading wheel that shows activity"). No avatar, no summary line, no agent rows, no category
// titles (main.js): the agents themselves are in the agents list below (agent-queue).
// On the line, after the name: one icon per kind of agent in the space (Claude, Codex, ...; "+n"
// past three), a spinning wheel while any of them works, and a red dot with the count of agents
// waiting for you (agent-queue publishes that count, so both lists agree).
// Kept apart from styles.js, which herdr-kit's spaces-flat-patch.py regenerates on a kit update.

import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared } from "herdr";

const MAX_ICONS = 3;

function logo(t, program) {
  if (!program?.icon) return div().size(13).flex_none().rounded(3).bg(t.dim);
  return program.tint ? svg(program.icon).size(13).flex_none().text_color(t.muted) : image(program.icon).w(13).h(13).flex_none();
}

// ctx: { w, t, list: [{ status, program }], attach(el) (selecting, dragging, the right-click menu) }.
export function spaceLine({ w, t, list, attach }) {
  const on = w.active;
  // The agents list's own count (agent-queue publishes it), else Herdr's blocked agents.
  const byQueue = shared("agent-queue.waiting-by-space");
  const needs = byQueue ? (byQueue[w.id] ?? 0) : list.filter((a) => a.status === "blocked").length;
  const working = list.filter((a) => a.status === "working").length;
  // One icon per kind of agent (two Claude agents: one Claude icon).
  const kinds = [];
  for (const a of list) if (a.program && !kinds.some((k) => k.key === a.program.key)) kinds.push(a.program);
  const shown = kinds.slice(0, MAX_ICONS);
  const names = kinds.map((k) => k.name).join(", ");
  return attach(h_flex().flex_none().h(26).px(8).gap(7).rounded(6).items_center()
    .when(on, (el) => el.bg(t.selected))
    .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
    .child(div().flex_1().min_w(0).truncate().text_size(13)
      .text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_medium()).child(w.name))
    .when(shown.length > 0, (el) => el.child(h_flex().flex_none().gap(3).items_center()
      .tooltip(`${list.length} agent${list.length === 1 ? "" : "s"}: ${names}${working ? ` · ${working} working` : ""}`)
      .children(shown.map((p) => logo(t, p)))
      .when(kinds.length > MAX_ICONS, (x) => x.child(div().text_size(10.5).text_color(t.dim).child(`+${kinds.length - MAX_ICONS}`)))))
    .when(working > 0, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
    .when(needs > 0, (el) => el.child(h_flex().flex_none().gap(4).items_center().text_size(11).font_semibold().text_color(t.blocked)
      .tooltip(`${needs} agent${needs === 1 ? "" : "s"} waiting for you (see Agents below)`)
      .child(div().size(7).rounded(7).bg(t.blocked)).child(String(needs)))));
}
