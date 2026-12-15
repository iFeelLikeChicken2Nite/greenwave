/* GreenWave server (optional). Runs free on Cloudflare Workers. See README.md in this folder.

   1. Shared layer (D1 database "DB"):
      POST /v1/report   your phone sends its fixes and the light timings it learned
      GET  /v1/area     everyone's fixes and timings for the area around a spot, merged
      POST /v1/flag     "something's wrong here" reports for you (the owner) to review
   2. Drive together (Durable Object "LIVE"):
      GET  /v1/live     a live connection while driving. Each phone sends its spot every 2 s and
                        only hears back how far ahead or behind other GreenWave drivers on the same
                        road are. Nobody's position is ever sent to anyone, and nothing is stored.

   Privacy: no accounts, no names. Each phone has a random ID; the server only keeps a scrambled
   form of it (HMAC with your SECRET), used to count how many different people agree. */

const CELL = 0.05;        // area cell, about 5 km
const LIVE_CELL = 0.02;   // live cell, about 2 km
const KEEP_DAYS = 365;
const KINDS = new Set(['timing', 'lim', 'name', 'gone', 'add']);

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS rep (lid TEXT NOT NULL, k TEXT NOT NULL, k2 TEXT NOT NULL, who TEXT NOT NULL, cell TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, val TEXT NOT NULL, day INTEGER NOT NULL, PRIMARY KEY (lid, k, k2, who))',
  'CREATE INDEX IF NOT EXISTS rep_cell ON rep (cell, day)',
  'CREATE INDEX IF NOT EXISTS rep_who ON rep (who)',
  'CREATE TABLE IF NOT EXISTS quota (key TEXT PRIMARY KEY, day INTEGER NOT NULL, n INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS flag (id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, lid TEXT, lat REAL NOT NULL, lon REAL NOT NULL, what TEXT NOT NULL, note TEXT NOT NULL, who TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS ban (who TEXT PRIMARY KEY, day INTEGER NOT NULL)',
];

/* ---------- small helpers ---------- */
const fin = x => typeof x === 'number' && Number.isFinite(x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const today = () => Math.floor(Date.now() / 86400000);
const cellOf = (lat, lon, size) => `${Math.floor(lat / size)}:${Math.floor(lon / size)}`;
const angDiff = (a, b) => { const d = (((a - b) % 360) + 360) % 360; return d > 180 ? 360 - d : d; };
const phDiff = (a, b, C) => { const d = (((a - b) % C) + C) % C; return Math.min(d, C - d); };
const text = (s, n) => typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '';
const okPos = (lat, lon) => fin(lat) && fin(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;
const cors = env => ({
  'access-control-allow-origin': (env && env.ORIGIN) || '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
});
const J = (obj, status, env, extra) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'content-type': 'application/json', ...cors(env), ...(extra || {}) } });

async function hmac(env, s) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode((env && env.SECRET) || 'set-a-SECRET'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(s)));
  return [...sig.slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
}
let ready = false;
async function init(db) { if (ready) return; await db.batch(SCHEMA.map(s => db.prepare(s))); ready = true; }

// Daily limits, so one phone (or one bad actor) can't flood the database.
async function spend(db, key, n, max) {
  const d = today();
  const row = await db.prepare('SELECT day, n FROM quota WHERE key = ?').bind(key).first();
  const used = row && row.day === d ? row.n : 0;
  if (used + n > max) return false;
  await db.prepare('INSERT INTO quota (key, day, n) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET day = excluded.day, n = excluded.n').bind(key, d, used + n).run();
  return true;
}
async function readBody(req, max) {
  const t = await req.text();
  if (t.length > max) throw new Error('too big');
  return JSON.parse(t);
}
const okId = u => typeof u === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(u);

/* ---------- 1. shared layer ---------- */
// Check one report from a phone. Returns a clean copy, or null to drop it.
// val null = "take back my earlier report".
function clean(it) {
  if (!it || typeof it !== 'object' || !KINDS.has(it.k)) return null;
  const { lid, lat, lon, k } = it, v = it.val;
  if (typeof lid !== 'string' || !/^[A-Za-z0-9_.:,-]{1,40}$/.test(lid) || !okPos(lat, lon)) return null;
  const base = { lid, lat: +lat.toFixed(6), lon: +lon.toFixed(6), k, k2: '', val: null };
  switch (k) {
    case 'lim':
      if (v === null) return base;
      return v && fin(v.v) && v.v >= 2 && v.v <= 45 ? { ...base, val: { v: +v.v.toFixed(2) } } : null;
    case 'name': {
      if (v === null) return base;
      const n = text(v && v.n, 60);
      return n ? { ...base, val: { n } } : null;
    }
    case 'gone': return v === null ? base : { ...base, val: {} };
    case 'add': {
      if (v === null) return base;
      const n = text(v && v.n, 60);
      return { ...base, val: n ? { n } : {} };
    }
    case 'timing': {
      const { h, p } = it;
      if (!Number.isInteger(h) || h < 0 || h > 359 || !Number.isInteger(p) || p < 0 || p > 9) return null;
      const k2 = `${(Math.round(h / 10) * 10) % 360}|${p}`;
      if (v === null) return { ...base, k2 };
      if (!v || !Number.isInteger(v.C) || v.C < 20 || v.C > 240 || !fin(v.g0) || v.g0 < 0 || v.g0 >= v.C || !fin(v.gLen) || v.gLen < 0.12 * v.C - 0.05 || v.gLen > 0.88 * v.C + 0.05) return null;
      return { ...base, k2, val: { h, C: v.C, g0: +v.g0.toFixed(1), gLen: +v.gLen.toFixed(1) } };
    }
  }
  return null;
}

async function report(req, env) {
  const db = env.DB; await init(db);
  let body;
  try { body = await readBody(req, 60000); } catch (e) { return J({ error: 'bad request' }, 400, env); }
  if (!body || !okId(body.u) || !Array.isArray(body.items) || body.items.length > 60) return J({ error: 'bad request' }, 400, env);
  const items = body.items.map(clean).filter(Boolean);
  if (!items.length) return J({ ok: true, saved: 0 }, 200, env);
  const who = await hmac(env, 'u:' + body.u);
  if (await db.prepare('SELECT 1 FROM ban WHERE who = ?').bind(who).first()) return J({ ok: true, saved: 0 }, 200, env);   // quietly ignored
  const ipKey = 'i:' + await hmac(env, 'ip:' + (req.headers.get('cf-connecting-ip') || '') + ':' + today());
  if (!(await spend(db, 'w:' + who, items.length, 400)) || !(await spend(db, ipKey, items.length, 1500))) return J({ error: 'slow down' }, 429, env);
  const d = today(), stmts = [];
  for (const it of items) {
    if (it.val === null) stmts.push(db.prepare('DELETE FROM rep WHERE lid = ? AND k = ? AND k2 = ? AND who = ?').bind(it.lid, it.k, it.k2, who));
    else stmts.push(db.prepare('INSERT INTO rep (lid, k, k2, who, cell, lat, lon, val, day) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (lid, k, k2, who) DO UPDATE SET cell = excluded.cell, lat = excluded.lat, lon = excluded.lon, val = excluded.val, day = excluded.day')
      .bind(it.lid, it.k, it.k2, who, cellOf(it.lat, it.lon, CELL), it.lat, it.lon, JSON.stringify(it.val), d));
  }
  if (Math.random() < 0.02) stmts.push(db.prepare('DELETE FROM rep WHERE day < ?').bind(d - KEEP_DAYS), db.prepare('DELETE FROM quota WHERE day < ?').bind(d - 2));
  await db.batch(stmts);
  return J({ ok: true, saved: items.length }, 200, env);
}

async function area(url, env) {
  const db = env.DB; await init(db);
  const lat = +url.searchParams.get('lat'), lon = +url.searchParams.get('lon');
  if (!okPos(lat, lon)) return J({ error: 'bad area' }, 400, env);
  const cy = Math.floor(lat / CELL), cx = Math.floor(lon / CELL), cells = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) cells.push(`${cy + i}:${cx + j}`);
  const { results } = await db.prepare(`SELECT lid, k, k2, who, lat, lon, val FROM rep WHERE cell IN (${cells.map(() => '?').join(',')}) AND day >= ? AND who NOT IN (SELECT who FROM ban) LIMIT 50000`)
    .bind(...cells, today() - KEEP_DAYS).all();
  return J({ v: 1, lights: merge(results || [], Math.max(1, +(env.MIN_AGREE || 1))) }, 200, env, { 'cache-control': 'public, max-age=300' });
}

// Merge everyone's reports per light. Each person counts once; the answer most people agree on wins.
function merge(rows, MIN) {
  const by = new Map();
  for (const r of rows) {
    let v; try { v = JSON.parse(r.val); } catch (e) { continue; }
    let e = by.get(r.lid);
    if (!e) by.set(r.lid, e = { lid: r.lid, lat: r.lat, lon: r.lon, lim: [], name: [], gone: new Set(), add: [], t: [] });
    if (r.k === 'lim') e.lim.push({ who: r.who, v: v.v });
    else if (r.k === 'name') e.name.push({ who: r.who, n: v.n });
    else if (r.k === 'gone') e.gone.add(r.who);
    else if (r.k === 'add') e.add.push({ who: r.who, n: v.n || '' });
    else if (r.k === 'timing') e.t.push({ who: r.who, p: +r.k2.split('|')[1], ...v });
  }
  const top = (list, keyOf) => {
    const m = new Map();
    for (const x of list) { const k = keyOf(x); if (!m.has(k)) m.set(k, { who: new Set(), xs: [] }); const g = m.get(k); g.who.add(x.who); g.xs.push(x); }
    let best = null;
    for (const g of m.values()) if (!best || g.who.size > best.who.size) best = g;
    return best;
  };
  const out = [];
  for (const e of by.values()) {
    const o = { lid: e.lid, lat: e.lat, lon: e.lon };
    const ln = top(e.lim, x => Math.round(x.v * 2) / 2);
    if (ln && ln.who.size >= MIN) { const vs = ln.xs.map(x => x.v).sort((a, b) => a - b); o.lim = { v: vs[vs.length >> 1], n: ln.who.size }; }
    const nm = top(e.name, x => x.n.toLowerCase());
    if (nm && nm.who.size >= MIN) o.name = nm.xs[0].n;
    if (e.gone.size >= MIN) o.gone = e.gone.size;
    const adders = new Set(e.add.map(x => x.who));
    if (adders.size >= MIN) { o.add = adders.size; if (!o.name) { const a = e.add.find(x => x.n); if (a) o.name = a.n; } }
    const t = timings(e.t, MIN);
    if (t.length) o.t = t;
    if (o.lim || o.name || o.gone || o.add || o.t) out.push(o);
  }
  return out;
}
// Learned timings: for each time-of-day bucket and direction, the version most people agree on
// (same cycle, green starting within 4 s of each other).
function timings(list, MIN) {
  const out = [];
  for (let p = 0; p < 10; p++) {
    let rest = list.filter(x => x.p === p);
    while (rest.length) {
      let best = null;
      for (const s of rest) {
        const mem = rest.filter(x => angDiff(x.h, s.h) < 30 && x.C === s.C && phDiff(x.g0, s.g0, s.C) <= 4);
        const n = new Set(mem.map(x => x.who)).size;
        if (!best || n > best.n) best = { s, mem, n };
      }
      if (best.n >= MIN) {
        const C = best.s.C, mem = best.mem;
        let gx = 0, gy = 0, hx = 0, hy = 0;
        for (const x of mem) {
          const a = x.g0 / C * 2 * Math.PI, b = x.h * Math.PI / 180;
          gx += Math.cos(a); gy += Math.sin(a); hx += Math.cos(b); hy += Math.sin(b);
        }
        const g0 = ((Math.atan2(gy, gx) / (2 * Math.PI) * C) % C + C) % C;
        const h = Math.round(((Math.atan2(hy, hx) * 180 / Math.PI) + 360) % 360) % 360;
        const gl = mem.map(x => x.gLen).sort((a, b) => a - b);
        out.push({ h, p, C, g0: +g0.toFixed(1), gLen: gl[gl.length >> 1], n: best.n });
      }
      const s0 = best.s;
      rest = rest.filter(x => angDiff(x.h, s0.h) >= 30);   // one answer per direction
    }
  }
  return out;
}

// "Something's wrong here": saved for the owner to look at (see README.md).
async function flag(req, env) {
  const db = env.DB; await init(db);
  let b;
  try { b = await readBody(req, 4000); } catch (e) { return J({ error: 'bad request' }, 400, env); }
  if (!b || !okId(b.u) || !okPos(b.lat, b.lon)) return J({ error: 'bad request' }, 400, env);
  const what = ['lim', 'name', 'timing', 'gone', 'other'].includes(b.what) ? b.what : 'other';
  const lid = typeof b.lid === 'string' && /^[A-Za-z0-9_.:,-]{1,40}$/.test(b.lid) ? b.lid : null;
  const who = await hmac(env, 'u:' + b.u);
  if (!(await spend(db, 'f:' + who, 1, 20))) return J({ error: 'slow down' }, 429, env);
  await db.prepare('INSERT INTO flag (day, lid, lat, lon, what, note, who) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(today(), lid, +b.lat.toFixed(4), +b.lon.toFixed(4), what, text(b.note, 500), who).run();
  return J({ ok: true }, 200, env);
}

/* ---------- 2. drive together (live) ---------- */
// One of these per ~2 km cell. Keeps each connected phone's latest spot in memory only.
export class Live {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(req) {
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (this.state.getWebSockets().length >= 500) return new Response('Busy', { status: 503 });
    const pair = new WebSocketPair(), [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    let m; try { m = JSON.parse(msg); } catch (e) { return; }
    if (!m || !okPos(m.lat, m.lon) || !fin(m.h) || !fin(m.v)) return;
    const now = Date.now(), prev = ws.deserializeAttachment();
    if (prev && now - prev.t < 800) return;   // at most about once a second
    const me = { lat: m.lat, lon: m.lon, h: ((m.h % 360) + 360) % 360, v: clamp(m.v, 0, 60), t: now };
    ws.serializeAttachment(me);
    ws.send(JSON.stringify(near(me, this.state.getWebSockets().filter(o => o !== ws).map(o => o.deserializeAttachment()), now)));
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) {} }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) {} }
}
// Other GreenWave drivers on your road, going your way, within 300 m: only how far and how fast.
function near(me, others, now) {
  const behind = [], ahead = [];
  const kx = 111320 * Math.cos(me.lat * Math.PI / 180), ky = 110540, hr = me.h * Math.PI / 180;
  for (const s of others) {
    if (!s || now - s.t > 8000 || angDiff(s.h, me.h) > 30) continue;
    const dx = (s.lon - me.lon) * kx, dy = (s.lat - me.lat) * ky;
    const along = dx * Math.sin(hr) + dy * Math.cos(hr), across = Math.abs(dx * Math.cos(hr) - dy * Math.sin(hr));
    if (across > 20 || Math.abs(along) > 300 || Math.abs(along) < 3) continue;
    (along < 0 ? behind : ahead).push({ d: Math.round(Math.abs(along)), v: Math.round(s.v * 10) / 10 });
  }
  behind.sort((a, b) => a.d - b.d); ahead.sort((a, b) => a.d - b.d);
  return { behind: behind.slice(0, 3), ahead: ahead.slice(0, 3) };
}

/* ---------- router ---------- */
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    try {
      if (url.pathname === '/v1/area' && req.method === 'GET') return await area(url, env);
      if (url.pathname === '/v1/report' && req.method === 'POST') return await report(req, env);
      if (url.pathname === '/v1/flag' && req.method === 'POST') return await flag(req, env);
      if (url.pathname === '/v1/live') {
        if (!env.LIVE) return J({ error: 'live not set up' }, 501, env);
        const c = url.searchParams.get('cell') || '';
        if (!/^-?\d{1,5}:-?\d{1,5}$/.test(c)) return J({ error: 'bad cell' }, 400, env);
        return env.LIVE.get(env.LIVE.idFromName(c)).fetch(req);
      }
      if (url.pathname === '/') return new Response('GreenWave server is running.', { headers: { 'content-type': 'text/plain', ...cors(env) } });
      return J({ error: 'not found' }, 404, env);
    } catch (e) {
      return J({ error: 'server error' }, 500, env);
    }
  },
};

// For tests only.
export const _test = { clean, merge, timings, near, cellOf, CELL, LIVE_CELL };
