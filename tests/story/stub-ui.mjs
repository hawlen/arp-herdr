// Stand-ins for Herdr's UI modules so the Story view's main.js loads in node and a test can see what one draw made.
// Every element keeps the methods called on it; globalThis.__story collects:
//   elements   how many elements were made (div, image, h_flex, v_flex)
//   images     every image() in the order made: {path, calls: [[method, ...args]]}
//   clicks     id -> the on_click handler (a test "clicks" by id); tips: id -> tooltip
//   runs       every run(...) call; reads/execs/agentsCalls: counters
//   guard      while true, agents(), readTextFile() and exec() throw: a draw must never call them
//   overlays / closed   every openOverlay(spec) / closeOverlay(id); props: what props() returns
//   byId       id -> the element's record (its calls: what it shows)
//   textareas  opt-in (reset({ textareas: true })): gpui-base then has TextareaState / Textarea; every state made is
//              in textareaStates, and state.type(text) sets its value and fires its change handlers as typing does
// A test resets with reset().
const S = () => globalThis.__story;

export function element(kind, arg) {
  const st = { kind, arg, calls: [], id: null };
  const s = S();
  s.elements++;
  if (kind === "image") s.images.push({ path: arg, calls: st.calls, st });
  const self = new Proxy(st, {
    get(_t, k) {
      if (k === "then") return undefined;
      if (k === "__st") return st;
      if (k === Symbol.toPrimitive) return () => `[${kind}]`;
      return (...args) => {
        st.calls.push([k, ...args]);
        if (k === "id") { st.id = args[0]; (S().byId ??= {})[args[0]] = st; }
        else if (k === "on_click" && st.id != null) S().clicks[st.id] = args[0];
        else if (k === "tooltip" && st.id != null) S().tips[st.id] = args[0];
        else if (k === "when" && args[0] && typeof args[1] === "function") args[1](self);
        else if (k === "hover" && typeof args[0] === "function") args[0](self);
        return self;
      };
    },
  });
  return self;
}

/** A stand-in TextareaState (only when the test opted in with textareas: true). */
export function textareaState(o = {}) {
  const st = {
    options: o, text: String(o?.value ?? ""), handlers: {},
    value: () => st.text,
    set_value: (v) => { st.text = String(v ?? ""); },
    on: (ev, fn) => { (st.handlers[ev] ??= []).push(fn); return true; },
    set_auto_grow() {}, set_rows() {}, set_soft_wrap() {}, focus() {}, blur() {},
    type: (v) => { st.text = String(v ?? ""); for (const f of st.handlers.change ?? []) f({}, null); },
  };
  (S().textareaStates ??= []).push(st);
  return st;
}

export function reset(extra = {}) {
  globalThis.__story = { elements: 0, images: [], clicks: {}, tips: {}, runs: [], reads: 0, execs: 0, agentsCalls: 0, guard: false, shared: {}, agents: [], focused: null, checking: false, ...extra };
}
reset();

const MODULES = {
  "gpui-kit": `
    import { element } from ${JSON.stringify(import.meta.url)};
    export class View {}
    export const div = () => element("div");
    export const image = (p) => element("image", p);
    export const svg = (p) => element("svg", p);`,
  "gpui-base": `
    import { element, textareaState } from ${JSON.stringify(import.meta.url)};
    export const h_flex = () => element("h_flex");
    export const v_flex = () => element("v_flex");
    export const TextareaState = { get new() { return globalThis.__story?.textareas ? textareaState : undefined; } };
    export const Textarea = { new: (state) => { const e = element("textarea"); e.__st.state = state; return e; } };`,
  herdr: `
    const S = () => globalThis.__story;
    const no = (name) => { throw new Error(name + "() called during a draw"); };
    export const agents = () => { if (S().guard) no("agents"); S().agentsCalls++; return S().agents; };
    export const readTextFile = (p) => { if (S().guard) no("readTextFile"); S().reads++; return Promise.resolve(S().files?.[p] ?? null); };
    export const exec = (...a) => { if (S().guard) no("exec"); S().execs++; (S().execCalls ??= []).push(a); if (S().execFn) return Promise.resolve(S().execFn(...a)); if (S().execThrow) return Promise.reject(new Error(S().execThrow)); return Promise.resolve({ code: S().execCode ?? 0, stdout: S().execStdout ?? "", stderr: S().execStderr ?? "" }); };
    export const writeTextFile = (p, text, expected) => { if (S().guard) no("writeTextFile"); (S().writes ??= []).push({ path: p, text, expected }); return Promise.resolve(null); };
    export const watchFolder = () => new Promise(() => {});
    export const nextCommand = () => new Promise(() => {});
    export const focused = () => S().focused;
    export const shared = (k) => S().shared[k] ?? null;
    export const setShared = (k, v) => { S().shared[k] = v; return null; };
    export const run = (...a) => { S().runs.push(a); return null; };
    export const theme = () => (${THEME_SRC()});
    export const settings = () => ({ zoom: 1 });
    export const appHome = () => "/tmp/story-stub-home";
    export const checking = () => S().checking;
    export const openOverlay = (spec) => { (S().overlays ??= []).push(spec); return "ov-" + S().overlays.length; };
    export const closeOverlay = (id) => { (S().closed ??= []).push(id); return null; };
    export const props = () => S().props ?? {};`,
};

function THEME_SRC() {
  return 'new Proxy({}, { get: (_t, k) => (typeof k === "string" ? "#102030" : undefined) })';
}

export async function resolve(spec, ctx, next) {
  return Object.prototype.hasOwnProperty.call(MODULES, spec) ? { url: `story-stub:${spec}`, shortCircuit: true } : next(spec, ctx);
}

export async function load(url, ctx, next) {
  if (!url.startsWith("story-stub:")) return next(url, ctx);
  return { format: "module", source: MODULES[url.slice("story-stub:".length)], shortCircuit: true };
}

/** A stand-in cx: timers and tasks are kept, not run. */
export function fakeCx() {
  const c = {
    notified: 0,
    timers: [],
    tasks: [],
    notify() { c.notified++; },
    spawn(body) { c.tasks.push(body); return { cancel() {}, is_done: () => false }; },
    sleep: () => new Promise(() => {}),
    timer: {
      after(ms, fn) { c.timers.push({ ms, fn, every: false }); return { cancel() {}, is_done: () => false }; },
      every(ms, fn) { c.timers.push({ ms, fn, every: true }); return { cancel() {}, is_done: () => false }; },
    },
  };
  return c;
}
