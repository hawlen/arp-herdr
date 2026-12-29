// Designs of buildings (design note sections 11 and 14): the rule (city.js), the collector applying data/story/designs.json,
// the model drawing the chosen design's images (citymodel.js), the picker's tiles and the choice file (designpick.js), and
// the kit export of tools/story-art/kit/designs (export_kit.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import KIT from "../../home/mods/story/kit/city/city-kit.js";
import { resolveDesign, designChoices, buildCity, DEFAULT_DESIGN } from "../../home/mods/story/city.js";
import { buildWorld, designOfBuilding, looksOf, knownDesigns, buildingKey, villageKey, CITY_DIR } from "../../home/mods/story/citymodel.js";
import { pickerOf, withChoice, applyChoice, PIC_W, PIC_H, FACTORS } from "../../home/mods/story/designpick.js";
import { NOW, world, build } from "./city-fixture.mjs";
import { mktmp, mkRepo, lines, run, readJson } from "./_helpers.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// the repo's export script: tests/story is two folders down in the repo, four in its staged copy (.stage/tree)
const EXPORT = ["../..", "../../../.."].map((up) => path.resolve(HERE, up, "tools/story-art/export_kit.mjs")).find((f) => fs.existsSync(f));

// A design index as kit/designs/index.js holds it: the cottage from the city kit, plus `name` (by default with the
// cottage's offsets and sizes, its files in kit/designs/<name>/), without the tiers in `without`.
function designsFixture(names = ["forge"], without = {}) {
  const tiersOf = (folder, rename) => {
    const out = {};
    for (const [t, tier] of Object.entries(KIT.tiers)) {
      if ((without[folder] ?? []).includes(Number(t))) continue;
      const sides = {};
      for (const [s, looks] of Object.entries(tier.sides)) {
        sides[s] = {};
        for (const [k, im] of Object.entries(looks)) sides[s][k] = { ...im, file: `mods/story/${folder === "cottage" ? "kit/city" : `kit/designs/${folder}`}/${rename(im.file)}` };
      }
      out[t] = { name: tier.name, sides };
    }
    return out;
  };
  const d = { cottage: { label: "Cottage", tiers: tiersOf("cottage", (f) => f) } };
  for (const n of names) d[n] = { label: n[0].toUpperCase() + n.slice(1), tiers: tiersOf(n, (f) => f) };
  return d;
}

// ---------- the rule ----------

test("a build's design: its own choice, else its blueprint's, else the project's choice, else the family's, else the cottage", () => {
  const all = { own: "a", declared: "b", project: "c", family: "d" };
  assert.deepEqual(resolveDesign("build", all), { design: "a", from: "build", missing: null });
  assert.deepEqual(resolveDesign("build", { ...all, own: null }), { design: "b", from: "blueprint", missing: null });
  assert.deepEqual(resolveDesign("build", { ...all, own: null, declared: null }), { design: "c", from: "project", missing: null });
  assert.deepEqual(resolveDesign("build", { family: "d", own: "", declared: undefined }), { design: "d", from: "family", missing: null });
  assert.deepEqual(resolveDesign("build", {}), { design: "cottage", from: "default", missing: null });
});

test("a hall's design: the project's choice, else the family's, else the cottage (never a build's or a blueprint's)", () => {
  assert.deepEqual(resolveDesign("hall", { own: "a", declared: "b", project: "c", family: "d" }), { design: "c", from: "project", missing: null });
  assert.deepEqual(resolveDesign("hall", { own: "a", declared: "b", family: "d" }), { design: "d", from: "family", missing: null });
  assert.deepEqual(resolveDesign("hall", { own: "a", declared: "b" }), { design: "cottage", from: "default", missing: null });
});

test("an unknown design name falls back to the cottage and is flagged; the cottage is always known", () => {
  const known = ["cottage", "forge"];
  assert.deepEqual(resolveDesign("build", { own: "gothic", project: "forge" }, known), { design: "cottage", from: "build", missing: "gothic" });
  assert.deepEqual(resolveDesign("hall", { project: "forge" }, new Set(known)), { design: "forge", from: "project", missing: null });
  assert.deepEqual(resolveDesign("hall", {}, []), { design: "cottage", from: "default", missing: null });
  assert.deepEqual(resolveDesign("hall", { family: "x" }, null), { design: "x", from: "family", missing: null }, "no list: any name");
});

test("designs.json: missing, corrupt or wrong types are no choices; good entries kept, bad dropped", () => {
  const empty = { v: 1, projects: {}, builds: {} };
  for (const raw of [null, undefined, "", "{not json", "[]", 5, [], { projects: 3, builds: "x" }]) assert.deepEqual(designChoices(raw), empty, JSON.stringify(raw));
  assert.deepEqual(designChoices({ v: 1, projects: { "/r/a/": "forge", "/r/b": 4, "": "x" }, builds: { b1: "watchtower", b2: "" } }), { v: 1, projects: { "/r/a": "forge" }, builds: { b1: "watchtower" } });
  assert.deepEqual(designChoices('{"projects":{"/r":"forge"}}'), { v: 1, projects: { "/r": "forge" }, builds: {} });
});

// ---------- buildCity ----------

const ROOT = "/h/a/x";
const cityInputs = (extra = {}) => ({
  roots: [ROOT], git: { [ROOT]: { head: "h", firstCommit: "c", files: 3, ext: "js", lines: 1500 } }, usage: {},
  blueprints: [{ root: ROOT, design: "forge", at: 50, baseAt: 40 }],
  builds: [
    { id: "bb1", root: ROOT, title: "One", design: null, startedAt: 40, lastAt: 60, measured: 499, parts: null, finished: false },
    { id: "bb2", root: ROOT, title: "Two", design: "tavern", startedAt: 70, lastAt: 80, measured: 20000, parts: null, finished: true },
  ],
  ...extra,
});
const bld = (c, id) => c.villages[0].buildings.find((b) => b.id === id);

test("buildCity: the owner's choices go over the blueprints' designs by the rule, and every building says where its design came from", () => {
  const none = buildCity(null, cityInputs(), NOW);
  assert.deepEqual([bld(none, `${ROOT}#hall`).design, bld(none, `${ROOT}#hall`).designFrom], ["forge", "family"]);
  assert.deepEqual([bld(none, "bb1").design, bld(none, "bb1").designFrom, bld(none, "bb1").declaredDesign], ["forge", "family", null]);
  assert.deepEqual([bld(none, "bb2").design, bld(none, "bb2").designFrom, bld(none, "bb2").declaredDesign], ["tavern", "blueprint", "tavern"]);
  assert.equal(none.villages[0].familyDesign, "forge");
  const chosen = buildCity(null, cityInputs({ choices: { v: 1, projects: { [ROOT]: "watchtower" }, builds: { bb2: "barn" } } }), NOW);
  assert.deepEqual([bld(chosen, `${ROOT}#hall`).design, bld(chosen, `${ROOT}#hall`).designFrom], ["watchtower", "project"]);
  assert.deepEqual([bld(chosen, "bb1").design, bld(chosen, "bb1").designFrom], ["watchtower", "project"], "a build with no design of its own follows the project's choice");
  assert.deepEqual([bld(chosen, "bb2").design, bld(chosen, "bb2").designFrom], ["barn", "build"]);
  assert.equal(chosen.villages[0].design, "watchtower", "the village's design is its hall's");
  assert.equal(chosen.projects[0].design, "forge", "`projects` (the 3D page's list) stays as it was");
});

test("buildCity: a design the kit does not have is drawn as the cottage and the building carries designMissing", () => {
  const c = buildCity(null, cityInputs({ choices: { projects: { [ROOT]: "gothic" } }, designs: ["cottage", "forge", "tavern"] }), NOW);
  const hall = bld(c, `${ROOT}#hall`);
  assert.deepEqual([hall.design, hall.designFrom, hall.designMissing], ["cottage", "project", "gothic"]);
  assert.deepEqual([bld(c, "bb2").design, bld(c, "bb2").designMissing], ["tavern", undefined]);
  assert.ok(!("designMissing" in bld(c, "bb2")), "only a missing design is flagged");
  assert.deepEqual([bld(c, "bb1").design, bld(c, "bb1").designMissing], ["cottage", "gothic"]);
});

// ---------- the collector ----------

test("the collector applies designs.json to the villages it writes, and a corrupt designs.json is no choice, never fatal", () => {
  const repo = mkRepo({ "src/a.js": lines(1200, "a") });
  const home = mktmp("home");
  const dir = path.join(home, "data/story");
  fs.mkdirSync(dir, { recursive: true });
  const rec = (id, design) => ({ id, root: repo, title: id, design, base: { commit: "x", at: 10 }, startedAt: 10, lastAt: 11, terminal: "t", est: 1, measured: 600, parts: { done: 1, total: 2 }, finished: false });
  fs.writeFileSync(path.join(dir, "builds.json"), JSON.stringify({ v: 1, builds: [rec("b-own", "gothic"), rec("b-plain", null), rec("b-declared", "gothic")] }));
  fs.writeFileSync(path.join(dir, "designs.json"), JSON.stringify({ v: 1, projects: { [repo]: "zzz-not-a-design" }, builds: { "b-own": "cottage" } }));
  const r = run(["city"], { home, cwd: home, extra: { HC_TERMINAL_ID: null } });
  assert.equal(r.status, 0, r.stderr);
  const c = readJson(path.join(dir, "city.json"));
  const v = c.villages.find((x) => x.root === repo);
  const b = (id) => v.buildings.find((x) => x.id === id);
  assert.deepEqual([b(`${repo}#hall`).design, b(`${repo}#hall`).designFrom, b(`${repo}#hall`).designMissing], ["cottage", "project", "zzz-not-a-design"]);
  assert.deepEqual([b("b-own").design, b("b-own").designFrom, b("b-own").designMissing], ["cottage", "build", undefined], "the owner's choice beats the blueprint's");
  assert.deepEqual([b("b-declared").design, b("b-declared").designFrom, b("b-declared").designMissing], ["cottage", "blueprint", "gothic"]);
  assert.deepEqual([b("b-plain").designFrom, b("b-plain").designMissing], ["project", "zzz-not-a-design"]);
  fs.writeFileSync(path.join(dir, "designs.json"), "{this is not json");
  const r2 = run(["city"], { home, cwd: home, extra: { HC_TERMINAL_ID: null } });
  assert.equal(r2.status, 0, r2.stderr);
  const v2 = readJson(path.join(dir, "city.json")).villages.find((x) => x.root === repo);
  assert.deepEqual(v2.buildings.map((x) => [x.id, x.designFrom]).sort(), [[`${repo}#hall`, "default"], ["b-declared", "blueprint"], ["b-own", "blueprint"], ["b-plain", "default"]].sort());
});

// ---------- the model ----------

const D = designsFixture(["forge"]);
const model = (opts = {}) => buildWorld({ city: world(2, 4), blueprints: [], woods: [], kit: KIT, camera: { side: "e", zoom: 3 }, now: NOW, designs: D, ...opts });
const imageOf = (m, id) => m.images.find((im) => im.building === id && (im.kind === "finished" || im.kind === "ghost"));
const V0 = "/home/u/p/vil-0";

test("the model draws the chosen design's image for the building's tier and side, the cottage without a choice", () => {
  const plain = model();
  const b = `${V0}#b2`; // tier 3
  assert.equal(imageOf(plain, b).file, `${CITY_DIR}/t3-e.png`);
  for (const side of ["n", "e", "s", "w"]) {
    const m = model({ camera: { side, zoom: 3 }, choices: { builds: { [b]: "forge" } } });
    assert.equal(imageOf(m, b).file, `mods/story/kit/designs/forge/t3-${side}.png`, side);
    assert.equal(imageOf(m, b).design, "forge");
    assert.equal(imageOf(m, `${V0}#b1`).file, `${CITY_DIR}/t2-${side}.png`, "the others keep the cottage");
  }
  // ghost and scaffold come from the design too
  const c = world(1);
  c.villages[0].buildings[2] = { ...c.villages[0].buildings[2], lines: 0, finished: false };
  c.villages[0].buildings[3] = { ...c.villages[0].buildings[3], finished: false, terminal: "t1" };
  const m = model({ city: c, states: { t1: { terminal: "t1", at: NOW - 1000 } }, choices: { projects: { [V0]: "forge" } } });
  assert.equal(imageOf(m, `${V0}#b1`).file, "mods/story/kit/designs/forge/t2-e-ghost.png");
  assert.equal(m.images.find((im) => im.building === `${V0}#b2` && im.kind === "scaffold").file, "mods/story/kit/designs/forge/t3-e-scaffold.png");
});

test("the owner's latest choice shows at once (before the collector runs again), by the same rule", () => {
  const c = world(1);
  const hall = `${V0}#hall`, b0 = `${V0}#b0`, b1 = `${V0}#b1`;
  // city.json as the collector wrote it: b1 named by its blueprint, the hall and b0 the family's cottage
  c.villages[0].familyDesign = null;
  c.villages[0].buildings[0] = { ...c.villages[0].buildings[0], designFrom: "default" };
  c.villages[0].buildings[1] = { ...c.villages[0].buildings[1], designFrom: "default", declaredDesign: null };
  c.villages[0].buildings[2] = { ...c.villages[0].buildings[2], design: "cottage", designFrom: "blueprint", declaredDesign: "cottage" };
  const m = model({ city: c, choices: { projects: { [V0]: "forge" } } });
  assert.match(imageOf(m, hall).file, /designs\/forge\/t1-e\.png$/, "the hall takes the project's choice");
  assert.match(imageOf(m, b0).file, /designs\/forge\/t1-e\.png$/, "a build with no design of its own follows");
  assert.match(imageOf(m, b1).file, /kit\/city\/t2-e\.png$/, "a build its blueprint named keeps it");
  // a choice that came from the owner and is no longer there: back to what is below it
  c.villages[0].buildings[1] = { ...c.villages[0].buildings[1], design: "forge", designFrom: "build" };
  assert.match(imageOf(model({ city: c }), b0).file, /kit\/city\/t1-e\.png$/);
  assert.match(imageOf(model({ city: c, choices: { builds: { [b0]: "forge" } } }), b0).file, /designs\/forge\/t1-e\.png$/);
});

test("an unknown design, or a design without the tier, is drawn as the cottage; the card says why", () => {
  const b = `${V0}#b2`;
  const m = model({ choices: { builds: { [b]: "gothic" } }, selected: buildingKey(b) });
  assert.equal(imageOf(m, b).file, `${CITY_DIR}/t3-e.png`);
  const row = m.card.rows.find((r) => r.label === "Design");
  assert.equal(row.value, 'Cottage ("gothic" is not in the kit: drawn as the cottage)');
  assert.equal(m.card.design.missing, "gothic");
  const partial = designsFixture(["forge"], { forge: [3] });
  const m2 = model({ designs: partial, choices: { builds: { [b]: "forge" } } });
  assert.equal(imageOf(m2, b).file, `${CITY_DIR}/t3-e.png`, "forge has no tier 3: the cottage's");
  assert.equal(looksOf(KIT, null, "forge", 2, "n").finished.path, `${CITY_DIR}/t2-n.png`, "no index: the city kit");
  assert.deepEqual([...knownDesigns(D)].sort(), ["cottage", "forge"]);
  assert.equal(knownDesigns(null), null);
});

test("the cards: Design with the label; a build following the project says so; the hall's card targets the project", () => {
  const b = `${V0}#b1`;
  const m = model({ choices: { projects: { [V0]: "forge" } }, selected: buildingKey(b) });
  assert.equal(m.card.rows.find((r) => r.label === "Design").value, "Forge (from the project)");
  assert.deepEqual(m.card.design.target, { kind: "build", id: b, root: V0 });
  assert.equal(m.card.design.own, false);
  const own = model({ choices: { builds: { [b]: "forge" } }, selected: buildingKey(b) });
  assert.equal(own.card.rows.find((r) => r.label === "Design").value, "Forge");
  assert.equal(own.card.design.own, true);
  const v = model({ choices: { projects: { [V0]: "forge" } }, selected: villageKey(V0) });
  assert.equal(v.card.rows.find((r) => r.label === "Design").value, "Forge");
  assert.deepEqual(v.card.design.target, { kind: "project", root: V0 });
  assert.equal(v.card.design.tier, 1);
  assert.equal(designOfBuilding({ id: "x", kind: "build", design: "cottage" }, { root: V0 }, designChoices(null), D).from, "family");
});

// ---------- the picker's model and the choices file ----------

test("picker tiles: one per design, the cottage first, the current one marked, pictures at that tier from side s, one whole or half factor", () => {
  const m = model({ choices: { builds: { [`${V0}#b3`]: "forge" } }, selected: buildingKey(`${V0}#b3`) }); // tier 4
  const p = pickerOf(m.card, D, KIT);
  assert.deepEqual(p.tiles.map((t) => [t.id, t.label, t.current]), [["design-pick-cottage", "Cottage", false], ["design-pick-forge", "Forge", true]]);
  assert.ok(FACTORS.includes(p.factor) && Number.isInteger(p.factor * 2), String(p.factor));
  for (const t of p.tiles) {
    assert.match(t.pic.path, /t4-s\.png$/);
    assert.ok(t.pic.w <= PIC_W && t.pic.h <= PIC_H && t.pic.x >= 0 && t.pic.y >= 0, JSON.stringify(t.pic));
  }
  const s4 = KIT.tiers["4"].sides.s.finished;
  const prev = FACTORS[FACTORS.indexOf(p.factor) - 1];
  assert.ok(prev === undefined || Math.round(s4.w / prev) > PIC_W || Math.round(s4.h / prev) > PIC_H, "the smallest factor that fits");
  assert.equal(p.tiles[0].pic.w, Math.round(s4.w / p.factor));
  assert.equal(pickerOf({ key: "x" }, D, KIT), null, "a card without a design: no picker");
});

test("withChoice: read-modify-write keeps every other choice; null removes only that one; a corrupt file starts clean", () => {
  const cur = JSON.stringify({ v: 1, projects: { "/r/a": "forge", "/r/b": "cottage" }, builds: { b1: "forge", b2: "watchtower" } });
  assert.deepEqual(JSON.parse(withChoice(cur, { kind: "build", id: "b3" }, "forge")), { v: 1, projects: { "/r/a": "forge", "/r/b": "cottage" }, builds: { b1: "forge", b2: "watchtower", b3: "forge" } });
  assert.deepEqual(JSON.parse(withChoice(cur, { kind: "build", id: "b1" }, null)), { v: 1, projects: { "/r/a": "forge", "/r/b": "cottage" }, builds: { b2: "watchtower" } });
  assert.deepEqual(JSON.parse(withChoice(cur, { kind: "project", root: "/r/a" }, "watchtower")).projects, { "/r/a": "watchtower", "/r/b": "cottage" });
  assert.deepEqual(JSON.parse(withChoice(null, { kind: "project", root: "/r/c" }, "forge")), { v: 1, projects: { "/r/c": "forge" }, builds: {} });
  assert.deepEqual(JSON.parse(withChoice("{broken", { kind: "build", id: "b" }, "forge")), { v: 1, projects: {}, builds: { b: "forge" } });
  assert.deepEqual(applyChoice(null, { kind: "nonsense" }, "x"), { v: 1, projects: {}, builds: {} });
});

// ---------- the export ----------

// A source kit: the city kit's json with tiny PNGs (headers only: the export reads a PNG's size from its header) for
// every image it names, and design folders made from the cottage's tiers.
function png(w, h) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12, "latin1"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[24] = 8; b[25] = 6;
  return b;
}
function srcKit() {
  const src = mktmp("kitsrc");
  const city = path.join(src, "city");
  fs.mkdirSync(city, { recursive: true });
  const kit = { version: 1, scale: KIT.scale, s: KIT.s, lot: KIT.lot, tiers: KIT.tiers };
  fs.writeFileSync(path.join(city, "city-kit.json"), JSON.stringify(kit));
  for (const tier of Object.values(KIT.tiers)) for (const looks of Object.values(tier.sides)) for (const im of Object.values(looks)) fs.writeFileSync(path.join(city, im.file), png(im.w, im.h));
  const design = (name, edit = () => {}) => {
    const dir = path.join(src, "designs", name);
    fs.mkdirSync(dir, { recursive: true });
    const tiers = JSON.parse(JSON.stringify(KIT.tiers));
    for (const tier of Object.values(tiers)) for (const looks of Object.values(tier.sides)) for (const im of Object.values(looks)) fs.writeFileSync(path.join(dir, im.file), png(im.w, im.h));
    const d = { version: 1, name, label: name.toUpperCase(), scale: KIT.scale, s: KIT.s, lot: KIT.lot, tiers };
    edit(d, dir);
    if (d) fs.writeFileSync(path.join(dir, "design.json"), JSON.stringify(d));
  };
  return { src, design };
}
const exportKit = (src, dest) => spawnSync(process.execPath, [EXPORT, "--src", src, "--dest", dest], { encoding: "utf8" });

test("export: a good design is copied and indexed beside the cottage; one with a missing image is refused and reported", async () => {
  const { src, design } = srcKit();
  design("fixa");
  design("broken", (_d, dir) => fs.unlinkSync(path.join(dir, "t3-w-ghost.png")));
  design("wrongsize", (d) => { d.tiers["2"].sides.n.finished.w += 2; });
  design("waiting");
  fs.unlinkSync(path.join(src, "designs/waiting/design.json"));
  const dest = mktmp("kitdest");
  fs.mkdirSync(path.join(dest, "kit/designs/broken"), { recursive: true }); // a copy from an earlier export
  fs.writeFileSync(path.join(dest, "kit/designs/broken/t1-n.png"), png(1, 1));
  const r = exportKit(src, dest);
  assert.equal(r.status, 1, "a refused design fails the export");
  assert.match(r.stdout, /design fixa: 60 png/);
  assert.match(r.stdout, /design broken: REFUSED, not exported:\n {2}tier 3 side w ghost: t3-w-ghost\.png is missing/);
  assert.match(r.stdout, /design wrongsize: REFUSED[^]*tier 2 side n finished: t2-n\.png is \d+ x \d+, design\.json says/);
  assert.match(r.stdout, /design waiting: skipped, no design\.json yet/);
  const index = (await import(`${path.join(dest, "kit/designs/index.js")}?${Date.now()}`)).default;
  assert.deepEqual(Object.keys(index), ["cottage", "fixa"]);
  assert.equal(index.fixa.label, "FIXA");
  assert.equal(index.fixa.tiers["4"].sides.e.scaffold.file, "mods/story/kit/designs/fixa/t4-e-scaffold.png");
  assert.equal(index.cottage.tiers["4"].sides.e.scaffold.file, "mods/story/kit/city/t4-e-scaffold.png");
  assert.deepEqual(index.fixa.tiers["2"].sides.w.finished, { ...KIT.tiers["2"].sides.w.finished, file: "mods/story/kit/designs/fixa/t2-w.png" });
  assert.equal(fs.readdirSync(path.join(dest, "kit/designs/fixa")).filter((f) => f.endsWith(".png")).length, 60);
  assert.deepEqual(fs.readdirSync(path.join(dest, "kit/designs")).sort(), ["fixa", "index.js"], "nothing of a refused or waiting design is left");
  // the model draws from the index the export wrote
  const m = buildWorld({ city: world(1), woods: [], kit: KIT, camera: { side: "w", zoom: 3 }, now: NOW, designs: index, choices: { projects: { [V0]: "fixa" } } });
  assert.equal(imageOf(m, `${V0}#hall`).file, "mods/story/kit/designs/fixa/t1-w.png");
});

test("export: a design breaking the lot canvas rules (scale, lot, reaching outside the lot's box) is refused", () => {
  const { src, design } = srcKit();
  design("scaled", (d) => { d.scale = 3; });
  design("tall", (d) => { d.tiers["5"].sides.s.finished.dy = -2000; });
  design("cottage");
  const dest = mktmp("kitdest");
  const r = exportKit(src, dest);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /design scaled: REFUSED[^]*scale is 3, the cottage family's is 2/);
  assert.match(r.stdout, /design tall: REFUSED[^]*tier 5 side s finished: t5-s\.png reaches outside the lot's box/);
  assert.match(r.stdout, /design cottage: REFUSED[^]*"cottage" is the built-in family's name/);
});

void DEFAULT_DESIGN;
