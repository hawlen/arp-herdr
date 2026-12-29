// thumbs.py: the real script, run with python3 -I against a fixture store and a fake Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = process.env.THUMBS_PY || path.resolve(HERE, '../../home/mods/plan-review/thumbs.py');
const NAME_RE = /^[0-9a-f]{24}\.png$/;

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const log = process.env.FAKE_LOG, pages = process.env.FAKE_PAGES;
if (log) fs.appendFileSync(log, JSON.stringify(a) + '\\n');
const url = a.find(x => x.startsWith('file://'));
if (url && pages) fs.copyFileSync(decodeURIComponent(url.slice(7)), pages + '/' + (fs.readdirSync(pages).length + 1) + '.html');
if (process.env.FAKE_MODE === 'fail') process.exit(1);
let [w, h] = (a.find(x => x.startsWith('--window-size=')) || '=1,1').split('=')[1].split(',').map(Number);
if (process.env.FAKE_MODE === 'wrong') { w = 100; h = 100; }
const b = Buffer.alloc(40);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
fs.writeFileSync(a.find(x => x.startsWith('--screenshot=')).split('=').slice(1).join('='), b);
`;

function env0() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-gen-'));
  const e = { root, store: path.join(root, 'store'), out: path.join(root, 'out'), log: path.join(root, 'chrome.log'),
    pages: path.join(root, 'pages'), chrome: path.join(root, 'fake-chrome') };
  fs.mkdirSync(e.pages); fs.mkdirSync(path.join(e.store, 'projects'), { recursive: true });
  fs.mkdirSync(path.join(e.store, 'images'));
  fs.writeFileSync(e.chrome, FAKE, { mode: 0o755 });
  return e;
}
const wj = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === 'string' ? o : JSON.stringify(o)); };

// tree: a folder version with manifest; else a single .md version. text is the root page.
function addPlan(e, key, { meta = {}, text = '# Heading of ' + key + '\n\nbody', tree = true, mtitle, version = 1, updatedAt = '2026-12-01T00:00:00.000Z' } = {}) {
  const p = path.join(e.store, 'projects', key);
  wj(path.join(p, 'meta.json'), { key, name: 'name-' + key, cwd: '/x/' + key, createdAt: updatedAt, updatedAt, currentVersion: version, latestHash: 'h' + key + version, ...meta });
  const v = String(version).padStart(4, '0');
  wj(path.join(p, 'versions', v + '.json'), { n: version, kind: tree ? 'tree' : 'single', docCount: 1, hash: 'h' });
  if (tree) {
    wj(path.join(p, 'versions', v, 'manifest.json'), { root: 'root', docs: [{ slug: 'root', ...(mtitle !== undefined ? { title: mtitle } : {}), parent: null }] });
    wj(path.join(p, 'versions', v, 'root.md'), text);
  } else wj(path.join(p, 'versions', v + '.md'), text);
}

function run(e, extra = [], envx = {}) {
  const args = ['-I', SCRIPT, '--store', e.store, '--out', e.out, '--out-rel', 'data/plan-review/thumbs', '--chrome', e.chrome, ...extra];
  const r = spawnSync('python3', args, { encoding: 'utf8', env: { ...process.env, FAKE_LOG: e.log, FAKE_PAGES: e.pages, ...envx } });
  const lines = r.stdout.trim().split('\n');
  return { ...r, last: JSON.parse(lines[lines.length - 1]) };
}
const index = (e) => JSON.parse(fs.readFileSync(path.join(e.out, 'index.json'), 'utf8'));
const calls = (e) => (fs.existsSync(e.log) ? fs.readFileSync(e.log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const pageHtml = (e) => fs.readdirSync(e.pages).sort().map(f => fs.readFileSync(path.join(e.pages, f), 'utf8'));

test('1. index: title precedence, kinds, version, order, thumb files; a broken meta does not stop the others', () => {
  const e = env0();
  addPlan(e, 'a-reg', { meta: { plan: { title: 'meta title' } }, mtitle: 'manifest title', updatedAt: '2026-12-05T00:00:00.000Z' });
  addPlan(e, 'b-meta', { meta: { plan: { title: 'Meta Title B' } }, mtitle: 'manifest title', updatedAt: '2026-12-04T00:00:00.000Z' });
  addPlan(e, 'c-man', { mtitle: 'Manifest Title C', updatedAt: '2026-12-03T00:00:00.000Z' });
  addPlan(e, 'd-head', { text: '\n## First heading D\ntext', updatedAt: '2026-12-02T00:00:00.000Z' });
  addPlan(e, 'e-name', { text: 'no heading at all', updatedAt: '2026-12-01T00:00:00.000Z', version: 3 });
  addPlan(e, 'f-key', { meta: { name: '' }, text: 'nothing', updatedAt: '2026-11-30T00:00:00.000Z' });
  addPlan(e, 'g-space', { updatedAt: '2026-11-29T00:00:00.000Z' });
  wj(path.join(e.store, 'projects', 'h-broken', 'meta.json'), '{not json');
  const reg = path.join(e.root, 'registry.json');
  wj(reg, { plans: [{ key: 'a-reg', scope: 'all', folder: '', title: 'Registry Title', createdAt: 'x' }, { key: 'g-space', scope: 'space', folder: '/s', title: '', createdAt: 'x' }] });
  const r = run(e, ['--registry', reg, '--max', '20']);
  assert.equal(r.status, 0);
  assert.deepEqual(r.last, { plans: 7, made: 7, pending: 0, busy: false });
  const ix = index(e);
  assert.equal(ix.v, 1);
  assert.match(ix.madeAt, /^\d{4}-\d\d-\d\dT[\d:]+Z$/);
  assert.deepEqual(ix.plans.map(p => p.key), ['a-reg', 'b-meta', 'c-man', 'd-head', 'e-name', 'f-key', 'g-space']);
  assert.deepEqual(ix.plans.map(p => p.title), ['Registry Title', 'Meta Title B', 'Manifest Title C', 'First heading D', 'name-e-name', 'f-key', 'Heading of g-space']);
  assert.deepEqual(ix.plans.map(p => p.kind), ['general', 'agent', 'agent', 'agent', 'agent', 'agent', 'space']);
  assert.equal(ix.plans[4].version, 3);
  assert.equal(ix.plans[0].cwd, '/x/a-reg');
  for (const p of ix.plans) {
    assert.match(p.thumb, /^data\/plan-review\/thumbs\/[0-9a-f]{24}\.png$/);
    assert.ok(fs.existsSync(path.join(e.out, path.basename(p.thumb))));
    assert.equal(p.w, 480); assert.equal(p.h, 640);
  }
});

test('2. --max 1 with 3 plans: made 1, pending 2; later runs finish; a further run draws nothing and keeps index.json', () => {
  const e = env0();
  for (const k of ['p1', 'p2', 'p3']) addPlan(e, k, { updatedAt: '2026-12-0' + k[1] + 'T00:00:00.000Z' });
  assert.deepEqual(run(e, ['--max', '1']).last, { plans: 3, made: 1, pending: 2, busy: false });
  assert.equal(calls(e).length, 1);
  assert.deepEqual(run(e, ['--max', '1']).last, { plans: 3, made: 1, pending: 1, busy: false });
  assert.deepEqual(run(e, ['--max', '1']).last, { plans: 3, made: 1, pending: 0, busy: false });
  assert.equal(calls(e).length, 3);
  const f = path.join(e.out, 'index.json');
  const m1 = fs.statSync(f).mtimeMs, txt = fs.readFileSync(f, 'utf8');
  const r = run(e, ['--max', '5']);
  assert.deepEqual(r.last, { plans: 3, made: 0, pending: 0, busy: false });
  assert.equal(calls(e).length, 3);
  assert.equal(fs.statSync(f).mtimeMs, m1);
  assert.equal(fs.readFileSync(f, 'utf8'), txt);
});

test('3. a new version: new picture name, old PNG removed; unrelated files stay', () => {
  const e = env0();
  addPlan(e, 'p1');
  run(e);
  const old = index(e).plans[0].thumb;
  fs.writeFileSync(path.join(e.out, 'notes.txt'), 'n'); fs.writeFileSync(path.join(e.out, 'keep.png'), 'k');
  fs.writeFileSync(path.join(e.out, 'abc.png'), 'k');
  fs.writeFileSync(path.join(e.out, '0123456789abcdef01234567.png'), 'stale');
  addPlan(e, 'p1', { version: 2, text: '# v2' });
  const r = run(e);
  assert.equal(r.last.made, 1);
  const now = index(e).plans[0];
  assert.equal(now.version, 2);
  assert.notEqual(now.thumb, old);
  assert.match(path.basename(now.thumb), NAME_RE);
  assert.ok(!fs.existsSync(path.join(e.out, path.basename(old))), 'old picture removed');
  assert.ok(!fs.existsSync(path.join(e.out, '0123456789abcdef01234567.png')), 'stale named picture removed');
  for (const f of ['notes.txt', 'keep.png', 'abc.png']) assert.ok(fs.existsSync(path.join(e.out, f)), f + ' kept');
});

test('4. the page: escaping, store images, dropped images, CSP, Chrome argv', () => {
  const e = env0();
  fs.writeFileSync(path.join(e.store, 'images', 'abc.png'), 'png');
  addPlan(e, 'p1', { text: '# T <b>x</b>\n\nA <script>alert(1)</script> and **bold** `<i>`.\n\n' +
    '![good](/api/images/abc.png)\n\n![local](http://127.0.0.1:4620/api/images/abc.png)\n\n![evil](http://evil.example/x.png)\n\n' +
    '![trav](/api/images/../../etc/passwd)\n\n![gone](/api/images/missing.png)\n\n![rel](../secret.png)\n\n' +
    '| a | b |\n|---|---|\n| 1 | 2 |\n\n```\n<script>z</script>\n```\n\n<!-- hidden note -->\n' });
  assert.equal(run(e).last.made, 1);
  const [html] = pageHtml(e);
  assert.ok(!html.includes('<script'), 'no script tag');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;script&gt;z&lt;/script&gt;'));
  assert.ok(!html.includes('hidden note'));
  assert.ok(html.includes('<table>') && html.includes('<b>bold</b>'));
  const want = 'file://' + encodeURI(path.join(e.store, 'images', 'abc.png'));
  const srcs = [...html.matchAll(/src="([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(srcs, [want, want], 'only the two good images carry a src');
  for (const bad of ['evil.example', 'passwd', 'missing.png', 'secret.png']) assert.ok(!html.includes(bad), bad + ' is gone');
  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file:; style-src 'unsafe-inline'">`));
  const argv = calls(e)[0];
  assert.ok(argv.includes('--host-resolver-rules=MAP * ~NOTFOUND'));
  assert.ok(argv.includes('--window-size=480,640'));
  assert.ok(argv.some(a => a.startsWith('file://')));
  assert.ok(!argv.some(a => /https?:/.test(a)));
});

for (const mode of ['fail', 'wrong']) {
  test(`5. Chrome ${mode === 'fail' ? 'fails' : 'writes a wrong-size file'}: no thumb, pending counted, no temp files`, () => {
    const e = env0();
    addPlan(e, 'p1'); addPlan(e, 'p2', { updatedAt: '2026-11-01T00:00:00.000Z' });
    const r = run(e, ['--max', '5'], { FAKE_MODE: mode });
    assert.equal(r.status, 0);
    assert.deepEqual(r.last, { plans: 2, made: 0, pending: 2, busy: false });
    assert.equal(calls(e).length, 2, 'the second plan is still tried');
    const ix = index(e);
    assert.deepEqual(ix.plans.map(p => [p.thumb, p.w, p.h]), [['', 0, 0], ['', 0, 0]]);
    assert.deepEqual(fs.readdirSync(e.out).sort(), ['.lock', 'index.json']);
    assert.deepEqual(run(e, ['--max', '5']).last, { plans: 2, made: 2, pending: 0, busy: false });
  });
}

test('6. the lock: a held lock gives {"busy": true} and changes nothing', async () => {
  const e = env0();
  addPlan(e, 'p1');
  fs.mkdirSync(e.out);
  const holder = spawn('python3', ['-I', '-c', `import fcntl,sys,time
f=open(sys.argv[1]+"/.lock","a");fcntl.flock(f,fcntl.LOCK_EX);print("held",flush=True);time.sleep(30)`, e.out], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise(res => holder.stdout.once('data', res));
    const r = spawnSync('python3', ['-I', SCRIPT, '--store', e.store, '--out', e.out, '--out-rel', 'x', '--chrome', e.chrome], { encoding: 'utf8', env: { ...process.env, FAKE_LOG: e.log, FAKE_PAGES: e.pages } });
    assert.equal(r.status, 0);
    assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').pop()), { busy: true });
    assert.deepEqual(fs.readdirSync(e.out).sort(), ['.lock']);
    assert.equal(calls(e).length, 0);
  } finally { holder.kill(); }
});

test('7. bad color arguments fall back to the default and never reach the page', () => {
  const e = env0();
  addPlan(e, 'p1');
  const bad = 'red;}</style><script>';
  run(e, ['--bg', bad, '--fg', 'url(x)', '--accent', '#12345', '--muted', '#GGGGGG', '--border', 'expression(1)', '--raised', '#1234567']);
  const [html] = pageHtml(e);
  assert.ok(!html.includes('<script') && !html.includes('red;}') && !html.includes('url(x)') && !html.includes('expression'));
  for (const d of ['#16161a', '#e8e8ea', '#a0a0a8', '#2e2e36', '#202026', '#7aa2f7']) assert.ok(html.includes(d), d);
  const e2 = env0(); addPlan(e2, 'p1');
  run(e2, ['--bg', '#112233', '--accent', '#aabbcc80']);
  const [h2] = pageHtml(e2);
  assert.ok(h2.includes('#112233') && h2.includes('#aabbcc80') && !h2.includes('#16161a'));
});

test('8. single-version plan and tree plan both work; unusable root slug is listed without a picture', () => {
  const e = env0();
  addPlan(e, 's1', { tree: false, text: '# Single plan page\n\ntext', updatedAt: '2026-12-02T00:00:00.000Z' });
  addPlan(e, 't1', { tree: true, text: '# Tree root\n\ntext', updatedAt: '2026-12-01T00:00:00.000Z' });
  addPlan(e, 'x1', { updatedAt: '2026-11-01T00:00:00.000Z' });
  wj(path.join(e.store, 'projects', 'x1', 'versions', '0001', 'manifest.json'), { root: '../evil', docs: [] });
  const r = run(e, ['--max', '10']);
  assert.deepEqual(r.last, { plans: 3, made: 2, pending: 1, busy: false });
  const ix = index(e);
  assert.deepEqual(ix.plans.map(p => !!p.thumb), [true, true, false]);
  assert.deepEqual(ix.plans.map(p => p.title), ['Single plan page', 'Tree root', 'name-x1']);
  assert.ok(pageHtml(e).join('').includes('Single plan page'));
});

test('unusable arguments exit 2', () => {
  const r = spawnSync('python3', ['-I', SCRIPT, '--store', '/nonexistent'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('--max caps the tries, not only the pictures made: a Chrome that fails is called --max times, not once per plan', () => {
  const e = env0();
  for (const k of ['p1', 'p2', 'p3', 'p4', 'p5']) addPlan(e, k, { updatedAt: '2026-12-0' + k[1] + 'T00:00:00.000Z' });
  const r = run(e, ['--max', '2'], { FAKE_MODE: 'fail' });
  assert.equal(r.status, 0);
  assert.deepEqual(r.last, { plans: 5, made: 0, pending: 5, busy: false });
  assert.equal(calls(e).length, 2);
});

test('temp files a dead run left are removed; a plan text with NUL bytes and digits still draws', () => {
  const e = env0();
  addPlan(e, 'nul', { text: '# T\n\nsome `code` and \u00007\u0000 here' });
  fs.mkdirSync(e.out, { recursive: true });
  fs.writeFileSync(path.join(e.out, '.tmp-abc.png'), 'x');
  fs.writeFileSync(path.join(e.out, '.tmp-abc.json'), 'x');
  fs.writeFileSync(path.join(e.out, '.tmpfile'), 'mine');
  const r = run(e, []);
  assert.deepEqual(r.last, { plans: 1, made: 1, pending: 0, busy: false });
  assert.deepEqual(fs.readdirSync(e.out).filter((n) => n.startsWith('.tmp')).sort(), ['.tmpfile']);
  assert.match(pageHtml(e)[0], /<code>code<\/code>/);
});
