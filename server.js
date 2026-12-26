// Static pages plus a small shared report store. Node built-ins only.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Ride } = require('./public/ride.js');

const PUBLIC = path.join(__dirname, 'public');
const MAX_BODY = 300 * 1024;
const PER_HOUR = 20;
const HOUR = 3600000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.pdf': 'application/pdf',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(self)',
};

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Returns the totals to store, or a string saying what is wrong. Totals sent by the client are ignored. */
function totals(body) {
  if (!body || typeof body !== 'object') return 'body must be a JSON object';
  const { bus, limit, trace } = body;
  if (typeof bus !== 'string' || !/^[A-Za-z0-9-]{1,20}$/.test(bus)) return 'bad bus number';
  if (![60, 90, 100].includes(limit)) return 'limit must be 60, 90 or 100';
  if (!Array.isArray(trace) || trace.length < 5 || trace.length > 3000) return 'trace must have 5 to 3000 points';
  const ride = new Ride({ bus, limit });
  let last = -Infinity;
  for (const p of trace) {
    if (!p || !num(p.t) || !num(p.lat) || !num(p.lon) || !num(p.acc) || p.acc < 0) return 'bad trace point';
    if (p.kmh != null && !(num(p.kmh) && p.kmh >= 0)) return 'bad speed';
    if (p.limit != null && ![60, 90, 100].includes(p.limit)) return 'limit must be 60, 90 or 100';
    if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return 'position out of range';
    // 8.64e15 is the largest time a JavaScript Date can hold.
    if (p.t <= last || p.t < 0 || p.t > 8.64e15) return 'times must increase';
    last = p.t;
    ride.push({ t: p.t, lat: p.lat, lon: p.lon, acc: p.acc, speed: p.kmh == null ? null : p.kmh / 3.6, limit: p.limit ?? undefined });
  }
  const r = ride.report();
  if (r.goodFixes < 5) return 'fewer than 5 usable readings';
  return { bus, limit, from: r.from, to: r.to, km: r.km, kmOver: r.kmOver, maxKmh: r.maxKmh, goodFixes: r.goodFixes, badFixes: r.badFixes };
}

function scorecard(reports) {
  const by = new Map();
  for (const r of reports) {
    let b = by.get(r.bus);
    if (!b) by.set(r.bus, (b = { bus: r.bus, rides: 0, km: 0, kmOver: 0, maxKmh: 0, good: 0, bad: 0 }));
    b.rides++; b.km += r.km; b.kmOver += r.kmOver; b.maxKmh = Math.max(b.maxKmh, r.maxKmh);
    b.good += r.goodFixes; b.bad += r.badFixes;
  }
  return [...by.values()]
    .map(({ good, bad, ...b }) => ({ ...b, shareOver: b.km ? b.kmOver / b.km : 0, badShare: good + bad ? bad / (good + bad) : 0 }))
    .sort((a, b) => b.shareOver - a.shareOver || b.kmOver - a.kmOver || b.maxKmh - a.maxKmh);
}

function createServer({ dataDir = process.env.DATA_DIR || './data', log = console.log } = {}) {
  const since = new Date().toISOString();
  const file = path.join(path.resolve(dataDir), 'reports.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const stored = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const reports = [];
  for (const line of stored.split('\n')) {
    try { if (line) reports.push(JSON.parse(line)); } catch { log('skipped an unreadable line in reports.jsonl'); }
  }
  // A crash can leave half a line: start the next report on a new one.
  if (stored && !stored.endsWith('\n')) fs.appendFileSync(file, '\n');

  // Addresses live only here, in memory, for the rate limit. They are never written or logged.
  const hits = new Map();
  setInterval(() => {
    for (const [ip, times] of hits) if (times.at(-1) <= Date.now() - HOUR) hits.delete(ip);
  }, HOUR).unref();
  function limited(req) {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
    const times = (hits.get(ip) || []).filter((t) => t > Date.now() - HOUR);
    const over = times.length >= PER_HOUR;
    if (!over) times.push(Date.now());
    hits.set(ip, times);
    return over;
  }

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY, 'Cache-Control': 'no-store', ...headers });
    res.end(res.req.method === 'HEAD' ? undefined : body);
  }
  const json = (res, status, value, headers) =>
    send(res, status, JSON.stringify(value), { 'Content-Type': TYPES['.json'], ...headers });

  function accept(req, res) {
    if (limited(req)) return json(res, 429, { error: 'too many reports, try again later' }, { 'Retry-After': '3600' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return json(res, 400, { error: 'send JSON' });
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
      else if (!res.headersSent) json(res, 413, { error: 'report too large' }, { Connection: 'close' });
    });
    req.on('error', () => {});
    req.on('end', () => {
      if (res.headersSent) return;
      try {
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { error: 'not valid JSON' }); }
        const t = totals(body);
        if (typeof t === 'string') return json(res, 400, { error: t });
        const report = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), ...t };
        fs.appendFileSync(file, JSON.stringify(report) + '\n');
        reports.push(report);
        json(res, 201, report);
      } catch (e) {
        log('report failed: ' + e.code);
        json(res, 500, { error: 'could not save the report' });
      }
    });
  }

  function serveFile(res, pathname) {
    let name;
    try { name = decodeURIComponent(pathname); } catch { return send(res, 400, 'bad request'); }
    // No parent folders, hidden files, backslashes or NULs.
    if (/[\0\\]/.test(name) || name.split('/').some((s) => s.startsWith('.'))) return send(res, 403, 'forbidden');
    const full = path.join(PUBLIC, name.endsWith('/') ? name + 'index.html' : name);
    if (!full.startsWith(PUBLIC + path.sep)) return send(res, 403, 'forbidden');
    fs.readFile(full, (err, data) => {
      if (err) return send(res, 404, 'not found', { 'Content-Type': TYPES['.txt'] });
      const ext = path.extname(full).toLowerCase();
      send(res, 200, data, {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        'Content-Length': data.length,
        // Pages and scripts are revalidated so a new deploy is seen at once.
        'Cache-Control': ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=3600',
      });
    });
  }

  return http.createServer((req, res) => {
    // The raw path, not new URL(), which would quietly resolve "..". The query (bus number) is not logged.
    const pathname = req.url.split('?')[0];
    res.on('finish', () => {
      const route = pathname.startsWith('/api/') ? pathname.slice(0, 40).replace(/[^\w/-]/g, '') : 'static';
      log(`${req.method} ${route} ${res.statusCode}`);
    });
    const get = req.method === 'GET' || req.method === 'HEAD';
    if (pathname === '/api/health' && get) return json(res, 200, { ok: true, reports: reports.length, since });
    if (pathname === '/api/scorecard' && get) {
      // Reports kept on disk from before this start are counted too, so date from the oldest.
      const first = reports[0]?.receivedAt;
      return json(res, 200, { since: first && first < since ? first : since, buses: scorecard(reports) });
    }
    if (pathname === '/api/reports' && req.method === 'POST') return accept(req, res);
    if (pathname.startsWith('/api/')) return json(res, 404, { error: 'no such endpoint' });
    if (!get) return send(res, 405, 'method not allowed', { Allow: 'GET, HEAD' });
    serveFile(res, pathname);
  });
}

module.exports = { createServer };

if (require.main === module) {
  const server = createServer();
  server.listen(Number(process.env.PORT ?? 3000), () => console.log(`listening on ${server.address().port}`));
}
