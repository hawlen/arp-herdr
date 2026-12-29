// Shared by citymodel.test.mjs and cityview.test.mjs: a full town (36 projects, one per lot, every tier), limit
// readings, and a blueprint for a project.
export const NOW = Date.UTC(2026, 11, 12, 15, 0, 0);
const LINES = [400, 2500, 9000, 30000, 120000];

export function project(r, c, extra = {}) {
  const i = r * 6 + c;
  const lines = LINES[i % 5];
  return {
    id: `/home/u/p/proj-${r}-${c}`, root: `/home/u/p/proj-${r}-${c}`, name: `proj-${r}-${c}`, street: "/home/u/p", lot: { row: r, col: c },
    lines, allLines: lines * 3, files: 40 + i, codeFiles: 20 + i, tier: (i % 5) + 1, tierKnown: true, design: "cottage", family: null, twinOf: null,
    material: "timber", builds: 0, firstBuildAt: null, lastBuildAt: null,
    facts: { sessions: i, activeMs: 3600000 * i, tokensIn: 100 * i, tokensOut: 1000 * i, cost: i * 1.5, models: { "claude-opus-5-5": 10 }, commits: i + 1, added: 10 * i, removed: i, first: NOW - 86400000, last: NOW },
    ...extra,
  };
}

export function fullCity() {
  const projects = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) projects.push(project(r, c));
  return { v: 1, at: NOW, projects };
}

// A blueprint written by terminal `terminal` (its state file is <terminal>.state.json, key = the terminal id).
export function blueprint(root, marks = ["done", "work"], terminal = "t1") {
  return { v: 1, title: "t", terminal, at: NOW - 3 * 86400000, components: marks.map((m, i) => ({ id: `c${i}`, name: `c${i}`, kind: "core", est: 100, paths: [], mark: m })), base: { root, commit: "x", at: NOW } };
}

export const state = (terminal, ageMs) => ({ v: 1, terminal, at: NOW - ageMs, act: "build" });

// The Usage limits panel's shared state: 5-hour 37 % used, weekly 50 %, one model 90 %.
export function limits(now = NOW, { status = "ok" } = {}) {
  const s = now / 1000;
  const windows = [
    { id: "session", short: "5h", long: "5-hour", percent: 37, resetsAt: s + 3600 },
    { id: "weekly_all", short: "wk", long: "Weekly", percent: 50, resetsAt: s + 3 * 86400 },
    { id: "weekly_scoped:Opus", short: "Opus", long: "Weekly · Opus", percent: 90, resetsAt: s + 3 * 86400 },
  ];
  const report = status === "ok" ? { status, observedAt: s - 30, windows } : { status, observedAt: s - 30 };
  return { claude: { report, lastGood: { status: "ok", observedAt: s - 9000, windows }, installed: true } };
}

// ---- version 2 (design section 14): a village per project, its builds round its hall ----------------------------
// The lots builds take, in order (the collector's spiral from the hall's lot 2-2: right, down, left, up ...).
export const SPIRAL = (() => {
  const out = [];
  let r = 2, c = 2, run = 1, d = 0;
  const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const take = () => { if (r >= 0 && r < 6 && c >= 0 && c < 6) out.push([r, c]); };
  take();
  while (out.length < 36) { for (let k = 0; k < 2; k++) { for (let i = 0; i < run; i++) { r += dirs[d][0]; c += dirs[d][1]; take(); } d = (d + 1) % 4; } run++; }
  return out;
})();

// One build of a village: lines added, parts, finished, the terminal that builds it.
export function build(vid, i, extra = {}) {
  const [row, col] = SPIRAL[i + 1];
  const lines = [300, 1200, 5000, 12000, 30000][i % 5];
  return { id: `${vid}#b${i}`, kind: "build", title: `build ${i} of ${vid.split("/").pop()}`, lot: { row, col }, lines, tier: (i % 5) + 1, tierKnown: true, design: "cottage",
    startedAt: NOW - (10 - i) * 86400000, lastAt: NOW - (9 - i) * 86400000, parts: { done: 3, total: 3 }, finished: true, terminal: null, ...extra };
}

// A village at cell (n / 4, n % 4) with a hall and `builds` builds.
export function village(n, builds = 3, extra = {}) {
  const id = `/home/u/p/vil-${n}`;
  const lines = [400, 2500, 9000, 30000, 120000][n % 5];
  return {
    id, root: id, name: `vil-${n}`, street: "/home/u/p", cell: { row: Math.floor(n / 4), col: n % 4 }, lines, allLines: lines * 2, files: 50 + n, codeFiles: 20 + n, tier: (n % 5) + 1, design: "cottage",
    facts: { sessions: n, activeMs: 3600000 * n, tokensIn: 100, tokensOut: 1000, cost: 1.5, models: { "claude-opus-5-5": 10 }, commits: n + 1, added: 10, removed: 1, first: NOW - 86400000 * (50 - n), last: NOW },
    buildings: [
      { id: `${id}#hall`, kind: "hall", title: `vil-${n}`, lot: { row: 2, col: 2 }, lines, tier: (n % 5) + 1, tierKnown: true, design: "cottage", startedAt: NOW - 86400000 * 60, lastAt: NOW, parts: null, finished: true, terminal: null },
      ...Array.from({ length: builds }, (_x, i) => build(id, i)),
    ],
    ...extra,
  };
}

// A whole version 2 city of n villages, each with `builds` builds.
export function world(n, builds = 3) {
  const villages = Array.from({ length: n }, (_x, i) => village(i, builds));
  return { v: 2, at: NOW, projects: villages.map((v) => ({ id: v.id, root: v.root, name: v.name, lot: { row: 0, col: 0 }, builds })), world: { cols: 4 }, villages };
}
