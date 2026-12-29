// Story: which house, and which component becomes which part. Pure; same blueprint, same answer.

export const KIND_SLOTS = {
  data: ["foundation"],
  core: ["walls1", "walls2"],
  ui: ["facade"],
  api: ["porch"],
  config: ["chimney"],
  test: ["fence"],
  docs: ["sign"],
};

export function archetypeOf(blueprint) {
  try {
    if (!blueprint || !Array.isArray(blueprint.components)) return null;
    let n = 0;
    let lines = 0;
    for (const c of blueprint.components) {
      n++;
      lines += Number(c && c.est) || 0;
    }
    if (n <= 3 && lines < 500) return "hut";
    if (lines < 5000) return "cottage";
    if (lines < 20000) return "townhouse";
    return "manor";
  } catch (e) {
    return null;
  }
}

function rank(a, b) {
  if (b.est !== a.est) return b.est - a.est;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function assign(blueprint) {
  const out = { archetype: null, kit: "cottage", slots: {} };
  try {
    if (!blueprint || !Array.isArray(blueprint.components)) return out;
    out.archetype = archetypeOf(blueprint);
    for (const kind of Object.keys(KIND_SLOTS)) {
      const slotIds = KIND_SLOTS[kind];
      const comps = blueprint.components.filter((c) => c && c.kind === kind).sort(rank);
      const m = slotIds.length;
      const n = comps.length;
      slotIds.forEach((id, i) => {
        let parts = [];
        if (n > 0) {
          if (n >= m) {
            if (i < m - 1) parts = [{ id: comps[i].id, from: 0, to: 1 }];
            else parts = comps.slice(m - 1).map((c) => ({ id: c.id, from: 0, to: 1 }));
          } else if (i < n - 1) {
            parts = [{ id: comps[i].id, from: 0, to: 1 }];
          } else {
            const k = m - n + 1; // the last component spans k slots
            const j = i - (n - 1);
            parts = [{ id: comps[n - 1].id, from: j / k, to: j === k - 1 ? 1 : (j + 1) / k }];
          }
        }
        out.slots[id] = { given: n === 0, parts };
      });
    }
    return out;
  } catch (e) {
    return { archetype: null, kit: "cottage", slots: {} };
  }
}
