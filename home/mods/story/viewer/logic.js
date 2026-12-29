// BuildGame, 3D viewer: the pure logic (no DOM, no WebGL). A classic script, not a module, so the page works
// from file:// (Chrome refuses module scripts there). It sets globalThis.StoryViewerLogic; the node tests load it with
// vm and test it as it is.
//
// World axes are city_kit.py's (side n): +x to the lower right of the n picture, +y to the lower left, z up, the gate
// on the +y edge, lot (r, c) centred at x = (c - 2.5) * pitch, y = (r - 2.5) * pitch.
// The kit's isometric picture of side k (n e s w = 0 1 2 3) turns the world k quarter turns counter-clockwise
// ((x, y) -> (-y, x) each), then u = x - y (right), v = (x + y) / 2 - z (down): a 2:1 projection seen from +x +y.
(function (root) {
  "use strict";

  const NOT_RECORDED = "not recorded";
  const EMPTY_CITY_TEXT = "No projects recorded yet.";
  const NO_READING = "no reading";
  const NO_LIMIT = "no limit";
  const SIDES = ["n", "e", "s", "w"];
  const CLUMPS = 20;
  const ISO_PITCH = Math.atan(1 / Math.SQRT2); // 35.26 degrees: the elevation of the direction (1, 1, 1)
  const TIER_NAMES = { 1: "hut", 2: "cottage", 3: "two-storey house", 4: "large house with a wing", 5: "hall with a tower" };

  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const str = (v) => (typeof v === "string" && v !== "" ? v : null);

  // ------------------------------------------------------------------------------------------------ the town plan

  function lotCentre(r, c, pitch) {
    return [(c - 2.5) * pitch, (r - 2.5) * pitch];
  }
  // city_kit.turn: k quarter turns counter-clockwise seen from above
  function turn(p, k) {
    let x = p[0], y = p[1];
    for (let i = 0; i < ((k % 4) + 4) % 4; i++) [x, y] = [-y, x];
    return [x, y];
  }
  // The locked view's turn angle for a free-camera yaw, and back. yaw = the compass angle (from +x toward +y) of the
  // direction from the target to the eye. The kit's side k is seen from R(-k 90deg) (1, 1): yaw = 45deg - theta.
  const thetaOfYaw = (yaw) => Math.PI / 4 - yaw;
  const yawOfTheta = (theta) => Math.PI / 4 - theta;
  const yawOfSide = (k) => yawOfTheta((k * Math.PI) / 2);
  // the nearest quarter-turn side to a yaw (0..3)
  function sideOfYaw(yaw) {
    const k = Math.round(thetaOfYaw(yaw) / (Math.PI / 2));
    return ((k % 4) + 4) % 4;
  }

  // ------------------------------------------------------------------------------------------------ matrices
  // 4x4, column-major (WebGL's order): m[col * 4 + row].

  function mul(a, b) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    return o;
  }
  function invert(m) {
    const a = m, o = new Float64Array(16);
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4];
    const b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
    const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12];
    const b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1 / det;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det;
    o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
    o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det;
    o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det;
    o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
    o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det;
    o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det;
    o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
    o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det;
    o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det;
    o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
    o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det;
    o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
    return o;
  }
  function transform(m, p) {
    const x = p[0], y = p[1], z = p[2], w = p.length > 3 ? p[3] : 1;
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12] * w,
      m[1] * x + m[5] * y + m[9] * z + m[13] * w,
      m[2] * x + m[6] * y + m[10] * z + m[14] * w,
      m[3] * x + m[7] * y + m[11] * z + m[15] * w,
    ];
  }
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), o = new Float64Array(16);
    o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = (2 * far * near) / (near - far);
    return o;
  }
  function ortho(l, r, b, t, n, f) {
    const o = new Float64Array(16);
    o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n);
    o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1;
    return o;
  }
  function lookAt(eye, at, up) {
    let zx = eye[0] - at[0], zy = eye[1] - at[1], zz = eye[2] - at[2];
    let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    const o = new Float64Array(16);
    o[0] = xx; o[4] = xy; o[8] = xz; o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    o[1] = yx; o[5] = yy; o[9] = yz; o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    o[2] = zx; o[6] = zy; o[10] = zz; o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    o[15] = 1;
    return o;
  }

  // The kit's projection for a turn angle theta (k * 90deg = side k), before any scale: {u, v, w}; w grows toward
  // the viewer (the depth order of the kit's draw list is by x + y of the turned point).
  function isoProject(p, theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    const x = p[0] * c - p[1] * s, y = p[0] * s + p[1] * c, z = p[2] || 0;
    return { u: x - y, v: (x + y) / 2 - z, w: x + y + z };
  }

  // The locked view: clip = M * world. scale = screen px per kit unit (the kit's 1x is 2 * 0.7 = 1.4 px per world
  // unit horizontally); target = the world point (z = 0) at the middle of a W x H canvas; depth spans +- D world units.
  function isoMatrix(theta, scale, target, W, H, D) {
    D = D || 4000;
    const c = Math.cos(theta), s = Math.sin(theta);
    const t = isoProject([target[0], target[1], 0], theta);
    const kx = (2 * scale) / W, ky = (2 * scale) / H;
    const m = new Float64Array(16);
    // u = x (c - s) - y (s + c); v = x (c + s) / 2 + y (c - s) / 2 - z; w = x (c + s) + y (c - s) + z
    m[0] = (c - s) * kx; m[4] = -(s + c) * kx; m[8] = 0; m[12] = -t.u * kx;
    m[1] = (-(c + s) / 2) * ky; m[5] = (-(c - s) / 2) * ky; m[9] = ky; m[13] = t.v * ky;
    m[2] = -(c + s) / D; m[6] = -(c - s) / D; m[10] = -1 / D; m[14] = t.w / D;
    m[15] = 1;
    return m;
  }

  // The sun of the view turned by theta: the kit keeps engine.py's sun fixed on the screen while the world turns
  // under it, so in world axes it is turned back by -theta.
  function sunOf(L, theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return [L[0] * c + L[1] * s, -L[0] * s + L[1] * c, L[2]];
  }

  // The free view: a perspective camera at dist from target, at compass yaw and elevation pitch.
  const FOV = (32 * Math.PI) / 180;
  function eyeOf(target, yaw, pitch, dist) {
    const cp = Math.cos(pitch);
    return [target[0] + dist * cp * Math.cos(yaw), target[1] + dist * cp * Math.sin(yaw), (target[2] || 0) + dist * Math.sin(pitch)];
  }
  // The kit's picture is a mirror image of what a right-handed camera at its eye would see (+x runs to the RIGHT of
  // the screen although the eye stands on the +x +y side), so the free camera is mirrored left-right too: the two
  // modes then show the same town, and both wind faces clockwise (the page culls with frontFace CW).
  const MIRROR_X = new Float64Array([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  // reach: how far past the target the land goes (the far plane), default 4000
  function freeMatrix(target, yaw, pitch, dist, W, H, reach) {
    const eye = eyeOf(target, yaw, pitch, dist);
    const view = lookAt(eye, [target[0], target[1], target[2] || 0], [0, 0, 1]);
    const proj = perspective(FOV, W / H, Math.max(2, dist * 0.02), dist * 4 + (reach || 4000));
    return mul(MIRROR_X, mul(proj, view));
  }
  // the free distance that shows the ground at about the locked view's size
  const distOfScale = (scale, H) => H / (2 * Math.tan(FOV / 2)) / scale * 0.82;
  const scaleOfDist = (dist, H) => H / (2 * Math.tan(FOV / 2)) / dist * 0.82;

  // ------------------------------------------------------------------------------------------------ picking

  // The ray under a canvas pixel (px, py from the top left) for a view-projection matrix.
  function pickRay(vp, px, py, W, H) {
    const inv = invert(vp);
    if (!inv) return null;
    const nx = (px / W) * 2 - 1, ny = 1 - (py / H) * 2;
    const a = transform(inv, [nx, ny, -1, 1]), b = transform(inv, [nx, ny, 1, 1]);
    const o = [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
    const f = [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
    const d = [f[0] - o[0], f[1] - o[1], f[2] - o[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    return { o, d: [d[0] / l, d[1] / l, d[2] / l] };
  }
  // distance along the ray to an axis-aligned box [x0, y0, z0, x1, y1, z1], or null
  function rayBox(ray, box) {
    let tn = -Infinity, tf = Infinity;
    for (let i = 0; i < 3; i++) {
      const o = ray.o[i], d = ray.d[i], lo = box[i], hi = box[i + 3];
      if (Math.abs(d) < 1e-12) {
        if (o < lo || o > hi) return null;
        continue;
      }
      let t0 = (lo - o) / d, t1 = (hi - o) / d;
      if (t0 > t1) [t0, t1] = [t1, t0];
      if (t0 > tn) tn = t0;
      if (t1 < tf) tf = t1;
      if (tn > tf) return null;
    }
    if (tf < 0) return null;
    return Math.max(tn, 0);
  }
  // the nearest of [{id, box}] the ray hits, or null
  function pick(ray, items) {
    let best = null, bt = Infinity;
    if (!ray) return null;
    for (const it of items) {
      const t = rayBox(ray, it.box);
      if (t !== null && t < bt) { bt = t; best = it.id; }
    }
    return best;
  }
  // where the ray meets the ground plane z = h, or null
  function rayGround(ray, h) {
    if (!ray || Math.abs(ray.d[2]) < 1e-9) return null;
    const t = ((h || 0) - ray.o[2]) / ray.d[2];
    if (t < 0) return null;
    return [ray.o[0] + ray.d[0] * t, ray.o[1] + ray.d[1] * t, h || 0];
  }

  // ------------------------------------------------------------------------------------------------ meshes

  // export_mesh.py's record -> typed arrays. b64 decodes a base64 string to a Uint8Array.
  function decodeMesh(doc, b64) {
    if (!isObj(doc) || doc.v !== 1) throw new Error("not a mesh record (v 1)");
    const n = doc.n;
    const qb = b64(doc.q), db = b64(doc.d), mb = b64(doc.m);
    if (qb.length !== n * 12 || db.length !== n || mb.length !== n) throw new Error(`mesh ${doc.id}: ${n} quads but ${qb.length / 12} boxes, ${db.length} normals, ${mb.length} materials`);
    const q = new Int16Array(n * 6);
    const dv = new DataView(qb.buffer, qb.byteOffset, qb.byteLength);
    for (let i = 0; i < n * 6; i++) q[i] = dv.getInt16(i * 2, true);
    const pal = {};
    for (const k of Object.keys(doc.pal || {})) pal[k] = doc.pal[k];
    return { id: doc.id, n, vs: doc.vs, o: doc.o, bbox: doc.bbox, q, d: db, m: mb, pal };
  }

  const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  // The 4 corners of an axis-aligned face (lo, hi: its box, flat along the normal's axis), counter-clockwise seen
  // from the side its normal (index dir) points to.
  function quadCorners(lo, hi, dir) {
    const a = dir >> 1, b = (a + 1) % 3, c = (a + 2) % 3;
    const pts = [[lo[b], lo[c]], [hi[b], lo[c]], [hi[b], hi[c]], [lo[b], hi[c]]];
    if (dir & 1) pts.reverse();
    return pts.map(([pb, pc]) => {
      const p = [0, 0, 0];
      p[a] = (dir & 1) ? lo[a] : hi[a]; p[b] = pb; p[c] = pc;
      return p;
    });
  }

  // Vertex arrays for a decoded mesh: 4 corners per quad, counter-clockwise seen from outside.
  // pos Float32 x 3 (world units), col Uint8 x 4 (r, g, b, normal index), idx Uint16 or Uint32 (6 per quad).
  function meshGeometry(mesh) {
    const n = mesh.n, vs = mesh.vs, o = mesh.o;
    const pos = new Float32Array(n * 12), col = new Uint8Array(n * 16);
    const idx = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
    for (let i = 0; i < n; i++) {
      const lo = [mesh.q[i * 6], mesh.q[i * 6 + 1], mesh.q[i * 6 + 2]], hi = [mesh.q[i * 6 + 3], mesh.q[i * 6 + 4], mesh.q[i * 6 + 5]];
      const dir = mesh.d[i];
      const pts = quadCorners(lo, hi, dir);
      const rgb = mesh.pal[String(mesh.m[i])] || [255, 0, 255];
      for (let k = 0; k < 4; k++) {
        const p = pts[k];
        const v = i * 4 + k;
        pos[v * 3] = o[0] + p[0] * vs; pos[v * 3 + 1] = o[1] + p[1] * vs; pos[v * 3 + 2] = o[2] + p[2] * vs;
        col[v * 4] = rgb[0]; col[v * 4 + 1] = rgb[1]; col[v * 4 + 2] = rgb[2]; col[v * 4 + 3] = dir;
      }
      const v0 = i * 4;
      idx.set([v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3], i * 6);
    }
    return { pos, col, idx, verts: n * 4, tris: n * 2 };
  }

  // ------------------------------------------------------------------------------------------------ the woods

  // Which kit wood stands for which limit, the rule of citymodel.js: grove = 5-hour, forest = all models, a model's
  // stand prefers the kit stand of its own tree, else the first free one. kitWoods: {name: {limit, kind}}.
  function kitWoodKind(name, w) {
    const l = String((w && w.limit) || "").toLowerCase();
    if (name === "grove" || l.includes("5-hour")) return "grove";
    if (name === "forest" || l.includes("all models")) return "forest";
    return "stand";
  }
  function assignWoods(kitWoods, list) {
    const out = {};
    const names = Object.keys(kitWoods || {});
    const ws = Array.isArray(list) ? list.filter(isObj) : [];
    for (const n of names) out[n] = null;
    for (const n of names) {
      const k = kitWoodKind(n, kitWoods[n]);
      if (k !== "stand") out[n] = ws.find((w) => w.kind === k) || null;
    }
    const free = names.filter((n) => kitWoodKind(n, kitWoods[n]) === "stand");
    for (const w of ws.filter((x) => x.kind === "stand")) {
      if (!free.length) break;
      let i = free.findIndex((n) => kitWoods[n].kind === w.tree);
      if (i < 0) i = 0;
      out[free[i]] = w;
      free.splice(i, 1);
    }
    return out;
  }
  // One patch: "clump" | "stumps" | "saplings", and whether it is drawn in mist (no reading, or no limit for this wood)
  // or thin (over 80 %). Patch 0 is the end of its arc nearest the opening (forestRing), so k stumps are the first k
  // patches: the cleared stretch is one piece that starts there; then the saplings, then standing trees.
  function clumpLook(w, i) {
    if (!w || !w.reading) return { look: "clump", mist: true, thin: false };
    const stumps = num(w.stumps) || 0, saplings = num(w.saplings) || 0;
    if (i < stumps) return { look: "stumps", mist: false, thin: false };
    if (i < stumps + saplings) return { look: "saplings", mist: false, thin: false };
    return { look: "clump", mist: false, thin: !!w.thin };
  }
  // A wood's label. w: the reading's wood or null; listed: whether there is a list of limits at all. A wood the list
  // has no limit for says "no limit" (citymodel.js's words); with no list at all nothing is known: "no reading".
  function woodLabel(kitName, kitWood, w, listed) {
    const name = (w && (str(w.label) || str(w.id))) || (kitWood && str(kitWood.limit)) || kitName;
    if (!w) return `${name}: ${listed ? NO_LIMIT : NO_READING}`;
    if (!w.reading) return `${name}: ${NO_READING}`;
    const left = Math.max(0, Math.min(100, Math.round(100 - (num(w.percent) || 0))));
    return `${name}: ${left} % left`;
  }

  // ------------------------------------------------------------------------------------------------ the facts card

  function fmtInt(n) {
    const v = num(n);
    if (v === null) return NOT_RECORDED;
    const s = String(Math.round(Math.abs(v)));
    return (v < 0 ? "-" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDate(ms) {
    const v = num(ms);
    if (v === null) return NOT_RECORDED;
    const d = new Date(v);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }
  function fmtHours(ms) {
    const v = num(ms);
    if (v === null) return NOT_RECORDED;
    const h = v / 3600000;
    return h < 10 ? `${h.toFixed(1)} h` : `${fmtInt(h)} h`;
  }
  function fmtCost(c) {
    const v = num(c);
    if (v === null) return NOT_RECORDED;
    return `$${v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
  }
  function fmtBig(n) {
    const v = num(n);
    if (v === null) return NOT_RECORDED;
    const a = Math.abs(v);
    if (a >= 1e9) return `${(v / 1e9).toFixed(1)} G`;
    if (a >= 1e6) return `${(v / 1e6).toFixed(1)} M`;
    if (a >= 1e4) return `${(v / 1e3).toFixed(0)} k`;
    return fmtInt(v);
  }
  // models: {name: tokens} or [name] or [{model, tokens}]
  function fmtModels(m) {
    let list = [];
    if (Array.isArray(m)) list = m.map((x) => (isObj(x) ? [str(x.model) || str(x.name), num(x.tokens)] : [str(x), null]));
    else if (isObj(m)) list = Object.keys(m).map((k) => [k, num(m[k])]);
    list = list.filter((x) => x[0]);
    if (!list.length) return NOT_RECORDED;
    list.sort((a, b) => (b[1] || 0) - (a[1] || 0));
    return list.map(([k, t]) => (t === null ? k.replace(/^claude-/, "") : `${k.replace(/^claude-/, "")} (${fmtBig(t)} tokens)`)).join(", ");
  }
  const homeTilde = (p) => String(p).replace(/^\/home\/[^/]+(?=\/|$)/, "~");
  // all tracked text is shown beside the lines of code when it is more than 1.5 times as much
  const differsALot = (lines, all) => num(lines) !== null && num(all) !== null && all > lines * 1.5 && all - lines >= 1000;

  // The card's rows [[label, text]] for one project of city.json. Every unknown is "not recorded", never 0.
  function factsRows(p) {
    if (!isObj(p)) return [];
    const f = isObj(p.facts) ? p.facts : {};
    const t = num(p.tier);
    const rows = [];
    rows.push(["Building", t !== null && TIER_NAMES[t] ? `tier ${t}, ${TIER_NAMES[t]}` : NOT_RECORDED]);
    rows.push(["Lines of code", fmtInt(p.lines)]);
    if (differsALot(p.lines, p.allLines)) rows.push(["All tracked text", `${fmtInt(p.allLines)} lines`]);
    rows.push(["Files", num(p.codeFiles) !== null && num(p.files) !== null && p.codeFiles !== p.files ? `${fmtInt(p.files)} (${fmtInt(p.codeFiles)} code)` : fmtInt(p.files)]);
    rows.push(["Design", str(p.design) || NOT_RECORDED]);
    rows.push(["Street", str(p.street) ? homeTilde(p.street) : NOT_RECORDED]);
    rows.push(["Builds", fmtInt(p.builds)]);
    rows.push(["First build", fmtDate(p.firstBuildAt)]);
    rows.push(["Last build", fmtDate(p.lastBuildAt)]);
    rows.push(["Commits", fmtInt(f.commits)]);
    rows.push(["Lines added in commits (all files)", fmtInt(f.added)]);
    rows.push(["Lines removed in commits (all files)", fmtInt(f.removed)]);
    rows.push(["Agent sessions", fmtInt(f.sessions)]);
    rows.push(["Active time", fmtHours(f.activeMs)]);
    rows.push(["Tokens in (uncached)", fmtInt(f.tokensIn)]);
    rows.push(["Tokens out", fmtInt(f.tokensOut)]);
    rows.push(["Cost", fmtCost(f.cost)]);
    rows.push(["Models", fmtModels(f.models)]);
    rows.push(["First seen", fmtDate(f.first)]);
    rows.push(["Last seen", fmtDate(f.last)]);
    return rows;
  }

  // ------------------------------------------------------------------------------------------------ the ground

  // Top and side faces of the town ground as quads [x0, y0, z0, x1, y1, z1, colourName, dir]: plain grass round
  // everything, the road square one voxel below the lots, the gate road out of the +y edge, wheel ruts, each lot's
  // trodden path from its +y road to its middle. h = the road's depth (one voxel, 1 / 1.4).
  function groundQuads(world, far) {
    const P = world.pitch, T = world.town_half, LOT = world.lot, G = world.gate_w, R = world.road;
    const h = 1 / 1.4, F = far || 2600, gateEnd = world.plan_half || 505;
    const q = [];
    const top = (x0, y0, x1, y1, z, c) => q.push([x0, y0, z, x1, y1, z, c, 4]);
    // grass round the town (four pieces; the +y piece leaves the gate road open)
    top(-F, -F, F, -T, 0, "grass");
    top(-F, -T, -T, T, 0, "grass"); top(T, -T, F, T, 0, "grass");
    top(-F, T, -G / 2, F, 0, "grass"); top(G / 2, T, F, F, 0, "grass");
    top(-G / 2, gateEnd, G / 2, F, 0, "grass");
    // the road square and the gate road, one voxel down
    top(-T, -T, T, T, -h, "road");
    top(-G / 2, T, G / 2, gateEnd, -h, "road");
    // the cut edges of the road: the grass steps down into it
    q.push([-T, -T, -h, T, -T, 0, "edge", 2]); q.push([-T, T, -h, -G / 2, T, 0, "edge", 3]); q.push([G / 2, T, -h, T, T, 0, "edge", 3]);
    q.push([-T, -T, -h, -T, T, 0, "edge", 0]); q.push([T, -T, -h, T, T, 0, "edge", 1]);
    q.push([-G / 2, T, -h, -G / 2, gateEnd, 0, "edge", 0]); q.push([G / 2, T, -h, G / 2, gateEnd, 0, "edge", 1]);
    // wheel ruts along every road's centre line, +- 4.2
    const lines = [];
    for (let k = 0; k <= 6; k++) lines.push(-T + R / 2 + k * P);
    const rz = -h + 0.05, rw = 0.75;
    for (const L of lines)
      for (const s of [-4.2, 4.2]) {
        top(-T + 2, L + s - rw, T - 2, L + s + rw, rz, "rut");
        top(L + s - rw, -T + 2, L + s + rw, T - 2, rz, "rut");
      }
    for (const s of [-6.5, 6.5]) top(s - rw, T, s + rw, gateEnd, rz, "rut");
    // the lots: grass in 11-unit tiles of slightly different shades (the sprites' mottled turf), a trodden path
    for (let r = 0; r < 6; r++)
      for (let c = 0; c < 6; c++) {
        const [cx, cy] = lotCentre(r, c, P), hl = LOT / 2, n = 10, st = LOT / n;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            const hsh = Math.abs(Math.sin((cx + i * 13.7) * 12.9898 + (cy + j * 7.3) * 78.233) * 43758.5453) % 1;
            top(cx - hl + i * st, cy - hl + j * st, cx - hl + (i + 1) * st, cy - hl + (j + 1) * st, 0, hsh < 0.33 ? "lot0" : hsh < 0.66 ? "lot1" : "lot2");
          }
        top(cx - 3.6, cy, cx + 3.6, cy + hl, 0.04, "path");
      }
    return q;
  }

  // ------------------------------------------------------------------------------------------------ the villages
  // city.json version 2 (design section 14): one village per project on a world grid by its `cell`, each the 6 by 6
  // plan, its buildings a hall and one per build on their `lot`. A version 1 file (projects only) becomes villages
  // holding only their hall, in order of first activity, 4 to a row: the rules of citymodel.js, so both views agree.

  const VILLAGE_LOTS = 8; // villages stand this many lot pitches apart (citymodel.js)
  const WORLD_COLS = 4;
  const HALL_LOT = { row: 2, col: 2 };
  const TIER_LIMITS = [1000, 4000, 16000, 64000]; // a hall, by the codebase's lines (city.js)
  const BUILD_LIMITS = [500, 2000, 8000, 20000]; // a build, by the lines it added (city.js)
  function tierOfLines(lines, limits) {
    const n = num(lines);
    if (n === null || n < 0) return 1;
    let t = 1;
    for (const lim of limits) if (n >= lim) t += 1;
    return t;
  }
  const validTier = (t) => Number.isInteger(t) && t >= 1 && t <= 5;
  const validCell = (c) => isObj(c) && Number.isInteger(c.row) && Number.isInteger(c.col) && c.row >= 0 && c.col >= 0 && c.row < 1000 && c.col < 1000;
  function lotOf(b) {
    const l = b && b.lot;
    const r = l ? l.row : null, c = l ? l.col : null;
    return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < 6 && c >= 0 && c < 6 ? [r, c] : null;
  }
  function cleanBuilding(b, villageName) {
    if (!isObj(b) || !str(b.id)) return null;
    const l = lotOf(b);
    if (!l) return null;
    const kind = b.kind === "build" ? "build" : "hall";
    const tier = validTier(b.tier) ? b.tier : tierOfLines(b.lines, kind === "build" ? BUILD_LIMITS : TIER_LIMITS);
    return {
      id: b.id, kind, title: str(b.title) || (kind === "hall" ? villageName : "Untitled build"), row: l[0], col: l[1],
      lines: num(b.lines), tier, design: str(b.design), startedAt: num(b.startedAt), lastAt: num(b.lastAt),
      parts: isObj(b.parts) && num(b.parts.done) !== null && num(b.parts.total) !== null ? { done: b.parts.done, total: b.parts.total } : null,
      // a hall is the code that was there: it is never under construction. A build is unfinished only when it says so.
      finished: kind === "hall" ? true : b.finished === true ? true : b.finished === false ? false : null,
      terminal: str(b.terminal),
    };
  }
  // city -> [{id, root, name, cell, legacy, p (the project, for the facts card), buildings}]: one village per cell and
  // per id (the first wins), one building per lot (the first wins).
  function villagesOf(city) {
    if (!isObj(city)) return [];
    const projects = Array.isArray(city.projects) ? city.projects.filter((p) => isObj(p) && str(p.id)) : [];
    const byId = {};
    for (const p of projects) if (!byId[p.id]) byId[p.id] = p;
    const out = [], cells = new Set(), ids = new Set();
    const take = (v) => {
      const k = `${v.cell.row},${v.cell.col}`;
      if (cells.has(k) || ids.has(v.id)) return;
      cells.add(k); ids.add(v.id);
      out.push(v);
    };
    if (Array.isArray(city.villages)) {
      for (const raw of city.villages) {
        if (!isObj(raw) || !str(raw.id) || !validCell(raw.cell)) continue;
        const name = str(raw.name) || String(raw.id).split("/").filter(Boolean).pop() || raw.id;
        const v = { id: raw.id, root: str(raw.root) || raw.id, name, cell: { row: raw.cell.row, col: raw.cell.col }, legacy: false, buildings: [] };
        const lots = new Set();
        for (const b of Array.isArray(raw.buildings) ? raw.buildings : []) {
          const c = cleanBuilding(b, name);
          if (!c || lots.has(`${c.row}-${c.col}`)) continue;
          lots.add(`${c.row}-${c.col}`);
          v.buildings.push(c);
        }
        const builds = v.buildings.filter((b) => b.kind === "build");
        const starts = builds.map((b) => b.startedAt).filter((x) => x !== null);
        const ends = builds.map((b) => (b.lastAt !== null ? b.lastAt : b.startedAt)).filter((x) => x !== null);
        const base = byId[raw.id] || {};
        v.p = Object.assign({}, base, raw, {
          name, root: v.root, builds: builds.length,
          firstBuildAt: starts.length ? Math.min.apply(null, starts) : null, lastBuildAt: ends.length ? Math.max.apply(null, ends) : null,
        });
        take(v);
      }
      return out;
    }
    const first = (p) => (isObj(p.facts) ? num(p.facts.first) : null);
    const order = projects.slice().sort((a, b) => {
      const fa = first(a), fb = first(b);
      if (fa !== fb) { if (fa === null) return 1; if (fb === null) return -1; return fa - fb; }
      return String(a.name || a.id).localeCompare(String(b.name || b.id)) || String(a.id).localeCompare(String(b.id));
    });
    order.forEach((p, i) => {
      const name = str(p.name) || p.id;
      take({
        id: p.id, root: str(p.root) || p.id, name, cell: { row: Math.floor(i / WORLD_COLS), col: i % WORLD_COLS }, legacy: true,
        p: Object.assign({}, p, { name }),
        buildings: [{ id: `${p.id}#hall`, kind: "hall", title: name, row: HALL_LOT.row, col: HALL_LOT.col, lines: num(p.lines),
          tier: validTier(p.tier) ? p.tier : tierOfLines(p.lines, TIER_LIMITS), design: str(p.design),
          startedAt: isObj(p.facts) ? num(p.facts.first) : null, lastAt: isObj(p.facts) ? num(p.facts.last) : null,
          parts: null, finished: true, terminal: null }],
      });
    });
    return out;
  }

  // ------------------------------------------------------------------------------------------------ the ring
  // One forest round the whole land, ported from citymodel.js forestRing (the Herdr view) so a patch stands where
  // the Build tab puts it: a band RING_ROWS trees deep that follows the land's outline (the rectangle of the villages'
  // plans) at RING_GAP, corners rounded, one opening on the gate side (+y, in the middle). From the opening's +x end
  // round to its other end the band is cut into four arcs in a fixed order and share (RING_ARCS). Each arc is 20
  // patches (5 % of its limit each); a patch is a cluster of trees placed by a fixed seed in world coordinates. Patch 0
  // of an arc is its end nearest the opening (along the band). The numbers below must stay citymodel.js's (a test
  // compares the patches).
  const RING_ARCS = [["grove", 1 / 6], ["stand-back-right", 1 / 6], ["forest", 1 / 2], ["stand-back-left", 1 / 6]];
  const RING_GAP = 70, RING_STEP = 54, RING_ROWS = 4, RING_OPENING = 560, RING_CORNER = 160;
  // citymodel.js planHalfOf(kit): the plan image's half width in world units (the kit's plan, 2816 px wide, / (4 * 1.4));
  // the town export's plan_half (505) is the gate road's end, a little different
  const RING_PLAN_HALF = 2816 / 5.6;

  function seeded(key) { // a number in [0, 1) from a text (FNV-1a, then a xorshift mix): citymodel.js's
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  // The band's middle line (a rounded rectangle cut open at the gate): {total, at(s) -> {x, y, nx, ny}}, n outward.
  function ringPath(Cx, Cy, r, open) {
    const segs = [];
    const line = (ax, ay, bx, by, nx, ny) => {
      const len = Math.hypot(bx - ax, by - ay);
      if (len > 0) segs.push({ len, at: (t) => ({ x: ax + ((bx - ax) * t) / len, y: ay + ((by - ay) * t) / len, nx, ny }) });
    };
    const arc = (cx, cy, a0) => {
      const len = (Math.PI / 2) * r;
      segs.push({ len, at: (t) => { const a = a0 - t / r; return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) }; } });
    };
    const ix = Cx - r, iy = Cy - r;
    line(open / 2, Cy, ix, Cy, 0, 1);
    arc(ix, iy, Math.PI / 2);
    line(Cx, iy, Cx, -iy, 1, 0);
    arc(ix, -iy, 0);
    line(ix, -Cy, -ix, -Cy, 0, -1);
    arc(-ix, -iy, -Math.PI / 2);
    line(-Cx, -iy, -Cx, iy, -1, 0);
    arc(-ix, iy, -Math.PI);
    line(-ix, Cy, -open / 2, Cy, 0, 1);
    const total = segs.reduce((s, g) => s + g.len, 0);
    const at = (s) => {
      let t = Math.max(0, Math.min(total, s));
      for (const g of segs) { if (t <= g.len) return g.at(t); t -= g.len; }
      return segs[segs.length - 1].at(segs[segs.length - 1].len);
    };
    return { total, at };
  }
  // The ring for a land whose village middles span |x| <= hx, |y| <= hy. kitWoods: {name: {sprite: [..]}}.
  // farOut: null, or {rows, step (world units)}: then each patch also has `far`, a thinned set of trees in `rows`
  // staggered rows (at least one tree a patch), laid as citymodel.js lays its far trees.
  // -> {Cx, Cy, depth, total, opening, arcs: [{wood, s0, s1, fromEnd}], at,
  //     patches: {<wood>: [{wood, index, s0, s1, trees: [{x, y, sprite}], far: [..], box: [x0, y0, x1, y1]}] x 20}}
  function forestRing(kitWoods, hx, hy, farOut, planHalf) {
    const farStep = farOut ? farOut.step : 0, farRows = farOut ? farOut.rows : 0;
    const half = planHalf || RING_PLAN_HALF;
    const depth = RING_ROWS * RING_STEP;
    const Cx = hx + half + RING_GAP + depth / 2, Cy = hy + half + RING_GAP + depth / 2;
    const r = RING_CORNER + depth / 2;
    const path = ringPath(Cx, Cy, r, RING_OPENING);
    const kw = kitWoods || {};
    const arcsIn = RING_ARCS.filter(([n]) => isObj(kw[n]));
    for (const n of Object.keys(kw)) if (!arcsIn.some(([m]) => m === n)) arcsIn.push([n, 1 / 6]);
    const sum = arcsIn.reduce((s, a) => s + a[1], 0) || 1;
    const arcs = [];
    let s = 0;
    for (const [wood, share] of arcsIn) {
      const len = (path.total * share) / sum;
      arcs.push({ wood, s0: s, s1: s + len, fromEnd: path.total - (s + len) < s });
      s += len;
    }
    const point = (u, v) => { const p = path.at(u); return { x: p.x + p.nx * v, y: p.y + p.ny * v }; };
    const spriteOf = (w, key) => {
      const list = Array.isArray(kw[w] && kw[w].sprite) && kw[w].sprite.length ? kw[w].sprite : ["oak-1"];
      return list[Math.floor(seeded(key) * list.length) % list.length];
    };
    const patches = {};
    for (const a of arcs) {
      const plen = (a.s1 - a.s0) / CLUMPS;
      const list = [];
      for (let i = 0; i < CLUMPS; i++) {
        const p0 = a.fromEnd ? a.s1 - (i + 1) * plen : a.s0 + i * plen;
        const cols = Math.max(1, Math.round(plen / RING_STEP));
        const trees = [];
        for (let row = 0; row < RING_ROWS; row++) for (let c = 0; c < cols; c++) {
          const key = `${a.wood}:${i}:${row}:${c}`;
          const ju = (seeded(key + "u") - 0.5) * 0.5, jv = (seeded(key + "v") - 0.5) * 0.5;
          const fu = Math.max(0.04, Math.min(0.96, (c + 0.5 + (row % 2 ? 0.25 : -0.25) + ju) / cols));
          const fv = Math.max(0.06, Math.min(0.94, (row + 0.5 + jv) / RING_ROWS));
          trees.push(Object.assign(point(p0 + fu * plen, (fv - 0.5) * depth), { sprite: spriteOf(a.wood, key) }));
        }
        const far = [];
        if (farStep > 0) {
          const fc = Math.max(1, Math.round(plen / farStep));
          for (let row = 0; row < farRows; row++) for (let c = 0; c < fc; c++) {
            const key = `${a.wood}:${i}:far${row}:${c}`;
            const fu = Math.max(0.04, Math.min(0.96, (c + 0.5 + (row % 2 ? 0.25 : -0.25) + (seeded(key + "u") - 0.5) * 0.3) / fc));
            const fv = (row + 0.5) / farRows + (seeded(key + "v") - 0.5) * 0.15;
            far.push(Object.assign(point(p0 + fu * plen, (fv - 0.5) * depth * 0.8), { sprite: spriteOf(a.wood, key) }));
          }
        }
        // the patch's ground box, with room for a tree's crown (for culling)
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        for (const t of trees.concat(far)) { box[0] = Math.min(box[0], t.x - 70); box[1] = Math.min(box[1], t.y - 70); box[2] = Math.max(box[2], t.x + 70); box[3] = Math.max(box[3], t.y + 70); }
        list.push({ wood: a.wood, index: i, s0: p0, s1: p0 + plen, trees, far, box });
      }
      patches[a.wood] = list;
    }
    return { Cx, Cy, depth, total: path.total, opening: RING_OPENING, arcs, patches, at: path.at };
  }

  // How thin the woods are drawn at a zoom: scale = screen px per world unit (the locked view's scale, or the free
  // view's scaleOfDist). Close in every tree of a patch; further out fewer, larger trees in staggered rows, so the band
  // stays closed and the triangles stay few (one tree mesh is 900 to 11 000 triangles).
  const FOREST_LOD = [
    { min: 0.5, rows: 0, step: 0, scale: 1 },
    { min: 0.25, rows: 3, step: 70, scale: 1.2 },
    { min: 0, rows: 3, step: 105, scale: 1.45 },
  ];
  function forestLod(scale) {
    for (let i = 0; i < FOREST_LOD.length; i++) if (scale >= FOREST_LOD[i].min) return i;
    return FOREST_LOD.length - 1;
  }
  // The trees to draw: [{model ("clump-oak-1", "stumps-pine-2", ...), x, y, scale, flags (4 mist, 8 thin), wood, index,
  // look}]. ring: forestRing made with FOREST_LOD[lod] as farOut (lod 0: none needed); list: the woods of the reading,
  // or null (no list: every wood in mist); rect: [x0, y0, x1, y1] on the ground: only the patches that meet it; or null.
  function forestInstances(ring, kitWoods, list, lod, rect) {
    const assigned = assignWoods(kitWoods, list || []);
    const L = FOREST_LOD[lod] || FOREST_LOD[0];
    const out = [];
    for (const a of ring.arcs) {
      const w = list ? assigned[a.wood] : null;
      for (const pt of ring.patches[a.wood]) {
        if (rect && (pt.box[0] > rect[2] || pt.box[2] < rect[0] || pt.box[1] > rect[3] || pt.box[3] < rect[1])) continue;
        const look = clumpLook(w, pt.index);
        const trees = L.rows ? pt.far : pt.trees;
        const flags = (look.mist ? 4 : 0) | (look.thin ? 8 : 0);
        for (const t of trees) out.push({ model: `${look.look}-${t.sprite}`, x: t.x, y: t.y, scale: L.scale, flags, wood: a.wood, index: pt.index, look: look.look });
      }
    }
    return out;
  }
  // One label per wood, over the middle of its arc: [{wood, text, unknown, at: [x, y, z]}].
  function forestLabels(ring, kitWoods, list) {
    const assigned = assignWoods(kitWoods, list || []);
    return ring.arcs.map((a) => {
      const w = list ? assigned[a.wood] : null;
      const p = ring.at((a.s0 + a.s1) / 2);
      return { wood: a.wood, text: woodLabel(a.wood, kitWoods[a.wood], w, Boolean(list)), unknown: !w || !w.reading, at: [p.x, p.y, 75] };
    });
  }

  // The land in world units (side n axes, the land's middle at 0, 0): every village's middle, every building's place,
  // the forest ring round it.
  // world: the kit's town sizes (pitch, town_half, plan_half). -> {P, hx, hy, rows, cols, villages, buildings, ring, box}
  function landLayout(villages, world, kitWoods) {
    const pitch = world.pitch, P = VILLAGE_LOTS * pitch;
    let rows = 1, cols = 1;
    for (const v of villages) { rows = Math.max(rows, v.cell.row + 1); cols = Math.max(cols, v.cell.col + 1); }
    const hx = ((cols - 1) * P) / 2, hy = ((rows - 1) * P) / 2;
    const vs = [], bs = [];
    for (const v of villages) {
      const lv = Object.assign({}, v, { x: v.cell.col * P - hx, y: v.cell.row * P - hy });
      lv.buildings = v.buildings.map((b) => {
        const [lx, ly] = lotCentre(b.row, b.col, pitch);
        return Object.assign({}, b, { vid: v.id, x: lv.x + lx, y: lv.y + ly });
      });
      vs.push(lv);
      bs.push(...lv.buildings);
    }
    const ring = forestRing(kitWoods, hx, hy, null);
    // the box everything stands in (the plans and the ring), for the camera's limits
    const ex = ring.Cx + ring.depth / 2 + 40, ey = ring.Cy + ring.depth / 2 + 40;
    const x0 = -ex, x1 = ex, y0 = -ey, y1 = ey;
    return { P, hx, hy, rows, cols, villages: vs, buildings: bs, ring, box: [x0, y0, x1, y1] };
  }

  // The plain grass between and round the villages, as top quads: the cells with no village, and a frame out to `far`
  // beyond the grid. Each village's own ground (groundQuads with far = P / 2) fills its cell.
  function landGrass(layout, far) {
    const P = layout.P, F = far || 3000, q = [];
    const gx0 = -layout.hx - P / 2, gx1 = layout.hx + P / 2, gy0 = -layout.hy - P / 2, gy1 = layout.hy + P / 2;
    const top = (x0, y0, x1, y1) => q.push([x0, y0, 0, x1, y1, 0, "grass", 4]);
    top(gx0 - F, gy0 - F, gx1 + F, gy0); top(gx0 - F, gy1, gx1 + F, gy1 + F);
    top(gx0 - F, gy0, gx0, gy1); top(gx1, gy0, gx1 + F, gy1);
    // no village yet: the page draws one empty plan in the middle, so that cell is not grass either
    const taken = new Set(layout.villages.length ? layout.villages.map((v) => `${v.cell.row},${v.cell.col}`) : ["0,0"]);
    for (let r = 0; r < layout.rows; r++)
      for (let c = 0; c < layout.cols; c++)
        if (!taken.has(`${r},${c}`)) top(gx0 + c * P, gy0 + r * P, gx0 + (c + 1) * P, gy0 + (r + 1) * P);
    return q;
  }

  // What a click can hit: every building's box (its tier mesh's bbox at its place, raised by lift when selected).
  // bboxOf(building) -> [x0, y0, z0, x1, y1, z1] of the mesh it is drawn with; liftOf(building) -> units. -> [{id: "b:<id>", vid, box}]
  function buildingBoxes(layout, bboxOf, liftOf) {
    const out = [];
    for (const v of layout.villages)
      for (const b of v.buildings) {
        const bb = bboxOf(b), lift = liftOf ? liftOf(b) : 0;
        out.push({ id: `b:${b.id}`, vid: v.id, box: [bb[0] + b.x, bb[1] + b.y, bb[2] + lift, bb[3] + b.x, bb[4] + b.y, bb[5] + lift] });
      }
    return out;
  }
  // the village whose town square holds the ground point (x, y), or null
  function villageAt(layout, x, y, half) {
    return layout.villages.find((v) => Math.abs(x - v.x) <= half && Math.abs(y - v.y) <= half) || null;
  }

  // ------------------------------------------------------------------------------------------------ the scaffold
  // only a build that says it is not finished stands in scaffolding (a hall never does; unknown is not "unfinished")
  const needsScaffold = (b) => isObj(b) && b.kind === "build" && b.finished === false;
  // A build that is not finished stands in a frame of thin posts and planks round its box (bbox: the tier mesh's
  // [x0, y0, z0, x1, y1, z1] about its lot centre). -> boxes [x0, y0, z0, x1, y1, z1, colour] ("post" | "plank").
  function scaffoldBoxes(bbox) {
    const out = [];
    const g = 4, t = 1.6, h = Math.max(14, bbox[5] * 0.72); // off the walls, post thickness, how high it goes
    const X0 = bbox[0] - g, X1 = bbox[3] + g, Y0 = bbox[1] - g, Y1 = bbox[4] + g;
    const along = (a, b) => { const n = Math.max(1, Math.ceil((b - a) / 26)); const s = []; for (let i = 0; i <= n; i++) s.push(a + ((b - a) * i) / n); return s; };
    const xs = along(X0, X1), ys = along(Y0, Y1);
    const post = (x, y) => out.push([x - t / 2, y - t / 2, 0, x + t / 2, y + t / 2, h, "post"]);
    for (const x of xs) { post(x, Y0); post(x, Y1); }
    for (let i = 1; i < ys.length - 1; i++) { post(X0, ys[i]); post(X1, ys[i]); }
    // a walkway of planks every 13 units of height, and a rail above the top one
    const levels = [];
    for (let z = 12; z < h - 2; z += 13) levels.push(z);
    const w = 3.2, th = 0.8;
    for (const z of levels) {
      out.push([X0 - w / 2, Y0 - w / 2, z, X1 + w / 2, Y0 + w / 2, z + th, "plank"]);
      out.push([X0 - w / 2, Y1 - w / 2, z, X1 + w / 2, Y1 + w / 2, z + th, "plank"]);
      out.push([X0 - w / 2, Y0 + w / 2, z, X0 + w / 2, Y1 - w / 2, z + th, "plank"]);
      out.push([X1 - w / 2, Y0 + w / 2, z, X1 + w / 2, Y1 - w / 2, z + th, "plank"]);
    }
    const rz = h - 1, r = 0.9;
    out.push([X0, Y0 - r / 2, rz, X1, Y0 + r / 2, rz + r, "plank"]); out.push([X0, Y1 - r / 2, rz, X1, Y1 + r / 2, rz + r, "plank"]);
    out.push([X0 - r / 2, Y0, rz, X0 + r / 2, Y1, rz + r, "plank"]); out.push([X1 - r / 2, Y0, rz, X1 + r / 2, Y1, rz + r, "plank"]);
    return out;
  }
  // boxes -> quads [x0, y0, z0, x1, y1, z1, colour, dir] (five faces: the bottom is never seen)
  function boxQuads(boxes) {
    const q = [];
    for (const b of boxes) {
      const [x0, y0, z0, x1, y1, z1, c] = b;
      q.push([x1, y0, z0, x1, y1, z1, c, 0], [x0, y0, z0, x0, y1, z1, c, 1], [x0, y1, z0, x1, y1, z1, c, 2], [x0, y0, z0, x1, y0, z1, c, 3], [x0, y0, z1, x1, y1, z1, c, 4]);
    }
    return q;
  }
  // quads -> vertex arrays as meshGeometry makes them; colourOf(name, dir) -> [r, g, b]
  function quadsGeometry(quads, colourOf) {
    const n = quads.length;
    const pos = new Float32Array(n * 12), col = new Uint8Array(n * 16), idx = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
    quads.forEach((q, i) => {
      const dir = q[7], rgb = colourOf(q[6], dir);
      quadCorners([q[0], q[1], q[2]], [q[3], q[4], q[5]], dir).forEach((p, k) => {
        const v = i * 4 + k;
        pos[v * 3] = p[0]; pos[v * 3 + 1] = p[1]; pos[v * 3 + 2] = p[2];
        col[v * 4] = rgb[0]; col[v * 4 + 1] = rgb[1]; col[v * 4 + 2] = rgb[2]; col[v * 4 + 3] = dir;
      });
      const v0 = i * 4;
      idx[i * 6] = v0; idx[i * 6 + 1] = v0 + 1; idx[i * 6 + 2] = v0 + 2; idx[i * 6 + 3] = v0; idx[i * 6 + 4] = v0 + 2; idx[i * 6 + 5] = v0 + 3;
    });
    return { pos, col, idx, verts: n * 4, tris: n * 2 };
  }

  // ------------------------------------------------------------------------------------------------ designs
  // A building's design is a family of five tier meshes: "cottage" is meshes/t1..t5.js, any other comes from
  // meshes/designs/index.js (window.STORY_DESIGN_MESHES = {<name>: {label, tiers: {"1": {id, file}}}}). A design
  // that is not there, or lacks the tier, is drawn as the cottage of that tier and says so on the card.
  // -> {model, file (from meshes/), design, label, fellBack}
  function modelFor(b, designs) {
    const t = validTier(b && b.tier) ? b.tier : 1;
    const d = str(b && b.design) || "cottage";
    const cottage = { model: `t${t}`, file: `t${t}.js`, design: d, label: "Cottage", fellBack: false };
    if (d === "cottage") return cottage;
    const e = isObj(designs) && isObj(designs[d]) ? designs[d] : null;
    const tt = e && isObj(e.tiers) && isObj(e.tiers[String(t)]) ? e.tiers[String(t)] : null;
    if (tt && str(tt.id) && /^[a-z0-9][a-z0-9_-]*$/.test(tt.id)) {
      return { model: tt.id, file: str(tt.file) || `designs/${d}/${tt.id}.js`, design: d, label: str(e.label) || d, fellBack: false };
    }
    return Object.assign(cottage, { fellBack: true });
  }
  // the card's Design line
  function designText(b, designs) {
    if (!b || !str(b.design)) return NOT_RECORDED;
    const m = modelFor(b, designs);
    return m.fellBack ? `design ${m.design} is not installed, drawn as a cottage` : m.label;
  }

  // ------------------------------------------------------------------------------------------------ the cards

  const tierWordOf = (t) => (validTier(t) ? TIER_NAMES[t] : NOT_RECORDED);
  // "Not finished: N of M parts done" says only what the data shows: the page has no state files, so it cannot tell
  // whether a session is working on it now (Herdr's 6-hour "in work" rule).
  function finishedText(b) {
    if (!b || b.kind === "hall") return "yes";
    if (b.finished === true) return "yes";
    if (b.finished === false) return b.parts ? `Not finished: ${fmtInt(b.parts.done)} of ${fmtInt(b.parts.total)} parts done` : `Not finished: parts ${NOT_RECORDED}`;
    return NOT_RECORDED;
  }
  // The card of a build. Every unknown is "not recorded", never 0.
  function buildRows(b, designs) {
    if (!isObj(b)) return [];
    return [
      ["Lines of code", num(b.lines) === null ? NOT_RECORDED : `${fmtInt(b.lines)} added`],
      ["Building", validTier(b.tier) ? `tier ${b.tier}, ${TIER_NAMES[b.tier]}` : NOT_RECORDED],
      ["Design", designText(b, designs)],
      ["Started", fmtDate(b.startedAt)],
      ["Last worked on", fmtDate(b.lastAt)],
      ["Parts done", b.parts ? `${fmtInt(b.parts.done)} of ${fmtInt(b.parts.total)}` : NOT_RECORDED],
      ["Finished", finishedText(b)],
    ];
  }

  // ------------------------------------------------------------------------------------------------ framing

  // The locked view that shows world points pts [[x, y, z]] whole at turn theta in a W x H view, `pad` of it left
  // free, `cover` px on the right hidden (by the card): {scale, target}.
  function fitIso(theta, pts, W, H, pad, cover) {
    pad = pad === undefined ? 0.1 : pad; cover = cover || 0;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of pts) {
      const q = isoProject(p, theta);
      u0 = Math.min(u0, q.u); u1 = Math.max(u1, q.u); v0 = Math.min(v0, q.v); v1 = Math.max(v1, q.v);
    }
    const Wf = Math.max(1, W - cover);
    const scale = Math.min((Wf * (1 - pad)) / Math.max(1, u1 - u0), (H * (1 - pad)) / Math.max(1, v1 - v0));
    const uc = (u0 + u1) / 2 + cover / 2 / scale, vc = (v0 + v1) / 2;
    // back from (u, v) at z = 0 to the world: turned x' = v + u / 2, y' = v - u / 2, then turned back by -theta
    const xt = vc + uc / 2, yt = vc - uc / 2, c = Math.cos(theta), s = Math.sin(theta);
    return { scale, target: [xt * c + yt * s, -xt * s + yt * c] };
  }
  // The points that frame one village: its plan's corners on the ground, and its buildings' tops. heights: {tier:
  // height} or a function of the building.
  function villagePoints(v, world, heights) {
    const ph = world.plan_half || 505, T = world.town_half;
    const pts = [[v.x - T, v.y - T, 0], [v.x + T, v.y - T, 0], [v.x - T, v.y + T, 0], [v.x + T, v.y + T, 0], [v.x, v.y + ph, 0]];
    const h = (b) => (typeof heights === "function" ? heights(b) : heights && heights[b.tier]) || 60;
    for (const b of v.buildings || []) pts.push([b.x, b.y, h(b)]);
    return pts;
  }
  function landPoints(layout) {
    const [x0, y0, x1, y1] = layout.box;
    return [[x0, y0, 0], [x1, y0, 0], [x0, y1, 0], [x1, y1, 0], [x0, y0, 60], [x1, y1, 60], [x0, y1, 60], [x1, y0, 60]];
  }

  // The fly to a village: about 0.6 s, eased in and out. from / to: {tx, ty, scale, dist}; t in seconds.
  const FLY_S = 0.6;
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  function flyAt(from, to, t, dur) {
    const k = ease(t / (dur || FLY_S));
    const lerp = (a, b) => a + (b - a) * k;
    const glerp = (a, b) => (a > 0 && b > 0 ? Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * k) : lerp(a, b));
    return { tx: lerp(from.tx, to.tx), ty: lerp(from.ty, to.ty), scale: glerp(from.scale, to.scale), dist: glerp(from.dist, to.dist), done: t >= (dur || FLY_S) };
  }

  // ------------------------------------------------------------------------------------------------ labels
  // Greedy: the labels [{x, y, w, h}] in the order given (most wanted first); one that would cover a kept one is
  // hidden. -> [true | false]
  function labelsShown(list, gap) {
    gap = gap === undefined ? 3 : gap;
    const kept = [];
    return list.map((L) => {
      if (L.hide) return false;
      for (const k of kept) if (L.x < k.x + k.w + gap && L.x + L.w + gap > k.x && L.y < k.y + k.h + gap && L.y + L.h + gap > k.y) return false;
      kept.push(L);
      return true;
    });
  }
  // How strongly the village names show, by how wide one village is on screen (px): full far out, gone once a village
  // fills most of the view; the building names show from where the village names start to fade.
  function villageLabelAlpha(villagePx, W) {
    const a = villagePx / Math.max(1, W);
    return a <= 0.5 ? 1 : a >= 0.85 ? 0 : 1 - (a - 0.5) / 0.35;
  }
  const buildingLabelsOn = (villagePx, W) => villagePx / Math.max(1, W) >= 0.45;

  // The shadow map's square: the ground in view with room round it, inside the land, its size in steps of 1.5 so a
  // small pan or zoom keeps the map. visible: [x0, y0, x1, y1] or null (the view reaches the horizon); land: the same
  // for the land; cur: the square now ({cx, cy, half}) or null. -> the square to use (cur itself when it still fits).
  const SHADOW_MIN = 420;
  function shadowSquare(visible, land, cur) {
    const lx0 = land[0], ly0 = land[1], lx1 = land[2], ly1 = land[3];
    let x0 = lx0, y0 = ly0, x1 = lx1, y1 = ly1;
    if (visible) { x0 = Math.max(lx0, visible[0] - 80); y0 = Math.max(ly0, visible[1] - 80); x1 = Math.min(lx1, visible[2] + 80); y1 = Math.min(ly1, visible[3] + 80); }
    if (x1 < x0) { x0 = x1 = (lx0 + lx1) / 2; }
    if (y1 < y0) { y0 = y1 = (ly0 + ly1) / 2; }
    const need = Math.max(SHADOW_MIN, (x1 - x0) / 2, (y1 - y0) / 2);
    if (cur && cur.half >= need && cur.half <= need * 2.3 && cur.cx - cur.half <= x0 && cur.cx + cur.half >= x1 && cur.cy - cur.half <= y0 && cur.cy + cur.half >= y1) return cur;
    let half = SHADOW_MIN;
    while (half < need * 1.25) half *= 1.5;
    const step = half / 4;
    const cx = Math.round((x0 + x1) / 2 / step) * step, cy = Math.round((y0 + y1) / 2 / step) * step;
    return { cx, cy, half };
  }

  root.StoryViewerLogic = {
    NOT_RECORDED, EMPTY_CITY_TEXT, NO_READING, NO_LIMIT, SIDES, CLUMPS, ISO_PITCH, TIER_NAMES, FOV, NORMALS,
    VILLAGE_LOTS, WORLD_COLS, HALL_LOT, TIER_LIMITS, BUILD_LIMITS, FLY_S, SHADOW_MIN,
    lotCentre, turn, thetaOfYaw, yawOfTheta, yawOfSide, sideOfYaw,
    mul, invert, transform, perspective, ortho, lookAt, isoProject, isoMatrix, sunOf, eyeOf, freeMatrix, distOfScale, scaleOfDist,
    pickRay, rayBox, pick, rayGround,
    decodeMesh, meshGeometry, quadCorners,
    kitWoodKind, assignWoods, clumpLook, woodLabel,
    RING_ARCS, RING_GAP, RING_STEP, RING_ROWS, RING_OPENING, RING_CORNER, RING_PLAN_HALF, FOREST_LOD,
    seeded, forestRing, forestLod, forestInstances, forestLabels,
    fmtInt, fmtDate, fmtHours, fmtCost, fmtBig, fmtModels, homeTilde, differsALot, factsRows,
    groundQuads,
    tierOfLines, villagesOf, landLayout, landGrass, buildingBoxes, villageAt, needsScaffold, scaffoldBoxes, boxQuads, quadsGeometry,
    modelFor, designText, tierWordOf, finishedText, buildRows, fitIso, villagePoints, landPoints, ease, flyAt, labelsShown, villageLabelAlpha,
    buildingLabelsOn, shadowSquare,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
