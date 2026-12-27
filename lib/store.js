/* Storage: one private JSON file in the project's own Vercel Blob store (on your own computer: the local-data folder). Every write names the version it replaces
   (ETag), so two devices or the daily job can never overwrite each other by accident. */
const { get, put } = process.env.TAIYARI_LOCAL === '1' && !process.env.VERCEL ? require('./local.js') : require('@vercel/blob');
const STATE = 'taiyari/state.json', SECRET = 'taiyari/secret.json';
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
const merge = (a, b) => { if (!isObj(b)) return b; const o = isObj(a) ? { ...a } : {}; for (const k in b) if (k !== '__proto__') o[k] = isObj(b[k]) ? merge(o[k], b[k]) : b[k]; return o; };
const clone = x => JSON.parse(JSON.stringify(x));
const mem = {};
/* Bigger files come back compressed, and then the tag is marked weak (W/"..."). A write is accepted only with the plain tag. */
const strong = t => String(t || '').replace(/^W\//, '');
const conflict = e => /precondition|already exists|conflict/i.test(`${e && e.name} ${e && e.message}`);

async function read(path, known) {
  const r = await get(path, { access: 'private', useCache: false, ...(known ? { ifNoneMatch: known } : {}) });
  if (!r) return null;
  if (r.statusCode === 304) return mem[path];
  return (mem[path] = { etag: strong(r.blob.etag), data: JSON.parse(await new Response(r.stream).text()) });
}
async function write(path, data, etag) {
  const r = await put(path, JSON.stringify(data), { access: 'private', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60, ...(etag ? { ifMatch: etag } : { allowOverwrite: false }) });
  mem[path] = { etag: r.etag, data }; return mem[path];
}
const latest = path => read(path, mem[path] && mem[path].etag);

/* Change the saved state. fn gets a copy and returns false when nothing changed. Tries again if someone else wrote first.
   The free plan allows 2,000 writes a month and locks the store for 30 days beyond that, so writes slow down near the end. */
async function mutate(fn, { must = false } = {}) {
  for (let i = 0; i < 5; i++) {
    const cur = i === 0 && mem[STATE] ? mem[STATE] : await latest(STATE); if (!cur) throw Object.assign(new Error('not set up'), { code: 'nosetup', status: 409 });
    const next = clone(cur.data), month = new Date().toISOString().slice(0, 7), m = next.m && next.m.month === month ? next.m : { month, w: 0 };
    const out = await fn(next); if (out === false) return { state: cur.data, changed: false };
    if (m.w > 1600 && !must && Date.now() - Date.parse(cur.data.at || 0) < 12e5) throw Object.assign(new Error('slow'), { code: 'slow', status: 429 });
    next.v = (cur.data.v || 0) + 1; next.at = new Date().toISOString(); next.m = { month, w: m.w + 1 };
    try { return { state: (await write(STATE, next, cur.etag)).data, changed: true, base: cur.data.v || 0 }; }
    catch (e) { if (!conflict(e)) throw e; delete mem[STATE]; await new Promise(r => setTimeout(r, 60 + Math.random() * 200)); }
  }
  throw Object.assign(new Error('busy'), { code: 'unavailable', status: 503 });
}
module.exports = { STATE, SECRET, read, write, latest, mutate, merge, clone, isObj, mem };
