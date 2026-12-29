// The artifact view's pure decisions: keys -> Chrome events, zoom steps, the three kinds of pixels, menu placement,
// the frame stack, the line reader, the right-click rows.
import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../../home/mods/artifact-view/logic.js";

test("modifierBits: alt 1, ctrl 2, meta 4, shift 8", () => {
  assert.equal(L.modifierBits({}), 0);
  assert.equal(L.modifierBits(undefined), 0);
  assert.equal(L.modifierBits({ alt: true }), 1);
  assert.equal(L.modifierBits({ control: true }), 2);
  assert.equal(L.modifierBits({ platform: true }), 4);
  assert.equal(L.modifierBits({ shift: true }), 8);
  assert.equal(L.modifierBits({ control: true, shift: true, alt: true }), 11);
});

test("chordParts reads a claimed chord", () => {
  assert.deepEqual(L.chordParts("tab"), { name: "tab", bits: 0 });
  assert.deepEqual(L.chordParts("ctrl-shift-left"), { name: "left", bits: 10 });
  assert.deepEqual(L.chordParts("shift-tab"), { name: "tab", bits: 8 });
});

test("keyEvents: rawKeyDown, a char for Enter and plain Space, keyUp", () => {
  const types = (name, m) => L.keyEvents(name, m).map((e) => e.type);
  assert.deepEqual(types("left"), ["rawKeyDown", "keyUp"]);
  assert.deepEqual(types("enter"), ["rawKeyDown", "char", "keyUp"]);
  assert.equal(L.keyEvents("enter")[1].text, "\r");
  assert.deepEqual(types("space", 0), ["rawKeyDown", "char", "keyUp"]);
  assert.equal(L.keyEvents("space", 0)[1].text, " ");
  assert.deepEqual(types("space", 2), ["rawKeyDown", "keyUp"], "Ctrl+Space types nothing");
  const [down] = L.keyEvents("pagedown", 8);
  assert.deepEqual(down, { type: "rawKeyDown", key: "PageDown", code: "PageDown", windowsVirtualKeyCode: 34, modifiers: 8 });
  assert.deepEqual(L.keyEvents("nope"), []);
  for (const c of L.CLAIMED) assert.ok(L.keyEvents(L.chordParts(c).name).length, `${c} has events`);
});

test("editCommand and ctrlKeyEvents", () => {
  assert.equal(L.editCommand("a"), "selectAll");
  assert.equal(L.editCommand("C"), "copy");
  assert.equal(L.editCommand("x"), "cut");
  assert.equal(L.editCommand("z"), "undo");
  assert.equal(L.editCommand("y"), "redo");
  assert.equal(L.editCommand("q"), null);
  assert.equal(L.editCommand(undefined), null);
  const [down, up] = L.ctrlKeyEvents("a", 2);
  assert.deepEqual(down, { type: "rawKeyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, commands: ["selectAll"] });
  assert.equal(up.type, "keyUp");
  assert.equal(L.ctrlKeyEvents("q", 2)[0].commands, undefined);
  assert.deepEqual(L.ctrlKeyEvents("ab"), []);
});

test("zoom steps: in, out, the ends, and values between steps", () => {
  assert.deepEqual(L.ZOOM_STEPS, [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]);
  assert.equal(L.zoomIn(1), 1.1);
  assert.equal(L.zoomOut(1), 0.9);
  assert.equal(L.zoomIn(3), 3);
  assert.equal(L.zoomOut(0.5), 0.5);
  assert.equal(L.zoomIn(1.2), 1.25);
  assert.equal(L.zoomOut(1.2), 1.1);
  assert.equal(L.zoomIn("junk"), 1.1, "an unreadable zoom is 100%");
  assert.equal(L.normZoom(9), 1);
  assert.equal(L.normZoom("1.5"), 1.5);
  assert.equal(L.zoomLabel(1), "100%");
  assert.equal(L.zoomLabel(0.67), "67%");
  assert.equal(L.zoomLabel(1.25), "125%");
});

test("pixels at Herdr zoom 1.4: a 995x640 window-px frame is drawn at 711x457 script px", () => {
  assert.deepEqual(L.frameBox({ w: 995, h: 640 }, 1.4), { w: 711, h: 457 });
  assert.deepEqual(L.frameBox({ w: 995, h: 640 }, 1), { w: 995, h: 640 });
  assert.deepEqual(L.frameBox({ w: 995, h: 640 }, undefined), { w: 995, h: 640 });
  assert.deepEqual(L.frameBox({ w: 995, h: 640 }, 0), { w: 995, h: 640 });
  assert.ok(Math.abs(L.frameBox({ w: 995, h: 640 }, 1.4).w * 1.4 - 995) < 1.4, "within rounding of the window px");
});

test("sizeToSend rounds to whole window px and rejects nonsense", () => {
  assert.deepEqual(L.sizeToSend({ width: 994.6, height: 640.2 }), { w: 995, h: 640 });
  assert.equal(L.sizeToSend({ width: 0, height: 5 }), null);
  assert.equal(L.sizeToSend(null), null);
  assert.equal(L.sizeToSend({ width: "x", height: 1 }), null);
  assert.equal(L.sameSize({ w: 1, h: 2 }, { w: 1, h: 2 }), true);
  assert.equal(L.sameSize({ w: 1, h: 2 }, { w: 1, h: 3 }), false);
  assert.equal(L.sameSize(null, { w: 1, h: 3 }), false);
});

test("menuPlace keeps the menu inside the area at every edge", () => {
  const m = { w: 200, h: 150 }, a = { w: 700, h: 450 };
  assert.deepEqual(L.menuPlace({ x: 100, y: 100 }, m, a), { x: 100, y: 100 });
  assert.deepEqual(L.menuPlace({ x: 690, y: 100 }, m, a), { x: 500, y: 100 }, "right edge");
  assert.deepEqual(L.menuPlace({ x: 100, y: 440 }, m, a), { x: 100, y: 300 }, "bottom edge");
  assert.deepEqual(L.menuPlace({ x: 699, y: 449 }, m, a), { x: 500, y: 300 }, "corner");
  assert.deepEqual(L.menuPlace({ x: -5, y: -9 }, m, a), { x: 0, y: 0 }, "above or left of the area");
  assert.deepEqual(L.menuPlace({ x: 10, y: 10 }, { w: 800, h: 600 }, a), { x: 0, y: 0 }, "a menu larger than the area starts at its corner");
  assert.deepEqual(L.menuPlace(null, m, a), { x: 0, y: 0 });
});

test("the right-click rows, in order: Copy, Paste, Select all, line, Reload, Open in Chrome", () => {
  const rows = L.menuRows({ clipboardText: "x", hasUrl: true });
  assert.deepEqual(rows.map((r) => r.label ?? "-"), ["Copy", "Paste", "Select all", "-", "Reload", "Open in Chrome"]);
  assert.deepEqual(rows.map((r) => r.id), ["copy", "paste", "selectall", "sep", "reload", "chrome"]);
  assert.deepEqual(rows.filter((r) => r.hint).map((r) => r.hint), ["Ctrl C", "Ctrl V", "Ctrl A", "Ctrl R"]);
  assert.equal(rows[1].disabled, false);
  const empty = L.menuRows({ clipboardText: "", hasUrl: false });
  assert.equal(empty[1].disabled, true);
  assert.ok(empty[1].tip);
  assert.equal(empty.some((r) => r.id === "chrome"), false, "no url: no Open in Chrome");
  assert.equal(L.menuRows().length, 5);
});

test("menuSize and menuStep: the arrows skip the line and dim rows and wrap", () => {
  const rows = L.menuRows({ clipboardText: "", hasUrl: true });
  assert.deepEqual(L.menuSize(rows), { w: L.MENU_W, h: 5 * L.ROW_H + L.SEP_H + 2 * L.MENU_PAD });
  assert.equal(L.menuStep(rows, 0, 1), 2, "Paste is dim");
  assert.equal(L.menuStep(rows, 2, 1), 4, "the line is skipped");
  assert.equal(L.menuStep(rows, 5, 1), 0, "wraps");
  assert.equal(L.menuStep(rows, 0, -1), 5);
});

test("selectBox: window px to script px, below the field or above when there is no room", () => {
  const msg = { rect: { x: 140, y: 140, w: 70, h: 28 }, options: [{ label: "a" }, { label: "b", group: "G" }] };
  const below = L.selectBox(msg, { w: 700, h: 450 }, 1.4);
  assert.equal(below.x, 100); assert.equal(below.y, 100 + 20 + 2); assert.equal(below.w, 160);
  const low = L.selectBox({ ...msg, rect: { x: 140, y: 600, w: 70, h: 28 } }, { w: 700, h: 450 }, 1.4);
  assert.ok(low.y + low.h <= 600 / 1.4, "opens upward");
  const edge = L.selectBox({ ...msg, rect: { x: 900, y: 10, w: 70, h: 28 } }, { w: 700, h: 450 }, 1.4);
  assert.equal(edge.x, 700 - 160, "kept inside on the right");
});

test("the frame stack: a new frame is underneath; at most 3 stacked", () => {
  const f = (n) => ({ file: `f${n}.jpg`, w: 10, h: 10 });
  let s = L.emptyFrames();
  s = L.pushFrame(s, f(1));
  assert.deepEqual(s, { frames: [], incoming: f(1) });
  s = L.promote(s);
  assert.deepEqual(s, { frames: [f(1)], incoming: null });
  assert.equal(L.promote(s), s, "nothing incoming: unchanged");
  s = L.pushFrame(s, f(2));
  s = L.pushFrame(s, f(3));
  assert.deepEqual(s, { frames: [f(1), f(2)], incoming: f(3) }, "a frame that arrives before the timer promotes the one before it");
  s = L.pushFrame(L.pushFrame(L.pushFrame(s, f(4)), f(5)), f(6));
  assert.equal(s.frames.length, L.STACK);
  assert.deepEqual(s.frames.map((x) => x.file), ["f3.jpg", "f4.jpg", "f5.jpg"]);
  assert.equal(s.incoming.file, "f6.jpg");
  const before = { frames: [], incoming: null };
  L.pushFrame(before, f(1));
  assert.deepEqual(before, { frames: [], incoming: null }, "the reducer does not change its input");
});

test("splitLines keeps the unfinished tail; parseMessage drops a bad line", () => {
  assert.deepEqual(L.splitLines('{"t":"a"}\n{"t":"b"}\n{"t"'), { lines: ['{"t":"a"}', '{"t":"b"}'], rest: '{"t"' });
  assert.deepEqual(L.splitLines("\n\nx\n"), { lines: ["x"], rest: "" });
  assert.deepEqual(L.splitLines(""), { lines: [], rest: "" });
  assert.deepEqual(L.parseMessage('{"t":"ping"}'), { t: "ping" });
  assert.equal(L.parseMessage("not json"), null);
  assert.equal(L.parseMessage('{"x":1}'), null);
  assert.equal(L.parseMessage("[1]"), null);
  assert.equal(L.parseMessage("null"), null);
});

test("foldBurst: of several frames only the newest, after the other messages", () => {
  const msgs = [{ t: "frame", file: "1" }, { t: "title", title: "T" }, { t: "frame", file: "2" }, { t: "loaded" }];
  assert.deepEqual(L.foldBurst(msgs), [{ t: "title", title: "T" }, { t: "loaded" }, { t: "frame", file: "2" }]);
  assert.deepEqual(L.foldBurst([]), []);
});

test("copiedNote counts characters, not bytes", () => {
  assert.equal(L.copiedNote("hello"), "Copied to the clipboard (5 characters)");
  assert.equal(L.copiedNote("héé"), "Copied to the clipboard (3 characters)");
});
