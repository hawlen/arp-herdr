// The City, the data side (pure: no node or Herdr imports, deterministic, never throws on bad input).
// One building per codebase. See docs/builder-view/story-design.md section 11 and plan-v2.md "city".
//
// Shapes in:  usage = { cache, repos, commits } (the three files of home/data/usage/, parsed, possibly garbage)
// Shapes out: the city file { v: 1, at, projects: [...], lots: { [id]: { street, row, col } } } (lots is the registry
// of every lot ever given, also of projects that are gone for now: a lot is for good).

export const TOWN_WIDTH = 6;
export const DEFAULT_DESIGN = "cottage";
export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
export const SESSION_CAP_MS = 8 * 3600000; // as the Usage mod: a resumed session spans days, so a run counts as at most 8 h

// dominant extension -> material (anything else: plaster)
export const MATERIALS = Object.freeze({
  py: "stone",
  js: "timber", mjs: "timber", cjs: "timber", jsx: "timber", ts: "timber", tsx: "timber", mts: "timber", cts: "timber",
  rs: "brick",
});
export const DEFAULT_MATERIAL = "plaster";

// What counts as the project's own source code (a building's size follows it). Change the two lists here.
// Version of the counting rule: a city file written by another version is recounted once.
export const COUNTING = 2;
export const CODE_EXTENSIONS = Object.freeze(("js mjs cjs jsx ts tsx py rs go java kt swift c h cc cpp hpp cs rb php lua sh bash zsh fish nix sql html css scss vue svelte mq4 mq5 mqh pine r jl ex exs dart zig").split(" "));
export const SKIPPED_SEGMENTS = Object.freeze(("node_modules vendor vendored third_party dist build out target .venv venv __pycache__ sources data fixtures kit .stage").split(" "));
const CODE_EXT_SET = new Set(CODE_EXTENSIONS), SKIP_SET = new Set(SKIPPED_SEGMENTS);

// Pure: is this repo-relative path source code that the project wrote itself?
export function isCode(file) {
  if (typeof file !== "string" || file === "") return false;
  const parts = file.split("/").filter(Boolean);
  if (!parts.length || parts.some((s) => SKIP_SET.has(s))) return false;
  const name = parts[parts.length - 1].toLowerCase();
  if (name.endsWith(".d.ts") || name.endsWith(".min.js") || name.endsWith(".min.css")) return false;
  const i = name.lastIndexOf(".");
  return i > 0 && CODE_EXT_SET.has(name.slice(i + 1));
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === "string" && v !== "" ? v : null);
const normRoot = (p) => { const s = str(p); return s === null ? null : s.length > 1 ? s.replace(/\/+$/, "") || "/" : s; };
const dirname = (p) => { const i = p.lastIndexOf("/"); return i <= 0 ? (i === 0 && p.length > 1 ? "/" : "") : p.slice(0, i); };
const basename = (p) => { const i = p.lastIndexOf("/"); return i >= 0 && i < p.length - 1 ? p.slice(i + 1) : p; };
const inside = (inner, outer) => inner !== outer && (outer === "/" ? inner.startsWith("/") : inner.startsWith(outer + "/"));
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// first activity ascending, unknown last; then name; then id
const byOrder = (a, b) => {
  const fa = num(a.first), fb = num(b.first);
  if (fa !== fb) { if (fa === null) return 1; if (fb === null) return -1; return fa - fb; }
  return cmp(a.name, b.name) || cmp(a.id, b.id);
};

// ---------- tiers ----------
export const TIER_LIMITS = [1000, 4000, 16000, 64000];
export function tierInfo(lines) {
  const n = num(lines);
  if (n === null || n < 0) return { tier: 1, known: false };
  let tier = 1;
  for (const lim of TIER_LIMITS) if (n >= lim) tier += 1;
  return { tier, known: true };
}
export const tierOf = (lines) => tierInfo(lines).tier;

// ---------- lots ----------
// The project a root lies inside of, outermost first: the street of a nested project is the outer one's.
function streetOf(root, roots) {
  let outer = root;
  for (const r of roots) if (inside(root, r) && r.length < outer.length) outer = r;
  return dirname(outer);
}

// prev: [{id, street, lot: {row, col}}] (every lot ever given); projects: [{id, root, name?, first?}].
// -> [{id, street, lot: {row, col}}] for exactly the given projects, sorted by id. Same input, same output,
// whatever the order of `projects`.
export function placeProjects(prev, projects) {
  const registry = new Map();
  const occupied = new Set();
  const streetRows = new Map();
  let maxRow = -1;
  for (const e of Array.isArray(prev) ? prev : []) {
    if (!isObj(e) || !isObj(e.lot)) continue;
    const id = str(e.id), row = e.lot.row, col = e.lot.col;
    if (id === null || !Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) continue;
    const street = typeof e.street === "string" ? e.street : "";
    if (!registry.has(id)) registry.set(id, { street, row, col });
    occupied.add(`${row},${col}`);
    if (!streetRows.has(street)) streetRows.set(street, new Set());
    streetRows.get(street).add(row);
    if (row > maxRow) maxRow = row;
  }
  const list = [];
  const seen = new Set();
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!isObj(p)) continue;
    const id = str(p.id), root = normRoot(p.root ?? p.id);
    if (id === null || root === null || seen.has(id)) continue;
    seen.add(id);
    list.push({ id, root, name: str(p.name) ?? basename(root), first: p.first });
  }
  const roots = list.map((p) => p.root);
  const fresh = new Map(); // street -> [project]
  for (const p of list) {
    if (registry.has(p.id)) continue;
    const street = streetOf(p.root, roots);
    if (!fresh.has(street)) fresh.set(street, []);
    fresh.get(street).push(p);
  }
  const streets = [...fresh.entries()].map(([street, ps]) => ({ street, ps: ps.sort(byOrder) }));
  streets.sort((a, b) => byOrder(a.ps[0], b.ps[0]) || cmp(a.street, b.street));
  for (const { street, ps } of streets) {
    for (const p of ps) {
      let spot = null;
      for (const row of [...(streetRows.get(street) ?? [])].sort((a, b) => a - b)) {
        for (let col = 0; col < TOWN_WIDTH && !spot; col++) if (!occupied.has(`${row},${col}`)) spot = { row, col };
        if (spot) break;
      }
      if (!spot) { maxRow += 1; spot = { row: maxRow, col: 0 }; }
      if (!streetRows.has(street)) streetRows.set(street, new Set());
      streetRows.get(street).add(spot.row);
      occupied.add(`${spot.row},${spot.col}`);
      registry.set(p.id, { street, ...spot });
    }
  }
  const out = [];
  for (const p of list) {
    const r = registry.get(p.id);
    out.push({ id: p.id, street: r.street, lot: { row: r.row, col: r.col } });
  }
  return out.sort((a, b) => cmp(a.id, b.id));
}

// ---------- builds and villages (section 14) ----------
export const WORLD_COLS = 4;
export const BUILD_TIER_LIMITS = [500, 2000, 8000, 20000];
export const MAX_BUILDINGS = TOWN_WIDTH * TOWN_WIDTH - 1; // the hall takes one lot of the 36
export const HALL_LOT = Object.freeze({ row: 2, col: 2 }); // nearest the centre of the 6 by 6 plan

// Size of a build by the lines it added: hut, cottage, two-storey house, large house with a wing, hall with a tower.
// Like tierInfo: unknown or negative lines -> tier 1 with known: false.
export function buildTier(lines) {
  const n = num(lines);
  if (n === null || n < 0) return { tier: 1, known: false };
  let tier = 1;
  for (const lim of BUILD_TIER_LIMITS) if (n >= lim) tier += 1;
  return { tier, known: true };
}
export const buildTierOf = (lines) => buildTier(lines).tier;

// The fixed outward spiral over the plan, starting at the hall's lot: right, down, left, up with runs 1,1,2,2,3,3...
// Points outside the plan are passed over. 36 lots in all.
export const SPIRAL = (() => {
  const out = [];
  let r = HALL_LOT.row, c = HALL_LOT.col, run = 1, d = 0;
  const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const take = () => { if (r >= 0 && r < TOWN_WIDTH && c >= 0 && c < TOWN_WIDTH) out.push({ row: r, col: c }); };
  take();
  for (let guard = 0; out.length < TOWN_WIDTH * TOWN_WIDTH && guard < 200; guard++) {
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < run; i++) { r += dirs[d][0]; c += dirs[d][1]; take(); }
      d = (d + 1) % 4;
    }
    run += 1;
  }
  return Object.freeze(out.map((l) => Object.freeze(l)));
})();

const validLot = (l) => isObj(l) && Number.isInteger(l.row) && Number.isInteger(l.col) && l.row >= 0 && l.row < TOWN_WIDTH && l.col >= 0 && l.col < TOWN_WIDTH;
// started ascending (unknown last), then title, then id
const byStart = (a, b) => {
  const sa = num(a.startedAt), sb = num(b.startedAt);
  if (sa !== sb) { if (sa === null) return 1; if (sb === null) return -1; return sa - sb; }
  return cmp(String(a.title ?? ""), String(b.title ?? "")) || cmp(a.id, b.id);
};

// prevVillage: the village as stored last time ({buildings: [{id, lot}]}) or null; hall: the hall building (any object);
// builds: [{id, title, startedAt, finished, ...}]. -> { buildings: [hall with lot (2,2), build ... each with lot], more }.
// The hall takes the lot nearest the centre, builds the following lots of SPIRAL in order of startedAt then title.
// A building that had a lot keeps it. Past 35 builds the oldest finished builds (then the oldest unfinished) are left
// out and counted in `more`. Same input, same output, whatever the order of `builds`.
export function placeBuildings(prevVillage, hall, builds) {
  const hallOnly = () => ({ ...(isObj(hall) ? hall : {}), kind: "hall", lot: { row: HALL_LOT.row, col: HALL_LOT.col } });
  try {
    const kept = new Map();
    for (const b of isObj(prevVillage) && Array.isArray(prevVillage.buildings) ? prevVillage.buildings : []) {
      if (!isObj(b) || str(b.id) === null || !validLot(b.lot) || b.kind === "hall") continue;
      if (b.lot.row === HALL_LOT.row && b.lot.col === HALL_LOT.col) continue;
      if (!kept.has(b.id)) kept.set(b.id, { row: b.lot.row, col: b.lot.col });
    }
    const seen = new Set();
    let list = [];
    for (const b of Array.isArray(builds) ? builds : []) {
      if (!isObj(b) || str(b.id) === null || seen.has(b.id)) continue;
      seen.add(b.id);
      list.push(b);
    }
    list.sort(byStart);
    let more = 0;
    if (list.length > MAX_BUILDINGS) {
      const drop = list.length - MAX_BUILDINGS;
      const order = [...list.filter((b) => b.finished === true), ...list.filter((b) => b.finished !== true)]; // each already oldest first
      const gone = new Set(order.slice(0, drop).map((b) => b.id));
      list = list.filter((b) => !gone.has(b.id));
      more = drop;
    }
    const taken = new Set([`${HALL_LOT.row},${HALL_LOT.col}`]);
    const lotOf = new Map();
    for (const b of list) { // keepers first, in order, so two claims on one lot are settled the same way every time
      const l = kept.get(b.id);
      if (l && !taken.has(`${l.row},${l.col}`)) { taken.add(`${l.row},${l.col}`); lotOf.set(b.id, l); }
    }
    let i = 1;
    for (const b of list) {
      if (lotOf.has(b.id)) continue;
      while (i < SPIRAL.length && taken.has(`${SPIRAL[i].row},${SPIRAL[i].col}`)) i++;
      const l = SPIRAL[i] ?? SPIRAL[SPIRAL.length - 1];
      taken.add(`${l.row},${l.col}`); lotOf.set(b.id, { row: l.row, col: l.col });
    }
    return { buildings: [hallOnly(), ...list.map((b) => ({ ...b, lot: lotOf.get(b.id) }))], more };
  } catch { return { buildings: [hallOnly()], more: 0 }; }
}

// prev: [{id, cell: {row, col}}] (every cell ever given); villages: [{id, name?, first?}] -> [{id, cell}] for exactly the
// given villages, sorted by id. A cell is fixed for good; a new village takes the next free cell in row-major order
// (`cols` to a row), new ones in order of first activity then name.
export function placeVillages(prev, villages, cols = WORLD_COLS) {
  try {
    const w = Number.isInteger(cols) && cols > 0 ? cols : WORLD_COLS;
    const registry = new Map();
    const occupied = new Set();
    for (const e of Array.isArray(prev) ? prev : []) {
      if (!isObj(e) || !isObj(e.cell)) continue;
      const id = str(e.id), { row, col } = e.cell;
      if (id === null || !Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0 || registry.has(id) || occupied.has(`${row},${col}`)) continue;
      registry.set(id, { row, col });
      occupied.add(`${row},${col}`);
    }
    const list = [];
    const seen = new Set();
    for (const v of Array.isArray(villages) ? villages : []) {
      if (!isObj(v)) continue;
      const id = str(v.id);
      if (id === null || seen.has(id)) continue;
      seen.add(id);
      list.push({ id, name: str(v.name) ?? basename(id), first: v.first });
    }
    let n = 0;
    for (const v of list.filter((x) => !registry.has(x.id)).sort(byOrder)) {
      while (occupied.has(`${Math.floor(n / w)},${n % w}`)) n++;
      const cell = { row: Math.floor(n / w), col: n % w };
      occupied.add(`${cell.row},${cell.col}`); registry.set(v.id, cell);
    }
    return list.map((v) => ({ id: v.id, cell: { ...registry.get(v.id) } })).sort((a, b) => cmp(a.id, b.id));
  } catch { return []; }
}

// The builds record's entries, cleaned: [{id, root, title, design, base, startedAt, lastAt, terminal, est, measured, parts, finished}]
function cleanBuilds(builds) {
  const out = new Map();
  for (const b of Array.isArray(builds) ? builds : []) {
    if (!isObj(b)) continue;
    const id = str(b.id), root = normRoot(b.root);
    if (id === null || root === null) continue;
    const parts = isObj(b.parts) && num(b.parts.done) !== null && num(b.parts.total) !== null ? { done: b.parts.done, total: b.parts.total } : null;
    const clean = {
      id, root, title: str(b.title) ?? "", design: str(b.design), base: isObj(b.base) ? { commit: str(b.base.commit), at: num(b.base.at) } : null,
      startedAt: num(b.startedAt), lastAt: num(b.lastAt), terminal: str(b.terminal), est: num(b.est), measured: num(b.measured), parts, finished: b.finished === true,
    };
    const old = out.get(id);
    if (!old || (clean.lastAt ?? -1) > (old.lastAt ?? -1)) out.set(id, clean);
  }
  return [...out.values()];
}

// ---------- families, materials, designs ----------
export function materialOf(ext) {
  const e = typeof ext === "string" ? ext.replace(/^\./, "").toLowerCase() : "";
  return Object.prototype.hasOwnProperty.call(MATERIALS, e) ? MATERIALS[e] : DEFAULT_MATERIAL;
}

// projects: [{id, root, firstCommit?, first?, ext?}] -> { [id]: { family, twinOf, material } }
export function families(projects) {
  const list = [];
  const seen = new Set();
  for (const p of Array.isArray(projects) ? projects : []) {
    if (!isObj(p)) continue;
    const id = str(p.id), root = normRoot(p.root ?? p.id);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    list.push({ id, root, name: root ? basename(root) : id, first: p.first, firstCommit: str(p.firstCommit), ext: p.ext });
  }
  const parent = new Map(list.map((p) => [p.id, p.id]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const join = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb); };
  const byCommit = new Map();
  for (const p of list) {
    if (p.firstCommit === null) continue;
    if (!byCommit.has(p.firstCommit)) byCommit.set(p.firstCommit, []);
    byCommit.get(p.firstCommit).push(p);
  }
  const twinOf = new Map();
  for (const group of byCommit.values()) {
    if (group.length < 2) continue;
    group.sort(byOrder);
    for (const p of group) { join(group[0].id, p.id); if (p !== group[0]) twinOf.set(p.id, group[0].id); }
  }
  for (const p of list) {
    if (p.root === null) continue;
    for (const q of list) if (q !== p && q.root !== null && inside(p.root, q.root)) join(p.id, q.id);
  }
  const members = new Map();
  for (const p of list) { const r = find(p.id); if (!members.has(r)) members.set(r, []); members.get(r).push(p); }
  const familyName = new Map();
  for (const ms of members.values()) { ms.sort(byOrder); for (const p of ms) familyName.set(p.id, ms[0].id); }
  const out = {};
  for (const p of list) out[p.id] = { family: familyName.get(p.id), twinOf: twinOf.get(p.id) ?? null, material: materialOf(p.ext) };
  return out;
}

// chosen: the design named in the project's latest blueprint (or null); family: the design of its family (or null)
export function designOf(project, chosen, family) {
  return str(chosen) ?? str(family) ?? DEFAULT_DESIGN;
}

// ---------- the owner's design choices (data/story/designs.json) ----------
// {v: 1, projects: {<root>: "<design>"}, builds: {<build id>: "<design>"}}. Anything else (missing, corrupt, wrong
// types) is no choice at all; a bad entry is dropped, the good ones kept.
export function designChoices(raw) {
  const out = { v: 1, projects: {}, builds: {} };
  let o = raw;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = null; } }
  if (!isObj(o)) return out;
  for (const k of ["projects", "builds"]) {
    if (!isObj(o[k])) continue;
    for (const [id, name] of Object.entries(o[k])) {
      const key = k === "projects" ? normRoot(id) : str(id);
      if (key !== null && str(name) !== null) out[k][key] = name;
    }
  }
  return out;
}

// The rule (design section 11: designs are chosen, size is fixed by the code).
//   a build: the owner's choice for it, else the design named when its blueprint was declared, else the owner's
//            choice for its project, else its family's design, else the cottage;
//   a hall:  the owner's choice for its project, else its family's design, else the cottage.
// known: the names that can be drawn (an array or Set), or null for "any name". An unknown name falls back to the
// cottage and is reported in `missing`. -> { design, from: "build" | "blueprint" | "project" | "family" | "default", missing }
export function resolveDesign(kind, { own = null, declared = null, project = null, family = null } = {}, known = null) {
  const steps = kind === "build"
    ? [[own, "build"], [declared, "blueprint"], [project, "project"], [family, "family"]]
    : [[project, "project"], [family, "family"]];
  let name = DEFAULT_DESIGN, from = "default";
  for (const [n, f] of steps) if (str(n) !== null) { name = n; from = f; break; }
  const has = known === null || known === undefined ? true
    : name === DEFAULT_DESIGN || (known instanceof Set ? known.has(name) : Array.isArray(known) && known.includes(name));
  return has ? { design: name, from, missing: null } : { design: DEFAULT_DESIGN, from, missing: name };
}

// ---------- facts from the usage records ----------
const SHA = /^[0-9a-f]{40}$/;
// Sessions whose folder maps to `root`. A record is counted once per (harness, id) (forks copy records).
export function sessionsOf(root, usage) {
  try {
    const target = normRoot(root);
    const files = isObj(usage?.cache?.files) ? usage.cache.files : {};
    const repos = isObj(usage?.repos) ? usage.repos : {};
    const out = [];
    const seen = new Set();
    for (const f of Object.keys(files).sort()) {
      const rs = files[f]?.r;
      if (!Array.isArray(rs)) continue;
      for (const r of rs) {
        if (!isObj(r) || typeof r.cwd !== "string") continue;
        if (normRoot(repos[r.cwd]) !== target) continue;
        const key = `${r.h}|${r.id}`;
        if (r.id != null && seen.has(key)) continue;
        seen.add(key);
        out.push(r);
      }
    }
    return out;
  } catch { return []; }
}

// {sessions, activeMs, tokensIn, tokensOut, cost, models, commits, added, removed, first, last}; null = cannot be worked out.
// sessions: top-level runs (a sub-agent is part of its run); activeMs: the union of the runs' spans, each at most 8 h;
// tokens, cost, commits: top-level runs and sub-agents together; added/removed: the commits of the runs' logs whose
// full hash is in commits.json.
export function factsFor(root, usage) {
  const blank = { sessions: null, activeMs: null, tokensIn: null, tokensOut: null, cost: null, models: null, commits: null, added: null, removed: null, first: null, last: null };
  try {
    const rs = sessionsOf(root, usage);
    if (!rs.length) return blank;
    const sumOf = (pick) => { let n = null; for (const r of rs) { const v = num(pick(r)); if (v !== null) n = (n ?? 0) + v; } return n; };
    const top = rs.filter((r) => r.sub !== true);
    const spans = [];
    let first = null, last = null;
    for (const r of rs) {
      const s = num(r.start), e = num(r.end);
      if (s !== null) first = first === null ? s : Math.min(first, s);
      if (e !== null) last = last === null ? e : Math.max(last, e);
    }
    for (const r of top) {
      const s = num(r.start), e = num(r.end);
      if (s !== null && e !== null && e >= s) spans.push([s, Math.min(e, s + SESSION_CAP_MS)]);
    }
    spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let active = spans.length ? 0 : null, curS = null, curE = null;
    for (const [s, e] of spans) {
      if (curE === null || s > curE) { if (curE !== null) active += curE - curS; curS = s; curE = e; } else if (e > curE) curE = e;
    }
    if (curE !== null) active += curE - curS;
    const models = {};
    let anyModel = false;
    for (const r of rs) {
      if (!isObj(r.models)) continue;
      for (const [m, t] of Object.entries(r.models)) { const v = num(t); if (v !== null) { models[m] = (models[m] ?? 0) + v; anyModel = true; } }
    }
    const commits = sumOf((r) => r.commits);
    const counts = isObj(usage?.commits?.counts) ? usage.commits.counts : {};
    const shas = new Set();
    for (const r of rs) for (const c of Array.isArray(r.commitLog) ? r.commitLog : []) if (isObj(c) && typeof c.sha === "string" && SHA.test(c.sha)) shas.add(c.sha);
    let added = null, removed = null;
    for (const sha of shas) {
      const c = counts[sha];
      if (Array.isArray(c) && num(c[0]) !== null && num(c[1]) !== null) { added = (added ?? 0) + c[0]; removed = (removed ?? 0) + c[1]; }
    }
    if (added === null && commits === 0) { added = 0; removed = 0; }
    return {
      sessions: top.length, activeMs: active, tokensIn: sumOf((r) => r.tin), tokensOut: sumOf((r) => r.tout),
      cost: sumOf((r) => r.cost), models: anyModel ? models : null, commits, added, removed, first, last,
    };
  } catch { return blank; }
}

// ---------- the whole city ----------
// inputs: { roots: [path], git: { [root]: {head, firstCommit, files, ext, lines} | null }, usage, blueprints: [{root, design, at, baseAt}],
//          builds, choices (data/story/designs.json, parsed or its text), designs (the names that can be drawn; absent: any) }
// A village's hall and builds carry `design` (resolveDesign), `designFrom`, `designMissing` when the named design cannot
// be drawn, a build its `declaredDesign`; a village its `familyDesign`: the view applies a new choice at once with these.
export function buildCity(prev, inputs, now) {
  const inp = isObj(inputs) ? inputs : {};
  const prevProjects = isObj(prev) && Array.isArray(prev.projects) ? prev.projects.filter(isObj) : [];
  const registry = [];
  const prevLots = isObj(prev) && isObj(prev.lots) ? prev.lots : {};
  for (const [id, l] of Object.entries(prevLots)) if (isObj(l)) registry.push({ id, street: l.street, lot: { row: l.row, col: l.col } });
  for (const p of prevProjects) if (isObj(p.lot) && !(String(p.id) in prevLots)) registry.push({ id: p.id, street: p.street, lot: p.lot });

  const roots = [...new Set((Array.isArray(inp.roots) ? inp.roots : []).map(normRoot).filter((r) => r !== null))].sort();
  const gitOf = (r) => (isObj(inp.git) && isObj(inp.git[r]) ? inp.git[r] : {});
  const bps = (Array.isArray(inp.blueprints) ? inp.blueprints : []).filter((b) => isObj(b) && normRoot(b.root) !== null);

  const base = roots.map((root) => {
    const g = gitOf(root);
    const facts = factsFor(root, inp.usage);
    const mine = bps.filter((b) => normRoot(b.root) === root);
    const stamp = (b) => num(b.baseAt) ?? num(b.at);
    const stamps = mine.map(stamp).filter((x) => x !== null);
    const ends = mine.map((b) => num(b.at)).filter((x) => x !== null);
    const latest = [...mine].sort((a, b) => (num(b.at) ?? -1) - (num(a.at) ?? -1) || cmp(String(a.design), String(b.design)))[0];
    const firstBuildAt = stamps.length ? Math.min(...stamps) : null;
    const first = [facts.first, firstBuildAt].filter((x) => x !== null).sort((a, b) => a - b)[0] ?? null;
    return {
      id: root, root, name: basename(root), first, facts, g, chosen: latest ? str(latest.design) : null,
      builds: mine.length, firstBuildAt, lastBuildAt: ends.length ? Math.max(...ends) : stamps.length ? Math.max(...stamps) : null,
    };
  });
  const fam = families(base.map((p) => ({ id: p.id, root: p.root, first: p.first, firstCommit: p.g.firstCommit, ext: p.g.ext })));
  const placed = new Map(placeProjects(registry, base.map((p) => ({ id: p.id, root: p.root, first: p.first }))).map((p) => [p.id, p]));
  // a family's design: the one chosen by its earliest member that chose
  const familyDesign = new Map();
  for (const p of [...base].sort(byOrder)) if (p.chosen && !familyDesign.has(fam[p.id].family)) familyDesign.set(fam[p.id].family, p.chosen);

  const projects = base.map((p) => {
    const f = fam[p.id], place = placed.get(p.id), g = p.g;
    const lines = num(g.lines), t = tierInfo(lines);
    return {
      id: p.id, root: p.root, name: p.name, street: place.street, lot: place.lot,
      lines, allLines: num(g.allLines), codeFiles: num(g.codeFiles), files: num(g.files), tier: t.tier, tierKnown: t.known,
      design: designOf(p, p.chosen, familyDesign.get(f.family) ?? null),
      family: f.family, twinOf: f.twinOf, material: f.material,
      firstCommit: str(g.firstCommit), head: str(g.head), ext: str(g.ext),
      builds: p.builds, firstBuildAt: p.firstBuildAt, lastBuildAt: p.lastBuildAt, facts: p.facts,
    };
  }).sort((a, b) => a.lot.row - b.lot.row || a.lot.col - b.lot.col || cmp(a.id, b.id));

  const lots = {};
  for (const e of registry) lots[e.id] = { street: e.street, row: e.lot.row, col: e.lot.col };
  for (const p of projects) lots[p.id] = { street: p.street, row: p.lot.row, col: p.lot.col };

  // ---- version 2: a village per project; `projects` and `lots` stay as they were ----
  const prevVillages = isObj(prev) && Array.isArray(prev.villages) ? prev.villages.filter(isObj) : [];
  const prevCells = isObj(prev) && isObj(prev.cells) ? prev.cells : {}; // registry of every cell ever given, as `lots` is for lots
  const cellReg = [];
  for (const [id, c] of Object.entries(prevCells)) if (isObj(c)) cellReg.push({ id, cell: { row: c.row, col: c.col } });
  for (const v of prevVillages) if (isObj(v.cell) && !(String(v.id) in prevCells)) cellReg.push({ id: v.id, cell: v.cell });
  const cells = new Map(placeVillages(cellReg, base.map((p) => ({ id: p.id, name: p.name, first: p.first })), WORLD_COLS).map((c) => [c.id, c.cell]));
  const allBuilds = cleanBuilds(inp.builds);
  const choices = designChoices(inp.choices);
  const known = Array.isArray(inp.designs) ? new Set(inp.designs.filter((n) => str(n) !== null)) : null;
  const prevVillageOf = new Map(prevVillages.map((v) => [v.id, v]));
  const villages = projects.map((p) => {
    const family = familyDesign.get(fam[p.id].family) ?? null;
    const projectChoice = choices.projects[p.root] ?? null;
    const hd = resolveDesign("hall", { project: projectChoice, family }, known);
    const hall = {
      id: `${p.id}#hall`, kind: "hall", title: p.name, lines: p.lines, tier: p.tier, tierKnown: p.tierKnown, design: hd.design, designFrom: hd.from,
      ...(hd.missing ? { designMissing: hd.missing } : {}),
      startedAt: p.facts.first ?? null, lastAt: p.facts.last ?? null, parts: null, finished: true, terminal: null,
    };
    const mine = allBuilds.filter((b) => b.root === p.root).map((b) => {
      const t = buildTier(b.measured);
      const bd = resolveDesign("build", { own: choices.builds[b.id] ?? null, declared: b.design, project: projectChoice, family }, known);
      return {
        id: b.id, kind: "build", title: b.title, lines: b.measured, tier: t.tier, tierKnown: t.known, design: bd.design, designFrom: bd.from,
        ...(bd.missing ? { designMissing: bd.missing } : {}), declaredDesign: b.design,
        startedAt: b.startedAt, lastAt: b.lastAt, parts: b.parts, finished: b.finished, terminal: b.terminal,
      };
    });
    const placedB = placeBuildings(prevVillageOf.get(p.id), hall, mine);
    return {
      id: p.id, root: p.root, name: p.name, street: p.street, cell: cells.get(p.id),
      lines: p.lines, allLines: p.allLines, files: p.files, codeFiles: p.codeFiles, tier: p.tier, design: hd.design, familyDesign: family, facts: p.facts,
      more: placedB.more, buildings: placedB.buildings,
    };
  }).sort((a, b) => a.cell.row - b.cell.row || a.cell.col - b.cell.col || cmp(a.id, b.id));
  const cellsOut = {};
  for (const e of cellReg) cellsOut[e.id] = { row: e.cell.row, col: e.cell.col };
  for (const v of villages) cellsOut[v.id] = { row: v.cell.row, col: v.cell.col };
  return { v: 2, counting: COUNTING, at: num(now) ?? 0, projects, lots, world: { cols: WORLD_COLS }, villages, cells: cellsOut };
}
