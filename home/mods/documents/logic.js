// The Document tab's decisions, pure (no Herdr imports): node tests and the herdr-doc command load it.
//   the store's files, the All / Session / Space filter, search, ages, and markdown -> HTML for export.
//
// Store: <app home>/data/documents/docs/<id>.md (the text) + <id>.json (the meta below). herdr-doc writes both.
//   meta = { id, title, scope: "session" | "space" | "all", terminal, session, folder, createdAt, updatedAt }
//   folder: where the document was written from (the agent's working folder); Space matches it.
//
// The view draws the markdown with TextView.markdown; export.js turns it into HTML for LibreOffice.


export const MODES = ["all", "session", "space"];
export const MODE_LABEL = { all: "All", session: "Session", space: "Space" };
export const SCOPES = ["session", "space", "all"];
export const STORE_DIR = "data/documents/docs"; // not data/documents itself: Herdr keeps the mod's own store-*.json there
export const EXPORT_FORMATS = ["odt", "pdf"];

const str = (v) => (typeof v === "string" ? v : "");
const trimSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
const time = (iso) => { const t = Date.parse(iso ?? ""); return Number.isFinite(t) ? t : 0; };

/** A document id: <yyyymmdd>-<slug of the title>-<4 hex>. Safe as a file name. */
export function newId(title, now = new Date(), rand = Math.random) {
  const d = now.toISOString().slice(0, 10).replace(/-/g, "");
  const slug = slugify(title).slice(0, 48) || "document";
  const hex = Math.floor(rand() * 0x10000).toString(16).padStart(4, "0");
  return `${d}-${slug}-${hex}`;
}

export const slugify = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** A valid id: letters, digits, dot, dash, underscore; no path parts. */
export const isId = (id) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(id) && !id.includes("..");

/** A file name for an export: the title with the characters file systems refuse removed. */
export function exportName(title, id) {
  const base = String(title ?? "").replace(/[\/\\:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);
  return base || id || "Document";
}

/** The first markdown heading of a text, else its first non-empty line, else "Document". */
export function titleOf(markdown) {
  let first = "";
  for (const line of String(markdown ?? "").split("\n")) {
    const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (m && m[1]) return m[1];
    if (!first && line.trim()) first = line.trim().replace(/^[>*\-+\s]+/, "").slice(0, 80);
  }
  return first || "Document";
}

/** A meta file's text -> a clean meta, or null when it is not one. `id` is the file's own id (wins). */
export function parseMeta(text, id) {
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || typeof v !== "object" || !isId(id)) return null;
  return {
    id,
    title: str(v.title) || "Document",
    scope: SCOPES.includes(v.scope) ? v.scope : "session",
    terminal: str(v.terminal),
    session: str(v.session),
    folder: str(v.folder),
    createdAt: str(v.createdAt),
    updatedAt: str(v.updatedAt) || str(v.createdAt),
    words: Number.isFinite(v.words) ? v.words : null,
    exports: v.exports && typeof v.exports === "object"
      ? Object.fromEntries(Object.entries(v.exports).filter(([k, f]) => EXPORT_FORMATS.includes(k) && typeof f === "string")) : {},
  };
}

/** Whether `cwd` is `folder` or inside it (path-segment aware: /a/bc is not inside /a/b). */
export function inside(cwd, folder) {
  if (!cwd || !folder) return false;
  const c = trimSlash(cwd), f = trimSlash(folder);
  return c === f || (f === "/" ? c.startsWith("/") : c.startsWith(`${f}/`));
}

/**
 * The list for a filter, newest first. `scope`: { terminal, sessionId, folder } of the focused agent / space.
 *   all      every document
 *   session  written by the focused agent's session (its terminal when no session is recorded)
 *   space    written from inside the focused space's folder, or written for the space (scope "space")
 * `query` searches title, folder and the first part of the text (`texts`: id -> markdown, optional).
 */
export function filterDocs(list, mode, scope = {}, query = "", texts = null) {
  let items = list ?? [];
  if (mode === "session") {
    if (scope.sessionId) items = items.filter((d) => d.session === scope.sessionId || (!d.session && d.terminal && d.terminal === scope.terminal));
    else if (scope.terminal) items = items.filter((d) => d.terminal === scope.terminal);
    else items = [];
  } else if (mode === "space") {
    items = scope.folder ? items.filter((d) => inside(d.folder, scope.folder)) : [];
  }
  const q = String(query ?? "").trim().toLowerCase();
  if (q) items = items.filter((d) => `${d.title}\n${d.folder}\n${texts?.get?.(d.id)?.slice(0, 20000) ?? ""}`.toLowerCase().includes(q));
  return [...items].sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
}

export function emptyText(mode, { total, searching, hasSession, hasFolder }) {
  if (searching) return "No document matches the search.";
  if (mode === "session" && !hasSession) return "No agent in this tab: Session shows the documents the focused agent wrote.";
  if (mode === "space" && !hasFolder) return "This space has no folder, so no document belongs to it.";
  if (!total) return "No documents yet. Ask an agent to write one: research, notes, a write-up. It saves it with herdr-doc and it shows here.";
  return mode === "session" ? "This agent has not written a document yet." : mode === "space" ? "No document was written in this space's folder yet." : "No documents.";
}

/** A short age: "now", "5m", "3h", "2d", "4w", "8mo". */
export function age(iso, now = Date.now()) {
  const t = time(iso);
  if (!t) return "";
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 14) return `${Math.floor(s / 86400)}d`;
  if (s < 86400 * 60) return `${Math.floor(s / 86400 / 7)}w`;
  return `${Math.floor(s / 86400 / 30)}mo`;
}

export function fullDate(iso) {
  const t = time(iso);
  if (!t) return "";
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const moveSel = (sel, d, n) => (n ? Math.max(0, Math.min(n - 1, (sel < 0 ? 0 : sel) + d)) : -1);

/** Words in a markdown text (for the row's meta). */
export const wordCount = (md) => (String(md ?? "").match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;

/** The prompt the Continue button copies: an agent picks the document up and keeps working on it. */
export const continuePrompt = (d, path) => `Continue the document "${d.title}" (Herdr Document ${d.id}). Read it at ${path}, `
  + `keep working on it, and save it again with: herdr-doc write --id ${d.id} <file>`;

/**
 * The list's width while its divider is dragged. `start`: the width when the drag began; `dxPx`: how far the
 * pointer moved, in window pixels; `zoom`: Herdr's zoom (layout px = window px / zoom); `viewPx`: the whole
 * view's width in window pixels (0: unknown). Never below `min`; the reader keeps `readerMin`.
 */
export function dragWidth(start, dxPx, { zoom = 1, viewPx = 0, min = 150, readerMin = 320 } = {}) {
  const z = zoom > 0 ? zoom : 1;
  const max = viewPx > 0 ? Math.max(min, viewPx / z - readerMin) : Infinity;
  return Math.round(Math.max(min, Math.min(max, start + dxPx / z)));
}

// ---- Expand: two steps up, one step back at a time -----------------------------------------------------------
//   1  the reader alone in the work area: the list and its filter bar go, and so do the panels to the right of it
//   2  full screen: the sidebar, tab bar, view bar and status bar go too, and the window goes full screen
// Only what was showing is hidden, and only that is shown again on the way back.

export const EXPAND_HIDE = { 1: ["next-steps", "side", "panel"], 2: ["sidebar", "tabs", "viewbar", "status"] };

/** The layout nodes to hide when going up to `level`: the ones of that step that are open now. */
export const toHide = (level, isOpen) => (EXPAND_HIDE[level] ?? []).filter((id) => isOpen(id));

export const EXPAND_LABEL = {
  up: { 0: "Grow: the document alone (hides the list and the side panel)", 1: "Grow: full screen", 2: "Full screen already" },
  down: { 0: "Smallest already", 1: "Shrink: back to the list and the side panel", 2: "Shrink: out of full screen" },
};

// Corner marks, a "deck" design: a box has a
// small bracket in each corner; a click on a grow corner takes it one level up, on a shrink corner one level
// down. The reader is a centre box, so as in the Deck its top corners grow and its bottom corners shrink.
// Look: faint until hovered; hovered, grow turns green and shrink amber; at the top level every mark is amber.
export const CORNERS = ["tl", "tr", "bl", "br"];
export const cornerKind = (corner) => (corner === "tl" || corner === "tr" ? "grow" : "shrink");

/** How a corner mark is drawn: { tone: "grow" | "shrink" | "ok" | "warn", opacity, size }. */
export function cornerLook(corner, level, hovered) {
  const kind = cornerKind(corner);
  const tone = level >= 2 ? "warn" : hovered ? (kind === "grow" ? "ok" : "warn") : kind;
  return { kind, tone, opacity: hovered ? 1 : kind === "shrink" && level < 2 ? 0.3 : 0.38, size: hovered ? 10 : 8 };
}
