// The exported models (viewer/meshes/*.js, written by tools/story-art/export_mesh.py): they decode, every quad is a
// real face, the surface is closed, and the vertex arrays wind every face the way its normal points.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadViewer, VIEWER, b64 } from "./viewer-load.mjs";

const files = fs.readdirSync(path.join(VIEWER, "meshes")).filter((f) => f.endsWith(".js") && !["town.js", "index.js"].includes(f));
const ctx = loadViewer("meshes/index.js", ...files.map((f) => `meshes/${f}`));
const LG = ctx.StoryViewerLogic;

test("every model the page asks for is exported: five tiers and the three looks of every sprite the kit's woods use", () => {
  const ids = Object.keys(ctx.STORY_MESH);
  for (let t = 1; t <= 5; t++) assert.ok(ids.includes(`t${t}`));
  const town = loadViewer("meshes/town.js").STORY_TOWN;
  for (const kw of Object.values(town.woods)) for (const s of kw.sprite) for (const look of ["clump", "stumps", "saplings"]) assert.ok(ids.includes(`${look}-${s}`), `${look}-${s}`);
  assert.deepEqual(Object.keys(ctx.STORY_MESH_LIST).sort(), ids.sort());
  const bytes = files.reduce((s, f) => s + fs.statSync(path.join(VIEWER, "meshes", f)).size, 0);
  assert.ok(bytes < 5 * 1024 * 1024, `${bytes} bytes`);
});

test("decoding: counts agree, every quad is flat on one axis with an area, its normal on that axis, inside the box", () => {
  for (const [id, doc] of Object.entries(ctx.STORY_MESH)) {
    const m = LG.decodeMesh(doc, b64);
    assert.equal(m.n, ctx.STORY_MESH_LIST[id]);
    assert.ok(m.n > 100, id);
    const bb = m.bbox, eps = 1e-3;
    for (let i = 0; i < m.n; i++) {
      const lo = [...m.q.slice(i * 6, i * 6 + 3)], hi = [...m.q.slice(i * 6 + 3, i * 6 + 6)];
      const flat = [0, 1, 2].filter((a) => lo[a] === hi[a]);
      assert.equal(flat.length, 1, `${id} quad ${i}`);
      assert.equal(m.d[i] >> 1, flat[0], `${id} quad ${i}: normal off its plane`);
      for (let a = 0; a < 3; a++) {
        if (a !== flat[0]) assert.ok(hi[a] > lo[a]);
        const w0 = m.o[a] + lo[a] * m.vs, w1 = m.o[a] + hi[a] * m.vs;
        assert.ok(w0 >= bb[a] - eps && w1 <= bb[a + 3] + eps, `${id} quad ${i} outside the box`);
      }
      assert.ok(doc.pal[String(m.m[i])], `${id}: material ${m.m[i]} has no colour`);
    }
  }
});

test("the surface is closed: on x and y every face has its opposite area; down faces only miss on the ground", () => {
  for (const [id, doc] of Object.entries(ctx.STORY_MESH)) {
    const m = LG.decodeMesh(doc, b64);
    const area = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < m.n; i++) {
      const a = m.d[i] >> 1, ext = [0, 1, 2].filter((k) => k !== a).map((k) => m.q[i * 6 + 3 + k] - m.q[i * 6 + k]);
      area[m.d[i]] += ext[0] * ext[1];
    }
    assert.equal(area[0], area[1], `${id}: +x ${area[0]} vs -x ${area[1]}`);
    assert.equal(area[2], area[3], `${id}: +y vs -y`);
    assert.ok(area[4] > area[5], `${id}: the ground faces are dropped, so less looks down than up`);
  }
});

test("vertex arrays: 4 corners a quad, each face wound counter-clockwise round its normal (right-hand rule)", () => {
  const m = LG.decodeMesh(ctx.STORY_MESH.t1, b64);
  const g = LG.meshGeometry(m);
  assert.equal(g.verts, m.n * 4); assert.equal(g.idx.length, m.n * 6); assert.equal(g.col.length, m.n * 16);
  for (let i = 0; i < m.n; i++) {
    const v = (k) => [0, 1, 2].map((j) => g.pos[g.idx[i * 6 + k] * 3 + j]);
    const a = v(0), b = v(1), c = v(2);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const want = LG.NORMALS[m.d[i]];
    assert.ok(n[0] * want[0] + n[1] * want[1] + n[2] * want[2] > 0, `quad ${i} wound against its normal`);
    assert.equal(g.col[g.idx[i * 6] * 4 + 3], m.d[i]);
  }
});

test("a hand-made record decodes exactly (little-endian int16), and a short one is refused", () => {
  const q = Buffer.alloc(12);
  [-3, 0, 5, 4, 0, 300].forEach((x, i) => q.writeInt16LE(x, i * 2));
  const doc = { v: 1, id: "x", vs: 0.5, o: [-1, -2, 0], n: 1, bbox: [-3, -2, 0, 1, -2, 150], q: q.toString("base64"),
    d: Buffer.from([3]).toString("base64"), m: Buffer.from([7]).toString("base64"), pal: { 7: [1, 2, 3] } };
  const m = LG.decodeMesh(doc, b64);
  assert.deepEqual([...m.q], [-3, 0, 5, 4, 0, 300]);
  const g = LG.meshGeometry(m);
  const xs = [0, 1, 2, 3].map((k) => g.pos[k * 3]), zs = [0, 1, 2, 3].map((k) => g.pos[k * 3 + 2]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [-2.5, 1]);
  assert.deepEqual([Math.min(...zs), Math.max(...zs)], [2.5, 150]);
  assert.deepEqual([...g.col.slice(0, 4)], [1, 2, 3, 3]);
  assert.throws(() => LG.decodeMesh({ ...doc, n: 2 }, b64), /2 quads/);
});
