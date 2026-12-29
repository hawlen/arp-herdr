// The editable plan, pure: the plan as one text, a draft's pages, and which lines are NEW against
// a base (gold while unsaved, blue once saved). No Herdr imports, so node tests load it.

import { diffRows } from "./diff.js";
import { parsePlan } from "./plan.js";

export const DRAFT_DIR = "data/plan-review/drafts";

const norm = (t) => String(t ?? "").replace(/\r\n?/g, "\n");
/** The server stores a page without blank lines at either edge (shared/parser.ts trimBlankEdges). */
const trimEdges = (t) => t.replace(/\n+$/, "").replace(/^\n+/, "");

/** A file name for a draft: the project key and version, or "new-<terminal>" for a first plan. */
export const draftId = (key) => String(key).replace(/[^A-Za-z0-9._@-]/g, "_").slice(0, 160);

/**
 * The plan as the one text the editor shows (and the server stores on save): the root page, then
 * every other page behind its `<!--doc …-->` marker. `plan` is plan.js's tree.
 */
export function composeText(plan) {
  if (!plan) return "";
  const root = plan.bySlug.get(plan.root);
  const parts = [];
  for (const p of plan.pages) {
    const md = p.lines.join("\n");
    if (p === root || p.slug === plan.root) parts.unshift(md);
    else parts.push(`<!--doc slug=${p.slug} title="${p.title}"${p.parent ? ` parent=${p.parent}` : ""}-->\n\n${md}`);
  }
  return parts.join("\n\n");
}

/**
 * A draft text → { docs: [{ slug, title, parent, markdown }], root }, the input of plan.js's
 * planFromDocs. Pages are trimmed the way the server stores them, so line numbers match a save.
 */
export function draftDocs(text) {
  const tree = parsePlan(norm(text));
  const docs = tree.pages.map((p) => ({ slug: p.slug, title: p.title, parent: p.parent, markdown: trimEdges(p.lines.join("\n")) }));
  return { docs, root: tree.root };
}

/** Whether the draft text differs from the saved plan's text (blank edges and CRLF do not count). */
export function isDirty(baseText, draftText) {
  return trimEdges(norm(draftText)) !== trimEdges(norm(baseText));
}

/** The 1-based lines of `newText` that are not in `oldText` (a line diff: added or changed lines), blank ones left out. */
export function addedLines(oldText, newText) {
  const out = new Set();
  const lines = norm(newText).split("\n");
  for (const r of diffRows(oldText, newText)) if (r.kind === "add" && lines[r.newLine - 1]?.trim()) out.add(r.newLine);
  return out;
}

/**
 * What is new in `plan` (plan.js's tree) against a base: `oldText(slug)` is the base text of that
 * page or null when the base has no such page. → Map(slug → Set of new lines). A page the base
 * lacks is new as a whole; with no base at all (the first version) nothing is new.
 */
export function additionsAgainst(plan, oldText, hasBase = true) {
  const out = new Map();
  if (!plan || !hasBase) return out;
  for (const p of plan.pages) {
    const now = p.lines.join("\n");
    const old = oldText(p.slug);
    out.set(p.slug, addedLines(old == null ? "" : old, now));
  }
  return out;
}

/**
 * The same from the server's version diff (versions.js diffIndex): a page "added" is all new,
 * "modified" uses the base text the diff carries, "unchanged" has nothing new.
 */
export function additionsFromIndex(plan, index) {
  const out = new Map();
  if (!plan || !index) return out;
  for (const p of plan.pages) {
    const st = index.status.get(p.slug);
    const now = p.lines.join("\n");
    if (st === "unchanged") out.set(p.slug, new Set());
    else if (st === "added") out.set(p.slug, addedLines("", now));
    else out.set(p.slug, addedLines(index.from.get(p.slug) ?? "", now));
  }
  return out;
}

/** The indexes of the blocks that hold a new line (a quote, list or table by any of its lines). */
export function tintedBlocks(blocks, lines) {
  const out = new Set();
  if (!lines?.size) return out;
  blocks.forEach((b, k) => {
    const to = b.lineEnd ?? b.line;
    for (let l = b.line; l <= to; l++) if (lines.has(l)) { out.add(k); break; }
  });
  return out;
}

/** Whether a list item holds a new line: its own line, or any line of its text. */
export function itemAdded(item, lines) {
  if (!lines?.size) return false;
  if (lines.has(item.line)) return true;
  return item.flow.words.some((w) => lines.has(w.line));
}

/** "2 pages, 14 new lines" style count for the hint: the number of new lines over all pages. */
export function countAdded(additions) {
  let n = 0;
  for (const s of additions.values()) n += s.size;
  return n;
}
