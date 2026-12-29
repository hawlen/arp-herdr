// Next steps: the pure part. No Herdr imports, so plain node runs and tests it (tests/next-steps).
// Used by main.js (the panel) and bin/herdr-next.mjs (the agent's command and the Claude Code hooks).
//
//   parseBrief   what an agent wrote with `herdr-next` (its heredoc) -> { title, summary, questions, replies }
//   parseReply   the same shape guessed from an agent's last message, when it wrote no brief
//   parseDialog  the dialog Claude Code shows in the terminal (a question, a permission prompt, the
//                review step) read from the screen text -> its options with their numbers
//   classify     what one agent needs from the person (same rules as the agent queue)
//   parsePlan    what an agent wrote with `herdr-next plan`: the whole job in a sentence, and its
//                steps in rows (one row per thing the person asked for) -> the Progress tab

export const KINDS = ["approve", "answer", "blocked", "review", "done"];
export const DECLARED_KINDS = ["answer", "blocked", "review", "done", "waiting"];
export const LABEL = { approve: "Approve", answer: "Answer", blocked: "Blocked", review: "Review", done: "Done", waiting: "Waiting", working: "Working", quiet: "Quiet" };

export const LIMITS = { summary: 5, questions: 4, options: 9, replies: 5, reply: 12000, commands: 3 };

const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const clip = (s, max) => {
  const t = squash(s);
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
/** Markdown marks off: **bold**, `code`, [text](url), leading #, > and list marks. */
export const plain = (s) => squash(String(s ?? "")
  .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
  .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
  .replace(/(\*\*|__)(.+?)\1/g, "$2")
  .replace(/`([^`]+)`/g, "$1")
  .replace(/^\s{0,3}(#{1,6}|>)\s+/, ""));

/** The file name a terminal's records have (agent-status and next-steps use the same). */
export const statusKey = (address) => String(address).replace(/[^\w.-]/g, "_");

/** "12 s", "4 m", "3 h", "2 d". */
export function since(ms, nowMs = Date.now()) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((nowMs - ms) / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} m` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} d`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "12 Dec, 15:58 (3 h ago)" in local time; "" without a time. */
export function stampOf(ms, nowMs = Date.now()) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${two(d.getHours())}:${two(d.getMinutes())} (${since(ms, nowMs)} ago)`;
}

/** The hover text of a step's mark on the Progress timeline (the owner, 2026-12-12: "Add timestamps when I hover above the
 *  check marks"): when it finished, started, got stuck or was planned. A finished step without its own time (plans
 *  from before doneAt was kept) falls back to the last time its state changed. "" when no time is known. */
export function stepTip(step, nowMs = Date.now()) {
  const st = step?.st;
  const at = st === "done" ? (step.doneAt ?? step.since) : st === "todo" ? (step.added ?? step.since) : step?.since;
  const when = stampOf(Number(at), nowMs);
  if (!when) return "";
  return `${{ done: "Finished", work: "Started", stuck: "Stuck since" }[st] ?? "Planned"} ${when}`;
}

/** The hover text of the line above a timeline ("All finished" / "On step: ..."): when the last step finished, or
 *  since when the current one runs. "" when no time is known. */
export function stateTip(plan, nowMs = Date.now()) {
  const steps = (plan?.rows ?? []).flatMap((r) => r?.steps ?? []);
  if (!steps.length) return "";
  if (steps.every((s) => s.st === "done")) {
    const last = Math.max(...steps.map((s) => Number(s.doneAt ?? s.since) || 0));
    const when = stampOf(last, nowMs);
    return when ? `Finished ${when}` : "";
  }
  const cur = steps.find((s) => s.st === "work") ?? steps.find((s) => s.st === "stuck");
  const when = cur ? stampOf(Number(cur.since), nowMs) : "";
  return when ? `Since ${when}` : "";
}

// ---- the agent's brief ----------------------------------------------------------------------------
// herdr-next <kind> "<one sentence>" <<'EOF'
// - what the person must know now
// ? a question that needs an answer
// 1. Label | what choosing it means (recommended)
// > a reply the person could send as it is
// EOF
// A line that starts with none of these continues the line above it.

const RECOMMENDED = /\s*[([]\s*recommended\s*[)\]]\s*/i;

function option(text) {
  const recommended = RECOMMENDED.test(text);
  const t = text.replace(RECOMMENDED, " ").trim();
  const bar = t.indexOf("|");
  const label = squash(bar >= 0 ? t.slice(0, bar) : t);
  const detail = bar >= 0 ? squash(t.slice(bar + 1)) : "";
  return label ? { label: clip(label, 90), detail: clip(detail, 220), recommended } : null;
}

export function parseBrief(sentence, body = "") {
  const out = { title: clip(sentence, 200), summary: [], questions: [], replies: [], commands: [] };
  let last = null; // { list, index, field } of the item a continuation line belongs to
  const push = (list, value, field) => { list.push(value); last = { list, index: list.length - 1, field }; };
  for (const raw of String(body ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) { last = null; continue; }
    let m;
    if ((m = line.match(/^[-*•]\s+(.*)$/))) { push(out.summary, clip(m[1], 200), null); continue; }
    if ((m = line.match(/^\?\s*(.*)$/)) && m[1]) { push(out.questions, { question: clip(m[1], 300), options: [] }, "question"); continue; }
    if ((m = line.match(/^>\s*(.*)$/)) && m[1]) { push(out.replies, clip(m[1], 400), null); continue; }
    if ((m = line.match(/^\$\s+(.*)$/)) && m[1]) { out.commands.push(clip(m[1], 1000)); last = null; continue; } // a command the person runs
    if ((m = line.match(/^\(?(\d{1,2}|[A-Za-z])[.)]\s+(.*)$/))) {
      const o = option(m[2]);
      if (o) {
        if (!out.questions.length) out.questions.push({ question: "", options: [] });
        const q = out.questions[out.questions.length - 1];
        push(q.options, o, "detail");
      }
      continue;
    }
    if (last) { // a wrapped line
      const item = last.list[last.index];
      if (typeof item === "string") last.list[last.index] = clip(`${item} ${line}`, 400);
      else if (last.field === "question") item.question = clip(`${item.question} ${line}`, 300);
      else item.detail = clip(`${item.detail} ${line}`, 220);
    }
  }
  out.summary = out.summary.slice(0, LIMITS.summary);
  out.questions = out.questions.slice(0, LIMITS.questions).map((q) => ({ ...q, options: q.options.slice(0, LIMITS.options) }));
  out.replies = out.replies.slice(0, LIMITS.replies);
  out.commands = out.commands.slice(0, LIMITS.commands);
  return out;
}

// Commands the person is asked to run, read from a message: fenced blocks (no language, or a shell
// one) of one to three lines that look like a command, never code. A block with sudo comes first.
const SHELL_LANGS = new Set(["", "sh", "bash", "shell", "console", "zsh"]);
export function commandsOf(text) {
  const found = [];
  for (const m of String(text ?? "").matchAll(/```([A-Za-z]*)[ \t]*\n([\s\S]*?)```/g)) {
    if (!SHELL_LANGS.has(m[1].toLowerCase())) continue;
    const lines = m[2].replace(/\r/g, "").split("\n").map((l) => l.replace(/^\$\s+/, "").trimEnd()).filter((l) => l.trim());
    if (!lines.length || lines.length > 3 || lines.some((l) => l.length > 400 || /^\s*(\/\/|#|[{}<]|import |const |let |def |function )/.test(l))) continue;
    const cmd = lines.join("\n");
    if (!found.includes(cmd)) found.push(cmd);
  }
  return found.sort((a, b) => Number(/(^|\s)sudo\s/.test(b)) - Number(/(^|\s)sudo\s/.test(a))).slice(0, LIMITS.commands);
}

// Claude artifact links in a message (claude.ai/artifact/<id> or claude.ai/code/artifact/<uuid>), newest last.
export function artifactLinksOf(text) {
  const found = [];
  for (const m of String(text ?? "").matchAll(/https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+/g)) if (!found.includes(m[0])) found.push(m[0]);
  return found.slice(-3);
}

/** "2 points, 1 question, 3 choices, 1 reply" for the command's one-line receipt. */
export function briefCounts(b) {
  const n = (count, one, many) => (count ? `${count} ${count === 1 ? one : many}` : null);
  const choices = b.questions.reduce((sum, q) => sum + q.options.length, 0);
  return [n(b.summary.length, "point", "points"), n(b.questions.filter((q) => q.question).length, "question", "questions"), n(choices, "choice", "choices"), n(b.replies.length, "reply", "replies")].filter(Boolean).join(", ");
}

// ---- a guess from the agent's last message --------------------------------------------------------

const YES_NO = /^(should|shall|do you want|did you want|want me to|would you like|can i|may i|ok to|okay to|is it ok|is that ok|are you ok|proceed|go ahead|ready to|does that|sound good|is this|are these|do i|can you confirm|confirm)/i;
const LIST_ITEM = /^\s{0,6}(?:[-*•]|\(?(?:\d{1,2}|[A-Za-z])[.)])\s+(.*)$/;
const CHOICE_ITEM = /^\s{0,6}(?:\(?(\d{1,2}|[A-Za-z])[.)]\s+(.*)|[-*•]\s+(\*\*.+?\*\*.*))$/;

const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|vs|etc|approx|cf|fig|no|nr|incl|ca)\.$/i;
function sentences(text) {
  const out = [];
  for (const piece of plain(text).split(/(?<=[.!?])\s+(?=\S)/)) {
    // "e.g. this" is one sentence, not two.
    if (out.length && ABBREVIATION.test(out[out.length - 1])) out[out.length - 1] += ` ${piece}`;
    else out.push(piece);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

function choiceFrom(text) {
  const bold = text.match(/^\*\*(.+?)\*\*\s*[:\-–—]?\s*(.*)$/);
  if (bold) return { label: clip(plain(bold[1]).replace(/\s*:$/, ""), 90), detail: clip(plain(bold[2]), 220), recommended: RECOMMENDED.test(text) };
  const t = plain(text).replace(RECOMMENDED, " ").trim();
  const cut = t.search(/\s[-–—:]\s|:\s/);
  if (cut > 0 && cut <= 70) return { label: clip(t.slice(0, cut), 90), detail: clip(t.slice(cut).replace(/^[\s\-–—:]+/, ""), 220), recommended: RECOMMENDED.test(text) };
  return { label: clip(t, 90), detail: "", recommended: RECOMMENDED.test(text) };
}

// Choices given as a table: rows whose first cell is a number or a letter ("| 6 | Holding a golden gem |").
// The last such table of 2 to 9 rows in the message; the label keeps the number, so the answer names it.
export function tableChoices(text) {
  const tables = [];
  let run = [];
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const cells = /^\s*\|/.test(line) ? line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()) : null;
    const m = cells && cells.length >= 2 ? cells[0].replace(/[*`]/g, "").match(/^\(?(\d{1,2}|[A-Za-z])[.)]?$/) : null;
    if (m && cells[1]) run.push({ label: clip(`${m[1]}. ${plain(cells[1])}`, 90), detail: clip(plain(cells.slice(2).join(" · ")), 220), recommended: RECOMMENDED.test(line) });
    else if (!cells) { if (run.length) tables.push(run); run = []; }
  }
  if (run.length) tables.push(run);
  // Only a table that counts its rows in order (1, 2, 3 or A, B, C) is a list of choices; other tables are data.
  const inOrder = (r) => r.every((o, i) => { const k = o.label.split(".")[0]; return /^\d+$/.test(k) ? Number(k) === i + 1 : k.toUpperCase() === String.fromCharCode(65 + i); });
  return tables.filter((r) => r.length >= 2 && r.length <= LIMITS.options && inOrder(r)).pop() ?? [];
}

// ---- it waits for his decision or his go, said without a "?" (the owner, 2026-12-28: "In this case the session is waiting
// for my Go, make it so that when this is the case = there is a "Go" button I can click to send it immediately - so I
// don't need to read the text and search for what's stalling") ----------------------------------------------------
export const PARSE_V = 2; // the version of parseReply's result: a stored parse of an older one is read again (main.js follow)
const LEAD = [420, 320]; // characters of the message's first and second prose paragraph shown under "Where things stand"
// A line that hands him the decision, right above a list: that list is his choices.
const YOUR_CALL = /\b(?:your (?:call|choice|decision)|you (?:choose|decide|pick)|up to you)\b/i;
const CHOOSING = /\b(?:options?|choices|choose|pick|which|decide|how (?:to|should (?:i|we)) proceed)\b/i; // only as a heading ("...:")
const REPORTING = /\b(?:added|removed|fixed|changed|built|made|did|done|ran|was|were|has|have|now)\b/i; // "New options added:" is a report
function decisionLine(line) {
  const last = sentences(line).pop() ?? "";
  if (!last || /\?["')\]]?$/.test(last)) return null; // a "?" is read by the question rule
  if (!(YOUR_CALL.test(last) || (/:$/.test(last) && CHOOSING.test(last) && !REPORTING.test(last)))) return null;
  return clip(last.replace(/\s*:$/, ""), 300);
}
// A sentence that says it waits for his go; not one that says the go was given, or is not needed.
const GO_GIVEN = /\b(?:got|received|had|gave|given|following|thanks for)\s+(?:your|the|a)\s+go\b|\b(?:after|with|on|per)\s+your\s+go(?:[- ]ahead)?,?\s+(?:i|it|we|the\s+\w+)\s+(?:was\s+|were\s+|is\s+now\s+)?\w+ed\b/i;
const GO_UNNEEDED = /\b(?:nothing|no longer|not|doesn't|does not|don't|do not)\s+(?:need|wait|require)\w*\b[^.]*\b(?:go|approval)\b/i;
const goAsked = (s) => GO_ASK.test(s) && !GO_GIVEN.test(s) && !GO_UNNEEDED.test(s);
/** Whole sentences up to max characters; a first sentence longer than that is cut. */
function upTo(list, max) {
  let out = "";
  for (const s of list) {
    if (out && out.length + 1 + s.length > max) break;
    out = out ? `${out} ${s}` : s;
  }
  return clip(out, max);
}

export function parseReply(text) {
  const out = { title: "", summary: [], questions: [], replies: [] };
  const src = String(text ?? "").replace(/```[\s\S]*?```/g, "\n").replace(/\r/g, "");
  const lines = src.split("\n");
  if (!src.trim()) return out;

  // The question: the last sentences that end in "?" in the last paragraphs.
  const paras = src.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const asked = [];
  for (const p of paras.slice(-4)) for (const s of sentences(p.split("\n").filter((l) => !/^\s*\|/.test(l)).join(" "))) if (/\?["')\]]?$/.test(s) && s.length > 8) asked.push(clip(s, 300));
  const questions = asked.slice(-2);

  // Choices: a run of 2 to 9 numbered, lettered or bold-led list items in the last part of the message, under a
  // question, or under a line that hands him the decision.
  let choices = [];
  let choiceLines = new Set();
  const from = Math.max(0, lines.length - 40);
  let run = [];
  const runs = [];
  for (let i = from; i < lines.length; i++) {
    const m = lines[i].match(CHOICE_ITEM);
    if (m) run.push({ i, text: m[2] ?? m[3] });
    else if (lines[i].trim() && !/^\s{2,}\S/.test(lines[i])) { if (run.length) runs.push(run); run = []; }
  }
  if (run.length) runs.push(run);
  const lists = runs.filter((r) => r.length >= 2 && r.length <= LIMITS.options);
  let best = null, decision = null, decisionAt = -1;
  for (const r of lists) {
    let j = r[0].i - 1;
    while (j >= 0 && !lines[j].trim()) j--;
    const line = j >= 0 ? decisionLine(lines[j]) : null;
    if (line) { best = r; decision = line; decisionAt = j; }
  }
  if (decision) { questions.splice(0, Math.max(0, questions.length - 1)); questions.push(decision); }
  else if (questions.length) best = lists[lists.length - 1] ?? null;
  if (best) { choices = best.map((r) => choiceFrom(r.text)); choiceLines = new Set(best.map((r) => r.i)); }
  // No list of choices: a table of numbered rows is one too, with or without a question sentence.
  if (!choices.length) {
    choices = tableChoices(src);
    if (choices.length && !questions.length && /\b(pick|choose|choice|which|number|select|prefer)\b/i.test(src)) questions.push("Which one?");
  }
  out.questions = questions.map((q, i) => ({ question: q, options: i === questions.length - 1 ? choices : [] }));

  // Where things stand: the message's own list items first, else its first sentences.
  const bullets = [];
  lines.forEach((l, i) => {
    if (choiceLines.has(i) || /^\s*\|/.test(l)) return;
    const m = l.match(LIST_ITEM);
    if (m && plain(m[1]).length > 3 && !/\?$/.test(plain(m[1]))) bullets.push(clip(plain(m[1]), 160));
  });
  const firstPara = paras.find((p) => !/^\s*(#|\||[-*•]\s|\d+[.)]\s)/.test(p)) ?? paras[0] ?? "";
  const lead = sentences(firstPara).filter((s) => !/\?$/.test(s));
  out.title = clip(lead[0] ?? plain(firstPara), 200);
  out.summary = (bullets.length >= 2 ? bullets : lead.slice(1, 4).map((s) => clip(s, 160))).slice(0, 4);
  // Where things stand, readable: the message's own first two paragraphs of prose, not cut mid-sentence.
  out.v = PARSE_V;
  const prose = src.split(/\n\s*\n/).map((p) => {
    const kept = [];
    for (const l of p.split("\n")) {
      if (/^\s*(#|\||>)/.test(l)) continue;
      if (LIST_ITEM.test(l)) break; // a list and what wraps under it are not prose
      if (decisionAt >= 0 && l === lines[decisionAt]) {
        const before = sentences(l).slice(0, -1).join(" ");
        if (before) kept.push(before);
        continue;
      }
      kept.push(l);
    }
    return sentences(kept.join(" "));
  }).filter((s) => s.length);
  const shownLead = prose.slice(0, LEAD.length).map((s, i) => upTo(s, LEAD[i]));
  if (shownLead.length) out.lead = shownLead;
  if (bullets.length >= 2) out.points = bullets.slice(0, 4);
  // It waits for his go (no choices: those are the buttons). Said in a sentence that is not itself a question.
  if (!choices.length) {
    const ask = [...prose.slice(0, 1), ...prose.slice(1).slice(-3)].flat().concat(bullets).filter((s) => !/\?["')\]]?$/.test(s) && goAsked(s)).pop();
    if (ask) { out.go = true; out.ask = clip(ask, 300); }
  }

  // A reply to send as it is, only where the wording shows what is wanted.
  const lastQ = questions[questions.length - 1] ?? "";
  const tail = plain(paras.slice(-2).join(" "));
  if (!choices.length) {
    if (/\bsay\s+["'`]?go\b/i.test(tail) || /\bon your go\b/i.test(tail)) out.replies.push("Go");
    else if (YES_NO.test(lastQ)) out.replies.push("Yes, go ahead", "No, hold off");
  }
  return out;
}

// ---- the dialog on screen -------------------------------------------------------------------------
// Claude Code 2.1.332, measured 2026-12-09 (see README): numbered rows; a digit picks that row
// (a single question submits at once; several questions move on to the next one; a multi-select
// row toggles, Tab moves on); the last step is "Review your answers" with "1. Submit answers".
// A permission prompt has the same numbered rows (Yes / Yes, and ... / No).

const RULE = /^\s*[─━╌┄-]{12,}\s*$/;
const DASHED = /^\s*[╌┄]{12,}\s*$/;
const OPT = /^\s*([❯›>]\s*)?(\d{1,2})\.\s+(?:\[([ xX✔✓])\]\s*)?(.*?)\s*$/;
const TAB_MARK = /[☐☒✔✓]/;

export function parseDialog(screen) {
  const lines = String(screen ?? "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
  // The foot of the dialog is among the last lines of the screen (an old "Esc to cancel" quoted in
  // the conversation above is not a dialog).
  // A narrow pane wraps the foot onto two lines: it is read from its first line to the screen's end.
  let foot = -1;
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 5; i--) {
    if (!lines[i].trim()) continue;
    seen++;
    if (/\bEnter to select\b|\bEsc to cancel\b/.test(lines[i])) foot = i;
  }
  let footer = "";
  if (foot >= 0) {
    footer = squash(lines.slice(foot).join(" "));
    if (!/\bEsc to cancel\b/.test(footer)) return null;
  } else {
    // The last step, "Review your answers", has no foot (measured): its two rows, "1. Submit
    // answers" and "2. Cancel", are the last lines on the screen.
    let last = lines.length - 1;
    while (last >= 0 && !lines[last].trim()) last--;
    if (last < 0 || !OPT.test(lines[last])) return null;
    let review = false;
    for (let i = last; i >= 0 && last - i < 40 && !review; i--) review = /^\s*Review your answers\s*$/.test(lines[i]);
    if (!review) return null;
    foot = last + 1;
  }
  // Its first row: the nearest "1." above the foot.
  let first = -1;
  for (let i = foot - 1; i >= 0 && foot - i < 80; i--) {
    const m = lines[i].match(OPT);
    if (m && Number(m[2]) === 1) { first = i; break; }
  }
  if (first < 0) return null;
  // What stands above the rows, up to the rule the dialog starts under.
  const body = [];
  let code = false;
  let top = first - 1;
  while (top >= 0 && !(RULE.test(lines[top]) && !DASHED.test(lines[top])) && first - top < 60) top--;
  for (let i = top + 1; i < first; i++) {
    if (DASHED.test(lines[i])) { code = !code; continue; }
    if (!lines[i].trim()) continue;
    body.push({ text: lines[i].trim(), code });
  }
  // The rows.
  const options = [];
  let submitRow = false;
  for (let i = first; i < foot; i++) {
    const l = lines[i];
    if (!l.trim() || RULE.test(l)) continue;
    const m = l.match(OPT);
    if (m && Number(m[2]) === options.length + 1) {
      options.push({ n: Number(m[2]), label: m[4].trim(), detail: "", selected: Boolean(m[1]), checked: m[3] === undefined ? null : m[3] !== " " });
      continue;
    }
    if (/^\s*([❯›>]\s*)?Submit\s*$/.test(l)) { submitRow = true; continue; }
    const o = options[options.length - 1];
    if (o) o.detail = squash(`${o.detail} ${l.trim()}`);
  }
  if (!options.length) return null;

  const tabsLine = body.find((b) => TAB_MARK.test(b.text) && !b.code);
  const tabs = tabsLine ? [...tabsLine.text.matchAll(/([☐☒✔✓])\s+([^☐☒✔✓←→]+?)(?=\s{2,}|\s*[☐☒✔✓→]|$)/g)].map((m) => ({ label: m[2].trim(), state: m[1] === "☐" ? "open" : m[1] === "☒" ? "answered" : "submit" })) : [];
  const text = body.filter((b) => b !== tabsLine);
  const multi = options.some((o) => o.checked !== null);
  const review = text.some((b) => /^Review your answers/i.test(b.text));
  const own = options.find((o) => /^Type something\.?$/i.test(o.label));
  const chat = options.find((o) => /^Chat about this\.?$/i.test(o.label));
  const yes = options.some((o) => /^Yes\b/i.test(o.label));
  const no = options.find((o) => /^No\b/i.test(o.label));
  const kind = review ? "review" : own || chat || tabs.length ? "question" : yes && no ? "permission" : "other";
  // A permission prompt has no descriptions: a wrapped line belongs to its label.
  if (kind === "permission" || kind === "other") for (const o of options) if (o.detail) { o.label = squash(`${o.label} ${o.detail}`); o.detail = ""; }
  if (own) own.own = true;
  if (chat) chat.chat = true;
  // The row for the person's own text is active (measured: the foot then offers "ctrl+g to edit in
  // <editor>"), or already holds text (its "Type something" label is gone): a digit pressed now is
  // typed into that text instead of picking a row.
  const typing = /to edit in\b|ctrl\+g/i.test(footer) || Boolean(own?.selected) || (kind === "question" && !own);

  let question = "";
  let title = "";
  let notes = text;
  if (kind === "question") { question = squash(text.filter((b) => !b.code).map((b) => b.text).join(" ")); notes = []; }
  else if (kind === "permission" || kind === "other") {
    const q = [...text].reverse().find((b) => !b.code && /\?$/.test(b.text));
    question = q?.text ?? "";
    title = text[0] && text[0] !== q ? text[0].text : "";
    notes = text.filter((b) => b !== q && b !== text[0] && !/^Tip:/i.test(b.text));
  } else if (kind === "review") {
    title = "Review your answers";
    notes = text.filter((b) => !/^Review your answers/i.test(b.text)).map((b) => ({ ...b, text: b.text.replace(/^[●•]\s*/, "") }));
  }
  return { kind, tabs, title, question, notes, options, multi, submitRow, typing, no: no?.n ?? null };
}

/** One row of a parsed dialog still stands as it was shown (number and label): safe to press its digit. */
export function sameOption(dialog, n, label) {
  const o = dialog?.options?.find((x) => x.n === n);
  return Boolean(o && squash(o.label) === squash(label));
}

/** A short signature of a dialog: changes when the dialog on screen is another one. */
export function dialogKey(d) {
  return d ? `${d.kind}|${d.typing ? "typing" : ""}|${d.question}|${d.options.map((o) => `${o.n}${o.checked ? "x" : ""}${o.label}`).join("|")}` : "";
}

// ---- what an agent needs --------------------------------------------------------------------------
// native: Herdr's status word; report: Herdr's live report ({ kind, msg }, or only msg on older
// cores); declared: data/agent-status/<terminal>.json ({ kind, text, at, source }).

export function liveDialog(native, report) {
  if (native !== "blocked") return null;
  const kind = String(report?.kind ?? "");
  const msg = String(report?.msg ?? report ?? "");
  if (kind === "permission" || /permission|^approve\b/i.test(msg)) return "permission";
  if (kind === "question" || /question|^answer\b/i.test(msg)) return "question";
  return "unknown";
}

/** Whether a session's last message, without a brief of its own, asks him to choose or to say go. */
export const recordAsks = (rec) => Boolean(!rec?.agent && !rec?.pending && rec?.parsed?.v && (rec.parsed.go || rec.parsed.questions?.some((q) => q.options?.length)));
const GUESSED = new Set(["fallback", "model"]); // herdr-kit's own guess at a status, not the agent's word

export function classify(native, report, declared, changedAt = null, asks = false) {
  const msg = String(report?.msg ?? (typeof report === "string" ? report : "") ?? "");
  const live = liveDialog(native, report);
  if (live === "permission") return { section: "queue", kind: "approve", why: msg.replace(/^Claude needs your permission to use\s*/i, "").replace(/^approve\s+/i, ""), since: changedAt };
  if (live === "question") return { section: "queue", kind: "answer", why: declared?.kind === "answer" ? declared.text : msg.replace(/^answer:\s*/i, ""), since: declared?.at ?? changedAt };
  if (declared?.source === "plan-review") return { section: "queue", kind: "review", why: declared.text, since: declared.at };
  if (native === "working") return { section: "working", kind: null, why: msg, since: changedAt };
  // Its message asks for his choice or his go: it waits for an answer, whatever was guessed ("review").
  if (asks && (!declared || GUESSED.has(declared.source))) return { section: "queue", kind: "answer", why: declared?.text || msg, since: declared?.at ?? changedAt };
  if (declared && DECLARED_KINDS.includes(declared.kind)) {
    if (declared.kind === "waiting") return { section: "working", kind: "waiting", why: declared.text, since: declared.at };
    if (declared.kind === "done" && native !== "done") return { section: "quiet", kind: "done", why: declared.text, since: declared.at };
    return { section: "queue", kind: declared.kind, why: declared.text, since: declared.at };
  }
  if (native === "done" || native === "blocked") return { section: "queue", kind: "review", why: msg, since: changedAt };
  return { section: "quiet", kind: null, why: msg, since: changedAt };
}

/** The brief the panel shows for one agent: the agent's own, else a model's, else the guess. */
export function briefOf(rec, declared) {
  const a = rec?.agent;
  const m = rec?.model;
  const p = rec?.parsed;
  const has = (b) => Boolean(b && (b.summary?.length || b.questions?.length || b.replies?.length));
  const pick = has(a) ? a : has(m) ? m : p ?? null;
  const source = has(a) ? "agent" : has(m) ? "model" : p ? "parsed" : null;
  // Every question gets its choices (the owner, 2026-12-09): when the brief asks without listing them, or asks
  // nothing while the message lays out numbered choices, take them from the message itself.
  let questions = pick?.questions ?? [];
  if (!questions.some((q) => q.options?.length) && rec?.reply && !rec?.pending) {
    // The hook stored the parse of this very message beside it (rec.parsed, bin/herdr-next.mjs): reading the
    // whole message again cost 45 ms and more inside Herdr on a busy machine (2026-12-11), in a draw.
    const fromReply = (rec.parsed?.questions ? rec.parsed : parseReply(rec.reply)).questions.filter((q) => q.options?.length).pop();
    if (fromReply) {
      const i = questions.map((q) => Boolean(q.question)).lastIndexOf(true);
      questions = i >= 0 ? questions.map((q, j) => (j === i ? { ...q, options: fromReply.options } : q)) : [...questions, fromReply];
    }
  }
  const read = source === "parsed" && pick.v ? pick : null; // a parse of the message that knows its lead and its go
  return {
    source,
    ...(read ? { v: read.v, lead: read.lead ?? [], points: read.points ?? [], go: Boolean(read.go), ask: read.ask ?? "" } : {}),
    // Herdr's own fallback status is the message cut at 160 characters: the parse's sentence is the whole one.
    title: a?.title || (read && declared?.source === "fallback" ? read.title : "") || declared?.text || pick?.title || "",
    summary: pick?.summary ?? [],
    questions,
    replies: pick?.replies ?? [],
    // What the person must run: the agent's "$ " lines, else command blocks in its last message.
    commands: a?.commands?.length ? a.commands : commandsOf(rec?.reply),
    // Artifacts to review: links in the agent's last message or its brief.
    artifacts: artifactLinksOf([rec?.reply, ...(a?.summary ?? []), a?.title].filter(Boolean).join("\n")),
  };
}

// A card that asks for a go and lists no choices gets a Go button (the owner, 2026-12-11): "need your go",
// "say go", "waiting for the go-ahead". Not "the Go compiler": a/the go counts only at the end of its clause.
const GO_ASK = /\b(?:your|my)\s+go(?:[- ]ahead)?\b|\bsay\s+["'`]?go\b|\bgo[\/ ]no[- ]go\b|\b(?:a|the)\s+go(?:[- ]ahead)?(?=\s*(?:$|[.,;:!?)]|\s(?:from|to|before|on|for|and)\b))|\bgo[- ]ahead\s*\?|\b(?:await(?:s|ing)?|wait(?:s|ing)? (?:for|on)|needs?) your (?:approval|ok(?:ay)?)\b|\byour (?:approval|ok(?:ay)?) to (?:proceed|merge|deploy|ship|install|go)\b/i;

// ---- A command run from a card reports back (the owner, 2026-12-25: "I want the 'run in new terminal' button to either
// turn to 'done' automatically - or a button appear below that I can click Done for the system to check and proceed").
// The tab that runs the command writes <terminal>.run<i>.json beside the session's record: "running" when it starts,
// "done" with the exit code when it ends; the panel makes it "told" once the agent has heard.

/** Which brief a run belongs to: a new brief with the same command starts clean. */
export const runStamp = (rec) => String((rec?.agent?.commands?.length ? rec.agent.at : rec?.turn ?? rec?.at) ?? 0).replace(/[^\w-]/g, "");

/** Where one command of a card stands: none, running, ok, failed, or stopped (Ctrl+C, or its tab was closed). */
export function runState(run, stamp) {
  if (!run || String(run.brief) !== String(stamp)) return "none";
  if (run.state === "running") return "running";
  const code = Number(run.code);
  return code === 0 ? "ok" : code === 129 || code === 130 ? "stopped" : "failed";
}

/** What to tell the agent about the commands run from its card, or null: nothing ended that it has not heard of,
 *  a command is still to run, or the person stopped one (their choice, not a result). */
export function runReport(commands, runs, stamp) {
  const st = commands.map((_c, i) => runState(runs[i], stamp));
  const fresh = (i) => runs[i]?.state === "done";
  const where = (i) => (runs[i]?.term ? ` Its output is in terminal ${runs[i].term} (hc read ${runs[i].term}).` : "");
  const bad = st.findIndex((x, i) => x === "failed" && fresh(i));
  if (bad >= 0) return { ok: false, text: `I ran \`${commands[bad]}\` from the Next steps panel and it failed (exit code ${Number(runs[bad].code)}).${where(bad)} Look at what went wrong and tell me what to do next.` };
  if (!st.length || st.some((x) => x !== "ok") || !st.some((_x, i) => fresh(i))) return null;
  if (st.length === 1) return { ok: true, text: `Done: I ran \`${commands[0]}\` from the Next steps panel and it finished without an error (exit code 0).${where(0)} Check that it took effect and carry on.` };
  return { ok: true, text: `Done: I ran all ${st.length} commands from the Next steps panel and each finished without an error (exit code 0): ${commands.map((c) => `\`${c}\``).join(", ")}. Check that they took effect and carry on.` };
}

/** What the person's own "Done" click sends. */
export const doneText = (commands) => (commands.length === 1
  ? `Done, I ran \`${commands[0]}\`. Check that it took effect and carry on.`
  : "Done, I ran the commands you gave me. Check that they took effect and carry on.");

/** Whether the brief asks the person for a go without giving cards to click. */
export function asksGo(b, need) {
  if (!b || need?.section !== "queue" || need?.kind !== "answer") return false;
  if ((b.questions ?? []).some((q) => q.options?.length)) return false;
  if (b.source === "parsed" && b.v) return b.go; // decided when the whole message was read
  return [b.title, ...(b.questions ?? []).map((q) => q.question), ...(b.summary ?? [])].some((s) => goAsked(String(s ?? "")));
}

/** The one thing an agent asks, in a line: for the short cards of the agents that wait. */
export function askOf(rec, declared, need, brief = null) {
  if (need?.kind === "approve") return need.why ? `Allow ${need.why}?` : "Allow this action?";
  const pending = rec?.pending?.type === "question" ? rec.pending.questions?.[0]?.question : "";
  if (pending) return pending;
  const b = brief ?? briefOf(rec, declared); // `brief`: the one already worked out for this record (the panel keeps it)
  const asked = b.questions.find((q) => q.question)?.question;
  // Herdr's live report lists the choices after the question: "Which colour? (Red · Green)".
  return asked || b.ask || b.title || String(need?.why ?? "").replace(/\s*\([^()]*·[^()]*\)\s*$/, "") || "";
}

// ---- the agent's plan (the Progress tab) -----------------------------------------------------------
// herdr-next plan "<the whole job in one sentence>" <<'EOF'
// # One thing the person asked for
// [x] A finished step | one sentence on what came of it
// [~] The step in work | one sentence
// [ ] A planned step
// [!] A stuck step | what it is stuck on
// # A second thing, separate from the first
// [ ] ...
// EOF
// The agent sends the whole plan every time. A step that was not in the plan before is marked as
// added, so the panel can show that a new box appeared.

export const STEP_STATES = { " ": "todo", x: "done", X: "done", "~": "work", "!": "stuck" };
export const PLAN_LIMITS = { rows: 8, steps: 24 };
const stepKey = (title) => squash(title).toLowerCase();
/** A step's name for a "Complete" mark: its row's title and its own, case and spacing ignored. The same step title in
 *  two rows gives two ids. A newline cannot occur inside either part (squash), so the two parts never run together. */
export const stepId = (rowTitle, stepTitle) => `${stepKey(rowTitle)}\n${stepKey(stepTitle)}`;

export function parsePlan(summary, body = "", previous = null, now = Date.now()) {
  const rows = [];
  let row = null;
  for (const raw of String(body ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^#+\s*(.+)$/))) {
      row = { title: clip(m[1].replace(/\s*\((queued|next|next up)\)\s*$/i, ""), 80), steps: [] };
      rows.push(row);
      continue;
    }
    if ((m = line.match(/^(?:[-*]\s*)?\[( |x|X|~|!)\]\s*(.+)$/))) {
      if (!row) { row = { title: "", steps: [] }; rows.push(row); }
      const bar = m[2].indexOf("|");
      const title = clip(bar >= 0 ? m[2].slice(0, bar) : m[2], 70);
      if (title) row.steps.push({ title, why: bar >= 0 ? clip(m[2].slice(bar + 1), 220) : "", st: STEP_STATES[m[1]] });
      continue;
    }
    const last = row?.steps[row.steps.length - 1];
    if (last) last.why = clip(`${last.why} ${line}`, 220); // a wrapped sentence
  }
  const before = new Map();
  for (const r of previous?.rows ?? []) for (const st of r.steps ?? []) before.set(stepKey(st.title), st);
  const kept = rows.filter((r) => r.steps.length).slice(0, PLAN_LIMITS.rows).map((r) => ({
    title: r.title,
    steps: r.steps.slice(0, PLAN_LIMITS.steps).map((st) => {
      const old = before.get(stepKey(st.title));
      return {
        ...st,
        since: old?.since ?? now,
        // Added after the plan was first reported: the person asked for more, or the agent found more.
        added: old ? old.added ?? null : previous ? now : null,
        doneAt: st.st === "done" ? old?.doneAt ?? now : null,
      };
    }),
  }));
  return { summary: clip(summary, 240), rows: kept, created: previous?.created ?? now };
}

/** Counts and the row states the Progress tab draws: { total, done, stuck, now, rows[{ queued, done }] }. */
export function planStats(plan) {
  const rows = plan?.rows ?? [];
  const steps = rows.flatMap((r) => r.steps ?? []);
  let open = false; // an earlier row still has work left
  const view = rows.map((r) => {
    const started = r.steps.some((st) => st.st !== "todo");
    const left = r.steps.some((st) => st.st !== "done");
    const queued = !started && open;
    if (left) open = true;
    return { queued, done: r.steps.filter((st) => st.st === "done").length, total: r.steps.length };
  });
  const current = steps.find((st) => st.st === "work") ?? steps.find((st) => st.st === "stuck") ?? null;
  return {
    total: steps.length,
    done: steps.filter((st) => st.st === "done").length,
    stuck: steps.filter((st) => st.st === "stuck").length,
    now: current?.title ?? "",
    nowState: current?.st ?? null,
    rows: view,
  };
}

/** "3 steps in 2 rows" for the command's receipt. */
export function planCounts(plan) {
  const st = planStats(plan);
  return `${st.total} ${st.total === 1 ? "step" : "steps"} in ${plan.rows.length} ${plan.rows.length === 1 ? "row" : "rows"}, ${st.done} done`;
}

/** A question's answer: what the person typed for it, else the choice they picked, else "". */
export const answerOf = (i, picks = {}, custom = {}) => String(custom?.[i] ?? "").trim() || picks?.[i] || "";

/** How many of the questions have an answer (typed or picked). */
export const answeredCount = (questions, picks = {}, custom = {}) => questions.filter((_q, i) => answerOf(i, picks, custom)).length;

/**
 * The message typed into the agent when the person answers: one line per question answered. `custom`:
 * question index -> the person's own text for it, which wins over a picked choice.
 */
export function composeAnswer(questions, picks, custom = {}) {
  const parts = [];
  questions.forEach((q, i) => {
    const answer = answerOf(i, picks, custom);
    if (!answer) return;
    parts.push(questions.length > 1 && q.question ? `${q.question} ${answer}` : answer);
  });
  return parts.join("\n");
}

// ---- colours: the panel in the terminal's Agent colours --------------------------------------------

// "#rrggbb" (or "#rrggbbaa", alpha dropped) -> [r, g, b]; null for anything else.
export function rgb(color) {
  const h = String(color ?? "").trim().replace(/^#/, "");
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

export function hex(c) {
  return `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

// From a to b by weight (0 = a, 1 = b). An unreadable colour gives a back unchanged.
export function mix(a, b, weight) {
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return a;
  return hex(x.map((v, i) => v + (y[i] - v) * weight));
}

export function luminance(color) {
  const c = rgb(color);
  if (!c) return 0;
  const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG contrast ratio, 1 to 21.
export function contrast(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// The colour itself when it reads on the ground, else moved toward the ink until it does.
export function readable(color, ground, ink, min = 4.5) {
  if (!rgb(color)) return ink;
  let c = hex(rgb(color));
  for (let i = 1; i <= 20 && contrast(c, ground) < min; i++) c = mix(color, ink, i / 20);
  return c;
}

// The scheme a session's terminal is painted in: its tab's own choice, else the default.
// palettes: what `herdr-agent-colors palettes` prints. own: this window's Settings default, when known.
export function schemeOf(palettes, tab, own = null) {
  const all = palettes?.schemes;
  if (!all || typeof all !== "object") return null;
  const pick = [palettes.tabs?.[tab], own, palettes.default].find((n) => typeof n === "string" && all[n]);
  const s = pick ? all[pick] : null;
  return s && rgb(s.bg) && rgb(s.fg) ? { name: pick, ...s } : null;
}

// The theme the panel draws with, made from a terminal scheme: the scheme's ground and text, its
// accent for what you click, its "mid" colour for what is finished, and the app theme's warning
// colours kept. Every text colour is moved until it reads (4.5 to 1) on each ground the panel puts
// text on, also inside a chip tinted with the colour itself: the scheme's own colours toward its text
// colour, the warning colours toward white or black so that red stays red (on Matrix green, too).
export const CHIP_TINT = 0.15; // main.js draws a chip as its colour at this strength over the card
export function paletteFor(scheme, base = {}) {
  const B = hex(rgb(scheme.bg));
  const F = hex(rgb(scheme.fg));
  const A = rgb(scheme.accent) ? hex(rgb(scheme.accent)) : F;
  const lift = (w) => mix(B, F, w);
  const hover = lift(0.15);
  const selected = mix(B, A, 0.17);
  const grounds = [hover, selected]; // the two furthest from B: what reads here reads on the rest
  const reads = (c) => grounds.every((g) => contrast(c, g) >= 4.5 && contrast(c, mix(g, c, CHIP_TINT)) >= 4.5);
  const on = (color, toward = F) => {
    const from = rgb(color) ? hex(rgb(color)) : F;
    for (let i = 0; i <= 20; i++) { const c = mix(from, toward, i / 20); if (reads(c)) return c; }
    return F;
  };
  const plain = luminance(B) < 0.5 ? "#ffffff" : "#000000";
  const solid = contrast(A, B) >= 3 ? A : F;
  const ink = contrast(B, solid) >= 4.5 ? B : contrast("#000000", solid) >= contrast("#ffffff", solid) ? "#000000" : "#ffffff";
  const done = on(rgb(scheme.mid) ? scheme.mid : F);
  // Two quieter text colours; the stronger of the two is "muted", whatever the scheme calls them.
  let muted = readable(lift(0.74), hover, F, 6);
  let dim = readable(rgb(scheme.dim) ? scheme.dim : lift(0.55), hover, F, 4.5);
  if (contrast(dim, B) > contrast(muted, B)) [muted, dim] = [dim, muted];
  return {
    ...base,
    scheme: scheme.name ?? null,
    panel: B,
    background: B,
    surface: lift(0.055),
    raised: lift(0.11),
    hover,
    selected,
    border: lift(0.17),
    input: lift(0.3),
    foreground: F,
    muted,
    dim,
    accent: on(A),
    accent_foreground: ink,
    solid,
    solid_foreground: ink,
    working: on(A),
    done,
    blocked: on(base.blocked ?? "#f0705f", plain),
    ansi1: on(base.ansi1 ?? "#dc8c95", plain),
    ansi2: done,
    ansi3: on(base.ansi3 ?? "#d8be87", plain),
  };
}

// ---- keeping in step with the sessions -------------------------------------------------------------
// A session tells the panel things in three ways: its plan (`herdr-next plan`), its brief at the end
// of a turn (`herdr-next <kind>`), and, without being asked, every tool call it makes (a Claude Code
// hook keeps data/next-steps/<terminal>.act.json: what it is doing now and how many tool calls it has
// made since it last reported its plan). The counters let the hooks remind an agent whose plan has
// fallen behind, and let the panel say how old a plan is instead of showing it as current.

/** The agent the panel is about: the one in the focused pane, else one in the shown tab, else one in
 *  the shown space (who needs you first, then who changed last). Never an agent of another space:
 *  on a tab without an agent the panel used to show the first agent anywhere. */
export function pickShown(agents, focus) {
  const list = Array.isArray(agents) ? agents : [];
  const f = focus ?? null;
  if (!f) return list.find((a) => a.focused) ?? null;
  const byPane = list.find((a) => a.address === f.terminal);
  if (byPane) return byPane;
  const inTab = f.tab ? list.filter((a) => a.tab === f.tab) : [];
  if (inTab.length) return inTab.find((a) => a.focused) ?? inTab[0];
  const inSpace = f.space ? list.filter((a) => a.space === f.space) : [];
  const rank = { blocked: 0, done: 1, working: 2, idle: 3 };
  return [...inSpace].sort((x, y) => (rank[x.status] ?? 4) - (rank[y.status] ?? 4) || (y.seq ?? 0) - (x.seq ?? 0))[0] ?? null;
}

/** What a session is called on its card: its space, and its tab when the tab has a name of its own. A tab that is
 *  only numbered ("1", "2") is left out, as before, unless another session would then carry the same name: two
 *  sessions in one space both showed as "arp-herdr" (seen in a picture of the owner's window, 2026-12-12), so each then
 *  says its tab ("arp-herdr / 1", "arp-herdr / 2"). `clash`: whether another session has the same short name. */
export function sessionName(a, clash = false) {
  const tab = String(a?.tab_name ?? "").trim();
  const named = tab && !/^\d+$/.test(tab);
  return [a?.space_name, named || (clash && tab) ? tab : null].filter(Boolean).join(" / ");
}

/** The short names that more than one session would carry: for sessionName's `clash`. */
export function clashingNames(agents) {
  const seen = new Map();
  for (const a of Array.isArray(agents) ? agents : []) { const n = sessionName(a); if (n) seen.set(n, (seen.get(n) ?? 0) + 1); }
  return new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name));
}

/** Where a card opens (the owner, 2026-12-11): "Where things stand" is above what is asked, and the choices must
 *  be in reach without scrolling. "top" when both fit in the panel (or nothing is above the ask); else "ask":
 *  the ask goes to the top of the panel, and where things stand is one scroll up.
 *  room: the scroll area's height; context, ask: the two parts' heights; extra: gaps and padding around them.
 *  A height not measured yet (0) gives "top": the panel is placed again once the heights are known. */
export function opensAt(room, context, ask, extra = 0) {
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  if (!n(context) || !n(room) || !n(ask)) return "top";
  return n(context) + n(ask) + n(extra) <= n(room) ? "top" : "ask";
}

// ---- the four tabs and where a session's card is (the owner, 2026-12-12) ----------------------------------------
// "make it possible to chose "Do later", then have another topic Beside Progress that is called: "Later".
// Then they dissappear from Progress and don't take up much space. Also add "complete" that's finished runs."
// the owner, 2026-12-12, on where a finished run that asks him to look belongs: "I think that's Later, so perhaps
// change the name of Later to Review and then move it there".
export const TABS = ["next", "progress", "review", "complete"];
export const tabOf = (v) => (v === "later" ? "review" : TABS.includes(v) ? v : "next"); // "later" was this tab's old name: it may still be saved
export const nextTab = (v) => TABS[(TABS.indexOf(tabOf(v)) + 1) % TABS.length];

/** A plan with at least one step, every step done. No plan, no rows, no steps: not finished. */
export function planFinished(plan) {
  const steps = (plan?.rows ?? []).flatMap((r) => r?.steps ?? []);
  return steps.length > 0 && steps.every((s) => s?.st === "done");
}

/** Does "Do later" still hold for this session? (the owner: "If I start new tasks in the same it goes also back
 *  to progress while it's active again".) mark: { at, status } written when it was put aside; a: the agent
 *  { status, since }. `since` is when its reported state last changed; looking at a "done" session turns it
 *  "idle" and leaves `since` alone, so that does not end the mark; running again does. */
export function laterHolds(mark, a) {
  if (!mark || !Number.isFinite(mark.at)) return false;
  if (!a) return false;
  if (a.status === "working") return false;
  if (Number(a.since) > mark.at) return false;
  return true;
}

// ---- "Complete" buttons (the owner, 2026-12-12) --------------------------------------------------------------------
// "At this point the task is done ... But there is nowhere to click to move it to completed. So perhaps we need a complete buton. ALso rename Complete to completed. I also want to add a complete button on every sub task of a card in Progress. If it's part of a larger build - the full larger build will only show up in completed when moved there. The non-finished build will show up in completed as a dimmed/shadow of what's in progress. If a part of a card have been completed and clicked complete on - then it get's moved to completed."
// The same model as "Do later": a mark in a shared value, void when the session works again.

/** Does a "Complete" click on a whole session still hold? Same rule as "Do later": it ends when the session works
 *  again. mark: { at, status }; a: the agent { status, since }. */
export function completeHolds(mark, a) {
  return laterHolds(mark, a);
}

/** Which list a session's card is in: "review" | "complete" | "progress".
 *  Review (the owner, 2026-12-12: "I think that's Later, so perhaps change the name of Later to Review and then move it
 *  there"): the "Do later" mark holds, or the session DECLARED "review" (finished work it asks him to look at).
 *  A session that merely stopped without a word while Herdr says "done" (he has not looked yet) also has need kind
 *  "review", but that is not a run that asks: it would sit under Review and jump to Progress the moment he looks at
 *  it, so it goes by its plan (open steps: Progress; every step done: Complete; no plan: Progress).
 *  Complete = the run is over and needs nothing (the owner: "finished runs. When they are finished they dissappear from
 *  the Progress tab"): the session said it is done, or its plan has every step done and it asks nothing.
 *  Progress = at work, or stopped on the way: a prompt is on its screen, a question, an approval, a plan that waits
 *  for a yes (planReview), something it is blocked on, open steps.
 *  completed: his "Complete" click on the whole session still holds (completeHolds): it is on Complete, whatever else
 *  is true, and it wins over a "Do later" mark too.
 *  later: the "Do later" mark holds; need: classify()'s answer; status: Herdr's word; plan: its plan;
 *  said: the kind the session declared (declared?.kind), or null when it declared nothing. */
export function shelfOf({ later, need, status, plan, planReview = false, said = null, completed = false }) {
  if (completed) return "complete";
  if (later) return "review";
  if (status === "working" || need?.section === "working") return "progress";
  if (status === "blocked" || planReview) return "progress"; // a prompt is on its screen, or its plan waits for a yes: the run is not over
  if (need?.section === "queue" && ["approve", "answer", "blocked"].includes(need.kind)) return "progress"; // it stopped to ask: the run goes on with the answer
  if (need?.kind === "review" && said === "review") return "review"; // finished work it declared and asks him to look at
  if (need?.kind === "done") return "complete";
  if ((need?.section === "quiet" || need?.kind === "review") && planFinished(plan)) return "complete"; // stopped with every step done and declared nothing
  return "progress";
}

/** "Do later" is offered for a session that is not at work, is not put aside already, and is on Progress or under
 *  Review because it asks for a look (putting that aside takes it off "Also waiting for you"; its card stays there).
 *  Never on Complete: a finished run that needs nothing has nothing to put off. */
export const laterOffered = ({ shelf, later = false, need, status }) => !later && status !== "working" && need?.section !== "working"
  && (shelf === "progress" || shelf === "review");

/** "Complete" is offered for a session that is not at work, not completed already, and is on Progress or under Review:
 *  a run that is over needs nothing, and one at work is not over. */
export const completeOffered = ({ shelf, completed = false, need, status }) => !completed && status !== "working" && need?.section !== "working"
  && (shelf === "progress" || shelf === "review");

/** A plan split by the parts he completed. marks: { [stepId]: at }.
 *  rows: one entry per plan row in order, with the steps that are NOT marked (an entry may have no steps);
 *  moved: the marked steps in plan order, { ri, si, id, at, row (the row's title), step }. Marks for steps that are not
 *  in the plan are ignored. ri and si are the ORIGINAL indexes. */
export function splitSteps(plan, marks) {
  const planRows = Array.isArray(plan?.rows) ? plan.rows : [];
  const m = marks && typeof marks === "object" && !Array.isArray(marks) ? marks : {};
  const rows = [], moved = [];
  planRows.forEach((row, ri) => {
    const steps = [];
    (Array.isArray(row?.steps) ? row.steps : []).forEach((step, si) => {
      const id = stepId(row?.title ?? "", step?.title ?? "");
      if (Object.prototype.hasOwnProperty.call(m, id)) moved.push({ ri, si, id, at: m[id], row: row?.title ?? "", step });
      else steps.push({ si, step });
    });
    rows.push({ ri, title: row?.title ?? "", steps });
  });
  return { rows, moved };
}

/** Tidy-up of the whole shared "Complete" value { [terminalKey]: { all?: { at, status }, steps?: { [stepId]: at } } }.
 *  planOf(terminalKey): that session's plan or null. A session that is in the list: its `all` goes when it no longer
 *  holds (completeHolds); its step ids go when they are not in its plan, but only when a plan with rows is known
 *  (the plan files load after the panel starts, so no plan = keep them). A session that is not in the list keeps its
 *  entry unless every time stamp in it is older than keepMs. An entry with neither `all` nor a step is removed.
 *  Returns the SAME object when nothing changed. */
export function sweepDone(marks, agents, planOf, now, keepMs) {
  if (!marks || typeof marks !== "object" || Array.isArray(marks)) return marks;
  const list = Array.isArray(agents) ? agents : [];
  const out = {};
  let changed = false;
  for (const [k, entry] of Object.entries(marks)) {
    const a = list.find((x) => statusKey(x.address) === k);
    let all = entry?.all;
    let steps = entry?.steps && typeof entry.steps === "object" ? entry.steps : undefined;
    if (a) {
      if (all && !completeHolds(all, a)) all = undefined;
      const plan = steps ? planOf?.(k) : null;
      if (steps && plan?.rows?.length) {
        const known = new Set(splitSteps(plan, steps).moved.map((x) => x.id));
        const kept = Object.fromEntries(Object.entries(steps).filter(([id]) => known.has(id)));
        if (Object.keys(kept).length !== Object.keys(steps).length) steps = kept;
      }
    } else {
      const stamps = [all?.at, ...Object.values(steps ?? {})].filter((x) => Number.isFinite(x));
      if (!stamps.length || stamps.every((x) => now - x > keepMs)) { changed = true; continue; }
    }
    const left = steps && Object.keys(steps).length ? steps : undefined;
    if (!all && !left) { changed = true; continue; }
    if (all === entry?.all && left === entry?.steps) { out[k] = entry; continue; }
    changed = true;
    out[k] = { ...(all ? { all } : {}), ...(left ? { steps: left } : {}) };
  }
  return changed ? out : marks;
}

export const QUICK = { options: 3, label: 12 }; // answers offered as little buttons on a Progress card: at most this many, each at most this long

/** The little buttons on a Progress card whose session has stopped and waits for the person (the owner, 2026-12-12:
 *  "Send Go, Open, Go to, etc.. Only if there is an actionable real waiting question in Progress").
 *  Also a session that stopped part-way (its plan has open steps, planOpen) and says nothing gets "Go" (the owner,
 *  2026-12-12: "Now it's waiting for a "Go" here, make a button with Go on it so I can just click and you send or
 *  directly execute it"). Not when it declared it waits on a job or a prompt is on its screen (text would be typed
 *  into the prompt). [] when there is nothing to act on: at work, a review, a done, a session with no open plan. */
/** A label without its "(Recommended)" text, for showing and sending. */
export const stripRecommended = (label) => String(label ?? "").replace(/\s*\(recommended\)\s*/i, " ").trim();

/** The option the agent recommends for the ONE question it waits on, and how to take it: { label, send } (its
 *  brief asks; the label is sent as the answer) or { label, press: { n, label } } (a question on its screen;
 *  that row's digit is pressed), or null. the owner, 2026-12-12: "every progress shows the recomended option as a text
 *  on each step when it's waiting for an answer: and I can click it directly as "yes"". Never for two questions,
 *  a multi-select, a permission, a plan, or a session at work: there one click would not be one clear answer.
 *  pending: what the hook kept of the question on the screen (rec.pending). */
export function recommendedOf({ need, status, live = null, brief = null, pending = null, planReview = false } = {}) {
  if (status === "working" || planReview || need?.section !== "queue" || need.kind !== "answer") return null;
  if (live || status === "blocked") {
    const qs = pending?.type === "question" ? pending.questions ?? [] : [];
    if (qs.length !== 1 || qs[0]?.multi) return null;
    const opts = qs[0].options ?? [];
    const i = opts.findIndex((o) => o?.recommended);
    if (i < 0) return null;
    const label = stripRecommended(opts[i].label);
    return label ? { label, press: { n: i + 1, label: String(opts[i].label) } } : null;
  }
  const qs = brief?.questions ?? [];
  if (qs.length !== 1 || (qs[0].options ?? []).length < 2) return null;
  const o = qs[0].options.find((x) => x?.recommended);
  const label = String(o?.label ?? "").trim();
  return label ? { label, send: label } : null;
}

export function quickActions({ need, status, live = null, brief = null, planReview = false, current = false, recommended = null, planOpen = false, flat = false } = {}) {
  if (status === "working") return [];
  const goto = { id: "goto", label: "Go to", tip: "Shows this session's terminal" };
  if (planReview) return [{ id: "plan", label: "Open plan", tip: "Opens the plan that waits for your yes", primary: true }, ...(current ? [] : [goto])];
  if (need?.section !== "queue" || !["approve", "answer", "blocked"].includes(need.kind)) {
    if (flat) return [{ id: "resume", label: "Resume", send: CARRY_ON, tip: CARRY_TIP, primary: true }, ...(current ? [] : [goto])];
    if (need?.section === "working" || status === "blocked" || !planOpen) return [];
    return [{ id: "go", label: "Go", send: "Go", tip: 'Sends "Go": it carries on where it stopped', primary: true }, ...(current ? [] : [goto])];
  }
  const qs = brief?.questions ?? [];
  const label = need.kind === "approve" ? "Decide" : need.kind === "blocked" ? "See why" : live || qs.some((q) => q.options?.length) ? "Choose" : "Answer";
  const out = [{ id: "next", label, tip: "Shows it in the Next steps tab, with all its choices", primary: !recommended }]; // with a recommendation, its row is the main click
  if (need.kind === "answer" && !live && status !== "blocked") {
    const opts = qs.length === 1 ? qs[0].options ?? [] : [];
    const names = opts.map((o) => String(o?.label ?? "").trim());
    if (opts.length >= 2 && opts.length <= QUICK.options && names.every((n) => n.length >= 1 && n.length <= QUICK.label))
      names.forEach((n, i) => out.push({ id: `send-${i}`, label: n, send: n, tip: `Sends "${n}" as your answer` }));
    else if (asksGo(brief, need)) out.push({ id: "go", label: "Go", send: "Go", tip: 'Sends "Go"' });
  }
  const url = brief?.artifacts?.[0];
  if (url) out.push({ id: "open", label: "Open", url, tip: "Opens the page it links" });
  if (!current) out.push(goto);
  return out;
}

/** How the four tab buttons fit the panel's width (px as a mod writes them; not a number = unknown = widest).
 *  Measured in the owner's window, 2026-12-12 (panel 354 wide): the label "Next steps" is 59 wide, "Progress" 48,
 *  the waiting number 19, the fold button 26. With "Review" and its count the full labels need about 345 at his
 *  panel width of 354; with "Next" for the first label about 312; smaller still about 282.
 *  next: the first tab's label; pad, size: each button's side padding and text size; count: show how many are
 *  under Review; badge: show the header's waiting number.
 *  2026-12-12: the third label became "Completed", one letter longer, so the three thresholds went up by 7 (350 to 357,
 *  318 to 325, 288 to 295). The 7 px for the extra "d" is an ESTIMATE, not measured. His panel was 447 wide on 2026-12-12,
 *  far above all three. */
export function tabStrip(width) {
  const w = typeof width === "number" && Number.isFinite(width) ? width : Infinity;
  if (w >= 357) return { next: "Next steps", pad: 7, size: 12, count: true, badge: true };
  if (w >= 325) return { next: "Next", pad: 7, size: 12, count: true, badge: true };
  if (w >= 295) return { next: "Next", pad: 5, size: 11, count: true, badge: true };
  return { next: "Next", pad: 5, size: 11, count: false, badge: false };
}

const fileName = (p) => String(p ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";
const isPlanReport = (input) => input?.tool_name === "Bash" && /\bherdr-next\s+plan\b/.test(String(input?.tool_input?.command ?? ""));

/** One tool call in a few words, for the "Doing now" line. input: a PreToolUse hook's JSON. */
export function activityOf(input) {
  const name = String(input?.tool_name ?? "");
  const i = input?.tool_input ?? {};
  let text = "";
  if (name === "Bash") text = i.description || `Running ${squash(i.command).split(" ").slice(0, 6).join(" ")}`;
  else if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(name)) text = `Editing ${fileName(i.file_path ?? i.notebook_path)}`;
  else if (name === "Read") text = `Reading ${fileName(i.file_path)}`;
  else if (name === "Grep" || name === "Glob") text = `Searching for ${i.pattern ?? ""}`;
  else if (name === "Agent" || name === "Task") text = `Helper: ${i.description ?? "a side task"}`;
  else if (name === "WebFetch") text = `Reading ${String(i.url ?? "").replace(/^https?:\/\//, "").split("/")[0]}`;
  else if (name === "WebSearch") text = `Searching the web: ${i.query ?? ""}`;
  else if (name === "Skill") text = `Using the ${i.skill ?? ""} skill`;
  else if (name === "AskUserQuestion") text = "Asking you a question";
  else if (name === "Artifact") text = "Working on a page";
  else if (name.startsWith("mcp__")) { const [, server, tool] = name.split("__"); text = `${server}: ${String(tool ?? "").replace(/_/g, " ")}`; }
  else text = name;
  return clip(plain(text) || "Working", 90);
}

/** The counters after one more tool call. prev: the kept record; planAt: when the plan was last
 *  reported (null: no plan). A `herdr-next plan` call is the report itself and is not counted. */
export function stepActivity(prev, input, planAt, now = Date.now()) {
  const a = { turnTools: 0, sincePlan: 0, planSeen: null, ...(prev ?? {}) };
  if ((planAt ?? null) !== a.planSeen) { a.planSeen = planAt ?? null; a.sincePlan = 0; }
  if (!isPlanReport(input)) { a.turnTools += 1; a.sincePlan += 1; }
  a.at = now;
  a.tool = String(input?.tool_name ?? "");
  a.text = activityOf(input);
  a.helper = Boolean(input?.agent_id || input?.agent_type); // a call made inside a sub-agent
  return a;
}

const stepsOf = (plan) => (plan?.rows ?? []).flatMap((r) => r.steps ?? []);
export const LAG = { remind: 12, warn: 6, stop: 15, noPlan: 10 };

/** A reminder for the agent before this tool call, or null. Every LAG.remind tool calls without a
 *  plan report; once in a turn of LAG.noPlan calls with no plan, or with a plan that says all is done. */
export function nudgeFor(act, plan) {
  if (!act || act.helper) return null;
  const steps = stepsOf(plan);
  const open = steps.some((s) => s.st !== "done");
  const how = "Run `herdr-next plan \"<the whole job>\"` with the whole plan on stdin (chain it onto your next shell command).";
  if (!steps.length) return act.turnTools === LAG.noPlan ? `Herdr Progress tab: ${act.turnTools} tool calls this turn and no plan reported, so the person sees nothing of this work. ${how}` : null;
  if (!open) return act.sincePlan === LAG.noPlan ? `Herdr Progress tab: your plan shows every step finished, but you have made ${act.sincePlan} tool calls since. Add the work you are doing now as steps. ${how}` : null;
  return act.sincePlan > 0 && act.sincePlan % LAG.remind === 0 ? `Herdr Progress tab: ${act.sincePlan} tool calls since your last plan report. If a step finished or the plan changed, report it now. ${how}` : null;
}

/** What is wrong with the plan at the end of a turn, or null. kind: the brief's kind this turn
 *  (null: no brief). hard: worth holding the agent back once; else a line under its brief is enough. */
export function planDebt(act, plan, kind = null) {
  const steps = stepsOf(plan);
  const turn = act?.turnTools ?? 0;
  const lag = act?.sincePlan ?? 0;
  if (!steps.length) return turn >= LAG.noPlan ? { why: "none", hard: true, text: `you made ${turn} tool calls this turn and reported no plan` } : null;
  const work = steps.find((s) => s.st === "work");
  // Stopping to ask or because it is blocked, a step may honestly stay in work.
  if (work && kind !== "answer" && kind !== "blocked" && kind !== "waiting") return { why: "work", hard: true, text: `it still shows "${work.title}" in work although you are stopping` };
  if (lag >= LAG.stop) return { why: "lag", hard: true, text: `you made ${lag} tool calls since you last reported it` };
  if (lag >= LAG.warn) return { why: "lag", hard: false, text: `you made ${lag} tool calls since you last reported it` };
  return null;
}

/** How to read a plan given what its session is doing: how far behind it is, and whether the step
 *  it calls "in work" can be shown as running. status: Herdr's word for the agent. */
export function planFreshness(plan, act, status, now = Date.now()) {
  const steps = stepsOf(plan);
  if (!steps.length) return { lag: 0, age: null, running: false, stale: false, note: null };
  const fresh = act && (act.planSeen ?? null) === (plan.at ?? null);
  const lag = fresh ? act.sincePlan ?? 0 : 0;
  const age = plan.at ? Math.max(0, now - plan.at) : null;
  const work = steps.some((s) => s.st === "work");
  const running = status === "working";
  const stale = lag >= LAG.warn || (work && !running && status !== "blocked");
  const ago = age == null ? "" : since(plan.at, now);
  const note = !stale ? null : lag >= LAG.warn ? `Plan last reported ${ago} ago, ${lag} tool calls since` : `Plan last reported ${ago} ago, before this session stopped`;
  return { lag, age, running, stale, note };
}

/** What is out of step for one session, as findings { code, text }. For `herdr-next audit`. */
export function auditSession({ status, rec, plan, act, now = Date.now() }) {
  const out = [];
  const steps = stepsOf(plan);
  const work = steps.find((s) => s.st === "work");
  const kind = rec?.agent?.kind ?? null;
  if (work && status !== "working" && status !== "blocked" && kind !== "answer" && kind !== "blocked") out.push({ code: "stale-step", text: `shows "${work.title}" in work, but the session is ${status || "not working"}` });
  const lag = act && (act.planSeen ?? null) === (plan?.at ?? null) ? act.sincePlan ?? 0 : 0;
  if (steps.length && lag >= LAG.remind) out.push({ code: "plan-lag", text: `plan is ${lag} tool calls behind` });
  if (status === "working" && (!act?.at || now - act.at > 10 * 60 * 1000)) out.push({ code: "no-live-signal", text: act?.at ? `working, last sign of life ${since(act.at, now)} ago` : "working, and the panel has no sign of what it is doing" });
  if (rec?.reply && !rec.agent && /\bProgress tab\b/.test(rec.reply.slice(0, 240)) && /\bplan\b/i.test(rec.reply.slice(0, 240))) out.push({ code: "plan-request-noise", text: "its card shows its reply to the panel's own plan request, not what it last told you" });
  return out;
}

/** How the panel's own request for a plan starts (main.js sends it, the hooks recognise it). */
export const PLAN_REQUEST = "Report your current plan for the Herdr Progress tab";

// ---- Closed sessions: Later keeps them with "Restart", Completed keeps them for good (the owner, 2026-12-13) ---------
// "Every "Later" I chose and close will be remembered in Later tab. When I move a session to Later - the session will
// be saved there for me to restart whenever I want to. SO if I close a session in Later to release memory in the RAM -
// the right side panel will remember it and ahve the card tehre with a button: Restart."
// "The Completed tab will hold all the memory, just as it is in the ledger. It's basically the time line of everythign
// created"
// A session on Later or Completed is copied while it runs (closedEntry); when its terminal goes from the agent list,
// the copy is kept in the shared value next-steps.closed: { [id]: entry }. id = its Claude session id, else
// "<terminal>@<closedAt>". Entries on Completed are never dropped by age.

export const CLOSED_STEPS = 40; // steps kept per closed session: what the card shows, not the whole transcript
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validSession = (s) => typeof s === "string" && SESSION_ID.test(s);

/** What is kept of a session on Later ("review") or Completed ("complete"), so its card can be drawn after it closed.
 *  plan: its plan or null (only titles and marks are kept, at most CLOSED_STEPS steps). at: when it was put aside or
 *  finished. */
export function closedEntry({ key, session = null, shelf, name, sentence = "", plan = null, space = null, spaceName = "", cwd = null, at = 0, later = false }) {
  let left = CLOSED_STEPS;
  const rows = [];
  for (const r of Array.isArray(plan?.rows) ? plan.rows : []) {
    if (left <= 0) break;
    const steps = (Array.isArray(r?.steps) ? r.steps : []).slice(0, left).map((s) => ({ title: clip(String(s?.title ?? ""), 80), st: ["done", "work", "todo", "stuck"].includes(s?.st) ? s.st : "todo" }));
    left -= steps.length;
    rows.push({ title: clip(String(r?.title ?? ""), 80), steps });
  }
  return {
    key, session: validSession(session) ? session : null, shelf: shelf === "complete" ? "complete" : "review", later: Boolean(later),
    name: clip(String(name ?? ""), 80) || "agent", sentence: clip(String(sentence ?? ""), 240),
    plan: rows.length ? { summary: clip(String(plan?.summary ?? ""), 240), rows } : null,
    space: space ?? null, spaceName: String(spaceName ?? ""), cwd: cwd ?? null, at: Number(at) || 0,
  };
}

/** The id an entry is kept under. */
export const closedId = (e, closedAt) => e.session ?? `${e.key}@${closedAt}`;

/** The sessions that closed since the last look. watched: Map terminalKey -> entry (live sessions on Later or
 *  Completed, as of the last look); aliveKeys: the terminal keys in the agent list now; seen: whether Herdr's lists
 *  look real (an empty agent list AND an empty terminal list is a view that is not there yet, not every session gone).
 *  Returns the entries of the sessions that are no longer in the list. */
export function closedSince(watched, aliveKeys, seen) {
  if (!seen) return [];
  const out = [];
  for (const [k, e] of watched) if (!aliveKeys.has(k)) out.push(e);
  return out;
}

/** The closed sessions as they go into the shared value: each closed entry under its id with closedAt; the same
 *  session closing again replaces its older entry. Returns the SAME object when nothing is added. */
export function addClosed(store, entries, now) {
  if (!entries.length) return store;
  const next = { ...store };
  for (const e of entries) next[closedId(e, now)] = { ...e, closedAt: now };
  return next;
}

/** Tidy-up of the closed store: a Later entry whose session runs again (liveSessions has its id: it was restarted,
 *  here or by hand) is done with; a Completed entry stays for good. Returns the SAME object when nothing changed. */
export function sweepClosed(store, liveSessions) {
  let next = store;
  for (const [id, e] of Object.entries(store ?? {})) {
    if (e?.shelf === "review" && e.session && liveSessions.has(e.session)) {
      if (next === store) next = { ...store };
      delete next[id];
    }
  }
  return next;
}

/** The closed cards of one tab, newest first: not the ones whose session runs again (the live card shows it), not a
 *  Later card restarted in the last RESTART_HIDE_MS (its new tab is still starting). */
export const RESTART_HIDE_MS = 3 * 60 * 1000;
export function closedOn(store, tab, liveSessions, now) {
  const out = [];
  for (const [id, e] of Object.entries(store ?? {})) {
    if (!e || e.shelf !== tab) continue;
    if (e.session && liveSessions.has(e.session)) continue;
    if (e.restarted && now - e.restarted < RESTART_HIDE_MS) continue;
    out.push({ id, e });
  }
  return out.sort((x, y) => (y.e.at || y.e.closedAt || 0) - (x.e.at || x.e.closedAt || 0));
}

/** What "Restart" runs in a new tab: the same `claude` his own new tabs start (his shell's wrapper), resuming the
 *  session when its id is known, else a fresh session in that folder. */
export const restartArgv = (session) => (validSession(session) ? ["claude", "--resume", session] : ["claude"]);

/** The heading of one day on the Completed timeline: "Today", "Yesterday", else "Fri 11 Dec" (with the year when it
 *  is not this year). */
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function dayLabel(ms, nowMs = Date.now()) {
  if (!Number.isFinite(ms) || ms <= 0) return "Earlier";
  const d = new Date(ms), n = new Date(nowMs);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === n.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}

// ---- a session that stopped in a terminal that stays open (the owner, 2026-12-28) ----------------------------------
// Claude Code ends with "Resume this session with:" and `claude --resume <id>`, and the shell's prompt comes back
// under it. Only a screen that ENDS like that counts: with something typed at the prompt, or anything run since,
// the panel must not paste a command there.
const RESUME_HEAD = "Resume this session with:";
const RESUME_TAIL = 8; // the lines at the end of the screen the heading has to be in
const RESUME_LINE = /^claude\s*--resume\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
// An empty shell prompt: ends in $ # % or >, and nothing is written after an earlier one of those ("]$ cat x >").
const emptyPrompt = (line) => /[$#%>]$/.test(line) && !/[$#%>]\s+\S/.test(line);
export const resumeCommand = (id) => `claude --resume ${id}`;
/** The session id when the screen ends in Claude's resume line and an empty prompt (or nothing), else null. */
export function resumeOnScreen(screenText) {
  const lines = String(screenText ?? "").split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const tail = lines.slice(-RESUME_TAIL);
  let head = tail.length - 1;
  while (head >= 0 && tail[head].trim() !== RESUME_HEAD) head--;
  if (head < 0) return null;
  const rest = tail.slice(head + 1);
  // The command on one line, or broken once by a narrow terminal.
  for (const used of [1, 2]) {
    if (rest.length < used) break;
    const m = RESUME_LINE.exec(rest.slice(0, used).join("").trim());
    if (!m) continue;
    const after = rest.slice(used).map((l) => l.trim()).filter(Boolean);
    return !after.length || (after.length === 1 && emptyPrompt(after[0])) ? m[1] : null;
  }
  return null;
}

// Resume also means "go on" (the owner, 2026-12-28: "I tried to resume the stopped sessions now, but it didn't work"): a
// resumed session sits at an empty prompt until it is told to. One wording for the panel's own follow-up and the button.
export const CARRY_ON = "This session was stopped (the machine closed it) and has just been resumed. If you were in the middle of something, check what your last step really completed, then carry on from there. If you were finished or were waiting for my answer, say in one line where things stand. When you stop for me, say in one or two short paragraphs where things stand and what you need from me, and give the choices or ask for my go in your herdr-next brief.";
export const CARRY_TIP = "Tells this session to check where it stopped and carry on";
/** A live session that stopped flat: idle or done, no plan, and nothing that waits for him. */
export function stoppedFlat({ status, need, planRows = 0, brief = null, pending = null, planReview = false } = {}) {
  if (status !== "idle" && status !== "done") return false;
  if (planRows || pending || planReview || need?.section === "working") return false;
  if (need?.section === "queue" && ["approve", "answer", "blocked"].includes(need.kind)) return false;
  return !brief?.questions?.length && !brief?.commands?.length;
}

// ---- his last prompts, and the way back to each in the terminal (the owner, 2026-12-29: "I want to see the three last ones
// as small cards and when I click one -> It jumps to that prompt in the chat") -------------------------------------
export const PROMPTS = { kept: 5, shown: 3, chars: 4000, preview: 260, sentences: 3 };
// Not his words: hooks, tags, Claude Code's own notes, and what the panel sends by itself.
const NOT_HIS = ["<", "Stop hook feedback", "This session is being continued", "[Request interrupted", "Caveat:", "Another Claude session sent a message", CARRY_ON.slice(0, 80)];
export function isRealPrompt(text) {
  const t = String(text ?? "").trimStart();
  return Boolean(t) && !NOT_HIS.some((x) => t.startsWith(x)) && !t.slice(0, 400).includes(PLAN_REQUEST)
    && !/^(?:Done: )?I ran .{0,1100}? from the Next steps panel/s.test(t);
}

/** The last real prompts in lines of a session's transcript (.jsonl), oldest first: [{ at, text }]. */
export function transcriptPrompts(lines, max = PROMPTS.kept) {
  const out = [];
  for (const line of lines) {
    if (!line.includes('"user"') && !line.includes('"queued_command"')) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (d.isSidechain || d.isMeta) continue;
    let content = null, origin = d.origin;
    if (d.type === "user") content = d.message?.content;
    else if (d.type === "attachment" && d.attachment?.type === "queued_command" && d.attachment.commandMode === "prompt" && !d.attachment.isMeta) { content = d.attachment.prompt; origin = d.attachment.origin; } // typed while it was working
    else continue;
    if (origin?.kind && origin.kind !== "human") continue;
    const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter((p) => p?.type === "text").map((p) => p.text).join("\n") : "";
    if (!isRealPrompt(text)) continue;
    out.push({ at: Date.parse(d.timestamp ?? d.attachment?.timestamp) || 0, text: text.trim().slice(0, PROMPTS.chars) });
  }
  return out.slice(-max);
}

/** A card's words: the first three sentences, at most 260 characters; "..." when anything is left out. */
export function promptPreview(text) {
  const all = squash(text);
  let end = all.length, count = 0;
  for (const m of all.matchAll(/[.!?]+(?=\s|$)/g)) {
    if (ABBREVIATION.test(all.slice(0, m.index + 1))) continue;
    if (++count === PROMPTS.sentences) { end = m.index + m[0].length; break; }
  }
  let out = all.slice(0, end);
  if (out.length > PROMPTS.preview) {
    const head = out.slice(0, PROMPTS.preview + 1);
    const space = head.lastIndexOf(" ");
    out = head.slice(0, space > 0 ? space : PROMPTS.preview);
  }
  const cut = out.length < all.length;
  return { text: cut ? `${out.replace(/[\s.!?,;:]+$/, "")}...` : out, cut };
}

/** The rows of `hc read --json` (or its plain text). */
export function readRows(stdout) {
  let text = String(stdout ?? "");
  try { const j = JSON.parse(text); if (typeof j?.text === "string") text = j.text; } catch {}
  return text.replace(/\n\[hc\] incomplete:[^\n]*\n?$/, "").replace(/\n$/, "").split("\n");
}

const PROMPT_ROW = /^❯[ \u00a0](.*)$/;
const INPUT_RULE = /^\s*[─╭╰]{10,}/;
// The input box has a rule above AND one below its text: that "❯" is the draft, not a sent prompt. (A rule only above
// is what a redraw can leave over a sent prompt, seen on a real terminal.)
const inInputBox = (rows, i) => {
  if (!(i > 0 && INPUT_RULE.test(rows[i - 1]))) return false;
  let k = i + 1;
  while (k < rows.length && (!rows[k].trim() || rows[k].startsWith("  ")) && !INPUT_RULE.test(rows[k])) k++;
  return k < rows.length && INPUT_RULE.test(rows[k]);
};
const bare = (s) => String(s ?? "").replace(/\s+/g, ""); // wrapping and line breaks do not count
/** The row where prompt `index` of `prompts` (oldest first) sits in `rows`, or -1. The same words twice are told
 *  apart by their order: the newest prompt is the lowest. */
export function promptRow(rows, prompts, index) {
  const found = [];
  for (let i = 0; i < rows.length; i++) {
    const m = PROMPT_ROW.exec(rows[i]);
    if (!m || inInputBox(rows, i)) continue;
    let joined = m[1];
    for (let k = i + 1; k < rows.length && k < i + 8 && /^ {2}\S/.test(rows[k]); k++) joined += rows[k];
    found.push({ i, first: bare(m[1]), joined: bare(joined) });
  }
  const matches = (row, want) => {
    if (want.length < 12) return row.first === want || row.joined === want;
    const n = Math.min(row.joined.length, want.length, 80);
    return n >= 12 && row.joined.slice(0, n) === want.slice(0, n);
  };
  let below = found.length - 1;
  for (let j = prompts.length - 1; j >= index && j >= 0; j--) {
    const want = bare(prompts[j]?.text);
    if (!want) continue;
    let k = below;
    while (k >= 0 && !matches(found[k], want)) k--;
    if (j === index) return k >= 0 ? found[k].i : -1;
    if (k >= 0) below = k - 1;
  }
  return -1;
}

/** Lines to scroll up from the bottom so that row `rowIndex` (0-based) is the second one visible. totalRows: all rows
 *  read; screenRows: the rows of the screen alone (hc leaves blank rows at the end out of both). */
export function scrollUp(totalRows, rowIndex, screenRows) {
  const history = Math.max(0, totalRows - screenRows);
  return Math.max(0, Math.min(history, history - rowIndex + 1));
}
