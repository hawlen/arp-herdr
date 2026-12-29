// The director (design section 5): one act at a time, each at least 1.2 s; a queue over 8 merges reads and skips
// ahead so the picture is never more than about 10 s behind; a change of scene must be asked for 8 s unless the act
// is a test, a commit or a question; an unknown act gives a neutral pose; walking takes time by distance.
import test from "node:test";
import assert from "node:assert/strict";
import { createDirector, push, advance, pose, behind, nextDue, eventOf, dirOf, targetOf, animOf, MIN_MS, MAX_QUEUE, SCENE_MS, QUIET_MS } from "../../home/mods/story/director.js";

const SPOTS = { plot: { x: 197, y: 378 }, foundation: { x: 227, y: 357 }, walls1: { x: 187, y: 280 }, walls2: { x: 187, y: 244 }, facade: { x: 275, y: 378 }, roof: { x: 204, y: 212 }, fence: { x: 239, y: 413 }, chimney: { x: 467, y: 233 } };
const make = () => createDirector({ spots: SPOTS });
const ev = (act, slot, at) => ({ act, slot, at });

test("each act lasts at least 1.2 s", () => {
  const d = make();
  push(d, ev("write", "walls1", 0), 0);
  push(d, ev("read", "walls1", 10), 10);
  push(d, ev("think", null, 20), 20);
  advance(d, 20);
  assert.equal(d.cur.act, "write");
  advance(d, 20 + MIN_MS - 1);
  assert.equal(d.cur.act, "write", "not before 1.2 s");
  assert.equal(nextDue(d, 30), 20 + MIN_MS, "the view's clock is told when the next act is due");
  advance(d, 20 + MIN_MS);
  assert.equal(d.cur.act, "read");
  advance(d, 20 + 2 * MIN_MS - 1);
  assert.equal(d.cur.act, "read");
  advance(d, 20 + 2 * MIN_MS);
  assert.equal(d.cur.act, "think");
});

test("the same act again is one act that goes on, not a new one", () => {
  const d = make();
  push(d, ev("write", "walls1", 0), 0);
  advance(d, 0);
  for (let t = 100; t < 1000; t += 100) assert.equal(push(d, ev("write", "walls1", t), t), false);
  assert.equal(d.queue.length, 0);
  assert.equal(d.cur.ev.latest, 900);
});

test("a queue over 8 merges reads into one look around and keeps at most 8", () => {
  const d = make();
  push(d, ev("write", "walls1", 0), 0);
  advance(d, 0);
  const slots = ["walls1", "walls2", "facade", "foundation"];
  for (let i = 1; i <= 12; i++) push(d, ev("read", slots[i % 4], i * 10), i * 10);
  push(d, ev("test", null, 200), 200);
  assert.ok(d.queue.length <= MAX_QUEUE, `queue ${d.queue.length}`);
  const merged = d.queue.find((e) => e.merged);
  assert.ok(merged, "the reads became one");
  assert.equal(merged.act, "read");
  assert.equal(merged.slot, null, "a look around stays where he is");
  assert.equal(targetOf(merged), null);
  assert.equal(d.queue[d.queue.length - 1].act, "test", "the newest act is kept");
});

test("a burst of 200 events ends under 10 s behind, and the last one is shown", () => {
  const d = make();
  const acts = ["read", "write", "read", "run", "write", "test", "read", "build", "write", "commit"];
  const slots = ["walls1", "walls2", "facade", "foundation", "chimney"];
  const events = Array.from({ length: 200 }, (_x, i) => ({ act: acts[i % acts.length], slot: slots[(i * 7) % slots.length], at: 1000 + i * 50 }));
  let k = 0;
  let worst = 0;
  let lastShownAt = null;
  for (let now = 1000; now <= 40000; now += 50) {
    while (k < events.length && events[k].at <= now) { push(d, events[k], now); k++; }
    advance(d, now);
    // behind = how old the shown act is, while something newer has arrived
    const newest = events[k - 1]?.at ?? 0;
    if (d.cur && d.cur.ev.latest < newest) worst = Math.max(worst, now - d.cur.ev.latest);
    assert.ok(behind(d, now) < 10000, `behind ${behind(d, now)} ms at ${now}`);
    if (lastShownAt === null && d.cur && d.cur.ev.latest === events[events.length - 1].at) lastShownAt = now;
  }
  assert.ok(worst < 10000, `worst ${worst} ms behind`);
  assert.ok(lastShownAt !== null, "the last event was shown");
  assert.ok(lastShownAt - events[events.length - 1].at < 10000, `the last event was shown ${lastShownAt - events[events.length - 1].at} ms after it happened`);
});

test("a change of scene must be asked for 8 s; alternating read and edit keeps him where he is", () => {
  const d = make();
  push(d, ev("write", "walls1", 0), 0);
  advance(d, 0);
  assert.equal(pose(d, 0).slot, "walls1", "the first act puts him there");
  // read the facade, edit the walls, back and forth for 20 s: he never runs back and forth
  let t = 0;
  for (let i = 0; i < 16; i++) {
    t += 1300;
    push(d, ev(i % 2 ? "write" : "read", i % 2 ? "walls1" : "facade", t), t);
    advance(d, t);
    assert.equal(pose(d, t).slot, "walls1", `moved at ${t}`);
  }
  // now the facade is asked for steadily: not before 8 s, then he walks
  t += 1300;
  const since = t;
  for (; t < since + 12000; t += 500) {
    push(d, ev("write", "facade", t), t);
    advance(d, t);
    const p = pose(d, t);
    if (t - since < SCENE_MS) assert.equal(p.slot, "walls1", `moved after only ${t - since} ms`);
  }
  assert.equal(pose(d, t).slot, "facade", "moved once it was asked for 8 s");
});

test("a scene asked for and then quiet is taken once its 8 s have passed", () => {
  const d = make();
  push(d, ev("write", "walls1", 0), 0);
  advance(d, 0);
  push(d, ev("write", "facade", 2000), 2000);
  advance(d, 2000);
  assert.equal(pose(d, 2000).slot, "walls1");
  assert.equal(nextDue(d, 3500), 2000 + SCENE_MS);
  advance(d, 2000 + SCENE_MS);
  assert.equal(pose(d, 2000 + SCENE_MS).slot, "facade");
});

test("a test, a commit or a question moves him at once", () => {
  for (const [act, slot] of [["test", "fence"], ["commit", "roof"], ["ask", "fence"]]) {
    const d = make();
    push(d, ev("write", "walls1", 0), 0);
    advance(d, 0);
    push(d, ev(act, null, 1300), 1300);
    advance(d, 1300);
    const p = pose(d, 1300);
    assert.equal(p.slot, slot, act);
    assert.equal(p.anim, "walk", `${act}: he walks there`);
    assert.ok(p.walkMs > 0);
    assert.equal(p.from, "walls1");
  }
});

test("walking takes time by distance and picks one of four directions from the move", () => {
  assert.equal(dirOf(-5, 10), "dl");
  assert.equal(dirOf(5, 10), "dr");
  assert.equal(dirOf(-5, -10), "ul");
  assert.equal(dirOf(5, -10), "ur");
  const near = make();
  push(near, ev("write", "walls1", 0), 0); advance(near, 0);
  push(near, ev("commit", null, 1300), 1300); advance(near, 1300); // walls1 -> roof: up and right
  const far = make();
  push(far, ev("write", "chimney", 0), 0); advance(far, 0);
  push(far, ev("test", null, 1300), 1300); advance(far, 1300); // chimney -> fence: down and left, much further
  assert.equal(pose(near, 1300).dir, "ur");
  assert.equal(pose(far, 1300).dir, "dl");
  assert.ok(far.cur.walk.ms > near.cur.walk.ms, `${far.cur.walk.ms} vs ${near.cur.walk.ms}`);
  // arrived: he does the act where he is, and the view is told when that happens
  const arrive = 1300 + far.cur.walk.ms;
  assert.equal(nextDue(far, 1400), arrive);
  assert.equal(advance(far, arrive), true);
  assert.equal(pose(far, arrive).anim, "look");
  assert.equal(pose(far, arrive).from, null);
});

test("an unknown act gives a neutral pose where he stands", () => {
  const d = make();
  push(d, ev("write", "walls2", 0), 0);
  advance(d, 0);
  push(d, ev("juggle", "facade", 1300), 1300);
  advance(d, 1300);
  const p = pose(d, 1300);
  assert.equal(p.act, "juggle");
  assert.equal(p.anim, "idle");
  assert.equal(p.slot, "walls2");
  assert.equal(animOf("juggle"), "idle");
  assert.equal(pose(make(), 0).anim, "idle", "no act at all: idle");
});

test("quiet for 20 s: he sits on the bench", () => {
  const d = make();
  push(d, ev("write", "walls1", 0), 0);
  advance(d, 0);
  advance(d, QUIET_MS - 1);
  assert.equal(d.cur.act, "write");
  assert.equal(nextDue(d, 5000), QUIET_MS);
  advance(d, QUIET_MS);
  assert.equal(d.cur.act, "rest");
  assert.equal(pose(d, QUIET_MS).slot, "plot");
});

test("a state file becomes an event with the component's slot", () => {
  const asg = { slots: { walls1: { parts: [{ id: "house" }] }, walls2: { parts: [{ id: "house" }] }, facade: { parts: [{ id: "view" }] } } };
  assert.deepEqual(eventOf({ act: "write", component: "house", path: "a.js", since: 5, at: 9 }, asg), { act: "write", slot: "walls1", path: "a.js", at: 5 });
  assert.equal(eventOf({ act: "read", component: null, at: 9 }, asg).slot, null);
  assert.equal(eventOf(null, asg), null);
  assert.equal(eventOf({ act: 3 }, asg), null);
});
