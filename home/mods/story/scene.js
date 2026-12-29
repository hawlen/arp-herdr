// Story: which images to stack. Names come from the kit's own rule; nothing is hard-coded about offsets.

function has(o, k) {
  return o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
}

export function layers(kit, states) {
  const out = [];
  try {
    if (!kit || !Array.isArray(kit.order) || !kit.sprites || typeof kit.sprites !== "object") return out;
    const st = states && typeof states === "object" ? states : {};
    for (const entry of kit.order) {
      if (typeof entry !== "string") continue;
      const dot = entry.indexOf(".");
      const slot = dot < 0 ? entry : entry.slice(0, dot);
      const part = dot < 0 ? "" : entry.slice(dot + 1);
      const ks = has(kit.slots, slot) ? kit.slots[slot] : null;
      const state = has(st, slot) ? st[slot] : null;
      const kitStages = ks && Number.isFinite(ks.stages) && ks.stages >= 1 ? ks.stages : 1;
      let name;
      if (part === "scaffold") {
        if (!state || !state.scaffold) continue;
        name = `${slot}-scaffold`;
      } else {
        let k;
        if (slot === "plot") k = kitStages;
        else if (!state) continue;
        else if (state.look === "ghost") k = 0;
        else if (state.look === "given") k = kitStages;
        else k = Math.max(1, Math.min(kitStages, Math.floor(Number(state.stage) || 1)));
        name = (k === 0 ? `${slot}-ghost` : `${slot}-${k}`) + (part ? `-${part}` : "");
      }
      if (!has(kit.sprites, name)) continue;
      const s = kit.sprites[name];
      out.push({ name, file: s.file, x: s.x, y: s.y, w: s.w, h: s.h, slot });
    }
    return out;
  } catch (e) {
    return [];
  }
}

export function builderSpot(kit, slotId) {
  try {
    if (!kit || !has(kit.slots, slotId)) return null;
    const s = kit.slots[slotId];
    if (!s || !Array.isArray(s.builder) || s.builder.length < 2) return null;
    return { x: s.builder[0], y: s.builder[1], after: s.builder_after ?? null };
  } catch (e) {
    return null;
  }
}
