// Story: how far each part is built. Pure: (blueprint, assignment, facts, kit) -> states.

const WALLS = ["walls1", "walls2"];

function has(o, k) {
  return o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
}
function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function num(x) {
  return typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0;
}

function makeLabel(name, extra, measured, est) {
  const tail = measured > est ? `${est} -> ${measured}` : `${measured} / ${est}`;
  const suffix = ` ${extra > 0 ? `+${extra} ` : ""}${tail}`;
  const room = Math.max(1, 39 - suffix.length);
  const nm = name.length > room ? name.slice(0, Math.max(1, room - 2)) + ".." : name;
  return (nm + suffix).slice(0, 39);
}

function blank(stages, look, stage) {
  return { look, stage, stages, scaffold: false, claimed: false, stuck: false, work: false, measured: 0, est: 0, label: "" };
}

export function slotStates(blueprint, assignment, facts, kit) {
  const out = {};
  try {
    if (!kit || !kit.slots || typeof kit.slots !== "object") return out;
    const comps = new Map();
    if (blueprint && Array.isArray(blueprint.components)) for (const c of blueprint.components) if (c && typeof c.id === "string") comps.set(c.id, c);
    const asg = assignment && assignment.slots && typeof assignment.slots === "object" ? assignment.slots : {};
    const f = facts && typeof facts === "object" ? facts : {};
    const meas = f.measured && typeof f.measured === "object" ? f.measured : {};
    const measuredOf = (id) => (has(meas, id) ? num(meas[id]) : 0);
    const share = typeof f.committedShare === "number" && Number.isFinite(f.committedShare) ? f.committedShare : 0;

    const ids = Object.keys(kit.slots);
    const stagesOf = (id) => {
      const s = kit.slots[id] && kit.slots[id].stages;
      return Number.isFinite(s) && s >= 1 ? Math.floor(s) : 1;
    };

    // 1. plot and component slots
    for (const id of ids) {
      const stages = stagesOf(id);
      if (id === "plot") {
        out[id] = { ...blank(stages, "given", stages), measured: null, est: null };
        continue;
      }
      if (id === "roof") continue;
      const entry = has(asg, id) ? asg[id] : null;
      if (!entry) {
        out[id] = blank(stages, "ghost", 0);
        continue;
      }
      const parts = (Array.isArray(entry.parts) ? entry.parts : []).filter((p) => p && comps.has(p.id));
      if (entry.given || parts.length === 0) {
        out[id] = entry.given ? blank(stages, "given", stages) : blank(stages, "ghost", 0);
        continue;
      }
      const cs = parts.map((p) => ({ p, c: comps.get(p.id), m: measuredOf(p.id) }));
      const est = cs.reduce((a, x) => a + num(x.c.est), 0);
      const measured = cs.reduce((a, x) => a + x.m, 0);
      const allDone = cs.every((x) => x.c.mark === "done");
      // local progress of the slot, 0..1
      let lp;
      if (cs.length === 1) {
        const { p, c, m } = cs[0];
        const prog = c.mark === "done" ? 1 : num(c.est) > 0 ? Math.min(1, m / c.est) : 0;
        const span = p.to - p.from;
        lp = span > 0 ? clamp01((prog - p.from) / span) : 0;
      } else {
        const eff = cs.reduce((a, x) => a + (x.c.mark === "done" ? num(x.c.est) : Math.min(x.m, num(x.c.est))), 0);
        lp = est > 0 ? clamp01(eff / est) : 0;
      }
      let stage;
      if (allDone) stage = stages;
      else {
        stage = Math.min(Math.ceil(lp * stages), stages - 1);
        if (lp > 0) stage = Math.max(stage, 1);
        stage = Math.max(0, Math.min(stage, stages));
      }
      // share of lines the slot stands for (spanning slots own only their fraction)
      let wMeasured = 0;
      let wEst = 0;
      for (const x of cs) {
        const w = x.p.to - x.p.from;
        wMeasured += x.m * w;
        wEst += num(x.c.est) * w;
      }
      const claimed = allDone && wMeasured < 0.3 * wEst;
      const first = cs[0].c;
      out[id] = {
        look: stage === 0 ? "ghost" : "stage",
        stage,
        stages,
        scaffold: false,
        claimed,
        stuck: cs.some((x) => x.c.mark === "stuck"),
        work: cs.some((x) => x.c.mark === "work") || (stage > 0 && stage < stages),
        measured,
        est,
        label: makeLabel(String(first.name), cs.length - 1, measured, est),
      };
    }

    // 2. roof (a milestone, not a component)
    if (has(kit.slots, "roof")) {
      const stages = stagesOf("roof");
      const walls = WALLS.filter((w) => has(out, w));
      const wallsGiven = walls.length > 0 && walls.every((w) => out[w].look === "given");
      let stage = 0;
      let look;
      if (wallsGiven) {
        look = "given";
        stage = stages;
      } else {
        const up = walls.length > 0 && walls.every((w) => out[w].look === "given" || out[w].stage >= out[w].stages - 1);
        if (up) {
          stage = 1;
          if (share > 0) stage = 2;
          if (share >= 1 / 3) stage = 3;
          if (share >= 2 / 3) stage = 4;
          stage = Math.min(stage, stages - 1);
          const list = blueprint && Array.isArray(blueprint.components) ? blueprint.components : [];
          if (list.length > 0 && list.every((c) => c && c.mark === "done") && f.clean === true) stage = stages;
        }
        look = stage === 0 ? "ghost" : "stage";
      }
      out.roof = {
        ...blank(stages, look, stage),
        work: look !== "given" && stage > 0 && stage < stages,
        measured: null,
        est: null,
        label: look === "given" ? "" : stage > 0 && f.committedShare != null ? `roof ${Math.round(share * 100)} % committed` : "roof",
      };
    }

    // 3. scaffolds (need every stage first)
    for (const id of ids) {
      const s = out[id];
      if (!s || s.look === "given") continue;
      const ks = kit.slots[id];
      let sc = s.work && !!(ks && ks.scaffold);
      if (!sc && s.look === "ghost") {
        for (const other of ids) {
          if (other === id || !out[other]) continue;
          const o = kit.slots[other] || {};
          const supports = o.support === id || (Array.isArray(o.support_also) && o.support_also.includes(id));
          if (supports && out[other].stage >= 1) {
            sc = true;
            break;
          }
        }
      }
      s.scaffold = sc;
    }
    return out;
  } catch (e) {
    return {};
  }
}

export function summary(states) {
  const r = { built: 0, planned: 0, percent: null };
  try {
    if (!states || typeof states !== "object") return r;
    let got = 0;
    let all = 0;
    for (const id of Object.keys(states)) {
      const s = states[id];
      if (!s || id === "plot" || s.look === "given" || s.est === null || s.est === undefined) continue;
      if (!(s.stages >= 1)) continue;
      r.planned++;
      if (s.stage >= s.stages) r.built++;
      got += Math.min(s.stage, s.stages);
      all += s.stages;
    }
    r.percent = all > 0 ? Math.round((100 * got) / all) : null;
    return r;
  } catch (e) {
    return { built: 0, planned: 0, percent: null };
  }
}
