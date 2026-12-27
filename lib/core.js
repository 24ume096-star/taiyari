/* What the server works out by itself: solved questions from LeetCode, whether project sites open, the Devpost list, the morning reminder. */
const E = require('./engine.js'), QS = require('./questions.json'), CS = require('./cs.json'), AI = require('./ai.json'), STEPS = require('./steps.json');
const BY = new Map(QS.filter(q => q.s).map(q => [q.s, q])), DIFF = { E: 'Easy', M: 'Medium', H: 'Hard' }, IST = 5.5 * 3600e3;
const UA = 'Mozilla/5.0 (compatible; Taiyari/1.0; personal study tracker)';
const ist = (ms = Date.now()) => new Date(ms + IST).toISOString(), today = () => ist().slice(0, 10), stamp = () => ist().slice(0, 16) + '+05:30';
const vals = o => Object.entries(o || {}).filter(([, v]) => v).map(([id, v]) => ({ id, ...v })), isDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '');
const get = (u, o = {}) => fetch(u, { ...o, headers: { 'user-agent': UA, ...(o.headers || {}) }, signal: AbortSignal.timeout(o.ms || 9000) });

async function leetcode(user) {
  const at = stamp();
  try {
    const r = await get('https://leetcode.com/graphql', { method: 'POST', headers: { 'content-type': 'application/json', referer: 'https://leetcode.com/' }, body: JSON.stringify({ query: 'query($u:String!){recentAcSubmissionList(username:$u,limit:20){titleSlug timestamp}matchedUser(username:$u){submitStatsGlobal{acSubmissionNum{difficulty count}}}}', variables: { u: user } }) });
    const j = await r.json(), d = j.data || {};
    if (!d.matchedUser) return { user, at, err: j.errors || r.ok ? 'LeetCode par yeh username nahi mila' : 'LeetCode se data nahi aaya' };
    const ac = {}; for (const x of d.recentAcSubmissionList || []) { const k = ist(+x.timestamp * 1000).slice(0, 10); if (!ac[x.titleSlug] || ac[x.titleSlug] < k) ac[x.titleSlug] = k; }
    const all = d.matchedUser.submitStatsGlobal.acSubmissionNum.find(x => x.difficulty === 'All');
    return { user, at, err: null, total: all ? all.count : null, ac };
  } catch (e) { return { user, at, err: 'LeetCode se data nahi aaya' }; }
}
const publicSite = u => { try { const x = new URL(u); return x.protocol === 'https:' && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.hostname) && !/(^|\.)(github\.com|localhost|local|internal)$/i.test(x.hostname); } catch (e) { return false; } };
async function site(u) { const t = Date.now(); try { const r = await get(u, { redirect: 'follow' }); if (r.body) r.body.cancel().catch(() => {}); return { ok: r.status < 400, code: r.status, ms: Date.now() - t }; } catch (e) { return { ok: false, code: 0, ms: Date.now() - t }; } }

/* Look things up first, then save, so that a slow site never holds the saved state. */
async function look(docs) {
  const p = docs.profile || {}, user = /^[A-Za-z0-9_.-]{1,40}$/.test(p.lc || '') ? p.lc : null, pr = vals((docs.projects || {}).p).filter(x => publicSite(x.url)).slice(0, 12);
  const [lc, ...s] = await Promise.all([user ? leetcode(user) : null, ...pr.map(x => site(x.url))]);
  return { at: stamp(), lc, site: Object.fromEntries(pr.map((x, i) => [x.id, s[i]])) };
}
/* Put the findings into the state. Returns how many questions were newly ticked. */
function apply(docs, f, merge) {
  const live = merge(docs.live || {}, { at: f.at, ...(f.lc ? { lc: f.lc } : {}) }); live.site = f.site; docs.live = live;
  if (!f.lc || !f.lc.ac || f.lc.user !== (docs.profile || {}).lc) return 0;
  const s = docs.solves || {}, r = E.take(f.lc.ac, { profile: docs.profile, solves: s.q || {} }, s.no, BY, today());
  if (r.fresh + r.again) docs.solves = merge(s, { q: r.q }); return r.fresh + r.again;
}

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/* "Nov 17, 2026 - Jan 12, 2027", "Nov 17 - Dec 31, 2026", "Dec 01 - 31, 2026": the last date. */
function lastDate(s) {
  const y = (String(s).match(/\d{4}/g) || []).pop(), end = String(s).split(/\s+-\s+/).pop(), mo = (end.match(/[A-Z][a-z]{2}/) || String(s).match(/[A-Z][a-z]{2}/) || [])[0], d = (end.replace(/\d{4}/, '').match(/\d{1,2}/) || [])[0];
  return y && mo && d && MON[mo.toLowerCase()] ? `${y}-${String(MON[mo.toLowerCase()]).padStart(2, '0')}-${d.padStart(2, '0')}` : null;
}
async function devpost() {
  const out = [], seen = new Set();
  for (const page of [1, 2]) {
    const r = await get(`https://devpost.com/api/hackathons?status%5B%5D=open&status%5B%5D=upcoming&challenge_type%5B%5D=online&order_by=prize-amount&page=${page}`, { headers: { accept: 'application/json' }, ms: 12000 }), j = await r.json();
    for (const x of j.hackathons || []) {
      const close = lastDate(x.submission_period_dates), u = String(x.url || ''); if (x.invite_only || !close || close <= today() || !/^https:\/\/[a-z0-9-]+\.devpost\.com\/?/i.test(u) || seen.has(u)) continue; seen.add(u);
      out.push({ id: String(x.id), t: String(x.title || '').slice(0, 120), org: String(x.organization_name || '').slice(0, 60), u, close, pr: String(x.prize_amount || '').replace(/<[^>]*>/g, '').trim().slice(0, 30), th: (x.themes || []).map(t => String(t.name).slice(0, 30)).slice(0, 3) });
    }
  }
  return out.length ? { at: today(), items: out.slice(0, 24) } : null;
}

/* New hackathons found by the morning job. Only plain text, a web link and a future date get through. */
const cut = (s, n) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '', bare = u => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
const known = docs => [...vals((docs['feed/hackathons'] || {}).items), ...vals((docs.hacks || {}).h).filter(x => x.t), ...((docs['feed/devpost'] || {}).items || [])].map(x => ({ t: x.t, u: x.u, close: x.close || x.mo || null }));
function hack(raw) {
  let x = null; try { x = JSON.parse(raw); } catch (e) {} if (!x || typeof x !== 'object') return null;
  const t = cut(x.t, 120), u = cut(x.u, 300), close = cut(x.close, 10), id = t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (!id || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>\\]*)?$/i.test(u) || !isDate(close) || close <= today()) return null;
  const item = { t, u, close, src: x.src === 'Hack2Skill' ? 'Hack2Skill' : 'Devpost' }, mine = { v: x.v === 'go' ? 'go' : 'maybe' };
  for (const [k, n] of [['org', 60], ['pr', 40], ['who', 160], ['team', 120], ['need', 300], ['gets', 200], ['dates', 200]]) if (cut(x[k], n)) item[k] = cut(x[k], n);
  for (const [k, n] of [['why', 200], ['reuse', 160]]) if (cut(x[k], n)) mine[k] = cut(x[k], n);
  return { id, item, mine };
}
function addHack(docs, x) {
  if (known(docs).some(k => bare(k.u) === bare(x.item.u) || k.t.toLowerCase() === x.item.t.toLowerCase())) return false;
  const f = docs['feed/hackathons'] = docs['feed/hackathons'] || {}, m = docs.hacks = docs.hacks || {}; (f.items = f.items || {})[x.id] = x.item; (m.h = m.h || {})[x.id] = x.mine; return true;
}

const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], fd = d => `${+d.slice(8)} ${MO[+d.slice(5, 7) - 1]}`;
/* Same rule as in the app: LeetCode, else Striver's free practice page, else his article or video. */
const link = q => q.s ? `https://leetcode.com/problems/${q.s}/` : q.n ? `https://takeuforward.org/practice/dsa/${q.n}` : q.a ? `https://takeuforward.org/blogs/${q.a}` : `https://www.youtube.com/watch?v=${q.y}`;
/* The morning reminder, in the person's own language. */
function brief(docs, home) {
  const t = today(), n = E.num(t), solves = (docs.solves || {}).q || {}, st = { profile: docs.profile, days: (docs.days || {}).d || {}, solves, cs: (docs.cs || {}).c || {}, ai: (docs.study || {}).t || {}, papers: (docs.study || {}).p || {}, targets: vals((docs.companies || {}).c).filter(c => c.target && c.k).map(c => c.k) };
  const p = E.prof(docs.profile), pl = E.plan(st, QS, t), L = [];
  if (t > p.end) return `Plan ${fd(p.end)} ko khatam ho gaya. ${pl.done} sawaal kiye. Ab yeh roz ka email band kar sakte ho.\n${home}`;
  const todo = pl.todayQ.filter(q => !solves[q.i]), yes = Object.values(solves).filter(e => e && e.d === E.str(n - 1) && e.s !== 'old').length, rv = E.reviews(st, QS, t).due.length;
  L.push(`Din ${pl.dayNo} / ${pl.days}: ${pl.type === 'off' ? 'aaj chhutti' : todo.length ? `aaj ${todo.length} sawaal` : 'aaj ke sawaal ho gaye'}${pl.gap < -5 ? `. ${-pl.gap} sawaal peeche ho` : ''}`);
  const list = (head, X) => { if (X.length) L.push(head, ...X.map(q => `- [${q.s ? q.i + '. ' : ''}${q.t}](${link(q)}) · ${DIFF[q.d]}`)); };
  const S1 = todo.filter(q => q.k === 's'), steps = [...new Set(S1.map(q => STEPS[q.g]))].join(', ');
  list(`Striver sheet, ${steps}:`, S1); list('LeetCode, wahi concept:', todo.filter(q => q.k === 'm')); list('Company round:', todo.filter(q => q.k === 'c'));
  if (pl.dayNo > 1) L.push(yes ? `Kal ${yes} sawaal kiye.` : 'Kal ek bhi sawaal nahi hua.');
  if (rv) L.push(`Revision: ${rv} baaki.`);
  const study = (n, x, f) => { if (x.left.length) L.push(`${n}: ${x.left.map(y => f(y) ? `[${y.t}](${f(y)})` : y.t).join(', ')}`); }, tube = y => y.v ? `https://www.youtube.com/watch?v=${y.v}` : '';
  study('AI', E.aiToday(st, E.aiOrder(AI.topics, p.aiord), t), tube); study('CS', E.csToday(st, CS, t), tube); study('Paper', E.paperToday(st, AI.papers, t), y => 'https://arxiv.org/abs/' + y.i.replace('_', '.'));
  const ev = [], add = (d, x) => { if (isDate(d) && d >= t && E.num(d) - n <= 7) ev.push([d, x]); }, hk = {};
  for (const x of vals((docs.tasks || {}).t)) if (!x.done) add(x.d, x.t);
  for (const x of vals(p.ms)) add(x.d, x.t); for (const x of p.exams || []) if (x) add(x.from, x.n);
  for (const src of [(docs['feed/hackathons'] || {}).items, (docs.hacks || {}).h]) for (const id in src || {}) if (src[id]) hk[id] = { ...(hk[id] || {}), ...src[id] };
  for (const x of Object.values(hk)) if (x.t && (x.st === 'in' || (x.v === 'go' && x.st !== 'skip'))) add(x.close, `${x.t}: aakhri din`);
  for (const x of vals((docs.job || {}).a)) if (x.n && x.st !== 'no' && isDate(x.nx)) { if (x.nx <= t) ev.push([t, `Follow-up karo: ${x.n}`]); else add(x.nx, `Follow-up: ${x.n}`); }
  ev.sort((a, b) => a[0] < b[0] ? -1 : 1); for (const [d, x] of ev.slice(0, 3)) L.push(`${fd(d)}: ${x}`);
  const down = Object.entries((docs.live || {}).site || {}).filter(([, v]) => v && !v.ok).map(([id]) => (((docs.projects || {}).p || {})[id] || {}).n || id); if (down.length) L.push(`Site nahi khul rahi: ${down.join(', ')}`);
  const lc = (docs.live || {}).lc; if (!(docs.profile || {}).lc) L.push('LeetCode username app mein daalo, tab solve kiye sawaal khud tick honge.'); else if (lc && lc.err) L.push(lc.err + '.');
  L.push(home); return L.join('\n');
}
module.exports = { look, apply, devpost, brief, known, hack, addHack, lastDate, leetcode, site, publicSite, today, stamp };
