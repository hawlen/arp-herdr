// The artifact view's decisions, pure (no Herdr imports): node tests load it.
//   keys -> Chrome key events, page zoom steps, pixel sizes, menu placement, the frame stack, the line reader.
// Three kinds of pixels (PROTOCOL.md "Sizes"): window px (mouse events, on_size_change), script px (what a mod
// writes in .w() / .h(): window px / Herdr's zoom), device px (never seen here).

export const STACK = 3; // frames kept drawn under the newest, so a frame still loading never shows as a blank

// GPUI key name -> [DOM key, DOM code, Windows virtual key]
export const KEYS = {
  enter: ["Enter", "Enter", 13], backspace: ["Backspace", "Backspace", 8], tab: ["Tab", "Tab", 9], escape: ["Escape", "Escape", 27],
  delete: ["Delete", "Delete", 46], left: ["ArrowLeft", "ArrowLeft", 37], up: ["ArrowUp", "ArrowUp", 38], right: ["ArrowRight", "ArrowRight", 39],
  down: ["ArrowDown", "ArrowDown", 40], home: ["Home", "Home", 36], end: ["End", "End", 35], pageup: ["PageUp", "PageUp", 33],
  pagedown: ["PageDown", "PageDown", 34], space: [" ", "Space", 32], insert: ["Insert", "Insert", 45],
  f1: ["F1", "F1", 112], f5: ["F5", "F5", 116], f12: ["F12", "F12", 123],
};

// GPUI's focus navigation takes these before a mod's on_key_down: claimed in the view's own key context.
export const CLAIMED = ["tab", "shift-tab", "up", "down", "left", "right", "shift-up", "shift-down", "shift-left", "shift-right",
  "ctrl-left", "ctrl-right", "ctrl-shift-left", "ctrl-shift-right", "home", "end", "pageup", "pagedown", "escape", "enter"];

// Ctrl + letter -> the editing command Chrome runs for it (CDP `commands`).
export const EDIT = { a: "selectAll", c: "copy", x: "cut", z: "undo", y: "redo" };
export const editCommand = (key) => EDIT[String(key ?? "").toLowerCase()] ?? null;

/** GPUI modifiers { alt, control, platform, shift } -> CDP bits: alt 1, ctrl 2, meta 4, shift 8. */
export const modifierBits = (m) => (m?.alt ? 1 : 0) | (m?.control ? 2 : 0) | (m?.platform ? 4 : 0) | (m?.shift ? 8 : 0);

/** A claimed chord ("ctrl-shift-left") -> { name, bits }. */
export function chordParts(chord) {
  const parts = String(chord ?? "").split("-");
  const name = parts.pop();
  return { name, bits: (parts.includes("alt") ? 1 : 0) | (parts.includes("ctrl") ? 2 : 0) | (parts.includes("cmd") ? 4 : 0) | (parts.includes("shift") ? 8 : 0) };
}

/** A named key (KEYS) -> the CDP key events: rawKeyDown, a char event for Enter and plain Space, keyUp. [] for an unknown name. */
export function keyEvents(name, mods = 0) {
  const k = KEYS[name];
  if (!k) return [];
  const [key, code, vk] = k;
  const base = { key, code, windowsVirtualKeyCode: vk, modifiers: mods };
  const out = [{ type: "rawKeyDown", ...base }];
  if (key === "Enter") out.push({ type: "char", text: "\r", ...base });
  else if (key === " " && !(mods & 6)) out.push({ type: "char", text: " ", ...base });
  out.push({ type: "keyUp", ...base });
  return out;
}

/** Ctrl + a letter: rawKeyDown (with the editing command when there is one) and keyUp. */
export function ctrlKeyEvents(letter, mods = 0) {
  const k = String(letter ?? "").toLowerCase();
  if (k.length !== 1) return [];
  const base = { key: k, code: "Key" + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), modifiers: mods };
  const cmd = editCommand(k);
  return [{ type: "rawKeyDown", ...base, ...(cmd ? { commands: [cmd] } : {}) }, { type: "keyUp", ...base }];
}

// ---- page zoom ----------------------------------------------------------------------------------------------
export const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const normZoom = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0.5 && n <= 3 ? n : 1; };
export const zoomIn = (z) => ZOOM_STEPS.find((s) => s > normZoom(z) + 1e-9) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
export const zoomOut = (z) => [...ZOOM_STEPS].reverse().find((s) => s < normZoom(z) - 1e-9) ?? ZOOM_STEPS[0];
export const zoomLabel = (z) => `${Math.round(normZoom(z) * 100)}%`;

// ---- sizes ----------------------------------------------------------------------------------------------------
/** A frame message { w, h } (window px) -> the size to draw it at, in script px (window px / Herdr's zoom). */
export function frameBox(frame, herdrZoom = 1) {
  const z = Number(herdrZoom) > 0 ? Number(herdrZoom) : 1;
  return { w: Math.round(Number(frame?.w) / z), h: Math.round(Number(frame?.h) / z) };
}
/** The page area's size from on_size_change -> whole window px, or null when it is not a size. */
export function sizeToSend(size) {
  const w = Math.round(Number(size?.width)), h = Math.round(Number(size?.height));
  return w > 0 && h > 0 ? { w, h } : null;
}
export const sameSize = (a, b) => Boolean(a && b && a.w === b.w && a.h === b.h);

/** Where a menu of `menuSize` opens for a pointer at `point`, kept inside the area (all script px). */
export function menuPlace(point, menuSize, areaSize) {
  const fit = (p, m, a) => Math.max(0, Math.min(Number(p) || 0, a - m));
  return { x: fit(point?.x, menuSize.w, areaSize.w), y: fit(point?.y, menuSize.h, areaSize.h) };
}

// ---- the right-click menu ---------------------------------------------------------------------------------------
export const ROW_H = 26, SEP_H = 9, MENU_W = 200, MENU_PAD = 4;
/** The rows, in order. A row without `label` is the dividing line. Paste is dim while the clipboard is empty. */
export function menuRows({ clipboardText = "", hasUrl = false } = {}) {
  return [
    { id: "copy", label: "Copy", hint: "Ctrl C" },
    { id: "paste", label: "Paste", hint: "Ctrl V", disabled: !clipboardText, tip: clipboardText ? "" : "The clipboard is empty" },
    { id: "selectall", label: "Select all", hint: "Ctrl A" },
    { id: "sep" },
    { id: "reload", label: "Reload", hint: "Ctrl R" },
    ...(hasUrl ? [{ id: "chrome", label: "Open in Chrome" }] : []),
  ];
}
export const menuSize = (rows) => ({ w: MENU_W, h: rows.reduce((n, r) => n + (r.label ? ROW_H : SEP_H), 2 * MENU_PAD) });
/** The next row an arrow lands on (skips the line and dim rows); stays put when none is enabled. */
export function menuStep(rows, from, delta) {
  const n = rows.length;
  let i = from;
  for (let k = 0; k < n; k++) { i = (i + delta + n) % n; if (rows[i].label && !rows[i].disabled) return i; }
  return from;
}

/** A page `<select>` -> where its menu goes, in script px. msg.rect is window px; area is script px. */
export function selectBox(msg, area, herdrZoom = 1) {
  const z = Number(herdrZoom) > 0 ? Number(herdrZoom) : 1;
  const r = { x: msg.rect.x / z, y: msg.rect.y / z, w: msg.rect.w / z, h: msg.rect.h / z };
  const w = Math.max(160, r.w), below = area.h - (r.y + r.h);
  const groups = new Set(msg.options.map((o) => o.group).filter(Boolean)).size;
  const h = Math.min(320, msg.options.length * 26 + groups * 22 + 10);
  const y = below >= h || below > r.y ? r.y + r.h + 2 : Math.max(0, r.y - h - 2);
  return { x: Math.max(0, Math.min(r.x, area.w - w)), y, w, h };
}

// ---- the frame stack -----------------------------------------------------------------------------------------
// A new frame is drawn UNDER the stacked ones; it moves to the top on the next frame or after 35 ms.
export const emptyFrames = () => ({ frames: [], incoming: null });
const stacked = (frames, f) => [...frames, f].slice(-STACK);
export function pushFrame(state, frame) {
  return { frames: state.incoming ? stacked(state.frames, state.incoming) : state.frames, incoming: frame };
}
export function promote(state) {
  return state.incoming ? { frames: stacked(state.frames, state.incoming), incoming: null } : state;
}

// ---- the line reader -----------------------------------------------------------------------------------------
/** A text buffer -> { lines: the complete non-empty lines, rest: the unfinished tail }. */
export function splitLines(buffer) {
  const parts = String(buffer ?? "").split("\n");
  const rest = parts.pop();
  return { lines: parts.filter((l) => l.trim()), rest };
}
/** One line -> a message object with a string `t`, or null (one bad line must not end the read). */
export function parseMessage(line) {
  try { const m = JSON.parse(line); return m && typeof m === "object" && typeof m.t === "string" ? m : null; } catch { return null; }
}
/** The messages of one read: everything in order, with only the NEWEST frame kept, moved to the end. */
export function foldBurst(messages) {
  const frames = messages.filter((m) => m.t === "frame");
  return [...messages.filter((m) => m.t !== "frame"), ...(frames.length ? [frames[frames.length - 1]] : [])];
}

export const copiedNote = (text) => `Copied to the clipboard (${[...String(text ?? "")].length} characters)`;
