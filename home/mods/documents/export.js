// Markdown -> HTML for the export (herdr-doc export): node only, never loaded by the mod, because it reads
// the markdown with the Plan tab's parser (plan-review/markdown.js), so a document exports the way a plan reads.

import { parsePage, wordText } from "../plan-review/markdown.js";
import { titleOf } from "./logic.js";

/** The blocks a document is drawn from (the Plan tab's parser). */
export const parseDoc = (markdown) => parsePage(String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n"));

// ---- markdown -> HTML (export) ---------------------------------------------------------------------------
//
// One self-contained HTML page per document. LibreOffice opens it in Writer and saves .odt or .pdf, so the
// HTML keeps to what Writer's HTML import understands: plain tags and a small inline stylesheet.

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function segHtml(s) {
  let h = esc(s.text);
  if (s.code) h = `<code>${h}</code>`;
  if (s.bold) h = `<strong>${h}</strong>`;
  if (s.italic) h = `<em>${h}</em>`;
  if (s.strike) h = `<s>${h}</s>`;
  return h;
}

/** A flow's words back into inline HTML; a run of segments with the same link url is one <a>. */
export function flowHtml(flow) {
  const pieces = []; // { url, html }
  const words = flow?.words ?? [];
  words.forEach((w, wi) => {
    w.segs.forEach((s, si) => {
      const url = s.link?.url ?? null;
      const last = pieces[pieces.length - 1];
      if (last && last.url === url) last.html += segHtml(s); else pieces.push({ url, html: segHtml(s) });
      if (si === w.segs.length - 1 && w.space && wi < words.length - 1) pieces[pieces.length - 1].html += " ";
    });
  });
  return pieces.map((p) => (p.url ? `<a href="${esc(p.url)}">${p.html.replace(/ $/, "")}</a>${p.html.endsWith(" ") ? " " : ""}` : p.html)).join("");
}

function codeLineText(line) {
  return " ".repeat(line.indent ?? 0) + (line.words ?? []).map((w) => wordText(w) + (w.space ? " " : "")).join("").replace(/\s+$/, "");
}

function listHtml(items) {
  // Items carry a depth; nest them back into <ul>/<ol>.
  let html = "";
  const open = []; // stack of "ul" | "ol"
  for (const it of items) {
    const tag = it.ordered ? "ol" : "ul";
    while (open.length > it.depth + 1) html += `</li></${open.pop()}>`;
    if (open.length === it.depth + 1 && open[open.length - 1] !== tag) { html += `</li></${open.pop()}>`; }
    if (open.length < it.depth + 1) {
      while (open.length < it.depth + 1) { html += `<${tag}${it.ordered && it.number > 1 ? ` start="${it.number}"` : ""}>`; open.push(tag); }
    } else html += "</li>";
    const box = it.check == null ? "" : it.check ? "&#9746; " : "&#9744; ";
    html += `<li>${box}${flowHtml(it.flow)}`;
  }
  while (open.length) html += `</li></${open.pop()}>`;
  return html;
}

function blocksHtml(blocks, imageSrc) {
  return blocks.map((b) => {
    switch (b.type) {
      case "heading": return `<h${b.level}>${flowHtml(b.flow)}</h${b.level}>`;
      case "para": return `<p>${flowHtml(b.flow)}</p>`;
      case "hr": return "<hr/>";
      case "image": return `<p><img src="${esc(imageSrc(b.src))}" alt="${esc(b.alt)}" style="max-width:100%"/></p>`;
      case "code": return `<pre>${esc(b.lines.map(codeLineText).join("\n"))}</pre>`;
      case "quote": return `<blockquote>${blocksHtml(b.blocks, imageSrc)}</blockquote>`;
      case "list": return listHtml(b.items);
      case "table": {
        const al = (i) => (b.align?.[i] && b.align[i] !== "left" ? ` style="text-align:${b.align[i]}"` : "");
        return `<table border="1" cellspacing="0" cellpadding="4"><thead><tr>${b.header.map((c, i) => `<th${al(i)}>${flowHtml(c)}</th>`).join("")}</tr></thead>`
          + `<tbody>${b.rows.map((r) => `<tr>${r.map((c, i) => `<td${al(i)}>${flowHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      }
      default: return "";
    }
  }).join("\n");
}

const CSS = `body{font-family:"Liberation Serif","Times New Roman",serif;font-size:11pt;line-height:1.45;color:#111}
h1,h2,h3,h4,h5,h6{font-family:"Liberation Sans",Arial,sans-serif;color:#111;margin:1.1em 0 .4em}
h1{font-size:20pt}h2{font-size:15pt}h3{font-size:12.5pt}h4,h5,h6{font-size:11pt}
code,pre{font-family:"Liberation Mono","DejaVu Sans Mono",monospace;font-size:9.5pt}
pre{background:#f4f4f4;border:1px solid #ddd;padding:6pt;white-space:pre-wrap}
blockquote{margin-left:12pt;padding-left:8pt;border-left:3px solid #bbb;color:#333}
table{border-collapse:collapse;margin:6pt 0}th,td{border:1px solid #999;padding:3pt 6pt;vertical-align:top}
th{background:#eee}.meta{color:#666;font-size:9pt}`;

/**
 * A document as one HTML page for LibreOffice. `imageSrc`: maps an image reference to what the page
 * links (an absolute file path for local images). The title is not repeated when the text starts with it.
 */
export function toHtml(markdown, { title = "", meta = "", imageSrc = (s) => s } = {}) {
  const { blocks } = parseDoc(markdown);
  const startsWithTitle = blocks[0]?.type === "heading" && blocks[0].level === 1;
  const head = !startsWithTitle && title ? `<h1>${esc(title)}</h1>\n` : "";
  return `<!DOCTYPE html>\n<html><head><meta charset="utf-8"/><title>${esc(title || titleOf(markdown))}</title><style>${CSS}</style></head>\n<body>\n`
    + head + (meta ? `<p class="meta">${esc(meta)}</p>\n` : "") + blocksHtml(blocks, imageSrc) + "\n</body></html>\n";
}
