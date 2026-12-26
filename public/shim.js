/* Runs before the app on its own website. Gives the app the same tools it has inside Claude (saved data, agent, downloads,
   dictation), backed by this site's own server, and shows the login screen. */
(() => {
  const LS = 'taiyari.unsent', isObj = x => x && typeof x === 'object' && !Array.isArray(x), copy = x => JSON.parse(JSON.stringify(x));
  const merge = (a, b) => { if (!isObj(b)) return b; const o = isObj(a) ? { ...a } : {}; for (const k in b) o[k] = isObj(b[k]) ? merge(o[k], b[k]) : b[k]; return o; };
  const store = { get: () => { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { return []; } }, set: v => { try { v.length ? localStorage.setItem(LS, JSON.stringify(v)) : localStorage.removeItem(LS); } catch (e) {} } };
  async function api(path, data, o = {}) {
    let r; try { r = await fetch('/api/' + path, data === undefined ? { cache: 'no-store', ...o } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), ...o }); } catch (e) { throw { code: e && e.name === 'AbortError' ? 'cancelled' : 'unavailable' }; }
    let j = {}; try { j = await r.json(); } catch (e) {} if (r.ok) return j; if (r.status === 401 && isOpen) gate('login'); throw { code: j.code || 'unavailable', status: r.status };
  }

  /* ---------- saved data ---------- */
  let docs = {}, ver = 0, opened, isOpen = false; const open = new Promise(r => { opened = r; }), subs = {}, queue = []; let timer = 0, busy = null, n = 0;
  const key = p => p.replace(/^data\/users\/me\//, ''), snap = k => ({ id: k.split('/').pop(), exists: k in docs, data: () => k in docs ? copy(docs[k]) : undefined, metadata: { fromCache: false, hasPendingWrites: queue.some(o => o.p === k) } });
  const tell = k => (subs[k] || []).forEach(f => setTimeout(() => f(snap(k)), 0));
  /* Take the server's copy, then lay anything not yet sent on top of it. */
  function adopt(d, v) { const old = docs; docs = d; ver = v; for (const o of [...(busy || []), ...queue]) docs[o.p] = o.set ? copy(o.d) : merge(docs[o.p] || {}, o.d); for (const k of new Set([...Object.keys(old), ...Object.keys(docs), ...Object.keys(subs)])) if (JSON.stringify(old[k]) !== JSON.stringify(docs[k])) tell(k); }
  const keep = () => store.set([...(busy || []), ...queue].map(({ id, p, set, d }) => ({ id, p, set, d })));
  function write(p, d, set) {
    const k = key(p); if (k === 'next') return Promise.resolve(); d = copy(d); docs[k] = set ? d : merge(docs[k] || {}, d); tell(k);
    return new Promise((ok, no) => { queue.push({ id: Date.now() + '-' + ++n, p: k, set: !!set, d, ok, no }); keep(); clearTimeout(timer); timer = setTimeout(flush, 1500); });
  }
  async function flush(leaving) {
    clearTimeout(timer); if (busy || !queue.length || !isOpen) return; busy = queue.splice(0);
    try { const r = await api('save', { v: ver, ops: busy.map(({ p, set, d }) => ({ p, set, d })) }, leaving === true ? { keepalive: true } : {}), b = busy; busy = null; ver = r.v; if (r.docs) adopt(r.docs, r.v); keep(); b.forEach(o => o.ok && o.ok()); }
    catch (e) { const b = busy; busy = null; if (e.code === 'slow' || e.code === 'login') { queue.unshift(...b); keep(); if (e.code === 'slow') { b.forEach(o => o.ok && o.ok()); timer = setTimeout(flush, 3e5); return; } } else { store.set([...store.get().filter(o => !b.some(x => x.p === o.p)), ...b.map(({ id, p, set, d }) => ({ id, p, set, d }))]); b.forEach(o => o.no && o.no({ code: 'unavailable' })); } }
    if (queue.length) timer = setTimeout(flush, 1500);
  }
  const refresh = async () => { if (!isOpen || busy || queue.length) return; try { const r = await api('state?v=' + ver); if (r.docs) adopt(r.docs, r.v); } catch (e) {} };
  let synced = 0; const auto = () => { if (isOpen && ((docs.profile || {}).lc || (docs.projects || {}).p) && Date.now() - synced > 6e5) { synced = Date.now(); T.sync(false).catch(() => {}); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(true); else refresh().then(auto); }); addEventListener('pagehide', () => flush(true)); addEventListener('online', () => flush()); setInterval(() => { if (!document.hidden) refresh(); }, 24e4);
  const db = { doc: p => { const k = key(p); return { path: p, get: async () => { await open; return snap(k); }, set: d => write(p, d, true), update: d => write(p, d, false), onSnapshot: f => { (subs[k] = subs[k] || []).push(f); open.then(() => f(snap(k))); return () => { subs[k] = subs[k].filter(x => x !== f); }; } }; } };
  async function enter() { const r = await api('state'); docs = r.docs; ver = r.v; const old = store.get(); for (const o of old) { docs[o.p] = o.set ? copy(o.d) : merge(docs[o.p] || {}, o.d); queue.push(o); } isOpen = true; opened(); shut(); if (queue.length) flush(); auto(); T.keys().catch(() => {}); }

  /* ---------- agent ---------- */
  const shrink = f => new Promise((ok, no) => { const u = URL.createObjectURL(f), i = new Image(); i.onload = () => { const s = Math.min(1, 1600 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = Math.round(i.width * s); c.height = Math.round(i.height * s); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', .85)); }; i.onerror = () => no({ code: 'image_rejected' }); i.src = u; });
  async function sample(input, o = {}) {
    await open;
    const msgs = (typeof input === 'string' ? [{ role: 'user', content: input }] : copy(input)), tools = (o.tools || []).map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })), images = o.images ? await Promise.all([...o.images].map(shrink)) : undefined;
    if (msgs.length > 1 && msgs[0].role === 'user') msgs[0].role = 'system';
    for (let i = 0; i < 8; i++) {
      const r = await api('ai', { messages: msgs, tools, images }, { signal: o.signal });
      if (!r.calls || !r.calls.length) { if (o.onText) o.onText({ text: r.text, delta: r.text }); if (!r.text) throw { code: 'unavailable' }; return { text: r.text, truncated: !!r.truncated }; }
      msgs.push({ role: 'assistant', content: r.text || '', tool_calls: r.calls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })) });
      for (const c of r.calls) { let out; try { const t = (o.tools || []).find(x => x.name === c.name); if (!t) throw new Error('no such tool'); out = await t.execute(JSON.parse(c.args || '{}'), { signal: o.signal }); } catch (e) { out = { error: String((e && e.message) || e) }; } msgs.push({ role: 'tool', tool_call_id: c.id, content: typeof out === 'string' ? out : JSON.stringify(out ?? null).slice(0, 20000) }); }
    }
    throw { code: 'unavailable' };
  }
  sample.json = async (p, o) => { const t = (await sample(p, o)).text.replace(/```(?:json)?/g, ''), a = t.search(/[[{]/), b = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}')); try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { throw { code: 'invalid_json', text: t }; } };
  let info = null; sample.limits = async () => { await open; if (!info) await T.keys().catch(() => {}); return { tools: { maxCount: 20 }, ...(info && info.eyes ? { images: { maxCount: 3 } } : {}), webSearch: false }; };

  /* ---------- speech and files, with the browser's own features ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; let dict = null;
  if (SR) { let r = null; const cb = {}; dict = { onPartial: f => { cb.p = f; }, onFinal: f => { cb.f = f; }, onState: f => { cb.s = f; }, stop: async () => { if (r) r.stop(); }, start: () => new Promise((ok, no) => { r = new SR(); r.lang = 'en-IN'; r.continuous = true; r.interimResults = true; r.onstart = () => { cb.s && cb.s({ state: 'listening' }); ok(); }; r.onerror = e => no({ code: e.error === 'not-allowed' ? 'not_granted' : 'dismissed' }); r.onend = () => { cb.s && cb.s({ state: 'idle', reason: 'stopped' }); r = null; }; r.onresult = e => { let live = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) cb.f && cb.f({ text: x[0].transcript.trim() }); else live += x[0].transcript; } if (live && cb.p) cb.p({ text: live }); }; r.start(); }) }; }
  const downloads = { save: async ({ filename, data }) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: /\.ics$/.test(filename) ? 'text/calendar' : 'application/json' })); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); return { status: 'saved' }; } };
  window.claude = { use: async n => ({ db, user: { id: async () => 'me' }, sample, downloads, dictation: dict })[n] || null };
  const T = window.TAIYARI = {
    settle: async () => { for (let i = 0; i < 40 && (busy || queue.length); i++) { flush(); await new Promise(r => setTimeout(r, 150)); } },
    sync: async force => { await T.settle(); synced = Date.now(); const r = await api('sync', { force: !!force }); adopt(r.docs, r.v); return r.n; },
    keys: async () => (info = await api('keys')), setKey: async (key, model) => (info = await api('keys', { key, model })),
    logout: async () => { await T.settle(); await api('logout', {}).catch(() => {}); store.set([]); location.reload(); }
  };

  /* ---------- login ---------- */
  const SAY = { badpw: 'Password galat hai.', wait: 'Bahut baar try kiya. 10 minute baad aao.', short: 'Kam se kam 8 akshar.', taken: 'Password pehle se bana hua hai. Usse login karo.', badlink: 'Yeh setup link sahi nahi hai.', nosetup: 'App abhi set nahi hua. Setup link se kholo.', unavailable: 'Server se jawab nahi aaya. Dobara try karo.' };
  let el = null; const shut = () => { if (el) { el.remove(); el = null; document.documentElement.style.overflow = ''; } };
  function gate(mode, msg) {
    if (!document.body) return addEventListener('DOMContentLoaded', () => gate(mode, msg)); if (!el) { el = document.createElement('div'); el.id = 'gate'; document.body.append(el); document.documentElement.style.overflow = 'hidden'; }
    const mk = mode === 'setup', off = mode === 'nosetup';
    el.innerHTML = `<style>#gate{position:fixed;inset:0;z-index:100;background:var(--wall);color:var(--ink);display:grid;place-items:center;padding:20px;overflow:auto}#gate .c{width:min(380px,100%);background:var(--paper);border-radius:8px;overflow:hidden;box-shadow:0 5px 0 var(--under),0 6px 0 var(--line)}#gate .t{height:26px;background:var(--bind)}#gate form{padding:18px 20px 24px;display:grid;gap:14px}#gate h1{font-size:44px;color:var(--blue)}#gate .H{min-height:21px}</style><div class="c"><div class="t"></div><form><h1>Taiyari</h1><p>${off ? 'App abhi set nahi hua. Jo setup link mila hai, usse kholo.' : mk ? 'Apna password banao. Isi se har phone par tumhara data khulega.' : 'Apna password daalo.'}</p>${off ? '' : `<input type="text" name="username" value="taiyari" autocomplete="username" hidden><label>Password<input id="gp" type="password" name="password" minlength="${mk ? 8 : 1}" required autocomplete="${mk ? 'new-password' : 'current-password'}"></label>${mk ? '<label>Password dobara<input id="gq" type="password" required autocomplete="new-password"></label>' : ''}<button class="btn go">${mk ? 'Password banao aur kholo' : 'Kholo'}</button><p class="H sm" role="alert"></p>`}</form></div>`;
    const f = el.querySelector('form'), out = el.querySelector('.H'); if (out && msg) out.textContent = msg; const first = el.querySelector('#gp'); if (first) first.focus();
    f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('button'), pw = f.querySelector('#gp').value; if (mk && pw !== f.querySelector('#gq').value) { out.textContent = 'Dono password alag hain.'; return; } b.disabled = true; out.textContent = ''; try { await api(mk ? 'setup' : 'login', mk ? { code, pw } : { pw }); history.replaceState(null, '', location.pathname); if (isOpen) { shut(); await refresh(); flush(); } else await enter(); } catch (x) { if (el) { const o = el.querySelector('.H'); if (o) o.textContent = SAY[x.code] || SAY.unavailable; if (x.code === 'taken') return gate('login', SAY.taken); b.disabled = false; } } };
  }
  const code = (location.hash.match(/^#setup=([a-f0-9]{20,})$/) || [])[1];
  (async () => { for (let i = 0; ; i++) { try { const m = await api('me'); T.local = !!m.local; if (m.in) return await enter(); return gate(m.set ? 'login' : code ? 'setup' : 'nosetup'); } catch (e) { if (i > 4) return; await new Promise(r => setTimeout(r, 1500 * (i + 1))); } } })();
})();
