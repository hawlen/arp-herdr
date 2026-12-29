// thumbs.js: the pure helpers of the Plan tab's miniatures.
import test from "node:test";
import assert from "node:assert/strict";
import { THUMB_DIR, THUMB_INDEX, THUMB_SCRIPT, THUMB_MAX_SHOWN, THUMB_W, THUMB_H, parseThumbIndex, thumbCards, thumbSignature, thumbArgs, parseThumbRun, thumbTarget, listSignature, dayShort } from "../../home/mods/plan-review/thumbs.js";

const H = "a".repeat(24);
const plan = (o = {}) => ({ key: "k1", title: "Title", name: "n", cwd: "/home/tester/proj", kind: "agent", version: 3, updatedAt: "2026-12-12T10:00:00Z", thumb: `data/plan-review/thumbs/${H}.png`, w: 480, h: 640, ...o });
const idx = (plans) => parseThumbIndex(JSON.stringify({ v: 1, madeAt: "2026-12-12T10:00:00Z", plans }));

test("constants", () => {
  assert.equal(THUMB_INDEX, `${THUMB_DIR}/index.json`);
  assert.equal(THUMB_DIR, "data/plan-review/thumbs");
  assert.equal(THUMB_SCRIPT, "mods/plan-review/thumbs.py");
  assert.deepEqual([THUMB_MAX_SHOWN, THUMB_W, THUMB_H], [60, 180, 240]);
});

test("parseThumbIndex: a good index", () => {
  const r = idx([plan(), plan({ key: "k2", kind: "space", thumb: "" })]);
  assert.equal(r.madeAt, "2026-12-12T10:00:00Z");
  assert.deepEqual(r.plans.map((p) => p.key), ["k1", "k2"]);
  assert.equal(r.plans[0].thumb, `data/plan-review/thumbs/${H}.png`);
  assert.equal(r.plans[1].kind, "space");
});

test("parseThumbIndex: bad JSON and wrong types give an empty list", () => {
  for (const t of ["", "{", "null", "[]", "42", '"x"', '{"plans":5}', '{"plans":{"a":1}}', null, undefined]) {
    assert.deepEqual(parseThumbIndex(t), { madeAt: "", plans: [] }, String(t));
  }
});

test("parseThumbIndex: a thumb outside the folder is never handed on", () => {
  const bad = [`data/plan-review/thumbs/../../../etc/${H}.png`, `/etc/passwd`, `/tmp/${H}.png`, `data/plan-review/thumbs/${H}.png/..`, `data/plan-review/thumbs/${H}.PNG`,
    `data/plan-review/thumbs/${"a".repeat(23)}.png`, `data/plan-review/thumbs/${"a".repeat(25)}.png`, `data/plan-review/thumbs/sub/${H}.png`, `data/plan-review/thumbs/${H}.png\n`, `data/plan-review/thumbs/${"g".repeat(24)}.png`, `http://x/${H}.png`, 7, null, {}];
  const r = idx(bad.map((thumb, i) => plan({ key: `b${i}`, thumb })));
  assert.equal(r.plans.length, bad.length);
  for (const p of r.plans) assert.equal(p.thumb, "", JSON.stringify(p.key));
});

test("parseThumbIndex: entries without a string key are dropped, duplicate keys keep the first", () => {
  const r = idx([plan({ key: undefined }), plan({ key: 5 }), null, "x", plan({ key: "" }), plan({ key: "d", title: "first" }), plan({ key: "d", title: "second" }), plan({ key: "e" })]);
  assert.deepEqual(r.plans.map((p) => p.key), ["d", "e"]);
  assert.equal(r.plans[0].title, "first");
});

test("parseThumbIndex: odd field types fall back", () => {
  const r = idx([plan({ title: 5, name: null, cwd: [], kind: "weird", version: "3", updatedAt: 9 })]);
  assert.deepEqual([r.plans[0].title, r.plans[0].name, r.plans[0].cwd, r.plans[0].kind, r.plans[0].version, r.plans[0].updatedAt], ["", "", "", "agent", 0, ""]);
});

test("thumbCards: sub, letter, tip and home written as ~", () => {
  const [c] = thumbCards(idx([plan({ title: "  ...plan", cwd: "/home/tester/work/x" })]), "/home/tester");
  assert.equal(c.key, "k1");
  assert.match(c.sub, /^v3 · \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/);
  assert.equal(c.letter, "P");
  assert.equal(c.tip, "  ...plan\n~/work/x");
  assert.equal(c.kind, "agent");
  assert.equal(c.thumb, `data/plan-review/thumbs/${H}.png`);
});

test("thumbCards: the date is the day and short month; an invalid date is left out", () => {
  assert.equal(dayShort("2026-12-12T12:00:00Z"), "12 Dec");
  assert.equal(dayShort("nope"), "");
  assert.equal(dayShort(""), "");
  const [a, b] = thumbCards(idx([plan({ updatedAt: "garbage" }), plan({ key: "z", updatedAt: "2026-03-05T12:00:00Z" })]), "/h");
  assert.equal(a.sub, "v3");
  assert.equal(b.sub, "v3 · 5 Mar");
});

test("thumbCards: letters, digits, empty titles, folders not under home", () => {
  const cards = thumbCards(idx([plan({ key: "a", title: "7 steps" }), plan({ key: "b", title: "élan" }), plan({ key: "c", title: "!!!", name: "" }), plan({ key: "d", title: "", name: "named" }),
    plan({ key: "e", cwd: "/home/testerx/y" }), plan({ key: "f", cwd: "/home/tester" }), plan({ key: "g", cwd: "" }), plan({ key: "h", version: 0, updatedAt: "" })]), "/home/tester");
  assert.equal(cards[0].letter, "7");
  assert.equal(cards[1].letter, "É");
  assert.equal(cards[2].letter, "?");
  assert.equal(cards[3].title, "named");
  assert.equal(cards[3].letter, "N");
  assert.equal(cards[4].tip, "Title\n/home/testerx/y"); // a sibling folder is not "~"
  assert.equal(cards[5].tip, "Title\n~");
  assert.equal(cards[6].tip, "Title");
  assert.equal(cards[7].sub, "");
});

test("thumbCards: no index, no home", () => {
  assert.deepEqual(thumbCards(null, "/h"), []);
  assert.equal(thumbCards(idx([plan()]), null)[0].tip, "Title\n/home/tester/proj");
});

test("thumbSignature changes with key, version, thumb, title and not with the rest", () => {
  const base = thumbSignature(idx([plan()]));
  assert.equal(base, thumbSignature(idx([plan({ updatedAt: "2020-01-01T00:00:00Z", cwd: "/else", name: "z" })])));
  for (const o of [{ key: "k9" }, { version: 4 }, { thumb: "" }, { title: "Other" }]) assert.notEqual(thumbSignature(idx([plan(o)])), base, JSON.stringify(o));
  assert.notEqual(thumbSignature(idx([plan(), plan({ key: "k2" })])), base);
  assert.equal(thumbSignature(idx([])), "");
  assert.equal(thumbSignature(null), "");
});

test("thumbArgs: the generator's command line", () => {
  const theme = { background: "#1", foreground: "#2", muted: "#3", border: "#4", raised: "#5", accent: "#6", dim: "#7" };
  const a = thumbArgs({ appHome: "/app", install: { home: "/store" }, theme });
  assert.deepEqual(a, ["-I", "/app/mods/plan-review/thumbs.py", "--store", "/store", "--out", "/app/data/plan-review/thumbs", "--out-rel", "data/plan-review/thumbs",
    "--registry", "/app/data/plan-review/scopes/registry.json", "--max", "3", "--bg", "#1", "--fg", "#2", "--muted", "#3", "--border", "#4", "--raised", "#5", "--accent", "#6"]);
});

test("thumbArgs: leaves out colours that are not strings; null without install.home", () => {
  const a = thumbArgs({ appHome: "/app", install: { home: "/s" }, theme: { background: "#1", foreground: 5, muted: null, accent: "#6" } });
  assert.deepEqual(a.slice(12), ["--bg", "#1", "--accent", "#6"]);
  assert.deepEqual(thumbArgs({ appHome: "/app", install: { home: "/s" }, theme: null }).slice(12), []);
  for (const install of [{ home: null }, { home: "" }, {}, null, undefined, { home: 4 }]) assert.equal(thumbArgs({ appHome: "/app", install, theme: {} }), null);
  assert.equal(thumbArgs({ appHome: "", install: { home: "/s" } }), null);
  assert.equal(thumbArgs(), null);
});

test("parseThumbRun: the last non-empty line, noise before it", () => {
  assert.deepEqual(parseThumbRun('{"plans": 5, "made": 2, "pending": 3, "busy": false}\n'), { plans: 5, made: 2, pending: 3, busy: false });
  assert.deepEqual(parseThumbRun('chrome: warming up\n{"not":"this"}\nmore noise\n\n{"plans": 1, "made": 1, "pending": 0, "busy": false}\n\n  \n'), { plans: 1, made: 1, pending: 0, busy: false });
  assert.deepEqual(parseThumbRun('{"busy": true}'), { plans: 0, made: 0, pending: 0, busy: true });
});

test("parseThumbRun: unreadable output is marked bad", () => {
  const bad = { plans: 0, made: 0, pending: 0, busy: false, bad: true };
  for (const t of ["", "\n\n", "Traceback...", '{"plans": 1', "[1,2]", "null", "7", null, undefined, '{"plans":1}\ntrailing noise']) assert.deepEqual(parseThumbRun(t), bad, String(t));
  assert.deepEqual(parseThumbRun('{"plans":"x","made":-3,"pending":1.9,"busy":"yes"}'), { plans: 0, made: 0, pending: 1, busy: false });
});

test("thumbTarget: own plan opens Session, others open in All (or the list scope in use)", () => {
  assert.deepEqual(thumbTarget("k", { scope: "session", sessionKey: "k" }), { scope: "session", openKey: null });
  assert.deepEqual(thumbTarget("k", { scope: "all", sessionKey: "k" }), { scope: "session", openKey: null });
  assert.deepEqual(thumbTarget("k", { scope: "session", sessionKey: "other" }), { scope: "all", openKey: "k" });
  assert.deepEqual(thumbTarget("k", { scope: "space", sessionKey: "other" }), { scope: "all", openKey: "k" }, "not a plan of the focused space: All holds it");
  assert.deepEqual(thumbTarget("k", { scope: "space", sessionKey: "other", inSpace: true }), { scope: "space", openKey: "k" }, "a plan of the focused space stays in Space");
  assert.deepEqual(thumbTarget("k", { scope: "all", sessionKey: "other", inSpace: true }), { scope: "all", openKey: "k" });
  assert.deepEqual(thumbTarget("k", { scope: "session", sessionKey: "other", inSpace: true }), { scope: "all", openKey: "k" });
  assert.deepEqual(thumbTarget("k", { scope: "all", sessionKey: null }), { scope: "all", openKey: "k" });
  assert.deepEqual(thumbTarget("k", { scope: "session" }), { scope: "all", openKey: "k" });
  assert.deepEqual(thumbTarget("k"), { scope: "all", openKey: "k" });
});

test("listSignature: changes with a new plan or version, tolerates junk", () => {
  const a = listSignature([{ key: "a", currentVersion: 1 }, { key: "b", currentVersion: 2 }]);
  assert.equal(a, "a@1,b@2");
  assert.notEqual(listSignature([{ key: "a", currentVersion: 2 }, { key: "b", currentVersion: 2 }]), a);
  assert.notEqual(listSignature([{ key: "a", currentVersion: 1 }]), a);
  assert.equal(listSignature([{ key: "a", versionCount: 4 }]), "a@4");
  for (const x of [null, undefined, {}, "x", 4]) assert.equal(listSignature(x), "");
  assert.equal(listSignature([null, { key: "z" }]), "undefined@,z@");
});
