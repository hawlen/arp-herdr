// Story: the blueprint an agent declares. Pure ECMAScript: runs in Herdr and in node.
// Line shape: [mark] name | kind | estimated lines | paths

export const KINDS = ["data", "core", "ui", "api", "config", "test", "docs"];

const MARKS = { " ": "planned", "~": "work", "x": "done", "X": "done", "!": "stuck" };
const MAX_COMPONENTS = 24;
const MAX_PATHS = 8;
const MAX_NAME = 24;
const MAX_EST = 200000;
const MAX_MESSAGES = 50;
const LINE_RE = /^\[([ ~xX!])\]\s*(.*)$/;

function slug(name) {
  const s = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s;
}

export function normPath(p) {
  let s = String(p).trim().replace(/\/{2,}/g, "/");
  while (s.startsWith("./")) s = s.slice(2);
  while (s.length > 1 && s.endsWith("/")) s = s.slice(0, -1);
  if (s === ".") s = "";
  return s;
}

export function parseBlueprint(title, text) {
  const errors = [];
  const warnings = [];
  try {
    const t = typeof title === "string" ? title.trim() : "";
    if (!t) errors.push("The blueprint has no title.");
    if (typeof text !== "string") {
      errors.push("The blueprint has no component lines.");
      return { blueprint: null, errors, warnings };
    }
    const comps = [];
    const names = new Map(); // lowercase name -> line
    const slugs = new Map(); // slug -> line
    const claimed = new Map(); // path -> component name
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const n = i + 1;
      const raw = lines[i].trim();
      if (raw === "" || raw.startsWith("#")) continue;
      if (errors.length >= MAX_MESSAGES) break;
      const m = LINE_RE.exec(raw);
      if (!m) {
        errors.push(`Line ${n}: does not start with a mark like [ ], [~], [x] or [!].`);
        continue;
      }
      const fields = m[2].split("|");
      if (fields.length !== 4) {
        errors.push(`Line ${n}: needs four fields (name | kind | estimated lines | paths), found ${fields.length}.`);
        continue;
      }
      const name = fields[0].trim();
      const kindRaw = fields[1].trim().toLowerCase();
      const estRaw = fields[2].trim();
      const pathsRaw = fields[3].trim();
      let ok = true;
      if (name.length < 1 || name.length > MAX_NAME) {
        errors.push(`Line ${n}: the name must be 1 to ${MAX_NAME} characters (it has ${name.length}).`);
        ok = false;
      }
      if (!/^\d+$/.test(estRaw)) {
        errors.push(`Line ${n}: the estimated lines must be a whole number, found "${estRaw.slice(0, 20)}".`);
        ok = false;
      }
      const est = /^\d+$/.test(estRaw) ? Number(estRaw) : NaN;
      if (/^\d+$/.test(estRaw) && (est < 1 || est > MAX_EST)) {
        errors.push(`Line ${n}: the estimated lines must be from 1 to ${MAX_EST} (found ${estRaw.slice(0, 20)}).`);
        ok = false;
      }
      const rawPaths = pathsRaw === "" ? [] : pathsRaw.split(",").map((s) => s.trim()).filter((s) => s !== "");
      if (rawPaths.length > MAX_PATHS) {
        errors.push(`Line ${n}: at most ${MAX_PATHS} paths per component (found ${rawPaths.length}).`);
        ok = false;
      }
      const id = slug(name) || "part";
      if (name) {
        const key = name.toLowerCase();
        if (names.has(key)) {
          errors.push(`Line ${n}: the name "${name}" is already used on line ${names.get(key)}.`);
          ok = false;
        } else if (slugs.has(id)) {
          errors.push(`Line ${n}: the name "${name}" is too much like the name on line ${slugs.get(id)}.`);
          ok = false;
        } else {
          names.set(key, n);
          slugs.set(id, n);
        }
      }
      const paths = [];
      for (const rp of rawPaths) {
        const p = normPath(rp);
        if (rp.startsWith("/") || p.split("/").includes("..")) warnings.push(`Line ${n}: path "${rp}" is not repo-relative.`);
        if (paths.includes(p)) continue;
        paths.push(p);
      }
      for (const p of paths) {
        if (claimed.has(p) && claimed.get(p) !== name) {
          errors.push(`Line ${n}: the path "${p}" already belongs to "${claimed.get(p)}".`);
          ok = false;
        }
      }
      let kind = kindRaw;
      if (!KINDS.includes(kind)) {
        warnings.push(`Line ${n}: kind "${fields[1].trim().slice(0, 20)}" is not known, stored as core.`);
        kind = "core";
      }
      if (!ok) continue;
      for (const p of paths) claimed.set(p, name);
      comps.push({ id, name, kind, est, paths, mark: MARKS[m[1]] });
    }
    if (comps.length === 0 && errors.length === 0) errors.push("The blueprint has no components.");
    if (comps.length > MAX_COMPONENTS) errors.push(`The blueprint has ${comps.length} components; the limit is ${MAX_COMPONENTS}.`);
    if (errors.length) return { blueprint: null, errors, warnings };
    return { blueprint: { v: 1, title: t, components: comps }, errors, warnings };
  } catch (e) {
    return { blueprint: null, errors: ["The blueprint could not be read."], warnings };
  }
}

export function withBase(blueprint, prev, base) {
  try {
    if (!blueprint || typeof blueprint !== "object") return null;
    const own = (b) => (b && typeof b === "object" ? { commit: b.commit ?? null, root: b.root ?? null, at: b.at ?? null } : null);
    const keep = prev && typeof prev === "object" && prev.title === blueprint.title && prev.base && typeof prev.base === "object";
    return { ...blueprint, base: keep ? own(prev.base) : own(base) };
  } catch (e) {
    return null;
  }
}

export function componentOfPath(blueprint, relPath) {
  try {
    if (!blueprint || !Array.isArray(blueprint.components) || typeof relPath !== "string") return null;
    const rel = normPath(relPath);
    let best = null;
    let bestLen = -1;
    for (const c of blueprint.components) {
      if (!c || !Array.isArray(c.paths)) continue;
      for (const raw of c.paths) {
        if (typeof raw !== "string") continue;
        const p = normPath(raw);
        const hit = p === "" ? true : rel === p || rel.startsWith(p + "/");
        if (hit && p.length > bestLen) {
          best = c.id;
          bestLen = p.length;
        }
      }
    }
    return best;
  } catch (e) {
    return null;
  }
}
