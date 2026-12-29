#!/usr/bin/env python3
"""Plan miniatures for the Plan tab (this setup).

Reads the review server's storage folder from disk (the server may be down), draws one still 480x640 PNG per plan
with headless Chrome and writes <out>/index.json for the UI. Standard library only; run it as `python3 -I thumbs.py`.

  thumbs.py --store <dir> --out <dir> --out-rel <text> [--registry <file>] [--max <n>] [--bg <c>] [--fg <c>]
            [--muted <c>] [--border <c>] [--raised <c>] [--accent <c>] [--chrome <path>]

The last stdout line is always {"plans": N, "made": M, "pending": P, "busy": false}; a run that finds another run
holding <out>/.lock prints {"busy": true} and changes nothing.
"""
import argparse
import datetime
import fcntl
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import quote

GEN_REV = "1"  # bump = every picture is drawn again
W, H = 480, 640
SRC_CHARS = 6000
COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$")
SLUG_RE = re.compile(r"^[A-Za-z0-9._-]+$")
THUMB_RE = re.compile(r"^[0-9a-f]{24}\.png$")
IMG_URL_RE = re.compile(r"^(?:https?://(?:127\.0\.0\.1|localhost):\d+)?/?api/images/([A-Za-z0-9._-]+)$")
DEFAULTS = {"bg": "#16161a", "fg": "#e8e8ea", "muted": "#a0a0a8", "border": "#2e2e36", "raised": "#202026",
            "accent": "#7aa2f7"}
CHROMES = ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser")


# ---------------------------------------------------------------- reading the store

def read_json(path):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def read_text(path, limit=200000):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            return fh.read(limit)
    except OSError:
        return None


def first_heading(md):
    for line in (md or "").splitlines():
        m = re.match(r"^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$", line)
        if m:
            return m.group(1).strip()
    return ""


def load_registry(path):
    out = {}
    data = read_json(path) if path else None
    if isinstance(data, dict) and isinstance(data.get("plans"), list):
        for p in data["plans"]:
            if isinstance(p, dict) and isinstance(p.get("key"), str):
                out[p["key"]] = p
    return out


def version_dir_numbers(pdir):
    nums = set()
    try:
        names = os.listdir(os.path.join(pdir, "versions"))
    except OSError:
        return []
    for n in names:
        m = re.match(r"^(\d{4})(?:\.json|\.md)?$", n)
        if m:
            nums.add(int(m.group(1)))
    return sorted(nums)


def root_page(pdir, version):
    """(root markdown or None, manifest root title, whether the version text exists)."""
    base = os.path.join(pdir, "versions", "%04d" % version)
    if os.path.isdir(base):
        man = read_json(os.path.join(base, "manifest.json"))
        if not isinstance(man, dict):
            return None, "", False
        slug = man.get("root") if isinstance(man.get("root"), str) else "root"
        if not SLUG_RE.match(slug) or slug in (".", ".."):
            return None, "", False
        title = ""
        for d in man.get("docs") or []:
            if isinstance(d, dict) and d.get("slug") == slug and isinstance(d.get("title"), str):
                title = d["title"].strip()
        return read_text(os.path.join(base, slug + ".md")), title, True
    text = read_text(base + ".md")
    return text, "", text is not None


def load_plans(store, registry):
    plans = []
    root = os.path.join(store, "projects")
    try:
        keys = sorted(os.listdir(root))
    except OSError:
        return plans
    for key in keys:
        try:
            pdir = os.path.join(root, key)
            meta = read_json(os.path.join(pdir, "meta.json"))
            if not isinstance(meta, dict):
                continue
            nums = version_dir_numbers(pdir)
            cur = meta.get("currentVersion")
            version = cur if isinstance(cur, int) and not isinstance(cur, bool) and cur > 0 else (nums[-1] if nums else 0)
            page, mtitle, ok = root_page(pdir, version) if version else (None, "", False)
            reg = registry.get(key)
            plan = meta.get("plan") if isinstance(meta.get("plan"), dict) else {}
            cands = [reg.get("title") if reg else None, plan.get("title"), mtitle, first_heading(page), meta.get("name"), key]
            title = next((c.strip() for c in cands if isinstance(c, str) and c.strip()), key)
            kind = "agent"
            if reg:
                kind = {"space": "space", "all": "general"}.get(reg.get("scope"), "agent")
            upd = meta.get("updatedAt") if isinstance(meta.get("updatedAt"), str) else ""
            lh = meta.get("latestHash") if isinstance(meta.get("latestHash"), str) else ""
            sig = "\0".join([key, str(version), lh or upd, GEN_REV])
            plans.append({
                "key": key, "title": title, "name": meta.get("name") if isinstance(meta.get("name"), str) else "",
                "cwd": meta.get("cwd") if isinstance(meta.get("cwd"), str) else "", "kind": kind, "version": version,
                "updatedAt": upd, "_page": page if ok else None,
                "_file": hashlib.sha256(sig.encode("utf-8")).hexdigest()[:24] + ".png",
            })
        except Exception:  # one bad plan never stops the others
            continue
    plans.sort(key=lambda p: p["updatedAt"], reverse=True)
    return plans


# ---------------------------------------------------------------- markdown to html

def make_image(url, cap, store):
    esc = html.escape(cap)
    m = IMG_URL_RE.match(url.strip())
    src = None
    if m and m.group(1) not in (".", ".."):
        f = os.path.join(os.path.abspath(store), "images", m.group(1))
        if os.path.isfile(f):
            src = "file://" + quote(f)
    cap_html = '<div class="cap">%s</div>' % esc if cap.strip() else ""
    if not src:
        return cap_html
    return '<figure><div class="card"><img src="%s" alt=""></div>%s</figure>' % (html.escape(src, quote=True), cap_html)


def inline(text):
    codes = []

    def keep(m):
        codes.append("<code>%s</code>" % html.escape(m.group(1)))
        return "\0%d\0" % (len(codes) - 1)

    text = re.sub(r"`([^`]+)`", keep, text)
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[\[([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = html.escape(text, quote=False)
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<i>\1</i>", text)
    text = re.sub(r"(?<![\w_])_(?!\s)(.+?)(?<!\s)_(?![\w_])", r"<i>\1</i>", text)
    return re.sub("\0(\\d+)\0", lambda m: codes[int(m.group(1))], text)


def split_row(line):
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|") and not s.endswith("\\|"):
        s = s[:-1]
    return [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", s)]


def md_to_html(md, store):
    md = re.sub(r"<!--.*?(?:-->|$)", "", md[:SRC_CHARS].replace("\0", ""), flags=re.S)
    lines = md.splitlines()
    out = []
    i, n = 0, len(lines)
    para = []

    def flush():
        if para:
            out.append("<p>%s</p>" % inline(" ".join(s.strip() for s in para)))
            del para[:]

    while i < n:
        line = lines[i]
        s = line.strip()
        if not s:
            flush()
            i += 1
            continue
        if s.startswith("```") or s.startswith("~~~"):
            flush()
            fence = s[:3]
            i += 1
            buf = []
            while i < n and not lines[i].strip().startswith(fence):
                buf.append(lines[i])
                i += 1
            i += 1
            out.append("<pre>%s</pre>" % html.escape("\n".join(buf)))
            continue
        m = re.match(r"^(#{1,6})\s+(.*?)\s*#*\s*$", s)
        if m:
            flush()
            lv = min(len(m.group(1)), 4)
            out.append("<h%d>%s</h%d>" % (lv, inline(m.group(2)), lv))
            i += 1
            continue
        if re.match(r"^(-{3,}|\*{3,}|_{3,})$", s):
            flush()
            out.append("<hr>")
            i += 1
            continue
        m = re.match(r"^!\[([^\]]*)\]\(([^)\s]*)(?:\s+\"[^\"]*\")?\)$", s)
        if m:
            flush()
            out.append(make_image(m.group(2), m.group(1), store))
            i += 1
            continue
        if s.startswith("|") and i + 1 < n and re.match(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$", lines[i + 1]):
            flush()
            head = split_row(s)
            i += 2
            rows = []
            while i < n and lines[i].strip().startswith("|"):
                rows.append(split_row(lines[i]))
                i += 1
            t = "<table><thead><tr>%s</tr></thead><tbody>" % "".join("<th>%s</th>" % inline(c) for c in head)
            for r in rows:
                t += "<tr>%s</tr>" % "".join("<td>%s</td>" % inline(c) for c in r)
            out.append(t + "</tbody></table>")
            continue
        if s.startswith(">"):
            flush()
            buf = []
            while i < n and lines[i].strip().startswith(">"):
                buf.append(lines[i].strip().lstrip(">").strip())
                i += 1
            out.append("<blockquote>%s</blockquote>" % inline(" ".join(buf)))
            continue
        m = re.match(r"^([-*+]|\d+[.)])\s+(.*)$", s)
        if m:
            flush()
            tag = "ol" if m.group(1)[0].isdigit() else "ul"
            items = []
            while i < n:
                mm = re.match(r"^\s*([-*+]|\d+[.)])\s+(.*)$", lines[i])
                if mm:
                    items.append(mm.group(2))
                    i += 1
                elif lines[i].strip() and lines[i].startswith("  ") and items:
                    items[-1] += " " + lines[i].strip()
                    i += 1
                else:
                    break
            out.append("<%s>%s</%s>" % (tag, "".join("<li>%s</li>" % inline(t) for t in items), tag))
            continue
        para.append(line)
        i += 1
    flush()
    return "\n".join(out)


def build_page(plan, colors, store):
    body = md_to_html(plan["_page"], store) if plan.get("_page") else ""
    if not body.lstrip().startswith("<h1"):
        body = "<h1>%s</h1>\n%s" % (html.escape(plan["title"]), body)
    css = """
html,body{margin:0;width:%(w)dpx;height:%(h)dpx;overflow:hidden}
body{background:%(bg)s;color:%(fg)s;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
 padding:26px 28px;box-sizing:border-box;overflow-wrap:anywhere}
h1{font-size:25px;font-weight:650;line-height:1.2;margin:0 0 14px;padding-bottom:9px;border-bottom:2px solid %(accent)s}
h2{font-size:16.5px;line-height:1.3;margin:18px 0 6px}
h3,h4{font-size:14px;line-height:1.3;margin:14px 0 5px}
p,li,blockquote{font-size:12.5px;line-height:1.5;color:%(fg)s;opacity:.85;margin:0 0 8px}
ul,ol{margin:0 0 8px;padding-left:20px}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em;background:%(raised)s;padding:0 3px;border-radius:3px}
pre{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:10.5px;line-height:1.4;background:%(raised)s;padding:8px 10px;
 border-radius:5px;margin:0 0 10px;white-space:pre-wrap;overflow:hidden}
table{border-collapse:collapse;width:100%%;table-layout:fixed;font-size:11px;line-height:1.35;margin:4px 0 12px}
th,td{border:1px solid %(border)s;padding:3px 5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
th{background:%(raised)s}
blockquote{border-left:3px solid %(border)s;padding-left:10px;margin:0 0 8px;color:%(muted)s}
hr{border:0;border-top:1px solid %(border)s;margin:12px 0}
figure{margin:6px 0 12px}
.card{background:#fff;border-radius:6px;padding:6px;overflow:hidden}
.card img{display:block;max-width:100%%;height:auto;margin:0 auto}
.cap{font-size:10.5px;color:%(muted)s;margin-top:4px}
.fade{position:fixed;left:0;right:0;bottom:0;height:70px;background:linear-gradient(to bottom,transparent,%(bg)s)}
""" % dict(colors, w=W, h=H)
    return ('<!doctype html><html><head><meta charset="utf-8">'
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file:; style-src \'unsafe-inline\'">'
            '<style>%s</style></head><body>%s<div class="fade"></div></body></html>') % (css, body)


# ---------------------------------------------------------------- drawing

def png_size(path):
    try:
        with open(path, "rb") as fh:
            head = fh.read(24)
    except OSError:
        return None
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def draw(chrome, plan, colors, store, dest_dir, final):
    """Draw one plan into dest_dir/final. True when a 480x640 PNG is in place."""
    tmp_png = None
    try:
        with tempfile.TemporaryDirectory(prefix="arp-plan-thumb-", ignore_cleanup_errors=True) as tmp:
            src = os.path.join(tmp, "page.html")
            with open(src, "w", encoding="utf-8") as fh:
                fh.write(build_page(plan, colors, store))
            shot = os.path.join(tmp, "shot.png")
            cmd = [chrome, "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu",
                   "--hide-scrollbars", "--disable-extensions", "--user-data-dir=" + os.path.join(tmp, "profile"),
                   "--window-size=%d,%d" % (W, H), "--force-device-scale-factor=1", "--virtual-time-budget=2000",
                   "--host-resolver-rules=MAP * ~NOTFOUND", "--screenshot=" + shot, "file://" + quote(src)]
            subprocess.run(cmd, timeout=40, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if png_size(shot) != (W, H):
                return False
            fd, tmp_png = tempfile.mkstemp(prefix=".tmp-", suffix=".png", dir=dest_dir)
            os.close(fd)
            shutil.copyfile(shot, tmp_png)
            os.replace(tmp_png, os.path.join(dest_dir, final))
            tmp_png = None
            return True
    except (OSError, subprocess.SubprocessError):
        return False
    finally:
        if tmp_png:
            try:
                os.unlink(tmp_png)
            except OSError:
                pass


def write_index(out, entries):
    path = os.path.join(out, "index.json")
    old = read_json(path)
    if isinstance(old, dict) and old.get("v") == 1 and old.get("plans") == entries:
        return
    doc = {"v": 1, "madeAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "plans": entries}
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", suffix=".json", dir=out)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(doc, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, path)
    except OSError:
        try:
            os.unlink(tmp)
        except OSError:
            pass


def main():
    ap = argparse.ArgumentParser(prog="thumbs.py")
    ap.add_argument("--store", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--out-rel", required=True)
    ap.add_argument("--registry")
    ap.add_argument("--max", type=int, default=3)
    ap.add_argument("--chrome")
    for k in DEFAULTS:
        ap.add_argument("--" + k)
    a = ap.parse_args()
    if a.max < 0:
        ap.error("--max must not be negative")
    colors = {k: (getattr(a, k) if getattr(a, k) and COLOR_RE.match(getattr(a, k)) else d) for k, d in DEFAULTS.items()}
    try:
        os.makedirs(a.out, exist_ok=True)
        # read-only: closing a file opened for writing looks like a change to whoever watches the folder
        lock = os.open(os.path.join(a.out, ".lock"), os.O_RDONLY | os.O_CREAT, 0o644)
    except OSError as e:
        print("cannot use --out: %s" % e, file=sys.stderr)
        return 2
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print(json.dumps({"busy": True}))
        return 0

    for name in os.listdir(a.out):  # left by a run that died: this run holds the lock, so none is in use
        if re.match(r"^\.tmp-.*\.(png|json)$", name):
            try:
                os.unlink(os.path.join(a.out, name))
            except OSError:
                pass
    plans = load_plans(a.store, load_registry(a.registry))
    chrome = a.chrome or next((c for c in map(shutil.which, CHROMES) if c), None)
    made = tried = 0  # --max caps the tries: a Chrome that hangs costs 40 s for each plan
    rel = a.out_rel.rstrip("/")
    entries = []
    for p in plans:
        have = os.path.isfile(os.path.join(a.out, p["_file"])) and png_size(os.path.join(a.out, p["_file"])) == (W, H)
        if not have and chrome and tried < a.max and p["_page"] is not None:  # no readable root page: listed, not drawn
            tried += 1
            try:
                if draw(chrome, p, colors, a.store, a.out, p["_file"]):
                    made += 1
                    have = True
            except Exception:
                have = False
        entries.append({"key": p["key"], "title": p["title"], "name": p["name"], "cwd": p["cwd"], "kind": p["kind"],
                        "version": p["version"], "updatedAt": p["updatedAt"],
                        "thumb": "%s/%s" % (rel, p["_file"]) if have else "", "w": W if have else 0, "h": H if have else 0})
    write_index(a.out, entries)
    keep = {os.path.basename(e["thumb"]) for e in entries if e["thumb"]}
    try:
        for name in os.listdir(a.out):
            if THUMB_RE.match(name) and name not in keep:
                try:
                    os.unlink(os.path.join(a.out, name))
                except OSError:
                    pass
    except OSError:
        pass
    pending = sum(1 for e in entries if not e["thumb"])
    print(json.dumps({"plans": len(entries), "made": made, "pending": pending, "busy": False}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
