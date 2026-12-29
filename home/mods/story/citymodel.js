// BuildGame's villages, what the view draws (pure ECMAScript: no node or Herdr imports, deterministic, never throws).
// Worked out when the data, the camera or the selection changes; the draw only maps it to elements.
//
//   buildWorld({city, blueprints, states, woods, kit, camera: {side, zoom}, selected, now, building, terminalKey})
//     city        home/data/story/city.json, parsed: version 2 ({world, villages: [{id, cell, buildings: [...]}]}), or
//                 version 1 ({projects}), whose projects become villages holding only their hall
//     blueprints  the stored *.blueprint.json of every terminal (a blueprint's base.root is its project's root)
//     states      the stored *.state.json, { <key>: state } (key = file name prefix) or a list carrying `terminal`;
//                 a build is in work only while it is unfinished and its terminal has a state younger than IN_WORK_MS
//     woods       forest.js woods(state, now): the usage limits as woods, [] when nothing is known
//     kit         kit/city/city-kit.js (schema: tools/story-art/city_kit.py)
//     camera      side "n" | "e" | "s" | "w"; zoom = an index into ZOOMS (the centre, cx / cy, is the view's business)
//     selected    "v:<village id>" | "b:<building id>" | null
//     building    the project root this terminal is building (its blueprint's base.root), or null
//     terminalKey this terminal's key (its id, every character outside [A-Za-z0-9_.-] replaced by "_"), or null
//   -> { empty, side, zoom, f, far, W, H, x0, y0, K, grass, images, words, hits, villages, rows, card, status,
//        hoverText, corner, centre, focusOf, count, buildings }
//
// The land: every village stands on a world grid by its `cell` (4 to a row), VILLAGE_LOTS lot pitches apart, each on
// its own plan image. World coordinates are those of side n with the land's middle at 0, 0 (+x = a village's columns,
// +y = its rows, the gates on the +y side). A side is the land turned about its middle, so the camera's centre in
// world coordinates is the same place from every side and at every zoom. Every position in the model is in layer
// pixels at the zoom (whole numbers): the layer is W x H. cull(model, rect) picks what one draw shows.

import { TIER_LIMITS, tierInfo, resolveDesign, designChoices, DEFAULT_DESIGN } from "./city.js";

export const CITY_DIR = "mods/story/kit/city";
export const SIDES = ["n", "e", "s", "w"];
export const ZOOMS = [0.125, 0.25, 0.5, 1, 2]; // of the kit size (2 px per art pixel)
export const DEFAULT_ZOOM = 2;
export const FAR = 0.25; // at this zoom and below a village shows its ground, its buildings and its name, nothing else
export const VILLAGE_LOTS = 8; // villages stand this many lot pitches apart: 6 lots, a road and about two lots of grass
export const NOT_RECORDED = "not recorded";
export const EMPTY_CITY_TEXT = "No projects recorded yet.";
export const MARGIN = 32; // kit px of plain grass round everything
export const FAINT = 0.35; // a wood nobody has a reading for
export const THIN = 0.6; // a wood more than 80 % used: you see through it
export const LABEL_MAX = 16;
export const IN_WORK_MS = 6 * 3600000; // a build is in work while its terminal's state was written within this long
export const WORLD_COLS = 4; // a version 1 city's villages, 4 to a row
export const HALL_LOT = { row: 2, col: 2 };
export const BUILD_LIMITS = [500, 2000, 8000, 20000]; // a build, by the lines it added (design section 14)
const CLUMPS_PER_WOOD = 20; // forest.js CLUMPS: a wood is 20 patches, one patch = 5 %

const TIER_NAMES = { 1: "hut", 2: "cottage", 3: "two-storey house", 4: "large house with a wing", 5: "hall with a tower" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === "string" && v !== "" ? v : null);
const R = Math.round;

// ---------------------------------------------------------------------------------------------- words and numbers

export function fmtInt(n) {
  const v = num(n);
  if (v === null) return NOT_RECORDED;
  const s = String(Math.round(Math.abs(v)));
  return (v < 0 ? "-" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
const pad2 = (n) => String(n).padStart(2, "0");
export function fmtDate(ms) {
  const v = num(ms);
  if (v === null) return NOT_RECORDED;
  const d = new Date(v);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function fmtClock(ms, now) {
  const d = new Date(ms);
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return num(now) !== null && ms - now > 20 * 3600000 ? `${DAYS[d.getDay()]} ${hm}` : hm;
}
export const tierName = (t) => TIER_NAMES[t] ?? TIER_NAMES[1];
export function tierMeaning(t, limits = TIER_LIMITS) {
  const lo = t > 1 ? limits[t - 2] : null;
  const hi = t <= limits.length ? limits[t - 1] : null;
  if (lo === null) return `under ${fmtInt(hi)} lines`;
  if (hi === null) return `${fmtInt(lo)} lines and over`;
  return `${fmtInt(lo)} to ${fmtInt(hi)} lines`;
}
const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + "." : s);
const homeTilde = (p) => String(p).replace(/^\/home\/[^/]+(?=\/|$)/, "~");

// --------------------------------------------------------------------------------------------------- the woods

// Which kit wood stands for which limit: by the kit's own words (grove: 5-hour, forest: all models, stand: one model).
function kitWoodKind(name, w) {
  const l = String((w && w.limit) || "").toLowerCase();
  if (name === "grove" || l.includes("5-hour")) return "grove";
  if (name === "forest" || l.includes("all models")) return "forest";
  return "stand";
}

// kit wood name -> the reading's wood (forest.js) or null: grove and forest by kind; a model's stand prefers the kit
// stand of its own tree, else the first free one.
export function assignWoods(kit, list) {
  const out = {};
  const names = Object.keys((kit && kit.woods) || {});
  const ws = Array.isArray(list) ? list.filter(isObj) : [];
  for (const n of names) out[n] = null;
  for (const n of names) {
    const k = kitWoodKind(n, kit.woods[n]);
    if (k !== "stand") out[n] = ws.find((w) => w.kind === k) ?? null;
  }
  const free = names.filter((n) => kitWoodKind(n, kit.woods[n]) === "stand");
  for (const w of ws.filter((x) => x.kind === "stand")) {
    if (!free.length) break;
    let i = free.findIndex((n) => kit.woods[n].kind === w.tree);
    if (i < 0) i = 0;
    out[free[i]] = w;
    free.splice(i, 1);
  }
  return out;
}

// One patch of a wood: which sprites and how faint. Patch 0 is the end of its arc nearest the opening, so k stumps
// are the first k: the cleared stretch is one piece that starts there.
export function clumpLook(w, i) {
  if (!w) return { look: "clump", opacity: FAINT, unknown: true }; // no limit stands for this wood
  if (!w.reading) return { look: "clump", opacity: FAINT, unknown: true };
  const stumps = num(w.stumps) ?? 0;
  const saplings = num(w.saplings) ?? 0;
  if (i < stumps) return { look: "stumps", opacity: 1, unknown: false };
  if (i < stumps + saplings) return { look: "saplings", opacity: 1, unknown: false };
  return { look: "clump", opacity: w.thin ? THIN : 1, unknown: false };
}

function cornerLine(w, now) {
  const label = str(w.label) ?? str(w.id) ?? "Limit";
  if (!w.reading) return `${label}: no reading`;
  const left = Math.max(0, Math.min(100, Math.round(100 - (num(w.percent) ?? 0))));
  const r = num(w.resetsAt);
  if (w.regrown) return `${label}: ${left} % left, reset at ${fmtClock(r * 1000, now)}`;
  return `${label}: ${left} % left${r !== null ? `, resets ${fmtClock(r * 1000, now)}` : ""}`;
}

// ------------------------------------------------------------------------------------------------ the projects

const lotKey = (r, c) => `${r}-${c}`;
function lotOf(p) {
  const l = p && p.lot;
  const r = l ? num(l.row) : null, c = l ? num(l.col) : null;
  return r !== null && c !== null && r >= 0 && r < 6 && c >= 0 && c < 6 && Number.isInteger(r) && Number.isInteger(c) ? [r, c] : null;
}
function tierOfProject(p) {
  const t = num(p.tier);
  if (t !== null && t >= 1 && t <= 5 && Number.isInteger(t)) return { tier: t, known: p.tierKnown !== false && num(p.lines) !== null };
  return tierInfo(p.lines);
}
const rootOfBp = (bp) => (isObj(bp) && isObj(bp.base) ? str(bp.base.root) : null);
const finished = (bp) => Array.isArray(bp.components) && bp.components.length > 0 && bp.components.every((c) => isObj(c) && c.mark === "done");

const keyOf = (terminal) => String(terminal).replace(/[^A-Za-z0-9_.-]/g, "_");
// The state of a blueprint's terminal: states is { <key>: state } (the file names' keys) or a list of states that
// carry their `terminal`.
function stateFor(bp, states) {
  const t = str(bp.terminal);
  if (!t || !states) return null;
  if (Array.isArray(states)) return states.find((s) => isObj(s) && s.terminal === t) ?? null;
  return isObj(states) && isObj(states[keyOf(t)]) ? states[keyOf(t)] : null;
}

// root -> { has: a blueprint names it, running: an unfinished blueprint whose terminal has a fresh state (the hook
// removes the state when the session ends), unfinishedAt: the date of the latest unfinished one with no fresh state }
function buildsByRoot(blueprints, states, now) {
  const out = new Map();
  for (const bp of Array.isArray(blueprints) ? blueprints : []) {
    const root = rootOfBp(bp);
    if (!root || !Array.isArray(bp.components)) continue;
    const e = out.get(root) ?? { has: false, running: false, unfinishedAt: null };
    e.has = true;
    if (!finished(bp)) {
      const st = stateFor(bp, states);
      const at = st ? num(st.at) : null;
      if (at !== null && num(now) !== null && now - at <= IN_WORK_MS) e.running = true;
      else {
        const when = num(bp.at) ?? (isObj(bp.base) ? num(bp.base.at) : null) ?? -1;
        e.unfinishedAt = Math.max(e.unfinishedAt ?? -1, when);
      }
    }
    out.set(root, e);
  }
  for (const e of out.values()) if (e.running) e.unfinishedAt = null; // a build in work is not left unfinished
  return out;
}

function factRows(p, tier, known, left = null) {
  const f = isObj(p.facts) ? p.facts : {};
  const rows = [];
  const add = (label, value) => rows.push({ label, value });
  add("Size", known ? `tier ${tier}, ${tierName(tier)}: ${tierMeaning(tier)}` : `${tierName(tier)} (lines ${NOT_RECORDED})`);
  const lines = num(p.lines), all = num(p.allLines);
  let lv = fmtInt(lines);
  if (lines !== null && all !== null && all - lines >= 1000 && all >= 2 * lines) lv += ` (${fmtInt(all)} with all tracked text)`;
  add("Lines of code", lv);
  const files = num(p.files), code = num(p.codeFiles);
  add("Files", files === null ? NOT_RECORDED : `${fmtInt(files)}${code !== null ? `, ${fmtInt(code)} of them code` : ""}`);
  const design = str(p.design), material = str(p.material);
  add("Design", design ?? NOT_RECORDED); // the model puts the drawn design's label here (withDesignRow)
  if (material) add("Material", material);
  add("Street", str(p.street) ? homeTilde(p.street) : NOT_RECORDED);
  if (str(p.twinOf)) add("Twin of", homeTilde(p.twinOf));
  const builds = num(p.builds);
  add("Builds", builds === null ? NOT_RECORDED : builds === 0 ? "none yet" : `${fmtInt(builds)}, first ${fmtDate(p.firstBuildAt)}, last ${fmtDate(p.lastBuildAt)}`);
  if (left !== null) add("Last build", `Last build left unfinished (${left >= 0 ? fmtDate(left) : `date ${NOT_RECORDED}`})`);
  const commits = num(f.commits);
  const ar = num(f.added) === null && num(f.removed) === null ? `lines ${NOT_RECORDED}` : `+${fmtInt(f.added)} / -${fmtInt(f.removed)} lines`;
  add("Commits", commits === null ? NOT_RECORDED : `${fmtInt(commits)}, ${ar}`);
  add("Agent sessions", fmtInt(f.sessions));
  const ms = num(f.activeMs);
  add("Active", ms === null ? NOT_RECORDED : `${(ms / 3600000).toFixed(1)} hours`);
  add("Tokens", num(f.tokensIn) === null && num(f.tokensOut) === null ? NOT_RECORDED : `${fmtInt(f.tokensIn)} in, ${fmtInt(f.tokensOut)} out`);
  const cost = num(f.cost);
  add("Cost", cost === null ? NOT_RECORDED : `$${cost.toFixed(2)}`);
  const models = isObj(f.models) ? Object.entries(f.models).filter(([k]) => str(k)).sort((a, b) => (num(b[1]) ?? 0) - (num(a[1]) ?? 0)).map(([k]) => k.replace(/^claude-/, "")) : [];
  add("Models", models.length ? models.join(", ") : NOT_RECORDED);
  add("Activity", num(f.first) === null && num(f.last) === null ? NOT_RECORDED : `${fmtDate(f.first)} to ${fmtDate(f.last)}`);
  return rows;
}

function sentenceOf(p, tier, known) {
  const f = isObj(p.facts) ? p.facts : {};
  const lines = num(p.lines);
  const s = num(f.sessions);
  return `${p.name}: ${known ? `${tierName(tier)}, ${fmtInt(lines)} lines of code` : `lines ${NOT_RECORDED}`}, ${s === null ? `sessions ${NOT_RECORDED}` : `${fmtInt(s)} agent session${s === 1 ? "" : "s"}`}.`;
}


// ------------------------------------------------------------------------------------------------ the villages

const validCell = (c) => isObj(c) && Number.isInteger(c.row) && Number.isInteger(c.col) && c.row >= 0 && c.col >= 0 && c.row < 1000 && c.col < 1000;

// A size from lines on the given limits (city.js tierInfo knows only the hall's): a build is sized by BUILD_LIMITS.
export function tierByLimits(lines, limits) {
  const n = num(lines);
  if (n === null || n < 0) return { tier: 1, known: false };
  let tier = 1;
  for (const lim of limits) if (n >= lim) tier += 1;
  return { tier, known: true };
}

// A building of a version 2 village, cleaned; null when it has no id or no lot on the plan.
function cleanBuilding(b, village) {
  if (!isObj(b) || !str(b.id)) return null;
  const l = lotOf(b);
  if (!l) return null;
  const kind = b.kind === "build" ? "build" : "hall";
  const t = num(b.tier);
  const limits = kind === "build" ? BUILD_LIMITS : TIER_LIMITS;
  const ti = t !== null && t >= 1 && t <= 5 && Number.isInteger(t) ? { tier: t, known: b.tierKnown !== false && num(b.lines) !== null } : tierByLimits(b.lines, limits);
  return {
    id: b.id, kind, title: str(b.title) ?? (kind === "hall" ? village.name : "Untitled build"), row: l[0], col: l[1],
    lines: num(b.lines), tier: ti.tier, tierKnown: ti.known, design: str(b.design), designFrom: str(b.designFrom), designMissing: str(b.designMissing),
    declaredDesign: str(b.declaredDesign), startedAt: num(b.startedAt), lastAt: num(b.lastAt),
    parts: isObj(b.parts) && num(b.parts.done) !== null && num(b.parts.total) !== null ? { done: b.parts.done, total: b.parts.total } : null,
    finished: kind === "hall" ? true : b.finished === true, terminal: str(b.terminal), legacy: false,
  };
}

// city.json (version 2, or version 1) -> [{ id, root, name, cell, p (the facts card's project), legacy, buildings }]:
// one village per cell (the first wins), one building per lot (the first wins).
export function villagesOf(city) {
  if (!isObj(city)) return [];
  const projects = Array.isArray(city.projects) ? city.projects.filter((p) => isObj(p) && str(p.id)) : [];
  const byId = new Map(projects.map((p) => [p.id, p]));
  const out = [];
  const cells = new Set();
  const take = (v) => {
    const k = `${v.cell.row},${v.cell.col}`;
    if (cells.has(k) || out.some((x) => x.id === v.id)) return;
    cells.add(k);
    out.push(v);
  };
  if (Array.isArray(city.villages)) {
    for (const raw of city.villages) {
      if (!isObj(raw) || !str(raw.id) || !validCell(raw.cell)) continue;
      const name = str(raw.name) ?? String(raw.id).split("/").filter(Boolean).pop() ?? raw.id;
      const v = { id: raw.id, root: str(raw.root) ?? raw.id, name, cell: { row: raw.cell.row, col: raw.cell.col }, legacy: false, familyDesign: str(raw.familyDesign), buildings: [] };
      const lots = new Set();
      for (const b of Array.isArray(raw.buildings) ? raw.buildings : []) {
        const c = cleanBuilding(b, v);
        if (!c || lots.has(lotKey(c.row, c.col))) continue;
        lots.add(lotKey(c.row, c.col));
        v.buildings.push(c);
      }
      const builds = v.buildings.filter((b) => b.kind === "build");
      const starts = builds.map((b) => b.startedAt).filter((x) => x !== null);
      const ends = builds.map((b) => b.lastAt ?? b.startedAt).filter((x) => x !== null);
      const base = byId.get(raw.id) ?? {};
      v.p = {
        ...base, ...raw, name, root: v.root,
        builds: builds.length, firstBuildAt: starts.length ? Math.min(...starts) : null, lastBuildAt: ends.length ? Math.max(...ends) : null,
        material: raw.material ?? base.material ?? null, twinOf: raw.twinOf ?? base.twinOf ?? null,
        tierKnown: raw.tierKnown ?? base.tierKnown ?? (num(raw.lines) !== null),
      };
      take(v);
    }
    return out;
  }
  // version 1: the projects in order of first activity (unknown last), then name; 4 to a row; each holds its hall
  const first = (p) => (isObj(p.facts) ? num(p.facts.first) : null);
  const order = [...projects].sort((a, b) => {
    const fa = first(a), fb = first(b);
    if (fa !== fb) { if (fa === null) return 1; if (fb === null) return -1; return fa - fb; }
    return String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)) || String(a.id).localeCompare(String(b.id));
  });
  order.forEach((p, i) => {
    const name = str(p.name) ?? p.id;
    const ti = tierOfProject(p);
    take({
      id: p.id, root: str(p.root) ?? p.id, name, cell: { row: Math.floor(i / WORLD_COLS), col: i % WORLD_COLS }, legacy: true, p: { ...p, name },
      buildings: [{ id: `${p.id}#hall`, kind: "hall", title: name, row: HALL_LOT.row, col: HALL_LOT.col, lines: num(p.lines), tier: ti.tier, tierKnown: ti.known,
        design: str(p.design), startedAt: isObj(p.facts) ? num(p.facts.first) : null, lastAt: isObj(p.facts) ? num(p.facts.last) : null, parts: null, finished: true, terminal: null, legacy: true }],
    });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------- geometry

// A side is the land turned about its middle: world (side n axes) -> the turned axes, and back.
export function rotate(side, x, y) {
  switch (side) {
    case "e": return [-y, x];
    case "s": return [-x, -y];
    case "w": return [y, -x];
    default: return [x, y];
  }
}
export function unrotate(side, x, y) {
  switch (side) {
    case "e": return [y, -x];
    case "s": return [-x, -y];
    case "w": return [-y, x];
    default: return [x, y];
  }
}
const kOf = (kit) => (num(kit && kit.scale) ?? 2) * (num(kit && kit.s) ?? 0.7); // kit px per world unit (1.4)
// world -> kit px of the land (0, 0 = the land's middle), on a side
export function project(side, K, x, y) {
  const [a, b] = rotate(side, x, y);
  return [K * (a - b), (K / 2) * (a + b)];
}
export function unproject(side, K, sx, sy) {
  const d = sx / K, s = (2 * sy) / K; // a - b, a + b
  return unrotate(side, (s + d) / 2, (s - d) / 2);
}

// Layer px at the model's zoom <-> world. The camera's centre lives in world coordinates, so a turn, a zoom or new
// data keeps the same place in the middle.
export function worldToLayer(m, w) {
  const [sx, sy] = project(m.side, m.K, w.x, w.y);
  return { x: (sx - m.x0) * m.f, y: (sy - m.y0) * m.f };
}
export function layerToWorld(m, p) {
  const [x, y] = unproject(m.side, m.K, p.x / m.f + m.x0, p.y / m.f + m.y0);
  return { x, y };
}
// The centre after a zoom from f0 to f1 that keeps the world point under the pointer where it is: d is the pointer's
// offset from the middle of the view in screen (layer) px. c1 = c0 + w(d) * (1/f0 - 1/f1), w(d) = d as a world offset.
export function zoomCentre(side, K, centre, d, f0, f1) {
  const [wx, wy] = unproject(side, K, d.x, d.y);
  const k = 1 / f0 - 1 / f1;
  return { x: centre.x + wx * k, y: centre.y + wy * k };
}

// The world middle of each village: cells VILLAGE_LOTS lot pitches apart, the grid's middle at 0, 0.
function gridOf(kit, villages) {
  const pitch = num(kit.world && kit.world.pitch) ?? 900 / 7;
  const P = VILLAGE_LOTS * pitch;
  let rows = 1, cols = 1;
  for (const v of villages) { rows = Math.max(rows, v.cell.row + 1); cols = Math.max(cols, v.cell.col + 1); }
  const hx = ((cols - 1) * P) / 2, hy = ((rows - 1) * P) / 2;
  return { P, hx, hy, at: (cell) => ({ x: cell.col * P - hx, y: cell.row * P - hy }) };
}

// The kit's old wood places (four short lines of 20 clumps) moved out to the land's edges. The Build tab draws the
// ring below instead; kept because the 3D viewer (viewer/logic.js) still places its woods this way and its tests
// check it against this.
export function woodPlaces(kit, hx, hy) {
  const half = num(kit.world && kit.world.town_half) ?? 395;
  const out = {};
  for (const [name, w] of Object.entries((kit && kit.woods) || {})) {
    const pts = Array.isArray(w.world) ? w.world : [];
    const mx = pts.reduce((s, p) => s + p[0], 0) / Math.max(1, pts.length);
    const my = pts.reduce((s, p) => s + p[1], 0) / Math.max(1, pts.length);
    const corner = Math.abs(mx) > 0.75 * half && Math.abs(my) > 0.75 * half;
    out[name] = pts.map(([x, y]) => {
      const dx = corner ? Math.sign(mx) * hx : Math.abs(x) > half ? Math.sign(x) * hx : 0;
      const dy = corner ? Math.sign(my) * hy : Math.abs(y) > half ? Math.sign(y) * hy : 0;
      return { x: x + dx, y: y + dy };
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- the ring
// One forest round the whole land (design sections 11, 13, 14): a band RING_ROWS trees deep that follows the land's
// outline (the rectangle of the villages' plans) at RING_GAP, with corners rounded and one opening on the gate side
// (+y, in the middle). Walking the band from the opening's +x end round to its other end, it is cut into four arcs in
// a fixed order, whatever the land's size: the grove (5-hour) by the opening, a stand, the forest (weekly, all models)
// over about half, the other stand back to the opening. Each arc is 20 patches (one patch = 5 % of its limit); a patch
// is a cluster of tree sprites placed by a fixed seed in world coordinates, so it is the same every run and keeps its
// place on the land when the land is turned. Patch 0 of an arc is the end nearest the opening (along the band): used
// patches are the first ones, so the cleared stretch is one piece that starts there.

export const RING_ARCS = [["grove", 1 / 6], ["stand-back-right", 1 / 6], ["forest", 1 / 2], ["stand-back-left", 1 / 6]];
export const RING_GAP = 70; // world units of grass between the villages' plans and the band
export const RING_STEP = 54; // world units between two trees (along and across the band)
export const RING_ROWS = 4; // trees deep
export const RING_OPENING = 560; // world units: the gap in the band on the gate side
export const RING_CORNER = 160; // the band's inner edge turns a corner on a circle of this radius
// Far out (zoom FAR and below) a patch draws its trees in `rows` staggered rows, `gap` screen px apart along the band:
// enough to read as a band, and about as many images in a draw whatever the land's size (the view bounds them).
// `scale`: the few trees stand larger, so the band stays closed.
export const FAR_LAYOUT = { 0.125: { rows: 1, gap: 44, scale: 1.9 }, 0.25: { rows: 2, gap: 42, scale: 1.35 } };
// world units between two far trees at zoom f (one world unit along the band is about 1.118 K kit px on screen)
export const farLayoutAt = (kit, f) => {
  const l = FAR_LAYOUT[f] ?? FAR_LAYOUT[0.25];
  return { rows: l.rows, scale: l.scale, step: l.gap / (f * kOf(kit) * 1.118) };
};

// A fixed seed: a number in [0, 1) from a text (FNV-1a, then a xorshift mix).
function seeded(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// The band's middle line as segments (a rounded rectangle cut open at the gate): each { len, at(t) -> {x, y, nx, ny} }
// with t in [0, len] and n the outward normal.
function ringPath(Cx, Cy, r, open) {
  const segs = [];
  const line = (ax, ay, bx, by, nx, ny) => {
    const len = Math.hypot(bx - ax, by - ay);
    if (len > 0) segs.push({ len, at: (t) => ({ x: ax + ((bx - ax) * t) / len, y: ay + ((by - ay) * t) / len, nx, ny }) });
  };
  const arc = (cx, cy, a0) => { // a quarter turn clockwise on the land (angle going down) from a0
    const len = (Math.PI / 2) * r;
    segs.push({ len, at: (t) => { const a = a0 - t / r; return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) }; } });
  };
  const ix = Cx - r, iy = Cy - r;
  line(open / 2, Cy, ix, Cy, 0, 1);
  arc(ix, iy, Math.PI / 2);
  line(Cx, iy, Cx, -iy, 1, 0);
  arc(ix, -iy, 0);
  line(ix, -Cy, -ix, -Cy, 0, -1);
  arc(-ix, -iy, -Math.PI / 2);
  line(-Cx, -iy, -Cx, iy, -1, 0);
  arc(-ix, iy, -Math.PI);
  line(-ix, Cy, -open / 2, Cy, 0, 1);
  const total = segs.reduce((s, g) => s + g.len, 0);
  const at = (s) => {
    let t = Math.max(0, Math.min(total, s));
    for (const g of segs) { if (t <= g.len) return g.at(t); t -= g.len; }
    return segs[segs.length - 1].at(segs[segs.length - 1].len);
  };
  return { total, at };
}

// The plan's half width in world units (the plan image is the square |x|, |y| <= this round a village's middle).
export const planHalfOf = (kit) => {
  const K = kOf(kit);
  const w = num(kit && kit.plan && kit.plan.n && kit.plan.n.w);
  return w !== null ? w / (4 * K) : (num(kit && kit.world && kit.world.town_half) ?? 395) + 108;
};

// The ring for a land whose village middles span |x| <= hx, |y| <= hy (world units, side n axes):
// -> { outline: {hx, hy, half}, Cx, Cy, depth, total, opening, arcs: [{ wood, s0, s1, fromEnd }],
//      patches: { <wood>: [ { wood, index, s0, s1, trees: [{x, y, sprite}], far: [{x, y, sprite}] } x 20 ] } }
// Pure and deterministic; the same for every side and zoom (the model projects it).
export function forestRing(kit, hx, hy, farOut = null) {
  const farStep = farOut ? farOut.step : 0, farRows = farOut ? farOut.rows : 0;
  const half = planHalfOf(kit);
  const depth = RING_ROWS * RING_STEP;
  const Cx = hx + half + RING_GAP + depth / 2, Cy = hy + half + RING_GAP + depth / 2;
  const r = RING_CORNER + depth / 2;
  const path = ringPath(Cx, Cy, r, RING_OPENING);
  const kw = (kit && kit.woods) || {};
  const arcsIn = RING_ARCS.filter(([n]) => isObj(kw[n]));
  for (const n of Object.keys(kw)) if (!arcsIn.some(([m]) => m === n)) arcsIn.push([n, 1 / 6]); // a wood the list does not know
  const sum = arcsIn.reduce((s, a) => s + a[1], 0) || 1;
  const arcs = [];
  let s = 0;
  for (const [wood, share] of arcsIn) {
    const len = (path.total * share) / sum;
    // the end nearest the opening, along the band: the start (distance s) or the end (distance total - s1)
    arcs.push({ wood, s0: s, s1: s + len, fromEnd: path.total - (s + len) < s });
    s += len;
  }
  const point = (u, v) => { const p = path.at(u); return { x: p.x + p.nx * v, y: p.y + p.ny * v }; };
  const spriteOf = (w, key) => {
    const list = Array.isArray(kw[w] && kw[w].sprite) && kw[w].sprite.length ? kw[w].sprite : ["oak-1"];
    return list[Math.floor(seeded(key) * list.length) % list.length];
  };
  const patches = {};
  for (const a of arcs) {
    const plen = (a.s1 - a.s0) / CLUMPS_PER_WOOD;
    const list = [];
    for (let i = 0; i < CLUMPS_PER_WOOD; i++) {
      // patch i counts from the end nearest the opening
      const p0 = a.fromEnd ? a.s1 - (i + 1) * plen : a.s0 + i * plen;
      const cols = Math.max(1, Math.round(plen / RING_STEP));
      const trees = [];
      for (let row = 0; row < RING_ROWS; row++) for (let c = 0; c < cols; c++) {
        const key = `${a.wood}:${i}:${row}:${c}`;
        const ju = (seeded(key + "u") - 0.5) * 0.5, jv = (seeded(key + "v") - 0.5) * 0.5;
        const fu = Math.max(0.04, Math.min(0.96, (c + 0.5 + (row % 2 ? 0.25 : -0.25) + ju) / cols));
        const fv = Math.max(0.06, Math.min(0.94, (row + 0.5 + jv) / RING_ROWS));
        trees.push({ ...point(p0 + fu * plen, (fv - 0.5) * depth), sprite: spriteOf(a.wood, key) });
      }
      // far out: farRows staggered rows at farStep (a spacing in screen px at that zoom, so a draw holds about as
      // many trees whatever the land's size), at least one tree a patch
      const far = [];
      if (farStep > 0) {
        const fc = Math.max(1, Math.round(plen / farStep));
        for (let row = 0; row < farRows; row++) for (let c = 0; c < fc; c++) {
          const key = `${a.wood}:${i}:far${row}:${c}`;
          const fu = Math.max(0.04, Math.min(0.96, (c + 0.5 + (row % 2 ? 0.25 : -0.25) + (seeded(key + "u") - 0.5) * 0.3) / fc));
          const fv = (row + 0.5) / farRows + (seeded(key + "v") - 0.5) * 0.15;
          far.push({ ...point(p0 + fu * plen, (fv - 0.5) * depth * 0.8), sprite: spriteOf(a.wood, key) });
        }
      }
      list.push({ wood: a.wood, index: i, s0: p0, s1: p0 + plen, trees, far });
    }
    patches[a.wood] = list;
  }
  return { outline: { hx, hy, half }, Cx, Cy, depth, total: path.total, opening: RING_OPENING, arcs, patches, at: path.at };
}

// --------------------------------------------------------------------------------------------- what is happening

const statesGet = (states, terminal) => {
  const t = str(terminal);
  if (!t || !states) return null;
  if (Array.isArray(states)) return states.find((s) => isObj(s) && s.terminal === t) ?? null;
  return isObj(states) && isObj(states[keyOf(t)]) ? states[keyOf(t)] : null;
};
// A build's look: in work (unfinished, its terminal wrote a state within IN_WORK_MS, and the terminal's live
// blueprint does not say it is done), ghost (planned: unfinished with nothing measured), else finished.
function buildState(b, v, blueprints, states, now) {
  if (b.kind !== "build") return { finished: true, inWork: false, ghost: false };
  let done = b.finished;
  const bp = b.terminal ? (Array.isArray(blueprints) ? blueprints : []).find((x) => isObj(x) && x.terminal === b.terminal) : null;
  if (!done && bp && rootOfBp(bp) === v.root && str(bp.title) === b.title && finished(bp)) done = true;
  const st = statesGet(states, b.terminal);
  const at = st ? num(st.at) : null;
  const inWork = !done && at !== null && num(now) !== null && now - at <= IN_WORK_MS;
  const ghost = !done && !(b.lines > 0);
  return { finished: done, inWork, ghost };
}

const stateWord = (s) => (s.finished ? "finished" : s.inWork ? "in work" : s.ghost ? "planned" : "left unfinished");

function buildingRows(b, s) {
  const rows = [];
  const add = (label, value) => rows.push({ label, value });
  const hall = b.kind === "hall";
  const limits = hall ? TIER_LIMITS : BUILD_LIMITS;
  add(hall ? "Lines of code" : "Lines added", fmtInt(b.lines));
  add("Size", b.tierKnown ? `${tierName(b.tier)}: ${tierMeaning(b.tier, limits)}` : `${tierName(b.tier)} (lines ${NOT_RECORDED})`);
  add("Design", str(b.design) ?? NOT_RECORDED);
  add("Started", fmtDate(b.startedAt));
  add("Last worked", fmtDate(b.lastAt));
  add("Parts", b.parts ? `${fmtInt(b.parts.done)} of ${fmtInt(b.parts.total)} done` : NOT_RECORDED);
  add("State", hall ? "the code that was there before the first build" : stateWord(s));
  return rows;
}

// ------------------------------------------------------------------------------------------------------ designs
// designs: kit/designs/index.js = {<name>: {label, tiers}} (tiers as the city kit's, each `file` a path from the app
// home), or null: every building is drawn from the city kit's own tiers (the cottage).

// The design names that can be drawn, or null (no index given: any name, drawn as the cottage).
export function knownDesigns(designs) {
  if (!isObj(designs)) return null;
  return new Set([DEFAULT_DESIGN, ...Object.keys(designs).filter((n) => isObj(designs[n]) && isObj(designs[n].tiers))]);
}
export function designLabel(designs, name) {
  const d = isObj(designs) ? designs[name] : null;
  return (d && str(d.label)) ?? (name === DEFAULT_DESIGN ? "Cottage" : String(name ?? DEFAULT_DESIGN));
}

// A building's design with the owner's latest choices (`ch`, cleaned by designChoices) applied before the collector
// has run again: city.js's rule, fed from what city.json recorded of the steps the owner does not choose (the
// blueprint's design, the family's). -> { design, from, missing, label }
export function designOfBuilding(b, v, ch, designs, known = knownDesigns(designs)) {
  const build = b.kind === "build";
  const from = str(b.designFrom);
  const named = str(b.designMissing) ?? str(b.design);
  const declared = build ? (str(b.declaredDesign) ?? (from === "blueprint" ? named : null)) : null;
  // the family's step: what city.json drew when it came from there; else the village's record of it. A city.json
  // without designFrom (older) named a design below every choice.
  const family = from === "family" || from === null ? named : from === "default" ? null : str(v.familyDesign);
  const r = resolveDesign(build ? "build" : "hall", { own: build ? ch.builds[b.id] ?? null : null, declared, project: ch.projects[v.root] ?? null, family }, known);
  return { ...r, label: designLabel(designs, r.design) };
}

// The three looks of a building (finished, ghost, scaffold), each with `path` (from the app home): the design's, else
// the city kit's (the cottage). null when neither has the tier and side.
export function looksOf(kit, designs, name, tier, side) {
  const d = isObj(designs) && isObj(designs[name]) && isObj(designs[name].tiers) ? designs[name].tiers[String(tier)] : null;
  const s = d && isObj(d.sides) ? d.sides[side] : null;
  if (isObj(s) && ["finished", "ghost", "scaffold"].every((k) => isObj(s[k]) && str(s[k].file))) {
    return { finished: { ...s.finished, path: s.finished.file }, ghost: { ...s.ghost, path: s.ghost.file }, scaffold: { ...s.scaffold, path: s.scaffold.file } };
  }
  const k = isObj(kit.tiers[String(tier)]) && isObj(kit.tiers[String(tier)].sides) ? kit.tiers[String(tier)].sides[side] : null;
  if (!isObj(k)) return null;
  const p = (x) => ({ ...x, path: `${CITY_DIR}/${x.file}` });
  return { finished: p(k.finished), ghost: p(k.ghost), scaffold: p(k.scaffold) };
}

// The card's Design row and what the picker needs.
function designCard(b, v, dz) {
  const build = b.kind === "build";
  let text = dz.label;
  if (build && (dz.from === "project" || dz.from === "family" || dz.from === "default")) text += " (from the project)";
  else if (build && dz.from === "blueprint") text += " (named by its blueprint)";
  if (dz.missing) text += ` ("${short(dz.missing, 24)}" is not in the kit: drawn as the cottage)`;
  return {
    text, name: dz.design, label: dz.label, from: dz.from, missing: dz.missing, kind: build ? "build" : "hall", tier: b.tier, building: b.id,
    own: build && dz.from === "build",
    target: build ? { kind: "build", id: b.id, root: v.root } : { kind: "project", root: v.root },
  };
}
const withDesignRow = (rows, text) => rows.map((r) => (r.label === "Design" ? { ...r, value: text, design: true } : r));

// ------------------------------------------------------------------------------------------------------ the model

export function sideAfter(side, step) {
  const i = SIDES.indexOf(side);
  return SIDES[(((i < 0 ? 0 : i) + step) % 4 + 4) % 4];
}
export const clampZoom = (z) => Math.max(0, Math.min(ZOOMS.length - 1, Number.isInteger(z) ? z : DEFAULT_ZOOM));

function emptyModel(side, zoom, status, K = 1.4) {
  return { empty: true, side, zoom, f: ZOOMS[zoom], far: ZOOMS[zoom] <= FAR, W: 0, H: 0, x0: 0, y0: 0, K, grass: "#92b862", images: [], words: [], hits: [], villages: [], rows: [], card: null, status, hoverText: {}, corner: [], centre: { x: 0, y: 0 }, focusOf: {}, boxOf: {}, hallOf: {}, villageOf: {}, count: 0, buildings: 0 };
}

const villageKey = (id) => `v:${id}`;
const buildingKey = (id) => `b:${id}`;
export { villageKey, buildingKey };

export function buildWorld({ city, blueprints, states = null, woods, kit, camera, selected = null, now = Date.now(), building = null, terminalKey = null, designs = null, choices = null } = {}) {
  const side = SIDES.includes(camera && camera.side) ? camera.side : "n";
  const zoom = clampZoom(camera && camera.zoom);
  const f = ZOOMS[zoom];
  const far = f <= FAR;
  try {
    if (!isObj(kit) || !isObj(kit.plan) || !isObj(kit.plan[side]) || !isObj(kit.lots) || !isObj(kit.tiers)) {
      return emptyModel(side, zoom, "The villages' art is missing.");
    }
    const K = kOf(kit);
    const plan = kit.plan[side];
    const villages = villagesOf(city);
    const grid = gridOf(kit, villages);
    const builds = buildsByRoot(blueprints, states, now);
    const assigned = assignWoods(kit, woods);
    const logs = kit.trees && kit.trees.logs;
    const half = num(kit.world && kit.world.town_half) ?? 395;

    // everything in kit px of the land first; the bounds; then layer px at the zoom
    const raw = []; // {x, y, w, h, ...} kit px
    const units = []; // { depth, tie, v, items: [raw] }: back to front by the anchor's depth on the ground
    const vis = []; // per village: its kit box, its middle, the ground's inner box (the click area), the label
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (x, y, w, h) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
    const grounds = [];
    const bHits = [];
    const looks = new Map(); // building id -> its state
    const ch = designChoices(choices);
    const known = knownDesigns(designs);
    const dzOf = new Map(); // building id -> its design
    villages.forEach((v, vi) => {
      const wc = grid.at(v.cell);
      const [cx, cy] = project(side, K, wc.x, wc.y);
      const ox = R(cx - plan.centre[0]), oy = R(cy - plan.centre[1]); // the plan's top-left corner
      const g = { kind: "ground", file: `${CITY_DIR}/${plan.file}`, x: ox, y: oy, w: plan.w, h: plan.h, opacity: 1, v: vi };
      grounds.push(g);
      grow(g.x, g.y, g.w, g.h);
      const box = { x: ox, y: oy, x1: ox + plan.w, y1: oy + plan.h };
      const sel = selected === villageKey(v.id);
      for (const b of v.buildings) {
        const dz = designOfBuilding(b, v, ch, designs, known);
        dzOf.set(b.id, dz);
        const t = looksOf(kit, designs, dz.design, b.tier, side);
        const a = kit.lots[side] && kit.lots[side][b.row] && kit.lots[side][b.row][b.col];
        if (!t || !a) continue;
        let s;
        if (b.legacy) { // version 1: the hall stands for the project, the old rules of the City
          const bs = builds.get(v.root) ?? { has: false, running: false };
          const commits = isObj(v.p.facts) ? num(v.p.facts.commits) : null;
          s = { finished: !bs.running, inWork: bs.running, ghost: (bs.has || (num(v.p.builds) ?? 0) > 0) && num(v.p.lines) === null && !(commits > 0) };
        } else s = buildState(b, v, blueprints, states, now);
        looks.set(b.id, s);
        const ax = ox + a[0], ay = oy + a[1];
        const look = s.ghost ? t.ghost : t.finished;
        const bsel = selected === buildingKey(b.id);
        const items = [{ kind: s.ghost ? "ghost" : "finished", file: look.path, design: dz.design, x: ax + look.dx, y: ay + look.dy, w: look.w, h: look.h, opacity: 1, pulse: bsel || (sel && b.kind === "hall"), building: b.id, v: vi }];
        if (s.inWork && !far) {
          const sc = t.scaffold;
          items.push({ kind: "scaffold", file: sc.path, x: ax + sc.dx, y: ay + sc.dy, w: sc.w, h: sc.h, opacity: 1, building: b.id, v: vi });
          const off = kit.logs && kit.logs.sides && kit.logs.sides[side];
          if (logs && off) items.push({ kind: "logs", file: `${CITY_DIR}/${logs.file}`, x: ax + off[0] - logs.ax, y: ay + off[1] - logs.ay, w: logs.w, h: logs.h, opacity: 1, building: b.id, v: vi });
        }
        for (const it of items) { grow(it.x, it.y, it.w, it.h); box.x = Math.min(box.x, it.x); box.y = Math.min(box.y, it.y); box.x1 = Math.max(box.x1, it.x + it.w); box.y1 = Math.max(box.y1, it.y + it.h); }
        units.push({ depth: ay, tie: ax, v: vi, items });
        const f0 = items[0];
        bHits.push({ b, v: vi, s, x: f0.x, y: f0.y, w: f0.w, h: f0.h, selected: bsel });
      }
      vis.push({ v, vi, cx, cy, box, inner: { x: cx - plan.w / 4, y: cy - plan.h / 4, w: plan.w / 2, h: plan.h / 2 }, labelY: cy + (K / 2) * 2 * half, sel });
    });

    // the forest: one ring round the whole land, a patch of trees per 5 % of each limit (far out a few trees a patch)
    const farOut = far ? farLayoutAt(kit, f) : null;
    const ring = forestRing(kit, grid.hx, grid.hy, farOut);
    const words = [];
    const sc = farOut ? farOut.scale : 1;
    for (const a of ring.arcs) {
      const wname = a.wood;
      const w = assigned[wname] ?? null;
      for (const pt of ring.patches[wname]) {
        const lk = clumpLook(w, pt.index);
        (far ? pt.far : pt.trees).forEach((t, j) => {
          const tr = (kit.trees && (kit.trees[`${lk.look}-${t.sprite}`] ?? kit.trees[`clump-${t.sprite}`])) || null;
          if (!tr) return;
          const [sx, sy] = project(side, K, t.x, t.y);
          const ix = R(sx), iy = R(sy);
          const it = { kind: lk.look, wood: wname, index: pt.index, tree: j, file: `${CITY_DIR}/${tr.file}`, x: ix - R(tr.ax * sc), y: iy - R(tr.ay * sc), w: R(tr.w * sc), h: R(tr.h * sc), opacity: lk.opacity, v: -1 };
          grow(it.x, it.y, it.w, it.h);
          units.push({ depth: iy, tie: ix, v: -1, items: [it] });
        });
      }
      // an unknown wood says so over the middle of its arc, at every zoom (faint trees alone could pass for a real wood)
      if (clumpLook(w, 0).unknown) {
        const p = ring.at((a.s0 + a.s1) / 2);
        const [sx, sy] = project(side, K, p.x, p.y);
        words.push({ text: w ? "no reading" : "no limit", wood: wname, kx: R(sx), ky: R(sy) - 60 });
      }
    }
    if (!villages.length) { // no village yet: the plan of one empty one, so the land is not nothing
      const g = { kind: "ground", file: `${CITY_DIR}/${plan.file}`, x: -plan.centre[0], y: -plan.centre[1], w: plan.w, h: plan.h, opacity: 1, v: -1 };
      grounds.push(g);
      grow(g.x, g.y, g.w, g.h);
    }
    units.sort((a, b) => a.depth - b.depth || a.tie - b.tie);
    grounds.sort((a, b) => a.y - b.y || a.x - b.x);

    const bx0 = x0 - MARGIN, by0 = y0 - MARGIN;
    const X = (x) => R((x - bx0) * f);
    const Y = (y) => R((y - by0) * f);
    const S = (v) => R(v * f);
    const L = (it) => ({ ...it, x: X(it.x), y: Y(it.y), w: S(it.w), h: S(it.h) });
    const m = {
      empty: false, side, zoom, f, far, K, x0: bx0, y0: by0, W: S(x1 - x0 + 2 * MARGIN), H: S(y1 - y0 + 2 * MARGIN), grass: str(kit.grass) ?? "#92b862",
      images: [...grounds.map(L), ...units.flatMap((u) => u.items.map(L))],
      words: words.map((w) => ({ text: w.text, wood: w.wood, x: X(w.kx), y: Y(w.ky) })),
      hits: [], villages: [], rows: [], card: null, status: "", hoverText: {}, corner: [], focusOf: {}, boxOf: {}, hallOf: {}, villageOf: {},
      centre: { x: X(0), y: Y(0) }, count: villages.length, buildings: bHits.length,
    };

    // the villages: their box (for culling), their ground's click area and their name
    for (const e of vis) {
      const v = e.v;
      const { known } = tierOfProject(v.p);
      const name = v.name;
      const nb = v.buildings.filter((b) => b.kind === "build").length;
      const running = bHits.some((h) => h.v === e.vi && h.s.inWork);
      m.villages.push({
        id: v.id, key: villageKey(v.id), vi: e.vi, name, label: short(name, 24),
        x: X(e.box.x), y: Y(e.box.y), w: S(e.box.x1 - e.box.x), h: S(e.box.y1 - e.box.y),
        hit: { id: `vil-${v.id}`, x: X(e.inner.x), y: Y(e.inner.y), w: S(e.inner.w), h: S(e.inner.h) },
        name_at: { id: `vil-name-${v.id}`, x: X(e.cx), y: Y(e.labelY) },
        tip: `${name}: ${nb} build${nb === 1 ? "" : "s"}${running ? ", one in work" : ""}`, selected: e.sel,
      });
      m.focusOf[villageKey(v.id)] = { x: X(e.cx), y: Y(e.cy) };
      const s = isObj(v.p.facts) ? num(v.p.facts.sessions) : null;
      m.hoverText[villageKey(v.id)] = `${name}: ${known ? `${fmtInt(v.p.lines)} lines of code` : `lines ${NOT_RECORDED}`}, ${nb} build${nb === 1 ? "" : "s"}, ${s === null ? `sessions ${NOT_RECORDED}` : `${fmtInt(s)} agent session${s === 1 ? "" : "s"}`}.`;
    }
    // the buildings' click areas, with their names (only close up; far out a click on one picks its village)
    for (const h of bHits) {
      const b = h.b;
      const v = villages[h.v];
      const box = { x: X(h.x), y: Y(h.y), w: S(h.w), h: S(h.h) };
      m.focusOf[buildingKey(b.id)] = { x: box.x + R(box.w / 2), y: box.y + R(box.h / 2) };
      m.boxOf[buildingKey(b.id)] = { ...box, vi: h.v };
      m.villageOf[buildingKey(b.id)] = h.v;
      if (b.kind === "hall" && !(v.root in m.hallOf)) m.hallOf[v.root] = buildingKey(b.id);
      const what = `${b.kind === "hall" ? "the hall" : tierName(b.tier)}${h.s.inWork ? ", being built" : h.s.ghost ? ", planned" : ""}`;
      m.hoverText[buildingKey(b.id)] = `${b.title} (${v.name}): ${what}, ${b.kind === "hall" ? `${fmtInt(b.lines)} lines of code` : `${fmtInt(b.lines)} lines added`}.`;
      if (far) continue;
      m.hits.push({ id: `bld-${b.id}`, key: buildingKey(b.id), village: villageKey(v.id), vi: h.v, ...box, label: short(b.title, LABEL_MAX), tip: `${b.title}: ${what}`, selected: h.selected });
    }

    // the list: largest first (unknown size last), then by name
    const listed = [...villages].sort((a, b2) => (num(b2.p.lines) ?? -1) - (num(a.p.lines) ?? -1) || String(a.name).localeCompare(String(b2.name)));
    m.rows = listed.map((v) => {
      const { known } = tierOfProject(v.p);
      const s = isObj(v.p.facts) ? num(v.p.facts.sessions) : null;
      const nb = v.buildings.filter((b) => b.kind === "build").length;
      return {
        id: `city-row-${v.id}`, key: villageKey(v.id), name: v.name, selected: selected === villageKey(v.id) || v.buildings.some((b) => selected === buildingKey(b.id)),
        detail: `${known ? `${fmtInt(v.p.lines)} lines` : `lines ${NOT_RECORDED}`} · ${nb} build${nb === 1 ? "" : "s"} · ${s === null ? `sessions ${NOT_RECORDED}` : `${fmtInt(s)} session${s === 1 ? "" : "s"}`}`,
      };
    });

    // the card: a village's facts, or a building's
    if (typeof selected === "string" && selected.startsWith("v:")) {
      const v = villages.find((x) => villageKey(x.id) === selected);
      if (v) {
        const { tier, known } = tierOfProject(v.p);
        const bs = builds.get(v.root);
        const hall = v.buildings.find((b) => b.kind === "hall") ?? null;
        let rows = factRows(v.p, tier, known, bs ? bs.unfinishedAt : null);
        let design = null;
        if (hall) design = designCard(hall, v, dzOf.get(hall.id) ?? designOfBuilding(hall, v, ch, designs, known));
        else if (str(v.p.design) || ch.projects[v.root]) {
          const dz = designOfBuilding({ id: `${v.id}#hall`, kind: "hall", tier, design: str(v.p.design), designFrom: null }, v, ch, designs, known);
          design = designCard({ id: `${v.id}#hall`, kind: "hall", tier }, v, dz);
        }
        if (design) rows = withDesignRow(rows, design.text);
        m.card = { kind: "village", key: selected, title: v.name, root: homeTilde(v.root), rows, ownBuild: Boolean(building) && building === v.root, design };
      }
    } else if (typeof selected === "string" && selected.startsWith("b:")) {
      for (const v of villages) {
        const b = v.buildings.find((x) => buildingKey(x.id) === selected);
        if (!b) continue;
        const s = looks.get(b.id) ?? { finished: true, inWork: false, ghost: false };
        const own = b.kind === "build" ? Boolean(terminalKey) && Boolean(b.terminal) && keyOf(b.terminal) === terminalKey
          : Boolean(building) && building === v.root && b.legacy;
        const design = designCard(b, v, dzOf.get(b.id) ?? designOfBuilding(b, v, ch, designs, known));
        m.card = { kind: "building", key: selected, title: b.title, root: `${v.name}, ${b.kind === "hall" ? "the hall" : "a build"}`, rows: withDesignRow(buildingRows(b, s), design.text), ownBuild: own, village: villageKey(v.id), design };
        break;
      }
    }

    // the corner: one line per limit there is a reading (or a name) for
    const ws = Array.isArray(woods) ? woods.filter(isObj) : [];
    const housed = new Set(Object.values(assigned).filter(Boolean));
    m.corner = ws.length ? ws.map((w) => cornerLine(w, now) + (housed.has(w) ? "" : ", no wood for it yet")) : ["5-hour: no reading", "Weekly: no reading"];

    m.empty = villages.length === 0;
    m.status = m.empty ? EMPTY_CITY_TEXT
      : m.card ? (m.hoverText[m.card.key] ?? m.card.title)
      : `${villages.length} village${villages.length === 1 ? "" : "s"}, ${bHits.length} building${bHits.length === 1 ? "" : "s"}. Wheel to zoom, drag to move; click a village or a building for its facts.`;
    return m;
  } catch (e) {
    return emptyModel(side, zoom, `The villages could not be worked out: ${String((e && e.message) || e).slice(0, 120)}`);
  }
}

// What one draw shows: the villages whose box meets rect (layer px; the caller adds its margin), the woods' clumps
// that meet it. -> { images, words, hits, villages, rect }
export function cull(m, rect) {
  const meets = (b) => b.x < rect.x + rect.w && b.x + b.w > rect.x && b.y < rect.y + rect.h && b.y + b.h > rect.y;
  const vs = (m && m.villages) || [];
  const on = new Set();
  for (const v of vs) if (meets(v)) on.add(v.vi);
  const images = ((m && m.images) || []).filter((im) => (im.v >= 0 ? on.has(im.v) : meets(im)));
  return {
    images,
    words: ((m && m.words) || []).filter((w) => w.x >= rect.x && w.x <= rect.x + rect.w && w.y >= rect.y && w.y <= rect.y + rect.h),
    hits: ((m && m.hits) || []).filter((h) => on.has(h.vi)),
    villages: vs.filter((v) => on.has(v.vi)),
    rect: { ...rect },
  };
}

// Where the view should centre (layer px) to bring a village or a building into view; the card covers `cover` px on
// the right.
export function focusFor(model, key, cover = 0) {
  const p = model && model.focusOf && model.focusOf[key];
  return p ? { x: p.x + R(cover / 2), y: p.y } : null;
}
