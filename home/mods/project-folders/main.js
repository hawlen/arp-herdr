// project-folders: every project folder, sorted into fold-open categories.
// Categories are the folders of ~/Spaces; a project in a category is a symlink there
// to its real folder in ~/Projects (which stays flat). Projects in no category show
// under "Unsorted". A project with a space open shows that space's status: click to
// go there. One without a space shows a folder icon: click it to open it as a space.
// Right-click a project to move it to another category.
//
// this setup: shown as a pop-up from the folder button in the Spaces header. There it has
// a search box (categories start folded; typing shows every match), "New project" (makes
// ~/Projects/<name>, git init, links it into a category, opens it as a space) and
// "New category" (makes ~/Spaces/<name>).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, panes, run, exec, theme, home, appHome, readTextFile, writeTextFile, openOverlay, closeOverlay, props, checking, window } from "herdr";

const UNSORTED = "Unsorted";
const pretty = (slug) => slug.split("-").map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
// A folder name we create: letters, digits, dot, dash, underscore; no leading dot.
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const slug = (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// One line per project: <category>\t<name>\t<real folder>. Categories starting "_" or "." are hidden.
const SCAN = `
S="$HOME/Spaces"; P="$HOME/Projects"
for g in "$S"/*/; do
  g=\${g%/}; c=\${g##*/}
  case "$c" in _*|.*) continue;; esac
  echo "@\t$c"
  for e in "$g"/*; do
    [ -d "$e" ] || continue
    printf '%s\\t%s\\t%s\\n' "$c" "\${e##*/}" "$(readlink -f "$e")"
  done
done
L=$(for e in "$S"/*/*; do readlink -f "$e"; done)
for d in "$P"/*/; do
  d=\${d%/}; r=$(readlink -f "$d")
  grep -qxF "$r" <<<"$L" || printf '%s\\t%s\\t%s\\n' "${UNSORTED}" "\${d##*/}" "$r"
done
`;

// Make a project: $1 name, $2 category ("" = none). Arguments only, never spliced into the script.
const CREATE = `set -e
P="$HOME/Projects/$1"
[ -e "$P" ] && { echo "~/Projects/$1 already exists" >&2; exit 3; }
mkdir -p -- "$P"
git -C "$P" init -q
printf '# %s\\n' "$1" > "$P/README.md"
if [ -n "$2" ]; then mkdir -p -- "$HOME/Spaces/$2"; ln -s -- "$P" "$HOME/Spaces/$2/$1"; fi
echo "$P"`;

async function scan() {
  const r = await exec("bash", ["-c", SCAN], { timeout: 15000 });
  const cats = [];
  const items = [];
  for (const line of r.stdout.split("\n")) {
    const f = line.split("\t");
    if (f[0] === "@" && f[1]) cats.push(f[1]);
    else if (f.length === 3 && f[2]) items.push({ cat: f[0], name: f[1], path: f[2] });
  }
  return { cats, items };
}

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((t) => t.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || "";
}

export default class ProjectFolders extends View {
  init(_props, cx) {
    this.cats = [];
    this.items = [];
    this.error = null;
    this.picker = Boolean(props()?.overlay) && !props()?.move;
    // In the pop-up, categories start folded and "open" ones are remembered; the sidebar list keeps its own folds.
    this.folded = new Set(JSON.parse(localStorage.getItem("folded") ?? "[]"));
    this.opened = new Set(JSON.parse(localStorage.getItem("opened") ?? "[]"));
    this.query = "";
    this.mode = "list"; // list | project | category
    this.newCat = null; // category for a new project
    this.msg = null;
    if (props()?.move) return; // the "move to category" popup
    this.search = InputState.new({ placeholder: "Search projects" });
    this.nameIn = InputState.new({ placeholder: "project-name" });
    this.catIn = InputState.new({ placeholder: "Category name" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); cx.notify(); });
    this.search.on("submit", () => { const m = this.matches(); if (m.length) this.go(m[0]); });
    this.nameIn.on("change", (_e, cx) => { this.msg = null; cx.notify(); });
    this.nameIn.on("submit", (_e, cx) => this.createProject(cx));
    this.catIn.on("change", (_e, cx) => { this.msg = null; cx.notify(); });
    this.catIn.on("submit", (_e, cx) => this.createCategory(cx));
    this.refresh(cx);
    if (checking()) return;
    if (this.picker) { this.search.focus(); cx.timer.after(400, () => this.search.focus()); return; }
    // ~/Projects and ~/Spaces change rarely; a cheap rescan every 20 s, paused while hidden.
    cx.timer.every(20000, (cx) => { if (window()?.visible !== false) this.refresh(cx); });
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      try {
        const { cats, items } = await scan();
        this.cats = cats;
        this.items = items;
        this.error = null;
        if (!checking()) await this.syncGroups();
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  // The Spaces sidebar groups spaces by <appHome>/space-groups.json (it rereads it every 10 s).
  // Keep that file equal to the categories here, so an open project's space sits under the
  // same heading as in this list. Written only when it would change.
  async syncGroups() {
    const file = `${appHome()}/space-groups.json`;
    const groups = this.cats.map((c) => ({
      name: pretty(c),
      folders: this.items.filter((i) => i.cat === c).map((i) => `${i.path}/**`),
    })).filter((g) => g.folders.length);
    const text = JSON.stringify({
      "// how": ["Written by the project-folders mod from ~/Spaces/<category>/ links; edits here are replaced.",
        "Move a project to another category with a right-click in the Projects list."],
      groups,
    }, null, 2) + "\n";
    const old = await readTextFile(file).catch(() => null);
    if (old !== text) await writeTextFile(file, text, old);
  }

  // Which space shows a project: one whose folder is the project or inside it
  // (matched on the real folder and on the ~/Spaces link path).
  spaceFor(item, list, ps) {
    const link = `${home()}/Spaces/${item.cat}/${item.name}`;
    const roots = [item.path, link];
    return list.find((s) => {
      const at = place(s, ps).replace(/\/+$/, "");
      return roots.some((r) => at === r || at.startsWith(r + "/"));
    });
  }

  open(item) {
    run("space.new", { folder: item.path, machine: "", focus: true });
    this.done();
  }

  // Open a project, or go to its space when it has one.
  go(item) {
    const s = this.spaceFor(item, spaces(), panes());
    if (s) { run("space.select", { id: s.id }); this.done(); } else this.open(item);
  }

  // In the picker popup (opened from the folder button in Spaces), a choice closes it.
  done() {
    const o = props()?.overlay; // any overlay but "move" is the picker
    if (o) closeOverlay(o);
  }

  isFolded(cat) {
    return this.picker ? !this.opened.has(cat) : this.folded.has(cat);
  }

  fold(cat, cx) {
    const set = this.picker ? this.opened : this.folded;
    set.has(cat) ? set.delete(cat) : set.add(cat);
    localStorage.setItem(this.picker ? "opened" : "folded", JSON.stringify([...set]));
    cx.notify();
  }

  matches() {
    const q = this.query.trim().toLowerCase();
    if (!q) return [];
    return this.items.filter((i) => i.name.toLowerCase().includes(q) || pretty(i.cat).toLowerCase().includes(q))
      .sort((a, b) => (a.name.toLowerCase().startsWith(q) ? 0 : 1) - (b.name.toLowerCase().startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }

  createProject(cx) {
    const name = this.nameIn.value().trim();
    if (!NAME_OK.test(name)) { this.msg = "Use letters, digits, - _ . (no spaces)"; cx.notify(); return; }
    if (this.items.some((i) => i.name.toLowerCase() === name.toLowerCase())) { this.msg = `${name} already exists`; cx.notify(); return; }
    const cat = this.newCat && this.newCat !== UNSORTED ? this.newCat : "";
    cx.spawn(async (cx) => {
      try {
        const r = await exec("bash", ["-c", CREATE, "_", name, cat], { timeout: 15000 });
        if (r.code !== 0) throw new Error((r.stderr || "could not create").trim());
        run("space.new", { folder: `${home()}/Projects/${name}`, machine: "", focus: true });
        this.done();
      } catch (e) {
        this.msg = String(e?.message ?? e);
        cx.notify();
      }
    });
  }

  createCategory(cx) {
    const c = slug(this.catIn.value());
    if (!c) { this.msg = "Type a name"; cx.notify(); return; }
    if (this.cats.includes(c)) { this.msg = `${pretty(c)} already exists`; cx.notify(); return; }
    cx.spawn(async (cx) => {
      try {
        const r = await exec("bash", ["-c", 'mkdir -p -- "$HOME/Spaces/$1"', "_", c], { timeout: 5000 });
        if (r.code !== 0) throw new Error((r.stderr || "could not create").trim());
        this.catIn.set_value("");
        this.opened.add(c);
        localStorage.setItem("opened", JSON.stringify([...this.opened]));
        this.mode = "list";
        this.msg = null;
        this.refresh(cx);
      } catch (e) {
        this.msg = String(e?.message ?? e);
        cx.notify();
      }
    });
  }

  row(item, t, list, ps, showCat) {
    const s = this.spaceFor(item, list, ps);
    const on = s?.active;
    const status = s?.status;
    const mark = !s
      ? div().id(`open-${item.cat}-${item.name}`).flex_none().p(2).rounded(4).text_color(t.dim)
          .hover((st) => st.bg(t.raised).text_color(t.accent))
          .tooltip(`Open ${item.name} as a space`)
          .on_click((_e, cx) => { cx.stop_propagation(); this.open(item); })
          .child(svg("mods/workspace-chrome/folder-plus.svg").size(13))
      : status === "working"
        ? svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().m(3).text_color(t.working).spin(900)
        : div().size(7).m(5).flex_none().rounded(7)
            .when(status === "blocked" || status === "done", (el) => el.bg(t[status]))
            .when(status !== "blocked" && status !== "done", (el) => el.bg(t.accent));
    return h_flex().id(`p-${item.cat}-${item.name}`).h(26).flex_none().pl(showCat ? 10 : 22).pr(6).gap(6).items_center().rounded(6)
      .text_size(12.5).cursor_pointer()
      .when(Boolean(on), (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((st) => st.bg(t.hover)))
      .tooltip(s ? `${item.path}  ·  open: click to go there` : `${item.path}  ·  click to open as a space`)
      .on_click(() => this.go(item))
      .on_mouse_down("right", () => openOverlay({
        mod: "project-folders", kind: "popup", width: 240, height: 40 + 28 * (this.cats.length + 1),
        props: { move: item, cats: this.cats },
      }))
      .child(div().flex_1().min_w(0).truncate().text_color(s ? t.foreground : t.muted).when(Boolean(on), (el) => el.font_semibold()).child(item.name))
      .when(showCat, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(item.cat === UNSORTED ? item.cat : pretty(item.cat))))
      .child(mark);
  }

  button(t, id, icon, label, onClick, primary) {
    return h_flex().id(id).h(26).flex_none().px(8).gap(6).items_center().rounded(6).cursor_pointer()
      .text_size(12).text_color(primary ? t.foreground : t.dim)
      .when(Boolean(primary), (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => onClick(cx))
      .when(Boolean(icon), (el) => el.child(svg(`mods/workspace-chrome/${icon}.svg`).size(12).flex_none()))
      .child(label);
  }

  field(t, id, state) {
    return h_flex().id(id).h(30).flex_none().px(8).gap(6).items_center().rounded(7).border_1().border_color(t.border).bg(t.background)
      .child(Input.new(state).flex_1().h_full().text_size(12.5).text_color(t.foreground));
  }

  // The "New project" form: name, category chips, Create.
  renderNewProject(t) {
    const cats = [...this.cats, UNSORTED];
    if (this.newCat == null) this.newCat = this.cats[0] ?? UNSORTED;
    return v_flex().id("pf-new").flex_1().min_h(0).px(8).pt(4).gap(8)
      .child(div().text_size(11).text_color(t.dim).child("NEW PROJECT  ·  ~/Projects/<name>, git, opens as a space"))
      .child(this.field(t, "pf-name", this.nameIn))
      .child(div().text_size(11).text_color(t.dim).child("Category"))
      .child(h_flex().id("pf-chips").flex_wrap().gap(4).children(cats.map((c) =>
        div().id(`chip-${c}`).h(24).px(8).flex().items_center().rounded(12).cursor_pointer().text_size(11.5)
          .border_1().border_color(this.newCat === c ? t.accent : t.border)
          .text_color(this.newCat === c ? t.foreground : t.muted)
          .when(this.newCat === c, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.newCat = c; cx.notify(); })
          .child(c === UNSORTED ? "None" : pretty(c)))))
      .when(Boolean(this.msg), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(this.msg)))
      .child(h_flex().gap(6).pt(2)
        .child(this.button(t, "pf-create", "plus", "Create and open", (cx) => this.createProject(cx), true))
        .child(this.button(t, "pf-cancel", null, "Cancel", (cx) => { this.mode = "list"; this.msg = null; cx.notify(); })));
  }

  renderNewCategory(t) {
    return v_flex().id("pf-newcat").flex_1().min_h(0).px(8).pt(4).gap(8)
      .child(div().text_size(11).text_color(t.dim).child("NEW CATEGORY  ·  a folder in ~/Spaces"))
      .child(this.field(t, "pf-catname", this.catIn))
      .when(Boolean(this.msg), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(this.msg)))
      .child(h_flex().gap(6).pt(2)
        .child(this.button(t, "pf-catcreate", "plus", "Create", (cx) => this.createCategory(cx), true))
        .child(this.button(t, "pf-catcancel", null, "Cancel", (cx) => { this.mode = "list"; this.msg = null; cx.notify(); })));
  }

  render(cx) {
    const t = theme();
    const p = props();
    if (p?.move) return this.renderMove(p, t);
    const list = spaces();
    const ps = panes();
    const cats = [...this.cats, ...(this.items.some((i) => i.cat === UNSORTED) ? [UNSORTED] : [])];
    const openCount = this.items.filter((i) => this.spaceFor(i, list, ps)).length;
    const head = h_flex().id("pf-head").h(30).flex_none().px(8).gap(6).items_center().text_size(11).text_color(t.dim)
      .child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none())
      .child(div().font_semibold().child("PROJECTS"))
      .child(div().child(`${openCount}/${this.items.length} open`))
      .child(div().flex_1())
      .child(div().id("pf-refresh").px(4).rounded(4).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Rescan ~/Projects and ~/Spaces").on_click((_e, cx) => this.refresh(cx)).child("↻"));

    let body;
    if (this.picker && this.mode === "project") body = this.renderNewProject(t);
    else if (this.picker && this.mode === "category") body = this.renderNewCategory(t);
    else {
      const q = this.picker ? this.query.trim() : "";
      const rows = q
        ? (() => { const m = this.matches(); return m.length ? m.map((i) => this.row(i, t, list, ps, true))
            : [div().px(10).py(8).text_size(12).text_color(t.dim).child(`No project matches "${q}"`)]; })()
        : cats.flatMap((c) => {
            const mine = this.items.filter((i) => i.cat === c).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
            const folded = this.isFolded(c);
            const live = mine.filter((i) => this.spaceFor(i, list, ps)).length;
            const ch = h_flex().id(`cat-${c}`).h(26).flex_none().mt(4).px(8).gap(6).items_center().rounded(6)
              .text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.fold(c, cx))
              .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none())
              .child(div().flex_none().font_semibold().child((c === UNSORTED ? c : pretty(c)).toUpperCase()))
              .child(div().flex_none().child(live ? `${live}/${mine.length}` : String(mine.length)));
            return [ch, ...(folded ? [] : mine.map((i) => this.row(i, t, list, ps, false)))];
          });
      body = v_flex().id("pf-list").flex_1().min_h(0).overflow_y_scrollbar().children(rows);
    }

    return v_flex().id("pf-root").size_full().bg(this.picker ? t.popover : t.chrome).px(6).pb(6)
      .child(head)
      .when(this.picker && this.mode === "list", (el) => el.child(h_flex().id("pf-search").h(30).flex_none().mx(2).mb(4).px(8).gap(6).items_center().rounded(7)
        .border_1().border_color(this.query.trim() ? t.accent : t.border).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
        .child(Input.new(this.search).flex_1().h_full().text_size(12.5).text_color(t.foreground))))
      .when(Boolean(this.error), (el) => el.child(div().px(8).text_size(11).text_color(t.blocked).child(this.error)))
      .child(body)
      .when(this.picker && this.mode === "list", (el) => el.child(h_flex().id("pf-foot").flex_none().pt(6).gap(4).border_t(1).border_color(t.border)
        .child(this.button(t, "pf-newproj", "folder-plus", "New project", (cx) => {
          this.mode = "project"; this.msg = null;
          const q = this.query.trim();
          if (q && NAME_OK.test(q)) this.nameIn.set_value(q);
          cx.notify(); this.nameIn.focus();
        }, true))
        .child(this.button(t, "pf-newcat", "plus", "New category", (cx) => { this.mode = "category"; this.msg = null; cx.notify(); this.catIn.focus(); }))));
  }

  // Popup: move one project to another category (re-links it under ~/Spaces).
  renderMove(p, t) {
    const item = p.move;
    const targets = [...(p.cats ?? []), UNSORTED].filter((c) => c !== item.cat);
    const go = (c) => async (_e, cx) => {
      // Paths go in as arguments ($1..$3), never into the script text: a folder name with
      // a quote or $( ) cannot break out. An empty $1/$3 skips that step.
      const link = item.cat !== UNSORTED ? `${home()}/Spaces/${item.cat}/${item.name}` : "";
      const dest = c !== UNSORTED ? `${home()}/Spaces/${c}/${item.name}` : "";
      await exec("bash", ["-c",
        'set -e; if [ -n "$1" ] && [ -L "$1" ]; then rm -- "$1"; fi; if [ -n "$3" ]; then ln -s -- "$2" "$3"; fi',
        "_", link, item.path, dest]);
      closeOverlay(p.overlay);
    };
    return v_flex().id("pf-move").size_full().p(6).gap(2).bg(t.popover).text_size(12.5)
      .child(div().px(8).h(26).flex_none().text_size(11).text_color(t.dim).child(`Move ${item.name} to`))
      .children(targets.map((c) => h_flex().id(`mv-${c}`).h(26).flex_none().px(8).items_center().rounded(6)
        .cursor_pointer().text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_click(go(c)).child(c === UNSORTED ? c : pretty(c))));
  }
}
