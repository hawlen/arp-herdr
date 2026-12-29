// Fixtures for talk.test.mjs and talkview.test.mjs: Next steps records, Story states and agents in the shape of the
// real files (home/data/next-steps/<key>.json written by herdr-next.mjs, data/story/<key>.state.json), with invented
// text only. Also a loader hook (register after stub-ui.mjs) that gives the stub "gpui-base" a Textarea, so the talk
// panel's text box is drawn in the tests as it is in Herdr.

const NOW = 1765540000000;
export const now = NOW;

const agent = (address, status, extra = {}) => ({ address, pane: `p-${address}`, space: "s1", space_name: "orchard", tab: `tab-${address}`, tab_index: 1, tab_name: "1", status, since: NOW - 60000, app: "claude-code", title: "", pane_name: null, seq: 1, pinned: false, focused: false, ...extra });

export const agents = [
  agent("t1", "done", { space_name: "orchard", tab_name: "apples" }), // asks a question with choices (its own brief)
  agent("t2", "working", { space_name: "pear-tool" }), // working: Story state says it edits a file
  agent("t3", "idle", { space_name: "plum" }), // said blocked
  agent("t4", "idle", { space_name: "quince" }), // said done
  agent("t5", "idle", { space_name: "fig" }), // nothing anywhere: idle
  agent("t6", "", { space_name: "lime" }), // nothing, and Herdr reports no status: unknown
  agent("t7", "blocked", { space_name: "cherry" }), // a tool question on its screen
  agent("t8", "idle", { space_name: "date" }), // no Next steps record, its Story state waits on him
  agent("t9", "idle", { space_name: "kiwi" }), // no Next steps record, its Story state runs tests
  agent("t10", "done", { space_name: "melon" }), // the hook's guess with choices, no brief of its own
];

const brief = (kind, title, extra = {}) => ({ kind, title, summary: [], questions: [], replies: [], commands: [], at: NOW - 30000, ...extra });
const rec = (terminal, fields) => ({ v: 1, terminal, session: "00000000-0000-0000-0000-000000000000", turn: "00000000-0000-0000-0000-000000000001", reply: "", parsed: null, pending: null, model: null, at: NOW - 30000, ...fields });

export const nextSteps = {
  t1: rec("t1", {
    agent: brief("answer", "Which crate should the gizmo use?", {
      summary: ["The widget parser is finished", "Two crates fit; they differ in size"],
      questions: [{ question: "Which crate should the gizmo use?", options: [
        { label: "Sprocket", detail: "Small and fast, no async", recommended: true },
        { label: "Flywheel", detail: "Larger, has async", recommended: false },
      ] }],
      replies: ["Use Sprocket and carry on", "Stop here, I will look tomorrow"],
      commands: ["make gizmo"],
    }),
  }),
  t3: rec("t3", { agent: brief("blocked", "The banana service refuses the token") }),
  t4: rec("t4", { agent: brief("done", "The teapot report is written") }),
  t7: rec("t7", { pending: { type: "question", questions: [{ header: "Colour", question: "Which colour for the kettle?", multi: false, options: [{ label: "Red", detail: "Warm", recommended: false }, { label: "Blue", detail: "Cool", recommended: false }] }], at: NOW - 5000 } }),
  t10: rec("t10", { reply: "Pick one: 1. Lemon 2. Lime", parsed: { title: "Pick one", summary: [], questions: [{ question: "Pick one", options: [{ label: "Lemon", detail: "", recommended: false }, { label: "Lime", detail: "", recommended: false }] }], replies: [] } }),
};

const state = (terminal, fields) => ({ v: 1, terminal, at: NOW - 2000, since: NOW - 4000, tool: "Edit", path: null, component: null, counts: {}, subs: 0, waiting: false, test: null, ...fields });
export const states = {
  t2: state("t2", { act: "write", tool: "Edit", path: "home/mods/story/main.js", component: "view" }),
  t8: state("t8", { act: "ask", waiting: true }),
  t9: state("t9", { act: "test", tool: "Bash" }),
};

export const blueprints = {
  t2: { terminal: "t2", components: [{ id: "view" }], base: { root: "/home/someone/Projects/pear-tool" } },
};

export const city = {
  v: 2,
  projects: [],
  world: { cols: 4 },
  villages: [{ id: "v1", root: "/home/someone/Projects/pear-tool", name: "pear-tool", buildings: [
    { id: "hall-1", kind: "hall", terminal: null },
    { id: "b-old", kind: "build", terminal: "t2", lastAt: NOW - 900000 },
    { id: "b-new", kind: "build", terminal: "t2", lastAt: NOW - 1000 },
  ] }],
};

export const input = () => ({ agents, nextSteps, states, blueprints, city, now: NOW });

// ---- loader hook: "gpui-base" with a Textarea -----------------------------------------------------------------------
const STUB = new URL("./stub-ui.mjs", import.meta.url).href;
const BASE = `
  import { element } from ${JSON.stringify(STUB)};
  export const h_flex = () => element("h_flex");
  export const v_flex = () => element("v_flex");
  export const Textarea = { new: (state) => { const e = element("textarea"); e.__st.state = state; return e; } };
  export const TextareaState = { new: (o) => ({ options: o ?? {} }) };`;

export async function resolve(spec, ctx, next) {
  return spec === "gpui-base" ? { url: "talk-stub:gpui-base", shortCircuit: true } : next(spec, ctx);
}
export async function load(url, ctx, next) {
  return url === "talk-stub:gpui-base" ? { format: "module", source: BASE, shortCircuit: true } : next(url, ctx);
}
