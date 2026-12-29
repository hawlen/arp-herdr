// The forest, the data side (pure: no imports, deterministic, never throws on bad input).
// The usage limits as woods of 20 clumps, one clump = 5 %. Unknown never looks like empty or full.
//
// state: one provider's state as the Usage limits panel keeps it (shared key "usage-limits.state", entry "claude"):
//   { report: { status: "ok" | "error" | "unavailable", observedAt (epoch SECONDS), windows: [{id, short, long, percent, resetsAt (epoch SECONDS)}] }, lastGood }
// The whole shared map ({claude: state}) is accepted too.
// now: epoch MILLISECONDS (Date.now(), like every time in Story).

export const CLUMPS = 20;
export const CLUMP_PERCENT = 5;
export const THIN_ABOVE = 80;
export const SAPLING_MS = 60000;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const secs = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function kindOfWindow(id) {
  if (id === "session") return "grove";
  if (id === "weekly_all") return "forest";
  return "stand";
}
// grove and forest have their own tree; a stand takes the tree of its model
export function treeOf(id, label) {
  if (id === "session") return "oak";
  if (id === "weekly_all") return "pine";
  const s = String(label ?? id).toLowerCase();
  if (s.includes("sonnet")) return "oak";
  if (s.includes("opus")) return "autumn";
  return "pine";
}
const stumpsOf = (percent) => Math.min(CLUMPS, Math.max(0, Math.floor(percent / CLUMP_PERCENT)));

function wood(w, observedAtS, usable, nowMs) {
  const id = typeof w.id === "string" ? w.id : "";
  const label = typeof w.long === "string" && w.long ? w.long : typeof w.short === "string" && w.short ? w.short : id;
  const resetsAt = secs(w.resetsAt);
  const base = { id, label, kind: kindOfWindow(id), tree: treeOf(id, label), clumps: CLUMPS, resetsAt };
  const mist = { ...base, reading: false, percent: null, standing: null, stumps: null, saplings: null, thin: false, regrown: false };
  const p = secs(w.percent);
  if (!usable || p === null) return mist;
  const old = stumpsOf(p);
  const now = secs(nowMs);
  const reset = resetsAt !== null && now !== null && now >= resetsAt * 1000 && observedAtS !== null && observedAtS < resetsAt;
  if (reset) {
    const young = now - resetsAt * 1000 < SAPLING_MS;
    return { ...base, reading: true, percent: 0, standing: CLUMPS, stumps: 0, saplings: young ? old : 0, thin: false, regrown: true };
  }
  return { ...base, reading: true, percent: p, standing: CLUMPS - old, stumps: old, saplings: 0, thin: p > THIN_ABOVE, regrown: false };
}

export function woods(state, now) {
  try {
    let st = state;
    if (isObj(st) && !("report" in st) && isObj(st.claude)) st = st.claude;
    if (!isObj(st)) return [];
    const report = isObj(st.report) ? st.report : null;
    const usable = report !== null && report.status === "ok" && Array.isArray(report.windows);
    // an error or unavailable report has no windows of its own: the last good reading names the woods, never fills them
    const named = usable ? report.windows : isObj(st.lastGood) && Array.isArray(st.lastGood.windows) ? st.lastGood.windows : [];
    const observedAt = usable ? secs(report.observedAt) : null;
    return named.filter(isObj).map((w) => wood(w, observedAt, usable, now));
  } catch { return []; }
}
