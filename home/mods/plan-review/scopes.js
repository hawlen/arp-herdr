// Plan scopes, like the Artifact tab's filter (this setup): All | Session | Space. Pure: no Herdr
// imports, so node tests can load it.
//
// Session  the focused agent's plan, from its pointer file (what this view always showed).
// Space    plans written for the focused space: server projects in the space's folder, recorded in
//          the registry with scope "space".
// All      every plan the review server holds: general plans (scope "all", folder = home), space
//          plans and agents' plans.
//
// A Space or All plan has no agent terminal. The view opens it under a pseudo terminal id,
// "plan:<project key>", which only keys the view's own maps (picked version, diff base); nothing is
// ever sent to it (see isPseudo).

export const SCOPES = ["all", "session", "space"];
export const SCOPE_LABEL = { all: "All", session: "Session", space: "Space" };
export const SCOPE_KEY = "plan-review.scope"; // shared: the filter last picked
export const REGISTRY_DIR = "data/plan-review/scopes"; // a subfolder, so the pointer watcher ignores it
export const REGISTRY = `${REGISTRY_DIR}/registry.json`;

const PSEUDO = "plan:";
export const pseudoTerminal = (key) => `${PSEUDO}${key}`;
export const isPseudo = (terminal) => typeof terminal === "string" && terminal.startsWith(PSEUDO);

/** The registry file's text → { plans: [{ key, scope: "all" | "space", folder, title, createdAt }] }. */
export function parseRegistry(text) {
  let v;
  try { v = JSON.parse(text); } catch { return { plans: [] }; }
  const plans = Array.isArray(v?.plans) ? v.plans : [];
  return {
    plans: plans.filter((p) => p && typeof p.key === "string" && p.key && (p.scope === "all" || p.scope === "space") && typeof p.folder === "string")
      .map((p) => ({ key: p.key, scope: p.scope, folder: p.folder, title: typeof p.title === "string" ? p.title : "", createdAt: typeof p.createdAt === "string" ? p.createdAt : "" })),
  };
}

/** The registry with `entry` added (an entry with the same key is replaced). */
export function withEntry(reg, entry) {
  return { plans: [...reg.plans.filter((p) => p.key !== entry.key), entry] };
}

/** The first markdown heading of a plan text, for its title. */
export function titleOf(markdown) {
  for (const line of String(markdown ?? "").split("\n")) {
    const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (m && m[1]) return m[1];
  }
  return "Plan";
}

const time = (iso) => { const t = Date.parse(iso ?? ""); return Number.isFinite(t) ? t : 0; };

/**
 * The rows a list shows, newest first. `projects`: GET /api/projects (every project's meta, with
 * pending and versionCount); `registry`: parseRegistry; `folder`: the focused space's folder.
 * Row: { key, title, kind: "general" | "space" | "agent", folder, version, pending, updatedAt }.
 * A registered plan the server has not listed yet still shows (version 1).
 */
export function planRows(mode, { projects = [], registry = { plans: [] }, folder = null } = {}) {
  const reg = new Map(registry.plans.map((p) => [p.key, p]));
  const seen = new Set();
  const rows = [];
  for (const p of projects) {
    if (!p || typeof p.key !== "string") continue;
    seen.add(p.key);
    const r = reg.get(p.key);
    rows.push({
      key: p.key,
      title: p.title || r?.title || p.name || p.key,
      kind: r ? (r.scope === "space" ? "space" : "general") : "agent",
      folder: r?.folder ?? p.cwd ?? "",
      version: Number.isInteger(p.currentVersion) ? p.currentVersion : p.versionCount ?? 1,
      pending: p.pending ?? 0,
      updatedAt: p.updatedAt ?? r?.createdAt ?? "",
    });
  }
  for (const r of registry.plans) {
    if (seen.has(r.key)) continue;
    rows.push({ key: r.key, title: r.title || "Plan", kind: r.scope === "space" ? "space" : "general", folder: r.folder, version: 1, pending: 0, updatedAt: r.createdAt });
  }
  const shown = mode === "space" ? rows.filter((x) => x.kind === "space" && folder && x.folder === folder) : rows;
  return shown.sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
}

export const KIND_LABEL = { general: "General", space: "Space", agent: "Agent" };

/**
 * A pointer (pointer.js shape) for a project that has no agent pointer file: its newest version
 * and that version's newest review. `detail`: GET /api/projects/:key; `reviews`: GET
 * /api/reviews?project=key. Null when the project has no version.
 */
export function pointerOf(key, detail, reviews, title = null) {
  const versions = (detail?.versions ?? []).map((v) => v?.n).filter(Number.isInteger);
  const version = versions.length ? Math.max(...versions) : detail?.meta?.currentVersion;
  if (!Number.isInteger(version) || version < 1) return null;
  const mine = (reviews ?? []).filter((r) => r && r.version === version).sort((a, b) => time(b.createdAt) - time(a.createdAt));
  const r = mine[0] ?? null;
  const status = r && ["pending", "approved", "rejected"].includes(r.status) ? r.status : "approved";
  return {
    reviewId: r?.id ?? "",
    projectKey: key,
    version,
    status,
    title: title || detail?.meta?.title || detail?.meta?.name || "Plan",
    cwd: detail?.meta?.cwd ?? "",
    updatedAt: detail?.meta?.updatedAt ?? "",
    server: null,
  };
}
