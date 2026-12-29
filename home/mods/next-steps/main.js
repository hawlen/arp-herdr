// Next steps: the right panel. What the agent you are looking at needs from you, short enough to
// decide without reading the conversation, and a way to answer from here. Part of this setup.
//
// What it shows for the focused agent, strongest source first:
//   1. A prompt on screen (Claude's question tool, a permission prompt, the "review your answers"
//      step): read from the terminal's screen, so the cards are exactly the rows shown there.
//      A card presses that row's digit, after reading the screen again and finding the same row.
//   2. The agent's own brief (`herdr-next`, see bin/herdr-next.mjs): points, questions with
//      choices, replies to send.
//   3. Without a brief: a guess from its last message (logic.js parseReply); "Suggest replies"
//      asks a small model once, only when clicked.
// Order, top to bottom (the owner, 2026-12-11): the agent's line (it stays in place), "Where things stand",
// then what is asked with its choices right under it, then the others that wait. When "Where things
// stand" and the ask do not both fit, the panel opens at the ask: where things stand is one scroll up.
// A message without a brief that asks you to choose or to say go (a line like "your call:" over a list, "needs your
// go"; no "?" needed) is "Answer": its first two paragraphs stand under "Where things stand", then the choice cards,
// or one "Go" button (the owner, 2026-12-28; logic.js parseReply). A stored parse of an older version is read again as
// the record arrives (follow), never in a draw.
// Above "Where things stand", on every card: your last three prompts (the owner, 2026-12-29: "I want to see the three last
// ones as small cards and when I click one -> It jumps to that prompt in the chat"). bin/herdr-next.mjs keeps them in
// <terminal>.prompts.json; a click finds the prompt in the terminal's history and scrolls there (jump). One that is
// not there any more opens in place, whole. They are never scrolled out of sight ("make them always visible"): when
// they, "Where things stand" and the ask do not fit together, the cards become one line each under the head, which
// does not scroll (fitPrompts).
// A choice card sends its label as your answer; a reply card puts its text in the box to edit;
// the box sends what you type (Enter). Below: what the other agents that wait for you ask, one
// short card each (click = go there; who they are is in the Agents list on the left).
// The icon in the header (a side panel glyph) folds the panel to a 44px rail and back, like
// the left sidebar's button; the rail shows how many agents wait.
//
// Second tab, Progress: every session at a glance, one card each (its name, what the whole job is
// in a sentence, one thin bar segment per step). Click a card to go to that session. The focused
// session's card is open: its steps as a timeline, one group per thing you asked for; finished steps
// and the one in work keep their sentence, a planned one shows it on a click. Steps come from the
// agent's own `herdr-next plan` (bin/herdr-next.mjs keeps <terminal>.plan.json). The panel never ticks a step
// itself. A step carries no "new" or "now" tag (the owner, 2026-12-12: "I don't need these "New" "now" tags - remove
// them"): the spinner already marks the step in work; "paused" and "stuck" stay, they say something is off.
//
// In step with the sessions: a Claude Code hook writes what each session is doing at every tool call
// (<terminal>.act.json, with how many tool calls it has made since its last plan report), so a working
// session shows a "Now" line without being asked, and a plan that has fallen behind says so instead of
// passing as current; a step "in work" is only drawn as running while its session works.
//
// Data: <appHome>/data/next-steps/<terminal>.json (bin/herdr-next.mjs writes it from the agent's
// command and from Claude Code hooks) and <appHome>/data/agent-status/<terminal>.json (herdr-kit).
// A Progress card whose session has stopped and waits for the person shows little buttons (the owner, 2026-12-12:
// "Send Go, Open, Go to, etc.", only for a real waiting question): the ask, then Decide / Answer / Choose (the
// Next steps tab), a short choice or Go as the answer itself, Open (a linked page), Go to. logic.js quickActions.
// A session that stopped part-way (open plan steps) and says nothing gets a Go button too (the owner, 2026-12-12: "Now
// it's waiting for a "Go" here, make a button with Go on it so I can just click and you send or directly execute it").
// Above those buttons, when the agent recommends one option for its one question: the text "Recommended: ..."
// with a little Yes, one click takes it (the owner, 2026-12-12: "every progress shows the recomended option as a
// text on each step when it's waiting for an answer: and I can click it directly as "yes""). logic.js recommendedOf.
// Four tabs (the owner, 2026-12-12): Next steps, Progress, Review, and, set a little apart at the right end,
// Completed (he swapped Review and Completed: "Switch place between Completed and Review here"). The Review tab is
// shown as "Later" (the owner, 2026-12-12: "Also rename Review to \"Later\""); inside the code its id stays "review". Completed = finished runs that need nothing from him (a session that said it is done, or whose plan
// has every step done and that asks nothing); they leave Progress, and a new task in the same session brings
// it back to Progress while it is active again. Review = a finished run that asks him to look at it (the owner:
// "I think that's Later, so perhaps change the name of Later to Review and then move it there"), and what he
// put aside with "Do later", as small cards. Progress keeps what is at work or stopped on the way (a question,
// an approval, a prompt, open steps). "Do later" (on an open card, on a row of "Also waiting for you", on the
// Next steps card) takes a session that is not at work off "Also waiting for you" and the count and puts it
// under Later (the Review tab), until it is active again or you click "Bring back". A review that is not put aside is still
// listed under "Also waiting for you".
// Which session is put aside is kept across restarts (shared "next-steps.later"); logic.js laterHolds.
// A session on Later or Completed whose terminal closes keeps its card (shared "next-steps.closed", the owner 2026-12-13):
// under Later with "Restart" (a new tab in its space and folder, `claude --resume <its session>`), under Completed for
// good, as a timeline with a heading per day. logic.js closedEntry and the functions after it.
// A session that stopped in a terminal that stays open (the owner, 2026-12-28: "When the session stops and I have to send a
// command in order to resume them: make this into a button in the Next section whenever this happens so that I can
// restart the session with this command line with one click"): the Next steps tab shows "Session stopped" with "Resume"
// for the terminal you look at, and "Stopped · N" for the others. Resume reads the screen again, and only if it still
// ends in that resume line with an empty prompt, types `claude --resume <id>` there and presses Enter. The screens are
// read outside any draw: when an agent leaves the list, and all non-agent terminals in one exec every 30 s. "Hide" is
// kept in the shared "next-steps.stopped-hidden". logic.js resumeOnScreen.
// Resume means the work goes on (the owner, 2026-12-28: "I tried to resume the stopped sessions now, but it didn't work"): a
// resumed session waits at an empty prompt, so once its agent is idle the panel sends it logic.js CARRY_ON (carryOn).
// The stopped sessions are cards on Progress too ("I also want the Resume buttons to show up in Progress tab as an
// option if it got stopped flat"), and a live session that stopped flat (logic.js stoppedFlat: idle, no plan, nothing
// asked) has a Resume there that sends the same words.
// "Complete" (the owner, 2026-12-12: "I also want to add a complete button on every sub task of a card in Progress."): a
// button on a session that is over (Next steps card, an open card) moves the whole card to Completed; a button on each
// step of a Progress card moves that part, and Completed then shows the rest as a dimmed shadow. Kept in the shared
// "next-steps.done" (DONE_KEY), void when the session works again; logic.js completeHolds, splitSteps, sweepDone.
// The miniature of options (the owner, 2026-12-12: "When all completed: let the Next Steps screen fall into a miniature picture
// of options. An diagnostic of what options are available gets run and then shows up there as next steps that can be
// started. A separate council spawns and decides what those are. When they find out: it disappears. Only for those
// options they spawn and when they have found 4 options they stop using any processing power and closes all background
// processes."): when the shown session is on Completed and nothing else waits for him (options.js allCompleted), the Next
// steps tab is "All completed." and, under it, up to four small tiles of what could be started next; a click sends that
// option's prompt to the session. The panel starts the council by itself, once per completed run, a few seconds after it
// is completed (autoCouncil; bin/herdr-council.mjs writes <terminal>.options.json and ends when it has its options), at
// most 6 times an hour; "Look again" is the only other way to start one. While it looks, one row says so, and that row
// is what goes away when the options are there. Never in a draw: the file is checked once per record (optionsFor).
// Keys never sent: arrows, Enter, Esc. Only a row's own digit, and Tab on a multi-select question.
// Commands (bind them in keys.json, or `herdr-app do next-steps.<command>`): pick-1 … pick-9 = the
// card with that number, continue = on from a multi-select question, focus = the answer box,
// send = send the box, toggle = fold to the rail / open again, tab = the next tab in turn (tab-next,
// tab-progress, tab-complete, tab-review = that tab; tab-later still works), later = put the shown session aside, or bring it
// back when it is put aside.
//
// Colours: the panel wears the Agent colours of the terminal you are looking at (Red Honey, Ember,
// Matrix green, Daylight: the shown tab's own choice, else the Settings default), so the tab, the
// terminal and the panel read as one surface. The schemes come from ~/.local/bin/herdr-agent-colors,
// the script that paints the terminals; logic.js paletteFor turns one into the panel's colours.
// A tab without an agent is in the app theme, like its terminal. Settings > Look > "Next steps in
// terminal colours" turns this off.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, TextareaState, Textarea, TextView, ScrollHandle } from "gpui-base";
import { agents, terminals, spaces, focused, theme, settings, run, exec, home, appHome, panes, readTextFile, watchFolder, checking, window, shared, setShared, layout, layoutOptions, nextCommand } from "herdr";
import { runStamp, runState, runReport, doneText } from "./logic.js";
import { classify, liveDialog, parseDialog, sameOption, dialogKey, briefOf, askOf, composeAnswer, answerOf, answeredCount, asksGo, planStats, statusKey, since, clip, KINDS, LABEL, schemeOf, paletteFor, CHIP_TINT, pickShown, planFreshness, PLAN_REQUEST, opensAt, tabOf, nextTab, laterHolds, shelfOf, planFinished, laterOffered, completeHolds, completeOffered, stepId, splitSteps, sweepDone, stepTip, stateTip, stampOf, tabStrip, sessionName, clashingNames, quickActions, recommendedOf, closedEntry, closedSince, addClosed, sweepClosed, closedOn, restartArgv, dayLabel, validSession, resumeOnScreen, resumeCommand, RESTART_HIDE_MS, stoppedFlat, CARRY_ON, CARRY_TIP, parseReply, recordAsks, PARSE_V, PROMPTS, promptPreview, readRows, promptRow, scrollUp } from "./logic.js";
import { allCompleted, optionsSig, optionsOf, councilDue, runsInHour, optionTiles, councilLine, KIND_WORD, COUNCIL_LOOK_MS, COUNCIL_PER_HOUR } from "./options.js";

const DUMP = 'mkdir -p "$1" && cd "$1" && for f in *.json; do [ -e "$f" ] && printf "%s\\t%s\\n" "$f" "$(tr -d "\\n" < "$f")"; done; true';
const OWN_BOXES = 9; // own-answer boxes kept ready: a brief has at most this many questions drawn with one
const GUARD_MS = 500; // a card that just appeared under the pointer does not take a click yet
const POLL_MS = 900; // the screen of a blocked agent is read this often while the panel shows it
const VIEW_KEY = "plan-review.view";
const GAP = 10; // between the parts of the Next steps tab: where things stand, the ask, the others
const PAD = 12; // under the last part
const ROOM = 1 + GAP + GAP + PAD; // what the scroll area holds besides the first two: its 1px anchor, two gaps, its bottom padding
const SETTLE_MS = 800; // after another card came up, its real heights may still place the panel; later ones never move it
const NO_STEPS = Object.freeze({}); // a session with no completed parts
const NO_RECORD = {}; // the key for "no record yet" in the brief cache
const SLOW_MS = 60; // a finished draw slower than this is written to the render log, with where its time went
const sleep = (cx, ms) => new Promise((ok) => cx.timer.after(ms, () => ok()));
// herdr-core, as the person: when the app itself was started from a Herdr terminal, hc would mark
// what it types as "<hc from=that terminal>". Without the two identity variables it types plain text.
const core = (args, options) => exec("env", ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "hc", ...args], options);
const strip = (label) => String(label ?? "").replace(/\s*\(recommended\)\s*/i, " ").trim();
const TAB_KEY = "next-steps.tab"; // "next" | "progress" | "complete" | "review", kept across restarts
const LATER_KEY = "next-steps.later"; // { <terminal key>: { at, status } }: sessions put aside with "Do later"
const DONE_KEY = "next-steps.done"; // { <terminal key>: { all?: { at, status }, steps?: { <stepId>: at } } }: what he completed with "Complete"; all = the whole session, steps = single parts of its plan
const COUNCIL_KEY = "next-steps.council"; // { runs: [ms, ...] }: when this panel started a council, the last hour (the limit holds across restarts)
const COUNCIL_RUN_MS = 150000; // the runner's own limit; exec cuts it off here
const CLOSED_KEY = "next-steps.closed"; // { <Claude session id>: entry }: sessions on Later / Completed whose terminal closed (logic.js closedEntry; the owner, 2026-12-13)
const CLOSED_PAGE = 40; // closed cards drawn per tab at first; "Show older" adds this many
const LEFT_GRACE_MS = 15000; // a session that left Later/Completed (e.g. /exit showed "working") and closes within this is still kept
const LATER_KEEP_MS = 30 * 24 * 3600 * 1000; // a mark of a session that is not in the list is dropped after this
const HIDDEN_KEY = "next-steps.stopped-hidden"; // { <Claude session id>: at }: stopped sessions he hid
const HIDDEN_KEEP_MS = 30 * 24 * 3600 * 1000;
const SWEEP_MS = 30000; // how often the screens of the terminals without an agent are read
const LEFT_LOOKS_MS = [1500, 3500]; // after an agent leaves the list: a look at 1.5 s and at 5 s (the line is printed on exit)
const CARRY_LOOK_MS = 1000; // after Resume: how often the panel looks whether Claude is up
const CARRY_LOOKS = 180; // and how many times before it gives up (it starts slowly on a loaded machine with a big transcript)
// Every screen in one exec, each after a record separator and its address; a failed read prints nothing.
// The title Claude gave each session (the last "aiTitle" near the end of its transcript): "<id>\t<title>" per line.
const TITLE_SH = 'for id in "$@"; do f=$(ls "$HOME"/.claude/projects/*/"$id".jsonl 2>/dev/null | head -n 1); [ -n "$f" ] || continue; printf "%s\t%s\n" "$id" "$(tail -c 2000000 "$f" | grep -o \'"aiTitle":"[^"]*"\' | tail -n 1 | cut -d\'"\' -f4)"; done; true';
const SWEEP_SH = 'for a in "$@"; do s=$(hc read "$a" 2>/dev/null) && printf "\\036%s\\n%s\\n" "$a" "$s"; done; true';
const STEP_LABEL = { done: "Done", work: "In work", todo: "Planned", stuck: "Stuck" };
// For a session that started before the Progress tab: one message that tells it how to report.
const ASK_PLAN = [
  `${PLAN_REQUEST}. Run one shell command like this, with your real content in place of the example:`,
  "",
  "herdr-next plan \"<what the whole job is, in one sentence>\" <<'EOF'",
  "# <one thing I asked for>",
  "[x] <a finished step> | <one sentence on what came of it>",
  "[~] <the step you are on> | <one sentence>",
  "[ ] <a planned step>",
  "EOF",
  "",
  "[x] done, [~] in work, [ ] planned, [!] stuck. Step names of 2 to 5 words. One # line per separate thing I asked for. Run it again, with the whole plan, whenever a step finishes or the plan changes. Then carry on with what you were doing.",
].join("\n");
// A colour at a strength, as "#rrggbbaa": tints for chips and picked cards.
const tint = (color, strength) => `${color}${Math.round(strength * 255).toString(16).padStart(2, "0")}`;
// A file the Activity hook rewrites at every tool call (also its temporary name while being written).
const liveFile = (path) => /\.act\.json(\.\d+\.tmp)?$/.test(path);
const sameDir = (a, b) => String(a ?? "").replace(/\/+$/, "") === String(b ?? "").replace(/\/+$/, "");
// What the new tab runs for a card's command: it shows the command, runs it, and says in a file beside the session's
// record that it runs and how it ended (exit code; 129 = the tab was closed, 130 = Ctrl+C). $1 command, $2 file,
// $3 the brief it belongs to, $4 which command of the card.
const RUN_SH = [
  'cmd=$1 f=$2 b=$3 i=$4',
  'w() { printf \'{"brief":"%s","i":%s,"state":"%s","code":%s,"term":"%s","at":%s}\\n\' "$b" "$i" "$1" "$2" "${HC_TERMINAL_ID:-}" "$(date +%s%3N)" > "$f.$$.tmp" 2>/dev/null && mv -f "$f.$$.tmp" "$f" 2>/dev/null; }',
  'trap \'c=$?; trap - EXIT; w done "$c"; exit "$c"\' EXIT; trap \'exit 129\' HUP; trap \'exit 130\' INT',
  'w running null',
  'printf "\\n$ %s\\n\\n" "$cmd"',
  'eval "$cmd"',
].join("\n");
const TOLD_SH = 'sed -i \'s/"state":"done"/"state":"told"/\' "$1" 2>/dev/null; true';
const RUN_TRIES = 3; // sends of "it ended" to the agent before the panel leaves it to the Done button
const TYPING_NOTE = "Your own answer is being typed in the terminal. A number pressed now would be typed into it, so finish or clear it there.";

function parseDump(stdout) {
  const out = new Map();
  for (const line of String(stdout ?? "").split("\n")) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    try { out.set(line.slice(0, tab).replace(/\.json$/, ""), JSON.parse(line.slice(tab + 1))); } catch {}
  }
  return out;
}

// A record whose message was parsed by an older parseReply (or not at all) is parsed again as it arrives.
function reread(rec) {
  if (rec?.reply && rec.parsed?.v !== PARSE_V) rec.parsed = parseReply(rec.reply);
  // His prompts' cards, newest first: worked out here, so a draw only places them.
  if (Array.isArray(rec?.prompts)) rec.cards = rec.prompts.slice(-PROMPTS.shown).reverse().map((p) => ({ at: p.at, full: p.text, preview: promptPreview(p.text).text }));
  return rec;
}

// The panel's column in the layout: folded to a rail under 160px, like the left sidebar.
const NODE = { id: "next-steps" };
const DEFAULT_WIDTH = 330;
const RAIL_WIDTH = 44;
const WIDTH_KEY = "next-steps.width";
const ICON = "mods/next-steps/panel-right.svg"; // a side panel glyph
const expanded = (width) => typeof width === "number" && width >= 160;
function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}
function column() { try { return findNode(layout(), NODE.id); } catch { return null; } }
function togglePanel() {
  const node = column();
  if (!node) return;
  const width = node.size?.px ?? DEFAULT_WIDTH;
  if (node.hidden || !expanded(width)) {
    const remembered = shared(WIDTH_KEY);
    run("layout.resize", { ...NODE, px: expanded(remembered) ? remembered : DEFAULT_WIDTH });
    if (node.hidden) run("layout.show", NODE);
    return;
  }
  setShared(WIDTH_KEY, width);
  run("layout.resize", { ...NODE, px: RAIL_WIDTH });
}

function hasStack(tree, id = "main-stack") {
  if (!tree || typeof tree !== "object") return false;
  return tree.id === id || (tree.children ?? []).some((c) => hasStack(c, id));
}

// Opens a Claude artifact as a tab in the Claude Artifacts window; the normal browser when that is missing.
async function openArtifact(url, cx) {
  const r = await exec("bash", ["-c", 'command -v artifacts-app >/dev/null && { setsid artifacts-app "$1" >/dev/null 2>&1 & exit 0; }; exit 9', "open", url]).catch(() => null);
  if (r?.code !== 0) cx.open_url(url);
}

export default class NextSteps extends View {
  init(_props, cx) {
    this.recs = new Map(); // terminal key -> next-steps record
    this.declared = new Map(); // terminal key -> declared status
    this.dialog = null; // { term, parsed, at } the prompt on the shown agent's screen
    this.picks = {}; // question index -> label (several questions in a brief)
    this.picksFor = "";
    // The person's own answer to a question, typed under its cards (the owner, 2026-12-11): question index -> text.
    // While one of these boxes is in use the bottom box is not shown. `customFor`: the brief they belong to.
    this.custom = {};
    this.customFocus = null;
    this.customFor = "";
    this.customClear = false; // the boxes are emptied after this draw (not during it)
    this.customInputs = Array.from({ length: OWN_BOXES }, (_x, i) => {
      const st = TextareaState.new({ placeholder: "Or type your own answer", rows: 1 });
      st.set_auto_grow(1, 5);
      st.on("change", (_e, cx) => { const v = st.value(); if (v) this.custom[i] = v; else delete this.custom[i]; cx.notify(); });
      st.on("focus", (_e, cx) => { this.customFocus = i; cx.notify(); });
      st.on("blur", (_e, cx) => { if (this.customFocus === i) this.customFocus = null; cx.notify(); });
      st.on("submit", (e, cx) => { if (!e?.shift) cx.spawn(async (cx) => { await this.submitOwn(cx, i); }); });
      return st;
    });
    this.full = new Set(); // agents whose full last message is open
    this.busy = false;
    this.note = null; // { text, level, at }
    this.sig = "";
    this.top = "";
    this.topAt = 0; // when the card on screen last became another one
    this.place = false; // the next draw puts the scroll area where this card opens
    this.sizes = { ctx: 0, ask: 0, room: 0 }; // heights after layout: "Where things stand", the ask under it, the scroll area
    this.scroll = ScrollHandle.new();
    this.shownAt = 0;
    this.text = "";
    this.typing = false;
    this.suggesting = null;
    this.cards = []; // what each numbered card does, in the order drawn: (cx) => promise
    this.stepFlip = {}; // agent -> { "row-step": true } steps whose sentence was shown or hidden by hand
    this.folded = new Set(); // Progress: the focused session's card, clicked small (the owner, 2026-12-09)
    this.rowFold = new Set(); // "<agent>\n<row title>": a part of a card's timeline folded by a click on its headline (the owner, 2026-12-12)
    this.opened = new Set(); // Progress: other sessions' cards, clicked open in place
    this.arts = {}; // terminal key -> [{url, title, at}] the artifacts its Claude session published (bin/session-artifacts.py)
    this.askedPlan = new Set(); // Progress: sessions already asked for their plan by the panel itself
    this.watched = new Map(); // terminal key -> closedEntry of a live session on Later / Completed, as of the last tick
    this.leftAt = new Map(); // terminal key -> when it left Later / Completed (still kept LEFT_GRACE_MS, see sweepClosedNow)
    this.closedMore = { review: CLOSED_PAGE, complete: CLOSED_PAGE }; // how many closed cards each tab draws
    this.stopped = new Map(); // terminal address -> a session that stopped there and can be resumed (watchStopped)
    this.council = { since: 0, sig: "", running: null, tried: new Set(), failed: new Map() }; // the miniature of options: when "completed" began, the run in flight, runs tried (autoCouncil)
    this.recsLoaded = false; // the plan files are read: until then every session looks plan-less
    this.liveDirty = false; // a session's "Now" changed: drawn at the next tick, not at every tool call
    this.palettes = null; // what `herdr-agent-colors palettes` printed: { home, default, schemes, tabs }
    this.pal = { key: "", t: null }; // the last panel colours made from a scheme
    this.input = TextareaState.new({ placeholder: "Type your answer", rows: 1 });
    this.input.set_auto_grow(1, 6);
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); cx.notify(); });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.input.on("submit", (e, cx) => { if (!e?.shift) cx.spawn(async (cx) => { await this.sendBox(cx); }); });
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const n = /^pick-([1-9])$/.exec(c);
        const a = this.shown();
        if (n) await this.cards[Number(n[1]) - 1]?.(cx);
        else if (c === "toggle") togglePanel();
        else if (c === "tab") setShared(TAB_KEY, nextTab(this.tab()));
        else if (c === "tab-next") setShared(TAB_KEY, "next");
        else if (c === "tab-progress") setShared(TAB_KEY, "progress");
        else if (c === "tab-complete") setShared(TAB_KEY, "complete");
        else if (c === "tab-review" || c === "tab-later") setShared(TAB_KEY, "review");
        else if (c === "later") {
          if (!a) this.flash("Nothing to put aside here.", "info");
          else if (this.isLater(a)) this.bringBack(a, cx);
          else if (laterOffered({ shelf: this.shelf(a), later: this.isLater(a), need: this.need(a), status: a.status })) this.doLater(a, cx);
          else this.flash("Nothing to put aside here.", "info");
        }
        else if (c === "focus") this.input.focus();
        else if (c === "send") await this.sendBox(cx);
        else if (c === "continue" && a) await this.moveOn(cx, a);
        cx.notify();
      }
    });
    this.follow(cx, `${appHome()}/data/next-steps`, this.recs);
    this.follow(cx, `${appHome()}/data/agent-status`, this.declared);
    this.followColors(cx);
    // The prompt on the shown agent's screen, while it is blocked. Also the clock for "4 m".
    let ticks = 0;
    cx.timer.every(POLL_MS, (cx) => {
      ticks++;
      this.heal(cx, ticks);
      try { this.reportRuns(cx); } catch {} // a command run from a card has ended: its agent hears it
      if (window()?.visible === false) return;
      try { this.sweepClosedNow(); } catch {} // a session on Later / Completed whose terminal closed keeps its card
      try { this.sweepLater(); } catch {}
      try { this.sweepDone(); } catch {}
      try { this.backfillPrompts(cx); } catch {}
      try { this.fitPrompts(cx, true); this.probePrompts(); } catch {}
      try { this.watchStopped(cx, ticks); } catch (e) { this.sayOnce(`stopped watch failed: ${e?.stack ?? e}`); }
      const a = this.shown();
      if (a && a.status === "blocked" && !this.busy) cx.spawn(async (cx) => { if (await this.readDialog(a.address)) cx.notify(); });
      else if (this.dialog && (!a || a.status !== "blocked")) { this.dialog = null; cx.notify(); }
      else if (ticks % 30 === 0) cx.notify();
      if (this.note && Date.now() - this.note.at > 6000) { this.note = null; cx.notify(); }
      if (this.liveDirty && ticks % this.pace() === 0) { this.liveDirty = false; cx.notify(); }
      this.autoAskPlan(cx);
      if (ticks % 3 === 0) try { this.autoCouncil(cx); } catch {} // every 2.7 s: "completed" must hold 3 s anyway, and it reads Herdr's lists
      if (ticks % 12 === 1) this.loadArtifacts(cx); // about every 11 s
      if (ticks % 67 === 66) cx.spawn(async (cx) => { await this.readColors(cx); }); // once a minute, in case a change was missed
    });
  }

  // One folder of <terminal>.json files into a map: all of it once, then each file as it changes.
  follow(cx, dir, map) {
    cx.spawn(async (cx) => {
      const all = async () => {
        const r = await exec("/bin/sh", ["-c", DUMP, "sh", dir]).catch(() => null);
        map.clear();
        for (const [k, v] of parseDump(r?.stdout)) map.set(k, map === this.recs ? reread(v) : v);
      };
      await all();
      if (map === this.recs) this.recsLoaded = true;
      cx.notify();
      for (;;) {
        const changed = await watchFolder(dir).catch(() => null);
        if (!changed) { await sleep(cx, 5000); await all(); cx.notify(); continue; }
        if (changed.includes(dir) || changed.includes(`${dir}/`)) await all();
        else for (const path of changed) {
          const name = path.split("/").pop();
          if (!name.endsWith(".json")) continue;
          const text = await readTextFile(path).catch(() => null);
          let v = null;
          try { v = text ? JSON.parse(text) : null; } catch {}
          if (v) map.set(name.slice(0, -5), map === this.recs ? reread(v) : v); else map.delete(name.slice(0, -5));
        }
        // Tool calls come several a second across sessions: one redraw a tick is enough for them.
        if (changed.every(liveFile)) { this.liveDirty = true; continue; }
        cx.notify();
      }
    });
  }

  // Agent colours: every scheme and each tab's own choice, from the script that paints the terminals.
  // Read at start and again whenever a tab's choice is saved (the script's tabs file changes).
  followColors(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        await this.readColors(cx);
        const dir = this.palettes?.home ? `${this.palettes.home}/data/agent-colors` : null;
        const changed = dir ? await watchFolder(dir).catch(() => null) : null;
        if (!changed) await sleep(cx, dir ? 5000 : 30000);
      }
    });
  }

  async readColors(cx) {
    const r = await exec(`${home()}/.local/bin/herdr-agent-colors`, ["palettes"]).catch(() => null);
    let next = null;
    try { next = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch {}
    if (next && JSON.stringify(next) !== JSON.stringify(this.palettes)) { this.palettes = next; cx.notify(); }
  }

  // What the panel draws with: the Agent colours of the shown tab when an agent runs in it (the rule
  // the tab bar paints the selected tab by), else the app theme as it is.
  look(base, a) {
    let opts = {};
    try { opts = layoutOptions() ?? {}; } catch {}
    if (opts.next_steps_terminal_colors === false) return base;
    const p = this.palettes;
    const tab = focused()?.tab ?? a?.tab ?? null;
    if (!p || !tab || !this.agentsNow().some((x) => x.tab === tab)) return base;
    // The Settings default as this window knows it (at once), when it is the home the script reads.
    const own = sameDir(p.home, appHome()) && typeof opts.agent_colors === "string" ? opts.agent_colors : null;
    const s = schemeOf(p, tab, own);
    if (!s) return base;
    const key = [s.name, s.bg, s.fg, s.accent, s.mid, s.dim, base.background, base.blocked, base.ansi1, base.ansi3].join("|");
    if (this.pal.key !== key) this.pal = { key, t: paletteFor(s, base) };
    return this.pal.t;
  }

  // The agent the panel is about: the one in the focused pane, else one in the shown tab, else one in
  // the shown space. Never one of another space (logic.js pickShown).
  // A terminal you look at whose session stopped is what the panel is about, so no other agent stands in for it.
  shown() {
    const f = focused();
    if (this.stoppedNow().some((e) => e.address === f?.terminal)) return null;
    return pickShown(this.agentsNow(), f);
  }

  // ---- a draw must be cheap ---------------------------------------------------------------------------------
  // Herdr cuts a draw that runs too long and lays its banner over the panel ("This view could not be
  // re-rendered ... interrupted"). Measured 2026-12-11 on a busy machine (load 17): a draw took 90 to 150 ms,
  // of which 17 to 57 ms went to asking Herdr for its terminal list once for EVERY agent, and 37 to 88 ms to
  // reading every waiting agent's last message again (briefOf: the whole message through a dozen patterns).
  // So: Herdr's lists are read once per draw, and a record's brief is worked out once per record.

  // The lists as of this draw. Outside a draw (a click, a timer) they are at most 40 ms old.
  snap() {
    const now = Date.now();
    if (!this.snapshot || now - this.snapshot.at > 40) this.snapshot = { at: now };
    return this.snapshot;
  }
  agentsNow() { const s = this.snap(); return (s.agents ??= agents()); }
  termOf(address) {
    const s = this.snap();
    if (!s.terms) { s.terms = new Map(); try { for (const t of terminals()) s.terms.set(t.address, t); } catch {} }
    return s.terms.get(address) ?? null;
  }

  // A session's name on its cards (logic.js sessionName). Which names clash is worked out once per draw.
  nameOf(a) {
    const s = this.snap();
    s.clash ??= clashingNames(this.agentsNow());
    return sessionName(a, s.clash.has(sessionName(a)));
  }

  // A record's brief: worked out when the record (or what the agent declared) is new, kept until it changes.
  // follow() puts a new object in the map whenever a file changes, so the object itself is the key.
  briefFor(rec, declared) {
    const cache = (this.briefs ??= new WeakMap());
    const k = rec ?? NO_RECORD;
    let per = cache.get(k);
    if (!per || per.size > 4) cache.set(k, (per = new Map()));
    const d = declared ?? null;
    if (!per.has(d)) per.set(d, briefOf(rec, declared));
    return per.get(d);
  }
  askFor(rec, declared, need) { return askOf(rec, declared, need, this.briefFor(rec ?? null, declared ?? null)); }

  // What a session is doing right now, from its last tool call. Not for one that has stopped.
  live(a) {
    const act = this.recs.get(`${statusKey(a.address)}.act`);
    return a.status === "working" && act?.text && act.at && Date.now() - act.at < 60 * 60 * 1000 ? act : null;
  }

  doing(t, act) {
    const age = Date.now() - act.at >= 60000 ? since(act.at) : "";
    return h_flex().w_full().min_w(0).gap(7).items_start()
      .child(div().flex_none().text_size(10).line_height("17px").font_semibold().text_color(t.working).child("NOW"))
      .child(div().flex_1().min_w(0).overflow_hidden().text_size(12).line_height("17px").text_color(t.foreground).child(act.text))
      .when(Boolean(age), (el) => el.child(div().flex_none().text_size(11).line_height("17px").text_color(t.dim).child(age)));
  }

  report(address) {
    const t = this.termOf(address);
    return t?.report ?? (t && typeof t.status === "object" ? t.status : null) ?? (t?.msg ? { msg: t.msg } : null);
  }

  need(a) {
    return classify(a.status, this.report(a.address), this.declared.get(statusKey(a.address)), a.since ?? null, recordAsks(this.recs.get(statusKey(a.address))));
  }

  // Everyone else who waits for you, top = next: by kind, then who waited longest.
  others(shown) {
    const rows = this.agentsNow().filter((a) => a.address !== shown?.address && !this.isLater(a) && !this.isDone(a)).map((a) => ({ a, need: this.need(a) })).filter((x) => x.need.section === "queue");
    rows.sort((x, y) => KINDS.indexOf(x.need.kind) - KINDS.indexOf(y.need.kind) || (x.need.since ?? Infinity) - (y.need.since ?? Infinity));
    return rows;
  }

  // ---- "Do later" (the owner, 2026-12-12) ---------------------------------------------------------------------
  // The marks are read from `shared` once per draw (kept on the snapshot); isLater() is the truth, whatever
  // sweepLater() has or has not tidied yet.
  marks() {
    const s = this.snap();
    if (!s.marks) { const m = shared(LATER_KEY); s.marks = m && typeof m === "object" && !Array.isArray(m) ? m : {}; }
    return s.marks;
  }
  isLater(a) { return laterHolds(this.marks()[statusKey(a.address)], a); }
  // Which list a session's card is in, worked out once per draw per session.
  // (A completed session does not wait for him: others() and the header counts leave it out.)
  shelf(a) {
    const s = this.snap();
    const m = (s.shelves ??= new Map());
    if (!m.has(a.address)) m.set(a.address, shelfOf({ later: this.isLater(a), completed: this.isDone(a), need: this.need(a), status: a.status, plan: this.recs.get(`${statusKey(a.address)}.plan`) ?? null,
      planReview: this.declared.get(statusKey(a.address))?.source === "plan-review", said: this.declared.get(statusKey(a.address))?.kind ?? null }));
    return m.get(a.address);
  }
  // The sessions on one list tab ("progress" | "complete" | "review"), in that tab's order.
  sessionsOn(tab) {
    const list = this.agentsNow().filter((a) => this.shelf(a) === tab);
    if (tab !== "complete" && tab !== "review") return list;
    // Newest first: Completed by when it finished (or he completed it), Later by when it was put aside (or finished).
    const at = new Map(list.map((a) => [a.address, this.listAt(a, tab)]));
    return list.sort((x, y) => at.get(y.address) - at.get(x.address));
  }
  // A live card's time on Completed / Later: his mark when there is one, else when its state last changed.
  listAt(a, tab) {
    const key = statusKey(a.address);
    if (tab === "complete" && this.isDone(a)) return this.doneMarks()[key]?.all?.at ?? 0;
    if (tab === "review" && this.isLater(a)) return this.marks()[key]?.at ?? 0;
    return this.need(a).since ?? a.since ?? 0;
  }
  // The closed cards of a tab (logic.js closedOn), once per draw.
  closedFor(tab) {
    if (tab !== "review" && tab !== "complete") return [];
    const s = this.snap();
    const m = (s.closedOn ??= {});
    return (m[tab] ??= closedOn(this.closedStore(), tab, this.liveSessions(), Date.now()));
  }
  reviewCount() { return this.agentsNow().reduce((n, a) => n + (this.shelf(a) === "review" ? 1 : 0), 0) + this.closedFor("review").length; } // for the tab's label: no list is built, the shelf is kept per draw
  setMarks(next) { setShared(LATER_KEY, next); this.snapshot = null; } // the next read is fresh
  doLater(a, cx) {
    this.setMarks({ ...this.marks(), [statusKey(a.address)]: { at: Date.now(), status: a.status } });
    this.flash("Put aside. It is under Later.", "info");
    this.trace(`do later ${a.address}`);
    cx?.notify?.();
  }
  bringBack(a, cx) {
    const { [statusKey(a.address)]: _gone, ...rest } = this.marks();
    this.setMarks(rest);
    this.flash("Brought back.", "info");
    this.trace(`bring back ${a.address}`);
    cx?.notify?.();
  }
  // Tidy-up only: a mark of a session that is in the list and no longer holds, and a mark of a session that
  // has not been in the list for 30 days. A session missing from the list (the app just started) keeps its mark.
  sweepLater() {
    const marks = this.marks();
    const keys = Object.keys(marks);
    if (!keys.length) return;
    const list = this.agentsNow();
    const now = Date.now();
    const keep = {};
    for (const k of keys) {
      const a = list.find((x) => statusKey(x.address) === k);
      if (a ? laterHolds(marks[k], a) : !(now - marks[k]?.at > LATER_KEEP_MS)) keep[k] = marks[k];
    }
    if (Object.keys(keep).length !== keys.length) this.setMarks(keep);
  }

  // ---- Closed sessions (the owner, 2026-12-13; logic.js has his words) ---------------------------------------------
  // While a session is on Later or Completed its card is copied every tick (cheap: a few strings per session).
  // When its terminal leaves Herdr's agent list (tab closed, or Claude quit and left a shell), the copy goes into
  // CLOSED_KEY. Later shows it with "Restart"; Completed keeps it for good, as a timeline by day.
  closedStore() {
    const s = this.snap();
    if (!s.closed) { const m = shared(CLOSED_KEY); s.closed = m && typeof m === "object" && !Array.isArray(m) ? m : {}; }
    return s.closed;
  }
  setClosed(next) { setShared(CLOSED_KEY, next); this.snapshot = null; }
  // The Claude sessions running now (from the hook records of the agents in the list), once per draw.
  liveSessions() {
    const s = this.snap();
    if (!s.live) {
      s.live = new Set();
      for (const a of this.agentsNow()) {
        const k = statusKey(a.address);
        for (const id of [this.recs.get(k)?.session, this.recs.get(`${k}.act`)?.session]) if (validSession(id)) s.live.add(id);
      }
    }
    return s.live;
  }
  entryOf(a, shelf) {
    const key = statusKey(a.address);
    const plan = this.recs.get(`${key}.plan`) ?? null;
    const rec = this.recs.get(key) ?? null;
    const need = this.need(a);
    const later = this.isLater(a);
    const said = plan?.rows?.length ? null : this.briefFor(rec, this.declared.get(key) ?? null);
    const mark = shelf === "review" ? (later ? this.marks()[key]?.at : null) : (this.isDone(a) ? this.doneMarks()[key]?.all?.at : null);
    return closedEntry({ key, session: rec?.session ?? this.recs.get(`${key}.act`)?.session ?? null, shelf, later,
      name: this.nameOf(a) || a.title, sentence: plan?.summary || said?.title || need.why || "", plan,
      space: a.space ?? null, spaceName: a.space_name ?? "", cwd: this.termOf(a.address)?.cwd ?? null, at: mark ?? need.since ?? a.since ?? Date.now() });
  }
  sweepClosedNow() {
    const list = this.agentsNow();
    const now = Date.now();
    const alive = new Set(list.map((a) => statusKey(a.address)));
    // Empty agent list AND empty terminal list: Herdr's view is not there (just started, machine away), not every session gone.
    let seen = list.length > 0;
    if (!seen) { this.termOf(""); seen = (this.snap().terms?.size ?? 0) > 0; }
    this.watched ??= new Map();
    this.leftAt ??= new Map();
    const gone = closedSince(this.watched, alive, seen);
    if (gone.length) {
      for (const e of gone) { this.watched.delete(e.key); this.leftAt.delete(e.key); this.trace(`closed ${e.key} (${e.shelf}) kept as ${e.session ?? "no session id"}`); }
      this.setClosed(addClosed(this.closedStore(), gone, now));
    }
    if (!seen) return;
    for (const a of list) {
      const key = statusKey(a.address);
      const shelf = this.shelf(a);
      if (shelf === "review" || shelf === "complete") { this.watched.set(key, this.entryOf(a, shelf)); this.leftAt.delete(key); continue; }
      // Left Later / Completed: kept a little longer, as quitting Claude can show "working" just before the terminal goes.
      if (!this.watched.has(key)) continue;
      if (!this.leftAt.has(key)) this.leftAt.set(key, now);
      else if (now - this.leftAt.get(key) > LEFT_GRACE_MS) { this.watched.delete(key); this.leftAt.delete(key); }
    }
    const store = this.closedStore();
    const swept = sweepClosed(store, this.liveSessions());
    if (swept !== store) this.setClosed(swept);
  }
  // "Restart" (his word): a new tab in its space (when that space is still there), in the folder the Claude session ran
  // in (its transcript says; else the terminal's last folder), resuming that session.
  async restart(cx, id) {
    const e = this.closedStore()[id];
    if (!e) return;
    if (this.busy) { this.flash("Still sending your last click.", "info"); cx.notify(); return; }
    let folder = null;
    let resume = validSession(e.session);
    if (resume) {
      const r = await exec("bash", ["-c", 'f=$(ls "$HOME"/.claude/projects/*/"$1".jsonl 2>/dev/null | head -n 1); [ -n "$f" ] || exit 3; d=$(grep -m 1 -o \'"cwd":"[^"]*"\' "$f" | head -n 1 | cut -d\'"\' -f4); [ -d "$d" ] && printf %s "$d"', "restart", e.session]).catch(() => null);
      folder = r?.code === 0 && r.stdout?.trim() ? r.stdout.trim() : null;
      if (r?.code === 3) resume = false; // its conversation file is gone: --resume would only fail
    }
    folder ??= e.cwd ?? null;
    let space = null;
    try { space = e.space && spaces().some((x) => x.id === e.space) ? e.space : null; } catch {}
    const argv = restartArgv(resume ? e.session : null);
    run("tab.new", { ...(space ? { space } : {}), ...(folder ? { folder } : {}), argv });
    this.setClosed({ ...this.closedStore(), [id]: { ...e, restarted: Date.now() } });
    this.flash(resume ? `Restarting ${e.name}.` : `Its conversation was not found, so a new session starts in ${e.name}'s folder.`, resume ? "info" : "warn");
    this.trace(`restart ${id} in ${folder ?? "(space folder)"}${space ? "" : " (space gone: current one)"}`);
    cx.notify();
  }
  // A closed card on Later moved to Completed (his "Complete", same word as on a live card).
  completeClosed(cx, id) {
    const e = this.closedStore()[id];
    if (!e) return;
    this.setClosed({ ...this.closedStore(), [id]: { ...e, shelf: "complete", at: Date.now() } });
    this.flash("Moved to Completed.", "info");
    this.trace(`complete closed ${id}`);
    cx.notify();
  }

  // ---- Stopped sessions (the owner, 2026-12-28; the top of this file has his words) ----------------------------------
  // this.stopped is filled here, outside any draw. A draw only reads it (stoppedNow).
  isAgent(address) { return this.agentsNow().some((a) => a.address === address); }
  // Each tick: what each agent is called while it runs, who just left, and which entries are over.
  watchStopped(cx, ticks) {
    this.stopped ??= new Map();
    this.agentMemory ??= new Map(); // terminal address -> name and sentence of the agent there, as last seen
    this.termOf("");
    const terms = this.snap().terms;
    if (!terms?.size) return; // Herdr's view is not there yet
    const list = this.agentsNow();
    const alive = new Set(list.map((a) => a.address));
    for (const a of list) {
      const key = statusKey(a.address);
      const plan = this.recs.get(`${key}.plan`) ?? null;
      const sentence = plan?.summary || this.briefFor(this.recs.get(key) ?? null, this.declared.get(key) ?? null).title || "";
      this.agentMemory.set(a.address, { name: this.nameOf(a) || a.title || "agent", sentence, space: a.space ?? null, spaceName: a.space_name ?? "" });
    }
    for (const address of this.agentsSeen ?? []) {
      if (!alive.has(address) && terms.has(address)) cx.spawn(async (cx) => { await this.lookAtLeft(cx, address); });
    }
    this.agentsSeen = alive;
    let changed = false;
    for (const address of this.stopped.keys()) if (alive.has(address) || !terms.has(address)) { this.stopped.delete(address); changed = true; }
    for (const address of this.agentMemory.keys()) if (!terms.has(address)) this.agentMemory.delete(address);
    if (changed) cx.notify();
    // The first sweep shortly after the start (once the records are read, for the names), then every SWEEP_MS.
    if (ticks >= 3 && this.recsLoaded !== false && !this.sweeping && Date.now() - (this.sweptAt ?? 0) >= SWEEP_MS) cx.spawn(async (cx) => { await this.sweepStopped(cx); });
  }
  // One line in clicks.log, not again while it says the same (the sweep runs every 30 s).
  sayOnce(what) { if (what !== this.saidLast) { this.saidLast = what; this.trace(clip(what, 600)); } }
  async lookAtLeft(cx, address) {
    for (const wait of LEFT_LOOKS_MS) {
      await sleep(cx, wait);
      const r = await core(["read", address]).catch(() => null);
      if (r?.code === 0 && this.noteScreen(address, r.stdout)) cx.notify();
    }
    await this.titleStopped(cx);
  }
  // A stopped session without a sentence gets the title Claude gave it, looked up once, all in one exec.
  async titleStopped(cx) {
    const need = [...(this.stopped?.values() ?? [])].filter((e) => !e.sentence && !e.titled && validSession(e.session));
    if (!need.length) return;
    for (const e of need) e.titled = true;
    const r = await exec("bash", ["-c", TITLE_SH, "title", ...need.map((e) => e.session)], { timeout: 20000 }).catch(() => null);
    if (r?.code !== 0) return;
    const titles = new Map(String(r.stdout ?? "").split("\n").map((l) => l.split("\t")).filter((x) => x[1]).map(([id, title]) => [id, clip(title, 240)]));
    let changed = false;
    for (const e of need) if (titles.has(e.session)) { e.sentence = titles.get(e.session); changed = true; }
    if (changed) { this.snapshot = null; cx.notify(); }
  }
  async sweepStopped(cx) {
    this.sweeping = true;
    this.sweptAt = Date.now();
    try {
      this.termOf("");
      const addresses = [...(this.snap().terms?.keys() ?? [])].filter((x) => !this.isAgent(x));
      if (!addresses.length) return;
      const r = await exec("env", ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "sh", "-c", SWEEP_SH, "sweep", ...addresses], { timeout: 20000 }).catch(() => null);
      if (r?.code !== 0) { this.sayOnce(`stopped sweep failed: ${clip(String(r?.stderr ?? r), 200)}`); return; }
      let changed = false;
      for (const block of String(r.stdout ?? "").split("\x1e").slice(1)) {
        const nl = block.indexOf("\n");
        if (nl > 0 && this.noteScreen(block.slice(0, nl), block.slice(nl + 1))) changed = true;
      }
      if (changed) cx.notify();
      await this.titleStopped(cx);
      this.sayOnce(`stopped sweep: ${addresses.length} terminals without an agent, ${this.stopped.size} stopped (${[...this.stopped.keys()].join(" ")})`);
    } catch (e) {
      this.sayOnce(`stopped sweep failed: ${e?.stack ?? e}`);
    } finally {
      this.sweeping = false;
    }
  }
  // What one screen says about its terminal; true when the store changed.
  noteScreen(address, screen) {
    this.stopped ??= new Map();
    const session = resumeOnScreen(screen);
    const old = this.stopped.get(address);
    if (!session || this.isAgent(address) || !this.termOf(address)) return this.stopped.delete(address);
    if (old?.session === session) return false;
    this.stopped.set(address, this.stoppedEntry(address, session));
    return true;
  }
  // The card's words: what the agent there was called while it ran; for one found at the start, its session's own
  // record when that is the session on screen, and the terminal's folder and space.
  stoppedEntry(address, session) {
    const term = this.termOf(address);
    const cwd = term?.cwd ?? null;
    const memory = this.agentMemory?.get(address);
    if (memory) return { address, session, cwd, at: Date.now(), ...memory };
    const key = statusKey(address);
    const rec = this.recs.get(key) ?? null;
    const same = rec?.session === session || this.recs.get(`${key}.act`)?.session === session;
    const sentence = same ? this.recs.get(`${key}.plan`)?.summary || this.briefFor(rec, this.declared.get(key) ?? null).title || "" : "";
    const space = term?.labels?.["herdr.space"] ?? null;
    let spaceName = "";
    try { spaceName = spaces().find((x) => x.id === space)?.name ?? ""; } catch {}
    const name = term?.labels?.where || String(cwd ?? "").split("/").filter(Boolean).pop() || address; // "webshop / 3": its space and tab
    return { address, session, cwd, at: Date.now(), name, sentence, space, spaceName };
  }
  // The stopped sessions to list, newest first, once per draw: not hidden, not just resumed.
  stoppedNow() {
    if (!this.stopped?.size) return [];
    const s = this.snap();
    if (!s.stopped) {
      const hidden = shared(HIDDEN_KEY) ?? {};
      const now = Date.now();
      s.stopped = [...this.stopped.values()].filter((e) => !(now - hidden[e.session] < HIDDEN_KEEP_MS) && !(now - this.resumed?.get(e.session) < RESTART_HIDE_MS)
        && !this.isAgent(e.address) && this.termOf(e.address)).sort((x, y) => y.at - x.at);
    }
    return s.stopped;
  }
  // "Resume": the screen is read again first, so nothing is ever typed into a terminal that has changed.
  // It holds only its own terminal, not the panel: he clicks several Resume buttons in a row and each must work.
  async resume(cx, address) {
    const e = this.stopped?.get(address);
    this.resuming ??= new Set();
    if (!e || this.resuming.has(address)) return;
    if (Date.now() - this.shownAt < GUARD_MS) { this.flash("This card had only just appeared. Click again.", "info"); return cx.notify(); }
    this.resuming.add(address);
    cx.notify();
    try {
      const r = await core(["read", address]).catch((err) => ({ code: 1, stderr: String(err) }));
      if (r.code !== 0) { this.trace(`not resumed, ${address} unread: ${clip(r.stderr || r.stdout, 200)}`); this.flash(`Not sent: ${clip(r.stderr || r.stdout, 140)}`, "error"); return; }
      this.snapshot = null; // the lists as they are now
      if (this.isAgent(address) || resumeOnScreen(r.stdout) !== e.session) {
        this.stopped.delete(address);
        this.trace(`not resumed, ${address} has changed`);
        this.flash("That terminal has changed since. Resume it there by hand.", "warn");
        return;
      }
      const sent = await core(["send", address, resumeCommand(e.session)], { timeout: 120000 }).catch((err) => ({ code: 1, stderr: String(err) }));
      if (sent.code !== 0) { this.trace(`not resumed: ${clip(sent.stderr || sent.stdout, 200)}`); this.flash(`Not sent: ${clip(sent.stderr || sent.stdout, 140)}`, "error"); return; }
      (this.resumed ??= new Map()).set(e.session, Date.now());
      this.trace(`resume ${e.session} in ${address}`);
      this.flash(`Resuming ${e.name}.`, "ok");
      (this.carrying ??= new Set()).add(address);
      cx.spawn(async (cx) => { await this.carryOn(cx, address, e.name); });
    } finally {
      this.resuming.delete(address);
      this.snapshot = null;
      this.shownAt = Date.now();
      cx.notify();
    }
  }
  // After the resume command: once Claude is up and at its prompt, it is told to go on. One wait per terminal
  // (this.carrying, which resume() marks).
  async carryOn(cx, address, name) {
    const failed = (why) => {
      this.trace(`carry-on not sent: ${why} (${address})`);
      this.flash(`${name} started, but I could not tell it to carry on. Say so in its terminal.`, "warn");
    };
    try {
      for (let i = 0; i < CARRY_LOOKS; i++) {
        await sleep(cx, CARRY_LOOK_MS);
        const a = agents().find((x) => x.address === address);
        if (a?.status === "working" || a?.status === "blocked") { this.trace(`carry-on not sent: came up ${a.status} by itself (${address})`); return; }
        if (a?.status !== "idle" && a?.status !== "done") continue;
        await sleep(cx, 2000); // idle is reported a moment before its input box takes text
        // A start-up chooser may be on the screen before any status says so: text and Enter would answer it.
        const r = await core(["read", address]).catch((err) => ({ code: 1, stderr: String(err) }));
        if (r.code !== 0) return failed(`hc error, ${clip(r.stderr || r.stdout, 200)}`);
        if (parseDialog(r.stdout)) return failed("a prompt is on its screen");
        const sent = await core(["send", address, CARRY_ON], { timeout: 120000 }).catch((err) => ({ code: 1, stderr: String(err) }));
        if (sent.code !== 0) return failed(`hc error, ${clip(sent.stderr || sent.stdout, 200)}`);
        this.trace(`carry-on sent to ${address}`);
        return;
      }
      failed("it never came up");
    } finally {
      this.carrying.delete(address);
      cx.notify();
    }
  }
  hideStopped(address, cx) {
    const e = this.stopped?.get(address);
    if (!e) return;
    const now = Date.now();
    const keep = Object.fromEntries(Object.entries(shared(HIDDEN_KEY) ?? {}).filter(([, at]) => now - at < HIDDEN_KEEP_MS));
    setShared(HIDDEN_KEY, { ...keep, [e.session]: now });
    this.snapshot = null;
    this.trace(`hide stopped ${address}`);
    cx?.notify?.();
  }
  resumeButtons(t, e, small = false, prefix = "ns-resume") {
    const tip = `Types "${resumeCommand(e.session)}" in this terminal and presses Enter`;
    const click = (cx) => cx.spawn(async (cx) => { await this.resume(cx, e.address); });
    const go = (_ev, cx) => { cx.stop_propagation(); click(cx); };
    const label = this.resuming?.has(e.address) ? "…" : "Resume";
    return h_flex().flex_none().gap(6).items_center()
      .child(small ? this.smallButton(t, `${prefix}-${e.address}`, label, tip, click, true) : this.button(t, `${prefix}-${e.address}`, label, true, go, tip))
      .child(this.smallButton(t, `${prefix}-hide-${e.address}`, "Hide", "Takes this card away. The terminal stays as it is", (cx) => this.hideStopped(e.address, cx)));
  }
  // A stopped session as a card on Progress, in the look of the live ones.
  stoppedSessionCard(t, e, current) {
    return v_flex().id(`ns-pcard-${e.address}`).w_full().flex_none().px(10).py(9).gap(6).rounded(10).border_1().cursor_pointer()
      .border_color(current ? t.accent : t.border).bg(current ? t.selected : t.surface).hover((h) => h.bg(t.hover))
      .tooltip("Click to go to its terminal")
      .on_click(() => run("pane.focus", { terminal: e.address }))
      .child(h_flex().gap(8).items_center()
        .child(h_flex().w(14).flex_none().justify_center().child(this.stepMark(t, "todo")))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(e.name))
        .child(this.chip(t, "stopped", t.ansi3)))
      .when(Boolean(e.sentence), (x) => x.child(div().w_full().min_w(0).truncate().text_size(12).text_color(t.muted).child(e.sentence)))
      .child(this.resumeButtons(t, e, false, "ns-presume"));
  }
  // The card for the terminal you are looking at.
  stoppedCard(t, e) {
    return v_flex().id("ns-stopped-here").on_size_change((s, cx) => this.measured(cx, "ask", s)).w_full().flex_none().px(10).py(9).gap(6).rounded(10).border_1().border_color(t.accent).bg(t.surface)
      .child(this.label(t, "Session stopped"))
      .child(div().w_full().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(e.name))
      .when(Boolean(e.sentence), (el) => el.child(this.wrap(t, e.sentence, 13, 19)))
      .child(this.wrap(t, resumeCommand(e.session), 11, 16, t.dim))
      .child(this.resumeButtons(t, e));
  }
  // The others, one short row each (like "Also waiting for you").
  stoppedRows(t, list) {
    return v_flex().pt(6).gap(6).child(this.label(t, `Stopped · ${list.length}`)).children(list.slice(0, 8).map((e) =>
      v_flex().id(`ns-stopped-${e.address}`).w_full().gap(3).px(9).py(7).rounded(8).border_1().border_color(t.border).bg(t.surface).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(`${e.sentence ? `${e.sentence} · ` : ""}click to go there`)
        .on_click(() => run("pane.focus", { terminal: e.address })) // pane.focus: agent.focus is for agents, and none runs there
        .child(h_flex().w_full().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child([e.name, e.name.startsWith(e.spaceName) ? "" : e.spaceName].filter(Boolean).join(" · ")))
          .child(this.resumeButtons(t, e, true)))
        // What the session was about, on its own line: beside the buttons only a few letters of it fit.
        .when(Boolean(e.sentence), (el) => el.child(div().w_full().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(e.sentence)))))
      .when(list.length > 8, (el) => el.child(div().text_size(11).text_color(t.dim).child(`+ ${list.length - 8} more stopped`)));
  }

  // ---- "Complete" (the owner, 2026-12-12; logic.js has his words) -----------------------------------------------
  // Kept in DONE_KEY, read once per draw (on the snapshot, like marks()). isDone() is the truth, whatever
  // sweepDone() has or has not tidied yet.
  doneMarks() {
    const s = this.snap();
    if (!s.done) { const m = shared(DONE_KEY); s.done = m && typeof m === "object" && !Array.isArray(m) ? m : {}; }
    return s.done;
  }
  isDone(a) { return completeHolds(this.doneMarks()[statusKey(a.address)]?.all, a); }
  stepMarks(a) { return this.doneMarks()[statusKey(a.address)]?.steps ?? NO_STEPS; }
  setDone(next) { setShared(DONE_KEY, next); this.snapshot = null; } // the next read is fresh
  // One session's entry changed: `entry` null removes it, else it replaces it.
  putDone(a, entry) {
    const { [statusKey(a.address)]: _old, ...rest } = this.doneMarks();
    this.setDone(entry ? { ...rest, [statusKey(a.address)]: entry } : rest);
  }
  doComplete(a, cx) {
    const key = statusKey(a.address);
    if (this.isLater(a)) { const { [key]: _gone, ...rest } = this.marks(); this.setMarks(rest); } // completed beats put aside
    const entry = this.doneMarks()[key] ?? {};
    this.putDone(a, { ...entry, all: { at: Date.now(), status: a.status } });
    this.flash("Moved to Completed.", "info");
    this.trace(`complete ${a.address}`);
    cx?.notify?.();
  }
  undoComplete(a, cx) {
    const { all: _gone, ...entry } = this.doneMarks()[statusKey(a.address)] ?? {};
    this.putDone(a, Object.keys(entry.steps ?? {}).length ? entry : null);
    this.flash("Brought back.", "info");
    this.trace(`bring back completed ${a.address}`);
    cx?.notify?.();
  }
  completeStep(a, id, cx) {
    const entry = this.doneMarks()[statusKey(a.address)] ?? {};
    this.putDone(a, { ...entry, steps: { ...(entry.steps ?? {}), [id]: Date.now() } });
    this.flash("Moved to Completed.", "info");
    this.trace(`complete part ${a.address}`);
    cx?.notify?.();
  }
  // One "Complete" per part of a card (the owner, 2026-12-12: "the whole timeline strings to show completed that I can
  // click - not one individual checkpoint"): every step of that part still on the card moves to Completed.
  completeRow(a, ids, cx) {
    const entry = this.doneMarks()[statusKey(a.address)] ?? {};
    const at = Date.now();
    this.putDone(a, { ...entry, steps: { ...(entry.steps ?? {}), ...Object.fromEntries(ids.map((id) => [id, at])) } });
    this.flash("Moved to Completed.", "info");
    this.trace(`complete part ${a.address} (${ids.length} steps)`);
    cx?.notify?.();
  }
  bringBackRow(a, ids, cx) {
    const gone = new Set(ids);
    const steps = Object.fromEntries(Object.entries(this.stepMarks(a)).filter(([id]) => !gone.has(id)));
    const { steps: _s, ...rest } = this.doneMarks()[statusKey(a.address)] ?? {};
    this.putDone(a, Object.keys(steps).length ? { ...rest, steps } : rest.all ? rest : null);
    this.flash("Brought back.", "info");
    this.trace(`bring back part ${a.address} (${ids.length} steps)`);
    cx?.notify?.();
  }
  bringBackStep(a, id, cx) {
    const { [id]: _gone, ...steps } = this.stepMarks(a);
    const { steps: _s, ...rest } = this.doneMarks()[statusKey(a.address)] ?? {};
    this.putDone(a, Object.keys(steps).length ? { ...rest, steps } : rest.all ? rest : null);
    this.flash("Brought back.", "info");
    this.trace(`bring back part ${a.address}`);
    cx?.notify?.();
  }
  // Tidy-up only (logic.js sweepDone); a plan that is not loaded yet keeps its parts.
  sweepDone() {
    const marks = this.doneMarks();
    if (!Object.keys(marks).length) return;
    const next = sweepDone(marks, this.agentsNow(), (k) => this.recs.get(`${k}.plan`) ?? null, Date.now(), LATER_KEEP_MS);
    if (next !== marks) this.setDone(next);
  }

  flash(text, level = "info") { this.note = { text, level, at: Date.now() }; }

  // Reads the shown agent's screen; true when the prompt on it changed.
  async readDialog(address) {
    const r = await core(["read", address]).catch(() => null);
    const parsed = r && r.code === 0 ? parseDialog(r.stdout) : null;
    const before = this.dialog && this.dialog.term === address ? dialogKey(this.dialog.parsed) : "";
    this.dialog = { term: address, parsed, at: Date.now() };
    return dialogKey(parsed) !== before;
  }

  // Not while the last click is still on its way (said), nor in the first moment a card shows (silent).
  ready() {
    if (this.busy) { this.flash("Still sending your last click.", "info"); return false; }
    if (Date.now() - this.shownAt >= GUARD_MS) return true;
    this.flash("This card had only just appeared. Click again.", "info"); // never a click that does nothing in silence
    return false;
  }

  // What a click or Enter in the panel came to, one line each, in data/next-steps/clicks.log (the last ~300).
  trace(what) {
    try {
      const line = `${new Date().toISOString()} ${this.shown()?.address ?? "-"} ${what}`;
      Promise.resolve(exec("sh", ["-c", 'printf "%s\\n" "$1" >> "$2"; n=$(wc -l < "$2"); [ "$n" -gt 600 ] && tail -n 300 "$2" > "$2.tmp" && mv "$2.tmp" "$2"; true', "log", line, `${appHome()}/data/next-steps/clicks.log`])).catch(() => null);
    } catch {}
  }

  // A row of the prompt on screen: press its digit, if that row is still what the screen shows.
  async press(cx, a, opt) {
    if (!this.ready()) return;
    this.busy = true;
    cx.notify();
    try {
      await this.readDialog(a.address);
      const d = this.dialog?.parsed;
      if (!sameOption(d, opt.n, opt.label)) { this.flash("The prompt in the terminal changed. Look again.", "warn"); return; }
      if (d.typing) { this.flash(TYPING_NOTE, "warn"); return; }
      const r = await core(["keys", a.address, String(opt.n)]).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) { this.flash(`Could not press ${opt.n}: ${clip(r.stderr, 120)}`, "error"); return; }
      await sleep(cx, 450);
      await this.readDialog(a.address);
    } finally {
      this.busy = false;
      this.shownAt = Date.now();
      cx.notify();
    }
  }

  // Tab on a multi-select question: on to the next question or the review step.
  async moveOn(cx, a) {
    if (!this.ready()) return;
    this.busy = true;
    cx.notify();
    try {
      await this.readDialog(a.address);
      if (!this.dialog?.parsed?.multi) { this.flash("The prompt in the terminal changed. Look again.", "warn"); return; }
      if (this.dialog.parsed.typing) { this.flash(TYPING_NOTE, "warn"); return; }
      await core(["keys", a.address, "tab"]).catch(() => null);
      await sleep(cx, 450);
      await this.readDialog(a.address);
    } finally {
      this.busy = false;
      this.shownAt = Date.now();
      cx.notify();
    }
  }

  // Text to the agent. At its prompt: pasted and sent. With a question on screen: typed into its
  // "Type something" row. With a permission prompt: No first, then the text as what to do instead.
  async send(cx, a, text) {
    const message = String(text ?? "").trim();
    if (!message || this.busy) { this.trace(message ? "send refused: another send is still running" : "send refused: empty text"); if (message) this.flash("Still sending your last answer.", "info"); return false; }
    this.busy = true;
    cx.notify();
    try {
      let args = ["send", a.address, message];
      if (a.status === "blocked") {
        await this.readDialog(a.address);
        const d = this.dialog?.parsed;
        const own = d?.kind === "question" && !d.multi ? d.options.find((o) => o.own) : null;
        const no = d?.kind === "permission" ? d.options.find((o) => o.n === d.no) : null;
        if (d?.kind === "question" && d.typing) {
          // The own-answer row is active already. Empty: type into it. Holding text: leave it alone.
          if (!own?.selected) { this.flash("An answer is already being typed in the terminal. Finish it there.", "warn"); return false; }
          args = ["send", "--force", a.address, message];
        } else if (own) {
          const r = await core(["keys", a.address, String(own.n)]).catch(() => null);
          if (!r || r.code !== 0) { this.flash("Could not reach the prompt's own-answer row.", "error"); return false; }
          await sleep(cx, 300);
          args = ["send", "--force", a.address, message];
        } else if (no) {
          const r = await core(["keys", a.address, String(no.n)]).catch(() => null);
          if (!r || r.code !== 0) { this.flash("Could not answer No.", "error"); return false; }
          let free = false;
          for (let i = 0; i < 12 && !free; i++) { await sleep(cx, 300); free = agents().find((x) => x.address === a.address)?.status !== "blocked"; }
          if (!free) { this.flash("Answered No, but the agent still shows a prompt. Your text was not sent.", "warn"); return false; }
        } else { this.flash("This prompt takes no typed answer from here. Use its cards, or the terminal.", "warn"); return false; }
      }
      // hc holds a send while you have an unfinished draft in that terminal (up to a minute).
      const r = await core(args, { timeout: 120000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) { this.trace(`not sent: ${clip(r.stderr || r.stdout, 200)}`); this.flash(`Not sent: ${clip(r.stderr || r.stdout, 140)}`, "error"); return false; }
      this.trace(`sent ${message.length} chars`);
      this.flash(a.status === "working" ? "Queued for the agent." : "Sent.", "ok");
      // A little button on a Progress card (and the panel's own plan request) sends to another session: it must
      // not wipe a half-typed answer for the one being looked at.
      if (a.address === this.shown()?.address) { this.picks = {}; this.clearOwn(); }
      return true;
    } finally {
      this.busy = false;
      this.shownAt = Date.now();
      cx.notify();
    }
  }

  async sendBox(cx) {
    const a = this.shown();
    if (!a) return;
    const text = this.input.value();
    if (await this.send(cx, a, text)) { this.input.set_value(""); this.text = ""; this.input.blur(); cx.notify(); }
  }

  // ---- the person's own answer to a question -----------------------------------------------------------

  ownActive() { return this.customFocus != null || Object.keys(this.custom).length > 0; }

  // Empties every own-answer box. Not from a draw: there, set `customClear` and render() does it after.
  clearOwn() {
    this.custom = {};
    this.customFocus = null;
    this.customClear = false;
    for (const st of this.customInputs ?? []) { try { if (st.value()) st.set_value(""); st.blur(); } catch {} }
  }

  // Enter in an own-answer box. One question: that text is the answer, sent now. Several: sent with the
  // others once every question has an answer; until then kept, and the next open question's box is focused.
  async submitOwn(cx, i) {
    const a = this.shown();
    const q = this.asked;
    const text = String(this.custom[i] ?? "").trim();
    if (!a || !q || !text) { this.trace(`Enter in own box ${i + 1}: nothing to send (${!a ? "no agent" : !q ? "no question on screen" : "empty"})`); return; }
    this.trace(`Enter in own box ${i + 1} of ${q.length}`);
    if (q.length > 1) {
      // Several questions (the owner, 2026-12-11: Enter must send): every question answered -> all are sent now.
      // Some still open: the text is kept and the cursor goes to the next open question's box.
      const n = answeredCount(q, this.picks, this.custom);
      if (n === q.length) { await this.send(cx, a, composeAnswer(q, this.picks, this.custom)); return; }
      let next = -1;
      for (let k = 1; k <= q.length && next < 0; k++) { const j = (i + k) % q.length; if (!answerOf(j, this.picks, this.custom)) next = j; }
      try { this.customInputs[i].blur(); } catch {}
      try { if (next >= 0) this.customInputs[next]?.focus(); } catch {}
      this.flash(`Kept, not sent yet: ${n} of ${q.length} answered. Answer question ${next + 1}, then Enter sends them all.`, "info");
      return cx.notify();
    }
    await this.send(cx, a, text);
  }

  ownBox(t, a, qi, single) {
    const st = this.customInputs[qi];
    if (!st) return null;
    const has = Boolean(String(this.custom[qi] ?? "").trim());
    const on = this.customFocus === qi;
    return h_flex().id(`ns-own-${qi}`).w_full().gap(8).items_end()
      .child(div().flex_1().min_w(0).px(8).py(4).rounded(8).border_1().border_color(on || has ? t.accent : t.border).bg(t.background)
        .tooltip(single ? "Your own answer to this question. Enter sends, Shift+Enter adds a line" : "Your own answer to this question, used in place of a card. Enter sends once every question has an answer")
        .child(Textarea.new(st).w_full().border_0().bg(t.background).text_size(12.5).text_color(t.foreground)))
      .when(single && has, (el) => el.child(h_flex().id(`ns-own-send-${qi}`).h(30).px(12).flex_none().items_center().rounded(8).cursor_pointer()
        .bg(this.busy ? t.raised : t.solid).text_color(this.busy ? t.dim : t.solid_foreground).text_size(12).font_medium()
        .on_click((_e, cx) => cx.spawn(async (cx) => { await this.submitOwn(cx, qi); }))
        .child(this.busy ? "…" : a.status === "working" ? "Queue" : "Send")));
  }

  fill(text) {
    this.input.set_value(text);
    this.text = text;
    this.input.focus();
  }

  openPlan(address) {
    run("agent.focus", { terminal: address });
    let flip = false;
    try { flip = hasStack(layout()); } catch {}
    if (!flip) return;
    run("layout.select", { stack: "main-stack", child: "plan" });
    setShared(VIEW_KEY, "plan");
    run("plan-review.focus");
  }

  async suggest(cx, a) {
    if (this.suggesting) return;
    this.suggesting = a.address;
    cx.notify();
    const r = await exec("node", [`${appHome()}/mods/next-steps/bin/herdr-next.mjs`, "suggest", statusKey(a.address), "--home", appHome()], { timeout: 120000 }).catch((e) => ({ code: 1, stderr: String(e) }));
    this.suggesting = null;
    if (r.code !== 0) this.flash(clip(r.stderr || "No suggestions.", 160), "warn");
    cx.notify();
  }

  // ---- drawing -------------------------------------------------------------------------------------

  color(t, kind) {
    return { approve: t.blocked, answer: t.ansi3, blocked: t.ansi1, review: t.accent, done: t.ansi2, waiting: t.dim, working: t.working }[kind] ?? t.dim;
  }

  label(t, text) {
    return div().pt(4).text_size(10.5).font_semibold().text_color(t.dim).child(text.toUpperCase());
  }

  wrap(t, text, size = 12.5, line = 18, color = null, bold = false) {
    return div().w_full().min_w(0).overflow_hidden().text_size(size).line_height(`${line}px`).text_color(color ?? t.foreground).when(bold, (el) => el.font_semibold()).child(text);
  }

  points(t, list) {
    return v_flex().gap(5).children(list.map((p) => h_flex().gap(8).items_start()
      .child(h_flex().w(6).h(18).flex_none().items_center().child(div().size(5).rounded(3).bg(t.muted)))
      .child(div().flex_1().min_w(0).overflow_hidden().text_size(12.5).line_height("18px").text_color(t.foreground).child(p))));
  }

  // A choice. mark: the row's digit, or a tick box for a multi-select row.
  card(t, id, o, act) {
    this.cards.push(act);
    const onClick = (_e, cx) => cx.spawn(async (cx) => { await act(cx); });
    const on = Boolean(o.picked || o.checked);
    const mark = o.checked === true || o.checked === false
      ? h_flex().size(20).flex_none().items_center().justify_center().rounded(5).border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background).text_size(12).font_semibold().text_color(t.accent_foreground).child(on ? "✓" : "")
      : h_flex().size(20).flex_none().items_center().justify_center().rounded(6).bg(on ? t.accent : t.raised).text_size(11).font_semibold().text_color(on ? t.accent_foreground : t.muted).child(String(o.mark ?? ""));
    return h_flex().id(id).w_full().gap(10).px(10).py(9).items_start().rounded(9).border_1().cursor_pointer()
      .border_color(on ? t.accent : t.border).bg(on ? tint(t.accent, 0.12) : t.surface)
      .when(Boolean(o.quiet), (el) => el.bg(t.background))
      .hover((s) => s.bg(t.hover))
      .when(this.busy, (el) => el.opacity(0.55))
      .on_click(onClick)
      .child(mark)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_start()
          .child(div().flex_1().min_w(0).overflow_hidden().text_size(12.5).line_height("20px").font_semibold().text_color(o.quiet ? t.muted : t.foreground).child(o.label))
          .when(Boolean(o.recommended), (el) => el.child(h_flex().h(20).flex_none().items_center().child(div().px(5).rounded(4).bg(tint(t.accent, CHIP_TINT)).text_size(9.5).font_semibold().text_color(t.accent).child("RECOMMENDED")))))
        .when(Boolean(o.detail), (el) => el.child(div().w_full().min_w(0).overflow_hidden().text_size(11.5).line_height("16px").text_color(t.muted).child(o.detail))));
  }

  wide(t, id, text, primary, act) {
    this.cards.push(act);
    return h_flex().id(id).w_full().h(34).flex_none().items_center().justify_center().rounded(8).border_1().cursor_pointer()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.surface)
      .text_color(primary ? t.solid_foreground : t.muted).text_size(12.5).font_semibold()
      .when(this.busy, (el) => el.opacity(0.55)).hover((s) => s.opacity(0.85))
      .on_click((_e, cx) => cx.spawn(async (cx) => { await act(cx); })).child(text);
  }

  button(t, id, text, primary, onClick, tip = null) {
    const b = h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(7).border_1().cursor_pointer()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12).font_medium()
      .hover((s) => s.opacity(0.85)).on_click(onClick).child(text);
    return tip ? b.tooltip(tip) : b;
  }

  // The prompt on the agent's screen, as cards.
  prompt(t, a, d, rec) {
    const el = v_flex().gap(8);
    if (!d) {
      // Not read yet: what the hook kept, so the question is there at once.
      const p = rec?.pending;
      if (p?.type === "question" && p.questions?.length) {
        const q = p.questions[0];
        el.child(this.label(t, p.questions.length > 1 ? `Question 1 of ${p.questions.length}` : "Question")).child(this.wrap(t, q.question, 13, 19));
        return el.children(q.options.map((o, i) => this.card(t, `ns-pend-${i}`, { mark: i + 1, label: strip(o.label), detail: o.detail, recommended: o.recommended },
          (cx) => this.press(cx, a, { n: i + 1, label: o.label }))));
      }
      if (p?.type === "permission") {
        el.child(this.label(t, `Wants to use ${p.tool}`));
        if (p.detail) el.child(this.wrap(t, p.detail));
        if (p.command) el.child(this.code(t, [p.command]));
      }
      return el.child(this.wrap(t, "Reading the prompt in the terminal…", 11.5, 16, t.dim));
    }
    if (d.tabs.length > 1) el.child(h_flex().gap(6).flex_wrap().children(d.tabs.map((tab) =>
      div().px(6).h(18).rounded(5).bg(tab.state === "answered" ? tint(t.done, CHIP_TINT) : t.raised).text_size(10.5).line_height("18px").text_color(tab.state === "answered" ? t.done : t.muted).child(`${tab.state === "answered" ? "✓ " : ""}${tab.label}`))));
    if (d.kind === "permission" || d.kind === "other") {
      el.child(this.label(t, d.title || "Permission"));
      const prose = d.notes.filter((n) => !n.code).map((n) => n.text);
      const code = d.notes.filter((n) => n.code).map((n) => n.text);
      if (prose.length) el.child(this.wrap(t, clip(prose.join(" "), 400)));
      if (code.length) el.child(this.code(t, code));
      if (d.question) el.child(this.wrap(t, d.question, 13, 19));
    } else if (d.kind === "review") {
      // The last step: your answers, and the final click.
      el.child(this.label(t, "Your answers"));
      el.child(v_flex().gap(3).children(d.notes.map((n) => this.wrap(t, n.text, 12.5, 18, /^→/.test(n.text) ? t.foreground : t.muted, /^→/.test(n.text)))));
      const submit = d.options.find((o) => o.n === 1);
      const rest = d.options.filter((o) => o.n !== 1);
      if (submit) el.child(this.wide(t, "ns-submit", submit.label, true, (cx) => this.press(cx, a, submit)));
      return el.children(rest.map((o) => this.wide(t, `ns-opt-${o.n}`, o.label, false, (cx) => this.press(cx, a, o))));
    } else {
      el.child(this.label(t, d.multi ? "Question · pick any" : "Question"));
      el.child(this.wrap(t, d.question, 13, 19));
    }
    if (d.typing) el.child(this.wrap(t, TYPING_NOTE, 11.5, 16, t.ansi3));
    el.children(d.options.map((o) => this.card(t, `ns-opt-${o.n}`, {
      mark: o.n, label: o.own ? "Type your own answer" : strip(o.label), detail: o.own ? "Write it in the box below" : o.detail,
      recommended: /\(recommended\)/i.test(o.label), checked: d.multi && !o.chat ? Boolean(o.checked) : undefined, quiet: Boolean(d.typing || o.own || o.chat || (d.kind === "review" && o.n !== 1)),
    }, async (cx) => {
      if (o.own && !d.multi) { this.input.focus(); return; }
      await this.press(cx, a, o);
    })));
    if (d.multi) el.child(h_flex().justify_end().child(this.button(t, "ns-moveon", "Continue", true, (_e, cx) => cx.spawn(async (cx) => { await this.moveOn(cx, a); }), "On to the next question or the review step (Tab)")));
    return el;
  }

  code(t, lines) {
    const shown = lines.slice(0, 14);
    return v_flex().w_full().px(9).py(7).rounded(7).bg(t.background).border_1().border_color(t.border)
      .font_family(settings().font_family ?? settings().font ?? "JetBrains Mono").text_size(11.5)
      .children(shown.map((l) => div().w_full().min_w(0).overflow_hidden().line_height("17px").text_color(t.foreground).child(l)))
      .when(lines.length > shown.length, (el) => el.child(div().text_color(t.dim).child(`… ${lines.length - shown.length} more lines in the terminal`)));
  }

  // "Where things stand": what the agent says is true now. Its own part, above the ask (see draw()).
  context(t, b) {
    // Read from its last message: its own paragraphs, whole, then its own list; a brief: its points.
    const own = b.lead?.length ? b.lead : null;
    const points = own ? b.points : b.summary;
    return v_flex().id("ns-ctx").w_full().min_w(0).gap(8)
      .child(this.label(t, "Where things stand"))
      .children((own ?? []).map((p) => this.wrap(t, p, 12.5, 18)))
      .when(points.length > 0, (el) => el.child(this.points(t, points)));
  }

  // What scrolls above the ask: your last prompts (when everything fits), then where things stand. Measured as one
  // part, so the panel opens at the ask when that and the ask do not fit.
  above(t, address, ctx, cards) {
    if (!cards.length && !ctx) return null;
    return v_flex().id("ns-above").w_full().min_w(0).flex_none().gap(GAP).on_size_change((s, cx) => this.measured(cx, "ctx", s))
      .children([cards.length ? this.promptCards(t, address, cards, false) : null, ctx].filter(Boolean));
  }
  // Where the cards go in this draw: in the scroll area with their previews, or one line each in the fixed head.
  placePrompts(t, address, view) {
    const cards = this.recs.get(`${statusKey(address)}.prompts`)?.cards ?? [];
    // A layout is remembered for one card of one session: its prompts and what is asked (view.sig).
    const key = `${address}|${cards.map((c) => c.at).join(",")}|${view.sig ?? ""}`;
    const kept = this.tight;
    // The panel's own size does not depend on the layout chosen (the scroll area's height does: the head takes from it).
    const resized = (now, then) => Boolean(now && then && Math.abs(now - then) > 20);
    const tight = Boolean(cards.length && kept?.key === key && !resized(this.sizes.panel, kept.panel) && !resized(this.sizes.width, kept.width));
    if (this.promptState?.key !== key || this.promptState?.tight !== tight) this.modeAt = Date.now();
    this.promptState = { address, key, n: cards.length, tight };
    view.ctx = this.above(t, address, view.ctx, tight ? [] : cards);
    view.pinned = tight ? this.promptCards(t, address, cards, true) : null;
  }
  // After a full layout was measured: does it fit? Only ever decided from the full layout, so it cannot flip back and
  // forth. From the tick (a height that did not change sends no event) only once the draw has had time to be laid out.
  fitPrompts(cx, fromTick = false) {
    const st = this.promptState;
    if (!st?.n || st.tight || (fromTick && Date.now() - (this.modeAt ?? 0) < 400)) return;
    if (opensAt(this.sizes.room, this.sizes.ctx, this.sizes.ask, ROOM) !== "ask") return;
    this.tight = { key: st.key, panel: this.sizes.panel, width: this.sizes.width };
    this.topAt = Date.now(); // the parts change height: place the panel again
    this.place = true;
    cx.notify();
  }
  // One line in clicks.log per shown session whenever this changes (not from a draw: trace runs a program).
  probePrompts() {
    const st = this.promptState;
    if (!st) return;
    const line = `prompt cards ${st.address}: ${st.n} cards, opens ${this.opens ?? "top"}, sizes ${this.sizes.ctx}/${this.sizes.ask}/${this.sizes.room}, mode ${st.tight ? "tight" : "full"}`;
    this.probed ??= new Map();
    if (this.probed.get(st.address) === line) return;
    this.probed.set(st.address, line);
    this.trace(line);
  }
  promptCards(t, address, cards, tight) {
    return v_flex().id("ns-prompts").w_full().min_w(0).gap(tight ? 3 : 5)
      .child(this.label(t, "Your last prompts"))
      .children(cards.map((c, i) => {
        const open = this.promptOpen?.has(`${address}|${c.at}`);
        const line = tight && !open;
        const card = (line ? h_flex().gap(7).items_center().py(2) : v_flex().gap(2).py(5)).id(`ns-prompt-${i}`).w_full().min_w(0).flex_none().px(9).rounded(line ? 6 : 8)
          .border_1().border_color(t.border).bg(t.surface).cursor_pointer()
          .hover((s) => s.bg(t.hover)).tooltip(open ? "Fold it again" : "Jump to this prompt in the terminal")
          .on_click((_e, cx) => cx.spawn(async (cx) => { await this.jump(cx, address, i); }));
        const age = c.at ? since(c.at) : "earlier";
        if (line) return card.child(div().flex_none().text_size(10).text_color(t.dim).child(age))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.foreground).child(c.preview));
        card.child(div().text_size(10).text_color(t.dim).child(c.at ? `${age} ago` : age));
        if (!open) return card.child(this.wrap(t, c.preview, 11.5, 16));
        return card.child(div().id(`ns-prompt-full-${i}`).w_full().min_w(0).max_h(tight ? 160 : 220).overflow_y_scrollbar().child(this.wrap(t, c.full, 11.5, 16)))
          .child(div().text_size(10.5).text_color(t.dim).child("Not in this terminal's history any more"));
      }));
  }
  // A click on a prompt card: find it in the terminal's history and scroll so it stands near the top.
  async jump(cx, address, i) {
    const file = this.recs.get(`${statusKey(address)}.prompts`);
    const card = file?.cards?.[i];
    if (!card) return;
    const mark = `${address}|${card.at}`;
    this.promptOpen ??= new Set();
    if (this.promptOpen.delete(mark)) return cx.notify();
    if (this.jumping) return;
    this.jumping = true;
    const unfound = (why) => { this.promptOpen.add(mark); this.trace(`prompt not found in ${address}: ${why}`); cx.notify(); };
    try {
      const read = (args) => core(["read", address, ...args, "--json"]).catch((err) => ({ code: 1, stderr: String(err) }));
      const all = await read(["--lines", "20000"]);
      const screen = all.code === 0 ? await read([]) : all;
      if (screen.code !== 0) { this.trace(`prompt jump: ${address} unread`); this.flash(`Could not read the terminal: ${clip(screen.stderr || screen.stdout, 120)}`, "error"); cx.notify(); return; }
      const rows = readRows(all.stdout);
      const row = promptRow(rows, file.prompts, file.prompts.length - 1 - i);
      if (row < 0) return unfound("not in its rows");
      const n = scrollUp(rows.length, row, readRows(screen.stdout).length);
      if (focused()?.terminal !== address) run("agent.focus", { terminal: address }); // scrolling a terminal he does not see shows nothing
      run("terminal.scroll", { to: "bottom", terminal: address });
      if (n > 0) run("terminal.scroll", { lines: -n, terminal: address });
      // Herdr's own history may be shorter than hc's: then the view did not get there.
      let view = null;
      for (const wait of n > 0 ? [400, 600] : []) {
        await sleep(cx, wait);
        try { view = panes().find((p) => p.terminal === address)?.scroll ?? null; } catch { view = null; }
        if (!view || view.from_bottom >= n) break;
      }
      if (view && view.from_bottom < n) { run("terminal.scroll", { to: "bottom", terminal: address }); return unfound(`the view goes ${view.from_bottom} of ${n} lines up`); }
      this.trace(`prompt found in ${address}: ${n} lines up`);
    } finally {
      this.jumping = false;
    }
  }
  // A shown session without a list of prompts (it started before the hook kept one): read once from its transcript.
  backfillPrompts(cx) {
    if (!this.recsLoaded) return;
    const a = this.shown();
    if (!a) return;
    const key = statusKey(a.address);
    const session = this.recs.get(`${key}.act`)?.session ?? this.recs.get(key)?.session;
    if (!validSession(session) || this.recs.get(`${key}.prompts`)?.session === session) return;
    this.promptsTried ??= new Set();
    if (this.promptsTried.has(`${key}|${session}`)) return;
    this.promptsTried.add(`${key}|${session}`);
    cx.spawn(async () => { await exec("node", [`${appHome()}/mods/next-steps/bin/herdr-next.mjs`, "prompts", key, session, "--home", appHome()], { timeout: 30000 }).catch(() => null); });
  }

  // A part's height after layout. Right after another card came up, the panel is placed once more with the
  // real heights; a later change (a full message opened, an answer typed) never moves what you are looking at.
  measured(cx, part, size) {
    const h = Math.round(Number(size?.height) / (Number(settings().zoom) || 1)); // window px -> the px written here
    if (part === "panel") { // only the prompt cards' layout asks for this one
      const w = Math.round(Number(size?.width) / (Number(settings().zoom) || 1));
      if (!Number.isFinite(h) || !Number.isFinite(w) || (this.sizes.panel === h && this.sizes.width === w)) return;
      this.sizes.panel = h;
      this.sizes.width = w;
      if (this.tight) cx.notify();
      return;
    }
    // ctx and ask arrive one after the other: the check comes once both are in.
    if (Number.isFinite(h) && this.promptState?.n && !this.promptState.tight) cx.timer.after(100, (cx) => this.fitPrompts(cx));
    if (!Number.isFinite(h) || this.sizes[part] === h) return;
    this.sizes[part] = h;
    this.sizeEvents = (this.sizeEvents ?? 0) + 1;
    // A draw is not free: only when the card just came up (it is placed again), or when the new height moves
    // the card between "opens at its top" and "opens at the ask" (the spacer comes or goes). The Progress tab
    // has no such parts, so its heights never cause a draw.
    const settling = Date.now() - this.topAt < SETTLE_MS;
    const would = this.hasCtx ? opensAt(this.sizes.room, this.sizes.ctx, this.sizes.ask, ROOM) : "top";
    if (settling) this.place = true;
    if (settling || would !== (this.opens ?? "top")) cx.notify();
  }

  // The agent's brief (or the guess): questions with choices, replies. Its points are context().
  brief(t, a, b, rec, need) {
    const el = v_flex().gap(8);
    const many = b.questions.filter((q) => q.options.length).length > 1;
    const several = b.questions.length > 1;
    // Own answers belong to this brief: another brief (or agent) starts with empty boxes.
    const key = `${a.address}|${rec?.at ?? ""}|${b.questions.length}`;
    if (key !== this.customFor) { this.customFor = key; if (this.ownActive()) { this.custom = {}; this.customFocus = null; this.customClear = true; } }
    this.asked = b.questions;
    b.questions.forEach((q, qi) => {
      el.child(this.label(t, several ? `Question ${qi + 1}` : "Question"));
      if (q.question) el.child(this.wrap(t, q.question, 13, 19));
      const typed = Boolean(String(this.custom[qi] ?? "").trim()); // the person's own text wins over a card
      el.children(q.options.map((o, oi) => this.card(t, `ns-q${qi}-${oi}`, { mark: oi + 1, label: o.label, detail: o.detail, recommended: o.recommended, picked: many && !typed && this.picks[qi] === o.label },
        async (cx) => {
          if (!this.ready()) { this.trace(`card ${oi + 1} of question ${qi + 1}: not taken (${this.busy ? "still sending" : "the card had just appeared"})`); return; }
          if (several) {
            // Several questions: the click is this question's answer (a second click takes it back). The click
            // that leaves no question open sends them all (the owner, 2026-12-11: a card click must send).
            const off = many && !typed && this.picks[qi] === o.label;
            this.picks[qi] = off ? undefined : o.label;
            if (typed) { delete this.custom[qi]; try { this.customInputs[qi]?.set_value(""); } catch {} } // a card click replaces the typed answer
            const n = answeredCount(b.questions, this.picks, this.custom);
            // Questions without cards and without typed text do not hold a card back: they have no card to click.
            const open = b.questions.filter((q2, j) => q2.options.length && !answerOf(j, this.picks, this.custom)).length;
            if (!off && open === 0) { this.trace(`card ${oi + 1} of question ${qi + 1}: sending ${n} answers`); await this.send(cx, a, composeAnswer(b.questions, this.picks, this.custom)); return; }
            if (!off) this.flash(`Picked. ${open} more to answer, then it is sent.`, "info");
            this.trace(`card ${oi + 1} of question ${qi + 1}: ${off ? "taken back" : "picked"}, ${open} still open`);
            cx.notify();
            return;
          }
          this.trace(`card ${oi + 1}: sending`);
          await this.send(cx, a, o.label);
        })));
      const own = this.ownBox(t, a, qi, !several);
      if (own) el.child(own);
    });
    if (many || (several && Object.keys(this.custom).length)) {
      const answered = answeredCount(b.questions, this.picks, this.custom);
      el.child(h_flex().gap(8).items_center().justify_end()
        .child(div().text_size(11).text_color(t.dim).child(`${answered} of ${b.questions.length} answered`))
        .when(answered > 0, (r) => r.child(this.button(t, "ns-send-picks", "Send answers", true, (_e, cx) => cx.spawn(async (cx) => { await this.send(cx, a, composeAnswer(b.questions, this.picks, this.custom)); })))));
    }
    const replies = asksGo(b, need) ? b.replies.filter((r) => r !== "Go") : b.replies; // the Go button says it
    if (replies.length) {
      el.child(this.label(t, need.section === "queue" && need.kind === "answer" ? "You could answer" : "You could say"));
      el.children(replies.map((r, i) => h_flex().id(`ns-reply-${i}`).w_full().px(10).py(7).gap(8).items_start().rounded(8).border_1().border_color(t.border).cursor_pointer()
        .hover((s) => s.bg(t.hover)).tooltip("Puts this in the box below, to edit or send")
        .on_click((_e, cx) => { this.fill(r); cx.notify(); })
        .child(h_flex().h(18).flex_none().items_center().text_size(11).text_color(t.dim).child("↳"))
        .child(div().flex_1().min_w(0).overflow_hidden().text_size(12.5).line_height("18px").text_color(t.foreground).child(r))));
    }
    return el;
  }

  // The agent's line: what it needs, who it is, how long it has waited.
  head(t, a, need, live) {
    const kind = need.section === "working" ? (need.kind ?? "working") : need.section === "quiet" ? (need.kind ?? "quiet") : need.kind;
    const color = this.color(t, kind);
    const working = need.section === "working" && need.kind !== "waiting";
    const mark = working ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900) : div().size(8).flex_none().rounded(4).bg(color);
    const who = this.nameOf(a);
    return h_flex().gap(7).items_center().min_w(0)
      .child(h_flex().w(12).flex_none().justify_center().child(mark))
      .child(div().flex_none().text_size(10.5).font_semibold().text_color(color).child((live === "unknown" ? "Blocked" : LABEL[kind] ?? "").toUpperCase()))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(who))
      .when(this.isLater(a), (el) => el.child(this.chip(t, "put aside", t.dim)))
      .when(this.isDone(a), (el) => el.child(this.chip(t, "completed", t.dim)))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(since(need.since)));
  }

  // "Do later" / "Bring back" chip on the Next steps card, in the style of "Full message"; null when neither fits.
  laterChip(t, a) {
    const put = this.isLater(a);
    if (!put && !laterOffered({ shelf: this.shelf(a), later: put, need: this.need(a), status: a.status })) return null;
    return h_flex().id("ns-later").h(20).px(7).items_center().rounded(5).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground).hover((s) => s.bg(t.hover))
      .tooltip(put ? "Back on the waiting list" : "Takes this off the waiting list; it is under Later until you start it again")
      .on_click((_e, cx) => { if (put) this.bringBack(a, cx); else this.doLater(a, cx); }).child(put ? "Bring back" : "Do later");
  }

  // "Complete" / "Bring back" chip on the Next steps card, same look as laterChip; null when neither fits.
  doneChip(t, a) {
    const done = this.isDone(a);
    if (!done && !completeOffered({ shelf: this.shelf(a), completed: false, need: this.need(a), status: a.status })) return null;
    return h_flex().id("ns-complete").h(20).px(7).items_center().rounded(5).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground).hover((s) => s.bg(t.hover))
      .tooltip(done ? "Takes it out of Completed again" : "Moves it to Completed. It comes back by itself when the session works again")
      .on_click((_e, cx) => { if (done) this.undoComplete(a, cx); else this.doComplete(a, cx); }).child(done ? "Bring back" : "Complete");
  }

  // rows, width: the others that wait and the panel's width, from draw(); without them it is never the miniature.
  agent(t, a, rows = null, width = DEFAULT_WIDTH) {
    const key = statusKey(a.address);
    const rec = this.recs.get(key) ?? null;
    const declared = this.declared.get(key) ?? null;
    const need = this.need(a);
    const live = liveDialog(a.status, this.report(a.address));
    const d = live && this.dialog?.term === a.address ? this.dialog.parsed : null;
    this.stage = "agent: brief of";
    const b = this.briefFor(rec, declared);
    this.stage = "agent: head";
    // Three parts: `head` stays in place above the scroll area, `ctx` is "Where things stand", `el` is what is
    // asked with its choices. draw() puts ctx above el and opens the panel at el when both do not fit.
    const head = this.head(t, a, need, live);
    const el = v_flex().id("ns-ask").w_full().min_w(0).gap(10).on_size_change((s, cx) => this.measured(cx, "ask", s));
    this.stage = live ? "agent: prompt" : "agent: card";

    if (live) {
      // A prompt is on screen: it is the whole of what is needed now.
      if (need.why && !d) el.child(this.wrap(t, need.why, 14, 20, null, true));
      const chip = this.laterChip(t, a);
      if (chip) el.child(this.prompt(t, a, d, rec)).child(h_flex().child(chip));
      else el.child(this.prompt(t, a, d, rec));
      return { head, ctx: null, el, box: d ? (d.kind === "permission" ? "Say what to do instead (answers No)" : d.kind === "question" && !d.multi ? "Type your own answer" : null) : null, sig: `${a.address}|live|${dialogKey(d)}|${rec?.pending?.at ?? ""}`, top: `${a.address}|live|${d?.kind ?? ""}|${d?.question ?? ""}` };
    }
    if (need.section === "working") {
      el.child(this.wrap(t, need.kind === "waiting" ? need.why : "Working. Nothing needed from you.", 13, 19, need.kind === "waiting" ? t.foreground : t.muted));
      if (need.kind !== "waiting" && need.why) el.child(this.wrap(t, clip(need.why, 160), 11.5, 16, t.dim));
      const act = this.live(a);
      if (act) el.child(this.doing(t, act));
      const mine = this.artifactsFor(a, []);
      if (mine.length) el.child(this.artifactLinks(t, a, mine));
      return { head, ctx: null, el, box: "Add an instruction (queued)", sig: `${a.address}|working`, top: `${a.address}|working` };
    }
    this.stage = "agent: context";
    const ctx = b.summary.length || b.lead?.length ? this.context(t, b) : null;
    if (rows && this.completedNow(a, rows)) { this.stage = "agent: options"; return this.miniature(t, a, head, el, b, ctx, rec, key, width); }
    this.stage = "agent: card";
    const title = b.title || need.why;
    // With the message's own paragraphs above, a headline would only repeat their first sentence.
    if (title && !b.lead?.length) el.child(this.wrap(t, title, 14, 20, null, true));
    else if (asksGo(b, need)) el.child(this.wrap(t, "It waits for your go.", 14, 20, null, true));
    if (declared?.source === "plan-review") el.child(h_flex().child(this.button(t, "ns-plan", "Open the plan", true, () => this.openPlan(a.address))));
    if (b.commands.length) el.child(this.commands(t, a, b.commands));
    const arts = this.artifactsFor(a, b.artifacts);
    if (arts.length) el.child(this.artifactLinks(t, a, arts));
    const some = b.summary.length || b.questions.length || b.replies.length || b.lead?.length;
    // It asks for a go and gives no cards: one button says it.
    if (asksGo(b, need)) el.child(h_flex().gap(8).items_center()
      .child(this.button(t, "ns-go", "Go", true, (_e, cx) => cx.spawn(async (cx) => { if (this.ready()) await this.send(cx, a, "Go"); })))
      .child(div().text_size(11).text_color(t.dim).child("Sends \"Go\". For anything else, type below.")));
    this.stage = "agent: brief";
    if (b.questions.length || b.replies.length) el.child(this.brief(t, a, b, rec, need));
    this.stage = "agent: foot";
    if (!title && !some) el.child(this.wrap(t, "Nothing asked. Type below to give the next instruction.", 12.5, 18, t.muted));

    // Without the agent's own brief: say so, and offer a small model's suggestions once.
    const foot = h_flex().gap(8).items_center().flex_wrap();
    let footed = Boolean(rec?.reply) || (some && (b.source === "parsed" || b.source === "model"));
    if (b.source === "parsed" && some) foot.child(div().text_size(10.5).text_color(t.dim).child("Read from its last message"));
    if (b.source === "model") foot.child(div().text_size(10.5).text_color(t.dim).child("Suggested by Haiku"));
    if (rec?.reply && b.source !== "agent" && b.source !== "model") {
      foot.child(this.suggesting === a.address
        ? h_flex().gap(6).items_center().text_size(11).text_color(t.muted).child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.working).spin(900)).child("Asking Haiku…")
        : h_flex().id("ns-suggest").h(20).px(7).items_center().rounded(5).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground).hover((s) => s.bg(t.hover))
          .tooltip("A small model (Haiku) reads the last message and writes points and replies. Uses a little of your plan, only when you click.")
          .on_click((_e, cx) => cx.spawn(async (cx) => { await this.suggest(cx, a); })).child("Suggest replies"));
    }
    if (rec?.reply) {
      const open = this.full.has(a.address);
      foot.child(h_flex().id("ns-full").h(20).px(7).items_center().rounded(5).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { if (open) this.full.delete(a.address); else this.full.add(a.address); cx.notify(); }).child(open ? "Hide full message" : "Full message"));
    }
    // GPUI elements cannot be asked for their children: `footed` says whether the row has any.
    const later = this.laterChip(t, a);
    if (later) { foot.child(later); footed = true; }
    const complete = this.doneChip(t, a);
    if (complete) { foot.child(complete); footed = true; }
    if (footed) el.child(foot);
    if (rec?.reply && this.full.has(a.address)) {
      el.child(div().w_full().min_w(0).p(10).rounded(8).bg(t.background).border_1().border_color(t.border).text_size(12).child(TextView.markdown(`ns-full-${key}-${rec.at}`, rec.reply)));
    }
    return { head, ctx, el, box: need.section === "queue" && need.kind === "answer" ? "Type your answer" : "Type the next instruction", sig: `${a.address}|${rec?.at ?? ""}|${declared?.at ?? ""}|${a.status}`, top: `${a.address}|${rec?.agent?.at ?? rec?.turn ?? ""}|${declared?.at ?? ""}` };
  }

  // Commands the person must run (sudo, a login): each in a box with Copy and Run in a new terminal
  // (the owner, 2026-12-09: "make it as easy as possible to complete each step"). Run opens a tab in this
  // space that shows the command and runs it; sudo then asks for the password there, and the shell
  // stays open afterwards. Nothing runs without that click.
  commands(t, a, list) {
    const mono = settings().font_family ?? settings().font ?? "JetBrains Mono";
    const col = v_flex().gap(8);
    const key = statusKey(a.address), stamp = runStamp(this.recs.get(key));
    const mark = `${key}|${stamp}`;
    const states = list.map((_c, i) => runState(this.runOf(key, i), stamp));
    list.forEach((cmd, i) => {
      const id = `${key}-${i}`;
      const st = states[i], r = this.runOf(key, i);
      const label = st === "running" ? "Running in its tab…" : st === "ok" ? "✓ Done" : st === "failed" ? `Failed (exit ${Number(r.code)}) · Run again` : st === "stopped" ? "Stopped · Run again" : "Run in new terminal";
      const tip = st === "running" ? "It runs in its own tab. A sudo command waits for your password there. This turns to Done by itself when it ends."
        : st === "ok" ? "It ran without an error."
        : "Opens a new terminal tab, shows the command and runs it. A sudo command asks for your password there.";
      col.child(v_flex().w_full().min_w(0).gap(7).p(9).rounded(8).bg(t.background).border_1().border_color(t.border)
        .child(div().w_full().min_w(0).text_size(10.5).text_color(t.muted).child(list.length > 1 ? `Run this (${i + 1} of ${list.length})` : "Run this"))
        .child(div().w_full().min_w(0).font_family(mono).text_size(12).line_height("17px").text_color(t.foreground).child(TextView.markdown(`ns-cmd-${id}`, "```\n" + cmd.replace(/`{3,}/g, "") + "\n```").selectable(true)))
        .child(h_flex().gap(8).flex_wrap()
          .child(this.button(t, `ns-cmd-run-${id}`, label, st !== "running" && st !== "ok", (_e, cx) => { this.runCommand(a, cmd, i); cx?.notify?.(); }, tip))
          .child(this.button(t, `ns-cmd-copy-${id}`, "Copy", false, (_e, cx) => cx.spawn(async (cx) => {
            const r = await exec("wl-copy", ["--", cmd]).catch(() => null);
            if (r?.code === 0) (this.cmdTouched ??= new Set()).add(mark); // run by hand somewhere: the Done button is how the panel hears of it
            this.flash(r?.code === 0 ? "Copied. Paste with Ctrl+V." : "Could not copy (wl-copy failed).", r?.code === 0 ? "ok" : "error");
            cx.notify();
          }), "Puts the command on the clipboard"))));
    });
    // Once a command was started or copied: "Done", for when the panel cannot see the end by itself.
    const told = this.cmdTold?.has(mark) || (states.every((x) => x === "ok") && list.every((_c, i) => this.runOf(key, i)?.state === "told"));
    if (told) col.child(div().text_size(11).text_color(t.dim).child("The agent was told. It checks and carries on."));
    else if (this.cmdTouched?.has(mark) || states.some((x) => x !== "none")) col.child(h_flex().gap(8).items_center().flex_wrap()
      .child(this.button(t, `ns-cmd-done-${key}`, "Done", states.every((x) => x === "none"), (_e, cx) => cx.spawn(async (cx) => {
        if (!this.ready() || !(await this.send(cx, a, doneText(list)))) return;
        this.markTold(key, stamp, list.length);
        cx.notify();
      }), "Tells the agent you ran it, so it checks the result and carries on"))
      .child(div().text_size(11).text_color(t.dim).child(states.some((x) => x === "running") ? "Turns to Done by itself when the command ends." : "Click when you have run it: the agent checks and carries on.")));
    return col;
  }

  runOf(key, i) { return this.recs.get(`${key}.run${i}`) ?? null; }

  // The agent has heard about this card's commands: in memory at once, and in each run's file so that a reload of
  // the panel does not tell it twice.
  markTold(key, stamp, count) {
    (this.cmdTold ??= new Set()).add(`${key}|${stamp}`);
    for (let i = 0; i < count; i++) {
      const r = this.runOf(key, i);
      if (r?.state !== "done" || String(r.brief) !== stamp) continue;
      this.recs.set(`${key}.run${i}`, { ...r, state: "told" });
      Promise.resolve(exec("/bin/sh", ["-c", TOLD_SH, "sh", `${appHome()}/data/next-steps/${key}.run${i}.json`])).catch(() => null);
    }
  }

  // Each tick: a command started from a card has ended and its agent has not heard. All of the card's commands
  // without an error, or one that failed: said to the agent once, so it checks and carries on without a click.
  // Not while the agent works already (the person told it), nor into a prompt on its screen.
  reportRuns(cx) {
    if (this.busy || this.reporting) return;
    let keys = null;
    for (const [k, v] of this.recs) {
      if (v?.state !== "done" || !/\.run\d$/.test(k)) continue;
      const key = k.slice(0, -5);
      if (String(v.brief) === runStamp(this.recs.get(key))) (keys ??= new Set()).add(key);
    }
    if (!keys) return;
    for (const key of keys) {
      const rec = this.recs.get(key), stamp = runStamp(rec), mark = `${key}|${stamp}`;
      const list = this.briefFor(rec, this.declared.get(key) ?? null).commands;
      if (this.cmdTold?.has(mark)) { this.markTold(key, stamp, list.length); continue; }
      const report = runReport(list, list.map((_c, i) => this.runOf(key, i)), stamp);
      if (!report) continue;
      const a = agents().find((x) => statusKey(x.address) === key);
      if (!a || a.status === "blocked") continue;
      if (a.status === "working") { this.markTold(key, stamp, list.length); continue; }
      const tries = (this.runTries ??= new Map());
      if ((tries.get(mark) ?? 0) >= RUN_TRIES) continue;
      tries.set(mark, (tries.get(mark) ?? 0) + 1);
      this.reporting = true;
      cx.spawn(async (cx) => {
        try {
          if (!(await this.send(cx, a, report.text))) return;
          this.markTold(key, stamp, list.length);
          this.trace(`command ${report.ok ? "finished" : "failed"}: told ${a.address}`);
          this.flash(report.ok ? "The command finished. The agent was told to check and carry on." : "The command failed. The agent was told and looks at it.", report.ok ? "ok" : "warn");
        } finally { this.reporting = false; cx.notify(); }
      });
      return; // one send at a time
    }
  }

  // The artifacts each session published, so a card can link them without the agent repeating the link.
  loadArtifacts(cx) {
    cx.spawn(async (cx) => {
      const r = await exec("python3", ["-I", `${appHome()}/mods/next-steps/bin/session-artifacts.py`, appHome()], { timeout: 15000 }).catch(() => null);
      if (r?.code !== 0) return;
      let m = null;
      try { m = JSON.parse(r.stdout); } catch { return; }
      if (JSON.stringify(m) !== JSON.stringify(this.arts)) { this.arts = m; cx.notify(); }
    });
  }

  // What to offer on a card: links in the agent's message first, then its session's newest artifacts.
  artifactsFor(a, urls) {
    const mine = this.arts[statusKey(a.address)] ?? [];
    const titled = (u) => mine.find((x) => x.url === u)?.title ?? "";
    const list = urls.map((u) => ({ url: u, title: titled(u) }));
    for (const x of mine) if (!list.some((y) => y.url === x.url)) list.push({ url: x.url, title: x.title });
    return list.slice(0, 3);
  }

  // Artifacts to review: one button each, opened as a tab in the Claude Artifacts window (artifacts-app).
  artifactLinks(t, a, list) {
    const col = v_flex().gap(6);
    col.child(div().text_size(10.5).text_color(t.muted).child(list.length > 1 ? "Artifacts of this session" : "Artifact of this session"));
    list.forEach((x, i) => col.child(h_flex().child(this.button(t, `ns-art-${statusKey(a.address)}-${i}`, `Open: ${clip(x.title || "artifact", 44)}`, i === 0,
      (_e, cx) => cx.spawn(async (cx) => { await openArtifact(x.url, cx); }), `${x.title ? `${x.title}\n` : ""}${x.url}\nOpens as a tab in Claude Artifacts`))));
    return col;
  }

  runCommand(a, cmd, i = 0) {
    const key = statusKey(a.address), stamp = runStamp(this.recs.get(key));
    const st = runState(this.runOf(key, i), stamp), r = this.runOf(key, i);
    if (st === "ok") { this.flash("This ran without an error already.", "info"); return; }
    // Running: not a second time. Unless its tab never said that it started (it did not open): then try again.
    if (st === "running" && (r.term || Date.now() - r.at < 5000)) { this.flash("It is running in its own tab. Finish it there.", "info"); return; }
    const name = /(^|\s)sudo\s/.test(cmd) ? "sudo" : "Run";
    this.recs.set(`${key}.run${i}`, { brief: stamp, i, state: "running", code: null, term: "", at: Date.now() }); // shown at once; the tab's own file replaces it
    (this.cmdTouched ??= new Set()).add(`${key}|${stamp}`);
    run("tab.new", { name, space: a.space, argv: ["bash", "-c", RUN_SH, "run", cmd, `${appHome()}/data/next-steps/${key}.run${i}.json`, stamp, String(i)] });
  }

  tab() { return tabOf(shared(TAB_KEY)); }

  // o: pad (px), size (text), count (a number shown after the label when > 0), tip (tooltip).
  tabButton(t, id, name, text, o = {}) {
    const on = this.tab() === name;
    const size = o.size ?? 12;
    return h_flex().id(id).h(24).px(o.pad ?? 9).flex_none().items_center().gap(4).rounded(6).cursor_pointer().text_size(size)
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
      .when(!on, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .when(Boolean(o.tip), (el) => el.tooltip(o.tip))
      .on_click(() => setShared(TAB_KEY, name)).child(text)
      .when(o.count > 0, (el) => el.child(div().flex_none().text_size(size - 1).font_normal().text_color(t.dim).child(String(o.count))));
  }

  stepColor(t, st) { return { done: t.done, work: t.working, stuck: t.blocked }[st] ?? t.dim; }

  // One thin segment per step: the whole plan at a glance.
  segments(t, plan) {
    const steps = (plan.rows ?? []).flatMap((r) => r.steps ?? []).slice(0, 60);
    return h_flex().w_full().gap(2).children(steps.map((st) => div().flex_1().h(5).rounded(2).bg(st.st === "todo" ? tint(t.foreground, 0.18) : this.stepColor(t, st.st))));
  }

  stepMark(t, st) {
    if (st === "work") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    if (st === "done") return h_flex().size(14).flex_none().items_center().justify_center().rounded(7).bg(t.done).text_color(t.background).text_size(9.5).font_semibold().child("✓");
    if (st === "stuck") return h_flex().size(14).flex_none().items_center().justify_center().rounded(7).bg(t.blocked).text_color(t.background).text_size(10).font_semibold().child("!");
    return div().size(10).flex_none().rounded(5).border_1().border_color(t.dim);
  }

  chip(t, text, color) {
    return h_flex().h(17).px(5).flex_none().items_center().rounded(4).bg(tint(color, CHIP_TINT)).text_size(10).text_color(color).child(text);
  }

  // The steps of one plan as a timeline: a group per thing asked for, a mark and a line per step.
  // act: on a Progress card each step gets a "Complete" button, and the steps he completed are left out (their
  // count is one line at the end); without it the timeline is drawn whole, as ever.
  timeline(t, a, plan, st, running = true, act = false) {
    const flips = (this.stepFlip[a.address] ??= {});
    const now = Date.now();
    const el = v_flex().w_full().gap(12).pt(2);
    const split = act ? splitSteps(plan, this.stepMarks(a)) : null;
    const shown = split ? split.rows : plan.rows.map((row, ri) => ({ ri, title: row.title, steps: row.steps.map((step, si) => ({ si, step })) }));
    shown.forEach(({ ri, steps }) => {
      const row = plan.rows[ri];
      if (act && !steps.length) return; // every part of this row is under Completed
      const rs = st.rows[ri];
      // A click on the headline folds this part to its headline alone, and opens it again (the owner, 2026-12-12).
      const fold = `${a.address}\n${row.title ?? ""}`;
      const folds = (this.rowFold ??= new Set());
      const shut = folds.has(fold);
      const group = v_flex().w_full()
        .child(h_flex().id(`ns-row-${a.address}-${ri}`).gap(6).items_center().when(!shut, (x) => x.pb(6)).cursor_pointer()
          .on_click((_e, cx) => { if (shut) folds.delete(fold); else folds.add(fold); cx.notify(); })
          .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(10).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(rs.queued ? t.dim : t.foreground).child(`${rs.queued ? "NEXT UP · " : ""}${(row.title || "Steps").toUpperCase()}`))
          .child(div().flex_none().text_size(10.5).text_color(t.dim).child(`${rs.done} of ${rs.total}`))
          // One "Complete" for the whole part, not one per step (the owner, 2026-12-12).
          .when(act, (x) => x.child(h_flex().id(`ns-row-done-${a.address}-${ri}`).h(17).px(5).flex_none().items_center().rounded(4).cursor_pointer().text_size(10).text_color(t.dim)
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(`Moves this part (${steps.length} ${steps.length === 1 ? "step" : "steps"}) to Completed`)
            .on_click((_e, cx) => { cx.stop_propagation(); this.completeRow(a, steps.map(({ step }) => stepId(row.title, step.title)), cx); }).child("Complete"))));
      if (shut) { el.child(group); return; }
      steps.forEach(({ si, step }, n) => {
        const k = `${ri}-${si}`;
        const last = n === steps.length - 1;
        // Finished, in work and stuck steps show their sentence; a planned one on a click.
        const shows = (step.st !== "todo") !== Boolean(flips[k]);
        const tip = stepTip(step, now); // when it finished / started (the owner, 2026-12-12: timestamps on hover)
        group.child(h_flex().id(`ns-step-${a.address}-${k}`).w_full().gap(9).items_stretch().cursor_pointer()
          .on_click((_e, cx) => { flips[k] = !flips[k]; cx.notify(); })
          .child(v_flex().w(16).flex_none().items_center().pt(2)
            .child(h_flex().id(`ns-mark-${a.address}-${k}`).h(16).flex_none().items_center().when(Boolean(tip), (x) => x.tooltip(tip))
              .child(step.st === "work" && !running ? div().size(10).flex_none().rounded(5).border_2().border_color(t.working) : this.stepMark(t, step.st)))
            .when(!last, (x) => x.child(div().w(2).flex_1().mt(2).rounded(1).bg(step.st === "done" ? tint(t.done, 0.4) : t.border))))
          .child(v_flex().flex_1().min_w(0).pb(last ? 0 : 9).gap(1)
            .child(h_flex().gap(6).items_start()
              .child(div().flex_1().min_w(0).overflow_hidden().text_size(12.5).line_height("19px").text_color(step.st === "todo" ? t.muted : t.foreground).when(step.st === "work", (x) => x.font_semibold()).child(step.title))
              .when(step.st === "work" && !running, (x) => x.child(this.chip(t, "paused", t.working)))
              .when(step.st === "stuck", (x) => x.child(this.chip(t, "stuck", t.blocked))))
            .when(shows && Boolean(step.why), (x) => x.child(this.wrap(t, step.why, 12, 17, step.st === "stuck" ? t.blocked : t.muted)))));
      });
      el.child(group);
    });
    const n = split?.moved.length ?? 0;
    if (n) el.child(div().id(`ns-moved-${a.address}`).text_size(11).text_color(t.dim).cursor_pointer().tooltip("Show them")
      .on_click(() => setShared(TAB_KEY, "complete")).child(`${n} ${n === 1 ? "part is" : "parts are"} under Completed`));
    return el;
  }

  // Completed tab: a session that is still in progress and has parts he completed (the owner, 2026-12-12: "The non-finished
  // build will show up in completed as a dimmed/shadow of what's in progress."). Only called when that tab is shown.
  // The marks are looked at first; the plan is read only for a session that has some.
  shadows() {
    const out = [];
    for (const a of this.agentsNow()) {
      const marks = this.stepMarks(a);
      if (!Object.keys(marks).length || this.shelf(a) === "complete") continue;
      const plan = this.recs.get(`${statusKey(a.address)}.plan`) ?? null;
      const { moved } = splitSteps(plan, marks);
      if (moved.length) out.push({ a, plan, moved, at: Math.max(...moved.map((m) => Number(m.at) || 0)) });
    }
    return out.sort((x, y) => y.at - x.at);
  }

  // A day on the Completed timeline.
  dayHead(t, label) {
    return div().w_full().flex_none().pt(4).text_size(10.5).font_semibold().text_color(t.muted).child(label.toUpperCase());
  }
  smallButton(t, id, label, tip, fn, primary = false) {
    return h_flex().id(id).h(20).px(8).flex_none().items_center().rounded(5).cursor_pointer().text_size(10.5)
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).hover((s) => (primary ? s.opacity(0.85) : s.bg(t.hover)))
      .tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); fn(cx); }).child(label);
  }
  // The card of a session whose terminal closed (the owner, 2026-12-13): on Later with "Restart" (and "Complete" to file
  // it under Completed), on Completed with a quiet "Restart". A click on its top opens its steps, as on a live card.
  closedCard(t, id, e, tab) {
    const k = `closed:${id}`;
    const open = this.opened.has(k);
    const flip = (_e, cx) => { if (open) this.opened.delete(k); else this.opened.add(k); cx.notify(); };
    const st = e.plan ? planStats(e.plan) : null;
    const later = tab === "review";
    const tip = `${later ? (e.later ? "Put aside" : "Finished") : "Finished"} ${stampOf(e.at)}${e.closedAt ? ` · closed ${stampOf(e.closedAt)}` : ""}${e.cwd ? ` · ${e.cwd}` : ""}`;
    const card = v_flex().id(`ns-closed-${id}`).w_full().flex_none().px(10).py(9).gap(6).rounded(10).border_1().border_color(t.border).bg(t.surface)
      .when(!open, (x) => x.hover((h) => h.bg(t.hover)))
      .child(h_flex().id(`ns-closed-head-${id}`).gap(8).items_center().cursor_pointer().tooltip(open ? "Make this card small" : "Open this card").on_click(flip)
        .child(h_flex().w(14).flex_none().justify_center().child(this.stepMark(t, later ? "todo" : "done")))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(e.name))
        .when(Boolean(st), (x) => x.child(div().flex_none().text_size(10.5).text_color(t.muted).child(`${st.done} of ${st.total}`))));
    if (e.sentence) card.child(div().id(`ns-closed-s-${id}`).w_full().min_w(0).cursor_pointer().on_click(flip)
      .child(open ? this.wrap(t, e.sentence, 13, 19) : div().w_full().min_w(0).truncate().text_size(12).text_color(t.muted).child(e.sentence)));
    if (e.plan) card.child(this.segments(t, e.plan));
    const restartTip = e.session ? "Opens a new tab in its space and folder and resumes this Claude session" : "Its session id was not recorded: opens a new Claude session in its folder";
    card.child(h_flex().gap(8).items_center()
      .child(div().id(`ns-closed-when-${id}`).flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(tip)
        .child(`Closed${e.closedAt ? ` ${since(e.closedAt)} ago` : ""}${e.spaceName ? ` · ${e.spaceName}` : ""}`))
      .when(later, (x) => x.child(this.smallButton(t, `ns-closed-done-${id}`, "Complete", "Moves it to Completed", (cx) => this.completeClosed(cx, id))))
      .child(this.smallButton(t, `ns-restart-${id}`, "Restart", restartTip, (cx) => cx.spawn(async (cx) => { await this.restart(cx, id); }), later)));
    if (open && e.plan) for (const [ri, r] of e.plan.rows.entries()) {
      card.child(v_flex().w_full().gap(4).pt(2)
        .when(Boolean(r.title), (x) => x.child(div().w_full().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(r.title.toUpperCase())))
        .children(r.steps.map((s, si) => h_flex().id(`ns-closed-step-${id}-${ri}-${si}`).w_full().min_w(0).gap(8).items_center()
          .child(h_flex().w(14).flex_none().justify_center().child(this.stepMark(t, s.st === "work" ? "todo" : s.st)))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(s.st === "done" ? t.foreground : t.muted).child(s.title)))));
    }
    return card;
  }

  shadowCard(t, a, plan, moved) {
    const total = (plan.rows ?? []).reduce((n, r) => n + (r.steps?.length ?? 0), 0);
    const name = this.nameOf(a) || a.title || "agent";
    return v_flex().id(`ns-shadow-${a.address}`).w_full().flex_none().px(10).py(9).gap(6).rounded(10).border_1().border_color(t.border)
      .child(h_flex().id(`ns-shadow-head-${a.address}`).gap(8).items_center().cursor_pointer().opacity(0.55).tooltip("Still in progress. Click to see it under Progress")
        .on_click(() => setShared(TAB_KEY, "progress"))
        .child(h_flex().w(14).flex_none().justify_center().child(this.stepMark(t, a.status === "working" ? "work" : "todo")))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(name))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(`${moved.length} of ${total} · in progress`)))
      .when(Boolean(plan.summary), (x) => x.child(div().w_full().min_w(0).truncate().text_size(12).text_color(t.muted).opacity(0.55).child(plan.summary)))
      .child(this.segments(t, plan).opacity(0.55))
      .children(this.movedRows(moved).map(({ ri, title, parts }) => v_flex().w_full().gap(4).pt(2)
        // One "Bring back" per part, like one "Complete" per part on Progress (the owner, 2026-12-12).
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).font_semibold().text_color(t.foreground).child((title || "Steps").toUpperCase()))
          .child(h_flex().id(`ns-row-back-${a.address}-${ri}`).h(18).px(6).flex_none().items_center().rounded(4).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground)
            .hover((s) => s.bg(t.hover)).tooltip("Back on Progress").on_click((_e, cx) => { cx.stop_propagation(); this.bringBackRow(a, parts.map((m) => m.id), cx); }).child("Bring back")))
        .children(parts.map((m) => h_flex().id(`ns-shadow-step-${a.address}-${m.ri}-${m.si}`).w_full().min_w(0).gap(8).items_center()
          .child(h_flex().id(`ns-shadow-mark-${a.address}-${m.ri}-${m.si}`).w(14).flex_none().justify_center().tooltip(`Completed by you ${stampOf(Number(m.at))}`).child(this.stepMark(t, "done")))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(m.step.title))))));
  }

  // The parts he completed, by the part of the plan they belong to, in plan order.
  movedRows(moved) {
    const rows = [];
    for (const m of moved) {
      const last = rows[rows.length - 1];
      if (last && last.ri === m.ri) last.parts.push(m);
      else rows.push({ ri: m.ri, title: m.row, parts: [m] });
    }
    return rows;
  }

  // Progress tab open: every session without a plan is asked for it once, by itself (the owner, 2026-12-09:
  // "I don't want to click every time"). Only an idle or finished agent, so no prompt on its screen takes
  // the text as an answer and no running job gets a message mid-turn; one per tick, once per session.
  autoAskPlan(cx) {
    // Not before the plan files are read: a panel just opened would ask every session, plans or not
    // (the owner, 2026-12-11: one session got the request three times).
    if (this.busy || !this.recsLoaded || this.tab() !== "progress") return;
    // Only a session that reports into this home (its Activity hook keeps <terminal>.act.json here): a
    // second Herdr app on another home (a test instance) sees the same sessions over hc but not their
    // plans, and asked them again at every restart (the owner, 2026-12-11).
    const a = agents().find((x) => (x.status === "idle" || x.status === "done") && !this.askedPlan.has(x.address)
      && this.recs.has(`${statusKey(x.address)}.act`)
      && !this.recs.get(`${statusKey(x.address)}.plan`)?.rows?.length
      && this.shelf(x) === "progress"); // a finished or put-aside session is not asked (the owner, 2026-12-12)
    if (!a) return;
    this.askedPlan.add(a.address);
    cx.spawn(async (cx) => { await this.send(cx, a, ASK_PLAN); });
  }

  // ---- the miniature of options (the owner, 2026-12-12; the words are in the header) ---------------------------------
  // "All completed", seen from this tab: the shown session is on Completed and `rows` (the others that wait) is empty.
  completedNow(a, rows) {
    return Boolean(a) && allCompleted({ status: a.status, shelf: this.shelf(a), others: rows.length });
  }

  // The options file for this run, as the panel uses it. Checked once per record object (follow() puts a new one in the
  // map whenever the file changes), like briefFor; only a "looking" file is looked at again, for its age.
  optionsFor(file, sig) {
    const cache = (this.optionCache ??= new WeakMap());
    const k = file && typeof file === "object" ? file : NO_RECORD;
    let per = cache.get(k);
    if (!per || per.size > 4) cache.set(k, (per = new Map()));
    let r = per.get(sig);
    if (!r || (r.state === "looking" && Date.now() - r.at >= COUNCIL_LOOK_MS)) per.set(sig, (r = optionsOf(file, sig)));
    return r;
  }

  // The start times of the councils this panel started in the last hour (kept in COUNCIL_KEY, so a restart keeps them).
  councilRuns(now = Date.now()) {
    const v = shared(COUNCIL_KEY);
    return Array.isArray(v?.runs) ? v.runs.filter((r) => typeof r === "number" && now - r < 3600000) : [];
  }

  // One council run: the runner writes the options file and ends when it has its options (exit 0 ready, 1 failed, 3 busy).
  // One in flight at a time; the panel hears of the result from the file, not from here.
  startCouncil(cx, a, sig, force) {
    const key = statusKey(a.address), now = Date.now();
    setShared(COUNCIL_KEY, { runs: [...this.councilRuns(now), now].slice(-COUNCIL_PER_HOUR * 2) });
    this.council.running = { key, sig, at: now };
    cx.notify();
    cx.spawn(async (cx) => {
      try { await exec("node", [`${appHome()}/mods/next-steps/bin/herdr-council.mjs`, "run", key, "--home", appHome(), "--sig", sig, ...(force ? ["--force"] : [])], { timeout: COUNCIL_RUN_MS }); } catch {}
      this.council.running = null;
      cx.notify();
    });
  }

  // "Look again": a forced run for this completed run. Not counted as tried, but counted in the hour's runs.
  lookAgain(cx, a, sig) {
    if (this.council.running) { this.flash("The council is still looking.", "info"); cx.notify(); return; }
    if (this.councilRuns().length >= COUNCIL_PER_HOUR) { this.flash(`The council already ran ${COUNCIL_PER_HOUR} times this hour.`, "info"); cx.notify(); return; }
    this.startCouncil(cx, a, sig, true);
  }

  // From the tick, like autoAskPlan: a council is started by itself for a completed run (never for one he is not
  // looking at: the Next steps tab, panel open, window visible), once per run (`tried`), one at a time, 6 an hour.
  // Cheap: nothing is read or run unless every cheap condition holds first.
  autoCouncil(cx) {
    const c = this.council;
    const a = this.shown();
    if (!this.recsLoaded || !a || this.tab() !== "next" || a.status === "working" || a.status === "blocked") { c.since = 0; return; }
    const completed = this.completedNow(a, this.others(a));
    const key = statusKey(a.address);
    const sig = completed ? optionsSig(key, this.recs.get(key), this.recs.get(`${key}.plan`)) : "";
    const now = Date.now();
    if (!completed) { c.since = 0; c.sig = ""; return; }
    if (!c.since || c.sig !== sig) { c.since = now; c.sig = sig; }
    const node = column();
    const open = !node || (expanded(node.size?.px ?? DEFAULT_WIDTH) && !node.hidden);
    const due = councilDue({ loaded: this.recsLoaded, visible: window()?.visible !== false, expanded: open, tab: this.tab(), completed, since: c.since, now,
      reports: this.recs.has(`${key}.act`), state: this.optionsFor(this.recs.get(`${key}.options`) ?? null, sig).state, running: Boolean(c.running), tried: c.tried, runs: this.councilRuns(now), sig });
    if (!due) return;
    c.tried.add(sig);
    this.startCouncil(cx, a, sig, false);
  }

  // What the Next steps tab shows when everything is completed: the agent's line, "Where things stand" only when the
  // session said it is done itself (he has not read that; when he completed it, the screen is only the miniature),
  // "All completed." with a way to the finished run, then the options. `width`: the panel's, for the tiles.
  miniature(t, a, head, el, b, ctx, rec, key, width) {
    const sig = optionsSig(key, rec, this.recs.get(`${key}.plan`));
    const file = this.optionsFor(this.recs.get(`${key}.options`) ?? null, sig);
    const looking = file.state === "looking" || this.council.running?.sig === sig;
    // It ran for this run and left no file (the runner was cut off before its first write): say so and offer the button,
    // or this screen would stay at "All completed." for good (`tried` keeps a second run from starting by itself).
    const gone = file.state === "none" && !looking && this.council.tried.has(sig);
    const shownState = looking ? "looking" : gone ? "failed" : file.state;
    el.child(h_flex().w_full().min_w(0).gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(13).line_height("20px").font_semibold().text_color(t.foreground).child("All completed."))
      .child(h_flex().id("ns-opt-show").h(20).px(7).flex_none().items_center().rounded(5).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .tooltip("Shows the finished run under Completed").on_click((_e, cx) => { setShared(TAB_KEY, "complete"); cx.notify(); }).child("Show the finished run")));
    if (b.title) el.child(div().w_full().min_w(0).truncate().text_size(12).text_color(t.muted).child(b.title));
    if (looking) {
      el.child(h_flex().gap(8).items_center().child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900))
        .child(div().flex_1().min_w(0).text_size(12).line_height("17px").text_color(t.muted).child("A council is looking at what can be started next…")));
    } else if (file.state === "failed" || gone) {
      el.child(this.wrap(t, "The council found no options.", 12, 17, t.muted))
        .child(this.wrap(t, clip(gone ? "The council did not come back." : file.error, 140), 11, 16, t.dim))
        .child(h_flex().child(this.againButton(t, a, sig)));
    } else if (file.state === "ready") {
      const g = optionTiles(width);
      el.child(this.label(t, "What you can start next"))
        .child(h_flex().w_full().gap(8).flex_wrap().children(file.options.map((o) => this.tile(t, a, o, g))))
        .child(h_flex().w_full().min_w(0).gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(10.5).line_height("15px").text_color(t.dim).child(councilLine(file.council, file.at)))
          .child(this.againButton(t, a, sig)));
    }
    // The tiles come up by themselves while he may be about to click something else: a new state is a new card (GUARD_MS).
    return { head, ctx: this.isDone(a) ? null : ctx, el, box: "Type the next instruction", sig: `${a.address}|council|${sig}|${shownState}|${file.at}`, top: `${a.address}|council|${sig}|${shownState}|${file.at}` };
  }

  againButton(t, a, sig) {
    return h_flex().id("ns-opt-again").h(20).px(7).flex_none().items_center().rounded(5).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground).hover((s) => s.bg(t.hover))
      .tooltip("Asks a council again what can be started next. Uses a little of your plan.").on_click((_e, cx) => this.lookAgain(cx, a, sig)).child("Look again");
  }

  // One option as a small tile; the number is the key of the pick-N command, and a click sends the prompt.
  tile(t, a, o, g) {
    const act = async (cx) => { if (this.ready()) await this.send(cx, a, o.prompt); };
    this.cards.push(act);
    const color = { finish: t.done, check: t.ansi3 ?? t.accent, fix: t.ansi1 ?? t.accent, build: t.accent }[o.kind] ?? t.accent;
    return v_flex().id(`ns-opt-${o.n}`).w(g.w).h(g.h).flex_none().p(8).gap(4).rounded(8).border_1().border_color(t.border).bg(t.raised).overflow_hidden().cursor_pointer()
      .hover((s) => s.border_color(t.accent)).tooltip(`${o.prompt}\n\nClick starts this in ${this.nameOf(a)}.`)
      .on_click((_e, cx) => cx.spawn(async (cx) => { await act(cx); }))
      .child(h_flex().gap(6).items_center()
        .child(h_flex().size(16).flex_none().items_center().justify_center().rounded(8).bg(t.background).text_size(10.5).text_color(t.muted).child(String(o.n)))
        .child(div().text_size(10).font_semibold().text_color(color).child(KIND_WORD[o.kind].toUpperCase())))
      .child(div().w_full().min_w(0).max_h(45).overflow_hidden().text_size(12).line_height("15px").font_semibold().text_color(t.foreground).child(o.title))
      .child(div().w_full().min_w(0).flex_1().overflow_hidden().text_size(10.5).line_height("14px").text_color(t.dim).child(o.why));
  }

  // One session on the Progress tab: its name, the whole job in a sentence, its bar. The focused
  // session's card is open, with its steps; a click on another goes to that session. A click on the open
  // card's head makes it small again, one more click opens it.
  // On Completed and Review (shelf) every card starts small, the focused session's too (the owner, 2026-12-12: they
  // "don't take up much space"); a click opens it in place.
  // The little buttons of a Progress card whose session has stopped and waits (the owner, 2026-12-12: "it shows a
  // clickable way to go to the Next Steps tab ... very short words as options that can be clicked like: Send Go,
  // Open, Go to ... Only if there is an actionable real waiting question"). Cheap: the kept brief, no list asked.
  // Whether a Progress card's session stopped flat (logic.js stoppedFlat) and is not being told to go on already.
  flat(a, need) {
    const key = statusKey(a.address);
    const rec = this.recs.get(key) ?? null, declared = this.declared.get(key) ?? null;
    return !this.carrying?.has(a.address) && stoppedFlat({ status: a.status, need, planRows: this.recs.get(`${key}.plan`)?.rows?.length ?? 0,
      brief: this.briefFor(rec, declared), pending: rec?.pending ?? null, planReview: declared?.source === "plan-review" });
  }

  quickRow(t, a, need, current, flat = false) {
    const key = statusKey(a.address);
    const rec = this.recs.get(key) ?? null, declared = this.declared.get(key) ?? null;
    const live = liveDialog(a.status, this.report(a.address)), brief = this.briefFor(rec, declared), planReview = declared?.source === "plan-review";
    const rc = recommendedOf({ need, status: a.status, live, brief, pending: rec?.pending ?? null, planReview });
    const plan = this.recs.get(`${key}.plan`) ?? null, planOpen = Boolean(plan?.rows?.length) && !planFinished(plan);
    const acts = quickActions({ need, status: a.status, live, brief, planReview, current, recommended: rc, planOpen, flat });
    if (!acts.length) return null;
    // When they came up: a send needs them to have been there a moment (GUARD_MS), as a card does.
    const seen = (this.quickSeen ??= new Map());
    const k = `${rec?.at ?? ""}|${declared?.at ?? ""}|${need.kind ?? ""}|${rc?.label ?? ""}|${acts.map((x) => x.id).join(",")}`;
    if (seen.get(a.address)?.key !== k) seen.set(a.address, { key: k, at: Date.now() });
    const ask = flat ? "" : clip(this.askFor(rec, declared, need) || need.why || "", 140); // stopped flat: nothing is asked
    return v_flex().w_full().min_w(0).gap(6)
      .when(Boolean(ask), (x) => x.child(this.wrap(t, ask, 12, 17)))
      .when(Boolean(rc), (x) => x.child(h_flex().id(`ns-quick-rec-${a.address}`).w_full().min_w(0).gap(8).px(8).py(5).items_center().rounded(6).border_1().border_color(t.border).bg(t.background)
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip(rc.send != null ? `Sends "${rc.label}" as your answer` : `Picks "${rc.label}" in the prompt on its screen`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.quick(cx, a, { id: "rec", label: rc.label, send: rc.send, press: rc.press }); })
        .child(div().flex_1().min_w(0).overflow_hidden().text_size(11.5).line_height("16px").text_color(t.foreground).child(`Recommended: ${clip(rc.label, 110)}`))
        .child(h_flex().h(18).px(7).flex_none().items_center().rounded(5).bg(t.solid).text_color(t.solid_foreground).text_size(10.5).font_medium().child("Yes"))))
      .child(h_flex().gap(6).flex_wrap().children(acts.map((act) => h_flex().id(act.id === "resume" ? `ns-carry-${a.address}` : `ns-quick-${act.id}-${a.address}`).flex_none().h(20).px(7).items_center().rounded(5).cursor_pointer().text_size(10.5)
        .bg(act.primary ? t.solid : t.raised).text_color(act.primary ? t.solid_foreground : t.foreground)
        .hover((s) => (act.primary ? s.opacity(0.85) : s.bg(t.hover))).tooltip(act.tip)
        .on_click((_e, cx) => { cx.stop_propagation(); this.quick(cx, a, act); }).child(act.id === "resume" && this.busy ? "…" : act.label))));
  }

  // What a little button does.
  quick(cx, a, act) {
    if (act.id === "next") { run("agent.focus", { terminal: a.address }); setShared(TAB_KEY, "next"); cx.notify(); return; }
    if (act.id === "goto") { run("agent.focus", { terminal: a.address }); return; }
    if (act.id === "plan") { this.openPlan(a.address); return; }
    if (act.id === "open") { cx.spawn(async (cx) => { await openArtifact(act.url, cx); }); return; }
    if (act.send == null && act.press == null) return;
    if (this.busy) { this.flash("Still sending your last click.", "info"); cx.notify(); return; }
    if (Date.now() - (this.quickSeen?.get(a.address)?.at ?? 0) < GUARD_MS) { this.flash("These buttons had only just appeared. Click again.", "info"); cx.notify(); return; }
    if (act.send == null) { this.trace(`quick "${act.label}" pressed for ${a.address}`); cx.spawn(async (cx) => { await this.press(cx, a, act.press); }); return; }
    this.trace(`quick "${act.label}" to ${a.address}`);
    cx.spawn(async (cx) => { await this.send(cx, a, act.send); });
  }

  sessionCard(t, a, current, shelf = "progress") {
    // Open = the focused session's card unless clicked small, or any other card clicked open. A click on
    // the top of a card (name, sentence, bar) flips it in place; it never leaves the session you are in.
    const small = shelf !== "progress";
    const open = current && !small ? !this.folded.has(a.address) : this.opened.has(a.address);
    const flip = (_e, cx) => {
      if (current && !small) { if (open) this.folded.add(a.address); else this.folded.delete(a.address); }
      else if (open) this.opened.delete(a.address); else this.opened.add(a.address);
      cx.notify();
    };
    const key = statusKey(a.address);
    const plan = this.recs.get(`${key}.plan`) ?? null;
    const has = Boolean(plan?.rows?.length);
    const st = has ? planStats(plan) : null;
    const need = this.need(a);
    const asks = need.section === "queue" && (need.kind === "approve" || need.kind === "answer" || need.kind === "blocked");
    const said = has ? null : this.briefFor(this.recs.get(key) ?? null, this.declared.get(key) ?? null);
    const sentence = has ? plan.summary : said.title || need.why || "";
    const mark = st?.stuck ? this.stepMark(t, "stuck")
      : asks ? div().size(9).flex_none().rounded(5).bg(t.ansi3)
        // A finished run that asks for a look: a dot in the review colour, whatever its steps say (9 of 10 or 5 of 5).
        : shelf === "review" && need.kind === "review" ? div().size(9).flex_none().rounded(5).bg(this.color(t, "review"))
        : a.status === "working" ? this.stepMark(t, "work")
          : (has && st.done === st.total) || shelf === "complete" ? this.stepMark(t, "done") : this.stepMark(t, "todo");
    const name = this.nameOf(a) || a.title || "agent";
    const card = v_flex().id(`ns-sess-${a.address}`).w_full().flex_none().px(10).py(9).gap(6).rounded(10).border_1()
      .border_color(current ? t.accent : st?.stuck ? t.blocked : t.border).bg(current ? t.selected : t.surface)
      .when(!open, (x) => x.hover((h) => h.bg(t.hover)))
      .child(h_flex().id(`ns-head-${a.address}`).gap(8).items_center().cursor_pointer().tooltip(open ? "Make this card small" : "Open this card").on_click(flip)
        .child(h_flex().w(14).flex_none().justify_center().child(mark))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(name))
        .when(asks, (x) => x.child(this.chip(t, "needs you", t.ansi3)))
        .when(shelf === "review" && this.isLater(a), (x) => x.child(h_flex().id(`ns-back-${a.address}`).h(18).px(6).flex_none().items_center().rounded(4).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground)
          .hover((s) => s.bg(t.hover)).tooltip("Back on the waiting list").on_click((_e, cx) => { cx.stop_propagation(); this.bringBack(a, cx); }).child("Bring back")))
        .when(shelf === "complete" && this.isDone(a), (x) => x.child(h_flex().id(`ns-undone-${a.address}`).h(18).px(6).flex_none().items_center().rounded(4).bg(t.raised).cursor_pointer().text_size(10.5).text_color(t.foreground)
          .hover((s) => s.bg(t.hover)).tooltip("Takes it out of Completed again").on_click((_e, cx) => { cx.stop_propagation(); this.undoComplete(a, cx); }).child("Bring back")))
        .when(has, (x) => x.child(div().flex_none().text_size(10.5).text_color(t.muted).child(`${st.done} of ${st.total}`))));
    // The open card's head (name, sentence, bar) is one click target that makes it small again; the
    // steps below keep their own clicks.
    const shrink = (el, id) => div().id(`${id}-${a.address}`).w_full().min_w(0).cursor_pointer().on_click(flip).child(el);
    if (sentence) card.child(shrink(open ? this.wrap(t, sentence, 13, 19) : div().w_full().min_w(0).truncate().text_size(12).text_color(t.muted).child(sentence), "ns-head-s"));
    if (has) card.child(shrink(this.segments(t, plan), "ns-head-b"));
    const flat = shelf === "progress" && this.flat(a, need); // closed card: a little Resume; open card: with the others below
    const quick = shelf === "progress" ? this.quickRow(t, a, need, current, flat && !open) : null;
    if (quick) card.child(quick);
    // What it is doing this minute, and a plan that has fallen behind said as such: on every card.
    const act = this.live(a);
    const fresh = has ? planFreshness(plan, this.recs.get(`${key}.act`) ?? null, a.status) : null;
    if (act) card.child(this.doing(t, act));
    if (fresh?.stale) card.child(this.wrap(t, fresh.note, 11, 16, t.ansi3));
    if (!open) return card;
    // Another session's card, open in place: the way to it is a button now, not the card itself.
    const offer = laterOffered({ shelf, later: this.isLater(a), need, status: a.status });
    const finish = completeOffered({ shelf, completed: this.isDone(a), need, status: a.status });
    if ((!current && !quick) || offer || finish || flat) card.child(h_flex().gap(8).flex_wrap()
      .when(flat, (x) => x.child(this.button(t, `ns-carry-${a.address}`, this.busy ? "…" : "Resume", true, (_e, cx) => { cx.stop_propagation(); this.quick(cx, a, { id: "resume", label: "Resume", send: CARRY_ON }); }, CARRY_TIP)))
      .when(!current && !quick, (x) => x.child(this.button(t, `ns-goto-${key}`, "Go to this session", false, () => run("agent.focus", { terminal: a.address }), "Shows this session's terminal")))
      .when(offer, (x) => x.child(this.button(t, `ns-later-${key}`, "Do later", false, (_e, cx) => this.doLater(a, cx), "Takes it off the waiting list; it is under Later until you start it again")))
      .when(finish, (x) => x.child(this.button(t, `ns-done-${key}`, "Complete", false, (_e, cx) => this.doComplete(a, cx), "Moves it to Completed. It comes back by itself when the session works again"))));
    const bb = this.briefFor(this.recs.get(key) ?? null, this.declared.get(key) ?? null);
    if (bb.commands.length) card.child(this.commands(t, a, bb.commands));
    const arts = this.artifactsFor(a, bb.artifacts);
    if (arts.length) card.child(this.artifactLinks(t, a, arts));
    if (!has) {
      return card
        .child(this.wrap(t, "This session has not reported its steps. Sessions started from now on do it by themselves.", 12, 17, t.muted))
        .child(h_flex().child(this.button(t, "ns-ask-plan", this.busy ? "…" : "Ask it for its plan", false,
          (_e, cx) => {
            // With a prompt on its screen the text would go in as the answer to that prompt.
            if (a.status === "blocked") { this.flash("It is waiting on a prompt. Answer that first (Next steps tab).", "warn"); cx.notify(); return; }
            cx.spawn(async (cx) => { await this.send(cx, a, ASK_PLAN); });
          }, "Sends this agent a message that asks it to report its steps to this tab")));
    }
    const state = st.now ? `${st.nowState === "stuck" ? "Stuck on" : fresh.running ? "On step" : "Stopped at"}: ${st.now}` : st.total && st.done === st.total ? "All finished" : "";
    // Hover: when the last step finished, or since when the current one runs (the owner, 2026-12-12).
    const stip = state ? stateTip(plan) : "";
    if (state) card.child(div().id(`ns-state-${a.address}`).w_full().min_w(0).overflow_hidden().text_size(11.5).line_height("16px")
      .text_color(st.nowState === "stuck" ? t.blocked : t.muted).when(Boolean(stip), (x) => x.tooltip(stip)).child(state));
    return card.child(this.timeline(t, a, plan, st, fresh.running, shelf === "progress"));
  }

  // The others that wait for you: only what each one asks, short. Who they are is in the Agents list.
  waiting(t, rows) {
    return v_flex().pt(6).gap(6).child(this.label(t, `Also waiting for you · ${rows.length}`)).children(rows.slice(0, 8).map(({ a, need }) => {
      const key = statusKey(a.address);
      const ask = clip(this.askFor(this.recs.get(key), this.declared.get(key), need) || a.title || "Needs you", 110);
      return h_flex().id(`ns-wait-${a.address}`).w_full().items_stretch().rounded(8).border_1().border_color(t.border).bg(t.surface).overflow_hidden().cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(`${a.space_name ?? ""} · ${LABEL[need.kind] ?? ""}${need.since ? ` · ${since(need.since)}` : ""} · click to go there`)
        .on_click(() => run("agent.focus", { terminal: a.address }))
        .child(div().w(3).flex_none().bg(this.color(t, need.kind)))
        .child(div().flex_1().min_w(0).px(9).py(7).overflow_hidden().text_size(12).line_height("17px").text_color(t.foreground).child(ask))
        .when(["approve", "answer", "blocked", "review"].includes(need.kind), (el) => el.child(h_flex().flex_none().items_center().mx(6)
          .child(h_flex().id(`ns-wait-later-${a.address}`).h(20).px(7).flex_none().items_center().rounded(5).cursor_pointer().text_size(10.5).text_color(t.muted).bg(t.raised)
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Do later: takes it off this list; it is under Later until you start it again")
            .on_click((_e, cx) => { cx.stop_propagation(); this.doLater(a, cx); }).child("Later"))));
    })).when(rows.length > 8, (el) => el.child(div().text_size(11).text_color(t.dim).child(`+ ${rows.length - 8} more in the Agents list`)));
  }

  // Folded: the icon to open it again, and how many wait.
  rail(t, total, urgent) {
    return v_flex().id("next-steps-rail").size_full().items_center().gap(8).when(Boolean(t.panel), (el) => el.bg(t.panel))
      .child(h_flex().h(36).flex_none().items_center().child(this.iconButton(t, "ns-open", "Open Next steps")))
      .when(total > 0, (el) => el.child(h_flex().id("ns-rail-count").size(22).flex_none().items_center().justify_center().rounded(11).cursor_pointer()
        .bg(urgent ? t.blocked : t.raised).text_color(urgent ? t.background : t.foreground).text_size(11).font_semibold()
        .tooltip(`${total} waiting for you`).on_click(() => togglePanel()).child(String(total))));
  }

  iconButton(t, id, tip) {
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7).cursor_pointer()
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_click(() => togglePanel()).child(svg(ICON).size(15));
  }

  // ---- drawing never leaves Herdr's failure banner on the panel -------------------------------------------
  // When a view's render fails, Herdr lays its own banner over the top of the view ("This view could not be
  // re-rendered"): wider than this panel, over the tabs, with nothing to close it, until a later render works
  // (the owner, 2026-12-11). Two guards keep it away:
  //   an error thrown while drawing is caught here and shown as a notice under the tabs, with a close button;
  //   a render Herdr cut short ("interrupted": it cannot be caught) leaves `drawing` set, so the tick sees it
  //   and draws again, which takes the banner away within a second. Each cut is written to a log.

  // Each stage a draw reaches, with its time: the render log can then say where a slow or a cut draw was.
  set stage(v) { this._stage = v; if (this.trail) this.trail.push([v, Date.now()]); }
  get stage() { return this._stage; }

  render(cx) {
    this.drawing = Date.now();
    this.trail = [["start", this.drawing]];
    this.snapshot = { at: this.drawing }; // Herdr's lists are read anew for this draw
    this.draws = (this.draws ?? 0) + 1;
    let el;
    try { el = this.draw(cx); this.fail = null; }
    catch (e) { el = this.failed(e); }
    // A slow draw is the one Herdr cuts next: note any over SLOW_MS with where its time went, at most one line
    // in 10 s. (A healthy draw is a few ms; the cut ones of 2026-12-11 had run for 90 ms and more.)
    const took = Date.now() - this.drawing;
    (this.drawMs ??= []).push(took);
    if (this.drawMs.length > 60) this.drawMs.shift();
    if (took > SLOW_MS && Date.now() - (this.slowAt ?? 0) > 10000) {
      this.slowAt = Date.now();
      this.renderLog(`slow draw: ${took} ms, tab ${this.tab()}, ${this.state()} | ${this.timing()}`);
    }
    if (this.customClear) { this.customClear = false; try { cx.timer.after(0, (cx) => { this.clearOwn(); cx.notify(); }); } catch {} }
    this.drawing = 0;
    this.cuts = 0;
    return el;
  }

  // What the panel was showing, for the render log: enough to see what a cut or slow draw had on screen.
  state() {
    try {
      const a = this.shown();
      return `agent ${a?.address ?? "-"} ${a?.status ?? "-"}, ${this.asked?.length ?? 0} questions, own box ${this.customFocus ?? "-"}/${Object.keys(this.custom ?? {}).length} typed, bottom box ${this.typing ? "focused" : "idle"} ${String(this.text ?? "").length} chars, ${this.busy ? "sending" : "not sending"}`;
    } catch (e) { return `state unreadable: ${e?.message ?? e}`; }
  }

  // How often the "Now" lines are redrawn, in ticks. Tool calls arrive several a second, and each redraw of ten
  // session cards costs real time when the machine is busy (30 to 86 ms at load 37, 2026-12-11). So when the
  // last draw was slow, the panel redraws them less often instead of risking a cut draw: every tick when a
  // draw is quick, every third when it took over 40 ms, every sixth over 70 ms. Everything else (a question,
  // a new plan, a status change) is still drawn at once.
  pace() {
    const last = this.drawMs?.[this.drawMs.length - 1] ?? 0;
    return last > 70 ? 6 : last > 40 ? 3 : 1;
  }

  // One line into data/next-steps-render.log (the last 400 of them are kept).
  renderLog(text) {
    try {
      Promise.resolve(exec("sh", ["-c", 'printf "%s\\n" "$1" >> "$2"; n=$(wc -l < "$2"); [ "$n" -gt 800 ] && tail -n 400 "$2" > "$2.tmp" && mv "$2.tmp" "$2"; true', "log", `${new Date().toISOString()} ${text}`, `${appHome()}/data/next-steps-render.log`])).catch(() => null);
    } catch {}
  }

  // Where the last draw spent its time (each stage with the ms since the draw began), how many draws and
  // height changes there were since the last log line, and what the finished draws cost.
  timing() {
    const tr = this.trail ?? [];
    const trail = tr.map(([st, at]) => `${st}+${at - tr[0][1]}`).join(" ");
    const done = [...(this.drawMs ?? [])].sort((a, b) => a - b);
    return `stages: ${trail} | ${this.draws ?? 0} draws, ${this.sizeEvents ?? 0} height changes | finished draws: n=${done.length} median ${done[Math.floor(done.length / 2)] ?? "-"} ms, max ${done[done.length - 1] ?? "-"} ms`;
  }

  heal(cx, ticks) {
    if (!this.drawing || Date.now() - this.drawing < 300) return;
    const ms = Date.now() - this.drawing;
    this.cuts = (this.cuts ?? 0) + 1;
    // Cut again and again: keep trying, but only every tenth tick, so a panel that cannot draw is not a busy loop.
    if (this.cuts > 5 && ticks % 10) return;
    // The cut draw was the one placing another card: place it again, and give its heights their time once more.
    if (this.drawing - (this.topAt ?? 0) < SETTLE_MS) { this.topAt = Date.now(); this.place = true; }
    this.drawing = 0;
    const diag = ` | ${this.timing()}`;
    this.draws = 0;
    this.sizeEvents = 0;
    const line = `render cut short, noticed after ${ms} ms, ${this.cuts} in a row, tab ${this.tab()}, ${agents().length} agents, cut at "${this.stage ?? "?"}", ${this.state()}${diag}`;
    this.renderLog(line);
    cx.notify();
  }

  // The panel when drawing threw: its tabs as always, and under them what went wrong, to close or try again.
  failed(e) {
    const text = String(e?.message ?? e).split("\n")[0].slice(0, 300);
    if (this.fail?.text !== text) this.fail = { text, at: Date.now(), closed: false };
    try {
      const t = theme();
      const tabs = (() => { try { return [this.tabButton(t, "ns-tab-next", "next", "Next steps"), this.tabButton(t, "ns-tab-progress", "progress", "Progress"), this.tabButton(t, "ns-tab-review", "review", "Later"), this.tabButton(t, "ns-tab-complete", "complete", "Completed")]; } catch { return [div().px(6).child("Next steps")]; } })();
      const notice = this.fail.closed
        ? div().px(14).py(10).text_size(11.5).line_height("16px").text_color(t.dim).child("This part of the panel cannot be shown right now. It comes back by itself when it can.")
        : v_flex().mx(10).mt(10).p(10).gap(6).rounded(8).border_1().border_color(t.ansi1 ?? t.border).bg(t.raised)
          .child(h_flex().gap(8).items_start()
            .child(div().flex_1().min_w(0).text_size(12.5).line_height("18px").font_medium().text_color(t.foreground).child("This part of the panel could not be shown"))
            .child(h_flex().id("ns-fail-close").size(20).flex_none().items_center().justify_center().rounded(5).cursor_pointer().text_color(t.muted)
              .hover((st) => st.bg(t.hover).text_color(t.foreground)).tooltip("Close")
              .on_click((_e, cx) => { cx.stop_propagation(); if (this.fail) this.fail.closed = true; cx.notify(); }).child("×")))
          .child(div().w_full().min_w(0).text_size(11.5).line_height("16px").text_color(t.muted).child(text))
          .child(h_flex().gap(6)
            .child(h_flex().id("ns-fail-retry").h(24).px(9).flex_none().items_center().rounded(6).cursor_pointer().border_1().border_color(t.border).text_size(11.5).text_color(t.foreground)
              .hover((st) => st.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); cx.notify(); }).child("Try again"))
            .child(h_flex().id("ns-fail-copy").h(24).px(9).flex_none().items_center().rounded(6).cursor_pointer().border_1().border_color(t.border).text_size(11.5).text_color(t.muted)
              .hover((st) => st.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); try { cx.write_to_clipboard(String(e?.stack ?? e)); } catch {} }).child("Copy details")));
      return v_flex().id("next-steps").size_full().min_w(0).text_size(12.5).text_color(t.foreground)
        .child(h_flex().h(36).flex_none().pl(8).pr(8).gap(2).items_center().border_b_1().border_color(t.border).children(tabs))
        .child(notice);
    } catch {
      return div().id("next-steps").size_full().p(12).text_size(12).child(`Next steps could not be shown: ${text}`);
    }
  }

  // What the scroll area holds. Next steps: where things stand, what is asked with its choices, then the
  // others' asks. Progress: one card per session, and nothing else is built (2026-12-11: the others' asks were
  // built on the Progress tab too, where they are never shown, at 37 to 88 ms a draw).
  // Where the card opens (logic.js opensAt): at its top when "Where things stand" and the ask both fit, else
  // at the ask. The scroll handle can only reveal a child, so `mark` is a spacer as tall as the scroll area
  // that starts one gap above the ask and takes no room (its margins give its height and its gaps back):
  // revealing it puts the ask at the top, whatever the scroll was. `rest` (the ask and the others) is then
  // at least as tall as the scroll area, or the scroll could not go that far when little is below the ask.
  // `list`: the tab is one of the three card lists (Progress, Completed, Review); `shelf` is which one.
  parts(t, a, view, rows, list, everyone, shelf = "progress", shadows = [], closed = [], stopped = []) {
    if (list) {
      // Live and closed cards in one list, newest first; Completed is a timeline with a heading per day.
      const limit = this.closedMore?.[shelf] ?? CLOSED_PAGE;
      const items = everyone.map((x) => ({ at: shelf === "progress" ? 0 : this.listAt(x, shelf), live: x }));
      for (const c of closed.slice(0, limit)) items.push({ at: c.e.at || c.e.closedAt || 0, closed: c });
      if (closed.length) items.sort((x, y) => y.at - x.at);
      if (shelf === "progress") for (const e of stopped) items.push({ at: 0, stopped: e }); // after the live ones
      const body = [];
      let focusAt = -1, day = null;
      const now = Date.now();
      for (const it of items) {
        if (shelf === "complete") { const d = dayLabel(it.at, now); if (d !== day) { day = d; body.push(this.dayHead(t, d)); } }
        if (it.live) {
          if (it.live.address === a?.address) focusAt = body.length;
          this.stage = `card ${it.live.address}`;
          body.push(this.sessionCard(t, it.live, it.live.address === a?.address, shelf));
        } else if (it.stopped) {
          this.stage = `stopped ${it.stopped.address}`;
          const here = focused()?.terminal === it.stopped.address;
          if (here) focusAt = body.length;
          body.push(this.stoppedSessionCard(t, it.stopped, here));
        } else {
          this.stage = `closed ${it.closed.id}`;
          body.push(this.closedCard(t, it.closed.id, it.closed.e, shelf));
        }
      }
      if (closed.length > limit) body.push(h_flex().id(`ns-older-${shelf}`).h(26).px(10).flex_none().items_center().justify_center().rounded(7).cursor_pointer().text_size(11.5).text_color(t.muted).bg(t.raised)
        .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { (this.closedMore ??= {})[shelf] = limit + CLOSED_PAGE; cx.notify(); })
        .child(`Show older (${closed.length - limit} more)`));
      for (const s of shadows) { this.stage = `shadow ${s.a.address}`; body.push(this.shadowCard(t, s.a, s.plan, s.moved)); }
      return { body, mark: null, focusAt };
    }
    let room = 0;
    try { room = Math.floor(Number(this.scroll.viewport_size()?.height)) || 0; } catch {}
    const at = view?.ctx ? opensAt(room, this.sizes.ctx, this.sizes.ask, ROOM) : "top";
    this.opens = at;
    const mark = at === "ask" ? div().w_full().h(room).flex_none().mt(-GAP).mb(-room) : null;
    this.stage = "parts: others";
    const below = [view?.el, rows.length ? this.waiting(t, rows) : null, stopped.length ? this.stoppedRows(t, stopped) : null].filter(Boolean);
    const rest = below.length ? v_flex().w_full().min_w(0).flex_none().gap(GAP).when(Boolean(mark), (el) => el.min_h(Math.max(0, room - GAP - PAD))).children(below) : null;
    return { body: [view?.ctx, mark, rest].filter(Boolean), mark };
  }

  draw(_cx) {
    // `stage`: how far this draw got, for the log line when one is cut short (heal).
    this.stage = "shown";
    const a = this.shown();
    this.stage = "look";
    const t = this.look(theme(), a);
    this.stage = "others";
    const rows = this.others(a);
    this.cards = [];
    this.stage = "column";
    const node = column();
    if (node && !expanded(node.size?.px ?? DEFAULT_WIDTH)) {
      const mine = a && !this.isLater(a) && !this.isDone(a) ? this.need(a) : null;
      const all = [...rows.map((r) => r.need), ...(mine?.section === "queue" ? [mine] : [])];
      return this.rail(t, all.length, all.some((n) => n.kind === "approve" || n.kind === "answer" || n.kind === "blocked"));
    }
    const tab = this.tab();
    const listing = tab !== "next"; // a card list: Progress, Completed or Review (they are drawn alike)
    const everyone = listing ? this.sessionsOn(tab) : [];
    const shadows = tab === "complete" ? this.shadows() : []; // the parts he completed of sessions still in progress
    const closed = listing ? this.closedFor(tab) : []; // sessions on Later / Completed whose terminal closed
    const bar = tabStrip(node ? (node.size?.px ?? DEFAULT_WIDTH) : null);
    const before = this.asked;
    this.asked = null; // set by brief() when it draws questions
    this.stage = listing ? `${tab} cards` : "agent";
    // Stopped sessions are on Next steps and Progress; on Next steps the one in the terminal you look at gets the card.
    const stopped = !listing || tab === "progress" ? this.stoppedNow() : [];
    const at = stopped.length && !listing ? focused()?.terminal : null;
    const here = stopped.find((e) => e.address === at) ?? null;
    const view = here ? { el: this.stoppedCard(t, here), sig: `stopped|${here.address}|${here.session}`, top: `stopped|${here.address}` }
      : a && !listing ? this.agent(t, a, rows, node ? (node.size?.px ?? DEFAULT_WIDTH) : DEFAULT_WIDTH) : null;
    if (view) this.placePrompts(t, (here ?? a).address, view);
    else this.promptState = null; // a card list (or nothing shown): no layout to judge
    this.hasCtx = Boolean(view?.ctx);
    // No questions on screen any more (another agent, the agent moved on): own answers typed for them go, or
    // the bottom box would stay away. Not on the Progress tab: coming back, a half-typed answer is still there.
    if (listing) this.asked = before; // the questions are only out of sight: a half-typed answer keeps them
    if (!listing && !this.asked && this.ownActive()) { this.custom = {}; this.customFocus = null; this.customFor = ""; this.customClear = true; }
    this.stage = "parts";
    const { body, mark, focusAt = -1 } = this.parts(t, a, view, rows, listing, everyone, tab, shadows, closed, stopped.filter((e) => e !== here));
    this.stage = "frame";
    const sig = view?.sig ?? "";
    if (sig !== this.sig) { this.sig = sig; this.shownAt = Date.now(); if (this.picksFor !== a?.address) { this.picks = {}; this.picksFor = a?.address ?? ""; } }
    // Another agent or another ask: to where its card opens (child 0 is a 1px anchor, so going to the top
    // always moves the scroll; child 2 is `mark`). On Progress: to the focused session's card.
    const top = listing ? `${tab}|${a?.address ?? ""}` : view?.top ?? "";
    if (top !== this.top) { this.top = top; this.topAt = Date.now(); this.place = true; }
    if (this.place) {
      this.place = false;
      this.scroll.scroll_to_item(listing ? (focusAt >= 0 ? 1 + focusAt : 0) : mark ? 2 : 0);
    }
    const mine = a && !this.isLater(a) && !this.isDone(a) && this.need(a).section === "queue" ? 1 : 0;
    const total = rows.length + mine;
    const noteColor = { ok: t.done, warn: t.ansi3, error: t.ansi1, info: t.muted }[this.note?.level ?? "info"];
    const canSend = Boolean(a && view?.box && this.text.trim() && !this.busy);

    return v_flex().id("next-steps").size_full().min_w(0).text_size(12.5).text_color(t.foreground).when(Boolean(t.panel), (el) => el.bg(t.panel))
      .on_size_change((s, cx) => this.measured(cx, "panel", s))
      .child(h_flex().h(36).flex_none().pl(8).pr(8).gap(2).items_center().border_b_1().border_color(t.border)
        .child(h_flex().flex_1().min_w(0).overflow_hidden().gap(2).items_center()
          .child(this.tabButton(t, "ns-tab-next", "next", bar.next, { pad: bar.pad, size: bar.size }))
          .child(this.tabButton(t, "ns-tab-progress", "progress", "Progress", { pad: bar.pad, size: bar.size, tip: "Sessions at work, and those that wait for you" }))
          .child(this.tabButton(t, "ns-tab-review", "review", "Later", { pad: bar.pad, size: bar.size, count: bar.count ? this.reviewCount() : 0, tip: "Finished runs that ask you to look, and what you put aside with Do later. A closed one keeps its card, with Restart" }))
          .child(div().w(8).flex_none())
          .child(this.tabButton(t, "ns-tab-complete", "complete", "Completed", { pad: bar.pad, size: bar.size, tip: "Everything finished, by day, also sessions you have closed" })))
        .when(bar.badge && total > 0, (el) => el.child(h_flex().h(18).px(6).flex_none().items_center().rounded(9).bg(t.raised).text_size(10.5).text_color(t.foreground).tooltip(`${total} waiting for you`).child(String(total))))
        .when(Boolean(node), (el) => el.child(this.iconButton(t, "ns-fold", "Fold Next steps to the side"))))
      // The part that does not scroll: the head, and under it the prompt cards when they would be scrolled away.
      .when(Boolean(view?.head || view?.pinned), (el) => el.child(v_flex().id("ns-fixed").flex_none().w_full().min_w(0).px(14).pt(12).gap(6).children([view.head, view.pinned].filter(Boolean))))
      .child(v_flex().id("ns-scroll").flex_1().min_h(0).px(listing ? 10 : 14).pb(PAD).gap(listing ? 8 : GAP).overflow_y_scrollbar().track_scroll(this.scroll)
        .on_size_change((s, cx) => this.measured(cx, "room", s))
        .child(div().h(1).flex_none())
        .children(body)
        .when(!listing && !a && !here, (el) => el.child(this.wrap(t, this.agentsNow().length ? "No agent in this space." : "No agents running.", 12.5, 18, t.muted)))
        .when(listing && !everyone.length && !shadows.length && !closed.length && !stopped.length, (el) => el.child(this.wrap(t, !this.agentsNow().length ? "No agents running."
          : tab === "progress" ? "Nothing in progress. Finished runs are under Completed, what asks for your look under Later."
            : tab === "complete" ? "No finished runs." : "Nothing to review. A finished run that asks you to look, and what you put aside with \"Do later\", shows here.", 12.5, 18, t.muted))))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().px(14).py(5).text_size(11.5).line_height("16px").text_color(noteColor).child(this.note.text)))
      .when(Boolean(a && view?.box && !listing && !this.ownActive()), (el) => el.child(h_flex().flex_none().px(12).py(10).gap(8).items_end().border_t_1().border_color(t.border)
        .child(div().flex_1().min_w(0).px(8).py(4).rounded(8).border_1().border_color(this.typing ? t.accent : t.input).bg(t.background)
          .child(Textarea.new(this.input).w_full().border_0().bg(t.background).text_size(12.5).text_color(t.foreground)))
        .child(h_flex().id("ns-send").h(30).px(12).flex_none().items_center().rounded(8).cursor_pointer()
          .bg(canSend ? t.solid : t.raised).text_color(canSend ? t.solid_foreground : t.dim).text_size(12).font_medium()
          .tooltip(`${view.box} · Enter sends, Shift+Enter adds a line`)
          .on_click((_e, cx) => cx.spawn(async (cx) => { await this.sendBox(cx); }))
          .child(this.busy ? "…" : a.status === "working" ? "Queue" : "Send"))));
  }
}
