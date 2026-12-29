// The facts card and the woods of the 3D viewer: unknown is "not recorded", never 0; stumps stand nearest the town.
import test from "node:test";
import assert from "node:assert/strict";
import KIT from "../../home/mods/story/kit/city/city-kit.js";
import { woods } from "../../home/mods/story/forest.js";
import { assignWoods as herdrAssign } from "../../home/mods/story/citymodel.js";
import { loadViewer } from "./viewer-load.mjs";

const { StoryViewerLogic: LG } = loadViewer();
const NR = "not recorded";

const blank = { id: "/p/x", name: "x", lot: { row: 0, col: 0 }, tier: null, lines: null, allLines: null, files: null, codeFiles: null,
  design: null, street: null, builds: null, firstBuildAt: null, lastBuildAt: null,
  facts: { sessions: null, activeMs: null, tokensIn: null, tokensOut: null, cost: null, models: null, commits: null, added: null, removed: null, first: null, last: null } };

test("a project that knows nothing: every row reads 'not recorded', none reads 0", () => {
  const rows = LG.factsRows(blank);
  assert.ok(rows.length >= 18);
  for (const [k, v] of rows) {
    assert.equal(v, NR, `${k}: ${v}`);
    assert.ok(!/(^|\D)0(\D|$)/.test(v), `${k} shows a zero`);
  }
  // facts missing as a whole read the same
  for (const [, v] of LG.factsRows({ ...blank, facts: undefined })) assert.equal(v, NR);
});

test("a known project: numbers, dates, hours, cost and models are written out; a measured 0 stays 0", () => {
  const p = { ...blank, tier: 4, lines: 31586, allLines: 42327, files: 300, codeFiles: 120, design: "cottage", street: "/home/user/Projects", builds: 0,
    firstBuildAt: Date.UTC(2026, 11, 3, 12), lastBuildAt: null,
    facts: { ...blank.facts, sessions: 5, activeMs: 36e6, tokensIn: 1680, tokensOut: 932743, cost: 52.951, models: { "claude-opus-5-5": 179.6e6, "claude-haiku-5-5": 1e6 }, commits: 27, added: 194512, removed: 0 } };
  const r = Object.fromEntries(LG.factsRows(p));
  assert.equal(r.Building, "tier 4, large house with a wing");
  assert.equal(r["Lines of code"], "31,586");
  assert.equal(r["All tracked text"], undefined, "42,327 is not a lot more than 31,586");
  assert.equal(r.Files, "300 (120 code)");
  assert.equal(r.Street, "~/Projects");
  assert.equal(r.Builds, "0");
  assert.equal(r["First build"], "3 Dec 2026");
  assert.equal(r["Last build"], NR);
  assert.equal(r["Active time"], "10 h");
  assert.equal(r.Cost, "$52.95");
  assert.equal(r["Lines removed in commits (all files)"], "0");
  assert.equal(r["Lines added in commits (all files)"], "194,512");
  assert.equal(r["Tokens out"], "932,743");
  assert.equal(r.Models, "opus-5-5 (179.6 M tokens), haiku-5-5 (1.0 M tokens)");
  assert.equal(r["Tokens in (uncached)"], "1,680");
  // the old, misleading labels are gone
  for (const old of ["Tokens in", "Lines added", "Lines removed"]) assert.equal(r[old], undefined, old);
});

test("all tracked text shows beside the lines of code only when it is a lot more", () => {
  const r = Object.fromEntries(LG.factsRows({ ...blank, lines: 65212, allLines: 1019909 }));
  assert.equal(r["All tracked text"], "1,019,909 lines");
  assert.equal(LG.differsALot(1000, 1400), false);
  assert.equal(LG.differsALot(100, 900), false, "under 1,000 lines apart is not worth a row");
  assert.equal(LG.differsALot(null, 5000), false);
});

test("models as a list, as names, or missing", () => {
  assert.equal(LG.fmtModels(["claude-opus-5-5"]), "opus-5-5");
  assert.equal(LG.fmtModels([{ model: "claude-sonnet-5-5", tokens: 12000 }]), "sonnet-5-5 (12 k tokens)");
  assert.equal(LG.fmtModels({}), NR);
  assert.equal(LG.fmtModels(null), NR);
});

test("stumps first: k stumps are patches 0..k-1 (nearest the opening), then the saplings, then standing clumps", () => {
  const w = { reading: true, stumps: 3, saplings: 2, thin: false };
  const looks = Array.from({ length: 20 }, (_, i) => LG.clumpLook(w, i).look);
  assert.deepEqual(looks.slice(0, 6), ["stumps", "stumps", "stumps", "saplings", "saplings", "clump"]);
  assert.equal(looks.filter((x) => x === "clump").length, 15);
  // over 80 %: the standing clumps are thin
  const thin = { reading: true, stumps: 17, saplings: 0, thin: true };
  assert.equal(LG.clumpLook(thin, 16).look, "stumps");
  assert.deepEqual([LG.clumpLook(thin, 17).look, LG.clumpLook(thin, 17).thin], ["clump", true]);
});

test("no reading is mist, never an empty or a full wood; a wood with no limit at all is mist too", () => {
  for (const w of [null, undefined, { reading: false, stumps: null, saplings: null }]) {
    for (let i = 0; i < 20; i++) {
      const l = LG.clumpLook(w, i);
      assert.equal(l.look, "clump"); assert.equal(l.mist, true);
    }
  }
  assert.equal(LG.woodLabel("grove", { limit: "5-hour session" }, null), "5-hour session: no reading"); // no list at all
  assert.equal(LG.woodLabel("grove", { limit: "5-hour session" }, null, true), "5-hour session: no limit"); // the list has none for it
  assert.equal(LG.woodLabel("grove", {}, { reading: false, label: "5-hour" }, true), "5-hour: no reading");
  assert.equal(LG.woodLabel("forest", {}, { reading: true, percent: 14, label: "Weekly" }), "Weekly: 86 % left");
});

test("the viewer gives each kit wood the same limit as the Herdr view (citymodel.js)", () => {
  const now = 1797094918000;
  const state = { claude: { report: { status: "ok", observedAt: 1797094918, windows: [
    { id: "session", long: "5-hour", percent: 40, resetsAt: 1797100000 },
    { id: "weekly_all", long: "Weekly", percent: 14, resetsAt: 1797555600 },
    { id: "weekly_opus", long: "Weekly Opus", percent: 86, resetsAt: 1797555600 },
    { id: "weekly_scoped:Fable", long: "Weekly Fable", percent: 6, resetsAt: 1797555600 }] } } };
  const list = woods(state, now);
  const mine = LG.assignWoods(KIT.woods, list), theirs = herdrAssign(KIT, list);
  for (const n of Object.keys(KIT.woods)) assert.equal(mine[n] && mine[n].id, theirs[n] && theirs[n].id, n);
  // and the empty reading leaves every wood unassigned (mist)
  for (const v of Object.values(LG.assignWoods(KIT.woods, []))) assert.equal(v, null);
});
