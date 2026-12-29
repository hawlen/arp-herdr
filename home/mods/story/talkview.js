// BuildGame: the elements of talking to a session (story-design.md section 14). No state of their own and nothing
// read, parsed, sent or run here: each builder maps a kept session (talk.js sessionsOf) and the mounting view's draft
// to elements, and a click calls one of `handlers` with plain data. The mounting view does the sending, after
// talk.js messageFor (with agents() read at click time) and sendPlan.
//
//   bubble(t, b, session?, handlers?)          the speech bubble over a builder (b = talk.js bubbleFor(session));
//                                              with handlers.onOpen it opens the talk panel (id talk-open-<terminal>)
//   talkPanel(t, session, draft, handlers)     the panel: name, project, what it says, its points, its question with
//                                              each choice as a button (label, what it means, the exact text it
//                                              types), the suggested replies, the text box, the preview line, Send,
//                                              "Go to its terminal", Close
//   sessionList(t, sessions, handlers)         every session, the ones that need him first
//
//   draft     { text, state, msg, busy }: text = what the box holds; state = the box's TextareaState (kept by the
//             mounting view); msg = talk.js messageFor(session, {text}, agents()) worked out when the text changed;
//             busy = a send is on its way (every send button waits)
//   handlers  onOpen({terminal}), onChoice({terminal, choice, text}), onReply({terminal, reply, text}) (puts the
//             reply in the box, as Next steps does), onSend({terminal, text}), onGoto({terminal}), onClose({terminal})
// Ids: talk-open-<terminal>, talk-row-<terminal>, talk-panel, talk-choice-<n>, talk-reply-<i>, talk-input,
// talk-preview, talk-send, talk-goto, talk-close.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import * as base from "gpui-base";
import { choiceText, previewOf, MOODS } from "./talk.js";

export const PANEL_W = 340;
export const BUBBLE_W = 180;
const MOOD_WORD = { "needs-you": "Needs you", blocked: "Blocked", working: "Working", done: "Done", idle: "Idle", unknown: "Not known" };
const RANK = Object.fromEntries(MOODS.map((m, i) => [m, i]));

/** The colour of a tone or mood, from the theme. */
export function toneColor(t, tone) {
  switch (tone) {
    case "attention": case "needs-you": return t.accent ?? t.blocked;
    case "blocked": return t.blocked;
    case "working": return t.working;
    case "done": return t.done;
    default: return t.dim;
  }
}
const toneOfMood = (m) => (m === "needs-you" ? "attention" : m === "idle" || m === "unknown" ? "quiet" : m);
const call = (h, name, data) => { const f = h && typeof h[name] === "function" ? h[name] : null; if (f) f(data); };
// One line of a long text for a label: the panel never draws a multi-kilobyte string.
const line = (s, max) => { const x = String(s ?? "").replace(/\s+/g, " ").trim(); return x.length > max ? `${x.slice(0, max - 1)}…` : x; };
// The exact text that would be typed: only cut for length, its spaces kept as they are (newlines shown as ⏎).
const exact = (s, max) => { const x = String(s ?? "").replace(/\n/g, " ⏎ "); return x.length > max ? `${x.slice(0, max - 1)}…` : x; };

/** The speech bubble over a builder: one short line on a small card, a dot in the tone's colour, a pulse when needed. */
export function bubble(t, b, session = null, handlers = null) {
  const c = toneColor(t, b?.tone);
  let el = h_flex().max_w(BUBBLE_W).gap(5).px(7).py(3).items_center().rounded(8).border_1().border_color(c).bg(t.background)
    .text_size(11).text_color(t.foreground)
    .child(div().size(6).flex_none().rounded(3).bg(c))
    .child(div().min_w(0).truncate().child(line(b?.text, 64)));
  if (b?.pulse) el = el.loop("opacity", { from: 0.7, to: 1, period: 1200 });
  const term = session?.terminal;
  if (term && handlers && typeof handlers.onOpen === "function") {
    el = el.id(`talk-open-${term}`).cursor_pointer().tooltip(`Talk to ${session.name || term}`)
      .on_click((_e, cx) => { cx?.stop_propagation?.(); call(handlers, "onOpen", { terminal: term }); });
  }
  return el;
}

function label(t, text) {
  return div().pt(6).text_size(10.5).font_semibold().text_color(t.muted).child(text.toUpperCase());
}

function button(t, id, text, enabled, onClick, tip) {
  let el = h_flex().id(id).h(28).px(12).flex_none().items_center().justify_center().rounded(7).border_1().text_size(12.5)
    .border_color(enabled ? t.border : t.border).bg(enabled ? t.background : t.raised ?? t.background).text_color(enabled ? t.foreground : t.dim)
    .child(text);
  if (tip) el = el.tooltip(tip);
  if (enabled) el = el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx));
  return el;
}

/** The talk panel for one session (a side card like the City's facts card). */
export function talkPanel(t, session, draft, handlers) {
  const s = session ?? {};
  const term = s.terminal ?? null;
  const d = draft ?? {};
  const busy = Boolean(d.busy);
  const q = s.question ?? null;
  const prompt = s.prompt ?? null; // a prompt on its screen: answered there, never typed into from here
  const panel = v_flex().id("talk-panel").absolute().top(0).right(0).h_full().w(PANEL_W).p(12).gap(5).bg(t.background)
    .border_l_1().border_color(t.border).overflow_y_scroll().text_color(t.foreground)
    .on_mouse_down("left", (_e, cx) => cx?.stop_propagation?.());

  // Who: the name, the terminal, the project, the mood.
  panel.child(h_flex().items_center().gap(8)
    .child(div().size(8).flex_none().rounded(4).bg(toneColor(t, toneOfMood(s.mood))))
    .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().child(line(s.name || term || "Unknown session", 80)))
    .child(div().id("talk-close").flex_none().cursor_pointer().px(6).text_color(t.muted).hover((x) => x.text_color(t.foreground))
      .tooltip("Close the talk panel").on_click((_e, cx) => call(handlers, "onClose", { terminal: term })).child("Close")));
  panel.child(div().text_size(11).text_color(t.dim).truncate().child(line(`${term ?? "no terminal"}${s.project ? ` · ${s.project}` : ""} · ${MOOD_WORD[s.mood] ?? "Not known"}`, 120)));

  // What it says.
  panel.child(div().text_size(13).line_height("19px").child(line(s.says || "Cannot tell what it needs.", 200)));
  if (s.mood === "unknown") panel.child(div().text_size(11.5).text_color(t.muted).child("I cannot tell what this session needs: it has written no brief and no activity. Look at its terminal."));

  if (Array.isArray(s.points) && s.points.length) {
    panel.child(label(t, "Where things stand"));
    panel.children(s.points.map((p) => h_flex().gap(6).items_start().text_size(12)
      .child(div().flex_none().text_color(t.dim).child("-")).child(div().flex_1().min_w(0).child(line(p, 220)))));
  }
  if (Array.isArray(s.commands) && s.commands.length) {
    panel.child(label(t, "It asks you to run"));
    panel.children(s.commands.map((c) => div().px(8).py(4).rounded(6).border_1().border_color(t.border).text_size(11.5).child(line(c, 200))));
  }

  // Its question, each choice a button that says what choosing it means and exactly what it types.
  if (q && (q.text || (q.choices && q.choices.length))) {
    panel.child(label(t, q.of > 1 ? `Question 1 of ${q.of}` : "Question"));
    if (q.text) panel.child(div().text_size(13).line_height("19px").child(line(q.text, 300)));
    if (prompt) panel.child(div().id("talk-prompt-note").text_size(11.5).text_color(t.blocked).child("This is a prompt on its screen. Answer it in its terminal or in the Next steps panel: a click here could answer the wrong row."));
    if (q.of > 1) panel.child(div().text_size(11.5).text_color(t.muted).child(`It asks ${q.of} questions; a choice here answers this one. The others: type them below or use the Next steps panel.`));
    panel.children((q.choices ?? []).map((c) => {
      const text = choiceText(q, c);
      const can = !prompt && !busy && Boolean(term);
      let el = v_flex().id(`talk-choice-${c.n}`).w_full().px(10).py(6).gap(2).rounded(8).border_1()
        .border_color(c.recommended ? t.accent ?? t.border : t.border).text_size(12.5)
        .child(h_flex().gap(6).items_center()
          .child(div().flex_none().text_color(t.dim).child(String(c.n)))
          .child(div().flex_1().min_w(0).font_semibold().child(line(c.label, 90)))
          .when(Boolean(c.recommended), (x) => x.child(div().flex_none().text_size(9.5).text_color(t.accent ?? t.muted).child("RECOMMENDED"))))
        .when(Boolean(c.means), (x) => x.child(div().text_size(11.5).text_color(t.muted).child(line(c.means, 220))))
        .child(div().text_size(11).text_color(t.dim).child(prompt ? "Answer it in its terminal" : exact(`Types: ${text} (then Enter)`, 300)));
      if (can) el = el.cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(`Types "${line(text, 80)}" into ${term} and presses Enter`)
        .on_click((_e, cx) => call(handlers, "onChoice", { terminal: term, choice: c.n, text }));
      return el;
    }));
  }
  if (q && Array.isArray(q.replies) && q.replies.length && !prompt) {
    panel.child(label(t, "You could say"));
    panel.children(q.replies.map((r, i) => {
      let el = h_flex().id(`talk-reply-${i}`).w_full().px(10).py(6).gap(6).items_start().rounded(8).border_1().border_color(t.border).text_size(12.5)
        .child(div().flex_none().text_color(t.dim).child("↳")).child(div().flex_1().min_w(0).child(line(r, 200)));
      if (!busy) el = el.cursor_pointer().hover((x) => x.bg(t.hover)).tooltip("Puts this in the box below, to edit or send")
        .on_click((_e, cx) => call(handlers, "onReply", { terminal: term, reply: i, text: r }));
      return el;
    }));
  }

  // The owner's own message: the box, the preview of exactly what will be typed, then Send.
  panel.child(label(t, "Your message"));
  const Textarea = base.Textarea;
  const box = d.state && Textarea && typeof Textarea.new === "function"
    ? Textarea.new(d.state).w_full().border_0().bg(t.background).text_size(12.5).text_color(t.foreground)
    : div().w_full().min_h(48).text_size(12.5).text_color(d.text ? t.foreground : t.dim).child(line(d.text || "Type a message", 300));
  panel.child(div().id("talk-input").w_full().px(8).py(4).rounded(8).border_1().border_color(t.border).bg(t.background)
    .tooltip("Your message. Nothing is sent until you click Send").child(box));
  const msg = d.msg ?? null;
  const mine = Boolean(msg && msg.ok && msg.terminal === term && term);
  const preview = !String(d.text ?? "").trim() ? `Nothing typed yet. A message goes to ${term ?? "no terminal"} only when you click Send.` : msg ? previewOf(msg, s) : "Working out what would be sent…";
  panel.child(div().id("talk-preview").w_full().px(8).py(4).rounded(6).bg(t.raised ?? t.background).text_size(11.5)
    .text_color(mine ? t.foreground : t.muted).child(exact(preview, 420)));
  panel.child(h_flex().gap(8).items_center().justify_end().pt(2)
    .child(button(t, "talk-goto", "Go to its terminal", Boolean(term), () => call(handlers, "onGoto", { terminal: term }), "Shows this session's terminal"))
    .child(button(t, "talk-send", busy ? "…" : s.status === "working" ? "Queue" : "Send", mine && !busy,
      () => call(handlers, "onSend", { terminal: term, text: msg.text }), mine ? `Types it into ${term} and presses Enter` : "Nothing to send yet")));
  return panel;
}

/** Every session in one list, the ones that need him first; a click opens its talk panel. */
export function sessionList(t, sessions, handlers) {
  const list = (Array.isArray(sessions) ? sessions : []).filter((s) => s && s.terminal).slice()
    .sort((a, b) => (RANK[a.mood] ?? 9) - (RANK[b.mood] ?? 9));
  const col = v_flex().id("talk-list").w_full().gap(2);
  if (!list.length) return col.child(div().text_size(12).text_color(t.muted).child("No agent sessions are running."));
  return col.children(list.map((s) => h_flex().id(`talk-row-${s.terminal}`).w_full().gap(6).px(6).py(3).items_center().rounded(5).cursor_pointer()
    .hover((x) => x.bg(t.hover)).tooltip(`Talk to ${s.name || s.terminal}`)
    .on_click((_e, cx) => call(handlers, "onOpen", { terminal: s.terminal }))
    .child(div().size(6).flex_none().rounded(3).bg(toneColor(t, toneOfMood(s.mood))))
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(12).child(line(s.name || s.terminal, 60)))
      .child(div().truncate().text_size(11).text_color(t.dim).child(line(`${MOOD_WORD[s.mood] ?? "Not known"} · ${s.says ?? ""}`, 80))))));
}
