// Build: the Build tab beside the agent's terminal (a view of the layout stack "main-stack", like Documents), the
// Herdr half of BuildGame. A 3D isometric house goes up as the agent writes code: pre-rendered parts stacked back to
// front, a small builder who walks between parts, the blueprint as a list on the left, one plain sentence at the
// bottom. (The mod folder, its data folder and its ids keep their first name, "story".)
//
// A draw must be cheap (this machine often runs at load 20): render only maps the kept model to elements. The data
// is read when the folder changes, the model is rebuilt then or when the director's next act is due, and motion is
// native (transition / loop): the builder walks and animates with no redraw.
//
// Data: <app home>/data/story/<key>.blueprint.json and <key>.state.json, key = the terminal id with every
// character outside [A-Za-z0-9_.-] replaced by "_". Commands: story.demo, story.debug, story.motion (bands ->
// tick -> still), story.fullscreen. Draws slower than SLOW_MS and draws Herdr cut short go to data/story-render.log.
//
// The villages (mode "city", the "Villages" button in the corner): one village per project of data/story/city.json
// (version 2: its builds as buildings round its hall; version 1: the hall alone), the usage limits (shared key
// "usage-limits.state") as four woods round the whole land. citymodel.js works out every box when the data, the camera
// or the selection changes, and cull() picks the villages the view can reach. The wheel zooms in steps about the
// pointer, a drag moves. The land is drawn by a retained nested view (CityTown) inside a second, tiny one (CityPan)
// that only places it: a drag redraws CityPan alone (one element), never the land, until the view leaves what was
// culled. Where Herdr refuses nested views, the land is drawn inline and a drag redraws at most every PAN_MS.
//
// Full screen: openOverlay({mod: "story"}) opens a second copy of this mod as a dialog over the whole window; that
// copy (props().overlay) draws the title BuildGame and a close button, and Esc closes it. The camera and the
// selection are shared through `store` (and a module-level record every copy of this source version sees).
//
// Talking: talk.js works out the running sessions (Herdr's agents, the Next steps records in data/next-steps, the
// state files) when either folder changes, at most once a second; talkview.js draws the bubbles and the talk panel.
// A message is typed into a session only on an explicit click of a choice or Send.
//
// New design (the picker's last tile, only when the mod's project, the repo with tools/story-art, is known): a panel
// with a name, a description, who does it (a new Claude session, or one of this project's running sessions), the
// complete text the agent gets, and Start. newdesign.js writes the text and the plan; Start runs it once, on its click.

import { View, div, image } from "gpui-kit";
import * as base from "gpui-base";
import { agents, focused, shared, run, theme, appHome, exec, readTextFile, writeTextFile, watchFolder, nextCommand, checking, settings, openOverlay, closeOverlay, props } from "herdr";
import KIT from "./kit/cottage/kit.js";
import BUILDER from "./kit/builder/builder.js";
import CITY_KIT from "./kit/city/city-kit.js";
import DESIGNS from "./kit/designs/index.js";
import { pickerOf, applyChoice, withChoice, PIC_W, PIC_H, NEW_TILE } from "./designpick.js";
import { checkBrief, taskFor, previewTask, startPlan, whatHappens, shortPath, NAME_MAX, DESC_MAX } from "./newdesign.js";
import { buildModel, place } from "./model.js";
import { createDirector, push, advance, nextDue, pose, eventOf, pingpong } from "./director.js";
import { moment, MOMENTS, DEMO_MS } from "./demo.js";
import { assign } from "./slots.js";
import { buildWorld, cull, sideAfter, clampZoom, focusFor, worldToLayer, layerToWorld, zoomCentre, buildingKey, SIDES, ZOOMS, DEFAULT_ZOOM } from "./citymodel.js";
import { woods as woodsOf } from "./forest.js";
import { sessionsOf, messageFor, sendPlan, bubbleFor } from "./talk.js";
import { bubble, talkPanel, sessionList, PANEL_W, BUBBLE_W } from "./talkview.js";

const { v_flex, h_flex } = base;
const VIEW_KEY = "plan-review.view"; // the stack side the viewbar flipped to
const MY_VIEW = "story";
const LIST_W = 236;
const STATUS_H = 26;
const DEBUG_H = 18;
const TITLE_H = 34; // the full-screen copy's title bar
const SLOW_MS = 12; // a finished draw slower than this is logged (with where it was), at most once in 10 s
const TICK_MS = 250; // the director's clock while shown; hidden: every HIDDEN_EVERY ticks
const HIDDEN_EVERY = 8;
const FRAME_MS = 125; // the "tick" motion fallback
const MOTIONS = ["bands", "tick", "still"];
const LAST = (globalThis.__storyLast ??= {}); // tab -> the agent last focused there
const keyOf = (terminal) => String(terminal).replace(/[^A-Za-z0-9_.-]/g, "_");
const clock = () => (globalThis.performance && typeof globalThis.performance.now === "function" ? globalThis.performance.now() : Date.now());

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
// The camera and the selection, shared by the tab and the full-screen copy: in `store`, and in a record every copy
// of this source version sees (copies of one mod share its module).
const CAM_KEY = "story.world.camera";
const SEL_KEY = "story.world.sel";
const SYNC = (globalThis.__buildSync ??= { seq: 0, cam: null, sel: null });

// The stored assignment, or the one the model would work out (a blueprint written without one).
const assignmentOf = (bp) => (!bp ? null : bp.assignment && bp.assignment.slots ? bp.assignment : assign(bp));

function spotsOf(kit) {
  const out = {};
  for (const [id, s] of Object.entries((kit && kit.slots) || {})) if (Array.isArray(s.builder)) out[id] = { x: s.builder[0], y: s.builder[1] };
  return out;
}

// ---- the villages' two nested views: they draw from their Build view, found by id -------------------------------
const LIMITS_KEY = "usage-limits.state";
const CARD_W = 320;
const PAN_MS = 33; // the inline fallback's drag redraw, at most ~30 a second
const DRAG_PX = 4; // a press that moves less is a click
const NOTCH_PX = 100; // trackpad: this many pixels of one gesture make one zoom step
const WHEEL_IDLE_MS = 300; // a pause this long starts a new gesture
const PICK_MS = 50; // a building's click and its village ground's click in one press: the building wins
const TALK_MS = 1000; // the sessions are worked out at most once a second
const TALK_POLL_MS = 5000; // and every 5 s while shown (Herdr's agent statuses change without a file)
const HOSTS = (globalThis.__storyHosts ??= new Map());
// The woods file for the 3D page: a script (a file:// page cannot fetch JSON), no "</script>", no line separators.
const scriptJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const WOODS_EVERY_MS = 60000;

export class CityTown extends View {
  init(p) { this.p = p; }
  update(p) { this.p = p; }
  render(cx) { return HOSTS.get(this.p?.host)?.nested("town", cx) ?? div(); }
}
export class CityPan extends View {
  init(p) { this.p = p; }
  update(p) { this.p = p; }
  render(cx) { return HOSTS.get(this.p?.host)?.nested("pan", cx) ?? div(); }
}
const limitsSig = (st) => {
  const c = st && typeof st === "object" ? (st.claude ?? st) : null;
  if (!c || typeof c !== "object") return "none";
  return `${c.report?.status ?? "-"}|${c.report?.observedAt ?? "-"}|${c.lastGood?.observedAt ?? "-"}|${Array.isArray(c.report?.windows) ? c.report.windows.length : "-"}`;
};
// The camera as stored: {side, zoom (an index into ZOOMS), cx, cy (the world point in the middle, or null)}.
function parseCamera(text) {
  let o = null;
  try { o = text ? JSON.parse(text) : null; } catch {}
  const fin = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    side: SIDES.includes(o?.side) ? o.side : "n",
    zoom: clampZoom(Number.isInteger(o?.zoom) ? o.zoom : DEFAULT_ZOOM),
    cx: fin(o?.cx), cy: fin(o?.cy),
  };
}
const reasonOf = (r) => (r ? String(r.stderr || r.stdout || "").trim().split("\n")[0].slice(0, 200) || `the command ended with code ${r.code}` : "the command gave no answer");

export default class Story extends View {
  init(_props, cx) {
    this.hostId = `s${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`;
    HOSTS.set(this.hostId, this);
    let pr = null;
    try { pr = props(); } catch {}
    this.overlayId = pr && pr.overlay ? pr.overlay : null;
    this.full = Boolean(this.overlayId); // the full-screen copy
    this.mode = this.full || store.get("story.mode", "story") === "city" ? "city" : "story";
    this.camText = store.get(CAM_KEY, null);
    this.camera = parseCamera(SYNC.cam ?? this.camText);
    this.syncSeq = SYNC.seq;
    this.citySel = (SYNC.cam ? SYNC.sel : store.get(SEL_KEY, "")) || null;
    this.cityData = { city: null, blueprints: [], raw: {} };
    this.cityLoaded = false;
    this.hover = null;
    this.focus = null; // the layer point (px at the zoom) at the middle of the scene
    this.vp = null; // the scene's size
    this.drag = null;
    this.panDraws = 0;
    this.drawn = { images: [], words: [], hits: [], villages: [], rect: { x: 0, y: 0, w: 0, h: 0 } };
    this.talkSpots = [];
    this.drawnSpots = [];
    this.needVi = new Set();
    this.limits = { sig: null, list: [], minute: -1, json: "[]" };
    this.woodsOut = { json: null, at: 0, text: null, busy: null }; // what the 3D page's woods file last got
    this.pageThere = false; // the 3D page exists (asked on the clock, never in a draw)
    this.dir = `${appHome()}/data/story`;
    this.nextDir = `${appHome()}/data/next-steps`;
    this.key = null;
    this.raw = { bp: null, st: null };
    this.data = { blueprint: null, state: null };
    this.selected = null;
    this.director = createDirector({ spots: spotsOf(KIT) });
    this.motion = MOTIONS.includes(store.get("story.motion", "bands")) ? store.get("story.motion", "bands") : "bands";
    this.debug = false;
    this.draws = 0;
    this.lastMs = 0;
    this.avail = { w: 0, h: 0 };
    this.frame = 0;
    this.logQ = [];
    this.demo = null;
    // talking: the sessions (worked out off the draw), the panel's session, the free message
    this.sessions = [];
    this.bubbleOf = {};
    this.talkSig = "";
    this.talk = null; // { terminal } while the talk panel is open
    this.talkList = false; // the Sessions list is open
    this.talkNote = null; // { text, ok } after a send
    this.sending = false;
    this.draftText = "";
    this.draftMsg = null;
    this.next = { raw: {}, parsed: {} };
    this.talkDirty = true;
    this.talkAt = 0;
    this.talkBusy = false;
    this.draftState = null;
    // new design: the repo (found off the draw at start), the recipe names there, the panel's state, its text boxes
    this.repo = null;
    this.recipes = [];
    this.newDesign = null;
    this.ndStates = null;
    this.designNote = null;
    try {
      if (base.TextareaState && typeof base.TextareaState.new === "function") {
        const st = base.TextareaState.new({ placeholder: "Type a message to this session", rows: 2 });
        try { st.set_auto_grow?.(2, 6); } catch {}
        st.on("change", () => { this.draftChanged(st.value()); this.wakeHost(); });
        st.on("submit", (e) => { if (!e?.shift && this.talk) this.sendFromPanel(this.talk.terminal, { text: this.draftText }); });
        this.draftState = st;
      }
    } catch { this.draftState = null; }
    this.handlers = {
      onOpen: ({ terminal }) => { this.openTalk(terminal); this.wakeHost(); },
      onChoice: ({ terminal, choice }) => { this.sendFromPanel(terminal, { choice }); },
      onReply: ({ terminal, text }) => { if (this.talk?.terminal === terminal) { this.setDraft(text); this.wakeHost(); } },
      onSend: ({ terminal }) => { this.sendFromPanel(terminal, { text: this.draftText }); },
      onGoto: ({ terminal }) => { this.goTo(terminal); },
      onClose: () => { this.closeTalk(); this.wakeHost(); },
    };
    this.handle = null;
    if (this.full) { try { this.handle = cx.focus_handle(); this.handle.focus(); } catch { this.handle = null; } }
    this.rebuild(Date.now());
    if (checking()) {
      // A check draws one description: make it a full one (every layer kind, the walking builder's band loops and
      // transitions), not the empty plot, so the check really loads what a live draw uses.
      const m = moment(3, Date.now());
      this.demo = { i: 3, next: Infinity, name: "check", data: { blueprint: m.blueprint, state: m.state } };
      push(this.director, eventOf(m.state, assignmentOf(m.blueprint)), Date.now() - 20000);
      advance(this.director, Date.now() - 20000);
      push(this.director, { act: "commit", at: Date.now() }, Date.now());
      advance(this.director, Date.now());
      this.rebuild(Date.now());
      this.mode = "story"; // a check draws the build (its own check); the villages are checked by the node tests
      this.rebuildCity();
      return;
    }
    this.rescope(cx, true);
    this.watch(cx);
    this.watchTalk(cx);
    this.commands(cx);
    this.waker(cx);
    cx.spawn(async () => { if (await this.findRepo()) this.wakeHost(); });
    this.rebuildCity();
    if (this.mode === "city") this.enterCity(cx, true);
    let n = 0;
    cx.timer.every(TICK_MS, (cx) => { n++; this.tick(cx, n); });
    if (this.motion === "tick") this.startFrames(cx);
  }

  isShown() { return this.full || shared(VIEW_KEY) === MY_VIEW; }

  // ---- which terminal: the agent in the focused tab, else the last one used there (as the Documents view) ------

  rescope(cx, quiet = false) {
    const f = focused();
    const all = agents(); // once, and never in a draw
    if (f?.terminal && all.some((a) => a.address === f.terminal && a.tab === f.tab)) LAST[f.tab] = f.terminal;
    const mine = f?.tab ? all.filter((a) => a.tab === f.tab) : [];
    const agent = mine.find((a) => a.address === f?.terminal) ?? mine.find((a) => a.address === LAST[f?.tab]) ?? mine[0] ?? null;
    const key = agent?.address ? keyOf(agent.address) : null;
    if (key === this.key) return;
    this.key = key;
    this.raw = { bp: null, st: null };
    this.data = { blueprint: null, state: null };
    this.selected = null;
    this.director = createDirector({ spots: spotsOf(KIT) });
    this.rebuild(Date.now());
    if (!quiet) this.redraw(cx);
    if (key) cx.spawn(async (cx) => { await this.load(cx); });
  }

  // ---- the data: read when the folder changes (a 5 s re-read when it cannot be watched; 15 s while hidden) ------

  watch(cx) {
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", this.dir]).catch(() => null);
      await this.load(cx);
      if (this.mode !== "city") await this.loadChoices(cx);
      for (;;) {
        const changed = await watchFolder(this.dir).catch(() => null);
        if (!changed) {
          await cx.sleep(this.isShown() ? 5000 : 15000);
          await this.load(cx);
          if (this.mode === "city") await this.loadCity(cx); else { this.cityStale = true; await this.loadChoices(cx); }
          continue;
        }
        const k = this.key;
        if (changed.some((p) => p === this.dir || p === `${this.dir}/` || (k && String(p).split("/").pop().startsWith(`${k}.`)))) await this.load(cx);
        if (this.mode !== "city" && changed.some((p) => /(^|\/)(city|designs)\.json$/.test(String(p)))) await this.loadChoices(cx);
        if (changed.some((p) => p === this.dir || p === `${this.dir}/` || /(^|\/)(city\.json|[^/]*\.(blueprint|state)\.json)$/.test(String(p)))) {
          this.talkDirty = true;
          if (this.mode === "city") await this.loadCity(cx); else this.cityStale = true;
        }
      }
    });
  }

  // The close-up's design choices: only city.json and designs.json, read when the villages are not shown (the villages
  // load them with everything else). A missing or corrupt file is no choices. The model is rebuilt when either changed.
  async loadChoices(cx) {
    const read = (f) => Promise.resolve(readTextFile(`${this.dir}/${f}`)).then((t) => t ?? null, () => null);
    const [cityText, choiceText] = await Promise.all([read("city.json"), read("designs.json")]);
    if (this.mode === "city") return; // the villages took over while reading
    const raw = this.cityData.raw ?? {};
    if (raw["city.json"] === cityText && raw["designs.json"] === choiceText && "city.json" in raw) return;
    const parse = (t) => { try { const v = t ? JSON.parse(t) : null; return v && typeof v === "object" ? v : null; } catch { return null; } };
    const city = parse(cityText), choices = parse(choiceText);
    this.cityData = { ...this.cityData, raw: { ...raw, "city.json": cityText, "designs.json": choiceText }, parsed: { ...(this.cityData.parsed ?? {}), "city.json": city, "designs.json": choices }, city, choices };
    this.rebuild(Date.now());
    this.redraw(cx);
  }

  async load(cx) {
    const k = this.key;
    if (!k) return;
    const read = (name) => readTextFile(`${this.dir}/${k}.${name}.json`).then((t) => t ?? null, () => null);
    const [bpText, stText] = await Promise.all([read("blueprint"), read("state")]);
    if (k !== this.key) return; // the scope moved while reading
    let changed = false;
    if (bpText !== this.raw.bp) {
      this.raw.bp = bpText;
      let v = null;
      try { v = bpText ? JSON.parse(bpText) : null; } catch {}
      this.data.blueprint = v && Array.isArray(v.components) ? v : null;
      if (this.data.blueprint && this.demo) this.demo = null; // a real blueprint ends the demo
      changed = true;
    }
    if (stText !== this.raw.st) {
      this.raw.st = stText;
      let v = null;
      try { v = stText ? JSON.parse(stText) : null; } catch {}
      const before = this.data.state;
      this.data.state = v && typeof v === "object" ? v : null;
      const s = this.data.state;
      if (s && !this.demo) {
        const ev = eventOf(s, assignmentOf(this.data.blueprint));
        const failed = Number.isFinite(s.failAt) && s.failAt !== before?.failAt;
        if (failed) push(this.director, { act: "fail", at: s.failAt }, Date.now());
        if (ev && (ev.act !== before?.act || ev.at !== (Number.isFinite(before?.since) ? before.since : before?.at) || s.component !== before?.component)) push(this.director, ev, Date.now());
        advance(this.director, Date.now());
      }
      changed = true;
    }
    if (changed) { this.talkDirty = true; this.rebuild(Date.now()); this.redraw(cx); }
  }

  // ---- the model: rebuilt when the data, the pose, the selection or the size changes; never in a draw -----------

  rebuild(now) {
    const src = this.demo ? this.demo.data : this.data;
    this.pose = pose(this.director, now);
    this.model = buildModel({ blueprint: src.blueprint, state: src.state, kit: KIT, builder: BUILDER, pose: this.pose, selected: this.selected, now, demo: this.demo ? this.demo.name : null, city: this.cityData?.city ?? null, choices: this.cityData?.choices ?? null });
    this.relayout();
  }

  relayout() {
    this.placed = place(this.model, { w: this.avail.w - LIST_W - 16, h: this.avail.h - STATUS_H - (this.debug ? DEBUG_H : 0) - 16 });
  }

  redraw(cx) { if (this.isShown()) cx.notify(); else this.stale = true; }

  // ---- the clock: the director's next act, the demo, a draw Herdr cut short, the render log ------------------

  tick(cx, n) {
    const shown = this.isShown();
    if (!shown && n % HIDDEN_EVERY) return;
    const now = Date.now();
    this.heal(cx);
    if (this.logQ.length) this.flushLog();
    if (n % (shown ? 8 : HIDDEN_EVERY * 4) === 0) this.rescope(cx); // a new agent in the tab; focus changes are seen by the draw
    if (this.demo && now >= this.demo.next) this.demoStep(cx, now);
    const due = nextDue(this.director, now);
    if (due !== null && now >= due && advance(this.director, now)) { this.rebuild(now); this.redraw(cx); }
    if (shown && this.mode === "city") { this.syncShared(cx); this.cityTick(cx, now); }
    if (shown && n % Math.round(TALK_POLL_MS / TICK_MS) === 0) this.talkDirty = true;
    if (shown && this.talkDirty && !this.talkBusy && now - this.talkAt >= TALK_MS) cx.spawn(async (cx) => { await this.loadTalk(cx); });
    if (shown && this.stale) { this.stale = false; cx.notify(); }
  }

  // The "tick" motion: a 125 ms timer that swaps the builder's frame by redrawing, only while shown and animating.
  startFrames(cx) {
    if (this.frames) return;
    this.frames = cx.timer.every(FRAME_MS, (cx) => {
      if (this.motion !== "tick") { this.frames?.cancel(); this.frames = null; return; }
      const b = this.model?.builder;
      if (!b || b.frames.length < 2 || !this.isShown()) return;
      this.frame++;
      cx.notify();
    });
  }

  // ---- the demo: six moments, one every 4 s, through the same model -------------------------------------------

  startDemo(cx) {
    const now = Date.now();
    this.demo = { i: -1, next: now, name: "", data: { blueprint: null, state: null } };
    this.director = createDirector({ spots: spotsOf(KIT) });
    this.demoStep(cx, now);
  }

  // The "Stop demo" button: the real data is back at once.
  stopDemo(cx) {
    if (!this.demo) return;
    this.demo = null;
    this.director = createDirector({ spots: spotsOf(KIT) });
    this.rebuild(Date.now());
    this.redraw(cx);
  }

  toggleDebug() { this.debug = !this.debug; this.relayout(); }

  demoStep(cx, now) {
    const d = this.demo;
    d.i++;
    if (d.i >= MOMENTS.length + 1) { // the finished house stays one moment longer, then the real data is back
      this.demo = null;
      this.director = createDirector({ spots: spotsOf(KIT) });
      this.rebuild(now);
      this.redraw(cx);
      return;
    }
    const m = moment(Math.min(d.i, MOMENTS.length - 1), now);
    d.name = `${Math.min(d.i, MOMENTS.length - 1) + 1} of ${MOMENTS.length}, ${m.name}`;
    d.data = { blueprint: m.blueprint, state: m.state };
    d.next = now + DEMO_MS;
    if (d.i < MOMENTS.length) {
      const ev = eventOf(m.state, assignmentOf(m.blueprint));
      if (ev) push(this.director, ev, now);
      advance(this.director, now);
    }
    this.rebuild(now);
    this.redraw(cx);
  }

  // ---- commands ----------------------------------------------------------------------------------------------

  commands(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^story\./, "");
        if (c === "demo") this.startDemo(cx);
        else if (c === "debug") this.toggleDebug();
        else if (c === "motion") this.setMotion(MOTIONS[(MOTIONS.indexOf(this.motion) + 1) % MOTIONS.length], cx);
        else if (c.startsWith("motion-") && MOTIONS.includes(c.slice(7))) this.setMotion(c.slice(7), cx);
        else if (c === "fullscreen" && !this.full) this.openFullscreen();
        else if (c === "focus" && this.full) { try { this.handle?.focus(); } catch {} }
        cx.notify();
      }
    });
  }

  setMotion(m, cx) {
    this.motion = m;
    store.set("story.motion", m);
    if (m === "tick") this.startFrames(cx);
  }

  // ---- clicks ------------------------------------------------------------------------------------------------

  select(id, cx) {
    this.selected = this.selected === id ? null : id;
    this.rebuild(Date.now());
    cx.notify();
  }

  toAgent() { run("viewbar.agent"); } // the viewbar flips the stack back to the agent's terminal and gives it the keys

  onSize(size, cx) {
    const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
    const w = Math.round(size.width / z);
    const h = Math.round(size.height / z);
    if (w === this.avail.w && h === this.avail.h) return;
    this.avail = { w, h };
    this.relayout();
    cx.notify();
  }

  // ---- the villages: data, model, camera (none of it in a draw) -----------------------------------------------

  // The land's data: city.json and every blueprint and state beside it, parsed only when its text changed.
  async loadCity(cx) {
    this.cityStale = false;
    const ls = await Promise.resolve(exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -1 -- *.blueprint.json *.state.json 2>/dev/null; true', "ls", this.dir])).catch(() => null);
    const listed = String(ls?.stdout ?? "").split("\n").map((s) => s.trim());
    const names = listed.filter((s) => s.endsWith(".blueprint.json"));
    const stNames = listed.filter((s) => s.endsWith(".state.json"));
    const files = ["city.json", "designs.json", ...names, ...stNames];
    const texts = await Promise.all(files.map((f) => Promise.resolve(readTextFile(`${this.dir}/${f}`)).then((t) => t ?? null, () => null)));
    const raw = this.cityData.raw;
    let changed = !this.cityLoaded || Object.keys(raw).length !== files.length || files.some((f) => !(f in raw));
    const next = {};
    const parsed = this.cityData.parsed ?? {};
    const keep = {};
    files.forEach((f, i) => {
      next[f] = texts[i];
      if (raw[f] === texts[i] && f in parsed) { keep[f] = parsed[f]; return; }
      changed = true;
      let v = null;
      try { v = texts[i] ? JSON.parse(texts[i]) : null; } catch {}
      keep[f] = v;
    });
    this.cityLoaded = true;
    if (!changed) return;
    this.cityData = { raw: next, parsed: keep, city: keep["city.json"] ?? null, choices: keep["designs.json"] ?? null, blueprints: names.map((f) => keep[f]).filter(Boolean), states: Object.fromEntries(stNames.map((f) => [f.slice(0, -".state.json".length), keep[f]]).filter((e) => e[1])) };
    this.talkDirty = true;
    this.rebuildCity();
    this.refreshCity(cx, { town: true, pan: true });
  }

  // The limit readings: the Usage limits panel's shared state, read on the clock (a changed reading, or a new minute
  // for the reset times and the saplings), never in a draw.
  readLimits(now) {
    const st = shared(LIMITS_KEY);
    const sig = limitsSig(st);
    const minute = Math.floor(now / 60000);
    if (sig === this.limits.sig && minute === this.limits.minute) return false;
    const list = woodsOf(st, now);
    this.limits = { sig, list, minute, json: JSON.stringify(list) };
    return true;
  }

  buildingRoot() { const b = this.data?.blueprint?.base?.root; return typeof b === "string" && b ? b : null; }

  rebuildCity(now = Date.now()) {
    this.readLimits(now);
    this.cityBuilding = this.buildingRoot();
    const m = buildWorld({ city: this.cityData.city, blueprints: this.cityData.blueprints, states: this.cityData.states ?? {}, woods: this.limits.list, kit: CITY_KIT, camera: this.camera, selected: this.citySel, now, building: this.cityBuilding, terminalKey: this.key, designs: DESIGNS, choices: this.cityData.choices ?? null });
    this.city = m;
    // the picker stays open over the same card (its current design may have changed); another card closes it
    if (this.picker) this.picker = m.card && m.card.key === this.picker.key && m.card.design ? pickerOf(m.card, DESIGNS, CITY_KIT) : null;
    if (!this.picker) this.newDesign = null;
    if (this.camera.cx === null || this.camera.cy === null) {
      // first time: this terminal's village, else the first village, else the middle of the land
      const hall = this.cityBuilding ? m.hallOf[this.cityBuilding] : null;
      const p = (hall && m.focusOf[hall]) || (m.villages[0] && m.focusOf[m.villages[0].key]) || m.centre;
      const w = layerToWorld(m, p);
      this.camera = { ...this.camera, cx: w.x, cy: w.y };
    }
    this.focus = worldToLayer(m, { x: this.camera.cx, y: this.camera.cy });
    this.clampFocus();
    this.placeTalk();
    this.recull();
  }

  cityTick(cx, now) {
    if (this.readLimits(now) || this.cityBuilding !== this.buildingRoot()) {
      this.rebuildCity(now);
      this.refreshCity(cx, { town: true });
    }
    if (this.limits.json !== this.woodsOut.json || now - this.woodsOut.at >= WOODS_EVERY_MS) this.writeWoods(now);
  }

  // data/story/woods-data.js for the 3D page, written when the woods changed or a minute passed. Off the draw path.
  writeWoods(now = Date.now()) {
    const w = this.woodsOut;
    if (w.busy) return w.busy;
    const text = `window.STORY_WOODS = ${scriptJson({ at: now, woods: this.limits.list })};\n`;
    const file = `${this.dir}/woods-data.js`;
    w.json = this.limits.json; w.at = now; // set first: a failed write is retried at the next minute, not every tick
    const put = async () => {
      try { await writeTextFile(file, text, w.text); w.text = text; return; } catch {}
      try { const cur = await readTextFile(file); await writeTextFile(file, text, cur ?? null); w.text = text; } catch {}
    };
    w.busy = put().finally(() => { w.busy = null; });
    return w.busy;
  }

  // Whether the 3D page is there: asked when the villages are entered, kept for the draws.
  async checkPage() {
    try { const r = await exec("test", ["-f", this.pagePath()]); this.pageThere = r?.code === 0; } catch { this.pageThere = false; }
  }
  pagePath() { return `${appHome()}/mods/story/viewer/index.html`; }

  // Write the woods as they are now, then hand the page to the desktop's default browser.
  async open3d(cx) {
    await this.writeWoods(Date.now());
    const url = `file://${encodeURI(this.pagePath())}`;
    try { cx.open_url(url); } catch { Promise.resolve(exec("xdg-open", [this.pagePath()])).catch(() => null); }
  }

  viewport() {
    if (this.vp && this.vp.w > 0) return this.vp;
    return { w: Math.max(200, this.avail.w - LIST_W), h: Math.max(160, this.avail.h - STATUS_H - (this.full ? TITLE_H : 0)) };
  }

  // The middle of the view stays on the land; the camera follows a clamp.
  clampFocus() {
    const m = this.city;
    if (!m || !this.focus) return;
    const x = Math.max(0, Math.min(m.W, this.focus.x)), y = Math.max(0, Math.min(m.H, this.focus.y));
    if (x !== this.focus.x || y !== this.focus.y) {
      this.focus = { x, y };
      const w = layerToWorld(m, this.focus);
      this.camera = { ...this.camera, cx: w.x, cy: w.y };
    }
  }
  setFocus(p) {
    if (!p || !this.city) return;
    this.focus = { x: p.x, y: p.y };
    this.clampFocus();
    const w = layerToWorld(this.city, this.focus);
    this.camera = { ...this.camera, cx: w.x, cy: w.y };
  }

  // The view's box on the layer, grown by `margin` px each way.
  viewRect(margin = 0) {
    const v = this.viewport();
    const f = this.focus ?? { x: 0, y: 0 };
    return { x: f.x - v.w / 2 - margin, y: f.y - v.h / 2 - margin, w: v.w + 2 * margin, h: v.h + 2 * margin };
  }
  cullMargin() { const v = this.viewport(); return Math.round(Math.max(v.w, v.h) / 2); }
  // What the next draws show: the villages the view meets, half a view round it.
  recull() {
    this.drawn = cull(this.city, this.viewRect(this.cullMargin()));
    const on = new Set(this.drawn.villages.map((v) => v.vi));
    this.drawnSpots = this.talkSpots.filter((s) => on.has(s.vi));
  }
  // Whether the view (grown by `margin`) still lies inside what was culled.
  inDrawn(margin = 0) {
    const a = this.viewRect(margin), r = this.drawn.rect;
    return a.x >= r.x && a.y >= r.y && a.x + a.w <= r.x + r.w && a.y + a.h <= r.y + r.h;
  }

  // ---- the shared camera: written on a change, adopted on the clock ----------------------------------------------

  saveCamera() {
    const c = this.camera;
    const cam = JSON.stringify({ side: c.side, zoom: c.zoom, cx: c.cx, cy: c.cy });
    store.set(CAM_KEY, cam);
    store.set("story.city.side", c.side);
    store.set(SEL_KEY, this.citySel ?? "");
    SYNC.seq++;
    SYNC.cam = cam;
    SYNC.sel = this.citySel;
    this.syncSeq = SYNC.seq;
    this.camText = cam;
  }

  // Another copy (the tab or the full screen) moved the camera or picked something: take it over.
  syncShared(cx) {
    let cam = null, sel;
    if (SYNC.seq !== this.syncSeq && SYNC.cam) { cam = SYNC.cam; sel = SYNC.sel; this.syncSeq = SYNC.seq; }
    else {
      const s = store.get(CAM_KEY, null);
      if (s && s !== this.camText) { cam = s; sel = store.get(SEL_KEY, "") || null; }
    }
    if (!cam || cam === this.camText) { if (cam) this.camText = cam; return false; }
    this.camText = cam;
    this.camera = parseCamera(cam);
    this.citySel = sel ?? null;
    this.rebuildCity();
    this.refreshCity(cx, { town: true, pan: true });
    return true;
  }

  // Redraws after a change. town: the land's elements changed; pan: only where it stands; host: this view.
  refreshCity(cx, { town = false, pan = false, host = true } = {}) {
    if (this.ents) {
      if (town) this.notifyEnt(cx, this.ents.town);
      if (pan && this.ents) this.notifyEnt(cx, this.ents.pan);
    }
    if (host) this.wakeHost(cx);
  }

  notifyEnt(cx, ent) {
    try { cx.notify(ent); } catch (e) {
      this.logQ.push(`villages: a nested view is no longer valid (${String(e?.message ?? e).slice(0, 120)}); drawing the land inline`);
      this.dropEnts();
      this.wakeHost(cx);
    }
  }

  dropEnts() {
    const e = this.ents;
    this.ents = null;
    this.inline = true;
    if (e) for (const x of [e.pan, e.town]) { try { x.release(); } catch {} }
  }

  // This view's own redraw from anywhere (a nested view's handler, a talk button): the waiting task notifies with
  // this view's context. Before that task runs (tests), the caller's context.
  waker(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        await new Promise((ok) => { this.wake = ok; });
        this.wake = null;
        if (this.isShown()) cx.notify(); else this.stale = true;
      }
    });
  }
  wakeHost(cx) { if (this.wake) this.wake(); else if (cx && typeof cx.notify === "function") cx.notify(); }

  makeEnts(cx) {
    if (this.ents || this.inline || typeof cx?.new !== "function") { if (!this.ents) this.inline = true; return; }
    try {
      const town = cx.new(CityTown, { host: this.hostId });
      const pan = cx.new(CityPan, { host: this.hostId });
      this.ents = { town, pan };
    } catch (e) {
      this.logQ.push(`villages: nested views refused (${String(e?.message ?? e).slice(0, 120)}); drawing the land inline`);
      this.ents = null;
      this.inline = true;
    }
  }

  enterCity(cx, quiet = false) {
    this.mode = "city";
    if (!this.full) store.set("story.mode", "city");
    this.makeEnts(cx);
    this.rebuildCity();
    cx.spawn(async () => { await this.checkPage(); cx.notify(); });
    if (!this.cityLoaded || this.cityStale) cx.spawn(async (cx) => { await this.loadCity(cx); });
    if (!quiet) this.refreshCity(cx, { town: true, pan: true });
  }

  leaveCity(cx) {
    this.mode = "story";
    if (!this.full) store.set("story.mode", "story");
    this.rebuild(Date.now()); // the close-up takes the choices as they are now
    this.drag = null;
    this.hover = null;
    this.wakeHost(cx);
  }

  // A quarter turn: the world point in the middle stays in the middle (or the selection is brought there).
  turn(step, cx) {
    this.camera = { ...this.camera, side: sideAfter(this.camera.side, step) };
    this.rebuildCity();
    const f = this.citySel ? focusFor(this.city, this.citySel, CARD_W) : null;
    if (f) { this.setFocus(f); this.recull(); }
    this.saveCamera();
    this.refreshCity(cx, { town: true, pan: true });
  }

  // One zoom step about a point d (layer px from the middle of the view): the world point there stays there.
  zoomAt(step, d, cx) {
    const z0 = this.camera.zoom;
    const z1 = clampZoom(z0 + step);
    if (z1 === z0 || !this.city) return false;
    const c = zoomCentre(this.city.side, this.city.K, { x: this.camera.cx, y: this.camera.cy }, d, ZOOMS[z0], ZOOMS[z1]);
    this.camera = { ...this.camera, zoom: z1, cx: c.x, cy: c.y };
    this.rebuildCity();
    this.saveCamera();
    this.refreshCity(cx, { town: true, pan: true });
    return true;
  }
  zoomBy(step, cx) { return this.zoomAt(step, { x: 0, y: 0 }, cx); }

  // A press on a village's ground or name, or a row of the list: its facts, and the view flies to it.
  selectVillage(key, cx) {
    if (this.drag?.moved || Date.now() - (this.draggedAt ?? 0) < 300) return; // the end of a drag is not a click
    if (Date.now() - (this.pickedAt ?? 0) < PICK_MS) return; // a building in the same press was picked
    this.citySel = key;
    this.talk = null;
    this.talkList = false;
    this.rebuildCity();
    const f = focusFor(this.city, key, CARD_W);
    if (f) { this.setFocus(f); this.recull(); }
    this.saveCamera();
    this.refreshCity(cx, { town: true, pan: true });
  }

  selectBuilding(key, cx) {
    if (this.drag?.moved || Date.now() - (this.draggedAt ?? 0) < 300) return;
    this.pickedAt = Date.now();
    this.citySel = key;
    this.talk = null;
    this.talkList = false;
    this.rebuildCity();
    this.saveCamera();
    this.refreshCity(cx, { town: true });
  }

  closeCard(cx) {
    this.citySel = null;
    this.rebuildCity();
    this.saveCamera();
    this.refreshCity(cx, { town: true });
  }

  openBuild(cx) { this.citySel = null; this.rebuildCity(); this.saveCamera(); this.leaveCity(cx); }

  // ---- designs: the picker in place of the card (worked out here, drawn by designPanel) -----------------------------

  openPicker(cx) {
    const c = this.city && this.city.card;
    this.picker = c && c.design ? pickerOf(c, DESIGNS, CITY_KIT) : null;
    this.wakeHost(cx);
  }
  closePicker(cx) { this.picker = null; this.newDesign = null; this.designNote = null; this.wakeHost(cx); }

  // ---- new design: the panel's state (worked out when he types, drawn by newDesignPanel), Start -----------------------

  // The repo this Herdr home lives in, when it has the design tools; and the recipe names there. Off the draw.
  async findRepo() {
    try {
      const r = await exec("sh", ["-c", 'cd "$1/.." 2>/dev/null && test -f tools/story-art/designs/README.md && test -f bin/herdr-mod.mjs && pwd && ls -1 tools/story-art/designs', "repo", appHome()]);
      const out = String(r?.stdout ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
      if (!r || r.code !== 0 || !out.length || !out[0].startsWith("/")) { this.repo = null; return null; }
      this.repo = out[0];
      this.recipes = out.slice(1).filter((f) => /^[a-z0-9-]+\.json$/.test(f)).map((f) => f.slice(0, -5));
      return this.repo;
    } catch { this.repo = null; return null; }
  }

  // The two text boxes, made once (a host call: never in a draw); their text is kept across Cancel.
  ndBoxes() {
    if (this.ndStates !== null) return this.ndStates;
    this.ndStates = false;
    try {
      if (base.TextareaState && typeof base.TextareaState.new === "function") {
        const name = base.TextareaState.new({ placeholder: "A name, e.g. Market hall", rows: 1 });
        const text = base.TextareaState.new({ rows: 7, placeholder: "What kind of building it is; its walls, materials and roof; what makes each of the five sizes bigger; its colours. E.g. a timber market hall on stone arches with a red tile roof; each size adds a bay, the biggest has a clock tower; green shutters." });
        try { text.set_auto_grow?.(5, 12); } catch {}
        name.on("change", () => { if (this.newDesign) { this.newDesign.name = name.value(); this.ndWork(); this.wakeHost(); } });
        text.on("change", () => { if (this.newDesign) { this.newDesign.text = text.value(); this.ndWork(); this.wakeHost(); } });
        this.ndStates = { name, text };
      }
    } catch { this.ndStates = false; }
    return this.ndStates;
  }

  openNewDesign(cx) {
    if (!this.repo || !this.picker) return;
    const b = this.ndBoxes();
    let name = "", text = "";
    try { if (b) { name = b.name.value() ?? ""; text = b.text.value() ?? ""; } } catch {}
    this.designNote = null;
    this.newDesign = { name, text, target: "new", busy: false, note: null, check: null, preview: "", lines: [], task: "" };
    this.ndWork();
    this.wakeHost(cx);
  }
  closeNewDesign(cx) { this.newDesign = null; this.wakeHost(cx); }

  // Typing (or a test) sets the text; this works out the check, the complete text and its lines for the draw.
  ndType(field, value) {
    const nd = this.newDesign;
    if (!nd || nd.busy) return;
    nd[field === "name" ? "name" : "text"] = String(value ?? "");
    nd.note = null;
    this.ndWork();
  }
  ndWork() {
    const nd = this.newDesign;
    if (!nd) return;
    const existing = [...Object.keys(DESIGNS), ...this.recipes];
    nd.check = checkBrief({ name: nd.name, label: nd.name, description: nd.text, existing });
    nd.task = nd.check.ok ? taskFor({ name: nd.check.name, label: nd.check.label, description: nd.text, repo: this.repo }) : "";
    nd.preview = nd.task || previewTask({ name: nd.name, label: nd.name, description: nd.text, repo: this.repo });
    nd.lines = nd.preview.split("\n").slice(0, 200);
  }
  // This project's running sessions: who could do it instead of a new one.
  ndSessions() { return this.repo ? this.sessions.filter((s) => s.project === this.repo) : []; }
  ndTarget(target, cx) {
    const nd = this.newDesign;
    if (!nd || nd.busy) return;
    nd.target = target === "new" || this.ndSessions().some((s) => s.terminal === target) ? target : "new";
    nd.note = null;
    this.wakeHost(cx);
  }

  // Start, on its click only: the name and the description checked again, the text written again, the session (when
  // one is chosen) still there and not showing a prompt; then the plan runs once. A second click while it runs, or
  // after, does nothing.
  async startNewDesign(cx) {
    const nd = this.newDesign;
    if (!nd || nd.busy || !this.repo) return false;
    const say = (text) => { nd.note = { text, ok: false }; this.wakeHost(cx); return false; };
    this.ndWork();
    if (!nd.check || !nd.check.ok) return say(nd.check?.why || "The description is not ready, so nothing was started.");
    const task = taskFor({ name: nd.check.name, label: nd.check.label, description: nd.text, repo: this.repo });
    if (!task) return say("Could not write the text for the agent, so nothing was started.");
    const target = nd.target;
    if (target !== "new") {
      const s = this.ndSessions().find((x) => x.terminal === target) ?? null;
      const m = s ? messageFor(s, { text: task }, this.liveAgents()) : { ok: false, why: "That session is no longer running, so nothing was started." };
      if (!m.ok) return say(m.why);
    }
    const plan = startPlan({ name: nd.check.name, task, repo: this.repo, target });
    if (!plan.length) return say("Nothing to start: the plan came out empty.");
    nd.busy = true;
    this.wakeHost(cx);
    let fail = null;
    try {
      for (const p of plan) {
        if (p.run === "herdr") run(p.command, p.args);
        else if (p.run === "exec") {
          const r = await exec(p.args.command, p.args.argv, { timeout: p.args.timeout });
          if (!r || r.code !== 0) { fail = reasonOf(r); break; }
        } else { fail = "a step of the plan is not known"; break; }
      }
    } catch (e) { fail = String(e?.message ?? e).split("\n")[0].slice(0, 200) || "the command could not run"; }
    nd.busy = false;
    if (fail) return say(`Not started: ${fail}`);
    const name = nd.check.name;
    this.recipes = [...this.recipes, name];
    try { if (this.ndStates) { this.ndStates.name.set_value(""); this.ndStates.text.set_value(""); } } catch {}
    if (this.newDesign === nd) this.newDesign = null;
    this.designNote = { text: `Started: design ${name}`, ok: true };
    this.wakeHost(cx);
    return true;
  }

  // A tile (name) or "Use the project's design" (null): the scene shows it at once, the card comes back, and the
  // choice is saved into designs.json. Returns the save.
  pickDesign(name, cx) {
    const p = this.picker;
    if (!p) return Promise.resolve(false);
    this.cityData = { ...this.cityData, choices: applyChoice(this.cityData.choices ?? null, p.target, name) };
    this.picker = null;
    this.rebuildCity();
    this.refreshCity(cx, { town: true });
    return this.saveChoice(p.target, name);
  }

  // Read-modify-write of data/story/designs.json, off the draw: the file as it is now with this one choice changed,
  // written only if it still matches what was read (writeTextFile's expected text); a stale read is read again.
  // Saves run one after another, so two quick picks both land.
  saveChoice(target, name) {
    const file = `${this.dir}/designs.json`;
    const step = async () => {
      for (let i = 0; i < 3; i++) {
        let cur = null;
        try { cur = await readTextFile(file); } catch { cur = null; }
        const text = withChoice(cur ?? null, target, name);
        try { await writeTextFile(file, text, cur ?? null); return true; } catch {}
      }
      this.logQ.push(`design choice not saved: ${file} kept changing or could not be written`);
      return false;
    };
    this.choiceQ = (this.choiceQ ?? Promise.resolve(true)).then(step, step);
    return this.choiceQ;
  }

  hoverOn(key, over, cx) {
    if (this.drag) return;
    const next = over ? key : this.hover === key ? null : this.hover;
    if (next === this.hover) return;
    this.hover = next;
    this.wakeHost(cx);
  }

  // ---- full screen -------------------------------------------------------------------------------------------

  openFullscreen() {
    this.saveCamera();
    try { this.fsId = openOverlay({ mod: "story", kind: "dialog", width: 1, height: 1 }); } catch (e) {
      this.logQ.push(`full screen refused: ${String(e?.message ?? e).slice(0, 160)}`);
    }
  }
  closeFullscreen() {
    this.saveCamera();
    const id = this.overlayId;
    if (id) { try { closeOverlay(id); } catch {} }
  }
  onKey(e, cx) {
    if (e && (e.key === "escape" || e.keystroke === "escape")) { try { cx?.stop_propagation?.(); } catch {} this.closeFullscreen(); }
  }

  // ---- dragging and the wheel --------------------------------------------------------------------------------

  zoomSetting() { const z = Number(settings()?.zoom); return z > 0 ? z : 1; }

  dragStart(e, cx) {
    if (!this.focus) return;
    this.drag = { x0: e.position.x, y0: e.position.y, fx: this.focus.x, fy: this.focus.y, z: this.zoomSetting(), moved: false };
  }

  dragMove(e, cx) {
    const d = this.drag;
    if (!d) return;
    const dx = (e.position.x - d.x0) / d.z;
    const dy = (e.position.y - d.y0) / d.z;
    if (!d.moved && Math.abs(dx) < DRAG_PX && Math.abs(dy) < DRAG_PX) return;
    d.moved = true;
    this.setFocus({ x: d.fx - dx, y: d.fy - dy });
    if (!this.inDrawn()) { this.recull(); this.refreshCity(cx, { town: true, host: false }); } // a new stretch of land comes into reach
    this.movePan(cx);
  }

  dragEnd(_e, cx) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.moved) return;
    this.draggedAt = Date.now();
    this.saveCamera();
    if (!this.inDrawn(this.cullMargin() / 2)) { this.recull(); this.refreshCity(cx, { town: true, host: false }); }
    this.movePan(cx, true);
  }

  // The wheel zooms one step per notch (a mouse reports lines: one event, one step); a trackpad's small pixel deltas
  // add up, NOTCH_PX to a step, so one gesture is not ten steps. About the pointer.
  wheel(e, cx) {
    if (!e || !this.city) return;
    const now = Date.now();
    let step = 0;
    const lines = e.delta_lines && Number.isFinite(e.delta_lines.y) ? e.delta_lines.y : 0;
    if (lines) { step = Math.sign(lines); this.wheelAcc = 0; }
    else {
      const dy = Number(e.delta?.y) || 0;
      if (!dy) return;
      if (now - (this.wheelAt ?? 0) > WHEEL_IDLE_MS || e.touch_phase === "started" || (this.wheelAcc && Math.sign(dy) !== Math.sign(this.wheelAcc))) this.wheelAcc = 0;
      this.wheelAt = now;
      this.wheelAcc = (this.wheelAcc ?? 0) + dy;
      if (Math.abs(this.wheelAcc) < NOTCH_PX) return;
      step = Math.sign(this.wheelAcc);
      this.wheelAcc = 0;
    }
    this.zoomAt(step, this.pointerOffset(e), cx); // wheel up (positive) brings the land closer
  }

  // The pointer's offset from the middle of the view, in layer px.
  pointerOffset(e) {
    const z = this.zoomSetting();
    const v = this.viewport();
    let lp = e.local_position;
    if (!lp && e.bounds && e.position) lp = { x: e.position.x - e.bounds.x, y: e.position.y - e.bounds.y };
    if (!lp || !Number.isFinite(lp.x) || !Number.isFinite(lp.y)) return { x: 0, y: 0 };
    return { x: lp.x / z - v.w / 2, y: lp.y / z - v.h / 2 };
  }

  // The land stands somewhere else: with the nested views only CityPan redraws (one element); inline, this view
  // redraws at most every PAN_MS (and once more at the end).
  movePan(cx, last = false) {
    if (this.ents) { this.panDraws++; this.notifyEnt(cx, this.ents.pan); return; }
    const now = Date.now();
    if (last || now - (this.panAt ?? 0) >= PAN_MS) {
      this.panAt = now;
      this.panDraws++;
      cx.notify();
      return;
    }
    if (this.panTimer) return;
    this.panTimer = cx.timer.after(PAN_MS - (now - this.panAt), (cx) => { this.panTimer = null; this.panAt = Date.now(); this.panDraws++; cx.notify(); });
  }

  // ---- talking: the sessions (off the draw), the panel, the send -----------------------------------------------

  // The Next steps folder: a change marks the sessions stale; the clock works them out at most once a second.
  watchTalk(cx) {
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", this.nextDir]).catch(() => null);
      for (;;) {
        const changed = await watchFolder(this.nextDir).catch(() => null);
        if (!changed) await cx.sleep(this.isShown() ? 5000 : 15000);
        this.talkDirty = true;
      }
    });
  }

  liveAgents() { try { const a = agents(); return Array.isArray(a) ? a : []; } catch { return []; } }

  // The Next steps records (<key>.json, not .act / .plan), parsed when their text changed; agents() read here.
  async loadTalk(cx) {
    if (this.talkBusy) return;
    this.talkBusy = true;
    this.talkDirty = false;
    this.talkAt = Date.now();
    try {
      const ls = await Promise.resolve(exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -1 -- *.json 2>/dev/null; true', "ls", this.nextDir])).catch(() => null);
      const names = String(ls?.stdout ?? "").split("\n").map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_.-]+\.json$/.test(s) && !/\.(act|plan)\.json$/.test(s));
      const texts = await Promise.all(names.map((f) => Promise.resolve(readTextFile(`${this.nextDir}/${f}`)).then((t) => t ?? null, () => null)));
      const raw = {}, parsed = {};
      names.forEach((f, i) => {
        const k = f.slice(0, -".json".length);
        raw[k] = texts[i];
        if (this.next.raw[k] === texts[i] && k in this.next.parsed) { parsed[k] = this.next.parsed[k]; return; }
        let v = null;
        try { v = texts[i] ? JSON.parse(texts[i]) : null; } catch {}
        parsed[k] = v;
      });
      this.next = { raw, parsed };
      this.workTalk(cx, Date.now());
    } finally { this.talkBusy = false; }
  }

  // The sessions from what is kept (and agents() read now): bubbles, where they stand, the panel's draft.
  workTalk(cx, now = Date.now()) {
    const states = { ...(this.cityData.states ?? {}) };
    if (this.key && this.data.state) states[this.key] = this.data.state;
    const bps = [...(Array.isArray(this.cityData.blueprints) ? this.cityData.blueprints : [])];
    if (this.data.blueprint) bps.push(this.data.blueprint);
    const nextSteps = Object.fromEntries(Object.entries(this.next.parsed).filter((e) => e[1] && typeof e[1] === "object"));
    const sessions = sessionsOf({ agents: this.liveAgents(), nextSteps, states, blueprints: bps, city: this.cityData.city, now });
    const sig = sessions.map((s) => `${s.terminal}|${s.mood}|${s.says}|${s.build}|${s.project}|${s.question ? s.question.text + s.question.choices.length : ""}|${s.prompt}`).join("\n");
    if (sig === this.talkSig) return false;
    this.talkSig = sig;
    this.sessions = sessions;
    this.bubbleOf = Object.fromEntries(sessions.map((s) => [s.terminal, bubbleFor(s)]));
    if (this.talk && this.draftText.trim()) this.draftChanged(this.draftText);
    this.placeTalk();
    const on = new Set(this.drawn.villages.map((v) => v.vi));
    this.drawnSpots = this.talkSpots.filter((s) => on.has(s.vi));
    this.refreshCity(cx, { town: true });
    return true;
  }

  // Where each session's bubble stands: over its build, else over its project's hall; one dot per village far out.
  placeTalk() {
    const m = this.city;
    const spots = [];
    const need = new Set();
    const stacked = {};
    if (m && !m.empty) {
      for (const s of this.sessions) {
        let key = s.build ? buildingKey(s.build) : null;
        if (!key || !m.boxOf[key]) key = s.project ? m.hallOf[s.project] ?? null : null;
        const box = key ? m.boxOf[key] : null;
        if (!box) continue;
        const k = stacked[key] = (stacked[key] ?? -1) + 1;
        spots.push({ terminal: s.terminal, x: Math.round(box.x + box.w / 2), y: box.y - k * 24, vi: box.vi, s });
        if (s.mood === "needs-you") need.add(box.vi);
      }
    }
    this.talkSpots = spots;
    this.needVi = need;
  }

  talkSession() { return this.talk ? this.sessions.find((s) => s.terminal === this.talk.terminal) ?? null : null; }

  openTalk(terminal) {
    if (!this.sessions.some((s) => s.terminal === terminal)) return;
    if (this.talk?.terminal !== terminal) this.setDraft("");
    this.talk = { terminal };
    this.talkList = false;
    this.talkNote = null;
  }
  closeTalk() { this.talk = null; this.talkList = false; this.talkNote = null; }
  toggleSessions() { if (this.talkList || this.talk) this.closeTalk(); else { this.talkList = true; this.talkDirty = true; } }

  setDraft(text) {
    try { this.draftState?.set_value(text); } catch {}
    this.draftChanged(text);
  }
  // What Send would type: worked out when the text changes (agents() read here, never in a draw).
  draftChanged(text) {
    this.draftText = String(text ?? "");
    const cur = this.talkSession();
    this.draftMsg = cur && this.draftText.trim() ? messageFor(cur, { text: this.draftText }, this.liveAgents()) : null;
  }

  // An explicit click on a choice or Send for the session the panel shows (`terminal`, as drawn). Nothing is typed
  // unless the panel still shows that session, talk.js agrees, and the message is for that very terminal.
  async sendFromPanel(terminal, input) {
    if (this.sending) return false;
    if (!this.talk || this.talk.terminal !== terminal) { this.talkNote = { text: "The panel changed before the click, so nothing was sent.", ok: false }; this.wakeHost(); return false; }
    if (input && input.text != null && !String(input.text).trim()) return false; // an empty box sends nothing
    const cur = this.sessions.find((s) => s.terminal === terminal) ?? null;
    const m = cur ? messageFor(cur, input, this.liveAgents()) : { ok: false, why: "This session is gone, so nothing was sent." };
    const plan = m.ok && m.terminal === terminal ? sendPlan(m) : [];
    if (!plan.length) { this.talkNote = { text: m.why || "Nothing was sent.", ok: false }; this.wakeHost(); return false; }
    this.sending = true;
    this.talkNote = null;
    this.wakeHost();
    let fail = null;
    try {
      for (const p of plan) {
        const r = await exec(p.args.command, p.args.argv, { timeout: p.args.timeout });
        if (!r || r.code !== 0) { fail = reasonOf(r); break; }
      }
    } catch (e) { fail = String(e?.message ?? e).split("\n")[0].slice(0, 200) || "the command could not run"; }
    this.sending = false;
    this.talkNote = fail ? { text: `Not sent: ${fail}`, ok: false } : { text: `Sent to ${cur.name || terminal}`, ok: true };
    if (!fail && input && input.text != null && this.talk?.terminal === terminal) this.setDraft("");
    this.talkDirty = true;
    this.wakeHost();
    return !fail;
  }

  // "Go to its terminal": the tab of that terminal, its Agent view (as the Next steps panel and the viewbar do).
  goTo(terminal) {
    run("agent.focus", { terminal });
    run("viewbar.agent");
    if (this.full) this.closeFullscreen();
  }

  // ---- the draw: guarded, timed, cheap ----------------------------------------------------------------------

  render(cx) {
    this.drawing = Date.now();
    const t0 = clock();
    this.draws++;
    let el;
    try { el = this.draw(cx); this.fail = null; } catch (e) {
      if (checking()) throw e; // `herdr-app check` must see a broken draw, not the in-view notice
      el = this.failed(e);
    }
    const took = clock() - t0;
    this.lastMs = took;
    if (took > SLOW_MS && Date.now() - (this.slowAt ?? 0) > 10000) {
      this.slowAt = Date.now();
      this.logQ.push(`slow draw: ${took.toFixed(1)} ms, ${this.what()}`);
    }
    this.drawing = 0;
    return el;
  }

  what() {
    const m = this.model;
    if (this.mode === "city" && this.city) {
      const c = this.city;
      return `city, side ${c.side}, zoom ${c.f}, ${c.count} buildings, ${c.images.length} images, ${this.ents ? "nested views" : "inline"}, ${this.panDraws} pan redraws, ${this.draws} draws`;
    }
    return `key ${this.key ?? "-"}, ${m.empty ? "empty" : `${m.layers.length} layers, ${m.rows.length} rows`}, builder ${m.builder ? `${m.builder.anim}/${m.builder.frames.length}` : "none"}, motion ${this.motion}, factor ${this.placed?.f}, ${this.draws} draws`;
  }

  // A render Herdr cut short never finished: `drawing` stays set, the clock sees it, logs it and draws again.
  heal(cx) {
    if (!this.drawing || Date.now() - this.drawing < 300) return;
    const ms = Date.now() - this.drawing;
    this.drawing = 0;
    this.logQ.push(`render cut short, noticed after ${ms} ms, ${this.what()}`);
    this.flushLog();
    cx.notify();
  }

  flushLog() {
    const lines = this.logQ.splice(0);
    if (!lines.length) return;
    const text = lines.map((l) => `${new Date().toISOString()} ${l}`).join("\n");
    try {
      Promise.resolve(exec("sh", ["-c", 'printf "%s\\n" "$1" >> "$2"; n=$(wc -l < "$2"); [ "$n" -gt 800 ] && tail -n 400 "$2" > "$2.tmp" && mv "$2.tmp" "$2"; true', "log", text, `${appHome()}/data/story-render.log`])).catch(() => null);
    } catch {}
  }

  failed(e) {
    const t = theme();
    const text = String(e?.message ?? e).split("\n")[0].slice(0, 300);
    this.fail = text;
    if (Date.now() - (this.failAt ?? 0) > 10000) { this.failAt = Date.now(); this.logQ.push(`draw failed: ${text}`); }
    return v_flex().id("story-root").size_full().bg(t.background).p(12).gap(6)
      .child(div().text_size(13).text_color(t.foreground).child("The Build view could not be drawn."))
      .child(div().text_size(12).text_color(t.muted).child(text));
  }

  draw(cx) {
    const t = theme();
    // focus moved to another tab or agent: find the terminal again, after this draw
    const f = focused();
    const sig = `${f?.tab ?? ""}|${f?.terminal ?? ""}`;
    if (sig !== this.focusSig) { this.focusSig = sig; if (!checking()) cx.timer.after(0, (cx) => this.rescope(cx)); }
    const inner = this.mode === "city" && this.city ? this.drawCity(t) : this.drawStory(t);
    return this.full ? this.fullFrame(t, inner) : inner;
  }

  drawStory(t) {
    const m = this.model;
    const p = this.placed;
    return v_flex().id("story-root").size_full().bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => this.onSize(size, cx))
      .child(h_flex().flex_1().min_h(0).w_full()
        .child(this.list(t, m))
        .child(div().flex_1().min_w(0).h_full().relative().overflow_hidden().flex().items_center().justify_center()
          .child(this.scene(t, m, p))
          .child(this.corner(t, m))
          .when(m.empty && !this.demo, (e) => e.child(this.emptyAction(t)))
          .when(Boolean(this.talk || this.talkList), (e) => e.child(this.talkSide(t)))))
      .child(div().h(STATUS_H).flex_none().w_full().px(10).pt(5).text_size(12).truncate().border_t_1().border_color(t.border).text_color(m.empty ? t.muted : t.foreground).child(m.status))
      .when(this.debug, (e) => e.child(div().h(DEBUG_H).flex_none().px(10).text_size(11).text_color(t.dim)
        .child(`draws ${this.draws} · last draw ${this.lastMs.toFixed(2)} ms · motion ${this.motion} · factor ${p.f} · ${this.pose?.anim ?? "-"}`)));
  }

  list(t, m) {
    const col = v_flex().w(LIST_W).flex_none().h_full().p(8).gap(3).border_r_1().border_color(t.border).overflow_hidden();
    if (m.empty) return col.child(div().text_size(12).text_color(t.muted).child("No blueprint"));
    return col
      .child(div().text_size(13).font_semibold().truncate().child(m.title || "Untitled build"))
      .child(div().text_size(11).text_color(t.muted).pb(4).child(m.archetype && m.archetype !== m.design ? `${m.design} (the build would get a ${m.archetype})` : m.design))
      .children(m.rows.map((r) => h_flex().id(`story-row-${r.id}`).gap(6).px(4).py(2).rounded(4).cursor_pointer()
        .when(r.selected, (e) => e.bg(t.selected)).hover((s) => s.bg(r.selected ? t.selected : t.hover))
        .tooltip(`${r.name} · ${r.kind} · ${r.label}`)
        .on_click((_e, cx) => this.select(r.id, cx))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(r.mark === "stuck" ? t.blocked : r.mark === "done" ? t.foreground : t.muted).child(`${r.glyph} ${r.name} · ${r.kind}`))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(r.numbers))
        .child(div().flex_none().w(34).h(4).rounded(2).bg(t.border)
          .child(div().h(4).rounded(2).w(Math.round((34 * (r.percent ?? 0)) / 100)).bg(r.mark === "stuck" ? t.blocked : r.mark === "done" ? t.done : t.working)))));
  }

  scene(t, m, p) {
    const kids = [];
    const b = p.builder;
    for (let i = 0; i < p.layers.length; i++) {
      if (b && b.at === i) kids.push(this.builder(b));
      const l = p.layers[i];
      kids.push(image(l.file).absolute().left(l.x).top(l.y).w(l.w).h(l.h)
        .when(l.hot, (e) => e.loop("opacity", { from: 0.55, to: 1, period: 1400 })));
    }
    if (b && b.at >= p.layers.length) kids.push(this.builder(b));
    // what this terminal's session says, over the builder (it walks with him: the same anchor transitions)
    const mine = b && this.key ? this.sessions.find((s) => keyOf(s.terminal) === this.key) : null;
    if (mine && this.bubbleOf[mine.terminal]) kids.push(this.anchor(b, "story-bubble").child(div().absolute().left(-Math.round(BUBBLE_W / 2)).top(b.fy - 30).w(BUBBLE_W).flex().justify_center()
      .child(bubble(t, this.bubbleOf[mine.terminal], mine, this.handlers))));
    for (const h of p.hotspots) {
      kids.push(div().id(`story-part-${h.slot}`).absolute().left(h.x).top(h.y).w(h.w).h(h.h).cursor_pointer().tooltip(h.tip)
        .on_click((_e, cx) => this.select(h.comp, cx)));
    }
    if (b) kids.push(this.anchor(b, "story-builder-hit").child(div().id("story-builder-click").absolute().left(b.fx).top(b.fy).w(b.fw).h(b.fh)
      .cursor_pointer().tooltip("Back to the agent").on_click(() => this.toAgent())));
    return div().id("story-scene").relative().flex_none().w(p.W).h(p.H).children(kids);
  }

  // The World of Codecraft unit skeleton: a 0x0 feet anchor whose left/top always declare a linear transition (GPUI
  // animates only changes made after the transition exists), the frames hung from it.
  anchor(b, id) {
    const dur = b.walkMs > 0 ? Math.max(16, Math.round(b.walkMs)) : 16;
    return div().id(id).absolute().left(b.x).top(b.y).w(0).h(0)
      .transition("left", { duration: dur, easing: "linear" }).transition("top", { duration: dur, easing: "linear" });
  }

  builder(b) {
    const n = b.frames.length;
    const box = div().absolute().left(b.fx).top(b.fy).w(b.fw).h(b.fh);
    let frames;
    if (this.motion === "still" || n < 2) frames = [image(b.frames[0].file).absolute().left(0).top(0).w(b.fw).h(b.fh)];
    else if (this.motion === "tick") {
      const k = pingpong(n, this.frame);
      frames = b.frames.map((fr, i) => image(fr.file).absolute().left(0).top(0).w(b.fw).h(b.fh).opacity(i === k ? 1 : 0));
    } else {
      // the band trick: every loop starts on the same render (ids carry the pose), so they stay in step
      const period = b.period;
      frames = b.frames.map((fr, i) => {
        let img = image(fr.file).id(`sb-${b.key}-${i}`).absolute().left(0).top(0).w(b.fw).h(b.fh);
        if (fr.inner) img = img.loop("opacity", { from: fr.inner.from, to: fr.inner.to, period, easing: "linear" });
        if (!fr.outer) return img;
        return div().id(`sbo-${b.key}-${i}`).absolute().left(0).top(0).w(b.fw).h(b.fh)
          .loop("opacity", { from: fr.outer.from, to: fr.outer.to, period, easing: "linear" }).child(img);
      });
    }
    return this.anchor(b, "story-builder").child(box.children(frames));
  }

  // A quiet text button of the corner facts: faint colour, no border, pointer, a tooltip in plain words.
  quiet(t, id, label, tip, onClick) {
    return div().id(id).flex_none().cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.foreground))
      .tooltip(tip).on_click((_e, cx) => onClick(cx)).child(label);
  }

  // The empty state's clear button, under the sentence's place at the foot of the scene.
  emptyAction(t) {
    return div().absolute().left(0).bottom(10).w_full().flex().justify_center()
      .child(div().id("story-demo-empty").cursor_pointer().px(14).py(6).rounded(6).border_1().border_color(t.border).text_size(13).text_color(t.foreground)
        .hover((s) => s.bg(t.hover)).tooltip("Play six moments of a build")
        .on_click((_e, cx) => { this.startDemo(cx); cx.notify(); })
        .child("Watch a demo build"));
  }

  corner(t, m) {
    const row = h_flex().absolute().top(8).right(10).gap(8).items_center().text_size(11).text_color(t.muted);
    if (!m.empty) {
      const lamp = m.corner.lantern === "green" ? t.done : m.corner.lantern === "red" ? t.blocked : t.dim;
      row.child(div().child(`${m.archetype ?? m.design} · ${m.corner.built} of ${m.corner.planned} parts built`))
        .child(div().id("story-lantern").w(8).h(8).rounded(4).bg(lamp)
          .tooltip(m.corner.lantern === "green" ? "Last test run passed" : m.corner.lantern === "red" ? "Last test run failed" : "No test run yet")
          .when(m.corner.lantern === "red", (e) => e.loop("opacity", { from: 0.35, to: 1, period: 900 })));
    }
    return row
      .when(Boolean(this.demo), (e) => e.child(this.quiet(t, "story-demo-stop", "Stop demo", "End the demo and show the real state", (cx) => { this.stopDemo(cx); cx.notify(); })))
      .when(!this.demo, (e) => e.child(this.quiet(t, "story-demo-start", "Demo", "Play six moments of a build", (cx) => { this.startDemo(cx); cx.notify(); })))
      .child(this.quiet(t, "story-debug-toggle", "Draw count", "Show how often this view redraws", (cx) => { this.toggleDebug(); cx.notify(); }))
      .child(this.quiet(t, "talk-sessions", "Sessions", "The running sessions: what each says and asks", (cx) => { this.toggleSessions(); cx.notify(); }))
      .when(!this.full, (e) => e.child(this.quiet(t, "build-fullscreen", "Full screen", "BuildGame over the whole window (Esc closes it)", () => this.openFullscreen())))
      .child(this.quiet(t, "city-open", "Villages", "Zoom out to the villages: a village per project, its builds as buildings", (cx) => this.enterCity(cx)));
  }
  // ---- the villages' draw: maps this.city and this.drawn (citymodel.js) to elements, nothing else ------------------

  // A nested view's render: guarded and timed like render().
  nested(kind, cx) {
    const t0 = clock();
    let el;
    try { el = kind === "town" ? this.townElement() : this.panElement(); } catch (e) {
      if (checking()) throw e;
      const text = String(e?.message ?? e).split("\n")[0].slice(0, 300);
      this.fail = text;
      if (Date.now() - (this.failAt ?? 0) > 10000) { this.failAt = Date.now(); this.logQ.push(`villages ${kind} draw failed: ${text}`); }
      el = div();
    }
    const took = clock() - t0;
    if (took > SLOW_MS && Date.now() - (this.slowAt ?? 0) > 10000) { this.slowAt = Date.now(); this.logQ.push(`slow villages ${kind} draw: ${took.toFixed(1)} ms, ${this.what()}`); }
    return el;
  }

  drawCity(t) {
    const m = this.city;
    const shownText = (this.hover && m.hoverText[this.hover]) || m.status;
    const side = this.talk || this.talkList;
    return v_flex().id("story-root").size_full().bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => this.onSize(size, cx))
      .child(h_flex().flex_1().min_h(0).w_full()
        .child(this.cityList(t, m))
        .child(div().id("city-view").flex_1().min_w(0).h_full().relative().overflow_hidden().bg(m.grass)
          .when(!this.drag?.moved, (e) => e.cursor_grab()).when(Boolean(this.drag?.moved), (e) => e.cursor_grabbing())
          .on_size_change((size, cx) => {
            const z = this.zoomSetting();
            const w = Math.round(size.width / z), h = Math.round(size.height / z);
            if (this.vp && this.vp.w === w && this.vp.h === h) return;
            this.vp = { w, h };
            this.recull();
            this.refreshCity(cx, { town: true, pan: true, host: !this.ents });
          })
          .on_mouse_down("left", (e, cx) => this.dragStart(e, cx))
          .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
          .on_window_mouse_up("left", (e, cx) => this.dragEnd(e, cx))
          .on_scroll_wheel((e, cx) => this.wheel(e, cx))
          .child(this.ents ? this.ents.pan : this.panElement())
          .when(m.empty, (e) => e.child(div().absolute().left(0).bottom(14).w_full().flex().justify_center()
            .child(div().px(12).py(5).rounded(6).bg(t.background).text_size(13).text_color(t.muted).child(m.status))))
          .child(this.cityCorner(t, m))
          .when(Boolean(side), (e) => e.child(this.talkSide(t)))
          .when(!side && Boolean(m.card), (e) => e.child(this.picker && this.picker.key === m.card.key
            ? (this.newDesign ? this.newDesignPanel(t, this.newDesign) : this.designPanel(t, this.picker)) : this.card(t, m.card)))))
      .child(div().h(STATUS_H).flex_none().w_full().px(10).pt(5).text_size(12).truncate().border_t_1().border_color(t.border)
        .text_color(m.empty ? t.muted : t.foreground).child(shownText))
      .when(this.debug, (e) => e.child(div().h(DEBUG_H).flex_none().px(10).text_size(11).text_color(t.dim)
        .child(`draws ${this.draws} · last draw ${this.lastMs.toFixed(2)} ms · pan redraws ${this.panDraws} · ${this.ents ? "nested views" : "inline"} · zoom ${m.f} · ${this.drawn.villages.length} of ${m.count} villages, ${this.drawn.images.length} images drawn`)));
  }

  // Where the land stands: one element (with the land, a nested view, inside it).
  panElement() {
    const m = this.city;
    const v = this.viewport();
    const f = this.focus ?? m.centre;
    return div().id("city-pan").absolute().left(Math.round(v.w / 2 - f.x)).top(Math.round(v.h / 2 - f.y)).w(m.W).h(m.H)
      .child(this.ents ? this.ents.town : this.townElement());
  }

  // The land as culled: every image back to front, the woods' words (close up), each village's ground as a click
  // area, the buildings' click areas with their names (close up), the bubbles (close up), the villages' names on top.
  townElement() {
    const m = this.city;
    const d = this.drawn;
    const t = theme();
    const kids = [];
    for (const im of d.images) {
      let e = image(im.file).absolute().left(im.x).top(im.y).w(im.w).h(im.h);
      if (im.opacity !== 1) e = e.opacity(im.opacity);
      if (im.pulse) e = e.loop("opacity", { from: 0.6, to: 1, period: 1400 });
      kids.push(e);
    }
    for (const w of d.words) {
      kids.push(div().absolute().left(w.x - 50).top(w.y - 10).w(100).text_center().text_size(11).text_color("#1d2a12").child(w.text));
    }
    for (const v of d.villages) {
      const h = v.hit;
      kids.push(div().id(h.id).absolute().left(h.x).top(h.y).w(h.w).h(h.h).tooltip(v.tip)
        .on_click((_e, cx) => this.selectVillage(v.key, cx))
        .on_hover((over, cx) => this.hoverOn(v.key, over, cx)));
    }
    for (const h of d.hits) {
      kids.push(div().id(h.id).absolute().left(h.x).top(h.y).w(h.w).h(h.h).cursor_pointer().tooltip(h.tip)
        .on_click((_e, cx) => this.selectBuilding(h.key, cx))
        .on_hover((over, cx) => this.hoverOn(h.key, over, cx))
        .child(div().absolute().left(-40).top(-14).w(h.w + 80).text_center().text_size(11)
          .text_color(h.selected ? t.foreground : "#1d2a12").when(h.selected, (e) => e.font_semibold()).child(h.label)));
    }
    if (!m.far) {
      for (const s of this.drawnSpots) {
        const b = this.bubbleOf[s.terminal];
        if (!b) continue;
        kids.push(div().absolute().left(s.x - Math.round(BUBBLE_W / 2)).top(s.y - 30).w(BUBBLE_W).flex().justify_center()
          .child(bubble(t, b, s.s, this.handlers)));
      }
    }
    for (const v of d.villages) {
      const n = v.name_at;
      const need = m.far && this.needVi.has(v.vi);
      kids.push(h_flex().id(n.id).absolute().left(n.x - 110).top(n.y).w(220).justify_center().cursor_pointer().tooltip(v.tip)
        .on_click((_e, cx) => this.selectVillage(v.key, cx))
        .child(h_flex().gap(4).items_center().px(6).rounded(4).bg(v.selected ? t.background : "#f3ead8cc").text_size(12)
          .text_color(v.selected ? t.foreground : "#1d2a12").when(v.selected, (e) => e.font_semibold())
          .when(need, (e) => e.child(div().id(`talk-need-${v.vi}`).size(7).flex_none().rounded(4).bg(t.accent ?? t.blocked)))
          .child(v.label)));
    }
    return div().id("city-town").relative().w(m.W).h(m.H).children(kids);
  }

  cityList(t, m) {
    const col = v_flex().id("city-list").w(LIST_W).flex_none().h_full().p(8).gap(2).border_r_1().border_color(t.border).overflow_y_scroll();
    col.child(div().text_size(13).font_semibold().pb(4).child(m.rows.length ? `Villages · ${m.rows.length}` : "Villages"));
    if (!m.rows.length) return col.child(div().text_size(12).text_color(t.muted).child(m.status));
    return col.children(m.rows.map((r) => v_flex().id(r.id).px(4).py(2).rounded(4).cursor_pointer()
      .when(r.selected, (e) => e.bg(t.selected)).hover((s) => s.bg(r.selected ? t.selected : t.hover))
      .on_click((_e, cx) => { this.draggedAt = 0; this.selectVillage(r.key, cx); })
      .child(div().truncate().text_size(12).child(r.name))
      .child(div().truncate().text_size(11).text_color(t.dim).child(r.detail))));
  }

  cityCorner(t, m) {
    const z = this.camera.zoom;
    const btn = (id, label, tip, on, enabled = true) => div().id(id).flex_none().cursor_pointer()
      .text_color(enabled ? t.foreground : t.dim).hover((s) => s.text_color(enabled ? t.accent ?? t.foreground : t.dim))
      .tooltip(tip).on_click((_e, cx) => on(cx)).child(label);
    return v_flex().id("city-corner").absolute().top(8).left(10).gap(3).px(8).py(5).rounded(6).bg(t.background).text_size(11)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().gap(10).items_center()
        .child(btn("city-back", "Back to the build", "Close up on this terminal's build", (cx) => this.leaveCity(cx)))
        .child(btn("city-turn-left", "Turn left", "A quarter turn to the left", (cx) => this.turn(-1, cx)))
        .child(btn("city-turn-right", "Turn right", "A quarter turn to the right", (cx) => this.turn(1, cx)))
        .child(btn("city-zoom-out", "Zoom out", "One step further away (or the wheel)", (cx) => this.zoomBy(-1, cx), z > 0))
        .child(btn("city-zoom-in", "Zoom in", "One step closer (or the wheel)", (cx) => this.zoomBy(1, cx), z < ZOOMS.length - 1))
        .when(this.pageThere, (e) => e.child(btn("city-3d", "3D", "Open BuildGame in 3D in your browser: free 360 view", (cx) => { this.open3d(cx); })))
        .child(btn("talk-sessions", "Sessions", "The running sessions: what each says and asks", (cx) => { this.toggleSessions(); this.wakeHost(cx); }))
        .when(!this.full, (e) => e.child(btn("build-fullscreen", "Full screen", "BuildGame over the whole window (Esc closes it)", () => this.openFullscreen())))
        .child(this.quiet(t, "story-debug-toggle", "Draw count", "Show how often this view redraws", (cx) => { this.toggleDebug(); cx.notify(); })))
      .child(div().text_color(t.muted).child(m.corner.join("   ·   ")));
  }

  card(t, c) {
    return v_flex().id("city-card").absolute().top(0).right(0).h_full().w(CARD_W).p(12).gap(4).bg(t.background).border_l_1().border_color(t.border)
      .overflow_y_scroll().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().child(c.title))
        .child(div().id("city-card-close").flex_none().cursor_pointer().px(6).text_color(t.muted).hover((s) => s.text_color(t.foreground))
          .tooltip("Close the facts").on_click((_e, cx) => this.closeCard(cx)).child("Close")))
      .child(div().text_size(11).text_color(t.dim).pb(4).truncate().child(c.root))
      .children(c.rows.map((r) => h_flex().gap(8).items_start().text_size(12)
        .child(div().w(96).flex_none().text_color(t.muted).child(r.label))
        .child(div().flex_1().min_w(0).child(r.value))
        .when(Boolean(r.design && c.design), (e) => e.child(div().id("design-change").flex_none().cursor_pointer().px(6).rounded(4).border_1().border_color(t.border)
          .text_size(11).hover((s) => s.bg(t.hover)).tooltip(c.design.kind === "build" ? "Choose the design of this build" : "Choose the design of this project's buildings")
          .on_click((_e, cx) => this.openPicker(cx)).child("Change")))))
      .when(c.kind === "building" && Boolean(c.village), (e) => e.child(div().id("city-card-village").mt(6).cursor_pointer().text_size(12).text_color(t.muted)
        .hover((s) => s.text_color(t.foreground)).tooltip("The facts of this building's village")
        .on_click((_e, cx) => { this.draggedAt = 0; this.pickedAt = 0; this.selectVillage(c.village, cx); }).child("Its village")))
      .when(c.ownBuild, (e) => e.child(div().id("city-card-build").mt(8).px(12).py(5).rounded(6).border_1().border_color(t.border)
        .cursor_pointer().text_size(13).hover((s) => s.bg(t.hover)).tooltip("Back to this terminal's build, close up")
        .on_click((_e, cx) => this.openBuild(cx)).child("Open its build")));
  }

  // The design picker in place of the card: one tile per design (its picture at this building's tier, from side s,
  // and its label; the current one marked), "Use the project's design" for a build with a choice of its own, Back.
  designPanel(t, p) {
    const tile = (d) => v_flex().id(d.id).w(PIC_W + 8).p(4).gap(2).rounded(6).cursor_pointer().border_1()
      .border_color(d.current ? t.accent ?? t.foreground : t.border).when(d.current, (e) => e.bg(t.selected))
      .hover((s) => s.bg(d.current ? t.selected : t.hover)).tooltip(d.current ? `${d.label}: the design it has now` : `Build it as ${d.label}`)
      .on_click((_e, cx) => { this.pickDesign(d.name, cx); })
      .child(div().relative().w(PIC_W).h(PIC_H).when(Boolean(d.pic), (e) => e.child(image(d.pic.path).absolute().left(d.pic.x).top(d.pic.y).w(d.pic.w).h(d.pic.h))))
      .child(div().text_size(12).text_center().truncate().when(d.current, (e) => e.font_semibold()).child(d.current ? `${d.label} (now)` : d.label));
    return v_flex().id("design-picker").absolute().top(0).right(0).h_full().w(CARD_W).p(12).gap(8).bg(t.background).border_l_1().border_color(t.border)
      .overflow_y_scroll().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).text_size(13).font_semibold().child(p.title))
        .child(div().id("design-back").flex_none().cursor_pointer().px(6).text_color(t.muted).hover((s) => s.text_color(t.foreground))
          .tooltip("Back to the facts, nothing changed").on_click((_e, cx) => this.closePicker(cx)).child("Back")))
      .when(Boolean(p.missing), (e) => e.child(div().text_size(11).text_color(t.muted).child(`"${p.missing}" is not in the kit; it is drawn as the cottage.`)))
      .when(Boolean(this.designNote), (e) => e.child(div().id("design-note").px(8).py(4).rounded(6).border_1().border_color(this.designNote.ok ? t.border : t.blocked)
        .text_size(12).text_color(this.designNote.ok ? t.foreground : t.blocked).child(this.designNote.text)))
      .child(h_flex().flex_wrap().gap(8).children(p.tiles.map(tile))
        .when(Boolean(this.repo), (e) => e.child(v_flex().id(NEW_TILE.id).w(PIC_W + 8).h(PIC_H + 28).p(4).gap(2).rounded(6).cursor_pointer().border_1().border_color(t.border)
          .items_center().justify_center().hover((s) => s.bg(t.hover)).tooltip("Describe a new building; an agent session makes it. Nothing starts until you click Start.")
          .on_click((_e, cx) => this.openNewDesign(cx))
          .child(div().text_size(22).text_color(t.dim).child("+")).child(div().text_size(12).child(NEW_TILE.label)))))
      .when(p.kind === "build" && p.own, (e) => e.child(div().id("design-inherit").mt(4).px(12).py(5).rounded(6).border_1().border_color(t.border)
        .cursor_pointer().text_size(12).hover((s) => s.bg(t.hover)).tooltip("Drop this build's own choice")
        .on_click((_e, cx) => { this.pickDesign(null, cx); }).child("Use the project's design")));
  }

  // "New design…": the name, the description, who does it, the complete text the agent gets, what Start does, Start.
  // Drawn from what ndWork kept; nothing is worked out, read or run here.
  newDesignPanel(t, nd) {
    const c = nd.check ?? { ok: false, why: "", name: "" };
    const sessions = this.ndSessions();
    const chosen = nd.target === "new" ? null : sessions.find((s) => s.terminal === nd.target) ?? null;
    const gone = nd.target !== "new" && !chosen;
    const can = c.ok && !nd.busy && !gone && Boolean(this.repo);
    const why = gone ? "That session is no longer running: choose another." : nd.note ? nd.note.text : !c.ok ? c.why : "";
    const label = (text) => div().pt(6).text_size(10.5).font_semibold().text_color(t.muted).child(text.toUpperCase());
    const box = (id, state, text, minH, tip) => div().id(id).w_full().px(8).py(4).rounded(8).border_1().border_color(t.border).bg(t.background).tooltip(tip)
      .child(state && typeof base.Textarea?.new === "function" ? base.Textarea.new(state).w_full().border_0().bg(t.background).text_size(12.5).text_color(t.foreground)
        : div().w_full().min_h(minH).text_size(12.5).text_color(text ? t.foreground : t.dim).child(text ? text.slice(0, 300) : "(type here)"));
    const choice = (id, title, sub, on) => h_flex().id(id).w_full().px(8).py(4).gap(8).items_center().rounded(6).border_1()
      .border_color(on ? t.accent ?? t.foreground : t.border).when(on, (e) => e.bg(t.selected)).when(!nd.busy, (e) => e.cursor_pointer().hover((s) => s.bg(on ? t.selected : t.hover)))
      .on_click((_e, cx) => this.ndTarget(id === "design-new-target-new" ? "new" : id.slice("design-new-target-".length), cx))
      .child(div().size(8).flex_none().rounded(4).border_1().border_color(t.muted).when(on, (e) => e.bg(t.accent ?? t.foreground)))
      .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(12.5).child(title)).when(Boolean(sub), (e) => e.child(div().truncate().text_size(11).text_color(t.dim).child(sub))));
    const btn = (id, text, enabled, tip, onClick) => {
      let el = h_flex().id(id).h(28).px(12).flex_none().items_center().justify_center().rounded(7).border_1().border_color(t.border).text_size(12.5)
        .bg(enabled ? t.background : t.raised ?? t.background).text_color(enabled ? t.foreground : t.dim).tooltip(tip).child(text);
      if (enabled) el = el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx));
      return el;
    };
    const boxes = this.ndStates || null;
    return v_flex().id("design-new-panel").absolute().top(0).right(0).h_full().w(CARD_W).p(12).gap(5).bg(t.background).border_l_1().border_color(t.border)
      .overflow_y_scroll().text_color(t.foreground).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).text_size(14).font_semibold().child("New design"))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("an agent makes it")))
      .child(div().text_size(11.5).text_color(t.muted).child("Describe a new building family. Nothing starts until you click Start."))
      .child(label("Name"))
      .child(box("design-new-name", boxes ? boxes.name : null, nd.name, 20, `The building's name: becomes the design name (letters, digits, hyphens; up to ${NAME_MAX})`))
      .child(div().text_size(11).text_color(t.dim).truncate().child(c.name ? `Design name: ${c.name} · tools/story-art/designs/${c.name}.json` : "Design name: -"))
      .child(label("Description"))
      .child(box("design-new-text", boxes ? boxes.text : null, nd.text, 96, `How it looks, for the agent to follow (20 to ${DESC_MAX} characters)`))
      .child(div().text_size(11).text_color(t.dim).child(`${nd.text.trim().length} of ${DESC_MAX} characters`))
      .child(label("Who does it"))
      .child(choice("design-new-target-new", "A new session", `Claude, in ${shortPath(this.repo)}`, nd.target === "new"))
      .children(sessions.map((s) => choice(`design-new-target-${s.terminal}`, s.name || s.terminal, `${s.terminal} · ${s.says ?? ""}`, nd.target === s.terminal)))
      .child(label("What the agent gets"))
      .child(v_flex().id("design-new-preview").w_full().h(220).flex_none().px(8).py(6).rounded(6).bg(t.raised ?? t.background).border_1().border_color(t.border)
        .overflow_y_scroll().text_size(11).text_color(c.ok ? t.foreground : t.muted)
        .children(nd.lines.map((l) => div().w_full().min_h(14).child(l))))
      .child(div().id("design-new-what").text_size(12).font_semibold().child(whatHappens(nd.target, this.repo, chosen ? chosen.name : null)))
      .when(Boolean(why), (e) => e.child(div().id("design-new-why").text_size(12).text_color(t.blocked).child(why)))
      .child(h_flex().gap(8).items_center().justify_end().pt(2)
        .child(btn("design-new-cancel", "Cancel", !nd.busy, "Back to the designs; nothing is started", (cx) => this.closeNewDesign(cx)))
        .child(btn("design-new-start", nd.busy ? "Starting…" : "Start", can, can ? whatHappens(nd.target, this.repo, chosen ? chosen.name : null) : why || "Not ready", (cx) => { this.startNewDesign(cx); })));
  }

  // The right side while talking: the talk panel for one session, or the list of sessions; a note after a send.
  talkSide(t) {
    if (this.talk) {
      const s = this.talkSession() ?? { terminal: this.talk.terminal, name: this.talk.terminal, mood: "unknown", says: "This session is no longer running." };
      const draft = { text: this.draftText, state: this.draftState, msg: this.draftMsg, busy: this.sending };
      const panel = talkPanel(t, s, draft, this.handlers);
      if (!this.talkNote && !this.sending) return panel;
      return div().absolute().top(0).right(0).h_full().w(PANEL_W)
        .child(panel)
        .child(div().id("talk-note").absolute().left(12).bottom(10).w(PANEL_W - 24).px(8).py(4).rounded(6).bg(t.background).border_1()
          .border_color(this.talkNote && !this.talkNote.ok ? t.blocked : t.border).text_size(12)
          .text_color(this.talkNote && !this.talkNote.ok ? t.blocked : t.foreground)
          .child(this.sending ? "Sending…" : this.talkNote.text));
    }
    return v_flex().id("talk-list-panel").absolute().top(0).right(0).h_full().w(PANEL_W).p(12).gap(6).bg(t.background).border_l_1().border_color(t.border)
      .overflow_y_scroll().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(14).font_semibold().child("Sessions"))
        .child(div().id("talk-list-close").flex_none().cursor_pointer().px(6).text_color(t.muted).hover((s) => s.text_color(t.foreground))
          .tooltip("Close the list").on_click((_e, cx) => { this.closeTalk(); this.wakeHost(cx); }).child("Close")))
      .child(sessionList(t, this.sessions, this.handlers));
  }

  // The full-screen copy's frame: the title BuildGame and its close button over the view.
  fullFrame(t, inner) {
    let root = v_flex().id("build-full").size_full().bg(t.background).text_color(t.foreground);
    if (this.handle) root = root.track_focus(this.handle);
    return root.on_key_down((e, cx) => this.onKey(e, cx))
      .child(h_flex().h(TITLE_H).flex_none().w_full().px(12).gap(10).items_center().border_b_1().border_color(t.border)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(div().text_size(14).font_semibold().child("BuildGame"))
        .child(div().flex_1())
        .child(div().id("build-fullscreen-close").flex_none().cursor_pointer().px(8).py(2).rounded(5).text_size(12).text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close full screen (Esc)")
          .on_click(() => this.closeFullscreen()).child("Close")))
      .child(div().flex_1().min_h(0).w_full().child(inner));
  }
}
