// Story: the demo (command `story.demo`). Six built-in moments of one build, played through the same model as a
// real one, so the owner can watch a house go up with no real build. Pure: moment(i, now) -> {blueprint, state}.

export const DEMO_MS = 4000;

const C = (id, kind, est, path) => ({ id, name: id, kind, est, paths: [path], mark: "planned" });
const COMPONENTS = [
  C("store", "data", 200, "home/mods/story/store.js"),
  C("house", "core", 450, "home/mods/story/house.js"),
  C("director", "core", 300, "home/mods/story/director.js"),
  C("view", "ui", 500, "home/mods/story/main.js"),
  C("hook", "api", 150, "home/mods/story/bin/story-hook.mjs"),
  C("kit", "config", 600, "tools/story-art/"),
  C("tests", "test", 700, "tests/story/"),
  C("guide", "docs", 80, "docs/story/"),
];

const ALL_DONE = Object.fromEntries(COMPONENTS.map((c) => [c.id, "done"]));

// name, marks, measured lines, the act, committed share, last test
export const MOMENTS = [
  { name: "drawing", marks: {}, measured: {}, act: { act: "think" }, share: null, test: null },
  {
    name: "foundation",
    marks: { store: "work" },
    measured: { store: 140 },
    act: { act: "write", tool: "Write", path: "home/mods/story/store.js", component: "store" },
    share: 0,
    test: null,
  },
  {
    name: "ground floor framed",
    marks: { store: "done", house: "work" },
    measured: { store: 210, house: 300 },
    act: { act: "write", tool: "Edit", path: "home/mods/story/house.js", component: "house" },
    share: 0,
    test: null,
  },
  {
    name: "upper floor and rafters",
    marks: { store: "done", house: "done", director: "work", view: "work" },
    measured: { store: 210, house: 470, director: 280, view: 180, tests: 120 },
    act: { act: "write", tool: "Edit", path: "home/mods/story/director.js", component: "director" },
    share: 0,
    test: { ok: false },
  },
  {
    name: "shingles",
    marks: { store: "done", house: "done", director: "done", view: "work", hook: "work", kit: "work", tests: "work", guide: "work" },
    measured: { store: 210, house: 470, director: 310, view: 420, hook: 120, kit: 480, tests: 560, guide: 60 },
    act: { act: "commit", tool: "Bash", path: null, component: null },
    share: 0.5,
    test: { ok: true },
  },
  {
    name: "done",
    marks: ALL_DONE,
    measured: { store: 210, house: 470, director: 310, view: 520, hook: 160, kit: 610, tests: 720, guide: 85 },
    act: { act: "idle" },
    share: 1,
    test: { ok: true },
    clean: true,
  },
];

export function moment(i, now) {
  const m = MOMENTS[Math.max(0, Math.min(MOMENTS.length - 1, i))];
  const blueprint = {
    v: 1,
    title: "Build tab for this setup",
    design: "cottage",
    components: COMPONENTS.map((c) => ({ ...c, paths: [...c.paths], mark: m.marks[c.id] || "planned" })),
  };
  const state = {
    v: 1,
    terminal: "demo",
    at: now,
    since: now,
    act: m.act.act,
    tool: m.act.tool || null,
    path: m.act.path || null,
    component: m.act.component || null,
    counts: { edits: i * 7, reads: i * 11, runs: i * 2, fails: 0 },
    failAt: null,
    subs: 0,
    waiting: false,
    test: m.test ? { ok: m.test.ok, at: now } : null,
    commit: m.act.act === "commit" ? { at: now } : null,
    measured: { ...m.measured },
    measuredAt: now,
    committedShare: m.share,
    clean: m.clean === true ? true : m.share === null ? null : false,
  };
  return { name: m.name, blueprint, state };
}
