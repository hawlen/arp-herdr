import test from "node:test";
import assert from "node:assert/strict";
import { slotStates, summary } from "../../home/mods/story/progress.js";
import { assign } from "../../home/mods/story/slots.js";
import { parseBlueprint } from "../../home/mods/story/blueprint.js";
import { loadKit, EXAMPLE, GARBAGE } from "./fixtures/kit.mjs";

const kit = loadKit();
const bpOf = (text) => parseBlueprint("T", text).blueprint;
const run = (bp, facts = {}) => slotStates(bp, assign(bp), { measured: {}, committedShare: null, clean: false, test: null, ...facts }, kit);
const markOf = (text, id, mark) => text.replace(new RegExp(`^\\[.\\](\\s+${id}\\s)`, "m"), `[${mark}]$1`);

test("kit stage counts are read from the kit (design note 3: 4,6,5,4,4,3,4,2,roof 5)", () => {
  const s = run(bpOf(EXAMPLE));
  const stages = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.stages]));
  for (const k of Object.keys(kit.slots)) assert.equal(stages[k], kit.slots[k].stages, k);
  assert.deepEqual([stages.foundation, stages.walls1, stages.walls2, stages.facade, stages.porch, stages.chimney, stages.fence, stages.sign, stages.roof], [4, 6, 5, 4, 4, 3, 4, 2, 5]);
});

test("every kit slot gets a state, including roof and plot", () => {
  const s = run(bpOf(EXAMPLE));
  assert.deepEqual(Object.keys(s).sort(), Object.keys(kit.slots).sort());
  assert.equal(s.plot.look, "given");
});

test("nothing measured: component slots are ghosts at stage 0", () => {
  const s = run(bpOf(EXAMPLE.replace("[~]", "[ ]")));
  for (const id of ["foundation", "walls1", "walls2", "facade", "porch", "chimney", "fence", "sign", "roof"]) {
    assert.equal(s[id].look, "ghost", id);
    assert.equal(s[id].stage, 0, id);
    assert.equal(s[id].work, false, id);
  }
});

test("stage = ceil(p x stages), at least 1 once anything is measured", () => {
  const bp = bpOf(EXAMPLE);
  // house 450 lines, 6 stages (walls1)
  const at = (n) => run(bp, { measured: { house: n } }).walls1;
  assert.equal(at(1).stage, 1);
  assert.equal(at(75).stage, 1); // 1/6
  assert.equal(at(76).stage, 2);
  assert.equal(at(212).stage, 3); // 212/450 = .47 -> ceil(2.83)
  assert.equal(at(300).stage, 4); // 2/3 -> 4
  assert.equal(at(375).stage, 5); // 5/6
  assert.equal(at(376).stage, 5); // ceil(5.01)=6 -> capped at 5
});

test("lines alone stop at stages - 1; the last stage needs done", () => {
  const bp = bpOf(EXAMPLE);
  const over = run(bp, { measured: { house: 9999 } }).walls1;
  assert.equal(over.stage, 5);
  assert.equal(over.work, true);
  const done = run(bpOf(markOf(EXAMPLE, "house", "x")), { measured: { house: 450 } }).walls1;
  assert.equal(done.stage, 6);
  assert.equal(done.work, false);
  assert.equal(done.claimed, false);
});

test("a done component counts as progress 1 (and claimed under 30 %)", () => {
  const text = markOf(EXAMPLE, "store", "x");
  const s = run(bpOf(text), { measured: { store: 59 } }).foundation; // 59/200 = 29.5 %
  assert.equal(s.stage, 4);
  assert.equal(s.claimed, true);
  assert.equal(run(bpOf(text), { measured: { store: 60 } }).foundation.claimed, false); // exactly 30 %
  assert.equal(run(bpOf(text), {}).foundation.claimed, true); // nothing measured at all
});

test("claimed is only for slots complete by mark", () => {
  const s = run(bpOf(EXAMPLE), { measured: { store: 1 } });
  assert.equal(s.foundation.claimed, false);
});

test("stuck keeps the stage the lines give", () => {
  const s = run(bpOf(markOf(EXAMPLE, "store", "!")), { measured: { store: 100 } }).foundation; // 1/2 of 4
  assert.equal(s.stuck, true);
  assert.equal(s.stage, 2);
  assert.equal(run(bpOf(EXAMPLE), { measured: { store: 100 } }).foundation.stuck, false);
});

test("work: marked work, or between first and last stage", () => {
  const s = run(bpOf(EXAMPLE));
  assert.equal(s.walls1.work, true); // [~] house
  assert.equal(s.walls1.stage, 0);
  assert.equal(s.walls1.look, "ghost");
  const t = run(bpOf(EXAMPLE), { measured: { store: 10 } });
  assert.equal(t.foundation.work, true);
});

test("one core component spans walls1 then walls2, bottom-up", () => {
  const bp = bpOf("[ ] core1 | core | 1000 | c");
  const m = (n) => run(bp, { measured: { core1: n } });
  assert.equal(m(250).walls1.stage, 3); // local .5 of 6
  assert.equal(m(250).walls2.stage, 0);
  assert.equal(m(500).walls1.stage, 5); // full, lines only -> 5
  assert.equal(m(500).walls2.stage, 0);
  assert.equal(m(750).walls2.stage, 3); // local .5 of 5 -> ceil 2.5
  assert.equal(m(1000).walls2.stage, 4);
  const done = run(bpOf("[x] core1 | core | 1000 | c"), { measured: { core1: 1000 } });
  assert.equal(done.walls1.stage, 6);
  assert.equal(done.walls2.stage, 5);
});

test("a shared slot uses sum(measured) / sum(est) and its label says +N", () => {
  const bp = bpOf("[ ] a | core | 100 | a\n[ ] b | core | 300 | b\n[ ] c | core | 600 | c");
  // walls1 = c (600); walls2 shares a and b (400 est)
  const s = run(bp, { measured: { a: 100, b: 100 } });
  assert.equal(s.walls2.stage, 3); // 200/400 = .5 of 5 -> ceil 2.5
  assert.equal(s.walls2.measured, 200);
  assert.equal(s.walls2.est, 400);
  assert.match(s.walls2.label, /^b \+1 200 \/ 400$/);
  assert.equal(s.walls1.stage, 0);
});

test("a shared slot is complete only when every component is done", () => {
  const bp = bpOf("[x] a | core | 100 | a\n[ ] b | core | 300 | b\n[ ] c | core | 600 | c");
  const s = run(bp, { measured: { a: 100, b: 300 } });
  assert.equal(s.walls2.stage, 4);
  const all = run(bpOf("[x] a | core | 100 | a\n[x] b | core | 300 | b\n[x] c | core | 600 | c"), {});
  assert.equal(all.walls2.stage, 5);
});

test("kinds with no component are given and drawn at the last stage", () => {
  const s = run(bpOf("[ ] x | core | 100 | x"));
  assert.equal(s.sign.look, "given");
  assert.equal(s.sign.stage, s.sign.stages);
  assert.equal(s.sign.work, false);
  assert.equal(s.sign.claimed, false);
});

test("roof: given when both wall slots are given", () => {
  const s = run(bpOf("[ ] x | ui | 100 | x"));
  assert.equal(s.walls1.look, "given");
  assert.equal(s.roof.look, "given");
  assert.equal(s.roof.stage, 5);
});

test("roof: stage 0 until the walls stand, then 1, 2, 3, 4, 5", () => {
  const text = "[ ] w | core | 1000 | w\n[ ] u | ui | 100 | u";
  const bp = bpOf(text);
  const r = (facts) => run(bp, facts).roof;
  assert.equal(r({ measured: { w: 100 } }).stage, 0);
  assert.equal(r({ measured: { w: 100 }, committedShare: 0.9 }).stage, 0, "commits do not matter before the walls");
  // walls1 reaches 5 at 83 % of half = 417; walls2 needs 4: 80 % of the upper half
  const up = { measured: { w: 900 } }; // walls1 full (5), walls2 local .8 -> ceil(4)=4
  assert.equal(r(up).stage, 1);
  assert.equal(r({ ...up, committedShare: null }).stage, 1);
  assert.equal(r({ ...up, committedShare: 0 }).stage, 1);
  assert.equal(r({ ...up, committedShare: 0.01 }).stage, 2);
  assert.equal(r({ ...up, committedShare: 1 / 3 - 0.001 }).stage, 2);
  assert.equal(r({ ...up, committedShare: 1 / 3 }).stage, 3);
  assert.equal(r({ ...up, committedShare: 2 / 3 - 0.001 }).stage, 3);
  assert.equal(r({ ...up, committedShare: 2 / 3 }).stage, 4);
  assert.equal(r({ ...up, committedShare: 1, clean: true }).stage, 4, "stage 5 needs every component done");
});

test("roof: 5 only when every component is done and clean", () => {
  const done = "[x] w | core | 100 | w\n[x] u | ui | 100 | u";
  const f = { measured: { w: 100, u: 100 }, committedShare: 1 };
  assert.equal(run(bpOf(done), { ...f, clean: true }).roof.stage, 5);
  assert.equal(run(bpOf(done), { ...f, clean: false }).roof.stage, 4);
  assert.equal(run(bpOf(done), { ...f, clean: true }).roof.work, false);
  assert.equal(run(bpOf("[x] w | core | 100 | w\n[~] u | ui | 100 | u"), { ...f, clean: true }).roof.stage, 4);
});

test("scaffold: a slot in work with a scaffold sprite", () => {
  const s = run(bpOf(EXAMPLE), { measured: { house: 100 } });
  assert.ok(kit.slots.walls1.scaffold);
  assert.equal(s.walls1.scaffold, true);
  assert.equal(s.foundation.scaffold, true); // walls1 started while the foundation is still a ghost (no sprite for it in the kit)
  assert.equal(s.facade.scaffold, false);
});

test("scaffold: the part below shows scaffolding when the part above is ahead", () => {
  // UI is being built while the walls are still ghost: facade names walls1 as support
  const s = run(bpOf("[ ] w | core | 1000 | w\n[~] u | ui | 100 | u"), { measured: { u: 20 } });
  assert.equal(s.facade.stage, 1);
  assert.equal(s.walls1.look, "ghost");
  assert.equal(s.walls1.scaffold, true);
  assert.equal(s.walls2.scaffold, true, "facade names walls2 in support_also");
  // once walls1 has begun, it is no longer ghost, so only the work rule applies
  const t = run(bpOf("[ ] w | core | 1000 | w\n[~] u | ui | 100 | u"), { measured: { u: 20, w: 400 } });
  assert.equal(t.walls2.scaffold, true);
});

test("label: name, +N, measured / estimate, and est -> measured when over", () => {
  const bp = bpOf(EXAMPLE);
  assert.equal(run(bp, { measured: { house: 212 } }).walls1.label, "house 212 / 450");
  assert.equal(run(bp, { measured: { director: 420 } }).walls2.label, "director 420 -> 300".replace("420 -> 300", "300 -> 420"));
  const shared = bpOf("[ ] a | core | 100 | a\n[ ] b | core | 100 | b\n[ ] c | core | 100 | c\n[ ] d | core | 100 | d");
  const s = run(shared, { measured: { c: 150, d: 150 } });
  assert.match(s.walls2.label, /^b \+2 \d+ (\/|->) \d+$/);
  assert.equal(s.walls2.label, "b +2 300 / 300");
});

test("label stays under 40 characters even at the limits", () => {
  const long = "n".repeat(24);
  const bp = bpOf(`[ ] ${long} | core | 200000 | a\n[ ] ${long.replace(/n$/, "m")} | core | 200000 | b\n[ ] ${long.replace(/n$/, "o")} | core | 200000 | c`);
  const s = run(bp, { measured: { [long]: 199999, [long.replace(/n$/, "m")]: 200000, [long.replace(/n$/, "o")]: 200000 } });
  for (const v of Object.values(s)) assert.ok(v.label.length < 40, v.label);
  assert.ok(s.walls1.label.length > 0);
});

test("summary counts component slots, not plot, roof or given ones", () => {
  const s = run(bpOf("[x] w | core | 100 | w\n[ ] u | ui | 100 | u"), { measured: { w: 100 } });
  // component slots: walls1, walls2 (from w), facade
  const sum = summary(s);
  assert.equal(sum.planned, 3);
  assert.equal(sum.built, 2);
  assert.equal(sum.percent, Math.round((100 * (6 + 5)) / (6 + 5 + 4)));
  const none = summary(run(bpOf(EXAMPLE.replace("[~]", "[ ]"))));
  assert.deepEqual(none, { built: 0, planned: 8, percent: 0 });
});

test("summary of nothing to build has a null percent, not 0 or 100", () => {
  assert.deepEqual(summary({}), { built: 0, planned: 0, percent: null });
  assert.equal(summary(null).percent, null);
});

test("deterministic: same facts, same states", () => {
  const bp = bpOf(EXAMPLE);
  const f = { measured: { house: 212, view: 40 }, committedShare: 0.4, clean: false, test: { ok: true } };
  assert.deepEqual(run(bp, f), run(bp, f));
});

test("never throws on null, {} or garbage", () => {
  const bp = bpOf(EXAMPLE);
  const junk = [null, undefined, {}, GARBAGE, 5, { slots: null }, { measured: GARBAGE }];
  for (const a of junk) for (const b of junk) for (const c of junk) {
    assert.doesNotThrow(() => slotStates(a, b, c, kit));
    assert.doesNotThrow(() => slotStates(bp, assign(bp), c, a));
  }
  assert.deepEqual(slotStates(bp, assign(bp), {}, null), {});
  for (const x of junk) assert.doesNotThrow(() => summary(x));
  assert.doesNotThrow(() => slotStates(bp, assign(bp), { measured: { house: "x", view: -5, store: NaN } }, kit));
});
