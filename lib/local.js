/* On your own computer: the same two calls as Vercel Blob, kept as files in the local-data folder. */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), DIR = path.join(__dirname, '..', 'local-data');
const file = p => path.join(DIR, p.replace(/[^a-z0-9.-]+/gi, '_')), tag = b => '"' + crypto.createHash('sha1').update(b).digest('hex') + '"', old = f => { try { return fs.readFileSync(f); } catch (e) { return null; } };
exports.get = async (p, o = {}) => { const b = old(file(p)); if (!b) return null; const etag = tag(b); return o.ifNoneMatch === etag ? { statusCode: 304, blob: { etag } } : { statusCode: 200, stream: new Response(b).body, blob: { etag } }; };
exports.put = async (p, body, o = {}) => {
  fs.mkdirSync(DIR, { recursive: true }); const f = file(p), b = old(f);
  if (o.ifMatch && (!b || tag(b) !== o.ifMatch)) throw new Error('Precondition failed'); if (!o.ifMatch && b && !o.allowOverwrite) throw new Error('already exists');
  try { fs.writeFileSync(f + '.tmp', body); fs.renameSync(f + '.tmp', f); } catch (e) { fs.writeFileSync(f, body); }
  return { etag: tag(Buffer.from(body)) };
};
