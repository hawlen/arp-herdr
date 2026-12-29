// node --test tests/next-steps/   (from the repo root)
// The screens below are what Claude Code 2.1.332 drew in a Herdr terminal on 2026-12-09 (hc read).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pickShown, activityOf, stepActivity, nudgeFor, planDebt, planFreshness, auditSession, rgb, mix, contrast, readable, schemeOf, paletteFor, CHIP_TINT, tableChoices, commandsOf, artifactLinksOf, parseBrief, parseReply, parseDialog, sameOption, classify, liveDialog, briefOf, askOf, composeAnswer, briefCounts, dialogKey, parsePlan, planStats, planCounts } from "../../home/mods/next-steps/logic.js";

// Whole screens saved from real terminals (hc read), 2026-12-09: a 200-column hidden terminal and
// a 57-column pane beside the panel.
const real = (name) => fs.readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), "utf8");

const RULE = "─".repeat(120);
const DASH = "╌".repeat(120);

const SINGLE = `● some earlier output
${RULE}
Planning: /home/user/.claude/plans/some-plan.md
${RULE}
 ☐ Colour

Which colour do you prefer?

❯ 1. Red
     warm
  2. Green
     calm
  3. Blue
     cool
  4. Type something.
${RULE}
  5. Chat about this

Enter to select · ↑/↓ to navigate · Esc to cancel
`;

const MULTI = `${RULE}
←  ☒ Size  ☐ Extras  ✔ Submit  →

Which extras?

❯ 1. [✔] Cheese
         melted
  2. [ ] Bacon
         crisp
  3. [✔] Onion
         raw
  4. [ ] Type something
     Submit
${RULE}
  5. Chat about this

Enter to select · Tab/Arrow keys to navigate · Esc to cancel
`;

const REVIEW = `${RULE}
←  ☒ Size  ☒ Extras  ✔ Submit  →

Review your answers

 ● Which size?
   → Large
 ● Which extras?
   → Cheese, Onion

❯ 1. Submit answers
  2. Cancel
`;

const PERMISSION = `● Creating empty file probe-one.txt in working directory
  ⎿  $ touch probe-one.txt
${RULE}
 Bash command
 Tip: auto mode handles these prompts for you — choose "switch to auto mode" below
 Create empty file probe-one.txt in working directory
${DASH}
 touch probe-one.txt
${DASH}
 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and always allow access to /tmp/scratch/dialog-test from
      this project
   3. Yes, and switch to auto mode · auto mode handles these prompts for you
   4. No

 Esc to cancel · Tab to amend
`;

const PROMPT = `● Green was picked.
✻ Cooked for 10s
${RULE}
❯ 
${RULE}
  DEMO SHELL | ready | Sonnet 5.5 | dialog-test
  ⏸ plan mode on (shift+tab to cycle)
`;

test("brief: points, a question with choices, replies", () => {
  const b = parseBrief("Pick how Space plans should work", [
    "- Filter bar is built: All / Session / Space",
    "- 12 of 12 tests pass; nothing is committed yet",
    "? Should Space mean one plan shared by every agent in the space?",
    "1. Shared plan | every agent in the space sees and edits one plan (recommended)",
    "2. Filter only | each agent keeps its own plan;",
    "   Space only filters the list",
    "> Show me both in the test window first",
  ].join("\n"));
  assert.equal(b.title, "Pick how Space plans should work");
  assert.deepEqual(b.summary, ["Filter bar is built: All / Session / Space", "12 of 12 tests pass; nothing is committed yet"]);
  assert.equal(b.questions.length, 1);
  assert.equal(b.questions[0].question, "Should Space mean one plan shared by every agent in the space?");
  assert.deepEqual(b.questions[0].options.map((o) => o.label), ["Shared plan", "Filter only"]);
  assert.equal(b.questions[0].options[0].recommended, true);
  assert.equal(b.questions[0].options[0].detail, "every agent in the space sees and edits one plan");
  assert.equal(b.questions[0].options[1].detail, "each agent keeps its own plan; Space only filters the list");
  assert.deepEqual(b.replies, ["Show me both in the test window first"]);
  assert.equal(briefCounts(b), "2 points, 1 question, 2 choices, 1 reply");
});

test("brief: no stdin is only the sentence; choices without a question still show", () => {
  assert.deepEqual(parseBrief("Done.", ""), { title: "Done.", summary: [], questions: [], replies: [], commands: [] });
  const b = parseBrief("Pick one", "1. A | first\n2. B");
  assert.equal(b.questions[0].question, "");
  assert.deepEqual(b.questions[0].options.map((o) => o.label), ["A", "B"]);
});

test("dialog: one question, numbered rows with descriptions", () => {
  const d = parseDialog(SINGLE);
  assert.equal(d.kind, "question");
  assert.equal(d.question, "Which colour do you prefer?");
  assert.deepEqual(d.options.map((o) => [o.n, o.label, o.detail]), [[1, "Red", "warm"], [2, "Green", "calm"], [3, "Blue", "cool"], [4, "Type something.", ""], [5, "Chat about this", ""]]);
  assert.equal(d.options[3].own, true);
  assert.equal(d.options[4].chat, true);
  assert.equal(d.multi, false);
  assert.deepEqual(d.tabs, [{ label: "Colour", state: "open" }]);
  assert.ok(sameOption(d, 2, "Green"));
  assert.ok(!sameOption(d, 2, "Blue"));
  assert.ok(!sameOption(d, 9, "Green"));
});

test("dialog: multi-select rows carry their ticks; tabs show what is answered", () => {
  const d = parseDialog(MULTI);
  assert.equal(d.kind, "question");
  assert.equal(d.multi, true);
  assert.equal(d.submitRow, true);
  assert.equal(d.question, "Which extras?");
  assert.deepEqual(d.options.slice(0, 3).map((o) => [o.label, o.checked, o.detail]), [["Cheese", true, "melted"], ["Bacon", false, "crisp"], ["Onion", true, "raw"]]);
  assert.deepEqual(d.tabs, [{ label: "Size", state: "answered" }, { label: "Extras", state: "open" }, { label: "Submit", state: "submit" }]);
});

test("dialog: the review step", () => {
  const d = parseDialog(REVIEW);
  assert.equal(d.kind, "review");
  assert.deepEqual(d.options.map((o) => o.label), ["Submit answers", "Cancel"]);
  assert.deepEqual(d.notes.map((n) => n.text), ["Which size?", "→ Large", "Which extras?", "→ Cheese, Onion"]);
});

test("dialog: a permission prompt, wrapped row joined, command kept as code", () => {
  const d = parseDialog(PERMISSION);
  assert.equal(d.kind, "permission");
  assert.equal(d.title, "Bash command");
  assert.equal(d.question, "Do you want to proceed?");
  assert.deepEqual(d.options.map((o) => o.n), [1, 2, 3, 4]);
  assert.equal(d.options[1].label, "Yes, and always allow access to /tmp/scratch/dialog-test from this project");
  assert.equal(d.options[3].label, "No");
  assert.equal(d.no, 4);
  assert.deepEqual(d.notes, [{ text: "Create empty file probe-one.txt in working directory", code: false }, { text: "touch probe-one.txt", code: true }]);
});

test("dialog: none at the prompt, and a quoted 'Esc to cancel' higher up is not one", () => {
  assert.equal(parseDialog(PROMPT), null);
  assert.equal(parseDialog(`❯ 1. Fake\n  2. Other\nEnter to select · Esc to cancel\n\nmore text\nmore\nmore\nmore\nmore\n${PROMPT}`), null);
  assert.equal(parseDialog(""), null);
  assert.notEqual(dialogKey(parseDialog(SINGLE)), dialogKey(parseDialog(MULTI)));
});

// After "3" on the own-text row (measured): that row is selected and the foot offers the editor.
const TYPING = SINGLE.replace("❯ 1. Red", "  1. Red").replace("  4. Type something.", "❯ 4. Type something.").replace("↑/↓ to navigate · Esc", "↑/↓ to navigate · ctrl+g to edit in nano · Esc");
// The person typed their own answer into that row: its label is their text now.
const TYPED = TYPING.replace("❯ 4. Type something.", "❯ 4. Black and Orange").replace(" · ctrl+g to edit in nano", "");
// A narrow pane wraps the foot.
const WRAPPED = SINGLE.replace("Enter to select · ↑/↓ to navigate · Esc to cancel", "Enter to select · ↑/↓ to navigate · Esc to\ncancel");

test("dialog: digits are only safe while no own-text row is active", () => {
  assert.equal(parseDialog(SINGLE).typing, false);
  assert.equal(parseDialog(MULTI).typing, false);
  assert.equal(parseDialog(REVIEW).typing, false);
  assert.equal(parseDialog(PERMISSION).typing, false);
  assert.equal(parseDialog(TYPING).typing, true);
  assert.equal(parseDialog(TYPED).typing, true);
  assert.equal(parseDialog(TYPED).kind, "question");
  assert.notEqual(dialogKey(parseDialog(SINGLE)), dialogKey(parseDialog(TYPING)));
});

test("dialog: a wrapped foot is still the foot", () => {
  const d = parseDialog(WRAPPED);
  assert.equal(d.kind, "question");
  assert.deepEqual(d.options.map((o) => o.label), ["Red", "Green", "Blue", "Type something.", "Chat about this"]);
  assert.equal(d.typing, false);
});

test("real screens: every step of a two-question prompt, and a narrow permission prompt", () => {
  const q1 = parseDialog(real("question-1"));
  assert.equal(q1.kind, "question");
  assert.equal(q1.question, "Which size?");
  assert.deepEqual(q1.options.map((o) => [o.n, o.label, o.detail]), [[1, "Small", "fits"], [2, "Large", "roomy"], [3, "Type something.", ""], [4, "Chat about this", ""]]);
  assert.deepEqual(q1.tabs.map((t) => t.state), ["open", "open", "submit"]);
  const q2 = parseDialog(real("question-2-multi"));
  assert.equal(q2.multi, true);
  assert.deepEqual(q2.options.slice(0, 3).map((o) => [o.label, o.checked]), [["Cheese", false], ["Bacon", false], ["Onion", false]]);
  assert.deepEqual(q2.tabs.map((t) => t.state), ["answered", "open", "submit"]);
  const ticked = parseDialog(real("question-2-ticked"));
  assert.deepEqual(ticked.options.slice(0, 3).map((o) => o.checked), [false, true, false]);
  // The last step has no "Esc to cancel" line at all: it must still be read, or the person
  // cannot give the final click from the panel.
  const review = parseDialog(real("review"));
  assert.equal(review.kind, "review");
  assert.deepEqual(review.options.map((o) => [o.n, o.label]), [[1, "Submit answers"], [2, "Cancel"]]);
  assert.deepEqual(review.notes.map((n) => n.text), ["Which size?", "→ Large", "Which extras?", "→ Bacon"]);
  assert.equal(review.typing, false);
  assert.ok(sameOption(review, 1, "Submit answers"));
  const perm = parseDialog(real("permission-narrow"));
  assert.equal(perm.kind, "permission");
  assert.equal(perm.question, "Do you want to proceed?");
  assert.deepEqual(perm.options.map((o) => o.n), [1, 2, 3, 4]);
  assert.equal(perm.options[0].label, "Yes");
  assert.equal(perm.options[3].label, "No");
  assert.equal(perm.no, 4);
  assert.ok(perm.notes.some((n) => n.code && n.text === "touch probe-two.txt"));
});

test("a numbered list at the end of an ordinary screen is not a review step", () => {
  assert.equal(parseDialog("Here is the plan:\n1. Build it\n2. Test it\n"), null);
  assert.equal(parseDialog("Review your answers\n\nsome text\n\n❯ \n"), null);
});

test("askOf: one line that says what the agent asks", () => {
  assert.equal(askOf(null, null, { kind: "approve", why: "Bash: touch x" }), "Allow Bash: touch x?");
  assert.equal(askOf({ pending: { type: "question", questions: [{ question: "Which size?" }] } }, null, { kind: "answer", why: "x" }), "Which size?");
  assert.equal(askOf({ agent: { title: "Pick a format", summary: [], questions: [{ question: "ISO or local dates?", options: [] }], replies: [] } }, null, { kind: "answer" }), "ISO or local dates?");
  assert.equal(askOf({ agent: { title: "Pick a format", summary: ["x"], questions: [], replies: [] } }, null, { kind: "answer" }), "Pick a format");
  assert.equal(askOf(null, { text: "Say go to merge" }, { kind: "answer", why: "Say go to merge" }), "Say go to merge");
  assert.equal(askOf(null, null, { kind: "answer", why: "Which colour do you prefer? (Red · Green · Blue)" }), "Which colour do you prefer?");
  assert.equal(askOf(null, null, null), "");
});

test("classify: Herdr's live report wins; then what the agent declared", () => {
  assert.equal(liveDialog("blocked", { kind: "permission", msg: "approve Bash: touch x" }), "permission");
  assert.equal(liveDialog("blocked", { msg: "Claude needs your permission to use Bash" }), "permission");
  assert.equal(liveDialog("blocked", { kind: "question", msg: "answer: Which colour? (Red · Green)" }), "question");
  assert.equal(liveDialog("idle", { kind: "question" }), null);
  assert.deepEqual(classify("blocked", { kind: "permission", msg: "approve Bash: touch x" }, null, 5), { section: "queue", kind: "approve", why: "Bash: touch x", since: 5 });
  assert.equal(classify("blocked", { kind: "question", msg: "answer: Which colour? (Red · Green)" }, null).why, "Which colour? (Red · Green)");
  assert.equal(classify("working", { msg: "x" }, { kind: "answer", text: "old", at: 1, source: "agent" }).section, "working");
  assert.equal(classify("working", null, { kind: "review", text: "Plan waits", at: 1, source: "plan-review" }).kind, "review");
  assert.deepEqual(classify("idle", null, { kind: "answer", text: "Say go", at: 7, source: "agent" }), { section: "queue", kind: "answer", why: "Say go", since: 7 });
  assert.equal(classify("idle", null, { kind: "done", text: "ok", at: 7 }).section, "quiet");
  assert.equal(classify("done", null, { kind: "done", text: "ok", at: 7 }).section, "queue");
  assert.equal(classify("idle", null, { kind: "waiting", text: "CI", at: 7 }).section, "working");
  assert.equal(classify("done", null, null).kind, "review");
  assert.equal(classify("idle", null, null).section, "quiet");
});

test("reply guess: verdict, points, the question and its choices", () => {
  const r = parseReply([
    "The filter bar is built and 12 of 12 tests pass. Nothing is committed yet.",
    "",
    "- Plan tab now has All / Session / Space",
    "- Saved plans survive a restart",
    "",
    "Which meaning should Space have?",
    "",
    "1. **Shared plan**: one plan per space, every agent sees it",
    "2. **Filter only**: plans stay per agent",
  ].join("\n"));
  assert.equal(r.title, "The filter bar is built and 12 of 12 tests pass.");
  assert.deepEqual(r.summary, ["Plan tab now has All / Session / Space", "Saved plans survive a restart"]);
  assert.equal(r.questions.length, 1);
  assert.equal(r.questions[0].question, "Which meaning should Space have?");
  assert.deepEqual(r.questions[0].options.map((o) => [o.label, o.detail]), [["Shared plan", "one plan per space, every agent sees it"], ["Filter only", "plans stay per agent"]]);
  assert.deepEqual(r.replies, []);
});

test("reply guess: a yes/no ask gets yes and no; 'say go' gets Go; a plain report gets nothing", () => {
  assert.deepEqual(parseReply("Five fixes are checked on the branch.\n\nShould I put them on main now?").replies, ["Yes, go ahead", "No, hold off"]);
  assert.deepEqual(parseReply("Five UI fixes are checked and wait on a branch; say go to put them on the running main.").replies, ["Go"]);
  const done = parseReply("SSH lock verified. sshd only accepts the laptop. Auto-undo removed.");
  assert.deepEqual(done.replies, []);
  assert.deepEqual(done.questions, []);
  assert.equal(done.title, "SSH lock verified.");
  assert.deepEqual(done.summary, ["sshd only accepts the laptop.", "Auto-undo removed."]);
  assert.deepEqual(parseReply(""), { title: "", summary: [], questions: [], replies: [] });
});

test("reply guess: code blocks and tables are left out", () => {
  const r = parseReply("Built it.\n\n```sh\n- not a point\n1. not a choice\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nDo you want the key bound too?");
  assert.deepEqual(r.summary, []);
  assert.equal(r.questions[0].question, "Do you want the key bound too?");
  assert.deepEqual(r.questions[0].options, []);
});

test("briefOf: the agent's own brief first, then a model's, then the guess", () => {
  const parsed = { title: "P", summary: ["p1"], questions: [], replies: [] };
  const model = { title: "", summary: ["m1"], questions: [], replies: ["ok"] };
  const agent = { kind: "answer", title: "A", summary: ["a1"], questions: [], replies: [] };
  assert.equal(briefOf({ parsed }, null).source, "parsed");
  assert.equal(briefOf({ parsed, model }, null).source, "model");
  assert.deepEqual(briefOf({ parsed, model }, { text: "declared" }).title, "declared");
  const b = briefOf({ parsed, model, agent }, { text: "declared" });
  assert.equal(b.source, "agent");
  assert.equal(b.title, "A");
  assert.deepEqual(b.summary, ["a1"]);
  // An agent that only gave its sentence: the title is its, the detail is the guess.
  const bare = briefOf({ parsed, agent: { kind: "done", title: "Sentence", summary: [], questions: [], replies: [] } }, null);
  assert.equal(bare.title, "Sentence");
  assert.deepEqual(bare.summary, ["p1"]);
  assert.deepEqual(briefOf(null, null), { source: null, title: "", summary: [], questions: [], replies: [], commands: [], artifacts: [] });
});

test("composeAnswer: one choice is just its label; several questions name each one", () => {
  const qs = [{ question: "Size?", options: [] }, { question: "Extras?", options: [] }];
  assert.equal(composeAnswer([qs[0]], { 0: "Large" }), "Large");
  assert.equal(composeAnswer(qs, { 0: "Large", 1: "Cheese" }), "Size? Large\nExtras? Cheese");
  assert.equal(composeAnswer(qs, { 1: "Cheese" }), "Extras? Cheese");
});

const PLAN = [
  "# CSV export",
  "[x] Read how reports load | Found the query and table the page uses",
  "[x] Add the Export button",
  "[~] Handle large months | Testing 50,000 rows",
  "    to keep it fast",
  "[ ] Tests",
  "# Fix the date picker on phones (queued)",
  "[ ] Reproduce on a small screen",
  "[ ] Make the calendar fit",
].join("\n");

test("plan: rows of steps with their states and sentences", () => {
  const p = parsePlan("Adding a CSV export to the Reports page", PLAN, null, 1000);
  assert.equal(p.summary, "Adding a CSV export to the Reports page");
  assert.equal(p.created, 1000);
  assert.deepEqual(p.rows.map((r) => r.title), ["CSV export", "Fix the date picker on phones"]);
  assert.deepEqual(p.rows[0].steps.map((s) => [s.title, s.st]), [["Read how reports load", "done"], ["Add the Export button", "done"], ["Handle large months", "work"], ["Tests", "todo"]]);
  assert.equal(p.rows[0].steps[0].why, "Found the query and table the page uses");
  assert.equal(p.rows[0].steps[2].why, "Testing 50,000 rows to keep it fast");
  assert.equal(p.rows[0].steps[1].why, "");
  assert.ok(p.rows[0].steps.every((s) => s.added === null && s.since === 1000));
  assert.equal(p.rows[0].steps[0].doneAt, 1000);
  assert.equal(p.rows[0].steps[2].doneAt, null);
  assert.equal(planCounts(p), "6 steps in 2 rows, 2 done");
});

test("plan: counts, the step in work, and which rows wait their turn", () => {
  const st = planStats(parsePlan("x", PLAN, null, 1000));
  assert.deepEqual([st.total, st.done, st.stuck, st.now, st.nowState], [6, 2, 0, "Handle large months", "work"]);
  assert.deepEqual(st.rows, [{ queued: false, done: 2, total: 4 }, { queued: true, done: 0, total: 2 }]);
  // A first row that has not started is not "queued": nothing is ahead of it.
  assert.equal(planStats(parsePlan("x", "# A\n[ ] one\n# B\n[ ] two")).rows[0].queued, false);
  assert.equal(planStats(parsePlan("x", "# A\n[ ] one\n# B\n[ ] two")).rows[1].queued, true);
  // A finished first row does not hold the second back.
  assert.equal(planStats(parsePlan("x", "# A\n[x] one\n# B\n[ ] two")).rows[1].queued, false);
  const stuck = planStats(parsePlan("x", "[x] a\n[!] b | no access to the server\n[ ] c"));
  assert.deepEqual([stuck.stuck, stuck.now, stuck.nowState], [1, "b", "stuck"]);
  assert.deepEqual(planStats(null), { total: 0, done: 0, stuck: 0, now: "", nowState: null, rows: [] });
});

test("plan: a step that was not there before is marked as added; known steps keep their times", () => {
  const first = parsePlan("x", PLAN, null, 1000);
  const second = parsePlan("x", PLAN.replace("[ ] Tests", "[ ] Tests\n[ ] Add a refunds column").replace("[~] Handle large months", "[x] Handle large months") + "\n# Release notes\n[ ] Draft", first, 5000);
  const flat = second.rows.flatMap((r) => r.steps);
  const by = (title) => flat.find((s) => s.title === title);
  assert.equal(by("Add a refunds column").added, 5000);
  assert.equal(by("Draft").added, 5000);
  assert.equal(by("Tests").added, null);
  assert.equal(by("Tests").since, 1000);
  assert.equal(by("Read how reports load").doneAt, 1000);
  assert.equal(by("Handle large months").doneAt, 5000);
  assert.equal(second.created, 1000);
  assert.equal(second.rows.length, 3);
});

test("plan: steps without a row, list marks, empty rows and junk", () => {
  const p = parsePlan("Tidy up", "- [x] one\n* [ ] two\nnot a step\n# Empty row\n# Real\n[!] three");
  assert.deepEqual(p.rows.map((r) => [r.title, r.steps.map((s) => s.st)]), [["", ["done", "todo"]], ["Real", ["stuck"]]]);
  assert.deepEqual(parsePlan("Nothing", "").rows, []);
});

// ---- 2026-12-09: every question shows its choices; commands and artifact links on the cards ----
const SIX = "Design 5 is installed.\n\n| # | Design |\n|---|---|\n| 1 | Thin cream A |\n| 2 | Golden A |\n| 3 | Large character |\n| 4 | Plain square |\n| 5 | Golden A square |\n| 6 | Holding a golden gem |\n\nTell me another number to switch.";

test("table choices: a table that counts its rows is a list of choices, a data table is not", () => {
  assert.deepEqual(tableChoices(SIX).map((o) => o.label), ["1. Thin cream A", "2. Golden A", "3. Large character", "4. Plain square", "5. Golden A square", "6. Holding a golden gem"]);
  assert.deepEqual(tableChoices("| a | b |\n|---|---|\n| 1 | 2 |"), []);
  assert.deepEqual(tableChoices("| 3 | x |\n| 7 | y |"), []);
  const r = parseReply(SIX);
  assert.equal(r.questions[0].question, "Which one?");
  assert.equal(r.questions[0].options.length, 6);
});

test("briefOf: a question without choices takes them from the message", () => {
  const asks = briefOf({ reply: SIX, agent: { title: "t", summary: [], questions: [{ question: "Which icon design?", options: [] }], replies: [] } }, null);
  assert.equal(asks.questions[0].question, "Which icon design?");
  assert.equal(asks.questions[0].options.length, 6);
  const silent = briefOf({ reply: SIX, agent: { title: "Installed", summary: ["x"], questions: [], replies: ["Keep 5"] } }, null);
  assert.equal(silent.questions[0].options[5].label, "6. Holding a golden gem");
  // The agent's own choices are never replaced.
  const own = briefOf({ reply: SIX, agent: { title: "t", summary: [], questions: [{ question: "Q?", options: [{ label: "Yes", detail: "", recommended: false }] }], replies: [] } }, null);
  assert.deepEqual(own.questions[0].options.map((o) => o.label), ["Yes"]);
});

test("commands and artifact links are read from a brief and from a message", () => {
  assert.deepEqual(parseBrief("x", "- p\n$ sudo true").commands, ["sudo true"]);
  assert.deepEqual(commandsOf("Run:\n\n```\nsudo nixos-rebuild switch\n```\n\n```js\nconst a = 1\n```"), ["sudo nixos-rebuild switch"]);
  assert.deepEqual(artifactLinksOf("see https://claude.ai/artifact/abc123 and https://claude.ai/code/artifact/0f-1a."), ["https://claude.ai/artifact/abc123", "https://claude.ai/code/artifact/0f-1a"]);
});

// ---- colours: the panel in the terminal's Agent colours ----
// The four schemes as ~/.local/bin/herdr-agent-colors holds them, and the app theme's (graphite) colours.
const SCHEMES = {
  "red-honey": { label: "Red Honey", bg: "#150409", fg: "#f3c07c", accent: "#e8834f", mid: "#f6cd8f", dim: "#9c5f48" },
  ember: { label: "Ember", bg: "#1a0605", fg: "#ffb070", accent: "#ff8c42", mid: "#ffb070", dim: "#b0643c" },
  green: { label: "Matrix green", bg: "#001200", fg: "#2bff55", accent: "#39ff6a", mid: "#41ff41", dim: "#3c8c3c" },
  daylight: { label: "Daylight", bg: "#fbf7f1", fg: "#050c1f", accent: "#072a80", mid: "#071541", dim: "#2a3654" },
};
const GRAPHITE = { background: "#17191d", surface: "#17191d", hover: "#ffffff0e", foreground: "#eeeeef", muted: "#98999b", dim: "#696a6d", accent: "#96b2d7", working: "#e5c07b", blocked: "#f0705f", done: "#76a8ff", ansi1: "#dc8c95", ansi2: "#a6bd91", ansi3: "#d8be87", ansi4: "#96b2d7" };
const PALETTES = { home: "/h", default: "red-honey", schemes: SCHEMES, tabs: { t1: "daylight", t2: "gone" } };

test("colour maths: hex, mix, contrast", () => {
  assert.deepEqual(rgb("#ffffff0e"), [255, 255, 255]);
  assert.equal(rgb("border"), null);
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(mix("#102030", "nonsense", 0.5), "#102030");
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
  assert.equal(contrast("#150409", "#150409"), 1);
  // Already readable: unchanged. Not readable: moved toward the ink until it is.
  assert.equal(readable("#f3c07c", "#150409", "#ffffff"), "#f3c07c");
  const lifted = readable("#3a1010", "#150409", "#f3c07c");
  assert.ok(contrast(lifted, "#150409") >= 4.5 && lifted !== "#3a1010");
});

test("a session's scheme: its tab's own choice, else this window's default, else the script's", () => {
  assert.equal(schemeOf(PALETTES, "t1").name, "daylight");
  assert.equal(schemeOf(PALETTES, "t1", "green").name, "daylight");
  assert.equal(schemeOf(PALETTES, "other", "green").name, "green");
  assert.equal(schemeOf(PALETTES, "other").name, "red-honey");
  // A choice that names no scheme (an old file) falls through to the default.
  assert.equal(schemeOf(PALETTES, "t2").name, "red-honey");
  assert.equal(schemeOf(PALETTES, "other", "nope").name, "red-honey");
  assert.equal(schemeOf(PALETTES, "t1").bg, "#fbf7f1");
  assert.equal(schemeOf(null, "t1"), null);
  assert.equal(schemeOf({ schemes: {} }, "t1"), null);
  assert.equal(schemeOf({ default: "x", schemes: { x: { bg: "red", fg: "#ffffff" } } }, "t1"), null);
});

test("the panel's colours from a scheme: the terminal's ground and text, everything readable", () => {
  const TEXT = ["foreground", "muted", "dim", "accent", "working", "done", "blocked", "ansi1", "ansi2", "ansi3"];
  const GROUNDS = ["panel", "background", "surface", "raised", "hover", "selected"];
  const CHIPS = ["accent", "working", "done", "blocked", "ansi3"];
  for (const [name, s] of Object.entries(SCHEMES)) {
    const t = paletteFor({ name, ...s }, GRAPHITE);
    assert.equal(t.panel, s.bg, name);
    assert.equal(t.background, s.bg, name);
    assert.equal(t.foreground, s.fg, name);
    assert.equal(t.solid, s.accent, name);
    assert.equal(t.scheme, name);
    assert.equal(t.ansi4, GRAPHITE.ansi4, "colours the panel does not set stay the theme's");
    for (const k of [...TEXT, ...GROUNDS, "border", "input", "solid", "solid_foreground", "accent_foreground"]) assert.match(t[k], /^#[0-9a-f]{6}$/, `${name} ${k}`);
    for (const k of TEXT) for (const g of GROUNDS) assert.ok(contrast(t[k], t[g]) >= 4.5, `${name}: ${k} ${t[k]} on ${g} ${t[g]} is ${contrast(t[k], t[g]).toFixed(2)}`);
    // A chip is its colour at CHIP_TINT over a card, with the text in the same colour.
    for (const k of CHIPS) for (const g of ["surface", "raised", "selected"]) {
      const chip = mix(t[g], t[k], CHIP_TINT);
      assert.ok(contrast(t[k], chip) >= 4.5, `${name}: ${k} chip on ${g} is ${contrast(t[k], chip).toFixed(2)}`);
    }
    assert.ok(contrast(t.solid_foreground, t.solid) >= 4.5, `${name}: button text`);
    assert.ok(contrast(t.accent_foreground, t.accent) >= 4.5, `${name}: tick box`);
    // Three steps of text: normal, quieter, quietest.
    const c = (k) => contrast(t[k], t.panel);
    assert.ok(c("foreground") > c("muted") && c("muted") > c("dim"), `${name}: text steps ${c("foreground").toFixed(1)} ${c("muted").toFixed(1)} ${c("dim").toFixed(1)}`);
    // Cards and lines stand off the ground, and a warning stays red whatever the scheme's own colour.
    assert.ok(contrast(t.surface, t.panel) > 1.03 && contrast(t.border, t.panel) > 1.15, `${name}: card and border`);
    for (const k of ["blocked", "ansi1"]) { const [r, g, b] = rgb(t[k]); assert.ok(r > g && r > b, `${name}: ${k} ${t[k]} is not red`); }
  }
  // The scheme's own colours where they already read: Red Honey's orange is the working colour.
  const honey = paletteFor(SCHEMES["red-honey"], GRAPHITE);
  assert.equal(honey.done, "#f6cd8f");
  assert.equal(honey.ansi3, GRAPHITE.ansi3);
  // A scheme with only a ground and a text colour still gives a whole palette.
  const bare = paletteFor({ bg: "#000000", fg: "#ffffff" });
  assert.equal(bare.accent, "#ffffff");
  assert.equal(bare.solid_foreground, "#000000");
});

// ---- keeping in step with the sessions ----
const AG = (address, space, tab, status = "idle", extra = {}) => ({ address, space, tab, status, seq: 0, focused: false, ...extra });

test("which session the panel is about: never one of another space", () => {
  const list = [AG("t1", "spA", "tbA1", "working"), AG("t2", "spB", "tbB1", "idle", { seq: 5 }), AG("t3", "spB", "tbB2", "done", { seq: 2 })];
  // The focused pane is that agent.
  assert.equal(pickShown(list, { terminal: "t2", tab: "tbB1", space: "spB", agent: "t2" }).address, "t2");
  // A shell pane beside an agent in the same tab: that agent.
  assert.equal(pickShown(list, { terminal: "t9", tab: "tbB1", space: "spB", agent: "t1" }).address, "t2");
  // A tab without an agent (bash, the Map): an agent of the same space, the one that needs you first.
  // Herdr's own fallback there is the first agent anywhere (t1, in another space): the bug seen 2026-12-10.
  assert.equal(pickShown(list, { terminal: "t9", tab: "tbB9", space: "spB", agent: "t1" }).address, "t3");
  // A space without agents: nobody, not somebody from elsewhere.
  assert.equal(pickShown(list, { terminal: "t9", tab: "tbC1", space: "spC", agent: "t1" }), null);
  assert.equal(pickShown([], { terminal: "t9", tab: "x", space: "y" }), null);
  assert.equal(pickShown(list, null), null);
});

test("a tool call in a few words", () => {
  const act = (tool_name, tool_input) => activityOf({ tool_name, tool_input });
  assert.equal(act("Bash", { command: "npm test", description: "Run the tests" }), "Run the tests");
  assert.equal(act("Bash", { command: "git   status --short\n-- home" }), "Running git status --short -- home");
  assert.equal(act("Edit", { file_path: "/a/b/main.js" }), "Editing main.js");
  assert.equal(act("Read", { file_path: "/a/b/notes.md" }), "Reading notes.md");
  assert.equal(act("Agent", { description: "Audit the server" }), "Helper: Audit the server");
  assert.equal(act("WebFetch", { url: "https://herdr.dev/mods/x" }), "Reading herdr.dev");
  assert.equal(act("mcp__serena__find_symbol", {}), "serena: find symbol");
  assert.equal(act("", {}), "Working");
  assert.ok(act("Bash", { description: "x".repeat(300) }).length <= 91);
});

test("tool calls are counted since the last plan report; reminders come when the plan falls behind", () => {
  const call = (prev, planAt, extra = {}) => stepActivity(prev, { tool_name: "Read", tool_input: { file_path: "/x/a.js" }, ...extra }, planAt, 1000);
  let a = null;
  for (let i = 0; i < 3; i++) a = call(a, null);
  assert.deepEqual([a.turnTools, a.sincePlan, a.text, a.helper], [3, 3, "Reading a.js", false]);
  // The plan was reported (its time changed): the count starts again. The report itself is not counted.
  a = stepActivity(a, { tool_name: "Bash", tool_input: { command: "herdr-next plan \"x\" <<'EOF'\n[ ] a\nEOF" } }, 500, 1000);
  assert.deepEqual([a.turnTools, a.sincePlan, a.planSeen], [3, 0, 500]);
  a = call(a, 500);
  assert.equal(a.sincePlan, 1);
  assert.equal(call(a, 500, { agent_id: "sub1" }).helper, true);

  const open = { at: 500, rows: [{ steps: [{ title: "A", st: "done" }, { title: "B", st: "work" }] }] };
  const finished = { at: 500, rows: [{ steps: [{ title: "A", st: "done" }] }] };
  assert.equal(nudgeFor({ turnTools: 30, sincePlan: 11 }, open), null);
  assert.match(nudgeFor({ turnTools: 30, sincePlan: 12 }, open), /12 tool calls since your last plan report/);
  assert.match(nudgeFor({ turnTools: 30, sincePlan: 24 }, open), /24 tool calls/);
  assert.equal(nudgeFor({ turnTools: 30, sincePlan: 12, helper: true }, open), null, "a helper is never reminded");
  assert.equal(nudgeFor({ turnTools: 9, sincePlan: 9 }, null), null);
  assert.match(nudgeFor({ turnTools: 10, sincePlan: 10 }, null), /no plan reported/);
  assert.equal(nudgeFor({ turnTools: 11, sincePlan: 11 }, null), null, "once, not at every call");
  assert.match(nudgeFor({ turnTools: 40, sincePlan: 10 }, finished), /every step finished/);
});

test("a plan that is out of date at the end of a turn", () => {
  const plan = (...sts) => ({ at: 500, rows: [{ steps: sts.map((st, i) => ({ title: `Step ${i + 1}`, st })) }] });
  // Stopping with a step still "in work": wrong after review or done, honest when it stops to ask.
  assert.equal(planDebt({ turnTools: 3, sincePlan: 1 }, plan("done", "work"), "review").why, "work");
  assert.equal(planDebt({ turnTools: 3, sincePlan: 1 }, plan("done", "work"), null).hard, true);
  assert.equal(planDebt({ turnTools: 3, sincePlan: 1 }, plan("done", "work"), "answer"), null);
  // Behind by tool calls: a line under the brief from 6, held back from 15.
  assert.equal(planDebt({ turnTools: 9, sincePlan: 5 }, plan("done", "todo"), "review"), null);
  assert.equal(planDebt({ turnTools: 9, sincePlan: 6 }, plan("done", "todo"), "review").hard, false);
  assert.equal(planDebt({ turnTools: 20, sincePlan: 15 }, plan("done", "todo"), "answer").hard, true);
  // No plan at all: only after real work.
  assert.equal(planDebt({ turnTools: 4, sincePlan: 4 }, null, "done"), null);
  assert.equal(planDebt({ turnTools: 10, sincePlan: 10 }, null, "done").why, "none");
  assert.equal(planDebt(null, plan("done"), "done"), null);
});

test("the panel says how old a plan is, and draws a step as running only while its session works", () => {
  const now = 10_000_000;
  const plan = { at: now - 42 * 60 * 1000, rows: [{ steps: [{ title: "A", st: "done" }, { title: "B", st: "work" }] }] };
  const working = planFreshness(plan, { planSeen: plan.at, sincePlan: 2 }, "working", now);
  assert.deepEqual([working.running, working.stale, working.note], [true, false, null]);
  const behind = planFreshness(plan, { planSeen: plan.at, sincePlan: 45 }, "working", now);
  assert.equal(behind.note, "Plan last reported 42 m ago, 45 tool calls since");
  // A session on 2026-12-10: finished its turn with a step still in work.
  const stopped = planFreshness(plan, { planSeen: plan.at, sincePlan: 0 }, "done", now);
  assert.deepEqual([stopped.running, stopped.stale], [false, true]);
  assert.match(stopped.note, /before this session stopped/);
  // Counters kept for an older plan say nothing about this one.
  assert.equal(planFreshness(plan, { planSeen: 1, sincePlan: 99 }, "working", now).lag, 0);
  assert.equal(planFreshness(null, null, "working", now).stale, false);
});

test("audit: what is out of step for a session", () => {
  const now = 10_000_000;
  const plan = { at: now - 1000, rows: [{ steps: [{ title: "Find what was lost", st: "work" }] }] };
  const codes = (x) => auditSession({ now, ...x }).map((f) => f.code);
  assert.deepEqual(codes({ status: "done", rec: { reply: "All done." }, plan, act: null }), ["stale-step"]);
  assert.deepEqual(codes({ status: "done", rec: { reply: "Which one?", agent: { kind: "answer" } }, plan, act: null }), [], "stopped to ask: the step may stay in work");
  assert.deepEqual(codes({ status: "working", rec: null, plan, act: null }), ["no-live-signal"]);
  assert.deepEqual(codes({ status: "working", rec: null, plan, act: { at: now - 5000, planSeen: plan.at, sincePlan: 3 } }), []);
  assert.deepEqual(codes({ status: "working", rec: null, plan, act: { at: now - 5000, planSeen: plan.at, sincePlan: 14 } }), ["plan-lag"]);
  assert.deepEqual(codes({ status: "done", rec: { reply: "The Progress tab now has this session's plan: 9 steps in 3 rows." }, plan: null, act: null }), ["plan-request-noise"]);
  assert.deepEqual(codes({ status: "idle", rec: null, plan: null, act: null }), []);
});

test("own answers: typed text wins over a picked card, counts as answered, and is what gets sent", async () => {
  const { composeAnswer, answerOf, answeredCount } = await import("../../home/mods/next-steps/logic.js");
  const qs = [{ question: "Size?", options: [] }, { question: "Extras?", options: [] }, { question: "When?", options: [] }];
  assert.equal(answerOf(0, { 0: "Large" }, { 0: "  Medium, but wide " }), "Medium, but wide");
  assert.equal(answerOf(0, { 0: "Large" }, { 0: "   " }), "Large");
  assert.equal(answerOf(1, {}, {}), "");
  assert.equal(answeredCount(qs, { 0: "Large" }, { 1: "No olives" }), 2);
  assert.equal(composeAnswer(qs, { 0: "Large", 1: "Cheese" }, { 1: "Cheese, half only" }), "Size? Large\nExtras? Cheese, half only");
  assert.equal(composeAnswer([qs[0]], {}, { 0: "Medium" }), "Medium");
  assert.equal(composeAnswer(qs, { 0: "Large" }), "Size? Large", "without own answers it is as before");
});

test("a card that asks for a go, without choices, gets a Go button", async () => {
  const { asksGo } = await import("../../home/mods/next-steps/logic.js");
  const need = { section: "queue", kind: "answer" };
  const b = (title, o = {}) => ({ title, summary: [], questions: [], replies: [], ...o });
  assert.ok(asksGo(b("The hairline was still dim on your screens; that and five more things are fixed on a side branch and need your go"), need));
  assert.ok(asksGo(b("Ready to merge. Say go"), need));
  assert.ok(asksGo(b("Merge is prepared", { questions: [{ question: "Go ahead?", options: [] }] }), need));
  assert.ok(asksGo(b("Waiting for the go-ahead."), need));
  assert.ok(asksGo(b("Pushing needs a go from you"), need));
  assert.ok(!asksGo(b("Updated the Go compiler and the go module"), need));
  assert.ok(!asksGo(b("Where should the files go?"), need));
  assert.ok(!asksGo(b("Need your go", { questions: [{ question: "Which?", options: [{ label: "A" }] }] }), need), "cards already answer it");
  assert.ok(!asksGo(b("Need your go"), { section: "queue", kind: "done" }));
  assert.ok(!asksGo(b("Need your go"), { section: "working", kind: "answer" }));
});

test("a card opens at its top when where things stand and the ask both fit, else at the ask", async () => {
  const { opensAt } = await import("../../home/mods/next-steps/logic.js");
  assert.equal(opensAt(600, 200, 300, 33), "top", "533 of 600: both fit");
  assert.equal(opensAt(600, 200, 367, 33), "top", "exactly full still fits");
  assert.equal(opensAt(600, 200, 368, 33), "ask", "one over: the choices go on top");
  assert.equal(opensAt(285, 296, 98, 33), "ask", "a long list of points alone fills the panel");
  assert.equal(opensAt(285, 0, 900, 33), "top", "nothing above the ask: its top is the top");
  assert.equal(opensAt(0, 296, 98, 33), "top", "not measured yet");
  assert.equal(opensAt(285, 296, 0, 33), "top", "not measured yet");
  assert.equal(opensAt(NaN, "x", undefined), "top", "never throws on a bad number");
});
