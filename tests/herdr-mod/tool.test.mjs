// Tests for bin/herdr-mod.mjs. Every run uses a throw-away repo under os.tmpdir() (HERDR_MOD_REPO) and a fake
// herdr-app (HERDR_MOD_APP); the real repo and the real herdr-app are never touched.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "bin", "herdr-mod.mjs");
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mod-test-"));
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const FAKE_APP = `#!/bin/sh
D=$(dirname "$0")
case "$1" in
  check)
    if [ -f "$D/check-fails" ]; then echo "fake check: broken"; exit 1; fi
    exit 0 ;;
  status)
    if [ -f "$D/status-errors" ]; then cat "$D/status-errors"; else echo '{"errors": []}'; fi
    exit 0 ;;
esac
exit 3
`;

const DEMO_TEST = `import test from "node:test";
import assert from "node:assert/strict";
import { answer } from "../../home/mods/demo/logic.js";
test("answer is a number", () => { assert.equal(typeof answer(), "number"); });
`;

/** A fresh temp world: { dir, repo, app, run(args), live(rel), staged(rel), setStatusErrors(list), setCheckFails(bool) }. */
function world() {
  const dir = fs.mkdtempSync(path.join(ROOT, "w-"));
  const repo = path.join(dir, "repo");
  const app = path.join(dir, "fake-herdr-app");
  fs.writeFileSync(app, FAKE_APP, { mode: 0o755 });
  const w = (rel, text) => { const p = path.join(repo, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  w("home/mods/demo/mod.json", '{"place":"none"}');
  w("home/mods/demo/logic.js", "export const answer = () => 1;\n");
  w("home/mods/demo/main.js", "export default class Demo {}\n");
  w("tests/demo/demo.test.mjs", DEMO_TEST);
  const env = { ...process.env, HERDR_MOD_REPO: repo, HERDR_MOD_APP: app, HERDR_MOD_WAIT_MS: "0" };
  delete env.NODE_TEST_CONTEXT; // otherwise the tool's own "node --test" would think it is a child of this run
  return {
    dir, repo, app, write: w,
    run: (...args) => { const r = spawnSync(process.execPath, [TOOL, ...args], { env, encoding: "utf8" }); return { ...r, out: `${r.stdout}${r.stderr}` }; },
    live: (rel) => path.join(repo, "home", "mods", rel),
    staged: (rel) => path.join(repo, ".stage", "tree", "home", "mods", rel),
    liveTest: (rel) => path.join(repo, "tests", rel),
    stagedTest: (rel) => path.join(repo, ".stage", "tree", "tests", rel),
    setStatusErrors: (list) => fs.writeFileSync(path.join(dir, "status-errors"), JSON.stringify({ errors: list })),
    setCheckFails: () => fs.writeFileSync(path.join(dir, "check-fails"), ""),
  };
}
const read = (p) => fs.readFileSync(p, "utf8");
const OLD = "export const answer = () => 1;\n";
const NEW = "export const answer = () => 2;\n";

test("1. stage copies the mod and its tests as real files; status says same as live", () => {
  const w = world();
  const r = w.run("stage", "demo");
  assert.equal(r.status, 0, `stage should exit 0, got ${r.status}: ${r.out}`);
  for (const [dir, names] of [[w.staged("demo"), ["mod.json", "logic.js", "main.js"]], [w.stagedTest("demo"), ["demo.test.mjs"]]]) {
    assert.ok(!fs.lstatSync(dir).isSymbolicLink(), `${dir} must be a real folder, not a symlink`);
    for (const n of names) {
      const p = path.join(dir, n);
      assert.ok(fs.existsSync(p), `${p} should exist after staging`);
      assert.ok(fs.lstatSync(p).isFile() && !fs.lstatSync(p).isSymbolicLink(), `${p} should be a real file, not a symlink`);
    }
  }
  assert.equal(read(w.staged("demo/logic.js")), OLD, "staged logic.js should equal the live one");
  const s = w.run("status", "demo");
  assert.equal(s.status, 0, `status should exit 0: ${s.out}`);
  assert.match(s.stdout, /demo: same as live/, `status should say "same as live", got: ${s.stdout}`);
});

test("2. a staged change stays staged until install; install writes it live and keeps a backup", () => {
  const w = world();
  w.run("stage", "demo");
  fs.writeFileSync(w.staged("demo/logic.js"), NEW);
  assert.equal(read(w.live("demo/logic.js")), OLD, "editing the staged copy must not touch the live file");
  const st = w.run("status", "demo");
  assert.match(st.stdout, /1 difference to live: mod logic\.js/, `status should list logic.js, got: ${st.stdout}`);
  const r = w.run("install", "demo");
  assert.equal(r.status, 0, `install should exit 0, got ${r.status}: ${r.out}`);
  assert.match(r.stdout, /installed demo/, `install should print "installed demo", got: ${r.stdout}`);
  assert.equal(read(w.live("demo/logic.js")), NEW, "live logic.js should have the new content after install");
  const backupRoot = path.join(w.repo, ".stage", "backup", "demo");
  const stamps = fs.readdirSync(backupRoot);
  assert.equal(stamps.length, 1, `exactly one backup expected under ${backupRoot}, found ${stamps}`);
  assert.equal(read(path.join(backupRoot, stamps[0], "files", "logic.js")), OLD, "the backup should hold the OLD logic.js");
});

test("3. a staged change that breaks the mod's test is refused; live file unchanged", () => {
  const w = world();
  w.run("stage", "demo");
  fs.writeFileSync(w.staged("demo/logic.js"), 'export const answer = () => "not a number";\n');
  const before = fs.readFileSync(w.live("demo/logic.js"));
  const r = w.run("install", "demo");
  assert.equal(r.status, 1, `install should exit 1, got ${r.status}: ${r.out}`);
  assert.match(r.stdout, /REFUSED/, `output should say REFUSED, got: ${r.out}`);
  assert.ok(fs.readFileSync(w.live("demo/logic.js")).equals(before), "live logic.js must be byte-for-byte unchanged");
});

test("4. Herdr's check failing refuses the install; live file unchanged", () => {
  const w = world();
  w.run("stage", "demo");
  fs.writeFileSync(w.staged("demo/logic.js"), NEW);
  w.setCheckFails();
  const before = fs.readFileSync(w.live("demo/logic.js"));
  const r = w.run("install", "demo");
  assert.equal(r.status, 1, `install should exit 1, got ${r.status}: ${r.out}`);
  assert.match(r.stdout, /REFUSED/, `output should say REFUSED, got: ${r.out}`);
  assert.ok(fs.readFileSync(w.live("demo/logic.js")).equals(before), "live logic.js must be byte-for-byte unchanged");
});

test("5. an error naming the mod after install rolls back (exit 2); an error naming another mod does not", () => {
  const w = world();
  w.run("stage", "demo");
  fs.writeFileSync(w.staged("demo/logic.js"), NEW);
  w.setStatusErrors(["mod demo-two: something broke", "mod demo2: also not ours", "mod xdemo: nor this"]);
  const ok = w.run("install", "demo");
  assert.equal(ok.status, 0, `errors for OTHER mods must not roll back; got exit ${ok.status}: ${ok.out}`);
  assert.doesNotMatch(ok.stdout, /ROLLED BACK/, "no rollback expected for errors naming other mods");
  assert.equal(read(w.live("demo/logic.js")), NEW, "the install should stay live");

  const w2 = world();
  w2.run("stage", "demo");
  fs.writeFileSync(w2.staged("demo/logic.js"), NEW);
  w2.setStatusErrors(["mod demo: something broke"]);
  const bad = w2.run("install", "demo");
  assert.equal(bad.status, 2, `install should exit 2, got ${bad.status}: ${bad.out}`);
  assert.match(bad.stdout, /ROLLED BACK/, `output should say ROLLED BACK, got: ${bad.out}`);
  assert.equal(read(w2.live("demo/logic.js")), OLD, "live logic.js should have its old content again");
});

test("6. rollback restores the previous content; a second rollback fails", () => {
  const w = world();
  w.run("stage", "demo");
  fs.writeFileSync(w.staged("demo/logic.js"), NEW);
  assert.equal(w.run("install", "demo").status, 0, "install should succeed");
  assert.equal(read(w.live("demo/logic.js")), NEW);
  const r = w.run("rollback", "demo");
  assert.equal(r.status, 0, `rollback should exit 0, got ${r.status}: ${r.out}`);
  assert.equal(read(w.live("demo/logic.js")), OLD, "rollback should restore the old logic.js");
  const again = w.run("rollback", "demo");
  assert.notEqual(again.status, 0, `a second rollback with nothing to undo should fail, got exit 0: ${again.out}`);
});

test("7. staged test changes reach tests/ only through a successful install", () => {
  // refused install: nothing copied
  const w = world();
  w.run("stage", "demo");
  fs.writeFileSync(w.staged("demo/logic.js"), 'export const answer = () => "nope";\n');
  fs.writeFileSync(path.join(w.stagedTest("demo"), "extra.test.mjs"), DEMO_TEST);
  fs.writeFileSync(path.join(w.stagedTest("demo"), "demo.test.mjs"), DEMO_TEST + "// changed\n");
  const r = w.run("install", "demo");
  assert.equal(r.status, 1, `install should be refused, got ${r.status}: ${r.out}`);
  assert.ok(!fs.existsSync(path.join(w.liveTest("demo"), "extra.test.mjs")), "a new test must not be copied by a refused install");
  assert.equal(read(path.join(w.liveTest("demo"), "demo.test.mjs")), DEMO_TEST, "a changed test must not be copied by a refused install");

  // rolled-back install: nothing copied either
  const wr = world();
  wr.run("stage", "demo");
  fs.writeFileSync(wr.staged("demo/logic.js"), NEW);
  fs.writeFileSync(path.join(wr.stagedTest("demo"), "extra.test.mjs"), DEMO_TEST);
  wr.setStatusErrors(["mod demo: boom"]);
  assert.equal(wr.run("install", "demo").status, 2, "install should roll back");
  assert.ok(!fs.existsSync(path.join(wr.liveTest("demo"), "extra.test.mjs")), "a new test must not be copied by a rolled-back install");

  // good install: copied
  const g = world();
  g.run("stage", "demo");
  fs.writeFileSync(g.staged("demo/logic.js"), NEW);
  fs.writeFileSync(path.join(g.stagedTest("demo"), "extra.test.mjs"), DEMO_TEST);
  fs.writeFileSync(path.join(g.stagedTest("demo"), "demo.test.mjs"), DEMO_TEST + "// changed\n");
  const ok = g.run("install", "demo");
  assert.equal(ok.status, 0, `install should succeed, got ${ok.status}: ${ok.out}`);
  assert.equal(read(path.join(g.liveTest("demo"), "extra.test.mjs")), DEMO_TEST, "the new test should be copied by a good install");
  assert.equal(read(path.join(g.liveTest("demo"), "demo.test.mjs")), DEMO_TEST + "// changed\n", "the changed test should be copied by a good install");
});

test("8. a brand-new mod arrives whole; without mod.json it is refused", () => {
  const w = world();
  const s = w.run("stage", "newmod");
  assert.equal(s.status, 0, `stage newmod should exit 0: ${s.out}`);
  assert.deepEqual(fs.readdirSync(w.staged("newmod")), [], "the staged folder of a new mod should be empty");
  fs.writeFileSync(path.join(w.staged("newmod"), "mod.json"), '{"place":"none"}');
  fs.writeFileSync(path.join(w.staged("newmod"), "main.js"), "export default class NewMod {}\n");
  const r = w.run("install", "newmod");
  assert.equal(r.status, 0, `install should exit 0, got ${r.status}: ${r.out}`);
  assert.ok(fs.existsSync(w.live("newmod/mod.json")), "live newmod/mod.json should exist");
  assert.ok(fs.existsSync(w.live("newmod/main.js")), "live newmod/main.js should exist");
  const rb = w.run("rollback", "newmod");
  assert.equal(rb.status, 0, `rollback of a new mod should exit 0: ${rb.out}`);
  assert.ok(!fs.existsSync(w.live("newmod")), "rollback should remove the new mod again");

  const n = world();
  n.run("stage", "newmod");
  fs.writeFileSync(path.join(n.staged("newmod"), "main.js"), "export default class NewMod {}\n");
  const bad = n.run("install", "newmod");
  assert.equal(bad.status, 1, `install without mod.json should exit 1, got ${bad.status}: ${bad.out}`);
  assert.match(bad.stdout, /REFUSED/, `output should say REFUSED, got: ${bad.out}`);
  assert.ok(!fs.existsSync(n.live("newmod")), "home/mods/newmod must not exist after a refused install");
});

test("9. a file removed from the staged copy is removed live; rollback brings it back", () => {
  const w = world();
  w.write("home/mods/demo/helper.js", "export const h = 1;\n");
  w.run("stage", "demo");
  fs.rmSync(w.staged("demo/helper.js"));
  const r = w.run("install", "demo");
  assert.equal(r.status, 0, `install should exit 0, got ${r.status}: ${r.out}`);
  assert.ok(!fs.existsSync(w.live("demo/helper.js")), "helper.js should be gone from the live mod");
  const rb = w.run("rollback", "demo");
  assert.equal(rb.status, 0, `rollback should exit 0: ${rb.out}`);
  assert.equal(read(w.live("demo/helper.js")), "export const h = 1;\n", "rollback should bring helper.js back");
});

test("10. files the app writes itself are not staged and not deleted by install", () => {
  const w = world();
  w.write("home/mods/demo/gpui-kit.d.ts", "// app made\n");
  w.write("home/mods/demo/jsconfig.json", "{}\n");
  w.run("stage", "demo");
  assert.ok(!fs.existsSync(w.staged("demo/gpui-kit.d.ts")), "gpui-kit.d.ts must not be staged");
  assert.ok(!fs.existsSync(w.staged("demo/jsconfig.json")), "jsconfig.json must not be staged");
  assert.match(w.run("status", "demo").stdout, /same as live/, "app-written files must not count as a difference");
  fs.writeFileSync(w.staged("demo/logic.js"), NEW);
  const r = w.run("install", "demo");
  assert.equal(r.status, 0, `install should exit 0, got ${r.status}: ${r.out}`);
  assert.equal(read(w.live("demo/gpui-kit.d.ts")), "// app made\n", "install must not delete gpui-kit.d.ts");
  assert.equal(read(w.live("demo/jsconfig.json")), "{}\n", "install must not delete jsconfig.json");
});

test("11. an invalid mod name is refused and nothing is created", () => {
  for (const name of ["../evil", "Demo"]) {
    const w = world();
    for (const cmd of ["stage", "install", "test", "rollback"]) {
      const r = w.run(cmd, name);
      assert.notEqual(r.status, 0, `${cmd} ${name} should fail, got exit 0: ${r.out}`);
    }
    assert.ok(!fs.existsSync(path.join(w.repo, ".stage")), `nothing (no .stage) may be created for the name "${name}"`);
    assert.ok(!fs.existsSync(path.join(w.dir, "evil")) && !fs.existsSync(path.join(w.repo, "evil")), "no folder named evil may appear");
    assert.deepEqual(fs.readdirSync(path.join(w.repo, "home", "mods")), ["demo"], "home/mods must hold only demo");
  }
});

// 12 (main.js is written last): left out; the order is not reliably observable from outside the process.
