// Story: everything the view draws, worked out when the data changes (never in a draw). Pure ECMAScript.
//   buildModel({blueprint, state, kit, builder, pose, selected, now, demo}) -> the model
//     blueprint  the stored <key>.blueprint.json (the blueprint plus assignment, design, base), or null
//     state      the stored <key>.state.json (section 12), or null
//     kit        kit/cottage/kit.js; builder: kit/builder/builder.js (null until the art exists)
//     pose       the director's pose ({anim, dir, slot, from, walkMs, seq}), or null
//     selected   the selected component id, or null
//     designs    kit/designs/index.js (the default when absent; null: none), city: data/story/city.json parsed,
//     choices    data/story/designs.json (parsed or its text): the build's design comes from the villages' rule
//   place(model, size, opts) -> the same model in pane pixels: the scale factor and every box, ready to map.
//
// A build whose design has a build timeline (designs[name].build, tools/story-art/design_kit.py timeline) is drawn
// from it: the plot, the design's blueprint (faint, while unfinished) and the ONE frame for the build's overall
// progress (the corner's percent; the last frame only when every component is marked done), the builder at that
// frame's spot. Every other build (the cottage, a design without a timeline, an unknown one) is the cottage kit.

import { slotStates, summary } from "./progress.js";
import { layers as sceneLayers, builderSpot } from "./scene.js";
import { assign, archetypeOf } from "./slots.js";
import { bands, bandPeriod } from "./director.js";
import DESIGN_INDEX from "./kit/designs/index.js";
import { designOfBuilding } from "./citymodel.js";
import { resolveDesign, designChoices } from "./city.js";

export const KIT_DIR = "mods/story/kit/cottage";
export const BUILDER_DIR = "mods/story/kit/builder";
export const EMPTY_TEXT = "The agent has not declared a blueprint yet.";
export const FACTORS = [2, 1.5, 1, 0.5]; // whole or half: the art is never smoothed to odd sizes

const GLYPH = { planned: "[ ]", work: "[~]", done: "[x]", stuck: "[!]" };
const ACT_TEXT = {
  think: "Thinking",
  build: "Building",
  commit: "Committing",
  run: "Running a command",
  web: "Looking on the web",
  ask: "Waiting for you",
  idle: "Idle",
};

const has = (o, k) => Boolean(o) && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

function validBlueprint(bp) {
  return bp && typeof bp === "object" && Array.isArray(bp.components) && bp.components.length > 0 ? bp : null;
}

function assignmentOf(bp) {
  if (bp.assignment && bp.assignment.slots && typeof bp.assignment.slots === "object") return bp.assignment;
  return assign(bp);
}

// slot -> the component ids in it, and component -> its slots
function slotMaps(assignment) {
  const bySlot = {};
  const byComp = {};
  for (const slot of Object.keys(assignment.slots || {})) {
    const parts = Array.isArray(assignment.slots[slot] && assignment.slots[slot].parts) ? assignment.slots[slot].parts : [];
    bySlot[slot] = parts.map((p) => p && p.id).filter(Boolean);
    for (const id of bySlot[slot]) (byComp[id] = byComp[id] || []).push(slot);
  }
  return { bySlot, byComp };
}

/** The one plain sentence under the scene: what the agent does now, and how far its component is. */
export function statusText(state, bp, measured) {
  if (!bp) return EMPTY_TEXT;
  if (!state || typeof state !== "object" || typeof state.act !== "string") return "No activity from the agent yet.";
  const path = typeof state.path === "string" && state.path ? state.path : null;
  let s;
  if (state.act === "write") s = `${state.tool || "Edit"} ${path || "a file outside the repo"}`;
  else if (state.act === "read") s = `${state.tool || "Read"} ${path || "the repo"}`;
  else if (state.act === "test") s = "Running the tests";
  else s = ACT_TEXT[state.act] || `${state.tool || state.act}`;
  if (state.act !== "test" && state.test && typeof state.test.ok === "boolean" && (state.act === "idle" || state.act === "commit")) s += state.test.ok ? " · tests passed" : " · tests failed";
  const comp = state.component ? bp.components.find((c) => c && c.id === state.component) : null;
  if (comp) {
    const m = num(measured[comp.id]);
    s += m === null ? ` · ${comp.name}: ${comp.est} lines planned, not measured yet` : ` · ${comp.name} ${m} of ${comp.est} lines`;
  }
  if (state.waiting) s += " · waiting on you";
  return s;
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" && v !== "" ? v : null);
const normRoot = (p) => { const s = str(p); return s === null ? null : s.length > 1 ? s.replace(/\/+$/, "") || "/" : s; };

/** The build's design by the villages' rule: its record in city.json with the owner's latest choices, else the
 *  blueprint's own design over the project's choice and its village's family. Unknown names fall back to the cottage. */
export function designOfBlueprint(bp, designs, city, choices) {
  try {
    if (!bp) return "cottage";
    const ch = designChoices(choices ?? null);
    const known = isObj(designs) ? new Set(["cottage", ...Object.keys(designs).filter((n) => isObj(designs[n]))]) : null;
    const root = normRoot(bp.base && bp.base.root);
    const villages = isObj(city) && Array.isArray(city.villages) ? city.villages.filter(isObj) : [];
    const v = root === null ? null : villages.find((x) => normRoot(x.root) === root) ?? null;
    if (v) {
      const title = String(bp.title ?? "");
      const mine = (Array.isArray(v.buildings) ? v.buildings : []).filter((b) => isObj(b) && b.kind === "build" && String(b.title ?? "") === title);
      mine.sort((a, b) => (Number(b.lastAt) || 0) - (Number(a.lastAt) || 0));
      if (mine.length) return designOfBuilding(mine[0], { root: v.root, familyDesign: v.familyDesign ?? null }, ch, designs, known).design;
    }
    const r = resolveDesign("build", { own: null, declared: str(bp.design), project: root !== null ? ch.projects[root] ?? null : null, family: v ? str(v.familyDesign) : null }, known);
    return r.design;
  } catch (e) {
    return "cottage";
  }
}

/** A design's build timeline (designs[name].build) when it is usable, else null. */
export function timelineOf(designs, name) {
  const d = isObj(designs) && name !== "cottage" && isObj(designs[name]) ? designs[name].build : null;
  if (!isObj(d) || !isObj(d.canvas) || !Array.isArray(d.frames) || d.frames.length < 2 || !isObj(d.ghost)) return null;
  const ok = (f) => isObj(f) && typeof f.file === "string" && ["x", "y", "w", "h"].every((k) => Number.isFinite(f[k]));
  if (!d.frames.every((f) => ok(f) && Number.isFinite(f.from) && Array.isArray(f.builder) && f.builder.length >= 2) || !ok(d.ghost)) return null;
  return d;
}

/** The frame for a progress (0..100 or null): the plot at 0, the last whose `from` is reached, the last frame
 *  (the finished building) only when every component is marked done. */
export function frameIndex(tl, percent, allDone) {
  const last = tl.frames.length - 1;
  if (allDone) return last;
  const p = (Number.isFinite(percent) ? percent : 0) / 100;
  let k = 0;
  if (p > 0) for (let i = 1; i < last; i++) if (tl.frames[i].from <= p) k = i;
  return k;
}

export function buildModel(input) {
  const { state = null, kit = null, builder = null, pose = null, selected = null, demo = null } = input || {};
  const bp = validBlueprint(input && input.blueprint);
  const designs = input && has(input, "designs") ? input.designs : DESIGN_INDEX;
  const design = bp ? designOfBlueprint(bp, designs, input.city ?? null, input.choices ?? null) : "cottage";
  const tl = bp ? timelineOf(designs, design) : null;
  const order = kit && Array.isArray(kit.order) ? kit.order : [];
  const canvas = tl ? { w: tl.canvas.w, h: tl.canvas.h } : kit && kit.canvas ? { w: kit.canvas.w, h: kit.canvas.h } : { w: 742, h: 508 };
  const measured = state && state.measured && typeof state.measured === "object" ? state.measured : {};

  let states;
  let maps = { bySlot: {}, byComp: {} };
  let assignment = null;
  if (bp) {
    assignment = assignmentOf(bp);
    maps = slotMaps(assignment);
    states = slotStates(bp, assignment, state || {}, kit);
  } else {
    const all = slotStates(null, null, {}, kit);
    states = has(all, "plot") ? { plot: all.plot } : {};
  }

  const selSlots = new Set(selected && has(maps.byComp, selected) ? maps.byComp[selected] : []);
  if (tl) return timelineModel({ bp, state, builder, pose, selected, demo, measured, maps, states, assignment, canvas, design, tl });
  const layers = sceneLayers(kit, states).map((l) => {
    const spr = kit.sprites[l.name] || {};
    return { key: l.name, file: `${KIT_DIR}/${l.file}`, x: l.x, y: l.y, w: l.w, h: l.h, slot: l.slot, at: order.indexOf(spr.layer || l.slot), hot: selSlots.has(l.slot) };
  });

  // a click area per part with a component: the box round its images
  const hotspots = [];
  if (bp) {
    for (const slot of Object.keys(maps.bySlot)) {
      const ids = maps.bySlot[slot];
      if (!ids.length) continue;
      const mine = layers.filter((l) => l.slot === slot);
      if (!mine.length) continue;
      const x0 = Math.min(...mine.map((l) => l.x));
      const y0 = Math.min(...mine.map((l) => l.y));
      const x1 = Math.max(...mine.map((l) => l.x + l.w));
      const y1 = Math.max(...mine.map((l) => l.y + l.h));
      const st = states[slot] || {};
      hotspots.push({ slot, comp: ids[0], x: x0, y: y0, w: x1 - x0, h: y1 - y0, tip: st.label || slot, hot: selSlots.has(slot) });
    }
    hotspots.sort((a, b) => b.w * b.h - a.w * a.h); // the smallest on top, so a click finds the most precise part
  }

  const rows = bp
    ? rowsOf(bp, measured, maps, states, selected)
    : [];
  const sum = bp ? summary(states) : { built: 0, planned: 0, percent: null };
  const corner = cornerOf(sum, state);

  // the builder: where he stands, the frames of his pose, and where in the stack he is drawn
  let b = null;
  if (bp && builder && builder.anims && pose) {
    const name = has(builder.anims, pose.anim) ? pose.anim : "idle";
    const info = builder.anims[name];
    if (info && info.n >= 1) {
      let dir = null;
      if (Array.isArray(info.dirs) && info.dirs.length) {
        const want = pose.dir || "dl";
        dir = info.dirs.includes(want) ? want : info.dirs.includes(`d${want[1]}`) ? `d${want[1]}` : info.dirs[0];
      }
      const spot = builderSpot(kit, pose.slot) || builderSpot(kit, "plot") || { x: canvas.w / 2, y: canvas.h * 0.75, after: null };
      const from = (pose.from && builderSpot(kit, pose.from)) || spot;
      const afterAt = spot.after ? order.indexOf(spot.after) : -1;
      b = builderOf(name, dir, info, spot, from, pose, afterAt < 0 ? layers.length : layers.filter((l) => l.at <= afterAt).length);
    }
  }

  return {
    empty: !bp,
    demo: demo || null,
    title: bp ? String(bp.title || "") : "",
    design,
    archetype: bp ? (assignment && assignment.archetype) || archetypeOf(bp) : null,
    canvas,
    layers,
    hotspots,
    rows,
    status: (demo ? `Demo, ${demo}: ` : "") + statusText(state, bp, measured),
    corner,
    builder: b,
  };
}

function rowsOf(bp, measured, maps, states, selected) {
  return bp.components.map((c) => {
    const m = num(measured[c.id]);
    const est = num(c.est) || 0;
    const slots = maps.byComp[c.id] || [];
    const done = c.mark === "done";
    const percent = done ? 100 : m !== null && est > 0 ? Math.min(100, Math.round((100 * m) / est)) : m === null ? null : 0;
    const st = slots.length ? states[slots[0]] : null;
    return {
      id: c.id,
      name: c.name,
      kind: c.kind,
      mark: c.mark,
      glyph: GLYPH[c.mark] || "[ ]",
      est,
      measured: m,
      percent,
      slot: slots[0] || null,
      label: st && st.label ? st.label : c.name,
      numbers: m === null ? `- / ${est}` : m > est ? `${est} -> ${m}` : `${m} / ${est}`,
      selected: c.id === selected,
    };
  });
}

function cornerOf(sum, state) {
  const test = state && state.test && typeof state.test === "object" ? state.test : null;
  return {
    built: sum.built,
    planned: sum.planned,
    percent: sum.percent,
    lantern: test && typeof test.ok === "boolean" ? (test.ok ? "green" : "red") : "dark",
  };
}

function builderOf(name, dir, info, spot, from, pose, at) {
  const bs = bands(info.n);
  const prefix = dir ? `${BUILDER_DIR}/${name}-${dir}` : `${BUILDER_DIR}/${name}`;
  return {
    anim: name,
    dir,
    x: spot.x,
    y: spot.y,
    from: { x: from.x, y: from.y },
    walkMs: pose.walkMs || 0,
    w: info.w,
    h: info.h,
    ax: info.ax,
    ay: info.ay,
    ms: info.ms,
    period: bandPeriod(info.n, info.ms),
    key: `${name}-${dir || "x"}-${pose.seq || 0}`,
    frames: bs.map((band, i) => ({ file: `${prefix}-${i}.png`, outer: band.outer, inner: band.inner })),
    // drawn right after the last layer at or before its kit layer, so the parts in front of him hide him
    at,
  };
}

// A build of a design with a timeline: the plot, the blueprint under an unfinished frame, the frame, the builder at
// the frame's spot (he stays there: a walk is shown as work), one click area over the building for the component
// in work. rows, status and the corner are the cottage path's.
function timelineModel({ bp, state, builder, pose, selected, demo, measured, maps, states, assignment, canvas, design, tl }) {
  const rows = rowsOf(bp, measured, maps, states, selected);
  const sum = summary(states);
  const allDone = bp.components.every((c) => c && c.mark === "done");
  const k = frameIndex(tl, sum.percent, allDone);
  const last = tl.frames.length - 1;
  const frame = tl.frames[k];
  const lay = (key, f, slot, at) => ({ key, file: f.file, x: f.x, y: f.y, w: f.w, h: f.h, slot, at, hot: false });
  const layers = [lay("plot", tl.frames[0], "plot", 0)];
  if (k < last) layers.push(lay("ghost", tl.ghost, "ghost", 1));
  if (k > 0) {
    const l = lay(`frame-${k}`, frame, "build", 2);
    l.hot = Boolean(selected) && bp.components.some((c) => c && c.id === selected);
    layers.push(l);
  }
  const inWork = state && typeof state.component === "string" ? bp.components.find((c) => c && c.id === state.component) : null;
  const hotspots = [];
  if (k > 0 && inWork) hotspots.push({ slot: "build", comp: inWork.id, x: frame.x, y: frame.y, w: frame.w, h: frame.h, tip: String(inWork.name), hot: selected === inWork.id });
  let b = null;
  if (builder && builder.anims && pose) {
    let name = has(builder.anims, pose.anim) ? pose.anim : "idle";
    if (name === "walk" && has(builder.anims, "work")) name = "work"; // one spot per frame: nowhere to walk to
    const info = builder.anims[name];
    if (info && info.n >= 1) {
      let dir = null;
      if (Array.isArray(info.dirs) && info.dirs.length) dir = info.dirs.includes(frame.face) ? frame.face : info.dirs[0];
      const spot = { x: frame.builder[0], y: frame.builder[1] };
      b = builderOf(name, dir, info, spot, spot, { ...pose, walkMs: 0 }, layers.length);
    }
  }
  return {
    empty: false,
    demo: demo || null,
    title: String(bp.title || ""),
    design,
    archetype: (assignment && assignment.archetype) || archetypeOf(bp),
    canvas,
    layers,
    hotspots,
    rows,
    status: (demo ? `Demo, ${demo}: ` : "") + statusText(state, bp, measured),
    corner: cornerOf(sum, state),
    builder: b,
    frame: { index: k, of: last, phase: frame.phase ?? null, note: frame.note ?? null },
  };
}

/** The largest whole or half factor that fits the art into w x h (0.5 when nothing fits). */
export function fitFactor(canvas, w, h) {
  for (const f of FACTORS) if (canvas.w * f <= w && canvas.h * f <= h) return f;
  return FACTORS[FACTORS.length - 1];
}

const R = Math.round;

/** The model in pane pixels: the scene box, its images, the click areas and the builder. Pure arithmetic. */
export function place(model, avail) {
  const f = fitFactor(model.canvas, avail && avail.w > 0 ? avail.w : 0, avail && avail.h > 0 ? avail.h : 0);
  const box = (o) => ({ ...o, x: R(o.x * f), y: R(o.y * f), w: R(o.w * f), h: R(o.h * f) });
  const b = model.builder;
  return {
    f,
    W: R(model.canvas.w * f),
    H: R(model.canvas.h * f),
    layers: model.layers.map(box),
    hotspots: model.hotspots.map(box),
    builder: b
      ? { ...b, x: R(b.x * f), y: R(b.y * f), fw: R(b.w * f), fh: R(b.h * f), fx: -R(b.ax * f), fy: -R(b.ay * f) }
      : null,
  };
}
