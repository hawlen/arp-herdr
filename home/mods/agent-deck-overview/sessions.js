// agent-deck: every Claude Code session on this computer, from the process list, so the ones
// outside Herdr (a Konsole window, a background session) show too. Run with
// hc exec -- sh -c SESSIONS sh; one tab-separated line per session:
// pid  rss(KB)  idle(s, since the terminal last took input)  age(s)  host  tty  ancestor pids  cwd
export const SESSIONS = `
now=$(date +%s)
ps -eo pid=,comm= | awk '$2==".claude-wrapped"||$2=="claude"{print $1}' | while read pid; do
  tty=$(ps -o tty= -p "$pid" | tr -d ' '); [ -z "$tty" ] || [ "$tty" = "?" ] && continue
  rss=$(ps -o rss= -p "$pid" | tr -d ' '); age=$(ps -o etimes= -p "$pid" | tr -d ' ')
  idle=$(( now - $(stat -c %X "/dev/$tty" 2>/dev/null || echo "$now") ))
  host=other; chain=""; p=$(ps -o ppid= -p "$pid" | tr -d ' ')
  while [ -n "$p" ] && [ "$p" -gt 1 ]; do
    chain="$chain$p,"; n=$(ps -o comm= -p "$p")
    case "$n" in herdr*) host=herdr; break;; *konsole*) host=konsole; break;; .claude-wrapped|claude) host=background; break;; *frontdoor*) host=frontdoor; break;; esac
    p=$(ps -o ppid= -p "$p" | tr -d ' ')
  done
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$pid" "$rss" "$idle" "$age" "$host" "$tty" "$chain" "$(readlink "/proc/$pid/cwd")"
done
`;

export function parseSessions(out) {
  return (out ?? "").split("\n").filter(Boolean).map((l) => {
    const [pid, rss, idle, age, host, tty, chain, cwd] = l.split("\t");
    return { pid: Number(pid), mb: Math.round(Number(rss) / 1024), idle: Number(idle) * 1000, age: Number(age) * 1000, host, tty, chain: (chain ?? "").split(",").filter(Boolean).map(Number), cwd: cwd ?? "" };
  }).filter((s) => Number.isInteger(s.pid) && s.pid > 1);
}

export const HOST = { herdr: "Herdr", konsole: "Konsole", background: "background", frontdoor: "front door", other: "other" };
// Idle longer than this reads as "probably unused".
export const STALE_MS = 60 * 60 * 1000;
