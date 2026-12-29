// The Document tab: store parsing, filters, the HTML export, the herdr-doc command, and the viewbar's flip to it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { STORE_DIR, parseMeta, filterDocs, newId, isId, titleOf, exportName, inside, wordCount } from "../../home/mods/documents/logic.js";
import { toHtml } from "../../home/mods/documents/export.js";
import { viewFor, shownView, hasDocuments, DOCUMENT_VIEW, AGENT_VIEW, ARTIFACT_VIEW, PLAN_VIEW } from "../../home/mods/viewbar/logic.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, "../../home/mods/documents/bin/herdr-doc.mjs");

const doc = (o) => ({ id: "x", title: "T", scope: "session", terminal: "", session: "", folder: "", createdAt: "", updatedAt: "", words: null, exports: {}, ...o });

test("parseMeta keeps known fields, defaults the rest, rejects bad ids", () => {
  const m = parseMeta(JSON.stringify({ title: "A", scope: "space", folder: "/p", updatedAt: "2026-12-01T00:00:00Z", exports: { pdf: "/a.pdf", exe: "/x" } }), "20261201-a-0001");
  assert.equal(m.title, "A");
  assert.equal(m.scope, "space");
  assert.deepEqual(m.exports, { pdf: "/a.pdf" });
  assert.equal(parseMeta("{}", "ok-1").scope, "session");
  assert.equal(parseMeta("not json", "ok"), null);
  assert.equal(parseMeta("{}", "../etc"), null);
});

test("ids are file-safe and dated", () => {
  const id = newId("Café: the 2027 plan!", new Date("2026-12-11T10:00:00Z"), () => 0.5);
  assert.equal(id, "20261211-cafe-the-2027-plan-8000");
  assert.ok(isId(id));
  assert.ok(!isId("a/b"));
  assert.ok(!isId("a..b"));
  assert.equal(newId("!!!", new Date("2026-12-11T10:00:00Z"), () => 0).endsWith("-document-0000"), true);
});

test("titles and export names", () => {
  assert.equal(titleOf("intro\n## Market size\n"), "Market size");
  assert.equal(titleOf("> just a line"), "just a line");
  assert.equal(titleOf(""), "Document");
  assert.equal(exportName('Q1: "plan" / v2', "id"), "Q1 plan v2");
  assert.equal(exportName("  ", "id-1"), "id-1");
  assert.equal(wordCount("Two words, and 3.5 more."), 5);
});

test("filters: all / session / space and search", () => {
  const list = [
    doc({ id: "a", terminal: "t1", session: "s1", folder: "/home/a/proj", updatedAt: "2026-12-01T00:00:00Z", title: "Alpha" }),
    doc({ id: "b", terminal: "t1", session: "s0", folder: "/home/a/proj/sub", updatedAt: "2026-12-03T00:00:00Z", title: "Beta" }),
    doc({ id: "c", terminal: "t2", session: "", folder: "/home/a/projx", updatedAt: "2026-12-02T00:00:00Z", title: "Gamma" }),
  ];
  assert.deepEqual(filterDocs(list, "all").map((d) => d.id), ["b", "c", "a"]);
  assert.deepEqual(filterDocs(list, "session", { terminal: "t1", sessionId: "s1" }).map((d) => d.id), ["a"]);
  assert.deepEqual(filterDocs(list, "session", { terminal: "t1" }).map((d) => d.id), ["b", "a"]);
  assert.deepEqual(filterDocs(list, "session", { terminal: "t2", sessionId: "s9" }).map((d) => d.id), ["c"]); // no session recorded: its terminal
  assert.deepEqual(filterDocs(list, "session", {}), []);
  assert.deepEqual(filterDocs(list, "space", { folder: "/home/a/proj" }).map((d) => d.id), ["b", "a"]); // not /home/a/projx
  assert.deepEqual(filterDocs(list, "space", {}), []);
  const texts = new Map([["c", "the TAM is 4 bn"]]);
  assert.deepEqual(filterDocs(list, "all", {}, "tam", texts).map((d) => d.id), ["c"]);
  assert.ok(inside("/a/b", "/a/b/") && !inside("/a/bc", "/a/b"));
});

test("HTML export: headings, inline styles, nested lists, tables, code, escaping", () => {
  const html = toHtml("# Title\n\nA **b** *i* `c` [l](https://x.y/?a=1&b=2) <tag>\n\n- one\n  - two\n- three\n\n3. c\n4. d\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n```\nx < y\n```\n\n> q\n", { title: "Title" });
  assert.equal((html.match(/<h1>/g) ?? []).length, 1, "title not repeated when the text starts with it");
  assert.match(html, /<strong>b<\/strong> <em>i<\/em> <code>c<\/code> <a href="https:\/\/x\.y\/\?a=1&amp;b=2">l<\/a>/);
  assert.match(html, /<ul><li>one<ul><li>two<\/li><\/ul><\/li><li>three<\/li><\/ul>/);
  assert.match(html, /<ol start="3"><li>c<\/li><li>d<\/li><\/ol>/);
  assert.match(html, /<table border="1"[^>]*><thead><tr><th>a<\/th><th style="text-align:right">b<\/th>/);
  assert.match(html, /<pre>x &lt; y<\/pre>/);
  assert.match(html, /<blockquote><p>q<\/p><\/blockquote>/);
  assert.match(toHtml("no heading", { title: "Given" }), /<h1>Given<\/h1>/);
});

test("viewbar: Document flips like Artifact and falls back when the layout lacks it", () => {
  const tree = (kids) => ({ id: "root", children: [{ id: "main-stack", children: kids.map((id) => ({ id })) }] });
  const full = tree(["main", "plan", "documents", "artifacts"]);
  assert.ok(hasDocuments(full) && !hasDocuments(tree(["main", "plan"])));
  const w = { view: AGENT_VIEW, flip: true, artifacts: true, documents: true };
  assert.equal(viewFor("documents", w), DOCUMENT_VIEW);
  assert.equal(viewFor("documents", { ...w, view: DOCUMENT_VIEW }), AGENT_VIEW);
  assert.equal(viewFor("close", { ...w, view: DOCUMENT_VIEW }), AGENT_VIEW);
  assert.equal(viewFor("documents", { ...w, documents: false }), null);
  assert.equal(viewFor("agent", { view: DOCUMENT_VIEW, flip: false, artifacts: false, documents: true }), AGENT_VIEW);
  assert.equal(shownView(full, DOCUMENT_VIEW), DOCUMENT_VIEW);
  assert.equal(shownView(tree(["main", "plan"]), DOCUMENT_VIEW), AGENT_VIEW);
  assert.equal(shownView(full, ARTIFACT_VIEW), ARTIFACT_VIEW);
  assert.equal(shownView(full, PLAN_VIEW), PLAN_VIEW);
});

test("herdr-doc: write, new version, list, export odt + pdf (same file on re-export)", { timeout: 180000 }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-doc-test-"));
  const out = path.join(home, "out");
  const run = (args, input) => spawnSync("node", [CLI, "--home", home, ...args], { input, encoding: "utf8", env: { ...process.env, HC_TERMINAL_ID: "t-9" } });
  try {
    const w = run(["write", "--scope", "space", "-"], "# Market research\n\nSome **findings**.\n");
    assert.equal(w.status, 0, w.stderr);
    const id = /\(([^)]+)\)/.exec(w.stdout)[1];
    const meta = JSON.parse(fs.readFileSync(path.join(home, STORE_DIR, `${id}.json`), "utf8"));
    assert.equal(meta.title, "Market research");
    assert.equal(meta.scope, "space");
    assert.equal(meta.terminal, "t-9");
    const w2 = run(["write", "--id", id, "-"], "# Market research v2\n\nMore.\n");
    assert.equal(w2.status, 0, w2.stderr);
    assert.ok(fs.existsSync(path.join(home, STORE_DIR, `${id}.v1.md`)), "old text kept");
    assert.match(fs.readFileSync(path.join(home, STORE_DIR, `${id}.md`), "utf8"), /v2/);
    assert.equal(run(["write", "-"], "   \n").status, 1, "empty refused");
    assert.equal(run(["write", "--id", "nope-1", "-"], "x").status, 1, "unknown id refused");
    assert.match(run(["list"]).stdout, /Market research v2/);
    if (spawnSync("sh", ["-c", "command -v soffice"]).status !== 0) { t.diagnostic("soffice missing: export not tested"); return; }
    for (const to of ["odt", "pdf"]) {
      const e = run(["export", id, "--to", to, "--out", out]);
      assert.equal(e.status, 0, e.stderr);
      const file = e.stdout.trim();
      assert.equal(file, path.join(out, `Market research v2.${to}`));
      const head = fs.readFileSync(file).subarray(0, 4).toString("latin1");
      assert.equal(head, to === "pdf" ? "%PDF" : "PK\u0003\u0004");
    }
    assert.equal(run(["export", id, "--to", "pdf", "--out", out]).stdout.trim(), path.join(out, "Market research v2.pdf"), "re-export replaces its own file");
    assert.deepEqual(fs.readdirSync(out).sort(), ["Market research v2.odt", "Market research v2.pdf"]);
    assert.equal(run(["export", id, "--to", "docx", "--out", out]).status, 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("divider drag: zoom, minimum list width, room kept for the reader", async () => {
  const { dragWidth } = await import("../../home/mods/documents/logic.js");
  assert.equal(dragWidth(300, -120), 180);
  assert.equal(dragWidth(300, -120, { zoom: 1.2 }), 200); // 120 window px = 100 layout px
  assert.equal(dragWidth(300, -1000), 150); // never narrower than the minimum
  assert.equal(dragWidth(300, 2000, { viewPx: 1200 }), 880); // 1200 - 320 for the reader
  assert.equal(dragWidth(300, 2000, { viewPx: 2400, zoom: 2 }), 880);
  assert.equal(dragWidth(300, 50, { viewPx: 300 }), 150); // a tiny view: the minimum wins
});

test("corner marks (deck design): top corners grow, bottom shrink; green/amber on hover; all amber at the top level", async () => {
  const { CORNERS, cornerKind, cornerLook, EXPAND_LABEL } = await import("../../home/mods/documents/logic.js");
  assert.deepEqual(CORNERS.map(cornerKind), ["grow", "grow", "shrink", "shrink"]);
  assert.equal(cornerLook("tl", 0, false).tone, "grow");
  assert.equal(cornerLook("tr", 1, true).tone, "ok");
  assert.equal(cornerLook("bl", 1, false).tone, "shrink");
  assert.equal(cornerLook("br", 1, true).tone, "warn");
  for (const c of CORNERS) assert.equal(cornerLook(c, 2, false).tone, "warn");
  assert.ok(cornerLook("tl", 0, true).opacity > cornerLook("tl", 0, false).opacity);
  assert.ok(cornerLook("tl", 0, true).size > cornerLook("tl", 0, false).size);
  for (const l of [0, 1, 2]) assert.ok(EXPAND_LABEL.up[l] && EXPAND_LABEL.down[l]);
});
