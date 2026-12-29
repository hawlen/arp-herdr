// The work of install.sh and uninstall.sh. Everything it creates or changes is written down in
// <state>/installed.json, and uninstall goes by that record only.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOME = os.homedir();
const [mode, ...flags] = process.argv.slice(2);
const DRY = flags.includes("--dry-run"), YES = flags.includes("--yes"), NO_NPM = flags.includes("--no-npm");
const unknown = flags.filter((f) => !["--dry-run", "--yes", "--no-npm"].includes(f));
if (!["install", "uninstall"].includes(mode) || unknown.length) { console.error(`unknown argument: ${unknown.join(" ") || mode}`); process.exit(2); }
if (/["'$`\\\n]/.test(REPO)) { console.error(`Move this folder: its path must not contain quotes, $, backquotes or backslashes (${REPO}).`); process.exit(2); }

const BIN = path.join(HOME, ".local/bin");
const STATE_DIR = path.join(process.env.XDG_STATE_HOME || path.join(HOME, ".local/state"), "herdr-setup");
const STATE = path.join(STATE_DIR, "installed.json");
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, ".claude");
const SETTINGS = path.join(CLAUDE_DIR, "settings.json");
const APR_HOME = path.join(HOME, ".agent-plan-review");
const APR = path.join(REPO, "support/agent-plan-review");
const MARK = " # herdr-setup";
const RC_OPEN = "# >>> herdr-setup >>>", RC_CLOSE = "# <<< herdr-setup <<<";

const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const state = JSON.parse(read(STATE) ?? "null") ?? { repo: REPO, links: [], repoFiles: [], homeFiles: {}, edits: {}, npm: false };
if (state.repo !== REPO) { console.error(`This user is set up from another folder: ${state.repo}\nRun its uninstall.sh first.`); process.exit(1); }

const say = (verb, what) => console.log(`  ${DRY ? "would " : ""}${verb}  ${what}`);
const save = () => { if (DRY) return; fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n"); };

let lines = null;
async function ask(question) {
  if (DRY || YES) return true;
  lines ??= readline.createInterface({ input: process.stdin, terminal: false })[Symbol.asyncIterator]();
  process.stdout.write(`${question} [y/N] `);
  const { value } = await lines.next();
  return /^y(es)?$/i.test((value ?? "").trim());
}

/** Replace a file in one rename, through a link if it is one, keeping its permissions. */
function put(file, text) {
  let target = file;
  try { target = fs.realpathSync(file); } catch {}
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let perm = 0o644;
  try { perm = fs.statSync(target).mode & 0o777; } catch {}
  const tmp = `${target}.herdr-setup.tmp`;
  fs.writeFileSync(tmp, text, { mode: perm });
  fs.chmodSync(tmp, perm);
  fs.renameSync(tmp, target);
}

// ---------- a file of the user's that we add to (settings.json, shell start files) ----------
// The first change keeps a copy of the file. As long as nobody else has edited it since, uninstall
// puts that copy back byte for byte; else it takes out only our part.
function change(file, next) {
  const now = read(file);
  if (now === next) return say("keep ", `${file} (already as wanted)`);
  say("write", file);
  if (DRY) return;
  let e = state.edits[file];
  if (!e) {
    e = state.edits[file] = { existed: now !== null, backup: null, exact: true };
    if (now !== null) {
      e.backup = `${file}.herdr-setup-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      fs.writeFileSync(e.backup, now, { mode: fs.statSync(file).mode & 0o777 });
      say("backup", e.backup);
    }
  } else if (now === null || sha(now) !== e.sha) e.exact = false;
  put(file, next);
  e.sha = sha(next);
  save();
}
function restore(file, strip) {
  const e = state.edits[file];
  const now = read(file);
  if (now === null) { if (!DRY) delete state.edits[file]; return; }
  if (e.exact && sha(now) === e.sha) {
    if (!e.existed) { say("remove", `${file} (install created it)`); if (!DRY) fs.rmSync(file); }
    else if (read(e.backup) !== null) {
      say("restore", `${file} from ${e.backup}`);
      if (!DRY) { put(file, read(e.backup)); fs.rmSync(e.backup); }
    } else { say("edit ", `${file} (the backup is gone: taking out our part)`); if (!DRY) put(file, strip(now)); }
  } else {
    say("edit ", `${file} (changed since install: taking out our part only${e.backup ? `; the old copy stays at ${e.backup}` : ""})`);
    if (!DRY) put(file, strip(now));
  }
  if (!DRY) { delete state.edits[file]; save(); }
}

// ---------- Claude Code hooks ----------
function wanted(withPlan) {
  const env = `HERDR_APP_HOME="\${HERDR_APP_HOME:-${REPO}/home}"`;
  const status = (ev, before = "") => `${before}${env} node "${REPO}/support/herdr-kit/claude/hooks/herdr-status.mjs" hook ${ev}`;
  const next = (ev) => `${env} node "${REPO}/home/mods/next-steps/bin/herdr-next.mjs" hook ${ev}`;
  const story = (ev) => { const s = `${REPO}/home/mods/story/bin/herdr-story.mjs`; return `[ -f "${s}" ] && ${env} node "${s}" hook ${ev} 2>/dev/null || true`; };
  const plan = (sub) => `${env} "${REPO}/support/bin/agent-plan-review" ${sub}`;
  const list = [];
  const add = (event, matcher, command, timeout) => list.push({ event, matcher, hook: { type: "command", command: command + MARK, ...(timeout ? { timeout } : {}) } });
  const CHECK = "mcp__agent-plan-review__plan_review_check";
  add("PreToolUse", "AskUserQuestion", status("PreToolUse"), 10);
  add("PreToolUse", CHECK, status("PreToolUse"), 10);
  if (withPlan) { add("PreToolUse", "ExitPlanMode", plan("hook-exit-plan-mode"), 1800); add("PreToolUse", "EnterPlanMode", plan("enter-plan-mode")); }
  add("PreToolUse", "AskUserQuestion", next("PreToolUse"), 10);
  add("PreToolUse", undefined, next("Activity"), 10);
  add("PreToolUse", undefined, story("PreToolUse"), 5);
  add("SessionStart", undefined, status("SessionStart", "HERDR_STATUS_NO_CONTEXT=1 "), 10);
  add("SessionStart", undefined, next("SessionStart"), 10);
  add("SessionStart", undefined, story("SessionStart"), 5);
  add("PostToolUse", CHECK, status("PostToolUse"), 10);
  add("PostToolUse", "AskUserQuestion", next("PostToolUse"), 10);
  add("PostToolUse", undefined, story("PostToolUse"), 5);
  add("UserPromptSubmit", undefined, status("UserPromptSubmit"), 10);
  add("UserPromptSubmit", undefined, next("UserPromptSubmit"), 10);
  add("UserPromptSubmit", undefined, story("UserPromptSubmit"), 5);
  add("Stop", undefined, status("Stop"), 10);
  if (withPlan) add("Stop", undefined, plan("stop-gate"));
  add("Stop", undefined, next("Stop"), 10);
  add("Stop", undefined, story("Stop"), 5);
  add("SessionEnd", undefined, status("SessionEnd"), 10);
  add("SessionEnd", undefined, next("SessionEnd"), 10);
  add("SessionEnd", undefined, story("SessionEnd"), 5);
  add("PostToolUseFailure", CHECK, status("PostToolUseFailure"), 10);
  add("PostToolUseFailure", undefined, story("PostToolUseFailure"), 5);
  add("PermissionRequest", undefined, next("PermissionRequest"), 10);
  add("PermissionRequest", undefined, story("PermissionRequest"), 5);
  for (const ev of ["SubagentStart", "SubagentStop", "Notification"]) add(ev, undefined, story(ev), 5);
  return list;
}
const ours = (h) => typeof h?.command === "string" && h.command.endsWith(MARK) && h.command.includes(REPO);
const present = (s) => Object.entries(s.hooks ?? {}).flatMap(([event, groups]) =>
  groups.flatMap((g) => (g.hooks ?? []).filter(ours).map((hook) => ({ event, matcher: g.matcher, hook }))));
/** The settings without our hooks; a group, an event or "hooks" that only held ours goes too. */
function without(settings) {
  const s = structuredClone(settings);
  let took = false;
  for (const [event, groups] of Object.entries(s.hooks ?? {})) {
    let mine = false;
    const left = groups.flatMap((g) => {
      const hooks = (g.hooks ?? []).filter((h) => !ours(h));
      if (hooks.length === (g.hooks ?? []).length) return [g];
      took = mine = true;
      return hooks.length ? [{ ...g, hooks }] : [];
    });
    if (left.length || !mine) s.hooks[event] = left; else delete s.hooks[event];
  }
  if (took && !Object.keys(s.hooks).length) delete s.hooks;
  return s;
}
function mergeHooks(withPlan) {
  const text = read(SETTINGS);
  let settings;
  try { settings = text === null || !text.trim() ? {} : JSON.parse(text); }
  catch (e) { console.error(`  ${SETTINGS} is not valid JSON (${e.message}). Nothing in it was changed.`); process.exitCode = 1; return; }
  const want = wanted(withPlan);
  const key = (list) => JSON.stringify(list.map((x) => JSON.stringify([x.event, x.matcher ?? null, x.hook.command, x.hook.timeout ?? null])).sort());
  if (key(present(settings)) === key(want)) return say("keep ", `${SETTINGS} (all ${want.length} hooks are there)`);
  const next = without(settings);
  next.hooks ??= {};
  for (const { event, matcher, hook } of want) {
    (next.hooks[event] ??= []).push({ ...(matcher === undefined ? {} : { matcher }), hooks: [hook] });
  }
  say("add  ", `${want.length} hooks to ${SETTINGS}${withPlan ? "" : " (plan review hooks left out: its packages are not installed)"}`);
  change(SETTINGS, JSON.stringify(next, null, 2) + "\n");
}

// ---------- shell start files ----------
const rcBlock = `${RC_OPEN}
# Inside Herdr panes Claude runs inline, so Herdr's pane scrollbar shows the conversation.
if [ -n "\${HC_TERMINAL_ID-}" ]; then
  claude() { "${REPO}/support/bin/claude-herdr-inline" "$@"; }
fi
${RC_CLOSE}
`;
const stripRc = (t) => {
  const a = t.indexOf(RC_OPEN), b = t.indexOf(RC_CLOSE);
  return a < 0 || b < a ? t : t.slice(0, a) + t.slice(b + RC_CLOSE.length).replace(/^\n/, "");
};
const rcFiles = () => {
  const shell = path.basename(process.env.SHELL || "");
  return [["bash", ".bashrc"], ["zsh", ".zshrc"]].map(([n, f]) => [n, path.join(HOME, f)])
    .filter(([n, f]) => fs.existsSync(f) || shell === n).map(([, f]) => f);
};

// ---------- install ----------
async function install() {
  console.log("\nFiles inside this folder (settings for this machine)");
  const generated = {
    "home/shared.json": read(path.join(REPO, "support/defaults/shared.json")),
    "home/mods/prs/config.json": JSON.stringify({ cli: `${REPO}/support/herdr-kit/bin/herdr-prs` }, null, 2) + "\n",
    "home/mods/plan-review/install.json": JSON.stringify({ home: APR_HOME, port: 4620,
      start: { command: process.execPath, args: [`${APR}/dist/server/cli.js`, "serve"], cwd: `${APR}/` } }, null, 2) + "\n",
  };
  for (const [rel, text] of Object.entries(generated)) {
    const file = path.join(REPO, rel), now = read(file);
    // shared.json is Herdr's to change after the first start: written only when it is not there.
    if (now !== null && (rel === "home/shared.json" || now === text)) { say("keep ", rel); continue; }
    say("write", rel);
    if (!DRY) { put(file, text); if (!state.repoFiles.includes(rel)) state.repoFiles.push(rel); save(); }
  }

  console.log(`\nCommands in ${BIN}`);
  const names = fs.readdirSync(path.join(REPO, "support/bin")).sort();
  const todo = [];
  for (const name of names) {
    const link = path.join(BIN, name), target = path.join(REPO, "support/bin", name);
    let st = null;
    try { st = fs.lstatSync(link); } catch {}
    if (!st) todo.push([link, target]);
    else if (st.isSymbolicLink() && fs.readlinkSync(link) === target) say("keep ", link);
    else console.log(`  SKIPPED  ${link} exists and is not ours; move it away and run again to get this one`);
  }
  if (todo.length && await ask(`Link ${todo.length} commands into ${BIN}?`)) {
    for (const [link, target] of todo) {
      say("link ", `${link} -> ${target}`);
      if (!DRY) { fs.mkdirSync(BIN, { recursive: true }); fs.symlinkSync(target, link); if (!state.links.includes(link)) state.links.push(link); save(); }
    }
  }
  if (!(process.env.PATH ?? "").split(":").includes(BIN)) console.log(`  note: ${BIN} is not on your PATH. Add it in your shell start file.`);

  console.log("\nPlan review server (Plan tab)");
  const modules = path.join(APR, "node_modules");
  let havePlan = fs.existsSync(modules);
  if (havePlan) say("keep ", "its packages are installed");
  else if (NO_NPM) console.log("  left out (--no-npm)");
  else if (await ask("Download its packages with `npm ci --omit=dev` (needs network)?")) {
    say("run  ", `npm ci --omit=dev in ${APR}`);
    if (DRY) havePlan = true;
    else {
      state.npm = true; save();
      const r = spawnSync("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund"], { cwd: APR, stdio: "inherit" });
      havePlan = r.status === 0;
      if (!havePlan) console.log("  npm ci failed: the review server will not work until it succeeds.");
    }
  }
  const aprConfig = path.join(APR_HOME, "config.json");
  const aprText = JSON.stringify({ integrations: { herdr: { enabled: true, openBrowser: false } } }, null, 2) + "\n";
  if (read(aprConfig) !== null) say("keep ", aprConfig);
  else if (havePlan && await ask(`Write ${aprConfig} (tells the review server it is inside Herdr)?`)) {
    say("write", aprConfig);
    if (!DRY) { put(aprConfig, aprText); state.homeFiles[aprConfig] = sha(aprText); save(); }
  }

  console.log("\nClaude Code hooks");
  if (await ask(`Add Herdr's hooks to ${SETTINGS} (a backup is kept)?`)) mergeHooks(havePlan);

  console.log("\nShell start file (inline Claude inside Herdr panes, and agent colours)");
  for (const file of rcFiles()) {
    const now = read(file) ?? "";
    let next = now;
    if (!now.includes(rcBlock)) {
      const rest = stripRc(now);
      next = `${rest}${rest && !rest.endsWith("\n") ? "\n" : ""}${rcBlock}`;
    }
    if (next === now) say("keep ", file);
    else if (await ask(`Add the block to ${file} (a backup is kept)?`)) change(file, next);
  }

  console.log(`\n${DRY ? "Dry run: nothing was changed." : "Done. Start Herdr with:  herdr-home"}`);
}

// ---------- uninstall ----------
async function uninstall() {
  if (!fs.existsSync(STATE)) { console.log("Nothing to undo: there is no install record."); return; }
  if (!(await ask("Undo everything install.sh did?"))) return;
  for (const file of Object.keys(state.edits)) {
    restore(file, file === SETTINGS ? (t) => JSON.stringify(without(JSON.parse(t)), null, 2) + "\n" : stripRc);
  }
  for (const link of state.links) {
    let target = null;
    try { target = fs.readlinkSync(link); } catch {}
    if (target?.startsWith(`${REPO}/support/bin/`)) { say("remove", link); if (!DRY) fs.rmSync(link); }
  }
  for (const [file, hash] of Object.entries(state.homeFiles)) {
    const now = read(file);
    if (now === null) continue;
    if (sha(now) !== hash) { console.log(`  kept   ${file} (changed since install)`); continue; }
    say("remove", file);
    if (!DRY) { fs.rmSync(file); try { fs.rmdirSync(path.dirname(file)); } catch {} }
  }
  for (const rel of state.repoFiles) { say("remove", rel); if (!DRY) fs.rmSync(path.join(REPO, rel), { force: true }); }
  if (state.npm) { say("remove", `${APR}/node_modules`); if (!DRY) fs.rmSync(path.join(APR, "node_modules"), { recursive: true, force: true }); }
  if (!DRY) { fs.rmSync(STATE); try { fs.rmdirSync(STATE_DIR); } catch {} }
  console.log(DRY ? "\nDry run: nothing was changed." : "\nUndone. What Herdr itself wrote while you used it (home/data and the like) is still in this folder.");
}

await (mode === "install" ? install() : uninstall());
process.exit(process.exitCode ?? 0);
