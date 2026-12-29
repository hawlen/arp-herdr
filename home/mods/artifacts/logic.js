// The artifacts view's decisions, pure (no Herdr imports): node tests load it.
//   parsing the scanner's output, the All / Session / Space filter, search, ages, the Continue prompt.

export const MODES = ["all", "session", "space"];
export const MODE_LABEL = { all: "All", session: "Session", space: "Space" };

/** The scanner's stdout -> a clean list (an entry without a url is dropped). Throws on non-JSON. */
export function parseArtifacts(stdout) {
  const raw = JSON.parse(String(stdout ?? "").trim() || "[]");
  if (!Array.isArray(raw)) throw new Error("scanner output is not a list");
  return raw.filter((a) => a && typeof a.url === "string" && a.url).map((a) => ({
    url: a.url, title: String(a.title ?? "") || a.url, description: String(a.description ?? ""),
    file: String(a.file ?? ""), exists: Boolean(a.exists), cwd: String(a.cwd ?? ""),
    sessionId: String(a.sessionId ?? ""), firstAt: String(a.firstAt ?? ""), lastAt: String(a.lastAt ?? ""),
    versions: Number(a.versions) || 1, thumb: String(a.thumb ?? ""), big: String(a.big ?? ""), sessionTitle: String(a.sessionTitle ?? ""),
  })).sort((x, y) => (y.lastAt > x.lastAt) - (y.lastAt < x.lastAt));
}

/** The file name a hook wrote for a terminal (the same sanitising as herdr-status.mjs). */
export const sessionFileName = (terminal) => `${String(terminal).replace(/[^\w.-]/g, "_")}.jsonl`;

/** The last session id in a terminal's agent-sessions file (JSON lines), or null. */
export function lastSessionId(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try { const e = JSON.parse(lines[i]); if (typeof e?.sessionId === "string" && e.sessionId) return e.sessionId; } catch {}
  }
  return null;
}

const trimSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

/** Whether `cwd` is `folder` or inside it (path-segment aware: /a/bc is not inside /a/b). */
export function inside(cwd, folder) {
  if (!cwd || !folder) return false;
  const c = trimSlash(cwd), f = trimSlash(folder);
  return c === f || (f === "/" ? c.startsWith("/") : c.startsWith(`${f}/`));
}

/** The last folder of a path ("~" for the home folder itself). */
export function lastFolder(cwd, home = "") {
  if (!cwd) return "";
  const c = trimSlash(cwd);
  if (home && c === trimSlash(home)) return "~";
  return c === "/" ? "/" : c.split("/").pop();
}

/**
 * The list for a filter. `scope`: { sessionId, cwd, folder } of the focused agent / terminal / space.
 * Returns { items, by } where `by` says what Session matched on: "session", "folder" (no session known:
 * the transcripts of the terminal's folder), or null (nothing to match on).
 */
export function filterArtifacts(list, mode, scope = {}, query = "") {
  let items = list ?? [];
  let by = null;
  if (mode === "session") {
    if (scope.sessionId) { items = items.filter((a) => a.sessionId === scope.sessionId); by = "session"; }
    else if (scope.cwd) { items = items.filter((a) => a.cwd === trimSlash(scope.cwd)); by = "folder"; }
    else items = [];
  } else if (mode === "space") {
    items = scope.folder ? items.filter((a) => inside(a.cwd, scope.folder)) : [];
  }
  const q = String(query ?? "").trim().toLowerCase();
  if (q) {
    const words = q.split(/\s+/);
    items = items.filter((a) => {
      const hay = `${a.title}\n${a.description}\n${a.cwd}\n${a.file}\n${a.url}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }
  return { items, by };
}

/** The empty-state sentences. `total`: how many artifacts exist at all; `searching`: a query is typed. */
export function emptyText(mode, { total = 0, searching = false, by = null, hasSession = false, hasFolder = false } = {}) {
  if (searching) return "Nothing matches that search.";
  if (mode === "all") return "No artifacts yet. When an agent publishes one with the Artifact tool, it shows up here.";
  if (mode === "session") {
    if (!hasSession && by == null) return "No agent focused: nothing to match a session to.";
    return by === "folder" ? "No artifacts from this terminal's folder (matched by folder: no session recorded)." : "This agent's session has not published an artifact.";
  }
  if (!hasFolder) return "No space focused.";
  return total ? "No artifacts were published from this space's folder." : "No artifacts yet.";
}

/** "now", "5m", "3h", "2d", "6w", "3mo" since an ISO time (`now`: ms). "" for an unreadable time. */
export function age(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 60) return "now";
  const m = Math.floor(s / 60); if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24); if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.floor(d / 7)}w`;
  return `${Math.floor(d / 30)}mo`;
}

/** Move the selection by `delta` inside 0..n-1 (clamped); -1 when empty. */
export function moveSel(sel, delta, n) {
  if (n <= 0) return -1;
  const s = Number.isInteger(sel) && sel >= 0 ? sel : (delta > 0 ? -1 : n);
  return Math.min(n - 1, Math.max(0, s + delta));
}

/** A guess, from the words of its title and description, that the artifact is a UI design (page, mock-up, dashboard). */
export function looksLikeUi(a) {
  return /\b(ui|ux|design|mock-?ups?|prototype|wireframe|dashboard|landing|layout|screens?|component|interface|app|page|site|form)\b/i.test(`${a?.title ?? ""} ${a?.description ?? ""}`);
}

/** "7 Dec 2026, 06:00" in local time, or "" for no date. */
export function fullDate(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Where an artifact was made, for the All list: the folder (home as ~) and the session's name or short id. */
export function originText(a, home = "") {
  const folder = home && (a.cwd === home || a.cwd.startsWith(home + "/")) ? "~" + a.cwd.slice(home.length) : a.cwd;
  const session = a.sessionTitle || (a.sessionId ? `session ${a.sessionId.slice(0, 8)}` : "");
  return [folder, session].filter(Boolean).join("  ·  ");
}

/**
 * Where the enlarged picture goes (the owner, 2026-12-11: a miniature grows to 400% while the pointer is on it).
 * It grows from the miniature's top-left corner, `factor` times its size, and is moved (never cut) to stay inside
 * the view; in a view too small for that size it is made as large as fits, in the same proportions.
 * thumb: { x, y, width, height } in the view's own px; view: { width, height }. Returns { x, y, w, h } or null.
 */
export function zoomBox(thumb, view, factor = 4, pad = 8) {
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
  const tw = n(thumb?.width), th = n(thumb?.height), vw = n(view?.width), vh = n(view?.height);
  if (!(tw > 0) || !(th > 0) || !(vw > 2 * pad) || !(vh > 2 * pad)) return null;
  const fit = Math.min(factor, (vw - 2 * pad) / tw, (vh - 2 * pad) / th);
  if (!(fit > 1)) return null; // no room to show it any larger than it is
  const w = Math.round(tw * fit), h = Math.round(th * fit);
  const x = Math.round(Math.max(pad, Math.min(n(thumb.x) || 0, vw - pad - w)));
  const y = Math.round(Math.max(pad, Math.min(n(thumb.y) || 0, vh - pad - h)));
  return { x, y, w, h };
}

/** Whether the artifact has a local page Herdr can show as a tab: the file exists and is an .html / .htm page. */
export const canOpenHere = (a) => Boolean(a?.exists && /\.html?$/i.test(String(a.file ?? "")));

/** A short stable id for an artifact's view tab, from its url: letters and digits only (two 32-bit FNV-1a hashes). */
export function viewId(url) {
  const s = String(url ?? "");
  const h = (seed) => { let x = seed; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x.toString(36).padStart(7, "0"); };
  return "a" + h(2166136261) + h(0x9e3779b1);
}

/** The argument object for `tab.new` that opens the artifact's page in the artifact-view mod. */
export function viewTab(a) {
  const title = String(a.title ?? "") || "Artifact";
  return { name: title.length > 28 ? title.slice(0, 27) + "…" : title, mod: "artifact-view", props: { id: viewId(a.url), file: a.file, title: a.title, url: a.url } };
}

/**
 * The buttons of the selected row, in order. the owner, 2026-12-11: "There are too many buttons here ... Make it only:
 * Open here, Open Link, Copy Link." (Before: Open here, Open beside, Open page, Open file, Copy link, Continue.)
 * Open here is there only for an artifact with a local page; the first button is the one Enter presses.
 */
export function rowActions(a) {
  const here = canOpenHere(a);
  return [
    ...(here ? [{ id: "here", label: "Open here", tip: "Open this page as a tab in Herdr (Enter)", primary: true }] : []),
    { id: "link", label: "Open Link", tip: here ? "Open the published page in Chrome" : "Open the published page in Chrome (Enter)", primary: !here },
    { id: "copy", label: "Copy Link", tip: String(a?.url ?? ""), primary: false },
  ];
}
