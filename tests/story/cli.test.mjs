import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mkRepo, mktmp, git, put, run, blueprintPath, statePath, readJson, EXAMPLE, TERMINAL } from "./_helpers.mjs";

const decl = (home, cwd, title, text, args = []) => run(["blueprint", title, ...args], { home, cwd, input: text });

test("blueprint: the receipt and the stored file for the design note's example", () => {
  const home = mktmp("home"), repo = mkRepo();
  const r = decl(home, repo, "Story tab for this setup", EXAMPLE);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "blueprint: Story tab for this setup (8 components, 2,980 estimated lines, cottage)");
  const bp = readJson(blueprintPath(home, TERMINAL));
  assert.equal(bp.title, "Story tab for this setup");
  assert.equal(bp.components.length, 8);
  assert.equal(bp.terminal, TERMINAL);
  assert.equal(bp.cwd, repo);
  assert.equal(bp.design, null);
  assert.equal(typeof bp.at, "number");
  assert.equal(bp.base.commit, git(repo, "rev-parse", "HEAD"));
  assert.equal(bp.base.root, repo);
  assert.equal(bp.assignment.archetype, "cottage");
  assert.ok(bp.assignment.slots.foundation);
  assert.deepEqual(fs.readdirSync(path.dirname(blueprintPath(home, TERMINAL))).sort(), ["builds.json", path.basename(blueprintPath(home, TERMINAL))], "the build record, and no tmp or lock file left");
});

test("blueprint: --design is stored, one component is singular", () => {
  const home = mktmp("home"), repo = mkRepo();
  const r = decl(home, repo, "Tiny", "[ ] a | core | 1,0\n".replace("1,0", "10 | src"), ["--design", "gothic"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\(1 component, 10 estimated lines, hut\)/);
  assert.equal(readJson(blueprintPath(home, TERMINAL)).design, "gothic");
});

test("blueprint: a re-declare with the same title keeps the base commit, a new title takes a new one", () => {
  const home = mktmp("home"), repo = mkRepo();
  decl(home, repo, "Job", EXAMPLE);
  const first = readJson(blueprintPath(home, TERMINAL)).base;
  put(repo, "src/b.js", "b\n"); git(repo, "add", "-A"); git(repo, "commit", "-q", "-m", "second");
  const head2 = git(repo, "rev-parse", "HEAD");
  assert.notEqual(head2, first.commit);
  decl(home, repo, "Job", EXAMPLE.replace("[ ] store", "[x] store"));
  const again = readJson(blueprintPath(home, TERMINAL));
  assert.equal(again.base.commit, first.commit, "same title keeps the base");
  assert.equal(again.components[0].mark, "done");
  decl(home, repo, "A different job", EXAMPLE);
  assert.equal(readJson(blueprintPath(home, TERMINAL)).base.commit, head2, "new title: base is HEAD now");
});

test("blueprint: not a git repo -> base commit null, still stored", () => {
  const home = mktmp("home"), plain = mktmp("plain");
  const r = decl(home, plain, "No repo", EXAMPLE);
  assert.equal(r.status, 0, r.stderr);
  const bp = readJson(blueprintPath(home, TERMINAL));
  assert.equal(bp.base.commit, null);
  assert.equal(bp.base.root, null);
});

test("blueprint: a bad blueprint prints each error, exits 1 and writes nothing", () => {
  const home = mktmp("home"), repo = mkRepo();
  const r = decl(home, repo, "Bad", "[ ] one | core | many | src\nnot a line\n");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /estimated lines/);
  assert.match(r.stderr, /Line 2/);
  assert.equal(fs.existsSync(blueprintPath(home, TERMINAL)), false);
  // a good file stays untouched by a later bad declare
  decl(home, repo, "Good", EXAMPLE);
  const before = fs.readFileSync(blueprintPath(home, TERMINAL), "utf8");
  assert.equal(decl(home, repo, "Good", "garbage").status, 1);
  assert.equal(fs.readFileSync(blueprintPath(home, TERMINAL), "utf8"), before);
  assert.equal(decl(home, repo, "", EXAMPLE).status, 1, "no title");
});

test("blueprint: a warning is printed and does not stop it", () => {
  const home = mktmp("home"), repo = mkRepo();
  const r = decl(home, repo, "Warn", "[ ] a | gizmo | 10 | src\n");
  assert.equal(r.status, 0);
  assert.match(r.stderr, /warning:.*gizmo/);
  assert.equal(readJson(blueprintPath(home, TERMINAL)).components[0].kind, "core");
});

test("no terminal: blueprint, show and clear are a one-line error with exit 1", () => {
  const home = mktmp("home"), repo = mkRepo();
  for (const args of [["blueprint", "X"], ["show"], ["clear"]]) {
    const r = run(args, { home, cwd: repo, input: EXAMPLE, extra: { HC_TERMINAL_ID: null } });
    assert.equal(r.status, 1, args.join(" "));
    assert.equal(r.stderr.trim().split("\n").length, 1);
    assert.match(r.stderr, /HC_TERMINAL_ID/);
  }
  assert.equal(fs.existsSync(path.join(home, "data/story")), false);
});

test("home: --home beats HERDR_APP_HOME; the terminal id becomes a safe file name", () => {
  const home = mktmp("home"), other = mktmp("other"), repo = mkRepo();
  const r = run(["blueprint", "T", "--home", home], { home: other, cwd: repo, input: EXAMPLE, extra: { HC_TERMINAL_ID: "w:1/2 x" } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(home, "data/story/w_1_2_x.blueprint.json")));
  assert.equal(fs.existsSync(path.join(other, "data")), false);
});

test("show, context and clear", () => {
  const home = mktmp("home"), repo = mkRepo();
  decl(home, repo, "Job", EXAMPLE);
  fs.writeFileSync(statePath(home, TERMINAL), JSON.stringify({ v: 1, act: "idle" }));
  const s = JSON.parse(run(["show"], { home, cwd: repo }).stdout);
  assert.equal(s.blueprint.title, "Job");
  assert.equal(s.state.act, "idle");
  const c = run(["context"], { home, cwd: repo, extra: { HC_TERMINAL_ID: null } });
  assert.equal(c.status, 0);
  assert.match(c.stdout, /Build tab \(BuildGame\) shows the person your build as a building going up in the project's village/);
  assert.match(c.stdout, /herdr-build blueprint "<what is being built>" <<'EOF'/);
  assert.match(c.stdout, /Kinds: data, core, ui, api, config, test, docs/);
  assert.equal(run(["clear"], { home, cwd: repo }).status, 0);
  assert.equal(fs.existsSync(blueprintPath(home, TERMINAL)), false);
  assert.equal(fs.existsSync(statePath(home, TERMINAL)), false);
});
