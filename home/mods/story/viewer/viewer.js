// BuildGame, 3D viewer. Vanilla WebGL2, no libraries, no network: everything comes from script files next to
// this page (logic.js, meshes/*.js from tools/story-art/export_mesh.py) and two data files Story writes
// (home/data/story/city-data.js -> window.STORY_CITY, woods-data.js -> window.STORY_WOODS = {at, woods}).
//
// The land: one village per project on the world grid by its `cell` (citymodel.js's spacing and turn), each the 6 by 6
// plan with its hall and its builds on their lots; the forest ring round the whole land (logic.js forestRing, the
// Herdr view's layout), its four woods in arcs of 20 patches.
//
// URL parameters (all optional): lock=0|1, side=n|e|s|w (locked view, default n, as the Build tab), turn=<deg> (free
// view, turned from that side), pitch=<deg> (free view), zoom=<x> (times the whole-land view), select=v:<village id> |
// b:<building id> | <village id> (selects it and frames its village), village=<id> (frames that village), fly=<id>
// (flies there after the start, as a click does), demo=full (40 villages of 12 buildings, invented: for measuring),
// bench=<frames> (render that many frames and write the times into #bench).
(function () {
  "use strict";
  const LG = window.StoryViewerLogic;
  const $ = (id) => document.getElementById(id);
  const Q = new URLSearchParams(location.search);
  const DATA = "../../../data/story/";

  // ---------------------------------------------------------------------------------------------- loading
  function loadScript(src) {
    return new Promise((res) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => res(true);
      s.onerror = () => { s.remove(); res(false); };
      document.head.appendChild(s);
    });
  }
  const b64 = (s) => {
    const bin = atob(s), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };

  // ---------------------------------------------------------------------------------------------- the light
  // engine.py's sun, (-0.30, 0.42, 0.86) normalised: from the -x, +y side, high. Three fixed shades fall out of it by
  // face direction (the +z, +y and -x faces take the sun, +x and -y only the sky).
  const TOWN = window.STORY_TOWN;
  const SUN = TOWN.light;
  const AMB = 0.6, SUNK = 0.68;
  const SUN_TINT = [1.08, 1.0, 0.86], SKY_TINT = [0.86, 0.93, 1.08];
  function shadeOf(dir) {
    const n = LG.NORMALS[dir];
    const ndl = Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]);
    const sky = 0.62 + 0.22 * n[2];
    return [0, 1, 2].map((i) => AMB * sky * SKY_TINT[i] + SUNK * ndl * SUN_TINT[i]);
  }
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  // ground colours as they should look in the sun (sampled from out/city-demo-s.png); the stored colour is divided by
  // the shade so the lit ground lands on them
  const GROUND = {
    grass: hex("#92b862"), lot0: hex("#a0c56b"), lot1: hex("#a4c86e"), lot2: hex("#9cc268"),
    road: hex("#c0a47f"), rut: hex("#9a7d5c"), path: hex("#b5b07a"), edge: hex("#8a6c4c"),
  };
  const SKY = hex("#c3d7e0"), MIST = hex("#e4eaec");

  // ---------------------------------------------------------------------------------------------- GL
  const canvas = $("view");
  const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  if (!gl) {
    $("message").textContent = "This page needs WebGL2, and this browser has none.";
    $("message").hidden = false;
    return;
  }

  const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aCol;
layout(location=2) in vec4 aInst;
layout(location=3) in float aScale;
uniform mat4 uVP;
uniform mat4 uLightVP;
uniform float uGrow;
uniform vec3 uCentre;
out vec3 vCol;
out vec3 vN;
out vec4 vLight;
out float vZ;
out vec3 vW;
flat out int vFlags;
const vec3 NS[6] = vec3[6](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1));
void main() {
  vec3 p = aPos * aScale;
  if (uGrow > 0.0) p = uCentre + (aPos - uCentre) * uGrow;
  vec3 w = p + vec3(aInst.xy, aInst.z);
  int dir = int(aCol.a * 255.0 + 0.5);
  vN = NS[dir];
  vCol = aCol.rgb;
  vZ = p.z;
  vW = w;
  vFlags = int(aInst.w + 0.5);
  vLight = uLightVP * vec4(w, 1.0);
  gl_Position = uVP * vec4(w, 1.0);
}`;
  const FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vCol;
in vec3 vN;
in vec4 vLight;
in float vZ;
in vec3 vW;
flat in int vFlags;
uniform sampler2DShadow uShadow;
uniform vec3 uSun;
uniform vec3 uEye;
uniform vec2 uHaze;
uniform vec3 uSky;
uniform vec3 uMist;
uniform vec4 uSolid;
uniform float uTexel;
out vec4 o;
void main() {
  if (uSolid.a > 0.0) { o = vec4(uSolid.rgb, 1.0); return; }
  ivec2 fp = ivec2(gl_FragCoord.xy);
  bool mist = (vFlags & 4) != 0, thin = (vFlags & 8) != 0, ground = (vFlags & 16) != 0;
  if (mist && ((fp.x + fp.y) & 1) == 0) discard;
  if (thin && ((fp.x + 2 * fp.y) % 3) == 0) discard;
  float ndl = max(dot(vN, uSun), 0.0);
  vec3 lp = vLight.xyz / vLight.w * 0.5 + 0.5;
  float sh = 1.0;
  if (ndl > 0.0 && lp.x > 0.0 && lp.x < 1.0 && lp.y > 0.0 && lp.y < 1.0) {
    float t = uTexel;
    sh = 0.25 * (texture(uShadow, lp + vec3(-t, -t, 0.0)) + texture(uShadow, lp + vec3(t, -t, 0.0))
               + texture(uShadow, lp + vec3(-t, t, 0.0)) + texture(uShadow, lp + vec3(t, t, 0.0)));
  }
  float sky = 0.62 + 0.22 * vN.z;
  // walls darken where they meet the ground (the sprites' dirt and damp line), cheap stand-in for occlusion
  float ao = (abs(vN.z) < 0.5 && !ground) ? mix(0.74, 1.0, clamp(vZ / 7.0, 0.0, 1.0)) : 1.0;
  vec3 light = ${AMB.toFixed(3)} * sky * ao * vec3(${SKY_TINT.join(",")}) + ${SUNK.toFixed(3)} * ndl * sh * vec3(${SUN_TINT.join(",")});
  vec3 c = vCol * light;
  // the renderer's ramps drift to warm yellow and lose colour toward the light end: lift sunlit faces the same way
  if (!ground) c += max(dot(light, vec3(0.333)) - 0.8, 0.0) * 0.55 * vec3(1.0, 0.82, 0.55);
  if ((vFlags & 1) != 0) c = mix(c, vec3(1.0, 0.86, 0.55), 0.10) * 1.06;
  if ((vFlags & 2) != 0) c *= 1.12;
  if (mist) c = mix(c, uMist, 0.55);
  float d = distance(vW, uEye);
  c = mix(c, uSky, smoothstep(uHaze.x, uHaze.y, d) * 0.9);
  o = vec4(c, 1.0);
}`;
  const SVS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=2) in vec4 aInst;
layout(location=3) in float aScale;
uniform mat4 uLightVP;
void main() {
  // a wood in mist casts no shadow: nobody knows whether it stands
  if ((int(aInst.w + 0.5) & 4) != 0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = uLightVP * vec4(aPos * aScale + vec3(aInst.xy, aInst.z), 1.0);
}`;
  const SFS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(1.0); }`;

  function program(vs, fs) {
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  const MAIN = program(VS, FS), SHAD = program(SVS, SFS);

  // ---------------------------------------------------------------------------------------------- shadows
  // One 2048 map over a square of the ground that follows the view (LG.shadowSquare): the ground in view with room
  // round it, inside the land, its size in steps of 1.5. Close in it is sharp (420 units half side: 0.6 units a
  // texel); far out it covers the whole land and is coarse, where a unit is a fraction of a pixel anyway. It is
  // redrawn only when the square changes, the sun turns (a quarter turn) or the buildings or woods change.
  const SM = 2048;
  const smTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, smTex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SM, SM);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const smFb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, smFb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, smTex, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  // The kit turns the model under a sun that stays put on the screen. The locked view does the same: its sun is
  // engine.py's turned with the view (and the shadows are redrawn while a quarter turn runs). The free view keeps the
  // sun where it was when it was unlocked, so turning round the land shows it lit from one side, like a real sun.
  function lightVPOf(s, sq) {
    const r = sq.half * Math.SQRT2, D = 3000 + r;
    return LG.mul(LG.ortho(-r, r, -r, r, Math.max(1, D - r - 600), D + r + 600),
      LG.lookAt([sq.cx + s[0] * D, sq.cy + s[1] * D, s[2] * D], [sq.cx, sq.cy, 0], [0, 0, 1]));
  }
  let sunTheta = null, freeTheta = 0, sunNow = SUN, shadowSq = { cx: 0, cy: 0, half: 840 }, LIGHT_VP = lightVPOf(SUN, shadowSq);
  function updateSun(theta) {
    if (sunTheta !== null && Math.abs(theta - sunTheta) < 1e-5) return;
    sunTheta = theta;
    sunNow = LG.sunOf(SUN, theta);
    LIGHT_VP = lightVPOf(sunNow, shadowSq);
    shadowDirty = true;
  }
  function updateShadowSquare() {
    const pts = [[0, 0], [view.W, 0], [0, view.H], [view.W, view.H]].map(([x, y]) => groundAt(cam, x, y));
    let vis = null;
    if (pts.every(Boolean)) {
      vis = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of pts) { vis[0] = Math.min(vis[0], p[0]); vis[1] = Math.min(vis[1], p[1]); vis[2] = Math.max(vis[2], p[0]); vis[3] = Math.max(vis[3], p[1]); }
    }
    const sq = LG.shadowSquare(vis, S.layout.box, shadowSq);
    if (sq !== shadowSq) {
      shadowSq = sq;
      LIGHT_VP = lightVPOf(sunNow, shadowSq);
      shadowDirty = true;
    }
  }

  // ---------------------------------------------------------------------------------------------- geometry
  // One VAO per model: its vertices (shared by every copy) and an instance buffer [x, y, lift, flags, scale] per copy.
  const models = {};
  const NOCAST = new Set(["ground", "land"]); // the ground receives shadows, it never casts them
  function upload(id, geo, bbox) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const pb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, geo.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const cb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.bufferData(gl.ARRAY_BUFFER, geo.col, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);
    const inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    instPointers();
    gl.bindVertexArray(null);
    models[id] = { vao, inst, count: geo.idx.length, type: geo.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, tris: geo.tris, bbox, n: 0, list: [] };
  }
  // the per-copy attributes of the instance buffer bound to ARRAY_BUFFER (into the bound VAO)
  function instPointers() {
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 20, 16); gl.vertexAttribDivisor(3, 1);
  }
  function setInstances(m, list) {
    m.list = list; m.n = list.length;
    const a = new Float32Array(list.length * 5);
    list.forEach((it, i) => a.set([it.x, it.y, it.lift || 0, it.flags || 0, it.scale || 1], i * 5));
    gl.bindBuffer(gl.ARRAY_BUFFER, m.inst); gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW);
  }
  // a colour that should look like t in the sun: divided by the face's shade
  const litColour = (t, dir) => { const sh = shadeOf(dir); return [0, 1, 2].map((k) => Math.max(0, Math.min(255, Math.round(t[k] / sh[k])))); };
  // timber of the scaffold: posts darker than the planks
  const TIMBER = { post: hex("#7a5634"), plank: hex("#b08250") };

  // ---------------------------------------------------------------------------------------------- the data
  const S = {
    city: null, woods: null, villages: [], layout: null, byKey: {}, selected: null, hover: null,
    pickables: [], // {key, box}
    woodLabels: [], villageLabels: [], buildingLabels: [],
  };
  const vKey = (id) => `v:${id}`, bKey = (id) => `b:${id}`;
  function demoCity() {
    // 40 villages of 12 buildings: a hall and 11 builds, every third one not finished (for measuring)
    const villages = [];
    const spiral = [[2, 2], [2, 3], [3, 3], [3, 2], [3, 1], [2, 1], [1, 1], [1, 2], [1, 3], [1, 4], [2, 4], [3, 4]];
    for (let i = 0; i < 40; i++) {
      const buildings = spiral.map(([r, c], k) => ({
        id: `demo-${i}-${k}`, kind: k ? "build" : "hall", title: k ? `Build ${k}` : `demo ${i}`, lot: { row: r, col: c },
        lines: k ? 300 * Math.pow(3, (i + k) % 5) : 2000 * Math.pow(4, i % 5), tier: 1 + ((i * 7 + k * 3) % 5), design: "cottage",
        startedAt: Date.now() - (40 - k) * 86400000, lastAt: Date.now() - (30 - k) * 86400000,
        parts: k ? { done: k % 3 ? 5 : 2, total: 5 } : null, finished: k ? k % 3 !== 0 : true, terminal: null,
      }));
      villages.push({ id: `/demo/v-${i}`, root: `/demo/v-${i}`, name: `demo village ${i}`, street: "/demo", cell: { row: Math.floor(i / 4), col: i % 4 }, lines: 1000, tier: 1 + (i % 5), facts: {}, buildings });
    }
    return { v: 2, world: { cols: 4 }, projects: [], villages };
  }
  function demoWoods() {
    return { at: Date.now(), woods: [
      { id: "session", label: "5-hour session", kind: "grove", tree: "oak", reading: true, percent: 35, standing: 13, stumps: 7, saplings: 0, thin: false },
      { id: "weekly_all", label: "Weekly, all models", kind: "forest", tree: "pine", reading: true, percent: 55, standing: 9, stumps: 11, saplings: 0, thin: false },
      { id: "weekly_opus", label: "Weekly, Opus", kind: "stand", tree: "autumn", reading: true, percent: 85, standing: 3, stumps: 17, saplings: 0, thin: true },
      { id: "weekly_sonnet", label: "Weekly, Sonnet", kind: "stand", tree: "oak", reading: true, percent: 10, standing: 18, stumps: 0, saplings: 2, thin: false },
    ] };
  }
  const villageOfKey = (key) => {
    const e = S.byKey[key];
    return e ? (e.v || e) : null;
  };

  // ---------------------------------------------------------------------------------------------- the camera
  const view = { W: 1, H: 1, dpr: 1 };
  const DEFAULT_SIDE = 0; // n, the Build tab's own side
  const cam = { lock: true, yaw: LG.yawOfSide(DEFAULT_SIDE), pitch: LG.ISO_PITCH, scale: 1, dist: 1000, tx: 0, ty: 0 };
  const goal = { ...cam };
  let glide = null; // {kind: "pan" | "orbit", vx, vy} after a drag
  let fly = null; // {from, to, t0}: the eased move to a village
  let DESIGNS = {}; // window.STORY_DESIGN_MESHES, less any mesh that did not load
  const heightOf = (b) => { const m = models[b.look.model]; return m ? m.bbox[5] : 60; };
  const reach = () => { const b = S.layout.box; return Math.hypot(b[2] - b[0], b[3] - b[1]); };
  function camMatrix(c) {
    if (c.lock) return LG.isoMatrix(LG.thetaOfYaw(c.yaw), c.scale * view.dpr, [c.tx, c.ty], view.W * view.dpr, view.H * view.dpr, Math.max(5000, reach()));
    return LG.freeMatrix([c.tx, c.ty, 0], c.yaw, c.pitch, c.dist, view.W, view.H, reach());
  }
  function eyeOf(c) {
    if (c.lock) {
      const d = 6000, y = c.yaw;
      return [c.tx + d * Math.cos(y) * Math.cos(LG.ISO_PITCH), c.ty + d * Math.sin(y) * Math.cos(LG.ISO_PITCH), d * Math.sin(LG.ISO_PITCH)];
    }
    return LG.eyeOf([c.tx, c.ty, 0], c.yaw, c.pitch, c.dist);
  }
  function groundAt(c, px, py) {
    return LG.rayGround(LG.pickRay(camMatrix(c), px, py, view.W, view.H), 0);
  }
  // the whole land, seen from a turn
  const landFit = (yaw) => LG.fitIso(LG.thetaOfYaw(yaw), LG.landPoints(S.layout), view.W, view.H, 0.06, 0);
  const minScale = () => landFit(goal.yaw).scale * 0.5;
  // the card covers the right of the view when there is room for both
  const cover = () => (view.W > 900 ? Math.round($("card").offsetWidth || 23 * parseFloat(getComputedStyle(document.documentElement).fontSize)) + 24 : 0);
  function villageFit(v, yaw, withCard) {
    return LG.fitIso(LG.thetaOfYaw(yaw), LG.villagePoints(v, TOWN.world, heightOf), view.W, view.H, 0.14, withCard ? cover() : 0);
  }
  function resetView(now) {
    fly = null;
    const yaw = LG.yawOfSide(DEFAULT_SIDE), f = landFit(yaw);
    Object.assign(goal, { lock: true, yaw, pitch: LG.ISO_PITCH, scale: f.scale, tx: f.target[0], ty: f.target[1] });
    goal.dist = LG.distOfScale(goal.scale, view.H);
    if (now) Object.assign(cam, goal);
    cam.lock = goal.lock;
    syncLock();
    kick();
  }
  function setLock(lock) {
    if (lock === goal.lock) return;
    fly = null;
    if (lock) {
      goal.scale = cam.scale = LG.scaleOfDist(goal.dist, view.H);
      const k = LG.sideOfYaw(goal.yaw);
      // the nearest quarter turn, reached the short way round
      let y = LG.yawOfSide(k);
      while (y - goal.yaw > Math.PI) y -= 2 * Math.PI;
      while (goal.yaw - y > Math.PI) y += 2 * Math.PI;
      goal.yaw = y; goal.pitch = LG.ISO_PITCH;
    } else {
      freeTheta = LG.thetaOfYaw(cam.yaw);
      goal.dist = cam.dist = LG.distOfScale(goal.scale, view.H);
      goal.pitch = cam.pitch = LG.ISO_PITCH;
    }
    goal.lock = cam.lock = lock;
    syncLock();
    kick();
  }
  function quarter(dirn) {
    goal.yaw += (dirn * Math.PI) / 2;
    kick();
  }
  function zoomAt(px, py, f) {
    fly = null;
    const before = groundAt(goal, px, py);
    const lo = minScale();
    if (goal.lock) goal.scale = Math.max(lo, Math.min(16, goal.scale * f));
    else goal.dist = Math.max(40, Math.min(LG.distOfScale(lo, view.H), goal.dist / f));
    const after = groundAt(goal, px, py);
    if (before && after) { goal.tx += before[0] - after[0]; goal.ty += before[1] - after[1]; }
    clampTarget(goal);
    kick();
  }
  function clampTarget(c) {
    const b = S.layout.box;
    c.tx = Math.max(b[0], Math.min(b[2], c.tx)); c.ty = Math.max(b[1], Math.min(b[3], c.ty));
  }
  const MIN_PITCH = (6 * Math.PI) / 180, MAX_PITCH = (88 * Math.PI) / 180;
  // Fly to a village: an eased move of about 0.6 s that ends framing it (beside the card when one is open).
  function flyTo(vid, now) {
    const v = S.layout.villages.find((x) => x.id === vid);
    if (!v) return;
    const f = villageFit(v, goal.yaw, Boolean(S.selected));
    const to = { tx: f.target[0], ty: f.target[1], scale: f.scale, dist: LG.distOfScale(f.scale, view.H) };
    glide = null;
    if (now) { fly = null; Object.assign(goal, to); Object.assign(cam, to); kick(); return; }
    fly = { from: { tx: cam.tx, ty: cam.ty, scale: cam.scale, dist: cam.dist }, to, t0: null };
    kick();
  }

  // ---------------------------------------------------------------------------------------------- the scene
  // The woods drawn now: how thin (LG.forestLod of the zoom) and which patches (those that meet the shadow square, which
  // holds the ground in view with room round it). Changed only when the level or the square changes.
  const forest = { lod: 0, rect: null, sq: null, trees: 0 };
  const rings = {};
  function ringAt(lod) {
    if (!lod) return S.layout.ring;
    if (!rings[lod]) rings[lod] = LG.forestRing(TOWN.woods, S.layout.hx, S.layout.hy, LG.FOREST_LOD[lod]);
    return rings[lod];
  }
  function updateForest() {
    const lod = LG.forestLod(cam.lock ? cam.scale : LG.scaleOfDist(cam.dist, view.H));
    if (lod === forest.lod && shadowSq === forest.sq) return false;
    forest.lod = lod; forest.sq = shadowSq;
    const m = 100, q = shadowSq;
    forest.rect = [q.cx - q.half - m, q.cy - q.half - m, q.cx + q.half + m, q.cy + q.half + m];
    buildScene(true);
    return true;
  }
  // shadows: false when only the hover changed (a tint: what casts a shadow stays the same)
  function buildScene(shadows = true) {
    const per = {};
    const add = (id, it) => (per[id] = per[id] || []).push(it);
    const selV = S.selected && S.selected.startsWith("v:") ? S.selected.slice(2) : null;
    // a village selected shows its hall selected: the hall stands for the project
    const isSel = (b) => S.selected === bKey(b.id) || (selV === b.vid && b.kind === "hall");
    for (const v of S.layout.villages)
      for (const b of v.buildings) {
        const sel = isSel(b), hov = S.hover === bKey(b.id), lift = sel ? 3 : 0;
        // one instanced draw per mesh: a design's tier, or the cottage's
        add(b.look.model, { x: b.x, y: b.y, lift, flags: (sel ? 1 : 0) | (hov ? 2 : 0) });
        if (LG.needsScaffold(b)) add(`scaffold-${b.look.model}`, { x: b.x, y: b.y, lift, flags: hov ? 2 : 0 });
      }
    S.pickables = LG.buildingBoxes(S.layout, (b) => models[b.look.model].bbox, (b) => (isSel(b) ? 3 : 0));
    // the forest ring: every tree of the patches near the view, or fewer, larger ones far out (LG.FOREST_LOD); one
    // instanced draw per tree mesh and look (clump, stumps, saplings of each sprite)
    const trees = LG.forestInstances(ringAt(forest.lod), TOWN.woods, S.woods ? S.woods.woods : null, forest.lod, forest.rect);
    for (const t of trees) add(t.model, t);
    forest.trees = trees.length;
    for (const id of Object.keys(models)) if (!NOCAST.has(id)) setInstances(models[id], per[id] || []);
    if (shadows) shadowDirty = true;
    kick();
  }
  // id -> file (from meshes/): the cottage family always (every design falls back to it), the woods, and the design
  // meshes some building is drawn with
  function neededModels() {
    const files = { t1: "t1.js", t2: "t2.js", t3: "t3.js", t4: "t4.js", t5: "t5.js" };
    for (const kw of Object.values(TOWN.woods)) for (const s of kw.sprite) for (const look of ["clump", "stumps", "saplings"]) files[`${look}-${s}`] = `${look}-${s}.js`;
    for (const b of S.layout.buildings) files[b.look.model] = b.look.file;
    return files;
  }
  function uploadGround() {
    // each village's ground (one model, one copy per village), and the plain grass between and round them
    const village = LG.groundQuads(TOWN.world, S.layout.P / 2);
    upload("ground", LG.quadsGeometry(village, (c, dir) => litColour(GROUND[c], dir)), [0, 0, 0, 0, 0, 0]);
    const spots = S.layout.villages.length ? S.layout.villages.map((v) => ({ x: v.x, y: v.y, lift: 0, flags: 16 })) : [{ x: 0, y: 0, lift: 0, flags: 16 }];
    setInstances(models.ground, spots);
    upload("land", LG.quadsGeometry(LG.landGrass(S.layout, 4000 + reach()), (c, dir) => litColour(GROUND[c], dir)), [0, 0, 0, 0, 0, 0]);
    setInstances(models.land, [{ x: 0, y: 0, lift: 0, flags: 16 }]);
  }
  function uploadScaffolds() {
    // one scaffold model per mesh an unfinished build is drawn with, sized to that mesh
    const ids = new Set(S.layout.buildings.filter(LG.needsScaffold).map((b) => b.look.model));
    for (const id of ids) {
      const bb = models[id].bbox;
      const boxes = LG.scaffoldBoxes(bb);
      upload(`scaffold-${id}`, LG.quadsGeometry(LG.boxQuads(boxes), (c, dir) => litColour(TIMBER[c], dir)), [bb[0] - 6, bb[1] - 6, 0, bb[3] + 6, bb[4] + 6, bb[5]]);
    }
  }

  // ---------------------------------------------------------------------------------------------- drawing
  let shadowDirty = true, dirty = true, raf = 0, lastT = 0;
  const stats = { calls: 0, tris: 0, frameMs: [], shadowCalls: 0, shadowDraws: 0 };
  function drawModels(cast) {
    let calls = 0, tris = 0;
    for (const id in models) {
      const m = models[id];
      if (!m.n || (cast && NOCAST.has(id))) continue;
      gl.bindVertexArray(m.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, m.n);
      calls++; tris += m.tris * m.n;
    }
    return { calls, tris };
  }
  function renderShadow() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, smFb);
    gl.viewport(0, 0, SM, SM);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE); // thin sheets (leaves, boards) cast from both sides
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2.0, 4.0);
    gl.useProgram(SHAD.p);
    gl.uniformMatrix4fv(SHAD.u.uLightVP, false, new Float32Array(LIGHT_VP));
    const r = drawModels(true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    stats.shadowCalls = r.calls; stats.shadowTris = r.tris; stats.shadowDraws++;
    shadowDirty = false;
  }
  function render() {
    updateSun(cam.lock ? LG.thetaOfYaw(cam.yaw) : freeTheta);
    updateShadowSquare();
    updateForest();
    if (shadowDirty) renderShadow();
    const W = canvas.width, H = canvas.height;
    gl.viewport(0, 0, W, H);
    gl.clearColor(SKY[0] / 255, SKY[1] / 255, SKY[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    // both cameras mirror the world like the kit's picture (logic.js freeMatrix), so outside faces wind clockwise
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CW);
    gl.useProgram(MAIN.p);
    const vp = camMatrix(cam);
    S.vp = vp;
    gl.uniformMatrix4fv(MAIN.u.uVP, false, new Float32Array(vp));
    gl.uniformMatrix4fv(MAIN.u.uLightVP, false, new Float32Array(LIGHT_VP));
    gl.uniform3fv(MAIN.u.uSun, sunNow);
    const eye = eyeOf(cam);
    gl.uniform3fv(MAIN.u.uEye, eye);
    const hz = cam.lock ? [1e6, 2e6] : [cam.dist * 1.6 + 900 + reach() * 0.3, cam.dist * 3.2 + 2200 + reach() * 0.6];
    gl.uniform2fv(MAIN.u.uHaze, hz);
    gl.uniform3fv(MAIN.u.uSky, SKY.map((x) => x / 255));
    gl.uniform3fv(MAIN.u.uMist, MIST.map((x) => x / 255));
    gl.uniform1f(MAIN.u.uTexel, 0.7 / SM);
    gl.uniform1f(MAIN.u.uGrow, 0);
    gl.uniform4fv(MAIN.u.uSolid, [0, 0, 0, 0]);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, smTex);
    gl.uniform1i(MAIN.u.uShadow, 0);
    const r = drawModels(false);
    // the selected building's outline: the model again, a little larger, only its back faces, in one colour
    const sel = selectedBuilding();
    if (sel) {
      const m = models[sel.look.model], bb = m.bbox;
      const cx = (bb[0] + bb[3]) / 2, cy = (bb[1] + bb[4]) / 2, cz = (bb[2] + bb[5]) / 2;
      const half = Math.max(bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]) / 2;
      const one = new Float32Array([sel.x, sel.y, 3, 1, 1]);
      gl.bindBuffer(gl.ARRAY_BUFFER, outlineInst);
      gl.bufferData(gl.ARRAY_BUFFER, one, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(m.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, outlineInst);
      instPointers();
      gl.uniform1f(MAIN.u.uGrow, 1 + 1.6 / half);
      gl.uniform3fv(MAIN.u.uCentre, [cx, cy, cz]);
      gl.uniform4fv(MAIN.u.uSolid, [1.0, 0.78, 0.25, 1]);
      gl.cullFace(gl.FRONT);
      gl.drawElements(gl.TRIANGLES, m.count, m.type, 0);
      gl.cullFace(gl.BACK);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.inst);
      instPointers();
      r.calls++; r.tris += m.tris;
    }
    gl.bindVertexArray(null);
    stats.calls = r.calls; stats.tris = r.tris;
    placeLabels();
  }
  const outlineInst = gl.createBuffer();
  function selectedBuilding() {
    if (!S.selected) return null;
    if (S.selected.startsWith("b:")) { const e = S.byKey[S.selected]; return e ? e.b : null; }
    const v = villageOfKey(S.selected);
    return v ? v.buildings.find((b) => b.kind === "hall") || null : null;
  }

  function kick() {
    dirty = true;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  const ANGLE_EPS = 1e-4;
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.1, lastT ? (t - lastT) / 1000 : 0.016);
    lastT = t;
    let moving = false;
    if (fly) {
      if (fly.t0 === null) fly.t0 = t;
      const at = LG.flyAt(fly.from, fly.to, (t - fly.t0) / 1000);
      for (const k of ["tx", "ty", "scale", "dist"]) goal[k] = cam[k] = at[k];
      if (at.done) fly = null;
      moving = true;
    }
    if (glide && !drag) {
      const k = Math.exp(-dt * 5);
      if (glide.kind === "pan") { goal.tx += glide.vx * dt; goal.ty += glide.vy * dt; clampTarget(goal); }
      else { goal.yaw += glide.vx * dt; goal.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, goal.pitch + glide.vy * dt)); }
      glide.vx *= k; glide.vy *= k;
      if (Math.hypot(glide.vx, glide.vy) < (glide.kind === "pan" ? 1 : 0.005)) glide = null;
      moving = true;
    }
    const a = 1 - Math.exp(-dt * 10);
    for (const key of ["yaw", "pitch", "tx", "ty"]) {
      const d = goal[key] - cam[key];
      if (Math.abs(d) > (key === "tx" || key === "ty" ? 0.01 : ANGLE_EPS)) { cam[key] += d * a; moving = true; } else cam[key] = goal[key];
    }
    for (const key of ["scale", "dist"]) {
      const d = Math.log(goal[key] / cam[key]);
      if (Math.abs(d) > 1e-4) { cam[key] *= Math.exp(d * a); moving = true; } else cam[key] = goal[key];
    }
    if (moving || dirty) {
      const t0 = performance.now();
      render();
      stats.frameMs.push(performance.now() - t0);
      if (stats.frameMs.length > 60) stats.frameMs.shift();
      showStats();
      dirty = false;
    }
    if (moving) raf = requestAnimationFrame(frame);
  }
  function showStats() {
    const avg = stats.frameMs.reduce((s, x) => s + x, 0) / Math.max(1, stats.frameMs.length);
    $("stats").textContent = `${stats.calls} draw calls, ${(stats.tris / 1e6).toFixed(2)} M triangles, ${avg.toFixed(1)} ms to submit`;
  }

  // ---------------------------------------------------------------------------------------------- words on the land
  const T_HALF = TOWN.world.town_half;
  function toScreen(vp, p) {
    const c = LG.transform(vp, [p[0], p[1], p[2] || 0, 1]);
    if (c[3] <= 0) return null;
    return [(c[0] / c[3] * 0.5 + 0.5) * view.W, (0.5 - c[1] / c[3] * 0.5) * view.H];
  }
  const size = (L) => { if (!L.w) { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; } return L; };
  function placeLabels() {
    const vp = S.vp, W = view.W, H = view.H;
    const want = []; // {L, x, y, w, h, alpha} in the order they are wanted
    const onScreen = (x, y, w, h) => x + w > 0 && x < W && y + h > 0 && y < H;
    // the village names: under the front corner of each village, fading as a village fills the view
    const closeVillages = new Set();
    const vWant = [];
    for (const L of S.villageLabels) {
      const v = L.v;
      const cs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => toScreen(vp, [v.x + a * T_HALF, v.y + b * T_HALF, 0]));
      const mid = toScreen(vp, [v.x, v.y, 0]);
      if (!mid || cs.some((c) => !c)) { L.el.style.display = "none"; continue; }
      const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]);
      const px = Math.max(...xs) - Math.min(...xs);
      if (LG.buildingLabelsOn(px, W) && Math.max(...xs) > 0 && Math.min(...xs) < W && Math.max(...ys) > 0 && Math.min(...ys) < H) closeVillages.add(v.id);
      const alpha = LG.villageLabelAlpha(px, W);
      size(L);
      const x = mid[0] - L.w / 2, y = Math.min(Math.max(...ys) + 6, H - L.h - 30);
      const sel = Boolean(S.selected) && villageOfKey(S.selected) === v;
      vWant.push({ L, x, y, w: L.w, h: L.h, alpha, sel, hide: alpha <= 0.02 || !onScreen(x, y, L.w, L.h) });
    }
    // the selected village first, then from the front of the view to the back
    vWant.sort((a, b) => (b.sel - a.sel) || (b.y - a.y));
    want.push(...vWant);
    // the building names of the villages seen close
    for (const L of S.buildingLabels) {
      if (!closeVillages.has(L.v.id)) { L.el.style.display = "none"; continue; }
      const p = toScreen(vp, [L.b.x, L.b.y, heightOf(L.b) + 10]);
      if (!p) { L.el.style.display = "none"; continue; }
      size(L);
      const x = p[0] - L.w / 2, y = p[1] - L.h;
      want.push({ L, x, y, w: L.w, h: L.h, alpha: 1, hide: !onScreen(x, y, L.w, L.h) });
    }
    // the woods' names last: they give way to the villages
    for (const L of S.woodLabels) {
      const p = toScreen(vp, L.at);
      if (!p) { L.el.style.display = "none"; continue; }
      size(L);
      const x = Math.max(6, Math.min(W - L.w - 6, p[0] - L.w / 2)), y = Math.max(6, Math.min(H - L.h - 30, p[1] - L.h));
      want.push({ L, x, y, w: L.w, h: L.h, alpha: 1, hide: !onScreen(p[0] - L.w / 2, p[1] - L.h, L.w, L.h) });
    }
    const shown = LG.labelsShown(want);
    want.forEach((it, i) => {
      const el = it.L.el;
      if (!shown[i]) { el.style.display = "none"; return; }
      el.style.display = "";
      el.style.opacity = it.alpha >= 0.999 ? "" : it.alpha.toFixed(2);
      el.style.pointerEvents = it.alpha > 0.3 ? "" : "none";
      el.style.transform = `translate(${Math.round(it.x)}px, ${Math.round(it.y)}px)`;
    });
  }
  function makeLabels() {
    const box = $("labels");
    box.textContent = "";
    S.woodLabels = []; S.villageLabels = []; S.buildingLabels = [];
    // one label per wood, over the middle of its arc of the ring
    for (const L of LG.forestLabels(S.layout.ring, TOWN.woods, S.woods ? S.woods.woods : null)) {
      const el = document.createElement("div");
      el.className = "wood-label" + (L.unknown ? " unknown" : "");
      el.textContent = L.text;
      el.dataset.wood = L.wood;
      box.appendChild(el);
      S.woodLabels.push({ el, at: L.at });
    }
    for (const v of S.layout.villages) {
      const el = document.createElement("button");
      el.className = "village-label";
      el.textContent = v.name;
      el.title = `${v.name}: fly there`;
      el.addEventListener("click", () => { select(vKey(v.id)); flyTo(v.id); });
      box.appendChild(el);
      S.villageLabels.push({ el, v });
      for (const b of v.buildings) {
        const bl = document.createElement("button");
        bl.className = "building-label" + (b.finished === false ? " unfinished" : "");
        bl.textContent = b.kind === "hall" ? "Hall" : b.title;
        bl.title = b.kind === "hall" ? `The hall of ${v.name}` : b.title;
        bl.addEventListener("click", () => select(bKey(b.id)));
        box.appendChild(bl);
        S.buildingLabels.push({ el: bl, v, b });
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- panels
  const tierWord = (b) => (Number.isInteger(b.tier) ? LG.TIER_NAMES[b.tier] || "" : "");
  function makeList() {
    const ul = $("list");
    ul.textContent = "";
    // the villages largest first (unknown size last), then by name; under each its hall and its builds by start
    const vs = [...S.layout.villages].sort((a, b) => ((typeof b.p.lines === "number" ? b.p.lines : -1) - (typeof a.p.lines === "number" ? a.p.lines : -1)) || String(a.name).localeCompare(String(b.name)));
    for (const v of vs) {
      const h = document.createElement("li");
      h.className = "village item";
      h.dataset.key = vKey(v.id);
      const n = document.createElement("span"); n.className = "name"; n.textContent = v.name;
      const nb = v.buildings.length;
      const t = document.createElement("span"); t.className = "tier"; t.textContent = `${nb} building${nb === 1 ? "" : "s"}`;
      h.append(n, t);
      h.title = LG.homeTilde(v.root);
      h.addEventListener("click", () => { select(vKey(v.id)); flyTo(v.id); });
      ul.appendChild(h);
      const bs = [...v.buildings].sort((a, b) => (a.kind === "hall" ? -1 : b.kind === "hall" ? 1 : (a.startedAt || 0) - (b.startedAt || 0)));
      for (const b of bs) {
        const li = document.createElement("li");
        li.className = "item building" + (b.finished === false ? " unfinished" : "");
        li.dataset.key = bKey(b.id);
        const bn = document.createElement("span"); bn.className = "name"; bn.textContent = b.kind === "hall" ? "Hall" : b.title;
        const bt = document.createElement("span"); bt.className = "tier"; bt.textContent = b.finished === false ? "not finished" : tierWord(b);
        li.append(bn, bt);
        li.title = b.kind === "hall" ? `The hall of ${v.name}` : b.title;
        li.addEventListener("click", () => { select(bKey(b.id)); flyTo(v.id); });
        ul.appendChild(li);
      }
    }
    const n = S.layout.villages.length;
    $("count").textContent = n ? `${n} village${n === 1 ? "" : "s"}` : "";
  }
  function showCard() {
    const card = $("card");
    for (const li of $("list").querySelectorAll(".item")) li.classList.toggle("on", li.dataset.key === S.selected);
    for (const L of S.villageLabels) L.el.classList.toggle("on", Boolean(S.selected) && villageOfKey(S.selected) === L.v);
    for (const L of S.buildingLabels) L.el.classList.toggle("on", S.selected === bKey(L.b.id));
    const e = S.byKey[S.selected];
    if (!e) { card.hidden = true; return; }
    let name, sub, rows;
    if (e.b && e.b.kind === "build") {
      name = e.b.title; sub = `${e.v.name}, a build`; rows = LG.buildRows(e.b, DESIGNS);
    } else {
      const v = e.v || e;
      // a village and its hall show the project's facts, the Design line the hall's as it is drawn
      name = v.name; sub = LG.homeTilde(v.root) + (e.b ? ", the hall" : ""); rows = LG.factsRows(v.p);
      const hall = v.buildings.find((x) => x.kind === "hall");
      if (hall && hall.design) rows = rows.map((r) => (r[0] === "Design" ? ["Design", LG.designText(hall, DESIGNS)] : r));
    }
    $("card-name").textContent = name;
    $("card-root").textContent = sub;
    const tb = $("card-rows");
    tb.textContent = "";
    for (const [k, val] of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th"); th.textContent = k;
      const td = document.createElement("td"); td.textContent = val;
      if (val === LG.NOT_RECORDED) td.className = "nr";
      else if (/^Not finished/.test(val)) td.className = "wip";
      tr.append(th, td);
      tb.appendChild(tr);
    }
    card.hidden = false;
  }
  function select(key) {
    S.selected = key && S.byKey[key] ? key : null;
    buildScene();
    showCard();
  }
  function syncLock() {
    $("mode-lock").classList.toggle("on", goal.lock);
    $("mode-free").classList.toggle("on", !goal.lock);
    $("mode-lock").setAttribute("aria-pressed", String(goal.lock));
    $("mode-free").setAttribute("aria-pressed", String(!goal.lock));
    $("hint").textContent = goal.lock
      ? "Drag to move, wheel to zoom, the arrows turn a quarter. Click a village name to fly there, a building for its facts."
      : "Drag to turn and tilt, right-drag or Shift-drag to move, wheel to zoom. Click a building for its facts.";
  }

  // ---------------------------------------------------------------------------------------------- input
  let drag = null;
  // what is under a pixel: a building, else the village whose ground it is, else nothing
  function hit(px, py) {
    const ray = LG.pickRay(camMatrix(cam), px, py, view.W, view.H);
    const b = LG.pick(ray, S.pickables);
    if (b) return b;
    const g = LG.rayGround(ray, 0);
    if (!g) return null;
    const v = LG.villageAt(S.layout, g[0], g[1], T_HALF);
    return v ? vKey(v.id) : null;
  }
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => {
    const [px, py] = local(e);
    canvas.setPointerCapture(e.pointerId);
    fly = null;
    const pan = goal.lock || e.button === 2 || e.button === 1 || e.shiftKey;
    Object.assign(cam, { tx: goal.tx, ty: goal.ty, yaw: goal.yaw, pitch: goal.pitch });
    drag = { kind: pan ? "pan" : "orbit", sx: px, sy: py, px, py, t: performance.now(), moved: false, anchor: groundAt(goal, px, py), vx: 0, vy: 0 };
    glide = null;
  });
  function tipOf(key) {
    const e = S.byKey[key];
    if (!e) return "";
    if (!e.b) { const n = e.buildings.length; return `${e.name}: ${n} building${n === 1 ? "" : "s"}`; }
    const b = e.b;
    const what = b.kind === "hall" ? `the hall of ${e.v.name}` : `${e.v.name}`;
    return `${b.kind === "hall" ? "Hall" : b.title} (${what})${tierWord(b) ? ", " + tierWord(b) : ""}${b.finished === false ? ", not finished" : ""}`;
  }
  canvas.addEventListener("pointermove", (e) => {
    const [px, py] = local(e);
    if (!drag) {
      const key = hit(px, py);
      const bkey = key && key.startsWith("b:") ? key : null;
      if (bkey !== S.hover) {
        S.hover = bkey;
        buildScene(false);
      }
      const tip = $("tip");
      if (key) {
        tip.textContent = tipOf(key);
        tip.style.transform = `translate(${Math.round(px + 14)}px, ${Math.round(py + 12)}px)`;
        tip.hidden = false;
        canvas.style.cursor = "pointer";
      } else { tip.hidden = true; canvas.style.cursor = ""; }
      return;
    }
    const now = performance.now(), dtm = Math.max(1, now - drag.t) / 1000;
    if (Math.hypot(px - drag.sx, py - drag.sy) > 4) drag.moved = true;
    if (!drag.moved) return;
    $("tip").hidden = true;
    if (drag.kind === "pan") {
      const g = groundAt(goal, px, py);
      if (drag.anchor && g) {
        const dx = drag.anchor[0] - g[0], dy = drag.anchor[1] - g[1];
        goal.tx += dx; goal.ty += dy; clampTarget(goal);
        cam.tx = goal.tx; cam.ty = goal.ty;
        drag.vx = drag.vx * 0.5 + (dx / dtm) * 0.5; drag.vy = drag.vy * 0.5 + (dy / dtm) * 0.5;
      }
    } else {
      const dyaw = -(px - drag.px) * 0.008, dp = (py - drag.py) * 0.006;
      goal.yaw += dyaw;
      goal.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, goal.pitch + dp));
      cam.yaw = goal.yaw; cam.pitch = goal.pitch;
      drag.vx = drag.vx * 0.5 + (dyaw / dtm) * 0.5; drag.vy = drag.vy * 0.5 + (dp / dtm) * 0.5;
    }
    drag.px = px; drag.py = py; drag.t = now;
    kick();
  });
  const end = (e) => {
    if (!drag) return;
    const [px, py] = local(e);
    if (!drag.moved && e.type === "pointerup" && e.button === 0) select(hit(px, py));
    else if (drag.moved && performance.now() - drag.t < 80) glide = { kind: drag.kind, vx: drag.vx, vy: drag.vy };
    drag = null;
    kick();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("pointerleave", () => { if (!drag && S.hover) { S.hover = null; $("tip").hidden = true; buildScene(false); } });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const [px, py] = local(e);
    const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomAt(px, py, Math.exp(-d * 0.0015));
  }, { passive: false });
  $("turn-left").addEventListener("click", () => quarter(-1));
  $("turn-right").addEventListener("click", () => quarter(1));
  $("mode-lock").addEventListener("click", () => setLock(true));
  $("mode-free").addEventListener("click", () => setLock(false));
  $("reset").addEventListener("click", () => resetView(false));
  $("card-close").addEventListener("click", () => select(null));
  window.addEventListener("keydown", (e) => {
    if (e.target && e.target.tagName === "INPUT") return;
    if (e.key === "Escape") select(null);
    else if (e.key === "q" || e.key === "Q") quarter(-1);
    else if (e.key === "e" || e.key === "E") quarter(1);
    else if (e.key === "r" || e.key === "R") resetView(false);
    else if (e.key === "l" || e.key === "L") setLock(!goal.lock);
  });

  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    view.W = Math.max(1, Math.round(r.width)); view.H = Math.max(1, Math.round(r.height));
    view.dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(view.W * view.dpr); canvas.height = Math.round(view.H * view.dpr);
    canvas.style.width = view.W + "px"; canvas.style.height = view.H + "px";
    kick();
  }
  window.addEventListener("resize", resize);

  // ---------------------------------------------------------------------------------------------- start
  async function start() {
    const demo = Q.get("demo") === "full";
    if (!demo) {
      await loadScript(DATA + "city-data.js");
      await loadScript(DATA + "woods-data.js");
    }
    const C = window.STORY_CITY;
    S.city = demo ? demoCity() : (C && (Array.isArray(C.villages) || Array.isArray(C.projects)) ? C : null);
    S.woods = demo ? demoWoods() : (window.STORY_WOODS && Array.isArray(window.STORY_WOODS.woods) ? window.STORY_WOODS : null);
    S.villages = LG.villagesOf(S.city);
    S.layout = LG.landLayout(S.villages, TOWN.world, TOWN.woods);
    S.byKey = {};
    for (const v of S.layout.villages) {
      S.byKey[vKey(v.id)] = v;
      for (const b of v.buildings) S.byKey[bKey(b.id)] = { b, v };
    }
    // the design meshes there are, then each building's mesh (its design's tier, else the cottage's)
    await loadScript("meshes/designs/index.js");
    DESIGNS = JSON.parse(JSON.stringify(window.STORY_DESIGN_MESHES || {}));
    const resolve = () => { for (const bl of S.layout.buildings) bl.look = LG.modelFor(bl, DESIGNS); };
    resolve();
    const files = neededModels();
    const need = Object.keys(files);
    const ok = await Promise.all(need.map((id) => (window.STORY_MESH && window.STORY_MESH[id] ? true : loadScript(`meshes/${files[id]}`))));
    const has = (id) => Boolean(window.STORY_MESH && window.STORY_MESH[id]);
    const missing = need.filter((id, i) => !ok[i] || !has(id));
    // a design mesh that did not load is as good as not installed: those buildings fall back to the cottage
    for (const d of Object.keys(DESIGNS)) for (const t of Object.keys(DESIGNS[d].tiers || {})) if (missing.includes(DESIGNS[d].tiers[t].id)) delete DESIGNS[d].tiers[t];
    resolve();
    for (const id of need) {
      if (!has(id)) continue;
      const doc = window.STORY_MESH[id];
      upload(id, LG.meshGeometry(LG.decodeMesh(doc, b64)), doc.bbox);
    }
    for (const id of missing) if (!models[id]) upload(id, { pos: new Float32Array(0), col: new Uint8Array(0), idx: new Uint16Array(0), tris: 0 }, [-30, -30, 0, 30, 30, 60]);
    uploadScaffolds();
    uploadGround();
    resize();
    makeList();
    makeLabels();
    resetView(true);
    // the view from the URL
    if (Q.get("side")) { const k = LG.SIDES.indexOf(Q.get("side")); if (k >= 0) { goal.yaw = cam.yaw = LG.yawOfSide(k); const f = landFit(goal.yaw); goal.scale = cam.scale = f.scale; goal.tx = cam.tx = f.target[0]; goal.ty = cam.ty = f.target[1]; } }
    if (Q.get("zoom")) { const z = Number(Q.get("zoom")); if (z > 0) goal.scale = cam.scale = landFit(goal.yaw).scale * z; }
    goal.dist = cam.dist = LG.distOfScale(goal.scale, view.H);
    if (Q.get("lock") === "0") {
      setLock(false);
      if (Q.get("turn")) goal.yaw = cam.yaw = goal.yaw + (Number(Q.get("turn")) * Math.PI) / 180;
      if (Q.get("pitch")) goal.pitch = cam.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, (Number(Q.get("pitch")) * Math.PI) / 180));
      if (Q.get("dist")) goal.dist = cam.dist = Number(Q.get("dist"));
    }
    const msg = $("message");
    if (!S.layout.villages.length) { msg.textContent = LG.EMPTY_CITY_TEXT; msg.hidden = false; }
    if (missing.length) { $("stats").title = `missing models: ${missing.join(", ")}`; }
    buildScene();
    if (Q.get("select")) {
      let key = Q.get("select");
      if (!/^[vb]:/.test(key)) key = vKey(key);
      select(key);
      const v = villageOfKey(S.selected);
      if (v) flyTo(v.id, true);
    }
    if (Q.get("village")) flyTo(Q.get("village"), true);
    render();
    showStats();
    if (Q.get("fly")) flyTo(Q.get("fly"));
    document.body.dataset.ready = "1";
    const bench = Number(Q.get("bench") || 0);
    if (bench > 0) runBench(bench);
  }
  // Render n frames back to back, each waited for (a 1-pixel read forces the GPU to finish), and report the times.
  function runBench(n) {
    const px = new Uint8Array(4), times = [];
    for (let i = 0; i < n; i++) {
      // every frame is new: locked, the land slides (a drag); free, the camera turns (the free sun stays put, so
      // neither redraws the shadows unless the view leaves the shadow square; a quarter turn does, timed apart below)
      if (cam.lock) cam.tx += 0.5; else cam.yaw += 0.01;
      const t0 = performance.now();
      render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      times.push(performance.now() - t0);
    }
    const t0 = performance.now();
    renderShadow();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const shadowMs = performance.now() - t0;
    times.sort((a, b) => a - b);
    const med = times[Math.floor(n / 2)], p90 = times[Math.floor(n * 0.9)];
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const out = { frames: n, villages: S.layout.villages.length, buildings: S.layout.buildings.length,
      medianMs: +med.toFixed(1), p90Ms: +p90.toFixed(1), shadowMs: +shadowMs.toFixed(1), drawCalls: stats.calls,
      shadowCalls: stats.shadowCalls, triangles: stats.tris, shadowTriangles: stats.shadowTris, shadowHalf: Math.round(shadowSq.half),
      forestLod: forest.lod, trees: forest.trees, scale: +(cam.lock ? cam.scale : LG.scaleOfDist(cam.dist, view.H)).toFixed(3),
      canvas: [canvas.width, canvas.height], renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
    $("bench").textContent = JSON.stringify(out);
  }
  start().catch((err) => {
    $("message").textContent = `BuildGame could not be drawn: ${err && err.message ? err.message : err}`;
    $("message").hidden = false;
    document.body.dataset.ready = "error";
  });
})();
