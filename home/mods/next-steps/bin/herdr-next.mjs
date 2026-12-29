#!/usr/bin/env node
// herdr-next: what an agent in Herdr needs from the person, for the Next steps panel
// (mods/next-steps). Part of this setup.
//
// One file per terminal: <herdr app home>/data/next-steps/<HC_TERMINAL_ID>.json
//   { v, terminal, session, turn, at,
//     agent:   { kind, title, summary[], questions[{question, options[{label, detail, recommended}]}], replies[], at }
//     parsed:  the same shape, guessed from the last message when the agent wrote no brief
//     model:   the same shape, from a small model when the person asked for suggestions
//     reply:   the agent's last message (the end of it, at most 12,000 characters)
//     pending: { type: "question", questions[...] } | { type: "permission", tool, command, detail } }
//
//   herdr-next <kind> "<one sentence>" [<<'EOF' ... EOF]   the agent says it; also sets the Herdr
//                                                         status (herdr-status), so the queue agrees
//       stdin lines:  "- " a point the person must know    "? " a question to answer
//                     "1. Label | what it means"  a choice under the question above
//                     "> " a reply the person could send as it is
//                     "$ " a command the person runs (Copy / Run in a new terminal in the panel)
//   herdr-next plan "<the whole job in one sentence>" <<'EOF' ... EOF    the Progress tab: the steps
//       stdin lines:  "# One thing the person asked for"  starts a row of steps
//                     "[x] done step | a sentence"  "[~] step in work"  "[ ] planned"  "[!] stuck"
//       kept in <home>/data/next-steps/<HC_TERMINAL_ID>.plan.json across turns; the whole plan is
//       sent every time, and a step that was not there before is marked as added
//   herdr-next clear
//   herdr-next prompts <terminal> <session id>    his last prompts, read from the session's transcript
//   herdr-next audit                              what is out of step right now, per session (exit 1 if any)
//   herdr-next show [terminal]                    print the record
//   herdr-next suggest <terminal> [--home <dir>]   a small model reads the last message and writes
//                                                 points, the question and replies (only on request)
//   herdr-next hook <event>                       Claude Code hooks (stdin: the hook's JSON)
//       SessionStart      tells the agent about herdr-next; a new session forgets the old record
//                         (and the old plan, unless it is a resume or a compaction)
//       UserPromptSubmit  the person answered: forget the record
//       PreToolUse        (AskUserQuestion) keep the questions and their choices
//       Activity          (PreToolUse, every tool) what the session is doing now and how many tool
//                         calls it has made since its last plan report, in <terminal>.act.json; reminds
//                         the agent when the plan has fallen behind
//       PostToolUse       (AskUserQuestion) answered: forget them
//       PermissionRequest keep what the agent wants to do
//       Stop              keep the last message and a guess of what it asks; holds the agent back once
//                         when its plan is out of date (HERDR_NEXT_ENFORCE=0 switches reminders and this off)
// Outside Herdr (no HC_TERMINAL_ID) the hooks do nothing. Hooks never fail a session: any error
// ends quietly with exit 0.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseBrief, parseReply, briefCounts, parsePlan, planCounts, statusKey, clip, DECLARED_KINDS, LIMITS, stepActivity, nudgeFor, planDebt, auditSession, PLAN_REQUEST, PROMPTS, isRealPrompt, transcriptPrompts, validSession } from "../logic.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const home = flag("--home") || process.env.HERDR_APP_HOME || path.resolve(HERE, "../../..");
const terminal = process.env.HC_TERMINAL_ID || null;
const fileOf = (t) => path.join(home, "data/next-steps", `${statusKey(t)}.json`);

const read = (t) => { try { return JSON.parse(fs.readFileSync(fileOf(t), "utf8")); } catch { return null; } };
function write(t, rec) {
  const f = fileOf(t);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, terminal: t, ...rec, at: Date.now() }));
  fs.renameSync(tmp, f);
}
const clear = (t) => { try { fs.unlinkSync(fileOf(t)); } catch {} };
const planOf = (t) => path.join(home, "data/next-steps", `${statusKey(t)}.plan.json`);
const readPlan = (t) => { try { return JSON.parse(fs.readFileSync(planOf(t), "utf8")); } catch { return null; } };
const clearPlan = (t) => { try { fs.unlinkSync(planOf(t)); } catch {} };
const update = (t, change) => { const rec = read(t) ?? {}; change(rec); write(t, rec); };
// What the session is doing now, and its tool-call counters (the Activity hook keeps it).
const actOf = (t) => path.join(home, "data/next-steps", `${statusKey(t)}.act.json`);
const readAct = (t) => { try { return JSON.parse(fs.readFileSync(actOf(t), "utf8")); } catch { return null; } };
function writeAct(t, act) {
  const f = actOf(t);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...act, v: 1, terminal: t }));
  fs.renameSync(tmp, f);
}
const clearAct = (t) => { try { fs.unlinkSync(actOf(t)); } catch {} };
// His last prompts per terminal (the panel's cards above "Where things stand").
const promptsOf = (t) => path.join(home, "data/next-steps", `${statusKey(t)}.prompts.json`);
const readPrompts = (t) => { try { return JSON.parse(fs.readFileSync(promptsOf(t), "utf8")); } catch { return null; } };
function writePrompts(t, session, prompts) {
  const f = promptsOf(t);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, terminal: t, session, prompts: prompts.slice(-PROMPTS.kept) }));
  fs.renameSync(tmp, f);
}
const clearPrompts = (t) => { try { fs.unlinkSync(promptsOf(t)); } catch {} };
function keepPrompt(t, input) {
  const text = String(input.prompt ?? "").trim();
  if (!isRealPrompt(text)) return;
  const session = input.session_id ?? null;
  const mine = text.slice(0, PROMPTS.chars);
  let kept = readPrompts(t);
  // No list for this session yet: what was said before this hook first ran is in its transcript.
  if (!kept || kept.session !== session) kept = { prompts: fromTranscript(input.transcript_path).filter((p) => p.text !== mine) };
  writePrompts(t, session, [...(kept.prompts ?? []), { at: Date.now(), text: mine }]);
}
// Only the end of a transcript is read: they grow to tens of megabytes.
const TAIL_BYTES = 16 * 1024 * 1024;
function fromTranscript(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size, from = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - from);
    const got = fs.readSync(fd, buf, 0, buf.length, from);
    const lines = buf.toString("utf8", 0, got).split("\n");
    return transcriptPrompts(from > 0 ? lines.slice(1) : lines); // the first one is cut
  } catch { return []; } finally { if (fd != null) fs.closeSync(fd); }
}
// `herdr-next prompts <terminal> <session id>`: the list for a session that has none yet.
function backfill(t, session) {
  if (!t || !validSession(session)) { console.error("usage: herdr-next prompts <terminal> <session id>"); process.exit(1); }
  if (readPrompts(t)?.session === session) return;
  const projects = path.join(os.homedir(), ".claude/projects");
  let file = null;
  try { file = fs.readdirSync(projects).map((d) => path.join(projects, d, `${session}.jsonl`)).find((f) => fs.existsSync(f)) ?? null; } catch {}
  const prompts = file ? fromTranscript(file) : [];
  if (prompts.length && readPrompts(t)?.session !== session) writePrompts(t, session, prompts);
  console.log(`prompts: ${prompts.length}`);
}
const enforce = process.env.HERDR_NEXT_ENFORCE !== "0";
const HOW_PLAN = 'Run `herdr-next plan "<the whole job in one sentence>"` with the whole current plan on stdin (finished steps as [x], the one you are on as [~]).';
const wait = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };

// herdr-kit's status file for a terminal (the agent queue reads it), put back after a turn that only
// answered the panel's plan request: the session's own brief, else its last message, else "done".
function restoreStatus(t, rec) {
  const f = path.join(home, "data/agent-status", `${statusKey(t)}.json`);
  const put = (kind, text, source) => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ kind, text: clip(text, 160), at: Date.now(), source }));
    fs.renameSync(tmp, f);
  };
  if (rec?.agent?.kind) return put(rec.agent.kind, rec.agent.title, "agent");
  const said = rec?.parsed?.title || rec?.reply;
  if (said) return put("review", said, "fallback");
  put("done", "Reported its plan to the Progress tab", "agent");
}

export const CONTEXT = [
  "You run inside Herdr. Its Next steps panel shows the person what you need from them, so they can decide without reading the conversation.",
  "End every turn that stops for the person (or finishes) with `herdr-next <kind> \"<one sentence>\"` as your last command, with a short brief on stdin.",
  "Kinds: answer (you asked the person something or need a decision), blocked (you cannot go on: access, broken CI, a service down), review (finished work for the person to check), done (finished, nothing needed), waiting (waiting on CI, a deploy or a job, not on the person).",
  "The sentence says what the person must do, or what you did. Example:",
  "",
  "herdr-next answer \"Pick how Space plans should work\" <<'EOF'",
  "- Filter bar is built: All / Session / Space",
  "- 12 of 12 tests pass; nothing is committed yet",
  "? Should Space mean one plan shared by every agent in the space?",
  "1. Shared plan | every agent in the space sees and edits one plan (recommended)",
  "2. Filter only | each agent keeps its own plan; Space only filters the list",
  "> Show me both in the test window first",
  "EOF",
  "",
  "Lines: `- ` what the person must know now (at most 4; results and numbers, not process).",
  "`? ` each question you need answered, short, worded so it makes sense without the conversation.",
  "`1. Label | what choosing it means` the choices under the question above (mark yours with (recommended)). List EVERY choice the person can make, up to 9: if you show six designs, write six numbered lines. The person answers by clicking a numbered card, never by typing in the terminal, so a question without its choices is a broken question.",
  "`> ` a reply the person could send as it is, in their voice (2 to 4 realistic, different ones) when the answer is open or to offer sensible next steps.",
  "`$ ` a command the person must run themselves (sudo with their password, a login, anything you cannot run): the exact one line, ready to run. The panel shows it with Copy and a one-click Run in a new terminal. At most 3.",
  "Leave out what does not apply: a finished turn needs the `- ` lines and maybe `> ` next steps. Plain words, no file paths or code unless the decision is about them.",
  "`herdr-next` replaces `herdr-status` (it sets the Herdr status too): never run both. Your question tool and permission prompts show in the panel by themselves.",
  "",
  "The panel's Progress tab shows your plan as boxes, so the person can follow the work without reading the terminal. For any job of more than one step, report the plan when you start, and again whenever a step finishes or the plan changes (chain it onto another shell command to save a round trip):",
  "",
  "herdr-next plan \"Adding a CSV export to the Reports page\" <<'EOF'",
  "# CSV export",
  "[x] Read how reports load | Found the query and table the page uses",
  "[~] Handle large months | Testing 50,000 rows",
  "[ ] Tests",
  "# Fix the date picker on phones",
  "[ ] Reproduce on a small screen",
  "EOF",
  "",
  "`[x]` done, `[~]` in work (one at a time), `[ ]` planned, `[!]` stuck. Step names of 2 to 5 words; after `|` one short sentence on what the step is or what came of it. Each `#` line is one thing the person asked for, in the order you will do it: when they ask for more, add steps to the row it belongs to, or a new `#` row if it is separate. Always send the whole plan, finished steps included.",
  "Herdr counts your tool calls since your last plan report: it reminds you when the plan falls behind, and holds you back once at the end of a turn if the plan is out of date, so report it as you go.",
  "",
  "Research, notes, findings and other write-ups the person should keep go in Herdr's Document tab (beside Plan), not only in the chat: write them as markdown, like a plan, and save with `herdr-doc write <file.md>` (`--scope space` for a document for the whole space, `--id <id>` to save a new version of one; `herdr-doc list` shows them). The person reads them there and exports .odt or .pdf.",
].join("\n");

function stdinJson() { try { return JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch { return {}; } }

// The heredoc, if there is one. A terminal or an empty stdin gives "".
function stdinText() {
  try {
    if (process.stdin.isTTY) return "";
    const st = fs.fstatSync(0);
    if (!st.isFIFO() && !st.isFile()) return ""; // /dev/null, a socket: nothing to read
    return fs.readFileSync(0, "utf8");
  } catch { return ""; }
}

// What the agent wants to do, in a line or two, from a tool's input.
function permission(input) {
  const i = input.tool_input ?? {};
  const command = i.command ?? i.file_path ?? i.path ?? i.url ?? i.pattern ?? "";
  const detail = i.description ?? (i.old_string != null ? "edit" : i.content != null ? "write" : "");
  return { type: "permission", tool: String(input.tool_name ?? ""), command: clip(command, 600), detail: clip(detail, 300), at: Date.now() };
}

function questions(input) {
  const list = Array.isArray(input.tool_input?.questions) ? input.tool_input.questions : [];
  return list.slice(0, LIMITS.questions).map((q) => ({
    header: clip(q.header, 40),
    question: clip(q.question, 300),
    multi: Boolean(q.multiSelect),
    options: (Array.isArray(q.options) ? q.options : []).slice(0, LIMITS.options).map((o) => ({ label: clip(o.label, 90), detail: clip(o.description, 220), recommended: /\(recommended\)/i.test(o.label ?? "") })),
  }));
}

function hook(event) {
  if (!terminal || process.env.HERDR_STATUS_CHILD || process.env.HERDR_NEXT_CHILD) return;
  const input = stdinJson();
  if (event === "SessionStart") {
    if (input.source !== "compact") clear(terminal);
    if (input.source === "startup" || input.source === "clear") { clearPlan(terminal); clearAct(terminal); clearPrompts(terminal); }
    if (!process.env.HERDR_NEXT_NO_CONTEXT) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: CONTEXT } }));
    return;
  }
  if (event === "SessionEnd") { clearPlan(terminal); clearAct(terminal); return clear(terminal); }
  if (event === "UserPromptSubmit") {
    try { keepPrompt(terminal, input); } catch {}
    const act = readAct(terminal);
    if (act) writeAct(terminal, { ...act, turnTools: 0, text: null, at: Date.now() });
    // The panel's own request for a plan is not the person talking: what the session last told them
    // stays on its card. The Stop hook ends the aside.
    if (String(input.prompt ?? "").slice(0, 400).includes(PLAN_REQUEST)) {
      const rec = read(terminal);
      return write(terminal, rec ? { ...rec, aside: "kept" } : { aside: "empty" });
    }
    return clear(terminal);
  }
  if (event === "Activity") {
    const plan = readPlan(terminal);
    const act = stepActivity(readAct(terminal), input, plan?.at ?? null);
    act.session = input.session_id ?? act.session ?? null;
    writeAct(terminal, act);
    const nudge = enforce ? nudgeFor(act, plan) : null;
    if (nudge) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: nudge } }));
    return;
  }
  if (event === "PreToolUse") {
    const q = questions(input);
    if (q.length) update(terminal, (rec) => { rec.session = input.session_id; rec.pending = { type: "question", questions: q, at: Date.now() }; });
    return;
  }
  if (event === "PostToolUse" || event === "PostToolUseFailure") {
    const rec = read(terminal);
    if (rec?.pending) { rec.pending = null; write(terminal, rec); }
    return;
  }
  if (event === "PermissionRequest") {
    if (input.tool_name === "AskUserQuestion") return; // its own dialog, kept by PreToolUse
    update(terminal, (rec) => { rec.session = input.session_id; rec.pending = permission(input); });
    return;
  }
  if (event === "Stop") {
    const message = String(input.last_assistant_message ?? "").trim();
    const before = read(terminal);
    if (before?.aside) {
      // The turn that answered the panel's plan request. herdr-kit's hook writes a status from this
      // turn's message at the same moment: let it, then put the session's own status back.
      wait(700);
      restoreStatus(terminal, before.aside === "empty" ? null : before);
      if (before.aside === "empty") return clear(terminal);
      const { aside, ...rec } = before;
      return write(terminal, rec);
    }
    if (message) update(terminal, (rec) => {
      // A stop hook can send the agent on within one turn: keep what it said before, too.
      const same = rec.turn && rec.turn === input.prompt_id && rec.reply && !message.includes(rec.reply);
      const reply = (same ? `${rec.reply}\n\n${message}` : message).slice(-LIMITS.reply);
      rec.session = input.session_id;
      rec.turn = input.prompt_id ?? null;
      rec.reply = reply;
      rec.parsed = parseReply(reply);
      rec.pending = null;
      rec.model = null;
    });
    // A plan that is out of date when the turn ends: hold the agent back once, so the Progress tab
    // is right at the moment the person looks at the session.
    if (enforce && !input.stop_hook_active) {
      const debt = planDebt(readAct(terminal), readPlan(terminal), read(terminal)?.agent?.kind ?? null);
      if (debt?.hard) console.log(JSON.stringify({ decision: "block", reason: `Before you stop: the Herdr Progress tab is out of date (${debt.text}). ${HOW_PLAN} Then stop again${read(terminal)?.agent ? "; your brief stands, do not repeat it" : ", ending with your `herdr-next <kind>` brief"}.` }));
    }
  }
}

// What is out of step right now, per session: `herdr-next audit`.
function audit() {
  const r = spawnSync("hc", ["ls", "--json"], { encoding: "utf8" });
  let list = [];
  try { const j = JSON.parse(r.stdout); list = Array.isArray(j) ? j : j.terminals ?? []; } catch {}
  const agents = list.filter((t) => typeof t.status === "string" || (t.status && typeof t.status === "object"));
  if (!agents.length) { console.error("herdr-next audit: no agents found (is herdr-core running?)."); process.exit(2); }
  let bad = 0;
  for (const t of agents) {
    const status = typeof t.status === "string" ? t.status : t.status.state;
    const act = readAct(t.address);
    const found = auditSession({ status, rec: read(t.address), plan: readPlan(t.address), act });
    bad += found.length;
    const now = status === "working" && act?.text ? ` · now: ${act.text}` : "";
    console.log(`${found.length ? "FAIL" : "ok  "} ${t.address} ${status}${now}`);
    for (const f of found) console.log(`       ${f.code}: ${f.text}`);
  }
  console.log(bad ? `${bad} out of step in ${agents.length} sessions` : `all ${agents.length} sessions in step`);
  process.exit(bad ? 1 : 0);
}

// The same small-model call herdr-kit's status hook makes (prompt on stdin, no tools, no session kept).
function suggest(t) {
  const rec = read(t);
  if (!rec?.reply) { console.error("herdr-next suggest: no last message kept for this terminal yet."); process.exit(1); }
  const prompt = [
    "A coding agent ended its turn. Its last message to the person is below. The person wants to decide quickly without reading it.",
    "Write a brief in exactly this line format, nothing else:",
    "- <a point the person must know now; results and numbers, at most 14 words>   (2 to 4 lines)",
    "? <the question the agent needs answered, in plain words>   (only if it asks one; at most 2)",
    "1. <Label> | <what choosing it means>   (2 to 4 choices under a question, only if the message offers real alternatives)",
    "> <a reply the person could send as it is>   (2 to 4 realistic, different replies, in the person's voice)",
    "Use only what the message says. No preamble, no markdown beyond these line starts.",
    "", "Message:", rec.reply.slice(-6000),
  ].join("\n");
  const r = spawnSync("claude", ["-p", "--model", "haiku", "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--tools", ""], {
    input: prompt, cwd: os.tmpdir(), encoding: "utf8", timeout: 90000, env: { ...process.env, HERDR_STATUS_CHILD: "1", HERDR_NEXT_CHILD: "1" },
  });
  const out = String(r.stdout ?? "").trim();
  const brief = parseBrief(rec.agent?.title || rec.parsed?.title || "", out);
  if (r.status !== 0 || !(brief.summary.length || brief.questions.length || brief.replies.length)) {
    console.error(`herdr-next suggest: the model gave nothing usable${r.error ? ` (${r.error.message})` : r.status ? ` (exit ${r.status}: ${clip(r.stderr, 200)})` : ""}.`);
    process.exit(1);
  }
  const now = read(t);
  if (!now || now.reply !== rec.reply) { console.error("herdr-next suggest: the agent moved on meanwhile; nothing written."); process.exit(1); }
  now.model = { ...brief, at: Date.now(), by: "haiku" };
  write(t, now);
  console.log(`suggested: ${briefCounts(brief)}`);
}

function main() {
  const [cmd, arg, ...rest] = argv;
  if (cmd === "hook") { try { hook(arg); } catch {} return; }
  if (cmd === "suggest") return suggest(arg || terminal);
  if (cmd === "show") { console.log(JSON.stringify(read(arg || terminal), null, 2)); return; }
  if (cmd === "audit") return audit();
  if (cmd === "prompts") return backfill(arg, rest[0]);
  if (!terminal) { console.error("herdr-next: not inside a Herdr terminal (HC_TERMINAL_ID is not set)."); process.exit(1); }
  if (cmd === "clear") { if (arg === "plan") return clearPlan(terminal); return clear(terminal); }
  if (cmd === "plan") {
    const summary = [arg, ...rest].join(" ").trim();
    if (!summary) { console.error('herdr-next plan: say in one sentence what the whole job is, then the steps on stdin ("# row", "[x] done | sentence", "[~] in work", "[ ] planned", "[!] stuck").'); process.exit(1); }
    const plan = parsePlan(summary, stdinText(), readPlan(terminal));
    if (!plan.rows.length) { console.error('herdr-next plan: no steps on stdin. Lines: "# One thing asked for", "[x] done step | sentence", "[~] step in work", "[ ] planned step", "[!] stuck step".'); process.exit(1); }
    const f = planOf(terminal);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, terminal, ...plan, at: Date.now() }));
    fs.renameSync(tmp, f);
    console.log(`plan: ${clip(summary, 120)} (${planCounts(plan)})`);
    return;
  }
  if (!DECLARED_KINDS.includes(cmd)) {
    console.error(`usage: herdr-next <kind> "<one sentence>" [<<'EOF' brief EOF] | herdr-next plan "<the whole job>" <<'EOF' steps EOF | herdr-next clear [plan]\nkinds: ${DECLARED_KINDS.join(", ")}\nbrief lines: "- point"  "? question"  "1. Label | what it means"  "> a reply to send"  "$ a command the person runs"\nplan lines: "# row"  "[x] done | sentence"  "[~] in work"  "[ ] planned"  "[!] stuck"`);
    process.exit(1);
  }
  const sentence = [arg, ...rest].join(" ").trim();
  if (!sentence) { console.error("herdr-next: say in one sentence what you need (or did)."); process.exit(1); }
  const brief = parseBrief(sentence, stdinText());
  update(terminal, (rec) => { rec.agent = { kind: cmd, ...brief, at: Date.now() }; rec.pending = null; });
  // The Herdr status too (the agent queue, the sidebar counts): herdr-kit's own command.
  const status = spawnSync("herdr-status", [cmd, sentence], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: home } });
  const counts = briefCounts(brief);
  console.log(`next: ${cmd} · ${clip(sentence, 160)}${counts ? ` (${counts})` : ""}${status.status === 0 ? "" : " [herdr-status failed: status not set]"}`);
  // The plan, checked at the moment the agent says it is stopping: it reads this while it can still act.
  const debt = enforce ? planDebt(readAct(terminal), readPlan(terminal), cmd) : null;
  if (debt) console.log(`Progress tab: your plan is out of date (${debt.text}). ${HOW_PLAN} Do it now, before you stop.`);
}

main();
