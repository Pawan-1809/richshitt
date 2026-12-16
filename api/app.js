'use strict';

const crypto = require('node:crypto');
const { put, list, head, del } = require('@vercel/blob');

const MAX_QR_BYTES = 2 * 1024 * 1024;
const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;
const LIMITS = { name: 60, city: 40, purpose: 120, reason: 600, dare: 280, upi: 90 };
const UPI_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/;
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const RATE = { windowMs: 60 * 60 * 1000, perIp: 8, globalPerHour: 400 };

/* ---------- helpers ---------- */

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const id = () => crypto.randomBytes(9).toString('base64url');
const now = () => new Date().toISOString();

function send(res, code, body) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('cdn-cache-control', 'no-store');
  res.setHeader('vercel-cdn-cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

function clean(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, max);
}

function ipOf(req) {
  const f = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '';
  return String(f).split(',')[0].trim() || 'unknown';
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 6e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

/* the bytes decide the type, never the label the browser sent */
function checkedImage(dataUrl, maxBytes) {
  const img = dataUrlToBuffer(dataUrl);
  if (!img) return { error: 'Upload a PNG, JPG or WebP image.' };
  if (img.buf.length > maxBytes) return { error: 'That image is over ' + Math.round(maxBytes / 1048576 * 10) / 10 + ' MB. Use a smaller one.' };
  const sniffed = sniffImage(img.buf);
  if (!sniffed) return { error: 'That file is not really a PNG, JPG or WebP image.' };
  if (sniffed !== img.type) return { error: 'That file is labelled ' + img.type + ' but its contents are ' + sniffed + '. Upload the actual image.' };
  return { type: sniffed, buf: img.buf };
}

function dataUrlToBuffer(dataUrl) {
  const m = /^data:([a-z/+.-]+);base64,(.+)$/i.exec(String(dataUrl || ''));
  if (!m) return null;
  const type = m[1].toLowerCase();
  if (!IMAGE_TYPES[type]) return null;
  const buf = Buffer.from(m[2], 'base64');
  return { type, buf };
}

async function readJson(pathname) {
  try {
    const meta = await head(pathname);
    if (!meta || !meta.url) return null;
    const bust = meta.url + (meta.url.includes('?') ? '&' : '?') + 'v=' + Date.now();
    const r = await fetch(bust, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

async function writeJson(pathname, obj) {
  await put(pathname, JSON.stringify(obj), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 0,
  });
}

const demandPath = (did) => `demands/${did}.json`;

/* ---------- read-your-writes ----------
   Blob reads can trail a write by a moment. Anything this instance wrote is
   kept here and wins over an older copy, so a confirm, a report or a hide is
   never served stale back to the person who just did it. */
const RECENT_MAX = 500;
const recent = new Map();

function remember(rec) {
  recent.delete(rec.id);
  recent.set(rec.id, rec);
  if (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value);
}

function freshest(rec, did) {
  const local = recent.get(did);
  if (!local) return rec;
  if (!rec) return local;
  return local.updatedAt && rec.updatedAt && local.updatedAt >= rec.updatedAt ? local : rec;
}

/* ---------- rate limit ---------- */

async function underRateLimit(req) {
  const hour = Math.floor(Date.now() / RATE.windowMs);
  const key = `rate/${sha(ipOf(req)).slice(0, 24)}-${hour}.json`;
  const rec = (await readJson(key)) || { n: 0 };
  if (rec.n >= RATE.perIp) return false;
  rec.n += 1;
  await writeJson(key, rec);

  const gkey = `rate/global-${hour}.json`;
  const g = (await readJson(gkey)) || { n: 0 };
  if (g.n >= RATE.globalPerHour) return false;
  g.n += 1;
  await writeJson(gkey, g);
  return true;
}

/* ---------- records ---------- */

function raisedOf(d) {
  return (d.contributions || []).filter((c) => c.status === 'confirmed').reduce((n, c) => n + c.amount, 0);
}

function publicView(d) {
  const contributions = (d.contributions || []).map((c) => ({
    id: c.id, createdAt: c.createdAt, amount: c.amount, status: c.status,
    credit: c.credit, proofUrl: c.proofUrl, confirmedAt: c.confirmedAt || null,
  }));
  return {
    id: d.id,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    name: d.name,
    city: d.city,
    amount: d.amount,
    purpose: d.purpose,
    reason: d.reason,
    payee: d.payee,
    status: d.status,
    dares: (d.dares || []).map((x) => ({ id: x.id, text: x.text, createdAt: x.createdAt, status: x.status })),
    contributions,
    raised: raisedOf(d),
    closedAt: d.closedAt || null,
  };
}

async function loadDemand(did) {
  const rec = await readJson(demandPath(did));
  if (rec && rec.id !== did) return null;
  return freshest(rec, did) || null;
}

async function saveDemand(rec) {
  rec.updatedAt = now();
  await writeJson(demandPath(rec.id), rec);
  remember(rec);
  return rec;
}

/* ---------- board cache ----------
   One list plus one read per card is the expensive part of a board load, and on
   Hobby blob advanced operations are capped at 2,000 a month. The board list is
   held in memory for 30 seconds per warm instance. Card pages are never cached,
   every write clears the cache, and a caller can ask for a fresh read. */
const BOARD_TTL_MS = 30 * 1000;
let boardCache = { at: 0, rows: null, inflight: null };

function dropBoardCache() { boardCache = { at: 0, rows: null, inflight: null }; }

async function readBoard() {
  const { blobs } = await list({ prefix: 'demands/', limit: 1000 });
  const rows = [];
  for (const b of blobs) {
    if (!b.pathname.endsWith('.json')) continue;
    const id = b.pathname.replace(/^demands\//, '').replace(/\.json$/, '');
    const rec = freshest(await readJson(b.pathname), id);
    if (!rec || !rec.id) continue;
    if (rec.status === 'deleted' || rec.status === 'hidden') continue;
    rows.push(publicView(rec));
  }
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return rows;
}

/* returns { rows, cached } */
async function boardRows(fresh) {
  const warm = boardCache.rows && Date.now() - boardCache.at < BOARD_TTL_MS;
  if (!fresh && warm) return { rows: boardCache.rows, cached: true };
  if (boardCache.inflight) return { rows: await boardCache.inflight, cached: true };
  const p = readBoard();
  boardCache.inflight = p;
  try {
    const rows = await p;
    boardCache = { at: Date.now(), rows, inflight: null };
    return { rows, cached: false };
  } catch (err) {
    boardCache.inflight = null;
    if (boardCache.rows) return { rows: boardCache.rows, cached: true }; /* stale beats broken */
    throw err;
  }
}

/* ---------- handlers ---------- */

async function createDemand(req, res) {
  dropBoardCache();
  if (!(await underRateLimit(req))) {
    return send(res, 429, { error: 'Too many posts from here in the last hour. Try again later.' });
  }
  const body = await parseBody(req);
  const name = clean(body.name, LIMITS.name);
  const city = clean(body.city, LIMITS.city);
  const purpose = clean(body.purpose, LIMITS.purpose);
  const reason = clean(body.reason, LIMITS.reason);
  const amount = Math.round(Number(body.amount));
  const payeeType = body.payeeType === 'qr' ? 'qr' : 'upi';
  const upiId = clean(body.upiId, LIMITS.upi);

  const problems = [];
  if (name.length < 1) problems.push('Add a name or a nickname.');
  if (!Number.isFinite(amount) || amount < 1 || amount > 1000000) problems.push('Amount must be between 1 and 10,00,000.');
  if (purpose.length < 3) problems.push('Say what the money is for.');
  if (payeeType === 'upi' && !UPI_RE.test(upiId)) problems.push('That UPI ID does not look right. Example: name@bank.');
  if (problems.length) return send(res, 400, { error: problems.join(' ') });

  const did = id();
  const payee = { type: payeeType };

  if (payeeType === 'upi') {
    payee.upiId = upiId;
  } else {
    const img = checkedImage(body.qrImage, MAX_QR_BYTES);
    if (img.error) return send(res, 400, { error: img.error });
    const ext = IMAGE_TYPES[img.type];
    const blob = await put(`qr/${did}.${ext}`, img.buf, {
      access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: img.type,
    });
    payee.qrUrl = blob.url;
  }

  const ownerToken = crypto.randomBytes(24).toString('hex');
  const rec = {
    id: did,
    createdAt: now(),
    updatedAt: now(),
    name, city, amount, purpose, reason,
    payee,
    status: 'open',
    dares: [],
    contributions: [],
    closedAt: null,
    ownerTokenHash: sha(ownerToken),
    ipHash: sha(ipOf(req)).slice(0, 24),
  };
  await saveDemand(rec);
  return send(res, 201, { demand: publicView(rec), ownerToken });
}

async function addDare(req, res, did) {
  dropBoardCache();
  if (!(await underRateLimit(req))) {
    return send(res, 429, { error: 'Too many dares from here in the last hour. Try again later.' });
  }
  const body = await parseBody(req);
  const text = clean(body.text, LIMITS.dare);
  if (text.length < 3) return send(res, 400, { error: 'Write the dare first.' });
  const rec = await loadDemand(did);
  if (!rec) return send(res, 404, { error: 'Not found.' });
  if (rec.status !== 'open') {
    return send(res, 409, { error: rec.status === 'satisfied' ? 'This card is already satisfied. Dares are closed.' : 'This card is not open right now.' });
  }
  if ((rec.dares || []).length >= 20) return send(res, 409, { error: 'This card has enough dares already.' });

  const dare = { id: id(), text, createdAt: now(), status: 'pending' };
  rec.dares = [...(rec.dares || []), dare];
  await saveDemand(rec);
  return send(res, 201, { demand: publicView(rec) });
}

async function respondDare(req, res, did, dareId) {
  dropBoardCache();
  const body = await parseBody(req);
  const action = body.action === 'accept' ? 'accepted' : body.action === 'decline' ? 'declined' : null;
  if (!action) return send(res, 400, { error: 'Say accept or decline.' });
  const rec = await loadDemand(did);
  if (!rec) return send(res, 404, { error: 'Not found.' });
  if (!body.ownerToken || sha(body.ownerToken) !== rec.ownerTokenHash) {
    return send(res, 403, { error: 'Only the person who posted this card can answer a dare.' });
  }
  if (rec.status !== 'open') return send(res, 409, { error: 'This card is already satisfied.' });
  const dare = (rec.dares || []).find((d) => d.id === dareId);
  if (!dare) return send(res, 404, { error: 'Dare not found.' });
  dare.status = action;
  dare.answeredAt = now();
  await saveDemand(rec);
  return send(res, 200, { demand: publicView(rec) });
}

async function deleteDemand(req, res, did) {
  dropBoardCache();
  const body = await parseBody(req);
  const rec = await loadDemand(did);
  if (!rec) return send(res, 404, { error: 'Not found.' });
  if (!body.ownerToken || sha(body.ownerToken) !== rec.ownerTokenHash) {
    return send(res, 403, { error: 'Only the person who posted this card can take it down.' });
  }
  rec.deletedAt = now();
  rec.status = 'deleted';
  rec.name = 'Removed';
  rec.purpose = 'This card was taken down by the person who posted it.';
  rec.reason = '';
  rec.payee = { type: 'upi', upiId: 'removed' };
  rec.dares = [];
  rec.contributions = [];
  await saveDemand(rec);
  return send(res, 200, { ok: true });
}

async function contribute(req, res, did) {
  dropBoardCache();
  if (!(await underRateLimit(req))) {
    return send(res, 429, { error: 'Too many contributions from here in the last hour. Try again later.' });
  }
  const body = await parseBody(req);
  const rec = await loadDemand(did);
  if (!rec) return send(res, 404, { error: 'Not found.' });
  if (rec.status !== 'open') {
    return send(res, 409, { error: rec.status === 'satisfied' ? 'This one is already satisfied.' : 'This card is not open right now.' });
  }

  const amount = Math.round(Number(body.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > 1000000) {
    return send(res, 400, { error: 'Contribution must be between 1 and 10,00,000.' });
  }
  const left = rec.amount - raisedOf(rec);
  if (left <= 0) return send(res, 409, { error: 'This one is already covered.' });
  if (amount > left) return send(res, 400, { error: 'That is more than what is left on this card. It only needs ' + left + '.' });

  const mode = body.mode === 'name' ? 'name' : body.mode === 'photo' ? 'photo' : 'anon';
  const credit = { mode };
  if (mode !== 'anon') {
    credit.name = clean(body.creditName, 40);
    if (!credit.name) return send(res, 400, { error: 'Add the name you want shown, or pick anonymous.' });
  }

  const proof = checkedImage(body.proof, MAX_QR_BYTES);
  if (proof.error) return send(res, 400, { error: proof.error.indexOf('over') > -1 ? 'That screenshot is over 2 MB.' : 'Attach a real PNG, JPG or WebP screenshot of the payment. Without it the contribution cannot count.' });

  const cid = id();
  const ext = IMAGE_TYPES[proof.type];
  const proofBlob = await put(`proof/${did}-${cid}.${ext}`, proof.buf, {
    access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: proof.type,
  });
  if (mode === 'photo') {
    const img = checkedImage(body.photo, MAX_PHOTO_BYTES);
    if (!img.error) {
      const blob = await put(`credit/${did}-${cid}.${IMAGE_TYPES[img.type]}`, img.buf, {
        access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: img.type,
      });
      credit.photoUrl = blob.url;
    }
  }

  const contribution = {
    id: cid, createdAt: now(), amount, credit,
    proofUrl: proofBlob.url, status: 'pending',
  };
  rec.contributions = [...(rec.contributions || []), contribution];
  await saveDemand(rec);
  return send(res, 201, { demand: publicView(rec), contributionId: cid });
}

async function respondContribution(req, res, did, cid) {
  dropBoardCache();
  const body = await parseBody(req);
  const action = body.action === 'confirm' ? 'confirmed' : body.action === 'reject' ? 'rejected' : null;
  if (!action) return send(res, 400, { error: 'Say confirm or reject.' });
  const rec = await loadDemand(did);
  if (!rec) return send(res, 404, { error: 'Not found.' });
  if (!body.ownerToken || sha(body.ownerToken) !== rec.ownerTokenHash) {
    return send(res, 403, { error: 'Only the person who posted this card can confirm a contribution.' });
  }
  const c = (rec.contributions || []).find((x) => x.id === cid);
  if (!c) return send(res, 404, { error: 'Contribution not found.' });
  if (rec.status === 'satisfied') return send(res, 409, { error: 'This one is already satisfied.' });
  if (c.status !== 'pending') return send(res, 409, { error: 'That contribution is already answered.' });

  c.status = action;
  c.confirmedAt = now();
  if (action === 'confirmed' && raisedOf(rec) >= rec.amount) {
    rec.status = 'satisfied';
    rec.closedAt = now();
    rec.dares = (rec.dares || []).map((d) => (d.status === 'pending' ? { ...d, status: 'closed' } : d));
  }
  await saveDemand(rec);
  return send(res, 200, { demand: publicView(rec) });
}

async function reportDemand(req, res, did) {
  dropBoardCache();
  if (!(await underRateLimit(req))) {
    return send(res, 429, { error: 'Too many reports from here in the last hour. Try again later.' });
  }
  const rec = await loadDemand(did);
  if (!rec || rec.status === 'deleted') return send(res, 404, { error: 'Not found.' });
  const iph = sha(ipOf(req)).slice(0, 24);
  if (iph === rec.ipHash) return send(res, 400, { error: 'You posted this card. Use your own link to take it down.' });

  /* one blob per reporter: no read-modify-write race between simultaneous reports */
  await put(`reports/${did}-${iph}.json`, JSON.stringify({ at: now() }), {
    access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 0,
  });
  const { blobs } = await list({ prefix: `reports/${did}-`, limit: 1000 });
  const distinct = blobs.length;

  if (distinct >= 3 && rec.status === 'open') {
    rec.status = 'hidden';
    rec.hiddenAt = now();
    await saveDemand(rec);
  }
  return send(res, 200, { ok: true, reports: distinct, status: rec.status === 'hidden' ? 'hidden' : rec.status, demand: publicView(rec) });
}

async function restoreDemand(req, res, did) {
  dropBoardCache();
  const body = await parseBody(req);
  const rec = await loadDemand(did);
  if (!rec) return send(res, 404, { error: 'Not found.' });
  if (!body.ownerToken || sha(body.ownerToken) !== rec.ownerTokenHash) {
    return send(res, 403, { error: 'Only the person who posted this card can put it back.' });
  }
  try {
    const { blobs } = await list({ prefix: `reports/${did}-`, limit: 1000 });
    if (blobs.length) await del(blobs.map((b) => b.url));
  } catch { /* the card still comes back even if clearing reports fails */ }
  rec.hiddenAt = null;
  if (rec.status === 'hidden') rec.status = 'open';
  await saveDemand(rec);
  return send(res, 200, { demand: publicView(rec) });
}

/* ---------- router ---------- */

module.exports = async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('x-content-type-options', 'nosniff');

  const url = new URL(req.url, 'http://x');
  let path = url.searchParams.get('path') || url.pathname.replace(/^\/api\/?/, '');
  path = path.replace(/^\/+|\/+$/g, '');
  const parts = path ? path.split('/') : [];

  try {
    if (req.method === 'GET' && parts[0] === 'demands' && parts.length === 1) {
      const status = url.searchParams.get('status');
      const want = status === 'satisfied' ? 'satisfied' : status === 'open' ? 'open' : null;
      const fresh = url.searchParams.get('fresh') === '1';
      const { rows, cached } = await boardRows(fresh);
      res.setHeader('x-board-cache', cached ? 'hit' : 'miss');
      return send(res, 200, { demands: want ? rows.filter((d) => d.status === want) : rows });
    }
    if (req.method === 'POST' && parts[0] === 'demands' && parts.length === 1) {
      return await createDemand(req, res);
    }
    if (parts[0] === 'demands' && parts[1]) {
      const did = parts[1];
      if (req.method === 'GET' && parts.length === 2) {
        const rec = await loadDemand(did);
        if (!rec) return send(res, 404, { error: 'Not found.' });
        return send(res, 200, { demand: publicView(rec) });
      }
      if (req.method === 'POST' && parts[2] === 'dare' && parts.length === 3) {
        return await addDare(req, res, did);
      }
      if (req.method === 'POST' && parts[2] === 'dare' && parts[3] && parts[4] === 'respond') {
        return await respondDare(req, res, did, parts[3]);
      }
      if (req.method === 'DELETE' && parts.length === 2) {
        return await deleteDemand(req, res, did);
      }
      if (req.method === 'POST' && parts[2] === 'report' && parts.length === 3) {
        return await reportDemand(req, res, did);
      }
      if (req.method === 'POST' && parts[2] === 'restore' && parts.length === 3) {
        return await restoreDemand(req, res, did);
      }
      if (req.method === 'POST' && parts[2] === 'contribute' && parts.length === 3) {
        return await contribute(req, res, did);
      }
      if (req.method === 'POST' && parts[2] === 'contrib' && parts[3] && parts[4] === 'respond') {
        return await respondContribution(req, res, did, parts[3]);
      }
    }
    return send(res, 404, { error: 'No such route.' });
  } catch (err) {
    return send(res, 500, { error: 'Something broke on our side. Try again.', detail: String(err && err.message || err).slice(0, 200) });
  }
};
