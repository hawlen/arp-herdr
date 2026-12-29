// Which terminals are scrolled up into their history, in the shown tab. Pure: no imports.
export function awayFromPresent(world) {
  const { panes, focused } = world ?? {};
  const list = Array.isArray(panes) ? panes : [];
  const tab = focused?.tab;
  const known = tab !== undefined && tab !== null;
  const out = [];
  for (const p of list) {
    if (!p || typeof p.terminal !== "string" || !p.terminal) continue;
    const fb = p.scroll?.from_bottom;
    if (typeof fb !== "number" || !(fb > 0)) continue;
    if (known ? p.tab !== tab : p.focused !== true) continue;
    if (!out.includes(p.terminal)) out.push(p.terminal);
  }
  return out;
}
