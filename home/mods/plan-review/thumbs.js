// Plan miniatures for the "server not running" screen: pure helpers (no Herdr imports). thumbs.py
// draws one PNG per plan and writes THUMB_INDEX; this file reads that index, works out what a card
// shows, builds the generator's command line and says where a clicked card opens.

export const THUMB_DIR = "data/plan-review/thumbs";
export const THUMB_INDEX = `${THUMB_DIR}/index.json`;
export const THUMB_SCRIPT = "mods/plan-review/thumbs.py";
export const THUMB_MAX_SHOWN = 60;
export const THUMB_W = 180;
export const THUMB_H = 240;

const THUMB_RE = /^data\/plan-review\/thumbs\/[0-9a-f]{24}\.png$/;
const KINDS = ["agent", "space", "general"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const str = (v) => (typeof v === "string" ? v : "");

/** The generator's index file -> { madeAt, plans }; anything unreadable is an empty list. A picture path outside THUMB_DIR becomes "". */
export function parseThumbIndex(text) {
  let v = null;
  try { v = JSON.parse(text); } catch {}
  const empty = { madeAt: "", plans: [] };
  if (!v || typeof v !== "object" || !Array.isArray(v.plans)) return empty;
  const seen = new Set();
  const plans = [];
  for (const p of v.plans) {
    if (!p || typeof p !== "object" || typeof p.key !== "string" || !p.key || seen.has(p.key)) continue;
    seen.add(p.key);
    plans.push({
      key: p.key, title: str(p.title), name: str(p.name), cwd: str(p.cwd),
      kind: KINDS.includes(p.kind) ? p.kind : "agent",
      version: Number.isInteger(p.version) ? p.version : 0,
      updatedAt: str(p.updatedAt),
      thumb: typeof p.thumb === "string" && THUMB_RE.test(p.thumb) ? p.thumb : "",
    });
  }
  return { madeAt: str(v.madeAt), plans };
}

/** "12 Dec" from an ISO date, "" when it is not a date. */
export function dayShort(iso) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The cards one draw maps: every text is made here. */
export function thumbCards(index, homeDir) {
  const hm = homeDir && typeof homeDir === "string" ? homeDir : null;
  return (index?.plans ?? []).map((p) => {
    const title = p.title || p.name || "Untitled plan";
    const day = dayShort(p.updatedAt);
    const folder = hm && p.cwd.startsWith(hm) && (p.cwd.length === hm.length || p.cwd[hm.length] === "/") ? `~${p.cwd.slice(hm.length)}` : p.cwd;
    return {
      key: p.key, title, kind: p.kind, thumb: p.thumb, cwd: p.cwd,
      sub: [p.version > 0 ? `v${p.version}` : "", day].filter(Boolean).join(" · "),
      letter: (/[\p{L}\p{N}]/u.exec(title)?.[0] ?? "?").toUpperCase(),
      tip: folder ? `${title}\n${folder}` : title,
    };
  });
}

/** Changes only when what the cards show changes. */
export function thumbSignature(index) {
  return (index?.plans ?? []).map((p) => `${p.key}|${p.version}|${p.thumb}|${p.title}`).join("\n");
}

/** The argv after "python3" for the generator, or null when the review server's storage folder is unknown. */
export function thumbArgs({ appHome, install, theme } = {}) {
  const store = install?.home;
  if (!appHome || typeof store !== "string" || !store) return null;
  const a = ["-I", `${appHome}/${THUMB_SCRIPT}`, "--store", store, "--out", `${appHome}/${THUMB_DIR}`, "--out-rel", THUMB_DIR,
    "--registry", `${appHome}/data/plan-review/scopes/registry.json`, "--max", "3"];
  for (const [flag, key] of [["--bg", "background"], ["--fg", "foreground"], ["--muted", "muted"], ["--border", "border"], ["--raised", "raised"], ["--accent", "accent"]]) {
    if (typeof theme?.[key] === "string") a.push(flag, theme[key]);
  }
  return a;
}

/** The generator's last stdout line -> { plans, made, pending, busy }. */
export function parseThumbRun(stdout) {
  const bad = { plans: 0, made: 0, pending: 0, busy: false, bad: true };
  const lines = String(stdout ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  let v = null;
  try { v = JSON.parse(lines[lines.length - 1]); } catch {}
  if (!v || typeof v !== "object" || Array.isArray(v)) return bad;
  const n = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
  return { plans: n(v.plans), made: n(v.made), pending: n(v.pending), busy: v.busy === true };
}

/** Where a clicked plan opens: the focused agent's own plan in Session; a plan of the focused space stays in Space while
 *  that list is in use (`inSpace`); any other plan in All, the one list that holds every plan. */
export function thumbTarget(key, { scope, sessionKey, inSpace } = {}) {
  if (sessionKey != null && key === sessionKey) return { scope: "session", openKey: null };
  return { scope: scope === "space" && inSpace ? "space" : "all", openKey: key };
}

/** key@version of every row of GET /api/projects: changes when a plan or a version appears. */
export function listSignature(projects) {
  if (!Array.isArray(projects)) return "";
  return projects.map((p) => `${p?.key}@${p?.currentVersion ?? p?.versionCount ?? ""}`).join(",");
}
