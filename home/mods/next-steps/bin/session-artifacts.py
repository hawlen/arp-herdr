#!/usr/bin/env python3
"""Artifacts each Herdr terminal's Claude session published, for the Next steps / Progress cards.

Reads (never writes) two things under <app home>/data:
  agent-sessions/<terminal>.jsonl   which Claude session a terminal runs (last line wins)
  artifacts/index.json              the artifacts mod's scan of the transcripts (events with url, file, at)
Prints {"<terminal>": [{"url", "title", "at"}, ...]} newest first, at most 3 per terminal.
Usage: session-artifacts.py <app home>
"""
import html
import json
import os
import re
import sys


def last_session(path):
    try:
        lines = [l for l in open(path, encoding="utf-8", errors="replace").read().split("\n") if l.strip()]
    except OSError:
        return None
    for line in reversed(lines):
        try:
            sid = json.loads(line).get("sessionId")
        except (ValueError, AttributeError):
            continue
        if isinstance(sid, str) and sid:
            return sid
    return None


def page_title(path):
    try:
        with open(path, "rb") as f:
            head = f.read(65536).decode("utf-8", "replace")
    except OSError:
        return ""
    m = re.search(r"<title[^>]*>(.*?)</title>", head, re.I | re.S)
    return " ".join(html.unescape(m.group(1)).split()) if m else ""


def main():
    home = sys.argv[1]
    try:
        files = json.load(open(os.path.join(home, "data/artifacts/index.json"), encoding="utf-8")).get("files", {})
    except (OSError, ValueError):
        files = {}
    by_session = {}
    for entry in files.values():
        for e in entry.get("events") or []:
            sid, url = e.get("sessionId"), e.get("url")
            if not sid or not url:
                continue
            cur = by_session.setdefault(sid, {})
            if url not in cur or str(e.get("at", "")) > str(cur[url].get("at", "")):
                cur[url] = e
    out = {}
    folder = os.path.join(home, "data/agent-sessions")
    try:
        names = os.listdir(folder)
    except OSError:
        names = []
    for name in names:
        if not name.endswith(".jsonl"):
            continue
        sid = last_session(os.path.join(folder, name))
        events = sorted((by_session.get(sid) or {}).values(), key=lambda e: str(e.get("at", "")), reverse=True)[:3]
        if not events:
            continue
        rows = []
        for e in events:
            f = e.get("file") or ""
            title = e.get("title") or page_title(f) or os.path.basename(f) or e["url"]
            rows.append({"url": e["url"], "title": title[:120], "at": str(e.get("at", ""))})
        out[name[: -len(".jsonl")]] = rows
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
