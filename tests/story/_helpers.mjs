// Shared by cli.test.mjs and hook.test.mjs (herdr-story): run the script as a child process.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT = path.resolve(HERE, "../../home/mods/story/bin/herdr-story.mjs");
export const TERMINAL = "t-test";
export const mktmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `story-${p}-`)));

export function sh(cwd, cmd, args) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}
export const git = (cwd, ...args) => sh(cwd, "git", args);

// A temp repo with one commit. files: { "src/a.js": "text" }
export function mkRepo(files = { "src/a.js": "one\ntwo\n", "README.md": "readme\n" }) {
  const dir = mktmp("repo");
  git(dir, "init", "-q");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "T");
  git(dir, "config", "commit.gpgsign", "false");
  for (const [f, t] of Object.entries(files)) put(dir, f, t);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "first");
  return dir;
}
export function put(dir, rel, text) {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
}
export const lines = (n, tag = "x") => Array.from({ length: n }, (_, i) => `${tag}${i}`).join("\n") + "\n";

export function env(home, extra = {}) {
  const e = { ...process.env, HERDR_APP_HOME: home, HC_TERMINAL_ID: TERMINAL, ...extra };
  for (const k of Object.keys(extra)) if (extra[k] === null) delete e[k];
  for (const k of ["HERDR_STATUS_CHILD", "HERDR_NEXT_CHILD", "HERDR_STORY_CHILD"]) if (!(k in extra)) delete e[k];
  return e;
}
export function run(args, { home, cwd, input = "", extra = {} }) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, input, encoding: "utf8", env: env(home, extra), timeout: 20000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
export function hook(event, payload, { home, cwd, extra = {}, raw } = {}) {
  const input = raw !== undefined ? raw : JSON.stringify({ hook_event_name: event, ...payload });
  return run(["hook", event], { home, cwd, input, extra });
}
export const key = (t = TERMINAL) => t.replace(/[^\w.-]/g, "_");
export const blueprintPath = (home, t) => path.join(home, "data/story", `${key(t)}.blueprint.json`);
export const statePath = (home, t) => path.join(home, "data/story", `${key(t)}.state.json`);
export const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
export const state = (home) => readJson(statePath(home));

// The design note's example blueprint (section 1).
export const EXAMPLE = `[ ] store    | data   | 200 | home/mods/story/store.js
[~] house    | core   | 450 | home/mods/story/house.js, home/mods/story/slots.js
[ ] director | core   | 300 | home/mods/story/director.js
[ ] view     | ui     | 500 | home/mods/story/main.js
[ ] hook     | api    | 150 | home/mods/story/bin/story-hook.mjs
[ ] kit      | config | 600 | tools/story-art/
[ ] tests    | test   | 700 | tests/story/
[ ] guide    | docs   |  80 | docs/story/
`;
