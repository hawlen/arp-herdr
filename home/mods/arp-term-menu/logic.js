// The rows of the terminal's right-click menu, pure (no Herdr imports): node tests load it.

const MOD_LABEL = { ctrl: "Ctrl", control: "Ctrl", alt: "Alt", shift: "⇧", cmd: "Super", super: "Super", win: "Super", secondary: "Ctrl", fn: "Fn" };
const KEY_LABEL = { escape: "Esc", pageup: "Page Up", pagedown: "Page Down", insert: "Ins", delete: "Del", backspace: "Backspace", enter: "Enter", space: "Space" };

/** "ctrl-shift-c" -> "Ctrl ⇧ C". Only the first stroke of a chord. */
export function keyLabel(stroke) {
  const parts = String(stroke ?? "").trim().split(/\s+/)[0].split("-").filter(Boolean);
  if (!parts.length) return "";
  const key = parts.pop();
  const mods = parts.map((p) => MOD_LABEL[p.toLowerCase()] ?? p);
  const k = key.toLowerCase();
  return [...mods, KEY_LABEL[k] ?? (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1))].join(" ");
}

/** The key that does what a row does, for the hint on its right: the first of `actions` that has a key in the
 *  terminal's own section, else in the global one. keys: what herdr `keys()` gives ({ section, keys, action }). */
export function hintFor(keys, actions) {
  const list = Array.isArray(keys) ? keys : [];
  for (const section of ["terminal", "global"]) {
    for (const action of actions) {
      const b = list.find((x) => x?.section === section && x.action === action && x.keys);
      if (b) return keyLabel(b.keys);
    }
  }
  return "";
}

/**
 * The rows for one terminal. Each: { label, icon, hint, off, why, sep, run } where `run` is the list of
 * [command, args] to run in order, `off` a row that cannot be clicked (with `why` as its tooltip), and `sep`
 * a line above the row.
 *   Copy, Paste, Select all (the owner, 2026-12-11), then Herdr's own pane rows.
 * The terminal is given the keyboard first (pane.focus), because copy, paste and paste-tray's handlers act on
 * the focused terminal, and the one right-clicked need not be it.
 * target: { pane, terminal }; terminals: herdr terminals(); panes: herdr panes(); keys: herdr keys().
 */
export function paneItems({ target, terminals, panes, keys } = {}) {
  const tg = target ?? {};
  const all = Array.isArray(terminals) ? terminals : [];
  const term = tg.terminal ? all.find((t) => t.address === tg.terminal) ?? null : null;
  const parent = term?.parent ? all.find((t) => t.address === term.parent) ?? null : null;
  const toProgram = term?.labels?.["herdr.right-click"] === "program";
  const inTab = (Array.isArray(panes) ? panes : []).some((p) => p.pane === tg.pane);
  const focus = ["pane.focus", { terminal: tg.terminal }];
  const rows = [];
  if (tg.terminal) {
    const marked = Boolean(term?.selection);
    rows.push({ label: "Copy", icon: "mods/arp-term-menu/copy.svg", hint: hintFor(keys, ["paste-tray.copy-or-interrupt", "terminal.copy"]), off: !marked,
      why: marked ? "" : "Nothing is marked in this terminal", run: [focus, ["paste-tray.copy", {}]] });
    rows.push({ label: "Paste", icon: "mods/arp-term-menu/paste.svg", hint: hintFor(keys, ["paste-tray.paste", "terminal.paste"]), run: [focus, ["paste-tray.paste", {}]] });
    rows.push({ label: "Select all", icon: "mods/arp-term-menu/select-all.svg", hint: hintFor(keys, ["paste-tray.select-input", "terminal.select_all"]), run: [focus, ["paste-tray.select-all", {}]] });
  }
  const own = [];
  if (inTab) {
    own.push({ label: "Rename", icon: "mods/workspace-chrome/square-pen.svg", run: [["pane.rename", { pane: tg.pane }]] });
    own.push({ label: "Split right", icon: "mods/workspace-chrome/panel-right.svg", run: [["pane.split", { direction: "right", pane: tg.pane }]] });
    own.push({ label: "Split down", icon: "mods/workspace-chrome/panel-bottom.svg", run: [["pane.split", { direction: "down", pane: tg.pane }]] });
    own.push({ label: "Zoom", icon: "mods/workspace-chrome/square.svg", run: [["pane.zoom", { pane: tg.pane }]] });
  }
  if (term) {
    own.push(toProgram
      ? { label: "Use Herdr right-click menu", icon: "mods/workspace-chrome/terminal.svg", run: [["terminal.right_click", { terminal: term.address, to: "menu" }]] }
      : { label: "Send right-clicks to pane", icon: "mods/workspace-chrome/terminal.svg", run: [["terminal.right_click", { terminal: term.address, to: "program" }]] });
  }
  if (parent) own.push({ label: `Send back to ${parent.name || parent.address}`, icon: "mods/workspace-chrome/chevron-left.svg", run: [["terminal.park", { terminal: term.address }]] });
  if (own.length && rows.length) own[0].sep = true;
  rows.push(...own);
  if (inTab) rows.push({ label: "Close pane", icon: "mods/workspace-chrome/x.svg", sep: rows.length > 0, run: [["pane.close", { pane: tg.pane }]] });
  return rows.map((r) => ({ hint: "", off: false, why: "", sep: false, ...r }));
}

/** The next row that can be chosen, going down (+1) or up (-1) from `at`; `at` itself when none can. */
export function step(rows, at, dir) {
  const n = rows.length;
  for (let k = 1; k <= n; k++) { const i = (((at + dir * k) % n) + n) % n; if (!rows[i].off) return i; }
  return at;
}
