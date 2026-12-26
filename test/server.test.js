const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let child, base, dir;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dheere-bolo-'));
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: '0', DATA_DIR: dir } });
  const port = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { const m = /listening on (\d+)/.exec(d); if (m) resolve(m[1]); });
    child.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
  base = `http://127.0.0.1:${port}`;
});
after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

// Hand-made positions for the test only: ten seconds and 250 m apart, so 90 km/h.
const trace = () => Array.from({ length: 7 }, (_, i) => ({ t: i * 10000, lat: 17 + (i * 250) / 111195, lon: 78, acc: 8, kmh: null }));
const good = () => ({ bus: 'T1', limit: 60, trace: trace() });
const post = (body, ip = '10.0.0.1') =>
  fetch(base + '/api/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
// fetch() tidies ".." away, so send the path exactly as written.
const raw = (p) => new Promise((resolve, reject) => {
  http.get(base, { path: p }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
});

test('health', async () => {
  const h = await (await fetch(base + '/api/health')).json();
  assert.strictEqual(h.ok, true);
  assert.strictEqual(h.reports, 0);
  assert.ok(!Number.isNaN(Date.parse(h.since)));
});

test('a report is accepted and its totals are recomputed', async () => {
  const res = await post({ ...good(), km: 999, kmOver: 0, maxKmh: 1 });
  assert.strictEqual(res.status, 201);
  const r = await res.json();
  assert.ok(Math.abs(r.km - 1.5) < 0.01 && Math.abs(r.kmOver - 1.5) < 0.01);
  assert.ok(Math.abs(r.maxKmh - 90) < 1);
  const line = JSON.parse(fs.readFileSync(path.join(dir, 'reports.jsonl'), 'utf8').trim());
  assert.deepStrictEqual(Object.keys(line).sort(), ['badFixes', 'bus', 'from', 'goodFixes', 'id', 'km', 'kmOver', 'limit', 'maxKmh', 'receivedAt', 'to']);
});

test('invalid reports get 400 and are not stored', async () => {
  const edit = (f) => { const b = good(); f(b); return b; };
  const bad = [
    'not json', 'null',
    edit((b) => { b.bus = 'T 1<script>'; }),
    edit((b) => { b.limit = 80; }),
    edit((b) => { b.trace[3].limit = 70; }),
    edit((b) => { b.trace = b.trace.slice(0, 4); }),
    edit((b) => { b.trace[2].lat = 91; }),
    edit((b) => { b.trace[2].lon = 'x'; }),
    edit((b) => { b.trace[2].t = b.trace[1].t; }),
    edit((b) => { b.trace.forEach((p) => { p.acc = 500; }); }),
  ];
  for (const body of bad) assert.strictEqual((await post(body, '10.0.0.2')).status, 400, JSON.stringify(body).slice(0, 80));
  assert.strictEqual((await (await fetch(base + '/api/health')).json()).reports, 1);
});

test('the scorecard reflects the report', async () => {
  const s = await (await fetch(base + '/api/scorecard')).json();
  assert.strictEqual(s.buses.length, 1);
  const [b] = s.buses;
  assert.deepStrictEqual([b.bus, b.rides, b.badShare], ['T1', 1, 0]);
  assert.ok(Math.abs(b.shareOver - 1) < 0.01);
});

test('rate limit: the 21st report in an hour gets 429', async () => {
  for (let i = 0; i < 20; i++) assert.strictEqual((await post('{}', '10.0.0.3')).status, 400);
  assert.strictEqual((await post(good(), '10.0.0.3')).status, 429);
});

test('a report over 300 kB is refused', async () => {
  assert.strictEqual((await post('x'.repeat(400 * 1024), '10.0.0.4')).status, 413);
});

test('static files and headers', async () => {
  const res = await fetch(base + '/ride.html?bus=T1');
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(res.headers.get('referrer-policy'), 'no-referrer');
  assert.strictEqual(res.headers.get('permissions-policy'), 'geolocation=(self)');
  assert.match((await fetch(base + '/ride.js')).headers.get('content-type'), /^text\/javascript/);
  assert.strictEqual(await raw('/nothing-here'), 404);
});

test('path traversal is refused', async () => {
  for (const p of ['/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/%2e%2e%2fpackage.json', '/..%5cserver.js'])
    assert.strictEqual(await raw(p), 403, p);
});

test('a road change mid-ride is counted reading by reading', async () => {
  // 90 km/h throughout: over on the two-lane stretch (60), not on the divided one (90).
  const pts = Array.from({ length: 13 }, (_, i) => ({ t: i * 10000, lat: 17 + (i * 250) / 111195, lon: 78, acc: 8, kmh: null, limit: i < 7 ? 60 : 90 }));
  const res = await post({ bus: 'T2', limit: 90, trace: pts }, '10.0.0.5');
  assert.strictEqual(res.status, 201);
  const r = await res.json();
  assert.ok(Math.abs(r.km - 3) < 0.01 && Math.abs(r.kmOver - 1.5) < 0.01, 'over ' + r.kmOver);
});

test('the typeface is served as a font', async () => {
  const res = await fetch(base + '/fonts/overpass-latin-900-normal.woff2');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('content-type'), 'font/woff2');
});
