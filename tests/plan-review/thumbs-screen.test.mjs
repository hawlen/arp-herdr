// The "server not running" screen with a miniature of every plan: what it draws, what a click does, the generator loop.
// main.js runs under stand-in UI modules (stub-loader.mjs); a click is the handler the draw registered for an id.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("./stub-loader.mjs", import.meta.url);
const { default: PlanReview } = await import("../../home/mods/plan-review/main.js");
const { THUMB_MAX_SHOWN } = await import("../../home/mods/plan-review/thumbs.js");
const { SCOPE_KEY } = await import("../../home/mods/plan-review/scopes.js");

const S = () => globalThis.__stub;
const HEX = "0123456789abcdef01234567";
const card = (i) => ({ key: `p${i}`, title: `Plan ${i}`, sub: "v1 · 12 Dec", thumb: `data/plan-review/thumbs/${HEX}.png`, letter: "P", kind: i % 3 === 0 ? "agent" : i % 3 === 1 ? "space" : "general", tip: `Plan ${i}\n~/x` });
const cardsOf = (n) => Array.from({ length: n }, (_v, i) => card(i));
const cxOf = () => { const cx = { notified: 0, sleeps: [], stop_propagation() {}, notify() { cx.notified++; }, spawn: (f) => f(cx), timer: { after: (ms, f) => { cx.sleeps.push(ms); f(); } } }; return cx; };
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

// A view made without init(): the fields the methods use, and fakes for what would reach a server.
const make = (o = {}) => {
  Object.assign(globalThis.__stub, { execs: [], execQueue: [], calls: {}, reads: [], files: {}, clicks: {}, kids: [], images: [], shared: {}, focused: null, panes: [], spaces: [] });
  const v = Object.create(PlanReview.prototype);
  const log = { start: 0, retry: 0, opened: [], scopes: [], healthy: false, healthCalls: 0, startMakesHealthy: true };
  Object.assign(v, {
    home: "/tmp/stub-home", windowed: false, fixed: null, scope: "session", openKey: null, newPlan: null, pointers: new Map(), registry: { plans: [] }, docs: new Map(),
    install: { home: "/store", port: 4620, start: { command: "x", args: [], cwd: null } },
    server: { down: true, starting: false, error: null },
    thumbs: { cards: cardsOf(3), sig: "", madeAt: "", opening: null, running: false, wanted: false, listSig: null },
    log,
  }, o);
  v.touch = (cx) => cx.notify();
  v.wakeHost = () => {};
  v.apiFor = async () => ({ health: async () => { log.healthCalls++; if (!log.healthy) throw new Error("down"); return {}; } });
  v.startServer = async () => { log.start++; if (log.startMakesHealthy) log.healthy = true; };
  v.refreshScoped = async () => {};
  const retry = v.retry;
  v.retry = (cx) => { log.retry++; return retry.call(v, cx); };
  const openScoped = v.openScoped;
  v.openScoped = (k, cx) => { log.opened.push(k); return openScoped.call(v, k, cx); };
  const setScope = v.setScope;
  v.setScope = (s, cx) => { log.scopes.push(s); return setScope.call(v, s, cx); };
  return v;
};
const draw = (v) => { S().clicks = {}; S().kids = []; return v.serverDown(v.colors()); };
const ids = (re) => Object.keys(S().clicks).filter((k) => re.test(k));
const click = (id, cx = cxOf()) => { const h = S().clicks[id]; assert.equal(typeof h, "function", `nothing clickable drawn with id ${id}; drawn: ${Object.keys(S().clicks).join(", ")}`); h({}, cx); return cx; };

// ---- a. what is drawn
test("a: with cards and the server down, one clickable card per plan, and the two buttons", () => {
  const v = make();
  draw(v);
  assert.deepEqual(ids(/^plan-thumb-/), ["plan-thumb-0", "plan-thumb-1", "plan-thumb-2"]);
  assert.ok(S().clicks["start-server"] && S().clicks.retry);
  assert.deepEqual(S().images, Array(3).fill(`data/plan-review/thumbs/${HEX}.png`), "each picture is drawn from the card's own path");
  assert.ok(S().kids.includes("Click a plan to start the server and open it."));
  assert.ok(S().kids.includes("Plan 1") && S().kids.includes("v1 · 12 Dec") && S().kids.includes("Space"));
});

test("a: no cards: the old screen, no plan-thumb id", () => {
  const v = make();
  v.thumbs.cards = [];
  draw(v);
  assert.deepEqual(ids(/^plan-thumb-/), []);
  assert.ok(S().clicks["start-server"] && S().clicks.retry);
  assert.ok(S().kids.some((k) => typeof k === "string" && /agent-plan-review is not answering/.test(k)), "the old sentence");
});

test("a: a windowed or a fixed view draws no card even with cards", () => {
  for (const o of [{ windowed: true }, { fixed: "term-1" }]) {
    const v = make(o);
    draw(v);
    assert.deepEqual(ids(/^plan-thumb-/), [], JSON.stringify(o));
    assert.ok(S().clicks.retry);
  }
});

test("a: a card without a picture draws its letter; the error text and the missing start command show", () => {
  const v = make();
  v.thumbs.cards = [{ ...card(0), thumb: "", letter: "Q" }];
  v.server.error = "port in use";
  draw(v);
  assert.ok(S().kids.includes("Q") && S().kids.includes("port in use"));
  assert.deepEqual(S().images, []);
  v.server.error = null;
  v.install = { home: "/store", port: 1, start: null };
  draw(v);
  assert.equal(S().clicks["start-server"], undefined, "no Start button when the view cannot start it");
  assert.ok(S().kids.some((k) => typeof k === "string" && /Run `agent-plan-review serve`/.test(k)));
});

test("a: while a card is opening its picture says Starting", () => {
  const v = make();
  draw(v);
  assert.ok(!S().kids.includes("Starting…"));
  v.thumbs.opening = "p1";
  draw(v);
  assert.ok(S().kids.includes("Starting…"));
});

// ---- b. the cap
test("b: more than THUMB_MAX_SHOWN cards: only that many, and the line about the older ones", () => {
  const v = make();
  v.thumbs.cards = cardsOf(THUMB_MAX_SHOWN + 7);
  draw(v);
  const got = ids(/^plan-thumb-/);
  assert.equal(got.length, THUMB_MAX_SHOWN);
  assert.ok(got.includes(`plan-thumb-${THUMB_MAX_SHOWN - 1}`) && !got.includes(`plan-thumb-${THUMB_MAX_SHOWN}`));
  assert.ok(S().kids.includes("7 older plans are in the All list once the server runs."));
  v.thumbs.cards = cardsOf(THUMB_MAX_SHOWN);
  draw(v);
  assert.ok(!S().kids.some((k) => typeof k === "string" && /older plans/.test(k)));
});

// ---- c. a draw is cheap
test("c: drawing 60 cards reads no file, runs no command and asks Herdr for no list", () => {
  const v = make();
  v.thumbs.cards = cardsOf(60);
  const c = v.colors();
  S().calls = {}; S().execs = [];
  S().clicks = {}; S().kids = [];
  v.serverDown(c);
  assert.equal(ids(/^plan-thumb-/).length, 60);
  for (const n of ["readTextFile", "exec", "agents", "terminals", "panes", "spaces", "focused", "layout"]) assert.equal(S().calls[n] ?? 0, 0, `${n} was called during the draw`);
  assert.equal(S().execs.length, 0);
});

// ---- d. the click
test("d: another agent's plan while scope is session: the server starts once, scope becomes all, that plan opens", async () => {
  const v = make();
  S().focused = { terminal: "t1" };
  v.pointers.set("t1", { projectKey: "own", version: 1 });
  draw(v);
  const cx = click("plan-thumb-2");
  assert.equal(v.thumbs.opening, "p2", "marked as opening at once");
  await tick();
  assert.equal(v.log.start, 1);
  assert.equal(v.scope, "all");
  assert.deepEqual(v.log.opened, ["p2"]);
  assert.equal(v.openKey, "p2");
  assert.equal(v.server.down, false);
  assert.equal(v.thumbs.opening, null);
  assert.equal(S().shared[SCOPE_KEY], "all");
  assert.ok(cx.notified > 0);
});

test("d: the focused session's own plan: scope stays session, nothing opened from the list, retry runs", async () => {
  const v = make();
  S().focused = { terminal: "t1" };
  v.pointers.set("t1", { projectKey: "p1", version: 2 });
  draw(v);
  click("plan-thumb-1");
  await tick();
  assert.equal(v.scope, "session");
  assert.deepEqual(v.log.opened, []);
  assert.equal(v.log.retry, 1);
  assert.equal(v.openKey, null);
  assert.equal(v.thumbs.opening, null);
});

test("d: the own plan while scope is all: switches back to session", async () => {
  const v = make({ scope: "all" });
  S().focused = { terminal: "t1" };
  v.pointers.set("t1", { projectKey: "p0", version: 2 });
  draw(v);
  click("plan-thumb-0");
  await tick();
  assert.equal(v.scope, "session");
  assert.deepEqual(v.log.opened, []);
  assert.equal(v.log.retry, 1);
});

// Space is in use: a plan of the focused space opens there; any other plan opens in All, the list that holds it.
const inSpaceView = () => {
  const v = make({ scope: "space" });
  S().focused = { terminal: "t1", space: "s1" };
  S().spaces = [{ id: "s1", name: "Proj", folder: "/x/proj" }];
  v.thumbs.cards = [{ ...card(0), cwd: "/x/proj" }, { ...card(1), cwd: "/x/proj" }, { ...card(2), cwd: "/x/proj" }, { ...card(4), cwd: "/x/other" }];
  return v;
};

test("d: scope space stays space for a plan of the focused space", async () => {
  const v = inSpaceView();
  draw(v);
  click("plan-thumb-1"); // kind space, folder of the focused space
  await tick();
  assert.equal(v.scope, "space");
  assert.deepEqual(v.log.scopes, []);
  assert.deepEqual(v.log.opened, ["p1"]);
});

test("d: scope space: an agent's plan, and a plan of another space, open in All", async () => {
  for (const [id, key] of [["plan-thumb-0", "p0"], ["plan-thumb-3", "p4"]]) {
    const v = inSpaceView();
    draw(v);
    click(id);
    await tick();
    assert.equal(v.scope, "all", key);
    assert.deepEqual(v.log.opened, [key]);
    assert.equal(v.openKey, key);
  }
});

// ---- e. the server does not come up
test("e: the server does not start: openKey stays null, opening is cleared, scope unchanged, the error is kept", async () => {
  const v = make();
  v.log.startMakesHealthy = false;
  v.startServer = async () => { v.log.start++; v.server.error = "The server did not start."; };
  draw(v);
  click("plan-thumb-1");
  assert.equal(v.thumbs.opening, "p1");
  await tick();
  assert.equal(v.log.start, 1);
  assert.equal(v.openKey, null);
  assert.equal(v.thumbs.opening, null);
  assert.equal(v.scope, "session");
  assert.deepEqual(v.log.opened, []);
  assert.equal(v.server.down, true);
  assert.equal(v.server.error, "The server did not start.");
});

test("e: no start command and the server is down: nothing opens, opening is cleared", async () => {
  const v = make();
  v.install = { home: "/store", port: 1, start: null };
  draw(v);
  click("plan-thumb-0");
  await tick();
  assert.equal(v.log.start, 0);
  assert.equal(v.openKey, null);
  assert.equal(v.thumbs.opening, null);
});

// ---- f. clicks that do nothing
test("f: a click while the server is starting, or while another card opens, does nothing", async () => {
  const v = make();
  draw(v);
  v.server.starting = true;
  click("plan-thumb-1");
  await tick();
  assert.equal(v.thumbs.opening, null);
  assert.equal(v.log.healthCalls, 0);
  v.server.starting = false;
  v.thumbs.opening = "p0";
  click("plan-thumb-2");
  await tick();
  assert.equal(v.thumbs.opening, "p0", "the first one is still the one opening");
  assert.equal(v.log.healthCalls, 0);
  assert.equal(v.log.start, 0);
  assert.deepEqual(v.log.opened, []);
});

test("f: a second click during the first open does not start twice", async () => {
  const v = make();
  draw(v);
  click("plan-thumb-1");
  click("plan-thumb-2");
  await tick();
  assert.equal(v.log.start, 1);
  assert.deepEqual(v.log.opened, ["p1"]);
});

// ---- g. stale down flag
test("g: the health check answers at once: the server is not started, the plan opens", async () => {
  const v = make();
  v.log.healthy = true;
  draw(v);
  click("plan-thumb-1");
  await tick();
  assert.equal(v.log.start, 0);
  assert.deepEqual(v.log.opened, ["p1"]);
  assert.equal(v.scope, "all");
  assert.equal(v.server.down, false);
});

// ---- the command that drives it without a pointer
test("openThumb with card N's key opens it (what the thumb-N command calls; the nextCommand loop itself needs init)", async () => {
  const v = make();
  v.log.healthy = true;
  v.openThumb(v.thumbs.cards[1].key, cxOf());
  await tick();
  assert.deepEqual(v.log.opened, ["p1"]);
});

// ---- h. the generator loop
const run = (made, pending, extra = {}) => ({ code: 0, stdout: `noise\n${JSON.stringify({ plans: 5, made, pending, busy: false, ...extra })}\n` });
const loopView = (o) => { const v = make(o); v.thumbs.cards = []; v.thumbs.wanted = true; return v; };

test("h: one round runs python3 with -I and the staged script under the app home", async () => {
  const v = loopView();
  S().execQueue = [run(0, 0)];
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 1);
  const [cmd, args, opts] = S().execs[0];
  assert.equal(cmd, "python3");
  assert.equal(args[0], "-I");
  assert.equal(args[1], "/tmp/stub-home/mods/plan-review/thumbs.py");
  assert.deepEqual(args.slice(2, 4), ["--store", "/store"]);
  assert.ok(args.includes("--bg") && args.includes("#101010"), "the theme colours go along");
  assert.equal(opts.timeout, 150000);
  assert.equal(v.thumbs.wanted, false);
  assert.equal(v.thumbs.running, false);
});

test("h: made 1 / pending 2 is followed by another run; made 0 / pending 3 stops after one", async () => {
  let v = loopView();
  S().execQueue = [run(1, 2), run(0, 0)];
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 2);
  v = loopView();
  S().execQueue = [run(0, 3), run(0, 3)];
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 1);
});

test("h: a machine that keeps reporting progress is cut at 20 runs per wake", async () => {
  const v = loopView();
  S().execQueue = Array.from({ length: 50 }, () => run(1, 5));
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 20);
});

test("h: busy: no second run, a wait of 3 s, the index is read again", async () => {
  const v = loopView();
  S().execQueue = [{ code: 0, stdout: '{"busy": true}\n' }, run(1, 1)];
  const cx = cxOf();
  await v.thumbRound(cx);
  assert.equal(S().execs.length, 1);
  assert.deepEqual(cx.sleeps, [3000]);
  assert.ok(S().reads.some((p) => p.endsWith("data/plan-review/thumbs/index.json")), "the index was read");
});

test("h: an exec that rejects is caught, and the next wake still runs", async () => {
  const v = loopView();
  S().execQueue = [new Error("spawn python3 ENOENT")];
  const err = console.error; let logged = 0; console.error = () => { logged++; };
  try { await v.thumbRound(cxOf()); } finally { console.error = err; }
  assert.equal(S().execs.length, 1);
  assert.equal(logged > 0, true, "logged");
  assert.equal(v.thumbs.running, false);
  v.thumbs.wanted = true;
  S().execQueue = [run(0, 0)];
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 2);
});

test("h: no install.home: exec is not called", async () => {
  const v = loopView();
  v.install = { home: null, port: 1, start: null };
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 0);
  assert.equal(v.thumbs.wanted, false);
});

test("h: not wanted: no run, only a read; a trigger that arrives during a run asks for one more", async () => {
  let v = loopView();
  v.thumbs.wanted = false;
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 0);
  assert.ok(S().reads.length > 0, "the index is still read");
  v = loopView();
  // a trigger (a pointer changed) arrives while the first run is going: its stdout is read after the run
  S().execQueue = [{ get stdout() { v.wantThumbs(); return '{"plans":1,"made":0,"pending":0,"busy":false}'; } }, run(0, 0)];
  await v.thumbRound(cxOf());
  assert.equal(S().execs.length, 2);
});

test("h: wantThumbs only sets the flag and wakes the loop; windowed or fixed views never want", () => {
  const v = make();
  v.thumbs.wanted = false;
  let woke = 0;
  v.thumbWaker = () => woke++;
  v.wantThumbs(); v.wantThumbs();
  assert.equal(v.thumbs.wanted, true);
  assert.equal(woke, 1, "the waker is used once");
  for (const o of [{ windowed: true }, { fixed: "t" }]) { const w = make(o); w.thumbs.wanted = false; w.wantThumbs(); assert.equal(w.thumbs.wanted, false); }
});

test("serverWentDown: asks for pictures only on the change from up to down", () => {
  const v = make();
  v.server.down = false;
  v.thumbs.wanted = false;
  v.serverWentDown();
  assert.equal(v.server.down, true);
  assert.equal(v.thumbs.wanted, true);
  v.thumbs.wanted = false;
  v.serverWentDown();
  assert.equal(v.thumbs.wanted, false);
});

// ---- i. readThumbs
const INDEX = "/tmp/stub-home/data/plan-review/thumbs/index.json";
const idxText = (titles) => JSON.stringify({ v: 1, madeAt: "2026-12-12T10:00:00Z", plans: titles.map((t, i) => ({ key: `k${i}`, title: t, name: "", cwd: "/home/tester/p", kind: "agent", version: 1, updatedAt: "2026-12-12T09:00:00Z", thumb: `data/plan-review/thumbs/${HEX}.png`, w: 480, h: 640 })) });

test("i: the same index twice replaces the cards once; a changed index replaces them", async () => {
  const v = make();
  v.thumbs.cards = []; v.thumbs.sig = "";
  S().files[INDEX] = idxText(["A", "B"]);
  const cx = cxOf();
  await v.readThumbs(cx);
  const first = v.thumbs.cards;
  assert.equal(first.length, 2);
  assert.equal(first[0].tip, "A\n~/p");
  assert.equal(v.thumbs.madeAt, "2026-12-12T10:00:00Z");
  const n = cx.notified;
  await v.readThumbs(cx);
  assert.equal(v.thumbs.cards, first, "the same array: not replaced");
  assert.equal(cx.notified, n, "no redraw");
  S().files[INDEX] = idxText(["A", "C"]);
  await v.readThumbs(cx);
  assert.notEqual(v.thumbs.cards, first);
  assert.equal(v.thumbs.cards[1].title, "C");
  assert.ok(cx.notified > n);
});

test("i: a missing or bad index leaves no cards and does not throw", async () => {
  const v = make();
  v.thumbs.cards = []; v.thumbs.sig = "";
  await v.readThumbs(cxOf());
  assert.deepEqual(v.thumbs.cards, []);
  S().files[INDEX] = "{not json";
  await v.readThumbs(cxOf());
  assert.deepEqual(v.thumbs.cards, []);
});
