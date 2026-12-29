// The Artifact tab's pictures (the owner, 2026-12-11): a miniature grows to four times its size while the pointer rests
// on it. The placement rule (logic.js zoomBox) and the mod's real hover / unhover / Space on stand-in UI modules.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
register("../next-steps/stub-loader.mjs", import.meta.url);
const { zoomBox, parseArtifacts } = await import("../../home/mods/artifacts/logic.js");
const { default: Artifacts } = await import("../../home/mods/artifacts/main.js");

const THUMB = { width: 112, height: 70 };

test("the picture is four times the miniature, from its corner", () => {
  assert.deepEqual(zoomBox({ x: 14, y: 60, ...THUMB }, { width: 900, height: 700 }), { x: 14, y: 60, w: 448, h: 280 });
});

test("near the bottom or the right edge it is moved to stay inside the view, never cut", () => {
  const low = zoomBox({ x: 14, y: 640, ...THUMB }, { width: 900, height: 700 });
  assert.deepEqual(low, { x: 14, y: 412, w: 448, h: 280 });
  assert.equal(low.y + low.h, 700 - 8);
  const right = zoomBox({ x: 700, y: 60, ...THUMB }, { width: 900, height: 700 });
  assert.equal(right.x + right.w, 900 - 8);
});

test("in a view too small for four times, it is as large as fits, in the same proportions", () => {
  const b = zoomBox({ x: 14, y: 60, ...THUMB }, { width: 300, height: 700 });
  assert.equal(b.w, 284);
  assert.ok(Math.abs(b.w / b.h - 112 / 70) < 0.02);
  assert.equal(zoomBox({ x: 0, y: 0, ...THUMB }, { width: 120, height: 80 }), null, "no room to be larger than it is");
  assert.equal(zoomBox(null, { width: 900, height: 700 }), null);
  assert.equal(zoomBox({ x: 0, y: 0, ...THUMB }, null), null);
});

test("the scanner's large picture comes through the parser", () => {
  const [a] = parseArtifacts(JSON.stringify([{ url: "https://claude.ai/artifact/x", title: "T", thumb: "data/artifacts/thumbs/k.png", big: "data/artifacts/thumbs/k.big.png" }]));
  assert.equal(a.big, "data/artifacts/thumbs/k.big.png");
  assert.equal(parseArtifacts(JSON.stringify([{ url: "u" }]))[0].big, "");
});

// ---- the mod's own handlers ------------------------------------------------------------------------------

const A = { url: "u1", title: "One", thumb: "data/artifacts/thumbs/a.png", big: "data/artifacts/thumbs/a.big.png" };
const B = { url: "u2", title: "Two", thumb: "data/artifacts/thumbs/b.png", big: "" };
const NOPIC = { url: "u3", title: "Doc", thumb: "", big: "" };
const view = () => {
  const p = Object.create(Artifacts.prototype);
  Object.assign(p, { zoom: null, pend: null, rootBox: { x: 100, y: 50, width: 1400, height: 980 }, size: null, rows: [A, B, NOPIC], sel: 0, typing: false });
  return p;
};
const cx = () => { const c = { n: 0, later: [], notify() { c.n++; }, stop_propagation() {}, timer: { after(_ms, fn) { c.later.push(fn); } } }; return c; };
const at = (x, y) => ({ bounds: { x, y, width: 112, height: 70 } });

test("the pointer rests on a miniature: its picture grows from the miniature's own place, with the large render", () => {
  const p = view(), c = cx();
  p.hover(A, at(114, 150), c);
  assert.equal(p.zoom, null, "not before it has rested there");
  assert.equal(c.later.length, 1);
  p.hover(A, at(114, 150), c);
  assert.equal(c.later.length, 1, "more moves on the same miniature start nothing new");
  c.later[0](c);
  assert.deepEqual({ ...p.zoom }, { url: "u1", src: A.big, held: false, x: 14, y: 100, w: 448, h: 280 });
  assert.equal(c.n, 1);
  p.unhover(A, c);
  assert.equal(p.zoom, null, "the pointer left: small again");
});

test("moving across the list shows nothing; only the miniature the pointer stops on grows", () => {
  const p = view(), c = cx();
  p.hover(A, at(114, 150), c);
  p.unhover(A, c);
  p.hover(B, at(114, 240), c);
  c.later.forEach((fn) => fn(c));
  assert.equal(p.zoom.url, "u2");
  assert.equal(p.zoom.src, B.thumb, "no large render yet: the miniature's own file until the scanner made one");
  assert.equal(p.zoom.y, 190);
});

test("a row without a picture never grows", () => {
  const p = view(), c = cx();
  p.hover(NOPIC, at(114, 330), c);
  assert.equal(c.later.length, 0);
  assert.equal(p.zoom, null);
});

test("Space holds the selected row's picture large; the pointer leaving does not take it away; Space again does", () => {
  const p = view(), c = cx();
  p.toggleZoom();
  assert.equal(p.zoom.url, "u1");
  assert.equal(p.zoom.held, true);
  assert.equal(p.zoom.w, 448);
  p.unhover(A, c);
  assert.equal(p.zoom.url, "u1", "held: it stays");
  p.key({ keystroke: "down" }, c);
  assert.equal(p.zoom.url, "u2", "the arrows flip through the pictures");
  p.key({ keystroke: "down" }, c);
  assert.equal(p.zoom, null, "a row without a picture shows none");
  p.sel = 0;
  p.key({ keystroke: "space" }, c);
  assert.equal(p.zoom.url, "u1");
  p.key({ keystroke: "space" }, c);
  assert.equal(p.zoom, null);
});
