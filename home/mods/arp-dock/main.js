// this setup dock: two rows of buttons for the boards and panels. Part of this setup (the owner's own Herdr setup).
// Row 1 (agent-deck): Board = all agents in lanes, Harness = task board, History = past sessions.
// Row 2: Map = Agenttrail (the plan as cards, which card each agent is on; in Graph's place since 2026-12-09),
// then Emergence (Linux port): Usage = cost and output, Library = skills, Jump = find anything.
// The Emergence Graph is still installed (mods/agent-graph): `herdr-app do mod.open --name agent-graph`.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, theme } from "herdr";

const ROWS = [
  [
    { id: "board", mod: "agent-deck-overview", icon: "mods/workspace-chrome/layers.svg", label: "Board", tip: "Agents board (Ctrl+Shift+A)" },
    { id: "harness", mod: "harness-overview", icon: "mods/harness-overview/kanban.svg", label: "Harness", tip: "Harness task board (Ctrl+Shift+H)" },
    { id: "history", mod: "agent-deck-history", icon: "mods/workspace-chrome/search.svg", label: "History", tip: "Search past sessions" },
  ],
  [
    { id: "map", mod: "agenttrail", icon: "mods/arp-dock/graph.svg", label: "Map", tip: "Agenttrail Map: the plan as cards, which card each agent is on (Ctrl+Alt+A)" },
    { id: "usage", mod: "usage", icon: "mods/arp-dock/usage.svg", label: "Usage", tip: "Usage: sessions, cost, commits (Ctrl+Alt+U)" },
    { id: "library", mod: "skills", icon: "mods/arp-dock/skills.svg", label: "Library", tip: "Skills and plugins library (Ctrl+Alt+K)" },
    { id: "jump", mod: "jump", icon: "mods/workspace-chrome/search.svg", label: "Jump", tip: "Jump to any tab, agent or worktree (Ctrl+Shift+J)" },
  ],
];

export default class ArpDock extends View {
  render(_cx) {
    const t = theme();
    const row = (buttons) => h_flex().h(26).px(12).gap(12).items_center()
      .children(buttons.map((b) =>
        h_flex().id(b.id).gap(5).items_center().text_color(t.dim).text_xs().cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .on_click(() => run("mod.open", { name: b.mod }))
          .tooltip(b.tip)
          .child(svg(b.icon).size(13))
          .child(div().child(b.label))));
    return v_flex().size_full().justify_center().border_t_1().border_color(t.border).children(ROWS.map(row));
  }
}
