// Copy of tests/next-steps/stub-loader.mjs for plan-review: the names this mod imports, and counters for what a draw must not call.
// Stand-ins for Herdr's UI modules, so a mod's main.js loads in node. An element takes any method and gives itself
// back, as the real ones do, and it keeps four things so a test can see what a draw made and press what it drew:
//   .when(condition, build)  runs `build` when the condition holds, so what is drawn under a condition is run too;
//   .id(x) + .on_click(fn)   globalThis.__stub.clicks[x] = fn: a test "clicks" a drawn button by its id;
//   .child(x) / .children()  globalThis.__stub.kids: everything that was put into some element.
// A test that needs a clean slate sets __stub.clicks = {} and __stub.kids = [] before it draws.
const chain = () => {
  const st = { id: null, click: null };
  const S = () => (globalThis.__stub ??= { execs: [] });
  const bind = () => { if (st.id != null && st.click) (S().clicks ??= {})[st.id] = st.click; };
  const self = new Proxy(function () {}, {
    get: (_t, k) => {
      if (k === "then") return undefined;
      if (k === Symbol.toPrimitive) return () => "el";
      // A method of this element. Called: the element itself comes back. Read as a value: like any other stand-in.
      return new Proxy(function () {}, {
        apply: (_m, _this, args) => {
          if (k === "id") { st.id = args[0]; bind(); }
          else if (k === "on_click") { st.click = args[0]; bind(); }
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
const SRC = { "gpui-kit": ["View", "div", "svg", "image"], "gpui-base": ["h_flex", "v_flex", "TextareaState", "Textarea", "Popover", "TextView"],
  herdr: ["props", "theme", "settings", "appHome", "readTextFile", "writeTextFile", "exec", "notify", "watchFolder", "nextCommand", "run", "setShared", "openOverlay", "closeOverlay", "focused", "panes", "agents", "shared", "layout", "spaces", "home", "terminals"] };
export async function resolve(spec, ctx, next) { return SRC[spec] ? { url: `stub:${spec}`, shortCircuit: true } : next(spec, ctx); }
// Counted calls: __stub.calls[name]. Files: __stub.files[path] (a missing path rejects). exec: __stub.execs records [cmd, args, opts];
// __stub.execQueue holds what it gives back in turn (an Error rejects; nothing queued: { code: 0, stdout: "" }).
const counted = (n, ret) => `export const ${n} = (...a) => { const s = globalThis.__stub; (s.calls ??= {})[${JSON.stringify(n)}] = (s.calls[${JSON.stringify(n)}] ?? 0) + 1; return ${ret}; };`;
const BODY = {
  View: "export class View {}",
  agents: counted("agents", "globalThis.__stub.agents ?? []"),
  terminals: counted("terminals", "globalThis.__stub.terminals ?? []"),
  panes: counted("panes", "globalThis.__stub.panes ?? []"),
  spaces: counted("spaces", "globalThis.__stub.spaces ?? []"),
  focused: counted("focused", "globalThis.__stub.focused ?? null"),
  layout: counted("layout", "globalThis.__stub.layout ?? null"),
  appHome: 'export const appHome = () => "/tmp/stub-home";',
  home: 'export const home = () => "/home/tester";',
  props: "export const props = () => globalThis.__stub.props ?? {};",
  theme: 'export const theme = () => ({ background: "#101010", foreground: "#eeeeee", muted: "#999999", border: "#333333", raised: "#222222", accent: "#3388ff", dim: "#777777" });',
  settings: "export const settings = () => ({ zoom: 1, dark: true });",
  readTextFile: `export const readTextFile = (p) => { const s = globalThis.__stub; (s.calls ??= {}).readTextFile = (s.calls.readTextFile ?? 0) + 1; (s.reads ??= []).push(p); const f = s.files ?? {}; return p in f ? Promise.resolve(f[p]) : Promise.reject(new Error("ENOENT " + p)); };`,
  writeTextFile: "export const writeTextFile = () => Promise.resolve();",
  exec: `export const exec = (...a) => { const s = globalThis.__stub; (s.calls ??= {}).exec = (s.calls.exec ?? 0) + 1; s.execs.push(a); const r = (s.execQueue ?? []).shift(); if (r instanceof Error) return Promise.reject(r); return Promise.resolve(r ?? { code: 0, stdout: "" }); };`,
  shared: "export const shared = (k) => globalThis.__stub.shared?.[k] ?? null;",
  setShared: "export const setShared = (k, v) => { (globalThis.__stub.shared ??= {})[k] = v; return null; };",
  notify: "export const notify = (...a) => { (globalThis.__stub.notes ??= []).push(a); };",
  run: "export const run = (...a) => { (globalThis.__stub.runs ??= []).push(a); return chain(); };",
  nextCommand: "export const nextCommand = () => new Promise(() => {});",
  watchFolder: "export const watchFolder = () => new Promise(() => {});",
  image: "export const image = (p) => { (globalThis.__stub.images ??= []).push(p); return chain(); };",
};
export async function load(url, ctx, next) {
  if (!url.startsWith("stub:")) return next(url, ctx);
  const names = SRC[url.slice(5)];
  const body = `const chain = ${chain.toString()};\nglobalThis.__stub ??= { execs: [] };\n` + names.map((n) => BODY[n] ?? `export const ${n} = chain();`).join("\n");
  return { format: "module", source: body, shortCircuit: true };
}
