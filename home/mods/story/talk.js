// BuildGame: talking to sessions from the game (story-design.md section 14). Pure ECMAScript: no Herdr or node
// imports, nothing read, written or run here, and no function throws on bad input.
//
//   sessionsOf({agents, nextSteps, states, blueprints, city, now}) -> one entry per live agent session
//     agents      Herdr's agents() (AgentInfo: address, status, since, space_name, tab_name, title)
//     nextSteps   the parsed Next steps records, { <terminal key>: record } or a list of records carrying `terminal`
//                 (home/data/next-steps/<key>.json, written by mods/next-steps/bin/herdr-next.mjs:
//                  { terminal, at, agent: {kind, title, summary[], questions[{question, options[{label, detail,
//                  recommended}]}], replies[], commands[], at}, parsed: same shape, model: same shape,
//                  pending: {type: "question", questions[...]} | {type: "permission", tool, command, detail} })
//     states      the Story state files, { <key>: state } or a list carrying `terminal` (act, tool, path, component,
//                 waiting, test, at)
//     blueprints  the Story blueprint files, { <key>: bp } or a list carrying `terminal` (base.root = the project)
//     city        data/story/city.json version 2 (villages[].buildings[].terminal), or null
//   messageFor(session, input, live) -> { ok, terminal, text, enter, why }: what a click would type
//     input       {choice: n} (1-based) | {reply: i} (0-based) | {text: "..."} (typed by the owner)
//     live        agents() read at click time (or a list of addresses): the terminal must still be there
//   sendPlan(msg) -> the Herdr calls that type msg.text into msg.terminal and press Enter, as data
//   bubbleFor(session) -> { text, tone, pulse } for the speech bubble over the builder
//
// What is typed mirrors the Next steps panel (mods/next-steps/main.js send()): the text trimmed, given to
// `hc send <terminal> <text>` (paste, then Enter) with herdr-core's identity variables unset, so the session gets
// exactly what the panel would type for the same click. A session with a prompt on its screen (Herdr status
// "blocked": a tool question or a permission) is not typed into from here: the panel reads that screen and presses
// the row's digit, which needs the screen read at click time; the talk panel sends the owner there instead.

export const MOODS = ["needs-you", "blocked", "working", "done", "idle", "unknown"];
export const SAYS_MAX = 60;
export const TEXT_MAX = 4000;
export const SEND_TIMEOUT_MS = 120000; // hc holds a send while the owner has an unfinished draft there (up to a minute)

const isObj = (o) => Boolean(o) && typeof o === "object" && !Array.isArray(o);
const str = (s) => (typeof s === "string" && s.trim() ? s.trim() : null);
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const keyOf = (terminal) => String(terminal).replace(/[^A-Za-z0-9_.-]/g, "_");
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
// Plain words for a bubble: no markdown marks, no control characters, one line.
const plain = (s) => squash(String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/[`*_#>]+/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"));
export function clip(s, max) {
  const t = squash(s);
  return t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}
// A path cut from the left so the end (the file name) stays: "…/story/main.js".
function tailPath(p, max) {
  const s = String(p ?? "");
  if (s.length <= max) return s;
  const parts = s.split("/");
  let out = parts.pop() ?? "";
  while (parts.length && out.length + parts[parts.length - 1].length + 3 <= max) out = `${parts.pop()}/${out}`;
  return `…/${out}`.slice(0, Math.max(1, max));
}

// A terminal id Herdr knows: "t7", "machine/t7", or a name; never empty, spaces or control characters.
const TERMINAL_ID = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?$/;
export const validTerminal = (t) => typeof t === "string" && t.length <= 120 && TERMINAL_ID.test(t);

// { <key>: x } or [x with .terminal] -> the one for this terminal.
function lookup(store, terminal) {
  if (!store) return null;
  if (Array.isArray(store)) return store.find((x) => isObj(x) && x.terminal === terminal) ?? null;
  if (!isObj(store)) return null;
  const v = store[keyOf(terminal)] ?? store[terminal];
  return isObj(v) ? v : null;
}

// ---- the brief: what the session says, mirroring next-steps logic.js briefOf -------------------------------------

const hasBrief = (b) => isObj(b) && ((Array.isArray(b.summary) && b.summary.length) || (Array.isArray(b.questions) && b.questions.length) || (Array.isArray(b.replies) && b.replies.length));
const strings = (list, max, n) => (Array.isArray(list) ? list.map((x) => (typeof x === "string" ? clip(x, max) : "")).filter(Boolean).slice(0, n) : []);

function questionsOf(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(isObj).slice(0, 4).map((q) => ({
    text: clip(q.question ?? "", 300),
    multi: Boolean(q.multi),
    choices: (Array.isArray(q.options) ? q.options : []).filter((o) => isObj(o) && str(o.label)).slice(0, 9)
      .map((o, i) => ({ n: i + 1, label: clip(String(o.label).replace(/\s*[([]\s*recommended\s*[)\]]\s*/i, " "), 90), means: clip(o.detail ?? o.description ?? "", 220), recommended: Boolean(o.recommended) })),
  }));
}

/** The brief of one Next steps record: the agent's own, else a model's, else the hook's guess (as briefOf). */
export function briefOf(rec) {
  if (!isObj(rec)) return null;
  const pick = hasBrief(rec.agent) ? rec.agent : hasBrief(rec.model) ? rec.model : isObj(rec.parsed) ? rec.parsed : null;
  const source = pick === rec.agent ? "agent" : pick === rec.model ? "model" : pick ? "parsed" : null;
  const kind = isObj(rec.agent) ? str(rec.agent.kind) : null;
  return {
    source,
    kind,
    title: clip((isObj(rec.agent) && rec.agent.title) || (pick && pick.title) || "", 200),
    at: num(isObj(rec.agent) ? rec.agent.at : null) ?? num(rec.at),
    points: strings(pick?.summary, 200, 5),
    questions: questionsOf(pick?.questions),
    replies: strings(pick?.replies, 400, 5),
    commands: strings(isObj(rec.agent) ? rec.agent.commands : null, 1000, 3),
  };
}

// The one question the panel offers: the first with choices, else the first. `of`: how many the brief asks.
function questionFor(qs, replies) {
  const list = Array.isArray(qs) ? qs : [];
  const q = list.find((x) => x.choices.length) ?? list[0] ?? null;
  if (!q && !replies.length) return null;
  return { text: q ? q.text : "", choices: q ? q.choices : [], replies, of: list.length, multi: Boolean(q && q.multi) };
}

// ---- what the builder is doing, from the Story state file --------------------------------------------------------

const ACT_SAYS = { think: "thinking", build: "building", commit: "committing", run: "running a command", web: "looking on the web", ask: "waiting for you", idle: "idle", test: "running tests", rest: "resting" };
export function actSays(state) {
  if (!isObj(state) || !str(state.act)) return null;
  const path = str(state.path);
  if (state.act === "write") return path ? `editing ${tailPath(path, SAYS_MAX - 8)}` : "editing a file";
  if (state.act === "read") return path ? `reading ${tailPath(path, SAYS_MAX - 8)}` : "reading the code";
  return ACT_SAYS[state.act] ?? clip(plain(state.tool || state.act).toLowerCase(), SAYS_MAX);
}

// ---- which project and building a terminal works on --------------------------------------------------------------

function placeOf(terminal, blueprints, city) {
  let root = null;
  let build = null;
  const bp = lookup(blueprints, terminal);
  if (bp && isObj(bp.base)) root = str(bp.base.root);
  const villages = isObj(city) && Array.isArray(city.villages) ? city.villages : [];
  let best = null;
  for (const v of villages) {
    if (!isObj(v) || !Array.isArray(v.buildings)) continue;
    for (const b of v.buildings) {
      if (!isObj(b) || b.terminal !== terminal || !str(b.id)) continue;
      if (root && str(v.root) && v.root !== root) continue; // the blueprint names the project: its own village only
      const at = num(b.lastAt) ?? num(b.startedAt) ?? 0;
      if (!best || at > best.at) best = { at, id: b.id, root: str(v.root) };
    }
  }
  if (best) { build = best.id; root = root ?? best.root; }
  return { root, build };
}

function nameOf(a) {
  const tab = String(a?.tab_name ?? "").trim();
  const named = tab && !/^\d+$/.test(tab);
  const n = [str(a?.space_name), named ? tab : null].filter(Boolean).join(" / ");
  return n || String(a?.address ?? "");
}

// ---- the sessions -----------------------------------------------------------------------------------------------

const RANK = { "needs-you": 0, blocked: 1, working: 2, done: 3, idle: 4, unknown: 5 };

/** One entry per live agent session: who it is, how it is, what it says and asks. Never throws. */
export function sessionsOf(input) {
  const { agents, nextSteps = null, states = null, blueprints = null, city = null, now = Date.now() } = isObj(input) ? input : {};
  const out = [];
  const seen = new Set();
  for (const a of Array.isArray(agents) ? agents : []) {
    try {
      if (!isObj(a) || !validTerminal(a.address) || seen.has(a.address)) continue;
      seen.add(a.address);
      out.push(sessionOf(a, lookup(nextSteps, a.address), lookup(states, a.address), placeOf(a.address, blueprints, city), now));
    } catch { /* one bad record never hides the others */ }
  }
  // Clashing names get their tab, as the Next steps panel does.
  const count = new Map();
  for (const s of out) count.set(s.name, (count.get(s.name) ?? 0) + 1);
  for (const s of out) if (count.get(s.name) > 1 && s.tab) s.name = `${s.name} / ${s.tab}`;
  for (const s of out) delete s.tab;
  return out.sort((x, y) => RANK[x.mood] - RANK[y.mood] || (y.since ?? 0) - (x.since ?? 0) || (x.terminal < y.terminal ? -1 : 1));
}

function sessionOf(a, rec, state, place, now) {
  const status = String(a.status ?? "");
  const b = briefOf(rec);
  const pending = isObj(rec) && isObj(rec.pending) ? rec.pending : null;
  const live = status === "blocked"; // a prompt on its screen: a tool question, a permission, or one Herdr cannot name
  let mood = "unknown";
  let says = "";
  let since = num(a.since);
  let question = null;
  let prompt = null; // "question" | "permission" | "unknown" while the terminal shows a prompt
  const points = b ? b.points : [];
  const commands = b ? b.commands : [];
  const replies = b ? b.replies : [];

  if (live) {
    mood = "needs-you";
    if (pending && pending.type === "question") {
      prompt = "question";
      const qs = questionsOf(pending.questions);
      question = questionFor(qs, []);
      says = question && question.text ? `asks: ${question.text}` : "asks a question in its terminal";
    } else if (pending && pending.type === "permission") {
      prompt = "permission";
      says = `asks to run ${plain(pending.tool) || "a tool"}${str(pending.command) ? `: ${plain(pending.command)}` : ""}`;
    } else {
      prompt = "unknown";
      says = "shows a prompt in its terminal";
    }
    since = num(pending && pending.at) ?? since;
  } else if (status === "working") {
    mood = "working";
    says = actSays(state) ?? (b && b.kind === "waiting" && b.title ? b.title : "working");
    since = num(isObj(state) ? state.since ?? state.at : null) ?? since;
  } else if (b && b.kind) {
    // The session said what it needs (herdr-next <kind>): the Next steps panel's own reading.
    const k = b.kind;
    mood = k === "answer" || k === "review" ? "needs-you" : k === "blocked" ? "blocked" : k === "done" ? "done" : k === "waiting" ? "working" : "unknown";
    says = b.title || (b.questions.find((q) => q.text) || {}).text || "";
    question = questionFor(b.questions, replies);
    since = b.at ?? since;
  } else if (b && (b.questions.some((q) => q.choices.length) || b.title)) {
    // No brief of its own: the hook's guess from its last message.
    const asks = b.questions.some((q) => q.choices.length || q.text);
    mood = asks ? "needs-you" : status === "done" ? "done" : status === "idle" ? "idle" : "unknown";
    says = (b.questions.find((q) => q.text) || {}).text || b.title;
    question = asks || replies.length ? questionFor(b.questions, replies) : null;
    since = b.at ?? since;
  } else if (isObj(state)) {
    // No Next steps record: the Story state file.
    if (state.waiting) { mood = "needs-you"; says = "waiting for you"; }
    else if (str(state.act)) { mood = state.act === "idle" || state.act === "rest" ? "idle" : "working"; says = actSays(state); }
    since = num(state.since ?? state.at) ?? since;
  } else if (status === "done") { mood = "done"; says = "finished"; }
  else if (status === "idle") { mood = "idle"; says = "idle"; }

  if (!says) says = mood === "unknown" ? "cannot tell what it needs" : mood === "needs-you" ? "needs you" : mood;
  return {
    terminal: a.address,
    name: nameOf(a),
    tab: str(a.tab_name),
    project: place.root,
    build: place.build,
    mood,
    says: clip(plain(says), SAYS_MAX),
    since,
    status,
    prompt,
    question,
    points,
    commands,
  };
}

// ---- what a click types --------------------------------------------------------------------------------------------

// Every control character except the newline goes; \r\n and \r become \n first. Also the bidi controls.
export const clean = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

/** The text a click on a choice types. Next steps (main.js brief()): one question -> the label (send(cx, a, o.label));
 *  several -> logic.js composeAnswer with this one pick, "<question> <label>". */
export function choiceText(q, c) {
  const label = isObj(c) ? String(c.label ?? "") : "";
  return isObj(q) && q.of > 1 && q.text ? `${q.text} ${label}` : label;
}

const refuse = (terminal, why) => ({ ok: false, terminal: validTerminal(terminal) ? terminal : null, text: "", enter: false, why });

/** What a click would type into the session's terminal, or why it will not. Never throws. */
export function messageFor(session, input, live) {
  try {
    const t = isObj(session) ? session.terminal : null;
    if (!validTerminal(t)) return refuse(null, "This session has no terminal I can name, so nothing is sent.");
    if (!Array.isArray(live)) return refuse(t, "Cannot tell whether this session is still running, so nothing is sent.");
    const there = live.find((x) => (typeof x === "string" ? x : isObj(x) ? x.address : null) === t);
    if (!there) return refuse(t, `${t} is gone: its terminal is closed, so nothing is sent.`);
    if (session.prompt || (isObj(there) && there.status === "blocked")) {
      return refuse(t, "Its terminal shows a prompt. Typing here could answer the wrong row: answer it in its terminal or in the Next steps panel.");
    }
    const inp = isObj(input) ? input : {};
    const q = isObj(session.question) ? session.question : null;
    let raw;
    if (inp.choice != null) {
      const c = q && Array.isArray(q.choices) ? q.choices.find((x) => x && x.n === inp.choice) : null;
      if (!c) return refuse(t, `There is no choice ${String(inp.choice).slice(0, 10)} in what this session asks.`);
      raw = choiceText(q, c);
    } else if (inp.reply != null) {
      const r = q && Array.isArray(q.replies) ? q.replies[inp.reply] : null;
      if (typeof r !== "string") return refuse(t, `There is no reply ${String(inp.reply).slice(0, 10)} in what this session suggests.`);
      raw = r;
    } else if (inp.text != null) raw = String(inp.text);
    else return refuse(t, "Nothing to send.");
    const text = clean(raw).trim();
    if (!text) return refuse(t, "The message is empty.");
    if (text.length > TEXT_MAX) return refuse(t, `The message is ${text.length} characters; at most ${TEXT_MAX} are sent from here.`);
    return { ok: true, terminal: t, text, enter: true, why: "" };
  } catch {
    return refuse(null, "Could not work out what to send, so nothing is sent.");
  }
}

/** The line shown before any send: what will be typed, and where. */
export function previewOf(msg, session = null) {
  if (!isObj(msg)) return "Nothing to send.";
  const who = isObj(session) && session.name && session.name !== msg.terminal ? `${msg.terminal} (${session.name})` : msg.terminal;
  if (!msg.ok) return msg.why || "Nothing will be sent.";
  const one = msg.text.replace(/\n/g, " ⏎ ");
  return `Will type into ${who}: ${one.length > 300 ? `${one.slice(0, 299)}…` : one}${msg.enter ? " (then Enter)" : ""}`;
}

/**
 * The calls the mounting view makes to type msg.text into msg.terminal and press Enter, as data. Herdr has no app
 * command that types text into a terminal that is not focused (`terminal.send_key` takes one key; keys.json
 * `send:<text>` and `terminal.paste` act on the focused one); herdr-core's `hc send` does, by terminal id, without
 * focus: it pastes the text and presses Enter. The Next steps panel runs it through Herdr's exec() with the
 * identity variables unset (else hc marks the text as coming from the terminal Herdr was started in):
 *   exec("env", ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "hc", "send", terminal, text], { timeout })
 * The plan is that call. An empty list when msg is not ok: nothing is ever sent for a refused message.
 */
export function sendPlan(msg) {
  if (!isObj(msg) || msg.ok !== true || !validTerminal(msg.terminal) || typeof msg.text !== "string") return [];
  const text = clean(msg.text).trim();
  if (!text || text.length > TEXT_MAX || text !== msg.text) return [];
  return [{ run: "exec", args: { command: "env", argv: ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "hc", "send", msg.terminal, text], timeout: SEND_TIMEOUT_MS } }];
}

// ---- the bubble -------------------------------------------------------------------------------------------------

const TONE = { "needs-you": "attention", blocked: "blocked", working: "working", done: "done", idle: "quiet", unknown: "quiet" };
const LEAD = { "needs-you": "Needs you: ", blocked: "Blocked: ", done: "Done: " };

/** What the scene draws over a builder: one short line, its tone, and whether it pulses (only when he is needed). */
export function bubbleFor(session) {
  if (!isObj(session) || !MOODS.includes(session.mood)) return { text: "Cannot tell what it needs", tone: "quiet", pulse: false };
  const says = String(session.says ?? "");
  const lead = LEAD[session.mood] ?? "";
  const text = lead && !says.toLowerCase().startsWith(lead.slice(0, -2).toLowerCase()) ? clip(`${lead}${says}`, SAYS_MAX) : clip(says, SAYS_MAX);
  return { text: text || "Cannot tell what it needs", tone: TONE[session.mood], pulse: session.mood === "needs-you" || session.mood === "blocked" };
}
