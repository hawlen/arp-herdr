// BuildGame's design picker, the pure side (no node or Herdr imports, never throws): what the picker panel shows, and
// the owner's choices file (data/story/designs.json) changed by one pick. main.js draws the panel and writes the file.
//
//   pickerOf(card, designs, kit) -> { key, title, kind, target, own, current, factor, tiles: [{ name, id, label, current,
//                                    pic: { path, x, y, w, h } | null }] }   (card: a buildWorld card with `design`)
//   withChoice(text, target, name) -> the new text of designs.json: the file as it is (text, null when absent or
//                                    corrupt) with one choice set, or removed when name is null; every other kept
//   applyChoice(choices, target, name) -> the same change to a parsed choices object (the scene applies it at once)
//
// target: { kind: "project", root } (a village's hall: the project's choice) | { kind: "build", id } (one build).
// A tile's picture is that building's own tier from side s, the finished image, scaled by 1 / factor with factor the
// smallest of 1, 1.5, 2, 2.5 ... 8 that lets every design's picture fit PIC_W x PIC_H: one factor for the whole picker,
// so the designs compare at one scale. It stands on the bottom of its box, centred.

import { designChoices, DEFAULT_DESIGN } from "./city.js";
import { looksOf, designLabel } from "./citymodel.js";

export const PIC_W = 136;
export const PIC_H = 112;
export const FACTORS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7, 8];
export const PICK_SIDE = "s";
// The picker's last tile: "New design…" opens the panel that has an agent session make a new family (newdesign.js).
// main.js draws it only when the mod's project (the repo with tools/story-art) is known.
export const NEW_TILE = { id: "design-new", label: "New design…" };

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" && v !== "" ? v : null);

// The designs in the picker's order: the cottage first, then by label.
export function designNames(designs) {
  const names = isObj(designs) ? Object.keys(designs).filter((n) => isObj(designs[n]) && isObj(designs[n].tiers)) : [];
  const rest = names.filter((n) => n !== DEFAULT_DESIGN).sort((a, b) => designLabel(designs, a).localeCompare(designLabel(designs, b)) || (a < b ? -1 : 1));
  return [DEFAULT_DESIGN, ...rest];
}

export function pickerOf(card, designs, kit) {
  try {
    const d = card && card.design;
    if (!d) return null;
    const tier = Number.isInteger(d.tier) && d.tier >= 1 && d.tier <= 5 ? d.tier : 1;
    const raw = designNames(designs).map((name) => {
      const l = isObj(kit) && isObj(kit.tiers) ? looksOf(kit, designs, name, tier, PICK_SIDE) : null;
      return { name, label: designLabel(designs, name), look: l ? l.finished : null };
    });
    let factor = FACTORS[FACTORS.length - 1];
    for (const f of FACTORS) if (raw.every((r) => !r.look || (Math.round(r.look.w / f) <= PIC_W && Math.round(r.look.h / f) <= PIC_H))) { factor = f; break; }
    const tiles = raw.map((r) => {
      let pic = null;
      if (r.look) {
        const w = Math.round(r.look.w / factor), h = Math.round(r.look.h / factor);
        pic = { path: r.look.path, w, h, x: Math.round((PIC_W - w) / 2), y: PIC_H - h };
      }
      return { name: r.name, id: `design-pick-${r.name}`, label: r.label, current: r.name === d.name && !d.missing, pic };
    });
    const what = d.kind === "build" ? "this build" : "this project's hall and its builds that have no design of their own";
    return {
      key: card.key, title: `Design of ${what}`, kind: d.kind, target: d.target, own: d.own === true, current: d.name, missing: d.missing ?? null, factor, tier, tiles,
    };
  } catch { return null; }
}

const slot = (target) => (isObj(target) && target.kind === "build" ? "builds" : "projects");
const keyOf = (target) => (isObj(target) ? (target.kind === "build" ? str(target.id) : str(target.root)) : null);

export function applyChoice(choices, target, name) {
  const c = designChoices(choices);
  const k = keyOf(target);
  if (k === null) return c;
  const s = slot(target);
  if (str(name) === null) delete c[s][k];
  else c[s][k] = name;
  return c;
}

export function withChoice(text, target, name) {
  return `${JSON.stringify(applyChoice(text ?? null, target, name), null, 1)}\n`;
}
