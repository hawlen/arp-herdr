// The view bar's decisions, pure (no Herdr imports): node tests load it.
//   which agent the bar is about, which panels exist for it (from the providers), what to fall
//   back to when a shown view loses its thing, and Files/Changes vs the second view.
// The hotkeys map is in keymap.js, the plan pointers in pointers.js, the panels in providers.js.

export const STACK = "main-stack"; // the layout stack: the tab area and the plan
export const AGENT_VIEW = "main";
export const PLAN_VIEW = "plan";
export const ARTIFACT_VIEW = "artifacts"; // this setup: the third child of the stack, the artifacts mod
export const DOCUMENT_VIEW = "documents"; // this setup: the documents mod (Agent | Plan | Document | Artifact)
export const STORY_VIEW = "story"; // this setup: the story mod (Agent | Story | Plan | Document | Artifact)
export const SIDE = "side"; // the layout column of the second view
export const PANEL = "panel"; // the layout column of Files / Changes

/**
 * The agent the bar is about: the focused terminal when it is an agent in the focused tab, else
 * the one last focused in that tab (`last`: tab -> terminal), else the tab's first agent.
 * `agents` in Herdr's order (space, tab, pane). Returns an agent or null.
 */
export function currentAgent(agents, focused, last = {}) {
  if (!focused?.tab) return null;
  const mine = (agents ?? []).filter((a) => a.tab === focused.tab);
  return mine.find((a) => a.address === focused.terminal)
    ?? mine.find((a) => a.address === last[focused.tab])
    ?? mine[0] ?? null;
}

/** The side shown in the stack: what we last flipped to (the layout file keeps saying "main"),
 *  else the layout's, else the agent. */
export function shownView(layoutTree, remembered) {
  // The artifact view counts only while this layout's stack has it (an older layout would show nothing).
  if (remembered === ARTIFACT_VIEW) return hasArtifacts(layoutTree) ? ARTIFACT_VIEW : AGENT_VIEW;
  if (remembered === DOCUMENT_VIEW) return hasDocuments(layoutTree) ? DOCUMENT_VIEW : AGENT_VIEW;
  if (remembered === STORY_VIEW) return hasStory(layoutTree) ? STORY_VIEW : AGENT_VIEW;
  if (remembered === PLAN_VIEW || remembered === AGENT_VIEW) return remembered;
  const active = stackActive(layoutTree, STACK);
  if (active === ARTIFACT_VIEW && hasArtifacts(layoutTree)) return ARTIFACT_VIEW;
  if (active === DOCUMENT_VIEW && hasDocuments(layoutTree)) return DOCUMENT_VIEW;
  if (active === STORY_VIEW && hasStory(layoutTree)) return STORY_VIEW;
  return active === PLAN_VIEW ? PLAN_VIEW : AGENT_VIEW;
}

export function findNode(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.id === id) return tree;
  for (const c of tree.children ?? []) {
    const r = findNode(c, id);
    if (r) return r;
  }
  return null;
}

export function stackActive(tree, id = STACK) {
  const n = findNode(tree, id);
  return n && typeof n.active === "string" ? n.active : null;
}

/** Shown: in the layout and not hidden. */
export const isOpen = (tree, id) => { const n = findNode(tree, id); return Boolean(n) && !n.hidden; };

/** Whether this layout has the flip at all: the stack, with the plan side in it. A layout trimmed
 *  for a person without the plan view keeps the stack but not the plan block; flipping to a side
 *  that is not there would fail, so the flip, the Agent | Plan switch and cmd-shift-r do nothing then. */
export const hasFlip = (tree) => (findNode(tree, STACK)?.children ?? []).some((c) => c?.id === PLAN_VIEW);

/** this setup: whether the stack has the artifacts child (the third tab). Independent of the plan and the agent. */
export const hasArtifacts = (tree) => (findNode(tree, STACK)?.children ?? []).some((c) => c?.id === ARTIFACT_VIEW);

/** this setup: whether the stack has the documents child (the Document tab). */
export const hasDocuments = (tree) => (findNode(tree, STACK)?.children ?? []).some((c) => c?.id === DOCUMENT_VIEW);

/** this setup: whether the stack has the story child (the Story tab). */
export const hasStory = (tree) => (findNode(tree, STACK)?.children ?? []).some((c) => c?.id === STORY_VIEW);

/**
 * What a `viewbar.<command>` does to the stack, pure. Returns the view to flip to, or null for
 * nothing to do here. `w`: { view, flip (hasFlip), artifacts (hasArtifacts), documents (hasDocuments), story (hasStory) }.
 *   plan          -> plan
 *   flip          -> plan, except from the plan: back to the agent (so from the artifacts it goes to the plan)
 *   agent         -> agent
 *   artifacts     -> artifacts; pressed again -> agent
 *   documents     -> documents; pressed again -> agent
 *   story         -> story; pressed again -> agent
 *   close         -> from plan, story, documents or artifacts back to the agent; null elsewhere (the caller closes the pane)
 */
export function viewFor(command, w) {
  switch (command) {
    case "artifacts": return w.artifacts ? (w.view === ARTIFACT_VIEW ? AGENT_VIEW : ARTIFACT_VIEW) : null;
    case "plan": return w.flip ? PLAN_VIEW : null;
    case "flip": return w.flip ? (w.view !== PLAN_VIEW ? PLAN_VIEW : AGENT_VIEW) : null;
    case "documents": return w.documents ? (w.view === DOCUMENT_VIEW ? AGENT_VIEW : DOCUMENT_VIEW) : null;
    case "story": return w.story ? (w.view === STORY_VIEW ? AGENT_VIEW : STORY_VIEW) : null;
    case "agent": return w.flip || w.artifacts || w.documents || w.story ? AGENT_VIEW : null;
    case "close": return (w.flip && w.view === PLAN_VIEW) || (w.artifacts && w.view === ARTIFACT_VIEW) || (w.documents && w.view === DOCUMENT_VIEW) || (w.story && w.view === STORY_VIEW) ? AGENT_VIEW : null;
    default: return null;
  }
}

// ---- panels ----------------------------------------------------------------------------------------
//
// A provider is one kind of panel for the second view (providers.js):
//   { kind, title, icon, child?, focus?, init?(cx), available(ctx), body(ctx, t, kit) }
//   kind        a short id: the layout never needs it; `viewbar.<kind>` in keys.json toggles it
//   title       the panel's heading; icon  an svg path under mods/viewbar/
//   init(cx)    optional, once per bar copy: start reading the provider's data (cx.notify() to redraw)
//   child       the provider's own block in the side column's stack "side-stack" (a mod that draws the panel);
//               without it the bar's own side view draws `body`. focus: the mod's command that takes the keyboard
//   available   (ctx) -> { badge?: { text, tone }, tip } when the agent HAS this thing, else null (no badge: nothing drawn)
//   body        (ctx, t, kit) -> an array of elements, the panel's content; kit = { div, svg, h_flex, v_flex }
// ctx = { agent, terminal, tab, space }: the agent the bar is about.

/**
 * The panels the agent has: each provider that says it is available, in provider order, as
 * { kind, title, icon, badge, tip }. A provider that throws counts as not available.
 */
export function available(providers, ctx) {
  const out = [];
  if (!ctx?.agent) return out;
  for (const p of providers ?? []) {
    let a = null;
    try { a = p.available(ctx); } catch { a = null; }
    if (!a) continue;
    out.push({ kind: p.kind, title: p.title, icon: p.icon, badge: a.badge ?? { text: "", tone: "dim" }, tip: a.tip ?? p.title });
  }
  return out;
}

// ---- what to do when something is gone ---------------------------------------------------------------

/**
 * Fallbacks: the plan is shown but there is no plan (or no agent) -> back to the agent; a second
 * view is open but the agent has no such thing -> close it. Nothing is decided before the plan
 * pointers were read once (`loaded`), or a restart would always flip back. Returns
 * { view?: "main", close?: true }.
 */
export function fallbacks({ view, agent, plan, side, kinds, loaded = true }) {
  const out = {};
  if (loaded && view === PLAN_VIEW && !agent) out.view = AGENT_VIEW; // this setup: the Plan view stays open without a plan
  if (side && (!agent || !kinds.includes(side))) out.close = true;
  return out;
}

/**
 * Files/Changes and the second view share the right edge: when both are open, the one opened last
 * stays. `prev` / `now`: { panel, side } open at the last look and now. Returns the id to hide.
 */
export function rightEdge(prev, now) {
  if (!now.panel || !now.side) return null;
  if (prev?.panel && !prev?.side) return PANEL; // the second view just opened
  return SIDE; // Files/Changes just opened, or we can't tell: keep Files/Changes
}
