#!/usr/bin/env node
// herdr-mod: change a mod of the running Herdr without breaking it while you work.
//
// Herdr reloads a mod the moment any of its files is saved. Editing files under home/mods directly means the
// person's running window gets every half-finished save, and a mistake shows up in the tool they are working
// with (the owner, 2026-12-11: "it's important for coding the projects that Herdr works while we do upgrades on
// Herdr"). So a mod is changed in a copy, and goes live only when it passes:
//
//   node bin/herdr-mod.mjs stage <mod>      copy the live mod and its tests to .stage/tree (edit them there)
//   node bin/herdr-mod.mjs test <mod>       the mod's tests and Herdr's own check, on the staged copy
//   node bin/herdr-mod.mjs install <mod>    test; then each changed file goes live in one rename (main.js last),
//                                           the changed tests go to tests/; Herdr is asked for errors, and on
//                                           one the files go back by themselves
//   node bin/herdr-mod.mjs rollback <mod>   the files as they were before the last install
//   node bin/herdr-mod.mjs status [<mod>]   what differs between the staged copy and the live mod
//
// .stage/tree mirrors the repo: home/mods/<mod> and tests/<mod> are real copies, everything else in it is a
// link to the real thing, so tests that read ../../home/keys.json or another mod's file still find them.
// A mod that does not exist yet is staged empty and arrives whole, by one rename of its folder: Herdr never
// sees it without its mod.json (a folder without one is docked into the layout).
//
// Exit codes: 0 done, 1 refused (tests or check failed; nothing was changed), 2 rolled back after install.
// For the tool's own tests: HERDR_MOD_REPO (the repo), HERDR_MOD_APP (the herdr-app program),
// HERDR_MOD_WAIT_MS (how long to wait before asking Herdr for errors).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = process.env.HERDR_MOD_REPO ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = process.env.HERDR_MOD_APP ?? "herdr-app";
const WAIT_MS = Number(process.env.HERDR_MOD_WAIT_MS ?? 2500);
const HOME = path.join(REPO, "home");
const STAGE = path.join(REPO, ".stage");
const TREE = path.join(STAGE, "tree");
// Files Herdr writes into a mod folder itself, and leftovers: never staged, compared or installed.
const SKIP = (name) => name === "gpui-kit.d.ts" || name === "herdr.d.ts" || name === "jsconfig.json" || name === "node_modules" || name === "__pycache__" || name.startsWith(".");

const [cmd, mod] = process.argv.slice(2);
const say = (s) => console.log(s);
const fail = (s, code = 1) => { console.error(`herdr-mod: ${s}`); process.exit(code); };
if (!["stage", "test", "install", "rollback", "status"].includes(cmd)) fail("usage: herdr-mod.mjs stage|test|install|rollback|status <mod>");
if (cmd !== "status" && !mod) fail(`${cmd} needs the mod's name`);
if (mod && !/^[a-z0-9][a-z0-9-]*$/.test(mod)) fail(`"${mod}" is not a mod name`);

const live = (m) => path.join(HOME, "mods", m);
const staged = (m) => path.join(TREE, "home", "mods", m);
const liveTests = (m) => path.join(REPO, "tests", m);
const stagedTests = (m) => path.join(TREE, "tests", m);
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };

/** Every file under dir (relative paths), without what SKIP names. */
function files(dir, rel = "") {
  if (!isDir(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (SKIP(e.name)) continue;
    const r = path.join(rel, e.name);
    if (e.isDirectory()) out.push(...files(dir, r)); else if (e.isFile()) out.push(r);
  }
  return out.sort();
}
const same = (a, b) => { try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; } };

/** What installing would do: files to write (new or changed) and to remove (gone from the staged copy). */
function plan(fromDir, toDir) {
  const from = files(fromDir), to = files(toDir);
  return {
    write: from.filter((f) => !same(path.join(fromDir, f), path.join(toDir, f))),
    remove: to.filter((f) => !from.includes(f)),
  };
}

/** One file into place by a rename, so nothing ever reads half of it. */
function put(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = path.join(path.dirname(dest), `.${path.basename(dest)}.new-${process.pid}`);
  fs.copyFileSync(src, tmp);
  fs.chmodSync(tmp, fs.statSync(src).mode & 0o777);
  fs.renameSync(tmp, dest);
}
function copyDir(from, to) {
  for (const f of files(from)) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(from, f), path.join(to, f)); fs.chmodSync(path.join(to, f), fs.statSync(path.join(from, f)).mode & 0o777); }
}

/** .stage/tree: links to everything real, except the staged mods and their tests (those are copies). */
function linkTree() {
  for (const d of [path.join(TREE, "home", "mods"), path.join(TREE, "tests")]) fs.mkdirSync(d, { recursive: true });
  const link = (target, at) => {
    if (isLink(at)) { if (fs.readlinkSync(at) === target) return; fs.unlinkSync(at); }
    else if (exists(at)) return; // a staged copy: leave it
    fs.symlinkSync(target, at);
  };
  for (const e of fs.readdirSync(HOME)) if (e !== "mods") link(path.join(HOME, e), path.join(TREE, "home", e));
  if (isDir(path.join(HOME, "mods"))) for (const e of fs.readdirSync(path.join(HOME, "mods"))) link(live(e), staged(e));
  if (isDir(path.join(REPO, "tests"))) for (const e of fs.readdirSync(path.join(REPO, "tests"))) link(liveTests(e), stagedTests(e));
  // links whose target went away
  for (const d of [path.join(TREE, "home"), path.join(TREE, "home", "mods"), path.join(TREE, "tests")]) for (const e of fs.readdirSync(d)) { const p = path.join(d, e); if (isLink(p) && !exists(fs.readlinkSync(p))) fs.unlinkSync(p); }
}

function stage(m) {
  linkTree();
  for (const [from, to] of [[live(m), staged(m)], [liveTests(m), stagedTests(m)]]) {
    if (isLink(to)) fs.unlinkSync(to); else if (exists(to)) fs.rmSync(to, { recursive: true, force: true });
    fs.mkdirSync(to, { recursive: true });
    copyDir(from, to);
  }
  say(`staged ${m}${isDir(live(m)) ? "" : " (a new mod: nothing live yet)"}`);
  say(`  edit the mod in    ${staged(m)}`);
  say(`  and its tests in   ${stagedTests(m)}`);
  say(`  then: node bin/herdr-mod.mjs install ${m}`);
}

/** The gate. True when the staged copy may go live. */
function gate(m) {
  if (!isDir(staged(m)) || isLink(staged(m))) fail(`${m} is not staged: run "stage ${m}" first`);
  if (!fs.existsSync(path.join(staged(m), "mod.json"))) { say(`REFUSED: ${m} has no mod.json (Herdr would dock a folder without one into the layout)`); return false; }
  const tests = files(stagedTests(m)).filter((f) => f.endsWith(".test.mjs")).map((f) => path.join(stagedTests(m), f));
  if (tests.length) {
    const r = spawnSync(process.execPath, ["--test", ...tests], { cwd: TREE, encoding: "utf8" });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    const n = (k) => Number((new RegExp(`^# ${k} (\\d+)`, "m").exec(out) ?? [])[1] ?? 0);
    if (r.status !== 0) {
      say(`REFUSED: ${n("fail") || "some"} of ${n("tests") || tests.length} tests fail on the staged ${m}:`);
      for (const l of out.split("\n").filter((x) => /^not ok /.test(x)).slice(0, 12)) say(`  ${l}`);
      return false;
    }
    say(`tests: ${n("pass")} of ${n("tests")} pass`);
  } else say(`tests: none for ${m} (tests/${m}/*.test.mjs)`);
  if (fs.existsSync(path.join(staged(m), "main.js")) || fs.existsSync(path.join(staged(m), "link.js"))) {
    const r = spawnSync(APP, ["check", staged(m)], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: HOME } });
    if (r.error) { say(`REFUSED: could not run "${APP} check": ${r.error.message}`); return false; }
    if (r.status !== 0) { say(`REFUSED: Herdr's check fails on the staged ${m}:`); say(`${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-8).map((l) => `  ${l}`).join("\n")); return false; }
    say("check: passed");
  }
  return true;
}

const backups = (m) => path.join(STAGE, "backup", m);
function latestBackup(m) {
  if (!isDir(backups(m))) return null;
  const all = fs.readdirSync(backups(m)).sort();
  return all.length ? path.join(backups(m), all[all.length - 1]) : null;
}

/** Puts a backup back: the files it holds, and away with the files that install had added. */
function restore(m, dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  if (manifest.newMod) { fs.rmSync(live(m), { recursive: true, force: true }); return manifest; }
  const kept = files(path.join(dir, "files"));
  for (const f of kept.filter((x) => x !== "main.js")) put(path.join(dir, "files", f), path.join(live(m), f));
  for (const f of manifest.added) fs.rmSync(path.join(live(m), f), { force: true });
  if (kept.includes("main.js")) put(path.join(dir, "files", "main.js"), path.join(live(m), "main.js"));
  return manifest;
}

/** Errors Herdr reports for this mod right now; null when no window answers. */
function appErrors(m) {
  const r = spawnSync(APP, ["status"], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: HOME } });
  if (r.error || r.status !== 0) return null;
  let errors = [];
  try { errors = JSON.parse(r.stdout).errors ?? []; } catch { return null; }
  const word = new RegExp(`(^|[^a-z0-9-])${m}([^a-z0-9-]|$)`);
  return errors.map(String).filter((e) => word.test(e));
}

function install(m) {
  if (!gate(m)) process.exit(1);
  const todo = plan(staged(m), live(m));
  const testTodo = plan(stagedTests(m), liveTests(m));
  if (!todo.write.length && !todo.remove.length && !testTodo.write.length && !testTodo.remove.length) { say(`${m}: the staged copy is what is live; nothing to install`); return; }
  if (!todo.write.length && !todo.remove.length) {
    // Only the tests changed: the live mod is not touched, so there is nothing to back up or to ask Herdr about.
    for (const f of testTodo.write) put(path.join(stagedTests(m), f), path.join(liveTests(m), f));
    for (const f of testTodo.remove) fs.rmSync(path.join(liveTests(m), f), { force: true });
    say(`${m}: the mod itself is unchanged; tests/${m}: ${testTodo.write.length} written${testTodo.remove.length ? `, ${testTodo.remove.length} removed` : ""}`);
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(backups(m), stamp);
  const newMod = !isDir(live(m));
  fs.mkdirSync(path.join(dir, "files"), { recursive: true });
  const before = newMod ? [] : files(live(m));
  for (const f of [...todo.write, ...todo.remove]) if (before.includes(f)) { fs.mkdirSync(path.dirname(path.join(dir, "files", f)), { recursive: true }); fs.copyFileSync(path.join(live(m), f), path.join(dir, "files", f)); }
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ mod: m, at: stamp, newMod, added: todo.write.filter((f) => !before.includes(f)), changed: todo.write.filter((f) => before.includes(f)), removed: todo.remove }, null, 1));
  if (newMod) {
    // The whole folder in one rename: built beside mods/, where Herdr does not look.
    const incoming = path.join(STAGE, "incoming", m);
    fs.rmSync(incoming, { recursive: true, force: true });
    copyDir(staged(m), incoming);
    fs.renameSync(incoming, live(m));
  } else {
    // Helpers first, the entry last: Herdr reloads on each save, and main.js is what pulls the rest in.
    for (const f of todo.write.filter((x) => x !== "main.js")) put(path.join(staged(m), f), path.join(live(m), f));
    for (const f of todo.remove) fs.rmSync(path.join(live(m), f), { force: true });
    if (todo.write.includes("main.js")) put(path.join(staged(m), "main.js"), path.join(live(m), "main.js"));
  }
  say(`installed ${m}: ${todo.write.length} file${todo.write.length === 1 ? "" : "s"} written${todo.remove.length ? `, ${todo.remove.length} removed` : ""} (${[...todo.write, ...todo.remove.map((f) => `-${f}`)].join(", ")})`);
  // Herdr's verdict on what it just loaded.
  spawnSync(process.execPath, ["-e", `setTimeout(() => {}, ${WAIT_MS})`]);
  const errors = appErrors(m);
  if (errors === null) say("Herdr is not running: nothing to ask; the mod loads at its next start");
  else if (errors.length) {
    restore(m, dir);
    say(`ROLLED BACK: Herdr reports an error for ${m} after the install:`);
    for (const e of errors.slice(0, 5)) say(`  ${e}`);
    say(`the files are as they were; the staged copy is untouched (${staged(m)})`);
    process.exit(2);
  } else say("Herdr reports no error for it");
  // The tests belong to the version that is live now.
  for (const f of testTodo.write) put(path.join(stagedTests(m), f), path.join(liveTests(m), f));
  for (const f of testTodo.remove) fs.rmSync(path.join(liveTests(m), f), { force: true });
  if (testTodo.write.length || testTodo.remove.length) say(`tests/${m}: ${testTodo.write.length} written${testTodo.remove.length ? `, ${testTodo.remove.length} removed` : ""}`);
  // Old backups: the last ten are enough.
  for (const old of fs.readdirSync(backups(m)).sort().slice(0, -10)) fs.rmSync(path.join(backups(m), old), { recursive: true, force: true });
  say(`to undo: node bin/herdr-mod.mjs rollback ${m}`);
}

function rollback(m) {
  const dir = latestBackup(m);
  if (!dir) fail(`no install of ${m} to undo`);
  const manifest = restore(m, dir);
  fs.rmSync(dir, { recursive: true, force: true });
  say(`rolled back ${m} to before the install of ${manifest.at}${manifest.newMod ? " (the mod is gone again)" : `: ${[...manifest.changed, ...manifest.removed].length} file(s) restored, ${manifest.added.length} removed`}`);
  say("the tests in tests/ were not changed back: git has them");
}

function status(m) {
  const mods = m ? [m] : (isDir(path.join(TREE, "home", "mods")) ? fs.readdirSync(path.join(TREE, "home", "mods")).filter((e) => !isLink(staged(e))) : []);
  if (!mods.length) return say("nothing is staged");
  for (const x of mods) {
    if (!isDir(staged(x)) || isLink(staged(x))) { say(`${x}: not staged`); continue; }
    const a = plan(staged(x), live(x)), b = plan(stagedTests(x), liveTests(x));
    const parts = [...a.write.map((f) => `mod ${f}`), ...a.remove.map((f) => `mod -${f}`), ...b.write.map((f) => `test ${f}`), ...b.remove.map((f) => `test -${f}`)];
    say(`${x}: ${parts.length ? `${parts.length} difference${parts.length === 1 ? "" : "s"} to live: ${parts.join(", ")}` : "same as live"}`);
  }
}

if (cmd === "stage") stage(mod);
else if (cmd === "test") { linkTree(); process.exit(gate(mod) ? 0 : 1); }
else if (cmd === "install") { linkTree(); install(mod); }
else if (cmd === "rollback") rollback(mod);
else status(mod);
