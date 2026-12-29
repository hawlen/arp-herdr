// Pure helpers of the artifact-view engine (no I/O except path checks), unit-testable.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ALLOWED_HOSTS = ["cdnjs.cloudflare.com", "cdn.jsdelivr.net", "unpkg.com", "cdn.tailwindcss.com", "code.jquery.com",
  "fonts.googleapis.com", "fonts.gstatic.com"];

export const hostRules = () => "MAP * ~NOTFOUND, " + ALLOWED_HOSTS.map((h) => "EXCLUDE " + h).join(", ");

/** A number for interpolation into a script run in the page: anything that is not finite becomes 0. */
export const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

export const clampDpr = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? clamp(n, 1, 4) : null; };

/** The "Scale:" of the first enabled output in `kscreen-doctor -o` text (colour codes allowed), else the first Scale. */
export function parseKscreenScale(text) {
  const t = stripAnsi(text || "");
  const blocks = t.split(/^\s*Output:/m).slice(1);
  for (const b of blocks) {
    if (/\benabled\b/.test(b)) { const m = /Scale:\s*([0-9]*\.?[0-9]+)/.exec(b); if (m) return clampDpr(m[1]); }
  }
  const m = /Scale:\s*([0-9]*\.?[0-9]+)/.exec(t);
  return m ? clampDpr(m[1]) : null;
}

export function pickDpr(env, kscreenText) {
  return clampDpr(env.ARTIFACT_VIEW_DPR) || parseKscreenScale(kscreenText) || clampDpr(env.GDK_SCALE) || clampDpr(env.QT_SCALE_FACTOR) || 2;
}

export const isFragment = (text) => !/^\s*<(!doctype|html)/i.test(text);

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Same skeleton as the Artifact list's miniatures (scan.py make_thumb). `dir` is the file's folder. */
export function wrapFragment(body, dir) {
  const base = pathToFileURL(dir.endsWith("/") ? dir : dir + "/").href;
  return '<!doctype html><html><head><meta charset="utf-8"><base href="' + esc(base) + '">'
    + "<style>:root{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}</style>"
    + "</head><body>" + body + "</body></html>";
}

/** Pixel size of a JPEG from its SOF marker, or null. */
export function jpegSize(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

/**
 * True when a screencast frame of `sz` device px is not of the applied pane size `a` ({w, h, zoom}, window px) at `dpr`.
 * With page zoom the viewport is round(w / zoom) CSS px at dpr * zoom, so a right frame can be off by up to dpr * zoom px.
 */
export function offSize(sz, a, dpr) {
  const tol = Math.ceil(dpr * (a.zoom || 1)) + 3;
  return Math.abs(sz.w - a.w * dpr) > tol || Math.abs(sz.h - a.h * dpr) > tol;
}

/** Real path of a regular file inside `home`, else throws an Error whose message is for the person. */
export function checkOpenable(file, home) {
  if (typeof file !== "string" || !path.isAbsolute(file)) throw new Error("not an absolute path");
  let real, st;
  try { real = fs.realpathSync(file); st = fs.statSync(real); } catch { throw new Error("no such file: " + file); }
  if (!st.isFile()) throw new Error("not a regular file: " + file);
  let h; try { h = fs.realpathSync(home); } catch { h = home; }
  if (!real.startsWith(h.endsWith("/") ? h : h + "/")) throw new Error("only files inside your home folder open: " + file);
  return real;
}

/** The input queue: one at a time; consecutive moves keep the newest, consecutive wheel events add up. */
export class InputQueue {
  constructor() { this.items = []; }
  push(it) {
    const last = this.items[this.items.length - 1];
    if (last && it.k === "move" && last.k === "move") { this.items[this.items.length - 1] = it; return; }
    if (last && it.k === "wheel" && last.k === "wheel") {
      last.dx += it.dx; last.dy += it.dy; last.x = it.x; last.y = it.y; last.modifiers = it.modifiers; return;
    }
    this.items.push(it);
  }
  shift() { return this.items.shift(); }
  get length() { return this.items.length; }
}
