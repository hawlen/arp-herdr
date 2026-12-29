// Story: what the builder does, from the stream of state changes (design section 5). Pure ECMAScript: no Herdr,
// no node, no clock of its own (every call is handed `now`), so the same events always give the same picture.
//
//   One act at a time, each at least MIN_MS (shorter is a flicker).
//   A queue over MAX_QUEUE merges reads into one "look around" and drops the oldest, and acts older than SKIP_MS
//   are skipped when newer ones wait, so the picture is never more than about 10 s behind the terminal.
//   A change of scene (another part) must be asked for SCENE_MS, unless the act is a test, a commit or a question
//   to the person: an agent that alternates read and edit would otherwise make the builder run back and forth.
//   Walking picks one of four directions from the move and takes time by distance.
//
// bands(n): the opacity loops that play an n-frame cycle forward and back with no redraw (design section 9).

export const MIN_MS = 1200;
export const MAX_QUEUE = 8;
export const SCENE_MS = 8000;
export const SKIP_MS = 6000; // a waiting act older than this is skipped when a newer one waits
export const QUIET_MS = 20000; // no event for this long: the builder sits on the bench
export const WALK_MIN_MS = 300;
export const WALK_MAX_MS = 2500;
export const SPEED = 90; // kit pixels a second

const URGENT = new Set(["test", "commit", "ask"]);
const ANIM = { write: "work", read: "look", test: "look", build: "work", commit: "work", run: "idle", web: "look", think: "idle", ask: "ask", idle: "idle", fail: "idle", rest: "rest" };
export const ACTS = Object.keys(ANIM);

/** The pose of an act; anything unknown stands still (a neutral pose). */
export function animOf(act) {
  return Object.prototype.hasOwnProperty.call(ANIM, act) ? ANIM[act] : "idle";
}

/** Where an act wants the builder (a kit slot), or null: stay where he is. */
export function targetOf(ev) {
  if (!ev) return null;
  switch (ev.act) {
    case "write": return ev.slot || "plot";
    case "read": return ev.merged ? null : ev.slot || "plot"; // outside every component: the drawing table, on the plot
    case "test": return "fence"; // walks the fence line
    case "build": return "plot"; // the mixer
    case "commit": return "roof";
    case "ask": return "fence"; // at the gate, facing the person
    case "rest": return "plot"; // the bench
    default: return null;
  }
}

/** One of dl, dr, ul, ur from a move in kit pixels (y grows downwards). */
export function dirOf(dx, dy) {
  return (dy < 0 ? "u" : "d") + (dx < 0 ? "l" : "r");
}

/** The slot a component sits in, from an assignment ({slots: {slot: {parts: [{id}]}}}); the first one if it spans. */
export function slotOfComponent(assignment, componentId) {
  if (!componentId || !assignment || !assignment.slots || typeof assignment.slots !== "object") return null;
  for (const slot of Object.keys(assignment.slots)) {
    const parts = assignment.slots[slot] && assignment.slots[slot].parts;
    if (Array.isArray(parts) && parts.some((p) => p && p.id === componentId)) return slot;
  }
  return null;
}

/** A state file (section 12) as a director event, or null when it says nothing new. */
export function eventOf(state, assignment) {
  if (!state || typeof state !== "object" || typeof state.act !== "string") return null;
  const at = Number.isFinite(state.since) ? state.since : Number.isFinite(state.at) ? state.at : null;
  return {
    act: state.act,
    slot: slotOfComponent(assignment, state.component),
    path: typeof state.path === "string" ? state.path : null,
    at,
  };
}

export function createDirector(opts = {}) {
  return {
    spots: opts.spots && typeof opts.spots === "object" ? opts.spots : {},
    home: opts.home || "plot",
    queue: [],
    cur: null,
    at: opts.home || "plot",
    dir: "dl",
    pending: null,
    lastEventAt: null,
    seq: 0,
  };
}

const same = (a, b) => a && b && a.act === b.act && (a.slot || null) === (b.slot || null) && !a.merged && !b.merged;

/** A new event. Returns true when it changed what waits. */
export function push(d, ev, now) {
  if (!ev || typeof ev.act !== "string" || !ev.act) return false;
  const at = Number.isFinite(ev.at) ? Math.min(ev.at, now) : now;
  const e = { act: ev.act, slot: ev.slot || null, path: ev.path || null, at, latest: at, merged: 0 };
  d.lastEventAt = now;
  const last = d.queue.length ? d.queue[d.queue.length - 1] : d.cur ? d.cur.ev : null;
  if (same(last, e)) { // the same act goes on: nothing new to show, only fresher
    last.latest = Math.max(last.latest, at);
    return false;
  }
  d.queue.push(e);
  if (d.queue.length > MAX_QUEUE) compact(d);
  return true;
}

// Reads next to each other become one "look around" where he stands; then the oldest go until the queue fits.
function compact(d) {
  const q = [];
  for (const e of d.queue) {
    const prev = q[q.length - 1];
    if (prev && prev.act === "read" && e.act === "read") {
      if (!prev.merged) q[q.length - 1] = { ...prev, slot: null, merged: 1 };
      const m = q[q.length - 1];
      m.merged++;
      m.latest = Math.max(m.latest, e.latest);
    } else q.push(e);
  }
  while (q.length > MAX_QUEUE) {
    const i = q.findIndex((e) => !URGENT.has(e.act));
    q.splice(i >= 0 && i < q.length - 1 ? i : 0, 1);
  }
  d.queue = q;
}

function walkMs(d, from, to, lagging) {
  const a = d.spots[from];
  const b = d.spots[to];
  if (!a || !b) return { ms: WALK_MIN_MS, dx: 0, dy: 1 };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let ms = (Math.hypot(dx, dy) / SPEED) * 1000;
  if (lagging) ms /= 2;
  return { ms: Math.round(Math.max(WALK_MIN_MS, Math.min(WALK_MAX_MS, ms))), dx, dy };
}

function moveTo(d, target, now, lagging) {
  if (!target || target === d.at) return null;
  const w = walkMs(d, d.at, target, lagging);
  const walk = { from: d.at, to: target, start: now, ms: w.ms };
  d.dir = dirOf(w.dx, w.dy);
  d.at = target;
  d.pending = null;
  return walk;
}

function play(d, e, now) {
  const target = targetOf(e);
  const lagging = now - e.latest > 3000;
  let walk = null;
  if (target && target === d.at) d.pending = null;
  else if (target) {
    if (!d.cur || URGENT.has(e.act) || e.act === "rest") walk = d.cur ? moveTo(d, target, now, lagging) : (d.at = target, null);
    else {
      if (!d.pending || d.pending.target !== target) d.pending = { target, since: e.at };
      if (now - d.pending.since >= SCENE_MS) walk = moveTo(d, target, now, lagging);
    }
  }
  d.cur = { ev: e, act: e.act, anim: animOf(e.act), start: now, walk, until: now + (walk ? walk.ms : 0) + MIN_MS };
  d.seq++;
}

/** Moves the picture on to `now`. Returns true when the pose changed (the view then rebuilds its model). */
export function advance(d, now) {
  let changed = false;
  const c = d.cur;
  if (c && c.walk && now >= c.walk.start + c.walk.ms) {
    c.walk = null;
    changed = true;
  }
  if (d.queue.length && (!d.cur || now >= d.cur.until)) {
    // skip ahead: an old act is not worth showing when a newer one waits
    while (d.queue.length > 1 && now - d.queue[0].latest > SKIP_MS) d.queue.shift();
    play(d, d.queue.shift(), now);
    return true;
  }
  if (!d.queue.length && d.cur) {
    // a scene asked for long enough, with nothing else asked since: go there now
    if (d.pending && now - d.pending.since >= SCENE_MS && targetOf(d.cur.ev) === d.pending.target && !d.cur.walk) {
      d.cur.walk = moveTo(d, d.pending.target, now, false);
      d.cur.until = Math.max(d.cur.until, now + (d.cur.walk ? d.cur.walk.ms : 0) + MIN_MS);
      d.seq++;
      return true;
    }
    if (d.lastEventAt != null && now - d.lastEventAt >= QUIET_MS && d.cur.act !== "rest") {
      play(d, { act: "rest", slot: null, path: null, at: now, latest: now, merged: 0 }, now);
      return true;
    }
  }
  return changed;
}

/** When `advance` next has something to do (absolute ms), or null. */
export function nextDue(d, now) {
  const due = [];
  const c = d.cur;
  if (c && c.walk) due.push(c.walk.start + c.walk.ms);
  if (d.queue.length) due.push(c ? c.until : now);
  else if (c) {
    if (d.pending && targetOf(c.ev) === d.pending.target) due.push(d.pending.since + SCENE_MS);
    if (d.lastEventAt != null && c.act !== "rest") due.push(d.lastEventAt + QUIET_MS);
  }
  return due.length ? Math.max(now, Math.min(...due)) : null;
}

/** What the builder shows now. */
export function pose(d, now) {
  const c = d.cur;
  const walking = Boolean(c && c.walk && now < c.walk.start + c.walk.ms);
  return {
    act: c ? c.act : "idle",
    anim: walking ? "walk" : c ? c.anim : "idle",
    dir: d.dir,
    slot: d.at,
    from: walking ? c.walk.from : null,
    walkMs: walking ? Math.max(16, c.walk.start + c.walk.ms - now) : 0,
    seq: d.seq,
  };
}

/** How far behind the terminal the picture is: 0 when nothing newer than what is shown has arrived. */
export function behind(d, now) {
  if (!d.queue.length || !d.cur) return 0;
  return Math.max(0, now - d.cur.ev.latest);
}

// ---- the band trick ---------------------------------------------------------------------------------------
// A loop swings a value from `from` to `to` and back (linear easing), and Herdr clamps opacity into 0..1. Over one
// swing the phase s runs 0 -> 1. Frame i owns the band [a_i, b_i): the end frames get half a band, because a
// forward-and-back cycle shows them on both sides of each turn (0 1 .. n-1 n-1 .. 1 0 0 ..), so every frame is shown
// for the same time. The outer loop rises steeply through a_i (1 + K(s - a)), the inner falls through b_i (K(b - s));
// nested, the frame shows only inside its band. Steep K keeps the cross-fade at a boundary to 1/K of a swing, and
// K = SHARP * 2(n - 1) (SHARP = 512) makes every from/to a whole number. The first frame needs no outer loop, the last no inner one.

export const SHARP = 512; // the cross-fade at a boundary lasts 1/(1024(n - 1)) of a swing: under a millisecond

export function bands(n) {
  const N = Math.floor(Number(n));
  if (!(N >= 2)) return [{ a: 0, b: 1, outer: null, inner: null }];
  const W = 2 * (N - 1);
  const K = SHARP * W;
  const out = [];
  for (let i = 0; i < N; i++) {
    const a = i === 0 ? 0 : (2 * i - 1) / W;
    const b = i === N - 1 ? 1 : (2 * i + 1) / W;
    out.push({
      a,
      b,
      outer: i === 0 ? null : { from: Math.round(1 - K * a), to: Math.round(1 + K * (1 - a)) },
      inner: i === N - 1 ? null : { from: Math.round(K * b), to: Math.round(K * (b - 1)) },
    });
  }
  return out;
}

/** The loop period (there and back) for n frames of `ms` each: 2(n - 1) frame times. */
export function bandPeriod(n, ms) {
  const N = Math.floor(Number(n));
  const m = Number(ms) > 0 ? Number(ms) : 120;
  return N >= 2 ? Math.max(100, Math.round(2 * (N - 1) * m)) : 1000;
}

/** Which frame a forward-and-back cycle shows at step k (the "tick" fallback): 0 1 .. n-1 .. 1 0 1 .. */
export function pingpong(n, k) {
  const N = Math.floor(Number(n));
  if (!(N >= 2)) return 0;
  const W = 2 * (N - 1);
  const p = ((Math.floor(k) % W) + W) % W;
  return p < N ? p : W - p;
}
