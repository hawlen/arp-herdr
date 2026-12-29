import test from "node:test";
import assert from "node:assert/strict";
import { KINDS, parseBlueprint, withBase, componentOfPath } from "../../home/mods/story/blueprint.js";
import { EXAMPLE, GARBAGE } from "./fixtures/kit.mjs";

const one = (line) => parseBlueprint("T", line);

test("KINDS lists the seven kinds", () => {
  assert.deepEqual(KINDS, ["data", "core", "ui", "api", "config", "test", "docs"]);
});

test("the example of the design note parses to 8 components", () => {
  const r = parseBlueprint("Story tab for this setup", EXAMPLE);
  assert.deepEqual(r.errors, []);
  assert.equal(r.blueprint.v, 1);
  assert.equal(r.blueprint.components.length, 8);
  const house = r.blueprint.components[1];
  assert.deepEqual(house, { id: "house", name: "house", kind: "core", est: 450, paths: ["home/mods/story/house.js", "home/mods/story/slots.js"], mark: "work" });
  assert.deepEqual(r.blueprint.components.map((c) => c.mark), ["planned", "work", "planned", "planned", "planned", "planned", "planned", "planned"]);
  assert.equal(r.blueprint.components[5].paths[0], "tools/story-art");
});

test("marks: [ ] planned, [~] work, [x] done, [!] stuck", () => {
  const r = parseBlueprint("T", "[ ] a | core | 1 | a\n[~] b | core | 1 | b\n[x] c | core | 1 | c\n[!] d | core | 1 | d");
  assert.deepEqual(r.blueprint.components.map((c) => c.mark), ["planned", "work", "done", "stuck"]);
});

test("blank lines and # comments are skipped; CRLF is fine", () => {
  const r = parseBlueprint("T", "# note\r\n\r\n[ ] a | core | 5 | a\r\n   \r\n");
  assert.equal(r.blueprint.components.length, 1);
});

test("unknown kind is stored as core with a warning naming the line", () => {
  const r = parseBlueprint("T", "[ ] a | core | 5 | a\n[ ] b | widget | 5 | b");
  assert.equal(r.blueprint.components[1].kind, "core");
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /Line 2/);
});

test("id is a unique slug of the name", () => {
  const r = parseBlueprint("T", "[ ] My Part_1! | core | 5 | a");
  assert.equal(r.blueprint.components[0].id, "my-part-1");
  const bad = parseBlueprint("T", "[ ] a b | core | 5 | a\n[ ] A-B | core | 5 | b");
  assert.equal(bad.blueprint, null);
  assert.match(bad.errors[0], /Line 2/);
});

test("name limit: 24 ok, 25 refused", () => {
  assert.ok(one(`[ ] ${"a".repeat(24)} | core | 5 | a`).blueprint);
  const r = one(`[ ] ${"a".repeat(25)} | core | 5 | a`);
  assert.equal(r.blueprint, null);
  assert.match(r.errors[0], /Line 1.*24/);
});

test("estimate limits 1 to 200000", () => {
  assert.ok(one("[ ] a | core | 1 | a").blueprint);
  assert.ok(one("[ ] a | core | 200000 | a").blueprint);
  for (const bad of ["0", "200001", "-4", "1.5", "abc", ""]) {
    const r = one(`[ ] a | core | ${bad} | a`);
    assert.equal(r.blueprint, null, bad);
    assert.match(r.errors[0], /Line 1/);
  }
});

test("at most 8 paths per component", () => {
  const p = (n) => Array.from({ length: n }, (_, i) => "p" + i).join(", ");
  assert.ok(one(`[ ] a | core | 5 | ${p(8)}`).blueprint);
  const r = one(`[ ] a | core | 5 | ${p(9)}`);
  assert.equal(r.blueprint, null);
  assert.match(r.errors[0], /Line 1.*8/);
});

test("1 to 24 components", () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => `[ ] c${i} | core | 5 | p${i}`).join("\n");
  assert.equal(parseBlueprint("T", mk(24)).blueprint.components.length, 24);
  const r = parseBlueprint("T", mk(25));
  assert.equal(r.blueprint, null);
  assert.match(r.errors.join(" "), /24/);
  const none = parseBlueprint("T", "# nothing\n");
  assert.equal(none.blueprint, null);
  assert.ok(none.errors.length);
});

test("empty title is refused", () => {
  for (const t of ["", "   ", null, undefined, 5]) assert.equal(parseBlueprint(t, "[ ] a | core | 5 | a").blueprint, null);
});

test("duplicate name is refused, case-insensitively, naming the line", () => {
  const r = parseBlueprint("T", "[ ] a | core | 5 | a\n[ ] A | ui | 5 | b");
  assert.equal(r.blueprint, null);
  assert.match(r.errors[0], /Line 2.*line 1/);
});

test("a path claimed by two components is refused; nesting is allowed", () => {
  const r = parseBlueprint("T", "[ ] a | core | 5 | x/y\n[ ] b | ui | 5 | x/y/");
  assert.equal(r.blueprint, null);
  assert.match(r.errors[0], /Line 2/);
  assert.ok(parseBlueprint("T", "[ ] a | core | 5 | x\n[ ] b | ui | 5 | x/y").blueprint);
});

test("a line that does not parse names its number", () => {
  for (const bad of ["a | core | 5 | a", "[?] a | core | 5 | a", "[ ] a | core | 5", "[ ] a | core | 5 | a | extra"]) {
    const r = parseBlueprint("T", "[ ] ok | core | 5 | ok\n" + bad);
    assert.equal(r.blueprint, null, bad);
    assert.match(r.errors[0], /Line 2/);
  }
});

test("all errors are collected, not just the first", () => {
  const r = parseBlueprint("T", "[ ] a | core | 0 | a\n[ ] b | core | 5\n");
  assert.equal(r.errors.length, 2);
});

test("withBase keeps the old base for the same title, else takes the new one", () => {
  const bp = parseBlueprint("T", "[ ] a | core | 5 | a").blueprint;
  const b1 = { commit: "aaa", root: "/r", at: "t1" };
  const b2 = { commit: "bbb", root: "/r", at: "t2" };
  const first = withBase(bp, null, b1);
  assert.deepEqual(first.base, b1);
  assert.equal(bp.base, undefined, "input untouched");
  assert.deepEqual(withBase(bp, first, b2).base, b1);
  assert.deepEqual(withBase({ ...bp, title: "Other" }, first, b2).base, b2);
  assert.deepEqual(withBase(bp, { title: "T" }, b2).base, b2, "prev without a base");
});

test("componentOfPath: a folder owns what is under it, the longest path wins", () => {
  const bp = parseBlueprint("T", "[ ] kit | config | 5 | tools/story-art/\n[ ] art | docs | 5 | tools/story-art/kit/cottage\n[ ] f | core | 5 | a/b.js").blueprint;
  assert.equal(componentOfPath(bp, "tools/story-art/x.js"), "kit");
  assert.equal(componentOfPath(bp, "tools/story-art/kit/cottage/kit.json"), "art");
  assert.equal(componentOfPath(bp, "tools/story-art/kit/other.png"), "kit");
  assert.equal(componentOfPath(bp, "./a/b.js"), "f");
  assert.equal(componentOfPath(bp, "a/b.jsx"), null);
  assert.equal(componentOfPath(bp, "tools/story-artist/x"), null, "a prefix of the name is not a folder");
  assert.equal(componentOfPath(bp, "nothing"), null);
});

test("never throws on null, {} or garbage", () => {
  const junk = [null, undefined, {}, GARBAGE, 7, []];
  for (const a of junk) {
    for (const b of junk) {
      const r = parseBlueprint(a, b);
      assert.ok(Array.isArray(r.errors) && Array.isArray(r.warnings));
      withBase(a, b, a);
      componentOfPath(a, b);
    }
  }
  const g = parseBlueprint("T", GARBAGE);
  assert.equal(g.blueprint, null);
  assert.ok(g.errors.length >= 1);
  assert.equal(parseBlueprint(GARBAGE, GARBAGE).blueprint, null);
});

test("deterministic: same input, same output", () => {
  assert.deepEqual(parseBlueprint("T", EXAMPLE), parseBlueprint("T", EXAMPLE));
});
