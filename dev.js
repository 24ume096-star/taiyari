/* Runs the site on your own computer: node dev.js
   Needs only Node 18 or newer. Progress is saved in the local-data folder. Only this computer can open it. */
if (+process.versions.node.split('.')[0] < 18) { console.log('Node 18 ya usse naya chahiye. nodejs.org se naya version lo.'); process.exit(1); }
process.env.TAIYARI_LOCAL = '1'; delete process.env.VERCEL;
const http = require('node:http'), net = require('node:net'), fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const handler = require('./api/index.js'), PUB = path.join(__dirname, 'public'), TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const HEAD = Object.fromEntries(require('./vercel.json').headers[0].headers.map(h => [h.key, h.value]));
const server = http.createServer((req, res) => {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')) { res.statusCode = 403; return res.end(); }
  for (const k in HEAD) res.setHeader(k, HEAD[k]);
  if (/^\/api(\/|\?|$)/.test(req.url)) return handler(req, res);
  let p = '/'; try { p = decodeURIComponent(req.url.split('?')[0]); } catch (e) {} const f = path.join(PUB, p === '/' ? 'index.html' : p);
  if (f !== PUB && !f.startsWith(PUB + path.sep)) { res.statusCode = 404; return res.end(); }
  fs.readFile(f, (e, b) => { if (e) { res.statusCode = 404; return res.end('Yeh page nahi hai.'); } res.setHeader('content-type', TYPE[path.extname(f)] || 'application/octet-stream'); res.setHeader('cache-control', 'no-store'); res.end(b); });
});
const taken = port => new Promise(ok => { const s = net.connect(port, 'localhost'); s.on('connect', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); setTimeout(() => { s.destroy(); ok(false); }, 800); });
(async () => {
  let port = +process.env.PORT || 3000; while (await taken(port)) port++;
  server.on('error', e => { console.log('Server shuru nahi hua: ' + e.message); process.exit(1); });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}`; console.log(`\n  Taiyari chal raha hai: ${url}\n  Band karne ke liye Ctrl + C\n`);
    if (process.argv.includes('--no-open')) return;
    const [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try { const x = spawn(c, a, { detached: true, stdio: 'ignore' }); x.on('error', () => {}); x.unref(); } catch (e) {}
  });
})();
