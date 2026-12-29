#!/usr/bin/env python3
"""Scan Claude Code transcripts for published Artifacts.

usage: python3 -I scan.py --root <~/.claude/projects> --cache <index.json> [--budget-mb N]

Prints a JSON array on stdout:
  [{url, title, description, file, exists, cwd, sessionId, firstAt, lastAt, versions}]
and one stats line on stderr (files, rescanned, bytes read, ms, skipped).

Incremental: a transcript is keyed by path + size + mtime. Unchanged: not read. Grown (append-only
JSONL): read from the saved byte offset. Smaller or rewritten: read again from the start.
Only lines that mention the Artifact tool or a pending result are parsed.
"""
import hashlib, json, os, re, shutil, subprocess, sys, tempfile, time
from urllib.parse import quote

URL_RE = re.compile(r'https://claude\.ai/(?:code/)?artifact/[A-Za-z0-9_-]+')
TITLE_RE = re.compile(r'<title[^>]*>(.*?)</title>', re.I | re.S)
CACHE_VERSION = 2


def text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(c.get("text", "") for c in content if isinstance(c, dict) and isinstance(c.get("text"), str))
    return ""


def scan_file(path, start, pending):
    """Read path from byte offset start. Returns (events, new_offset, pending)."""
    events = []
    with open(path, "rb") as fh:
        fh.seek(start)
        offset = start
        for raw in fh:
            if not raw.endswith(b"\n"):
                break  # a half-written last line: read it next time
            offset += len(raw)
            has_use = b'"name":"Artifact"' in raw or b'"name": "Artifact"' in raw
            has_res = pending and b"tool_result" in raw
            if not has_use and not has_res:
                continue
            try:
                e = json.loads(raw)
            except ValueError:
                continue
            content = (e.get("message") or {}).get("content")
            if not isinstance(content, list):
                continue
            for it in content:
                if not isinstance(it, dict):
                    continue
                if it.get("type") == "tool_use" and it.get("name") == "Artifact":
                    inp = it.get("input") or {}
                    act = inp.get("action")
                    # A page published from a file, or a doc/deck created from an Artifact type (type_url: no local file).
                    if (act in (None, "publish")) and (isinstance(inp.get("file_path"), str) or isinstance(inp.get("type_url"), str)):
                        pending[it["id"]] = {
                            "file": inp.get("file_path"), "title": inp.get("title"), "description": inp.get("description"),
                            "inUrl": inp.get("url"), "cwd": e.get("cwd"), "sessionId": e.get("sessionId"),
                            "at": e.get("timestamp"),
                        }
                elif it.get("type") == "tool_result" and it.get("tool_use_id") in pending:
                    p = pending.pop(it["tool_use_id"])
                    if it.get("is_error"):
                        continue
                    m = URL_RE.search(text_of(it.get("content")))
                    url = m.group(0) if m else None
                    if not url and isinstance(p["inUrl"], str) and URL_RE.fullmatch(p["inUrl"]):
                        url = p["inUrl"]
                    if url:
                        p["url"] = url
                        p["at"] = e.get("timestamp") or p["at"]
                        events.append(p)
    return events, offset, pending


def local_title(path):
    """(exists, <title> of the HTML file's first 8 KB or None)."""
    try:
        with open(path, "rb") as fh:
            head = fh.read(8192).decode("utf-8", "replace")
    except (OSError, TypeError):
        return False, None
    m = TITLE_RE.search(head)
    t = re.sub(r"\s+", " ", m.group(1)).strip() if m else None
    return True, (t or None)


# ---- miniature previews (this setup) ----
# A local page artifact is rendered once by headless Chrome into <thumbs dir>/<key>.png; the key holds the file's
# size and mtime, so an edited page gets a fresh picture. Chrome may only reach the hosts a published artifact may
# load from (its CSP allowlist); everything else resolves to nothing. An artifact with no local file gets no picture.
# Beside it <key>.big.png: the same page at 1600x1000, for the picture the view shows four times as large on hover.
THUMB_HOSTS = ["cdnjs.cloudflare.com", "cdn.jsdelivr.net", "unpkg.com", "cdn.tailwindcss.com", "code.jquery.com",
               "fonts.googleapis.com", "fonts.gstatic.com"]
THUMB_NAME = re.compile(r"^[0-9a-f]{20}(\.big)?\.png$")
BIG_SCALE = "1.25"  # 1280x800 page -> 1600x1000 px: about one picture pixel per screen pixel at four times the miniature


def thumb_key(path):
    st = os.stat(path)
    return hashlib.sha1(("%s:%d:%d" % (path, st.st_size, int(st.st_mtime))).encode()).hexdigest()[:20] + ".png"


def make_thumb(path, out, scale="0.25"):
    """Render the page at 1280x800 and save it scaled (0.25 gives 640x400). True when the picture was written."""
    chrome = next((c for c in map(shutil.which, ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser")) if c), None)
    if not chrome:
        return False
    with tempfile.TemporaryDirectory(prefix="arp-thumb-") as tmp:
        try:
            with open(path, "rb") as fh:
                body = fh.read(16 * 1024 * 1024).decode("utf-8", "replace")
        except OSError:
            return False
        page = body
        if not re.match(r"\s*<(!doctype|html)", body, re.I):  # a fragment, as artifacts are written: add the skeleton
            base = "file://" + quote(os.path.dirname(os.path.abspath(path))) + "/"
            page = ('<!doctype html><html><head><meta charset="utf-8"><base href="%s">'
                    '<style>:root{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%%}</style>'
                    '</head><body>%s</body></html>') % (base, body)
        src = os.path.join(tmp, "page.html")
        with open(src, "w", encoding="utf-8") as fh:
            fh.write(page)
        shot = os.path.join(tmp, "shot.png")
        rules = "MAP * ~NOTFOUND, " + ", ".join("EXCLUDE " + h for h in THUMB_HOSTS)
        cmd = [chrome, "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars",
               "--disable-extensions", "--user-data-dir=" + os.path.join(tmp, "profile"), "--window-size=1280,800",
               "--force-device-scale-factor=" + scale, "--virtual-time-budget=4000", "--host-resolver-rules=" + rules,
               "--screenshot=" + shot, "file://" + quote(src)]
        try:
            subprocess.run(cmd, timeout=40, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError):
            return False
        if not os.path.isfile(shot) or os.path.getsize(shot) < 200:
            return False
        os.makedirs(os.path.dirname(out), exist_ok=True)
        shutil.move(shot, out)
    return True


def session_title(path):
    """The session's newest ai-title (Claude Code writes one per turn), read from the transcript's last 4 MB."""
    try:
        with open(path, "rb") as fh:
            fh.seek(0, 2)
            size = fh.tell()
            fh.seek(max(0, size - 4 * 1024 * 1024))
            tail = fh.read()
    except OSError:
        return ""
    i = tail.rfind(b'"type":"ai-title"')
    if i < 0:
        return ""
    a, b = tail.rfind(b"\n", 0, i) + 1, tail.find(b"\n", i)
    try:
        return str(json.loads(tail[a:b if b > 0 else len(tail)]).get("aiTitle") or "")
    except ValueError:
        return ""


def main(argv):
    args = {"--root": None, "--cache": None, "--budget-mb": "400", "--thumbs": None, "--thumbs-rel": "", "--thumb-max": "1"}
    i = 0
    while i < len(argv) - 1:
        if argv[i] in args:
            args[argv[i]] = argv[i + 1]
            i += 2
        else:
            i += 1
    root, cache_path = args["--root"], args["--cache"]
    budget = int(float(args["--budget-mb"]) * 1024 * 1024)
    t0 = time.time()
    cache = {"v": CACHE_VERSION, "files": {}}
    if cache_path:
        try:
            with open(cache_path, "r", encoding="utf-8") as fh:
                c = json.load(fh)
            if c.get("v") == CACHE_VERSION:
                cache = c
        except (OSError, ValueError):
            pass
    files = {}
    if root and os.path.isdir(root):
        for dp, dn, fn in os.walk(root):
            for n in fn:
                if n.endswith(".jsonl"):
                    p = os.path.join(dp, n)
                    try:
                        st = os.stat(p)
                    except OSError:
                        continue
                    files[p] = (st.st_size, int(st.st_mtime * 1000))
    stats = {"files": len(files), "rescanned": 0, "bytes": 0, "skipped": 0}
    old = cache.get("files", {})
    new = {}
    # newest first, so a spent budget leaves the oldest transcripts for the next run
    for p, (size, mtime) in sorted(files.items(), key=lambda kv: -kv[1][1]):
        ent = old.get(p)
        if ent and ent["size"] == size and ent["mtime"] == mtime:
            new[p] = ent
            continue
        if ent and size >= ent.get("offset", 0) and ent["size"] <= size:
            start, events, pending = ent.get("offset", 0), list(ent["events"]), dict(ent.get("pending", {}))
        else:
            start, events, pending = 0, [], {}
        cost = max(0, size - start)
        if stats["bytes"] + cost > budget:
            stats["skipped"] += 1
            if ent:
                new[p] = ent
            continue
        try:
            got, offset, pending = scan_file(p, start, pending)
        except OSError:
            continue
        stats["rescanned"] += 1
        stats["bytes"] += cost
        new[p] = {"size": size, "mtime": mtime, "offset": offset, "events": events + got, "pending": pending}
    cache = {"v": CACHE_VERSION, "files": new}
    if cache_path:
        try:
            os.makedirs(os.path.dirname(cache_path), exist_ok=True)
            tmp = cache_path + ".%d.tmp" % os.getpid()
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(cache, fh)
            os.replace(tmp, cache_path)
        except OSError:
            pass
    # merge by URL: newest wins, count versions
    by_url = {}
    for p, ent in new.items():
        for ev in ent["events"]:
            by_url.setdefault(ev["url"], []).append(dict(ev, src=p))
    out = []
    tdir, trel, made, keep, titles = args["--thumbs"], args["--thumbs-rel"].rstrip("/"), 0, set(), {}
    for url, evs in by_url.items():
        evs.sort(key=lambda e: e.get("at") or "")
        last, first = evs[-1], evs[0]
        exists, ltitle = local_title(last["file"])
        base = os.path.basename(last["file"] or "")
        title = ltitle or (last.get("title") or "").strip() or os.path.splitext(base)[0] or "Untitled artifact"
        out.append({
            "url": url, "title": title, "description": (last.get("description") or "").strip(),
            "file": last["file"], "exists": exists, "cwd": last.get("cwd") or "",
            "sessionId": last.get("sessionId") or "", "firstAt": first.get("at") or "",
            "lastAt": last.get("at") or "", "versions": len(evs), "thumb": "", "big": "", "sessionTitle": "",
        })
        a = out[-1]
        # the session's name: its own transcript's, or (a sub-agent's file) the parent session's beside the project
        sid = a["sessionId"]
        if sid and sid not in titles:
            own = next((q for q in files if os.path.basename(q) == sid + ".jsonl"), last.get("src"))
            titles[sid] = session_title(own) if own else ""
        a["sessionTitle"] = titles.get(sid, "")
        if tdir and exists and str(last["file"]).lower().endswith((".html", ".htm")):
            try:
                name = thumb_key(last["file"])
            except OSError:
                name = None
            if name:
                keep.add(name)
                full = os.path.join(tdir, name)
                if not os.path.isfile(full) and made < int(args["--thumb-max"]):
                    made += 1
                    make_thumb(last["file"], full)
                if os.path.isfile(full):
                    a["thumb"] = (trel + "/" if trel else "") + name
                    # the large picture: made after the miniature, one render per scan like it
                    bname = name[:-4] + ".big.png"
                    keep.add(bname)
                    bfull = os.path.join(tdir, bname)
                    if not os.path.isfile(bfull) and made < int(args["--thumb-max"]):
                        made += 1
                        make_thumb(last["file"], bfull, BIG_SCALE)
                    if os.path.isfile(bfull):
                        a["big"] = (trel + "/" if trel else "") + bname
    if tdir and os.path.isdir(tdir):  # pictures of pages that changed or went away
        for n in os.listdir(tdir):
            if THUMB_NAME.match(n) and n not in keep:
                try:
                    os.remove(os.path.join(tdir, n))
                except OSError:
                    pass
    out.sort(key=lambda a: a["lastAt"], reverse=True)
    sys.stderr.write(json.dumps(dict(stats, ms=int((time.time() - t0) * 1000), artifacts=len(out))) + "\n")
    sys.stdout.write(json.dumps(out))


if __name__ == "__main__":
    main(sys.argv[1:])
