/* The one server function. Everything except me, login, setup, the private feed and the daily job needs a signed-in session. */
const crypto = require('node:crypto'), S = require('../lib/store.js'), C = require('../lib/core.js'), CFG = require('../lib/config.js');
/* Personal starting data comes from the private TAIYARI_SEED variable, never from the repo. */
const SEED = (() => { const s = require('../lib/seed.json'); try { return { ...s, ...JSON.parse(process.env.TAIYARI_SEED || '{}') }; } catch (e) { console.error('TAIYARI_SEED is not valid JSON'); return s; } })();
const AI = 'https://api.tokenfactory.nebius.com/v1';
const sha = x => crypto.createHash('sha256').update(String(x)).digest('hex'), same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const hash = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex'), err = (status, code) => Object.assign(new Error(code), { status, code });
const DAYS = 180, tries = new Map();
function throttle(ip) { const t = Date.now(), L = (tries.get(ip) || []).filter(x => t - x < 6e5); if (L.length >= 8) throw err(429, 'wait'); L.push(t); tries.set(ip, L); if (tries.size > 500) tries.clear(); }

/* Started with dev.js on your own computer: no password, because that server answers only this machine. */
const LOCAL = process.env.TAIYARI_LOCAL === '1' && !process.env.VERCEL;
const cookie = req => (String(req.headers.cookie || '').match(/(?:^|;\s*)ty=([^;]+)/) || [])[1];
const sign = (key, exp) => `${exp}.${crypto.createHmac('sha256', key).update('taiyari.' + exp).digest('hex')}`;
const claimed = s => !!(s && s.data.owner && s.data.owner.setup === CFG.SETUP);
async function secret() { const m = S.mem[S.SECRET]; return claimed(m) ? m : S.latest(S.SECRET); }
async function session(req) {
  if (LOCAL) { if (!await S.latest(S.STATE)) await S.write(S.STATE, { v: 1, at: new Date().toISOString(), docs: SEED }); return (await S.latest(S.SECRET)) || S.write(S.SECRET, { keys: {} }); }
  const c = cookie(req); if (!c) return null; const s = await secret(); if (!claimed(s)) return null; const exp = +c.split('.')[0]; return exp > Date.now() && same(c, sign(s.data.session, exp)) ? s : null; }
function login(req, res, s) { const exp = Date.now() + DAYS * 864e5, tls = String(req.headers['x-forwarded-proto'] || '').startsWith('https'); res.setHeader('set-cookie', `ty=${sign(s.data.session, exp)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${tls ? '; Secure' : ''}`); }
async function body(req) { if (req.body !== undefined && req.body !== null) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body; const c = []; for await (const x of req) c.push(x); return JSON.parse(Buffer.concat(c).toString() || '{}'); }

const NAMES = new Set(['profile', 'solves', 'days', 'cs', 'tasks', 'companies', 'hacks', 'projects', 'notes', 'chat', 'live', 'study', 'job']);
async function sync(force, must) {
  const cur = (await S.latest(S.STATE)) || (() => { throw err(409, 'nosetup'); })(), at = Date.parse(((cur.data.docs || {}).live || {}).at || 0);
  if (!force && Date.now() - at < 3e5) return { state: cur.data, n: 0 };
  const f = await C.look(cur.data.docs); let dev = null; if ((cur.data.docs['feed/devpost'] || {}).at !== C.today()) dev = await C.devpost().catch(() => null);
  let n = 0; const r = await S.mutate(x => { n = C.apply(x.docs, f, S.merge); if (dev) x.docs['feed/devpost'] = dev; }, { must }); return { state: r.state, n };
}

/* ---------- Nebius Token Factory, OpenAI style ---------- */
const PREF = [/DeepSeek-V4\.1-Flash/i, /DeepSeek-V4/i, /Qwen3-235B.*Instruct/i, /Qwen3\.?\d*-.*(Instruct|A\d+B)/i, /DeepSeek-V3/i, /Llama-3\.3-70B/i, /gpt-oss-120b/i, /Instruct/i], EYES = /(-VL|vision|gemma-3)/i, NOT = /(embed|bge|e5-|guard|flux|sdxl|stable|image|rerank|whisper|base$)/i;
let list = { key: '', at: 0, ids: [] };
async function models(key) {
  if (list.key === sha(key) && Date.now() - list.at < 36e5) return list.ids;
  const r = await fetch(AI + '/models', { headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(12000) }); if (r.status === 401 || r.status === 403) throw err(400, 'badkey'); if (!r.ok) throw err(502, 'unavailable');
  const ids = ((await r.json()).data || []).map(x => x.id).filter(x => !NOT.test(x)); list = { key: sha(key), at: Date.now(), ids }; return ids;
}
const pick = (ids, eyes) => eyes ? ids.find(x => EYES.test(x)) : PREF.map(p => ids.find(x => p.test(x) && !EYES.test(x))).find(Boolean) || ids[0];
const keyOf = s => process.env.NEBIUS_API_KEY || (s.data.keys || {}).nebius || '';
async function keyInfo(s) { const k = keyOf(s); if (!k) return { nebius: false }; const m = (s.data.keys || {}).model || ''; try { const ids = await models(k); return { nebius: true, pick: m, model: ids.includes(m) ? m : pick(ids), eyes: !!pick(ids, true), models: ids }; } catch (e) { return { nebius: true, pick: m, model: m, eyes: false, models: [], err: e.code }; } }
async function ai(s, b) {
  const k = keyOf(s); if (!k) throw err(400, 'nokey'); const ids = await models(k), img = Array.isArray(b.images) && b.images.length ? b.images.slice(0, 3) : null, own = (s.data.keys || {}).model;
  const model = img ? pick(ids, true) : ids.includes(own) ? own : pick(ids); if (!model) throw err(400, 'image_rejected');
  const messages = (b.messages || []).slice(-60); if (img) { const u = messages[messages.length - 1]; u.content = [{ type: 'text', text: String(u.content) }, ...img.filter(x => /^data:image\/(png|jpeg|webp);base64,/.test(x)).map(url => ({ type: 'image_url', image_url: { url } }))]; }
  const r = await fetch(AI + '/chat/completions', { method: 'POST', headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: JSON.stringify({ model, messages, temperature: .4, max_tokens: 2000, ...(b.tools && b.tools.length && !img ? { tools: b.tools.slice(0, 20), tool_choice: 'auto' } : {}) }), signal: AbortSignal.timeout(55000) });
  if (!r.ok) throw r.status === 401 || r.status === 403 ? err(400, 'badkey') : r.status === 402 ? err(400, 'nocredit') : r.status === 429 ? err(429, 'rate_limited') : err(502, 'unavailable');
  const c = ((await r.json()).choices || [])[0] || {}, m = c.message || {}; return { text: String(m.content || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim(), calls: (m.tool_calls || []).map(x => ({ id: x.id, name: x.function.name, args: x.function.arguments })), truncated: c.finish_reason === 'length', model };
}

async function route(req, res) {
  const u = new URL(req.url, 'http://x'), path = (u.pathname.replace(/^\/api\/?/, '').replace(/^index$/, '') || u.searchParams.get('route') || '').replace(/\/$/, ''), post = req.method === 'POST', ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || 'x').split(',')[0], home = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
  if (post) { if (!/json/.test(req.headers['content-type'] || '')) throw err(415, 'json'); const o = req.headers.origin; if (o && new URL(o).host !== (req.headers['x-forwarded-host'] || req.headers.host)) throw err(403, 'origin'); }
  if (path === 'me') { const s = await session(req); return { in: !!s, set: s ? true : claimed(await secret()), ...(LOCAL ? { local: true } : {}) }; }
  if (path === 'setup' && post) {
    throttle(ip); const b = await body(req); if (!same(sha(b.code), CFG.SETUP)) throw err(403, 'badlink'); if (String(b.pw || '').length < 8) throw err(400, 'short');
    let s = await S.latest(S.SECRET); if (claimed(s)) throw err(409, 'taken'); const salt = crypto.randomBytes(16).toString('hex');
    s = await S.write(S.SECRET, { ...(s ? s.data : {}), owner: { salt, hash: hash(b.pw, salt), setup: CFG.SETUP }, session: crypto.randomBytes(32).toString('hex') }, s ? s.etag : undefined);
    if (!await S.latest(S.STATE)) await S.write(S.STATE, { v: 1, at: new Date().toISOString(), docs: SEED }); login(req, res, s); return { ok: true };
  }
  if (path === 'login' && post) { throttle(ip); const b = await body(req), s = await S.latest(S.SECRET); if (!claimed(s)) throw err(409, 'nosetup'); if (!same(hash(b.pw, s.data.owner.salt), s.data.owner.hash)) throw err(403, 'badpw'); tries.delete(ip); login(req, res, s); return { ok: true }; }
  if (path === 'logout' && post) { res.setHeader('set-cookie', 'ty=; Path=/; HttpOnly; Max-Age=0'); return { ok: true }; }
  if (path === 'cron') { if (!claimed(await secret())) return { ok: true, idle: true }; const cur = await S.latest(S.STATE); if (cur && Date.now() - Date.parse((cur.data.docs.live || {}).at || 0) > 18e5) await sync(true, true); return { ok: true }; }
  const m = path.match(/^(feed|health)\/([a-f0-9]{32,64})$/);
  if (m) {
    if (!same(sha(m[2]), CFG.FEED)) throw err(404, 'none');
    if (m[1] === 'health') { const [lc, dev, w] = await Promise.all([C.leetcode('leetcode'), C.devpost().then(x => x ? x.items.length : 0).catch(e => 'fail ' + e.name), S.latest('taiyari/health.json').then(async c => { const n = { n: ((c && c.data.n) || 0) + 1 }; await S.write('taiyari/health.json', n, c ? c.etag : undefined); delete S.mem['taiyari/health.json']; const b = await S.latest('taiyari/health.json'); return b.data.n === n.n ? 'ok' : 'stale'; }).catch(e => 'fail ' + e.name + ' ' + String(e.message).slice(0, 120))]); const st = await S.latest(S.STATE).then(c => c ? { v: c.data.v, m: c.data.m, kb: Math.round(JSON.stringify(c.data).length / 1024), tag: /^W\//.test(c.etag) ? 'weak' : typeof c.etag } : 'none').catch(e => 'fail ' + e.name + ' ' + String(e.message).slice(0, 160)); const sy = await sync(true, true).then(r => 'ok v' + r.state.v).catch(e => `fail ${e.status || ''} ${e.name} ${String(e.message).slice(0, 160)} ${String(e.stack).split('\n').slice(1, 3).map(x => x.trim().replace(/\(.*\//, '(')).join(' < ')}`); return { state: st, sync: sy, store: w, leetcode: lc.err || 'ok ' + lc.total, devpost: dev, set: claimed(await secret()), seed: sha(process.env.TAIYARI_SEED || '').slice(0, 12), today: C.today() }; }
    if (!claimed(await secret())) return { text: `Taiyari abhi set nahi hua. Setup link se password banao.\n${home}` };
    const q = u.searchParams;
    if (q.has('add')) { const x = C.hack(q.get('add')); if (!x) throw err(400, 'bad'); let ok = false; await S.mutate(d => (ok = C.addHack(d.docs, x)), { must: true }); return { added: ok }; }
    if (q.has('checked')) { await S.mutate(d => { const f = d.docs['feed/hackathons'] = d.docs['feed/hackathons'] || {}; if (f.at === C.today()) return false; f.at = C.today(); }, { must: true }); return { ok: true }; }
    const r = await sync(false, true); return q.get('list') === 'hackathons' ? { known: C.known(r.state.docs) } : { text: C.brief(r.state.docs, home) };
  }
  const s = await session(req); if (!s) throw err(401, 'login');
  if (path === 'state') { const c = await S.latest(S.STATE); if (!c) throw err(409, 'nosetup'); return +u.searchParams.get('v') === c.data.v ? { v: c.data.v } : { v: c.data.v, docs: c.data.docs }; }
  if (path === 'save' && post) {
    const b = await body(req), ops = (Array.isArray(b.ops) ? b.ops : []).filter(o => NAMES.has(o.p) && S.isObj(o.d)).slice(0, 200); if (!ops.length) throw err(400, 'empty'); if (JSON.stringify(ops).length > 1e6) throw err(413, 'big');
    const r = await S.mutate(x => { for (const o of ops) x.docs[o.p] = o.set ? o.d : S.merge(x.docs[o.p] || {}, o.d); }, { must: !!b.must }); return r.base === +b.v ? { v: r.state.v } : { v: r.state.v, docs: r.state.docs };
  }
  if (path === 'sync' && post) { const b = await body(req), r = await sync(!!b.force); return { v: r.state.v, docs: r.state.docs, n: r.n }; }
  if (path === 'keys') {
    if (post) { const b = await body(req), cur = await S.latest(S.SECRET), keys = { ...(cur.data.keys || {}) }; if (b.key) { const k = String(b.key).trim(); if (!/^[\x21-\x7e]{10,2000}$/.test(k)) throw err(400, 'badkey'); await models(k); keys.nebius = k; } if (b.model !== undefined) keys.model = String(b.model || '').slice(0, 120); return keyInfo(await S.write(S.SECRET, { ...cur.data, keys }, cur.etag)); }
    return keyInfo(await S.latest(S.SECRET));
  }
  if (path === 'ai' && post) return ai(await S.latest(S.SECRET), await body(req));
  throw err(404, 'none');
}
module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  try { const r = await route(req, res); if (typeof r.text === 'string' && Object.keys(r).length === 1) { res.setHeader('content-type', 'text/plain; charset=utf-8'); res.statusCode = 200; return res.end(r.text); } res.setHeader('content-type', 'application/json'); res.statusCode = 200; res.end(JSON.stringify(r)); }
  catch (e) { if (!e.status) console.error(e); res.setHeader('content-type', 'application/json'); res.statusCode = e.status || 500; res.end(JSON.stringify({ code: e.code && e.status ? e.code : 'unavailable' })); }
};
