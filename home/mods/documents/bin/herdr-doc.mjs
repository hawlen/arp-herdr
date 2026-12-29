#!/usr/bin/env node
// herdr-doc: an agent's documents for Herdr's Document tab (research, notes, write-ups: written like a plan).
//
//   herdr-doc write [--id ID] [--title T] [--scope session|space|all] [FILE | -]
//        Save a markdown document (FILE, or stdin). Without --id: a new document. With --id: a new
//        version of that one (the old text is kept as <id>.<n>.md). The title is --title, else the
//        first heading. Prints the id and the file.
//   herdr-doc list [--json]          every document, newest first
//   herdr-doc path ID                the markdown file of a document
//   herdr-doc export ID --to odt|pdf [--out DIR]
//        Save the document as .odt or .pdf (LibreOffice, headless). Default folder: ~/Documents/Herdr Documents.
//        Prints the file written.
//
// Store: $HERDR_APP_HOME/data/documents/docs/<id>.md + <id>.json (see ../logic.js). The terminal is $HC_TERMINAL_ID
// (Herdr sets it), the session the last one the statuses hook recorded for that terminal, the folder the cwd.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SCOPES, STORE_DIR, EXPORT_FORMATS, newId, isId, titleOf, parseMeta, exportName, wordCount } from "../logic.js";
import { toHtml } from "../export.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v ?? ""; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const fail = (msg, code = 1) => { process.stderr.write(`herdr-doc: ${msg}\n`); process.exit(code); };

const home = flag("--home") || process.env.HERDR_APP_HOME || path.resolve(HERE, "../../..");
const store = path.join(home, STORE_DIR);
const cmd = args.shift();

const metaPath = (id) => path.join(store, `${id}.json`);
const mdPath = (id) => path.join(store, `${id}.md`);

function readMeta(id) {
  try { return parseMeta(fs.readFileSync(metaPath(id), "utf8"), id); } catch { return null; }
}

function allDocs() {
  let names = [];
  try { names = fs.readdirSync(store); } catch { return []; }
  return names.filter((n) => n.endsWith(".json")).map((n) => readMeta(n.slice(0, -5))).filter(Boolean)
    .sort((a, b) => (b.updatedAt > a.updatedAt) - (b.updatedAt < a.updatedAt));
}

// Atomic: write a temp file beside it, then rename.
function put(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function sessionOf(terminal) {
  if (!terminal) return "";
  try {
    const lines = fs.readFileSync(path.join(home, "data/agent-sessions", `${terminal.replace(/[^\w.-]/g, "_")}.jsonl`), "utf8").trim().split("\n");
    for (let i = lines.length - 1; i >= 0; i--) { try { const e = JSON.parse(lines[i]); if (e?.sessionId) return String(e.sessionId); } catch {} }
  } catch {}
  return "";
}

function write() {
  const id0 = flag("--id");
  const title0 = flag("--title");
  const scope = flag("--scope");
  if (scope != null && !SCOPES.includes(scope)) fail(`--scope must be one of ${SCOPES.join(", ")}`);
  const src = args.shift();
  let text;
  if (!src || src === "-") {
    if (process.stdin.isTTY) fail("give a markdown file, or the text on stdin");
    text = fs.readFileSync(0, "utf8");
  } else {
    try { text = fs.readFileSync(src, "utf8"); } catch (e) { fail(`cannot read ${src}: ${e.message}`); }
  }
  if (!text.trim()) fail("the document is empty");
  fs.mkdirSync(store, { recursive: true });
  const now = new Date().toISOString();
  const terminal = process.env.HC_TERMINAL_ID || "";
  let meta;
  if (id0) {
    if (!isId(id0)) fail(`not a document id: ${id0}`);
    const old = readMeta(id0);
    if (!old) fail(`no document ${id0} (herdr-doc list shows them)`);
    // Keep the previous text as a numbered version before replacing it.
    let n = 1;
    while (fs.existsSync(path.join(store, `${id0}.v${n}.md`))) n++;
    try { fs.copyFileSync(mdPath(id0), path.join(store, `${id0}.v${n}.md`)); } catch {}
    meta = { ...old, title: title0 || titleOf(text), scope: scope || old.scope, updatedAt: now, words: wordCount(text) };
  } else {
    const title = title0 || titleOf(text);
    meta = { id: newId(title), title, scope: scope || "session", terminal, session: sessionOf(terminal), folder: process.cwd(), createdAt: now, updatedAt: now, words: wordCount(text) };
  }
  put(mdPath(meta.id), text.endsWith("\n") ? text : `${text}\n`);
  put(metaPath(meta.id), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(`Saved document "${meta.title}" (${meta.id}): ${mdPath(meta.id)}`);
  console.log("It shows in Herdr's Document tab; export it there as .odt or .pdf, or: herdr-doc export " + meta.id + " --to pdf");
}

function exportDoc() {
  const to = (flag("--to") || "pdf").toLowerCase();
  const out = flag("--out") || path.join(os.homedir(), "Documents", "Herdr Documents");
  const id = args.shift();
  if (!EXPORT_FORMATS.includes(to)) fail(`--to must be one of ${EXPORT_FORMATS.join(", ")}`);
  if (!isId(id ?? "")) fail("give a document id (herdr-doc list shows them)");
  const meta = readMeta(id);
  if (!meta) fail(`no document ${id}`);
  const md = fs.readFileSync(mdPath(id), "utf8");
  const soffice = ["soffice", "libreoffice"].find((b) => spawnSync("sh", ["-c", `command -v ${b}`]).status === 0);
  if (!soffice) fail("LibreOffice is not installed (soffice); it writes the .odt and .pdf", 3);

  // Local images: relative to the folder the document was written from.
  const imageSrc = (s) => (/^[a-z]+:/i.test(s) || path.isAbsolute(s) ? s : path.resolve(meta.folder || store, s));
  const name = exportName(meta.title, id);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-doc-"));
  try {
    const html = path.join(work, `${name}.html`);
    fs.writeFileSync(html, toHtml(md, { title: meta.title, imageSrc }));
    // Own profile: a LibreOffice the person has open would otherwise take the job and the command returns at once.
    const profile = path.join(store, ".lo-profile");
    const filter = to === "pdf" ? "pdf:writer_pdf_Export" : "odt:writer8";
    const r = spawnSync(soffice, [`-env:UserInstallation=file://${profile}`, "--headless", "--norestore", "--infilter=HTML (StarWriter)",
      "--convert-to", filter, "--outdir", work, html], { encoding: "utf8", timeout: 120000 });
    const made = path.join(work, `${name}.${to}`);
    if (!fs.existsSync(made)) fail(`LibreOffice wrote no ${to}: ${(r.stderr || r.stdout || r.error?.message || "").trim().split("\n").slice(-2).join(" ")}`, 4);
    fs.mkdirSync(out, { recursive: true });
    // Same document again: replace its own earlier export. Another file with that name: add (2), (3), ...
    const exports = meta.exports ?? {};
    let target = path.join(out, `${name}.${to}`);
    for (let n = 2; fs.existsSync(target) && exports[to] !== target; n++) target = path.join(out, `${name} (${n}).${to}`);
    fs.copyFileSync(made, target);
    const raw = JSON.parse(fs.readFileSync(metaPath(id), "utf8"));
    put(metaPath(id), `${JSON.stringify({ ...raw, exports: { ...(raw.exports ?? {}), [to]: target } }, null, 2)}\n`);
    console.log(target);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

switch (cmd) {
  case "write": case "save": write(); break;
  case "list": {
    const docs = allDocs();
    if (has("--json")) console.log(JSON.stringify(docs));
    else if (!docs.length) console.log("No documents yet.");
    else for (const d of docs) console.log(`${d.id}  ${d.updatedAt.slice(0, 16).replace("T", " ")}  ${d.scope.padEnd(7)}  ${d.title}`);
    break;
  }
  case "path": { const id = args.shift(); if (!isId(id ?? "") || !readMeta(id)) fail(`no document ${id ?? ""}`); console.log(mdPath(id)); break; }
  case "export": exportDoc(); break;
  default:
    console.log("herdr-doc write [--id ID] [--title T] [--scope session|space|all] [FILE|-]\nherdr-doc list [--json]\nherdr-doc path ID\nherdr-doc export ID --to odt|pdf [--out DIR]");
    if (cmd && cmd !== "help" && cmd !== "--help" && cmd !== "-h") process.exit(2);
}
