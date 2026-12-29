/* Taiyari planner maths. Pure functions: no DOM, no storage. Dates are 'YYYY-MM-DD'. */
(function (root) {
  const DAY = 864e5;
  const num = s => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
  const str = n => new Date(n * DAY).toISOString().slice(0, 10);
  const dow = n => (n + 4) % 7; // 0 = Sunday
  const add = (s, k) => str(num(s) + k);

  /* New questions a day can carry, by kind of day. */
  const LOAD = { class: 3, sat: 5, sun: 2, break: 5, exam: 1, busy: 1, off: 0 };
  const CAP = { class: 6, sat: 9, sun: 5, break: 9, exam: 2, busy: 2, off: 0 };
  const REVCAP = { class: 8, sat: 10, sun: 14, break: 10, exam: 2, busy: 2, off: 0 };
  const MIN = { E: 20, M: 35, H: 50 };
  /* Work in one question: a Medium is 1. Tiny warm-up questions carry their own number. */
  const EFF = { E: 0.7, M: 1, H: 1.5 }, effort = q => q.e || EFF[q.d] || 1;
  const mins = q => q.e && q.e < 0.5 ? 10 : MIN[q.d];
  /* The plan was rebuilt around the Striver sheet on this day. An older start would count days that were never planned. */
  const V2 = '2026-12-27';

  const DEF = {
    start: '2026-12-24', end: '2027-07-24', target: 750, branch: '', cgpa: null, code: 'Python', name: '',
    breaks: [], exams: [], milestones: [], phases: null
  };
  const prof = p => { const o = Object.assign({}, DEF, p || {}); if (o.start < V2) o.start = V2; return o; };
  const inside = (list, s) => (list || []).find(x => x && x.from <= s && s <= x.to);

  function dayType(p, days, s) {
    const o = days && days[s] && days[s].type;
    if (o) return o;
    if (inside(p.exams, s)) return 'exam';
    const w = dow(num(s));
    if (w === 0) return 'sun';
    if (w === 6) return 'sat';
    return inside(p.breaks, s) ? 'break' : 'class';
  }

  function weight(p, days, s) {
    const n = num(s), a = num(p.start), z = num(p.end);
    if (n < a || n > z) return 0;
    let w = LOAD[dayType(p, days, s)];
    if (z - n < 10) w *= 0.4;                                   // last ten days: revision
    return w;
  }

  /* What gets planned, in order: the Striver sheet, each question followed by LeetCode questions on the same idea, then company questions.
     A small target drops third and second matches first, never the sheet. */
  function order(qs, targets, target) {
    const t = new Set(targets || []);
    const hit = q => t.size && q.c ? q.c.split(' ').reduce((k, c) => k + (t.has(c) ? 1 : 0), 0) : 0;
    const main = qs.filter(q => q.k === 's' || q.k === 'm'), last = qs.filter(q => q.k === 'c').map((q, i) => ({ q, i, h: hit(q) })).sort((x, y) => y.h - x.h || x.i - y.i).map(x => x.q);
    if (!target || target >= main.length) return main.concat(last);
    const rank = q => q.k === 's' ? (q.e < 0.5 ? 1 : 0) : 1 + (q.j || 1);
    const keep = new Set(main.map((q, i) => ({ q, i, r: rank(q) })).sort((x, y) => x.r - y.r || x.i - y.i).slice(0, target).map(x => x.q));
    return main.filter(q => keep.has(q)).concat(main.filter(q => !keep.has(q)), last);
  }

  const entry = (solves, id) => solves && solves[id] || null;

  /* Share the work of these questions over the days that remain. Each one lands on the day its middle falls in. */
  function spread(p, days, from, todo) {
    const z = num(p.end), a = Math.max(num(from), num(p.start)), out = [];
    let W = 0, C = 0; for (let n = a; n <= z; n++) W += weight(p, days, str(n)); for (const q of todo) C += effort(q);
    let acc = 0, k = 0, c = 0;
    for (let n = a; n <= z; n++) {
      const s = str(n), w = weight(p, days, s), row = { d: s, n: 0, m: 0, i: k }; acc += w; const upto = n === z ? Infinity : W ? C * acc / W : 0;
      while (w && k < todo.length && (upto === Infinity || c + effort(todo[k]) / 2 <= upto + 1e-9)) { c += effort(todo[k]); row.m += mins(todo[k]); row.n++; k++; }
      out.push(row);
    }
    return out;
  }

  function plan(state, qs, today) {
    const p = prof(state.profile), days = state.days || {}, solves = state.solves || {}, by = new Map(qs.map(q => [q.i, q]));
    const target = Math.min(p.target, qs.filter(q => q.k !== 'b').length), ord = order(qs, state.targets, target);
    const before = [], now = [];
    for (const id in solves) {
      const e = solves[id], q = by.get(+id); if (!e || !q || q.k === 'b') continue;
      (e.d < today ? before : now).push(+id);
    }
    const bset = new Set(before), left = Math.max(0, target - before.length);
    const queue = ord.filter(q => !bset.has(q.i)), todo = queue.slice(0, left), sched = spread(p, days, today, todo);
    const type = dayType(p, days, today), first = sched.length && sched[0].d === today ? sched[0] : { n: 0 }, want = num(today) < num(p.start) ? 0 : first.n;
    const cap = CAP[type]; let quota = 0, c = 0; while (quota < want && (c += effort(todo[quota])) <= cap + 1e-9) quota++;
    if (want && !quota && cap) quota = 1;
    const todayQ = todo.slice(0, quota), tset = new Set(todayQ.map(q => q.i)), extra = now.filter(id => !tset.has(id));
    /* When each question is due, for the sheet and the day-wise planner. */
    const when = {}; for (const x of sched) for (let j = x.i; j < x.i + x.n; j++) when[todo[j].i] = x.d;
    /* What a steady plan would have reached by now. */
    const B = baseline(p, qs, state.targets), y = B.filter(x => x.d < today).pop(), base = y ? y.n : 0;
    return {
      p, type, target, left, sched, queue, todo, todayQ, extra, when, want, cap, quota, over: Math.max(0, want - quota),
      base, done: before.length + now.length, before: before.length, gap: before.length - base,
      dayNo: num(today) - num(p.start) + 1, days: num(p.end) - num(p.start) + 1, daysLeft: num(p.end) - num(today)
    };
  }

  /* Planned running total for the chart: the same list, nothing solved, normal days. */
  function baseline(p0, qs, targets) {
    const p = prof(p0), t = Math.min(p.target, qs.filter(q => q.k !== 'b').length); let a = 0;
    return spread(p, null, p.start, order(qs, targets, t).slice(0, t)).map(x => ({ d: x.d, n: a += x.n }));
  }

  /* Re-solve gaps in days. Harder first tries come back sooner and more often. */
  const LADDER = { easy: [21], ok: [10], hint: [3, 14], fail: [2, 7, 21], old: [21] };
  function grade(e, res, today, diff, spreadBy) {
    if (!e) {
      const L = res === 'ok' && diff === 'E' ? 'easy' : res;
      const gap = res === 'old' ? 10 + ((spreadBy || 0) * 7) % 35 : LADDER[L][0];
      return { s: res, L, k: 0, d: today, l: today, n: 1, due: add(today, gap) };
    }
    const x = Object.assign({}, e, { l: today, n: (e.n || 1) + 1 });
    if (res === 'ok') {
      x.k = (e.k || 0) + 1;
      const lad = LADDER[e.L] || LADDER.ok;
      x.due = x.k < lad.length ? add(today, lad[x.k]) : null;
      if (x.due === null) x.m = today; // mastered
    } else { x.L = 'hint'; x.k = 0; x.due = add(today, LADDER.hint[0]); x.f = (e.f || 0) + 1; x.m = null; }
    return x;
  }

  /* Accepted on LeetCode: slug -> date. Returns the marks to save. An automatic mark carries a: 1. */
  function take(ac, state, no, bySlug, today) {
    const p = prof(state.profile), q = {}; let fresh = 0, again = 0;
    for (const s in ac || {}) {
      const x = bySlug.get(s), d = ac[s]; if (!x || !/^\d{4}-\d\d-\d\d$/.test(d || '') || d > today) continue; const e = (state.solves || {})[x.i];
      if (!e) { if (no && no[x.i] >= d) continue; q[x.i] = d < p.start ? Object.assign(grade(null, 'old', today, x.d, fresh), { d, l: d, a: 1 }) : Object.assign(grade(null, 'ok', d, x.d), { a: 1 }); fresh++; }
      else if (e.due && d >= e.due && d > (e.l || e.d)) { q[x.i] = grade(e, 'ok', d, x.d); again++; }
    }
    return { q, fresh, again };
  }

  function reviews(state, qs, today) {
    const p = prof(state.profile), by = new Map(qs.map(q => [q.i, q])), due = [], done = [];
    for (const id in state.solves || {}) {
      const e = state.solves[id]; if (!e || !by.has(+id)) continue;
      if (e.l === today && e.n > 1) done.push({ q: by.get(+id), e });
      else if (e.due && e.due <= today && e.d < today) due.push({ q: by.get(+id), e });
    }
    const sev = e => (e.s === 'fail' ? 0 : e.s === 'hint' ? 1 : 2);
    due.sort((a, b) => sev(a.e) - sev(b.e) || (a.e.due < b.e.due ? -1 : 1));
    const last = num(p.end) - num(today) < 20 ? 6 : 0, base = REVCAP[dayType(p, state.days, today)];
    const cap = Math.max(0, base + (base ? last : 0) - done.length);
    return { due: due.slice(0, cap), later: Math.max(0, due.length - cap), done, total: due.length };
  }

  /* Topics a day, by kind of day: none on Sundays, in exams or on busy days. Holidays carry two. Used for CS and for AI. */
  const STUDY = { class: 1, sat: 1, break: 2 };
  function topicToday(state, list, done, today, per = STUDY) {
    const c = done || {}, t = dayType(prof(state.profile), state.days, today), p = prof(state.profile), want = today < p.start ? 0 : per[t] || 0;
    const doneToday = list.filter(x => c[x.i] === today), open = list.filter(x => !c[x.i]), rest = open.slice(0, Math.max(0, want - doneToday.length));
    return { on: want > 0, type: t, want, done: doneToday, left: rest, topics: doneToday.concat(rest), topic: rest[0] || doneToday[0] || null, next: open[0], ok: !rest.length };
  }
  function topicWhen(state, list, done, today, per = STUDY) {
    const p = prof(state.profile), c = done || {}, out = {}, z = num(p.end) + 400; let n = Math.max(num(today), num(p.start));
    let used = list.filter(x => c[x.i] === today).length; const room = () => per[dayType(p, state.days, str(n))] || 0;
    for (const x of list) { if (c[x.i]) continue; while (n <= z && used >= room()) { n++; used = 0; } out[x.i] = str(n); used++; }
    return out;
  }
  const SUN = { sun: 1 };
  const csToday = (s, cs, d) => topicToday(s, cs, s.cs, d), csWhen = (s, cs, d) => topicWhen(s, cs, s.cs, d);
  const aiToday = (s, ai, d) => topicToday(s, ai, s.ai, d), aiWhen = (s, ai, d) => topicWhen(s, ai, s.ai, d);
  /* Theory (maths, ML, deep learning, transformers, LLMs) and building (GenAI apps, agents, infra, research) run side by side,
     so agents do not wait until all the theory is over. 'gen' or 'theory' puts that half first. */
  const BUILD = { be: 1, gen: 1, ag: 1, infra: 1, res: 1 };
  function aiOrder(list, mode) {
    const b = list.filter(x => BUILD[x.m]), t = list.filter(x => !BUILD[x.m]); if (mode === 'gen') return b.concat(t); if (mode === 'theory') return t.concat(b);
    const out = []; let i = 0, j = 0; while (i < t.length || j < b.length) out.push(j >= b.length || (i < t.length && (i + 1) / t.length <= (j + 1) / b.length) ? t[i++] : b[j++]); return out;
  }
  /* One research paper every Sunday. */
  const paperToday = (s, pp, d) => topicToday(s, pp, s.papers, d, SUN), paperWhen = (s, pp, d) => topicWhen(s, pp, s.papers, d, SUN);

  /* Time table. Minutes per block; phases scale them, and starts are pushed so nothing overlaps. */
  /* A fourth item limits a block to some weekdays (1 = Monday). */
  const BLOCKS = {
    class: [['06:30', 'dsa', 60], ['18:00', 'cs', 30], ['18:40', 'ai', 50], ['19:40', 'dsa', 60], ['20:50', 'rev', 20], ['21:20', 'startup', 75, '135'], ['21:20', 'proj', 75, '24']],
    break: [['08:00', 'dsa', 120], ['10:15', 'cs', 45], ['11:15', 'ai', 90], ['14:30', 'rev', 30], ['15:15', 'proj', 105], ['17:15', 'startup', 60], ['20:30', 'dsa', 30]],
    sat: [['09:00', 'dsa', 120], ['11:20', 'cs', 35], ['12:05', 'sd', 45], ['12:05', 'ai', 50], ['14:30', 'rev', 30], ['15:10', 'proj', 100], ['17:00', 'job', 45], ['18:00', 'startup', 60], ['20:30', 'dsa', 40]],
    sun: [['08:00', 'contest', 90], ['10:00', 'paper', 60], ['11:15', 'rev', 40], ['12:15', 'viva', 30], ['13:00', 'sd', 45], ['17:00', 'startup', 60], ['18:15', 'dsa', 50]],
    exam: [['20:30', 'dsa', 35], ['21:15', 'rev', 10]],
    busy: [['21:30', 'dsa', 35], ['22:15', 'rev', 10]],
    off: []
  };
  /* A time table saved before the AI track (or the weekend system design case) existed gets that block added. Minutes set to 0 there keep it away. */
  function source(p, type) {
    const own = p.blocks && p.blocks[type]; if (!own) return BLOCKS[type];
    const miss = BLOCKS[type].filter(b => (b[1] === (type === 'sun' ? 'paper' : 'ai') || b[1] === 'sd') && !own.some(x => x[1] === b[1]));
    return miss.length ? own.concat(miss).sort((a, b) => a[0] < b[0] ? -1 : 1) : own;
  }
  const hm = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const mh = n => String(Math.floor(n / 60) % 24).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  function blocks(p0, days, s) {
    const p = prof(p0), type = dayType(p, days, s), ph = phaseOf(p, s), f = ph && ph.f || {};
    const w = String(dow(num(s))); let end = 0;
    return source(p, type).filter(b => !b[3] || b[3].includes(w)).map(([at, k, m]) => {
      const scale = type === 'exam' || type === 'busy' ? 1 : f[k] == null ? k === 'ai' || k === 'paper' ? f.cs > 1.4 ? 0.6 : 1 : 1 : f[k];
      const mm = k === 'contest' ? m : Math.round(m * scale / 5) * 5;
      if (mm < 10) return null;
      const st = Math.max(hm(at), end ? end + 10 : 0); end = st + mm;
      return { at: mh(st), end: mh(end), k, m: mm };
    }).filter(Boolean);
  }
  const PHASES = [
    { n: 'Foundation', a: 0, b: 0.29, f: { startup: 1, proj: 1, dsa: 1, cs: 1, ai: 1, paper: 1, rev: 1 } },
    { n: 'Depth', a: 0.29, b: 0.67, f: { startup: 0.6, proj: 1, dsa: 1.1, cs: 1, ai: 1, paper: 1, rev: 1.3 } },
    { n: 'Placement sprint', a: 0.67, b: 0.91, f: { startup: 0.4, proj: 0.7, dsa: 1.25, cs: 1.3, ai: 1, paper: 1, rev: 1.6 } },
    { n: 'Mocks and revision', a: 0.91, b: 1, f: { startup: 0.25, proj: 0.4, dsa: 0.8, cs: 1.5, ai: 0.6, paper: 0.6, rev: 3 } }
  ];
  function phases(p0) {
    const p = prof(p0); if (p.phases && p.phases.length) return p.phases.map(x => x.from < p.start && p.start <= x.to ? Object.assign({}, x, { from: p.start }) : x);
    const a = num(p.start), L = num(p.end) - a + 1;
    return PHASES.map((x, i) => ({ n: x.n, from: str(a + Math.round(L * x.a)), to: str(i === 3 ? num(p.end) : a + Math.round(L * x.b) - 1), f: x.f }));
  }
  const phaseOf = (p, s) => inside(phases(p), s);
  function hours(p0, days) {
    const p = prof(p0);
    return phases(p).map(ph => {
      const t = {}; let d = 0;
      for (let n = num(ph.from); n <= num(ph.to); n++) {
        d++; for (const b of blocks(p, days, str(n))) { const k = b.k === 'contest' ? 'dsa' : b.k === 'viva' || b.k === 'job' || b.k === 'sd' ? 'cs' : b.k === 'paper' ? 'ai' : b.k; t[k] = (t[k] || 0) + b.m; }
      }
      const w = d / 7, o = {}; for (const k of ['dsa', 'rev', 'cs', 'ai', 'proj', 'startup']) o[k] = Math.round((t[k] || 0) / 60 / w * 10) / 10;
      return { n: ph.n, from: ph.from, to: ph.to, h: o, total: Math.round(Object.values(o).reduce((a, b) => a + b, 0)) };
    });
  }

  /* Which patterns hurt: share of first tries that needed help, with at least 4 tried. */
  function weak(state, qs) {
    const by = {};
    for (const q of qs) {
      const e = entry(state.solves, q.i); if (!e || e.s === 'old') continue;
      const b = by[q.p] = by[q.p] || { p: q.p, n: 0, bad: 0 }; b.n++; if (e.s !== 'ok') b.bad += e.s === 'fail' ? 1 : 0.6; b.bad += (e.f || 0) * 0.3;
    }
    return Object.values(by).filter(b => b.n >= 4 && b.bad / b.n >= 0.34).map(b => ({ p: b.p, n: b.n, r: Math.min(1, b.bad / b.n) })).sort((a, b) => b.r - a.r);
  }
  function streak(solves, today) {
    const s = new Set(); for (const id in solves || {}) { const e = solves[id]; if (e && e.s !== 'old') { s.add(e.d); if (e.l) s.add(e.l); } }
    let n = num(today), k = 0; if (!s.has(str(n))) n--;
    while (s.has(str(n))) { k++; n--; } return k;
  }

  root.Engine = { num, str, dow, add, prof, dayType, weight, order, spread, plan, baseline, grade, take, reviews, csToday, csWhen, aiToday, aiWhen, aiOrder, paperToday, paperWhen, effort, mins, source, blocks, phases, phaseOf, hours, weak, streak, inside, LADDER, MIN, LOAD, CAP, hm, mh, BLOCKS };
  if (typeof module !== 'undefined') module.exports = root.Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
