// The miniature of options (the owner, 2026-12-12): when everything is completed, the Next steps tab shows up to four
// small tiles of what could be started next. A council (bin/herdr-council.mjs) looks at the finished run and writes
// <terminal>.options.json; the panel starts it once per completed run. Pure: no Herdr, no UI. Part of this setup.
// The file is not trusted: optionsOf() cleans it again here, whatever wrote it.

import { since } from "./logic.js";

export const COUNCIL_SETTLE_MS = 3000; // "completed" must hold this long before a council is started
export const COUNCIL_PER_HOUR = 6; // runs one panel starts in an hour, "Look again" included
export const COUNCIL_LOOK_MS = 180000; // a "looking" file older than this: the council never came back
export const KIND_WORD = { finish: "Finish", check: "Check", fix: "Fix", build: "Build" };
const KINDS = Object.keys(KIND_WORD);
const HOUR_MS = 3600000;
const MAX_OPTIONS = 4;
const SCAN = 20; // an options list is read this far: a hostile file cannot make a draw long
const GONE = "The council did not come back.";
const NONE = Object.freeze({ state: "none", options: Object.freeze([]), at: 0, council: null, error: "" });

// Text from a file: a string, one line, clipped (with an ellipsis); anything else is empty.
const line = (v, n) => {
  if (typeof v !== "string") return "";
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** All completed, from the Next steps tab: the shown session is on Completed, is not at work or blocked, and no other
 *  session waits. Nothing on the tab asks him for anything. */
export const allCompleted = ({ status, shelf, others }) => shelf === "complete" && status !== "working" && status !== "blocked" && others === 0;

/** The text that names one completed run: the key, the record's turn and time, the plan's time. A new run in the same
 *  session gives another one, so its options are looked for again. */
export function optionsSig(key, rec, plan) {
  const part = (v) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  return [part(key), part(rec?.turn), part(rec?.at), part(plan?.at)].join("|");
}

/** The options file as the panel uses it: { state: "none" | "looking" | "ready" | "failed", options, at, council, error }.
 *  "none": no file, not version 1, or written for another run. "looking" for 180 s, then it is "failed". */
export function optionsOf(file, sig, now = Date.now()) {
  if (!file || typeof file !== "object" || file.v !== 1 || typeof file.for !== "string" || file.for !== sig) return NONE;
  const at = num(file.at);
  const failed = (error) => ({ state: "failed", options: [], at, council: null, error });
  if (file.status === "looking") {
    return now - at < COUNCIL_LOOK_MS && at - now < 60000 ? { state: "looking", options: [], at, council: null, error: "" } : failed(GONE);
  }
  if (file.status === "failed") return failed(line(file.error, 300) || "The council did not finish.");
  if (file.status !== "ready") return failed("The council left no usable answer.");
  const options = [];
  const list = Array.isArray(file.options) ? file.options.slice(0, SCAN) : [];
  for (const o of list) {
    if (options.length >= MAX_OPTIONS) break;
    const title = line(o?.title, 48), prompt = line(o?.prompt, 600);
    if (!title || !prompt) continue;
    options.push({ n: options.length + 1, title, why: line(o.why, 110), prompt, kind: KINDS.includes(o.kind) ? o.kind : "build", by: line(o.by, 40) });
  }
  if (!options.length) return failed("The council found no usable option.");
  const c = file.council && typeof file.council === "object" ? file.council : null;
  const council = c ? { members: num(c.members), answered: num(c.answered), chair: c.chair === true, model: line(c.model, 24), ms: num(c.ms), left: num(c.left) } : null;
  return { state: "ready", options, at, council, error: "" };
}

/** Does the panel start a council now? Every condition must hold; a file for this run (ready, failed or looking)
 *  never starts another by itself. s: { loaded, visible, expanded, tab, completed, since, now, reports, state, running,
 *  tried (a Set of sigs), runs (start times), sig }. */
export function councilDue(s) {
  const now = num(s.now);
  if (!s.loaded || !s.visible || !s.expanded || s.tab !== "next" || !s.completed) return false;
  if (!(num(s.since) > 0) || now - s.since < COUNCIL_SETTLE_MS) return false;
  if (!s.reports || s.state !== "none" || s.running || !s.sig) return false;
  if (s.tried?.has?.(s.sig)) return false;
  return runsInHour(s.runs, now) < COUNCIL_PER_HOUR;
}

/** How many of these start times (ms) are within the last hour. */
export const runsInHour = (runs, now = Date.now()) => (Array.isArray(runs) ? runs.filter((r) => typeof r === "number" && now - r < HOUR_MS && r - now < HOUR_MS).length : 0);

/** The tile grid for a panel `width` px wide (the scroll area has 14 px padding on each side): two columns with an
 *  8 px gap from 280 px, else one. Whole pixels. */
export function optionTiles(width) {
  const inner = Math.floor(Number.isFinite(width) ? width : 330) - 28;
  // Heights: the badge row (16), a title of up to three lines (45), two lines of "why" (28), gaps and padding (24).
  if (width >= 280) return { cols: 2, w: Math.floor((inner - 8) / 2), h: 112 };
  return { cols: 1, w: Math.max(120, inner), h: 92 };
}

/** The dim line under the tiles: "A council of 3 found these in 14 s", with how long ago once it is a minute or more. */
export function councilLine(council, at, now = Date.now()) {
  const n = num(council?.members);
  const who = n > 0 ? `A council of ${n}` : "A council";
  const part = n > 0 && num(council?.answered) > 0 && council.answered < n ? ` (${council.answered} answered)` : "";
  const ms = num(council?.ms);
  const took = ms > 0 ? ` in ${ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60000)} m`}` : "";
  const age = num(at) > 0 && now - at >= 60000 ? ` · ${since(at, now)} ago` : "";
  return `${who}${part} found these${took}${age}`;
}
