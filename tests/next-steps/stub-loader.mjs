// Stand-ins for Herdr's UI modules, so a mod's main.js loads in node. An element takes any method and gives itself
// back, as the real ones do, and it keeps four things so a test can see what a draw made and press what it drew:
//   .when(condition, build)  runs `build` when the condition holds, so what is drawn under a condition is run too;
//   .id(x) + .on_click(fn)   globalThis.__stub.clicks[x] = fn: a test "clicks" a drawn button by its id;
//   .child(x) / .children()  globalThis.__stub.kids: everything that was put into some element;
//   .id(x) + .tooltip(text)  globalThis.__stub.tips[x] = text: what a hover over that element shows.
// A test that needs a clean slate sets __stub.clicks = {} and __stub.kids = [] before it draws.
const chain = () => {
  const st = { id: null, click: null };
  const S = () => (globalThis.__stub ??= { execs: [] });
  const bind = () => {
    if (st.id != null && st.click) (S().clicks ??= {})[st.id] = st.click;
    if (st.id != null && st.tip != null) (S().tips ??= {})[st.id] = st.tip;
  };
  const self = new Proxy(function () {}, {
    get: (_t, k) => {
      if (k === "then") return undefined;
      if (k === Symbol.toPrimitive) return () => "el";
      // A method of this element. Called: the element itself comes back. Read as a value: like any other stand-in.
      return new Proxy(function () {}, {
        apply: (_m, _this, args) => {
          if (k === "id") { st.id = args[0]; bind(); }
          else if (k === "on_click") { st.click = args[0]; bind(); }
          else if (k === "tooltip") { st.tip = args[0]; bind(); }
          else if (k === "child") (S().kids ??= []).push(args[0]);
          else if (k === "children") (S().kids ??= []).push(...(Array.isArray(args[0]) ? args[0] : []));
          else if (k === "when" && args[0] && typeof args[1] === "function") args[1](self);
          return self;
        },
        get: (_m, k2) => chain()[k2],
        construct: () => chain(),
      });
    },
    apply: () => chain(),
    construct: () => chain(),
  });
  return self;
};
const SRC = { "gpui-kit": ["View", "div", "svg", "image"], "gpui-base": ["h_flex", "v_flex", "TextareaState", "Textarea", "TextView", "ScrollHandle", "InputState", "Input"],
  herdr: ["agents", "terminals", "focused", "theme", "settings", "run", "exec", "home", "appHome", "readTextFile", "watchFolder", "checking", "window", "shared", "setShared", "layout", "layoutOptions", "nextCommand", "panes", "spaces", "props"] };
export async function resolve(spec, ctx, next) { return SRC[spec] ? { url: `stub:${spec}`, shortCircuit: true } : next(spec, ctx); }
export async function load(url, ctx, next) {
  if (!url.startsWith("stub:")) return next(url, ctx);
  const names = SRC[url.slice(5)];
  const body = `const chain = ${chain.toString()};\nglobalThis.__stub ??= { execs: [] };\n` + names.map((n) =>
    n === "View" ? "export class View {}" :
    n === "agents" ? "export const agents = () => { globalThis.__stub.agentsCalls = (globalThis.__stub.agentsCalls ?? 0) + 1; return globalThis.__stub.agents ?? []; };" :
    n === "terminals" ? "export const terminals = () => { globalThis.__stub.terminalsCalls = (globalThis.__stub.terminalsCalls ?? 0) + 1; return globalThis.__stub.terminals ?? []; };" :
    n === "appHome" ? 'export const appHome = () => "/tmp/stub-home";' :
    n === "exec" ? "export const exec = (...a) => { globalThis.__stub.execs.push(a); return Promise.resolve(globalThis.__stub.execResult?.(...a) ?? { code: 0, stdout: '' }); };" :
    n === "shared" ? "export const shared = (k) => { const s = globalThis.__stub; (s.sharedCalls ??= {})[k] = (s.sharedCalls[k] ?? 0) + 1; return s.shared?.[k] ?? null; };" :
    n === "setShared" ? "export const setShared = (k, v) => { (globalThis.__stub.shared ??= {})[k] = v; return null; };" :
    n === "run" ? "export const run = (...a) => { (globalThis.__stub.runs ??= []).push(a); return chain(); };" :
    // A test may set __stub.layoutTree / __stub.windowState; unset, they are the stand-ins they always were.
    n === "layout" ? "const L = chain(); export const layout = (...a) => globalThis.__stub.layoutTree ?? L(...a);" :
    n === "window" ? "const W = chain(); export const window = (...a) => globalThis.__stub.windowState ?? W(...a);" :
    // __stub.focus / __stub.spacesList: what focused() and spaces() give, when a test sets them.
    n === "focused" ? "const F = chain(); export const focused = (...a) => globalThis.__stub.focus ?? F(...a);" :
    n === "spaces" ? "const Sp = chain(); export const spaces = (...a) => globalThis.__stub.spacesList ?? Sp(...a);" :
    // __stub.watch / __stub.readFile: what watchFolder() and readTextFile() give, when a test sets them.
    n === "watchFolder" ? "const Wf = chain(); export const watchFolder = (...a) => globalThis.__stub.watch ? globalThis.__stub.watch(...a) : Wf(...a);" :
    n === "readTextFile" ? "const Rf = chain(); export const readTextFile = (...a) => globalThis.__stub.readFile ? globalThis.__stub.readFile(...a) : Rf(...a);" :
    n === "panes" ? "export const panes = () => globalThis.__stub.panes ?? [];" :
    n === "theme" ? "export const theme = () => ({});" :
    `export const ${n} = chain();`).join("\n");
  return { format: "module", source: body, shortCircuit: true };
}
