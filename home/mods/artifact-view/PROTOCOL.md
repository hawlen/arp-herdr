# artifact-view: how the view and the engine talk

An artifact (a local HTML page an agent published) opens as its own tab inside Herdr. Herdr cannot show a web
page, only pictures, so two parts work together:

- **the engine** (`node/engine.mjs`, Node 22, no dependencies): owns one hidden Chrome over the DevTools
  protocol, shows each artifact in it, writes what the page looks like as JPEG files, and passes input on;
- **the view** (`main.js`, a Herdr mod): draws the newest JPEG, and sends the pointer, the wheel and the keys.

The approach (frames as files drawn with `image()`, a new frame drawn under the old ones, one input event in
flight) was learned from herdr-webtab by Stormxftw (Apache-2.0). This
code is our own and smaller: one page per view, local files only, no agents, no address bar.

## Sizes

Three kinds of pixels are in play; mixing them up is the usual bug.

| Name | What | Example on the owner's screen |
|---|---|---|
| window px | what Herdr's mouse events and `on_size_change` report | pane 995 x 640 |
| script px | what a mod writes in `.w()` / `.h()`; window px divided by Herdr's zoom (`settings().zoom`, 1.4) | 711 x 457 |
| device px | real pixels; window px times the display scale (2.5 here) | 2488 x 1600 |

The page's CSS pixels are **window px** at page zoom 1 (as in Chrome at 100%). The view sends its pane size in
window px; the engine renders at `deviceScaleFactor = display scale * page zoom` with a viewport of
`pane / page zoom` CSS px, so frames are device px and sharp. The view draws a frame at
`w / herdrZoom` x `h / herdrZoom` script px, where `w`, `h` are the frame message's window px.
Pointer positions go to the engine in window px relative to the page area; the engine divides by the page zoom.

## Transport

- The engine listens on `127.0.0.1`, on a port the system picks. It writes
  `<appHome>/data/artifact-view/engine.json` = `{ "port": <n>, "token": "<48 hex>", "pid": <n>, "version": "<v>" }`
  (file mode 0600) once it accepts connections. Beside it, it keeps `engine.lock` (the pid of the engine starting or
  running, so a second engine for the same home leaves) and `chrome.pid` (its Chrome's pid, so a Chrome left by an
  engine that died is ended at the next start).
- Newline-delimited JSON, UTF-8. The first line from the view must be `{"t":"hello","token":"<token>"}`; anything
  else closes the socket. The engine answers `{"t":"hello","version":"…","dpr":2.5}`.
- A hello with `"status": true` (`{"t":"hello","token":"…","status":true}`) is not a view: the engine answers
  `{"t":"hello","version":"…","dpr":2.5,"views":<n>,"chrome":<pid>|null}` and closes the socket. `--status` and
  `--detach` use it.
- One socket = one view. Closing the socket closes that view's page.
- Starting: `node engine.mjs --detach --app-home <dir>` returns at once when an engine for that home answers,
  else starts one in the background and waits until `engine.json` is there and the port answers; it prints one
  JSON line `{"ok":true,"started":true|false,"port":n}` (exit 0) or `{"ok":false,"error":"…"}` (exit 1).
  `--stop` ends it and its Chrome and removes `engine.json`. `--status` prints the status JSON or exits 1.
- With no view connected for 10 minutes the engine closes Chrome and exits by itself.

## View -> engine

| Message | Meaning |
|---|---|
| `{"t":"open","file":"/abs/path/index.html"}` | Show this local file. A file that is only a fragment (does not start with `<!doctype` or `<html`) is wrapped in a document skeleton with a `<base href>` of its folder, as the Artifact list's miniatures do. Only regular files under the person's home folder are opened. |
| `{"t":"resize","w":995,"h":640}` | The page area's size in window px. Sent on every size change; the engine applies it once it has been still for 120 ms. |
| `{"t":"zoom","factor":1.25}` | Page zoom, 0.5 to 3. |
| `{"t":"mouse","type":"mousePressed"\|"mouseReleased"\|"mouseMoved","x":…,"y":…,"button":"left"\|"right"\|"middle"\|"none","buttons":0..7,"clickCount":n,"modifiers":bits}` | Pointer, window px. `buttons`: the buttons held, a bit mask: left 1, right 2, middle 4. `modifiers`: alt 1, ctrl 2, meta 4, shift 8. |
| `{"t":"wheel","x":…,"y":…,"dx":…,"dy":…,"modifiers":bits}` | Scroll; positive `dy` scrolls the page down. |
| `{"t":"key","event":{…}}` | One `Input.dispatchKeyEvent` argument object, built by the view. |
| `{"t":"text","text":"…"}` | Typed or pasted text (`Input.insertText`). |
| `{"t":"copy"}` | Answer with `copied` holding the page's selected text. |
| `{"t":"selectall"}` | Select everything on the page (or in the focused field). |
| `{"t":"pick","id":"3","index":2}` | The person chose an option of the `<select>` the engine reported. |
| `{"t":"dialog","accept":true,"text":"…"}` | Answer to an alert / confirm / prompt. |
| `{"t":"cursor","x":…,"y":…}` | Ask what cursor the page shows there. |
| `{"t":"reload"}` | Load the file again. |

Every value that reaches a script run in the page is coerced to a number first.

## Engine -> view

| Message | Meaning |
|---|---|
| `{"t":"hello","version":"…","dpr":2.5}` | Handshake accepted. |
| `{"t":"status","status":"starting the browser…"}` | A line for the person while nothing can be shown; also errors (`"status":"error: …"`). |
| `{"t":"opened","title":"…"}` | The page is loaded; sent once after every `open` and every `reload`. |
| `{"t":"frame","file":"data/artifact-view/frames/v3-41.jpg","w":995,"h":640,"hq":false}` | Draw this file (path relative to the app home). `w`, `h`: the size to draw it at, window px. `hq: true`: the sharp picture at device px, taken once the page has been still for 280 ms (150 ms right after a press). `hq: false`: a stream picture; this Chrome streams at scale 1 (CSS px), so it is coarse when drawn at `w` x `h`. Coarse pictures are sent only while the page moves (the wheel or a key within the last 600 ms, or changes without a rest for 600 ms, i.e. an animation); a short change on a still page (a click, a hover) gets the sharp picture only. The newest 12 files per view stay on disk. |
| `{"t":"title","title":"…"}` | The page's title changed. |
| `{"t":"loading"}` / `{"t":"loaded"}` | A load began / ended. |
| `{"t":"cursor","cursor":"pointer"\|"text"\|"default"}` | Answer to `cursor`. |
| `{"t":"copied","text":"…","by":"selection"\|"page"}` | `selection`: answer to `copy`. `page`: the page itself copied something (a "Copy choices" button called `navigator.clipboard.writeText` or `document.execCommand("copy")`); the view puts it on the system clipboard. |
| `{"t":"select","id":"3","selected":1,"rect":{"x":…,"y":…,"w":…,"h":…},"options":[{"label":"…","disabled":false,"group":null}]}` | A left press landed on a `<select>`: hidden Chrome draws no menu, so the view draws one at `rect` (window px) and answers with `pick`. |
| `{"t":"dialog","kind":"alert"\|"confirm"\|"prompt"\|"beforeunload","message":"…","value":"…"}` / `{"t":"dialog-closed"}` | The page waits for an answer; the view draws the dialog. |
| `{"t":"ping"}` | Every 10 s, so the view's read never idles out. |

## What the hidden Chrome may reach

Only the page file and what it refers to on disk, plus the script and font hosts a published artifact may
load from (the same list as the miniatures in `mods/artifacts/scan.py`): cdnjs.cloudflare.com,
cdn.jsdelivr.net, unpkg.com, cdn.tailwindcss.com, code.jquery.com, fonts.googleapis.com, fonts.gstatic.com.
Every other host resolves to nothing (`--host-resolver-rules`). It uses its own profile folder under
`<appHome>/data/artifact-view/profile`, never the person's browser profile.

## Two things Chrome does that the engine works around (measured 2026-12-11)

- While `Page.captureScreenshot` runs, Chrome changes the page's emulated scale, and a mouse event dispatched in
  that time reaches the page at its position divided by the device scale (a press at 200,150 arrived at 100,75).
  So input waits for a capture in progress, and a capture never starts while input is queued.
- Every capture makes Chrome send one more stream frame, identical to the one before it. Asking for a sharp
  picture on that frame captured again and again, twice a second, forever. A stream frame equal to the last
  one is ignored.
