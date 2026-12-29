// The talk panel and bubbles mounted in main.js (stub UI; exec stubbed and recorded): the sessions are worked out off
// the draw from the Next steps files, bubbles stand over the right buildings, and a message is typed into a session
// only on an explicit click, only into the session the panel shows.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-ui.mjs", import.meta.url);
register("./talk-fixture.mjs", import.meta.url); // its "gpui-base" has a Textarea, as Herdr's does
const { reset, fakeCx } = await import("./stub-ui.mjs");
const F = await import("./talk-fixture.mjs");
const { default: Story } = await import("../../home/mods/story/main.js");
const { sessionsOf, messageFor, sendPlan } = await import("../../home/mods/story/talk.js");
const { moment } = await import("../../home/mods/story/demo.js");
const { world, limits } = await import("./city-fixture.mjs");
const { buildingKey } = await import("../../home/mods/story/citymodel.js");
const { push, advance } = await import("../../home/mods/story/director.js");

const S = () => globalThis.__story;
const HOME = "/tmp/story-stub-home";
const sends = () => (S().execCalls ?? []).filter((a) => a[0] === "env");

// A Build view whose sessions are the fixture's: the Next steps records as files, Herdr's agents, the Story states.
async function talkView({ mode = "city", zoom = 3, city = null, blueprints = [] } = {}) {
  globalThis.__buildSync && Object.assign(globalThis.__buildSync, { seq: 0, cam: null, sel: null });
  const files = {};
  for (const [k, rec] of Object.entries(F.nextSteps)) files[`${HOME}/data/next-steps/${k}.json`] = JSON.stringify(rec);
  reset({ shared: { "plan-review.view": "story", "usage-limits.state": limits(Date.now()) }, focused: { tab: "tab1", terminal: "t2" }, agents: F.agents, files });
  S().execFn = (cmd, argv) => (cmd === "sh" && argv[3] === `${HOME}/data/next-steps` ? { code: 0, stdout: [...Object.keys(F.nextSteps).map((k) => `${k}.json`), "t1.act.json", "t1.plan.json"].join("\n") } : { code: 0, stdout: "" });
  const v = new Story();
  v.init({}, fakeCx());
  v.avail = { w: 1180, h: 700 };
  v.cityData = { raw: {}, parsed: {}, city: city ?? world(4, 3), blueprints, states: F.states };
  v.cityLoaded = true;
  v.camera = { ...v.camera, zoom, cx: null, cy: null };
  if (mode === "city") v.enterCity(fakeCx(), true);
  else {
    v.mode = "story"; v.data = moment(2, Date.now()); v.key = "t2";
    const now = Date.now();
    push(v.director, { act: v.data.state.act, slot: "walls1", at: now - 5000 }, now - 5000); // the builder walks, as in render.test.mjs
    advance(v.director, now - 5000);
    v.rebuild(now);
  }
  await v.loadTalk(fakeCx());
  S().execCalls = [];
  S().execs = 0;
  return v;
}
function draw(v) {
  const s = S();
  Object.assign(s, { elements: 0, images: [], clicks: {}, tips: {}, guard: true, reads: 0 });
  const parse = JSON.parse;
  JSON.parse = () => { throw new Error("JSON.parse called during a draw"); };
  try {
    v.render(fakeCx());
    if (v.ents) { v.ents.pan.view.render(fakeCx()); v.ents.town.view.render(fakeCx()); }
  } finally { JSON.parse = parse; s.guard = false; }
  assert.equal(v.fail, null, `the draw failed: ${v.fail}`);
  return Object.keys(s.clicks);
}
const click = (id) => { const f = S().clicks[id]; assert.ok(f, `no ${id} to click`); return f(null, { stop_propagation() {}, notify() {} }); };
const settle = () => new Promise((r) => setTimeout(r, 5));

test("the sessions are worked out from the Next steps files (not .act / .plan) and agents(), never in a draw", async () => {
  const v = await talkView();
  const want = sessionsOf({ agents: F.agents, nextSteps: F.nextSteps, states: F.states, blueprints: [], city: v.cityData.city, now: Date.now() });
  assert.deepEqual(v.sessions.map((s) => [s.terminal, s.mood]), want.map((s) => [s.terminal, s.mood]));
  assert.ok(!Object.keys(v.next.parsed).some((k) => k.includes(".")), "the .act and .plan files are not records");
  draw(v);
  assert.equal(S().reads, 0);
  // at most once a second: the clock leaves a dirty mark alone until a second has passed
  v.talkDirty = true;
  v.talkAt = Date.now();
  const cx = fakeCx();
  v.tick(cx, 1);
  assert.equal(cx.tasks.length, 0, "not again within the second");
  v.talkAt = Date.now() - 1001;
  v.tick(cx, 2);
  assert.equal(cx.tasks.length, 1, "one load after the second");
});

test("bubbles: over a session's build close up; far out a dot on its village's name when it needs him", async () => {
  const c = world(4, 3);
  c.villages[2].buildings[1] = { ...c.villages[2].buildings[1], terminal: "t2", finished: false };
  const bps = [{ terminal: "t1", components: [], base: { root: "/home/u/p/vil-1" } }];
  const v = await talkView({ city: c, blueprints: bps, zoom: 3 });
  const t2 = v.talkSpots.find((s) => s.terminal === "t2");
  const box = v.city.boxOf[buildingKey(c.villages[2].buildings[1].id)];
  assert.ok(t2 && t2.x === Math.round(box.x + box.w / 2) && t2.y === box.y, "t2 over its build");
  const t1 = v.talkSpots.find((s) => s.terminal === "t1");
  assert.equal(t1.vi, v.city.villageOf[v.city.hallOf["/home/u/p/vil-1"]], "t1 (no build) over its project's hall");
  v.camera = { ...v.camera, zoom: 1 };
  v.rebuildCity();
  let ids = draw(v);
  assert.ok(!ids.some((k) => k.startsWith("talk-open-")), "far out: no bubbles");
  assert.ok(S().elements > 0);
  const dot = [...v.needVi];
  assert.deepEqual(dot, [t1.vi], "the village whose session needs him");
  v.camera = { ...v.camera, zoom: 2 };
  v.rebuildCity();
  ids = draw(v);
  const shown = v.drawnSpots.map((s) => `talk-open-${s.terminal}`);
  assert.ok(shown.length > 0 && shown.every((id) => ids.includes(id)), "0.5: a bubble per session in reach");
});

test("the single build: this terminal's bubble over the builder; a click opens its panel and sends nothing", async () => {
  const v = await talkView({ mode: "story" });
  const ids = draw(v);
  assert.ok(ids.includes("talk-open-t2"));
  click("talk-open-t2");
  assert.deepEqual(v.talk, { terminal: "t2" });
  assert.ok(draw(v).includes("talk-goto"), "the panel is drawn (Send waits for text)");
  assert.ok(!S().clicks["talk-send"], "an empty box: Send cannot be clicked");
  await settle();
  assert.deepEqual(sends(), [], "opening sends nothing");
});

test("Sessions lists every session, needing him first; a row opens the panel; opening and closing send nothing", async () => {
  const v = await talkView();
  draw(v);
  click("talk-sessions");
  const ids = draw(v);
  assert.ok(ids.includes("talk-list-close"));
  assert.ok(ids.includes("talk-row-t1"));
  click("talk-row-t1");
  assert.deepEqual(v.talk, { terminal: "t1" });
  draw(v);
  assert.ok(!S().clicks["city-card-close"], "one of the two at a time");
  click("talk-close");
  assert.equal(v.talk, null);
  await settle();
  assert.deepEqual(sends(), []);
});

test("a click on choice 2 calls exec once, with exactly sendPlan's arguments for that session's terminal", async () => {
  const v = await talkView();
  v.openTalk("t1");
  draw(v);
  const s = v.sessions.find((x) => x.terminal === "t1");
  const plan = sendPlan(messageFor(s, { choice: 2 }, F.agents));
  assert.equal(plan.length, 1);
  click("talk-choice-2");
  await settle();
  assert.deepEqual(sends(), [[plan[0].args.command, plan[0].args.argv, { timeout: plan[0].args.timeout }]]);
  assert.deepEqual(sends()[0][1].slice(-2), ["t1", "Flywheel"]);
  assert.equal(v.talkNote.text, `Sent to ${s.name}`);
  // a suggested reply only fills the box
  draw(v);
  click("talk-reply-0");
  await settle();
  assert.equal(sends().length, 1, "a reply only fills the box");
  assert.equal(v.draftText, "Use Sprocket and carry on");
});

test("Send with an empty box calls nothing; Send with text types it", async () => {
  const v = await talkView();
  v.openTalk("t1");
  draw(v);
  assert.equal(await v.sendFromPanel("t1", { text: "   " }), false);
  await settle();
  assert.deepEqual(sends(), []);
  v.setDraft("Go on");
  draw(v);
  click("talk-send");
  await settle();
  assert.equal(sends().length, 1);
  assert.deepEqual(sends()[0][1].slice(-2), ["t1", "Go on"]);
  assert.equal(v.draftText, "", "the box is emptied after a send");
});

test("a panel showing session A never sends to session B, even if the panel changes between click and send", async () => {
  const v = await talkView();
  v.openTalk("t1");
  draw(v);
  const choice = S().clicks["talk-choice-1"];
  v.talk = { terminal: "t4" }; // the panel moved on before the click landed
  choice(null, { stop_propagation() {} });
  await settle();
  assert.deepEqual(sends(), [], "a stale panel's click sends nothing");
  assert.match(v.talkNote.text, /panel changed/);
  // and while a send is on its way the panel moves to B: the send still goes to A, once
  v.talk = { terminal: "t1" };
  draw(v);
  S().execFn = (cmd) => { if (cmd === "env") v.talk = { terminal: "t4" }; return { code: 0, stdout: "" }; };
  click("talk-choice-1");
  await settle();
  assert.equal(sends().length, 1);
  assert.equal(sends()[0][1][6], "t1");
  assert.ok(!sends().some((a) => a[1].includes("t4")));
});

test("a failing exec shows its reason and the buttons come back", async () => {
  const v = await talkView();
  v.openTalk("t1");
  draw(v);
  let release;
  S().execFn = (cmd) => (cmd === "env" ? new Promise((r) => { release = r; }) : { code: 0, stdout: "" });
  click("talk-choice-1");
  await settle();
  assert.equal(v.sending, true);
  draw(v);
  assert.ok(!S().clicks["talk-choice-2"], "while a send runs the choices wait");
  assert.ok(!S().clicks["talk-send"]);
  release({ code: 1, stdout: "", stderr: "hc: no such terminal t1\nmore" });
  await settle();
  assert.equal(v.sending, false);
  assert.equal(v.talkNote.text, "Not sent: hc: no such terminal t1");
  assert.equal(v.talkNote.ok, false);
  const ids = draw(v);
  assert.ok(ids.includes("talk-choice-2"), "the buttons are back");
  // a send that throws says so too
  S().execFn = (cmd) => (cmd === "env" ? Promise.reject(new Error("exec timed out")) : { code: 0, stdout: "" });
  click("talk-choice-2");
  await settle();
  assert.equal(v.talkNote.text, "Not sent: exec timed out");
});

test("Go to its terminal focuses that terminal and flips to the Agent view", async () => {
  const v = await talkView();
  v.openTalk("t1");
  draw(v);
  click("talk-goto");
  assert.deepEqual(S().runs, [["agent.focus", { terminal: "t1" }], ["viewbar.agent"]]);
  assert.deepEqual(sends(), []);
});
