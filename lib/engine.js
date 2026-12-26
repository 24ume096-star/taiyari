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

  const DEF = {
    start: '2026-12-24', end: '2027-07-24', target: 750, branch: '', cgpa: null, code: 'Python', name: '',
    breaks: [], exams: [], milestones: [], phases: null
  };
  const prof = p => Object.assign({}, DEF, p || {});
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
    if (n - a < 7) w *= 0.65; else if (n - a < 14) w *= 0.8;   // ease in
    if (z - n < 10) w *= 0.4;                                   // last ten days: revision
    return w;
  }

  /* Order of play. Rounds 1 and 2 are fixed; round 3 puts target companies first. */
  function order(qs, targets) {
    const t = new Set(targets || []);
    const hit = q => t.size ? q.c.split(' ').reduce((k, c) => k + (t.has(c) ? 1 : 0), 0) : 0;
    const base = qs.filter(q => q.w < 3);
    const last = qs.filter(q => q.w === 3).map((q, i) => ({ q, i, h: hit(q) })).sort((x, y) => y.h - x.h || x.i - y.i).map(x => x.q);
    return base.concat(last);
  }

  const entry = (solves, id) => solves && solves[id] || null;

  /* Spread the questions left at the start of `today` over the days that remain. */
  function spread(p, days, today, left) {
    const z = num(p.end), a = Math.max(num(today), num(p.start)), out = [];
    let W = 0;
    for (let n = a; n <= z; n++) W += weight(p, days, str(n));
    let acc = 0, given = 0;
    for (let n = a; n <= z; n++) {
      const s = str(n); acc += weight(p, days, s);
      const upto = W ? Math.round(left * acc / W) : 0;
      out.push({ d: s, n: upto - given }); given = upto;
    }
    return out;
  }

  function plan(state, qs, today) {
    const p = prof(state.profile), days = state.days || {}, solves = state.solves || {};
    const ord = order(qs, state.targets);
    const before = [], now = [];
    for (const id in solves) {
      const e = solves[id]; if (!e) continue;
      (e.d < today ? before : now).push(+id);
    }
    const bset = new Set(before);
    const target = Math.min(p.target, qs.length);
    const left = Math.max(0, target - before.length);
    const sched = spread(p, days, today, left);
    const queue = ord.filter(q => !bset.has(q.i));
    const type = dayType(p, days, today);
    const want = sched.length ? sched[0].n : 0;
    const cap = CAP[type];
    const quota = Math.min(want, cap);
    const todayQ = num(today) < num(p.start) ? [] : queue.slice(0, quota);
    const tset = new Set(todayQ.map(q => q.i));
    const extra = now.filter(id => !tset.has(id));
    /* When each question is due, for the roadmap. */
    const when = {}; let k = 0;
    for (const x of sched) for (let j = 0; j < x.n && k < queue.length; j++) when[queue[k++].i] = x.d;
    /* What a steady plan would have reached by now. */
    let W = 0, sofar = 0;
    for (let n = num(p.start); n <= num(p.end); n++) {
      const w = weight(p, null, str(n)); W += w; if (n < num(today)) sofar += w;
    }
    const base = W ? Math.round(target * sofar / W) : 0;
    const done = before.length + now.length;
    return {
      p, type, target, left, sched, queue, todayQ, extra, when, want, cap, over: Math.max(0, want - cap),
      base, done, before: before.length, gap: before.length - base,
      dayNo: num(today) - num(p.start) + 1, days: num(p.end) - num(p.start) + 1, daysLeft: num(p.end) - num(today)
    };
  }

  /* Planned running total for the chart. */
  function baseline(p0, qsLen) {
    const p = prof(p0), t = Math.min(p.target, qsLen); let W = 0; const w = [];
    for (let n = num(p.start); n <= num(p.end); n++) { const x = weight(p, null, str(n)); W += x; w.push(x); }
    let a = 0; return w.map((x, i) => { a += x; return { d: str(num(p.start) + i), n: Math.round(t * a / W) }; });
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

  /* CS fundamentals: one topic a day, Monday to Saturday, none in exams. */
  function csToday(state, cs, today) {
    const c = state.cs || {}, t = dayType(prof(state.profile), state.days, today);
    const doneToday = cs.filter(x => c[x.i] === today);
    const next = cs.find(x => !c[x.i]);
    const on = !(t === 'exam' || t === 'off' || t === 'sun' || t === 'busy');
    return { on, type: t, done: doneToday, topic: doneToday[0] || (on ? next : null), next };
  }
  function csWhen(state, cs, today) {
    const p = prof(state.profile), c = state.cs || {}, out = {}; let n = num(today);
    const doneToday = cs.some(x => c[x.i] === today); if (doneToday) n++;
    for (const x of cs) {
      if (c[x.i]) continue;
      while (n <= num(p.end) + 60) { const t = dayType(p, state.days, str(n)); if (t !== 'exam' && t !== 'off' && t !== 'sun' && t !== 'busy') break; n++; }
      out[x.i] = str(n++);
    }
    return out;
  }

  /* Time table. Minutes per block; phases scale them, and starts are pushed so nothing overlaps. */
  const BLOCKS = {
    class: [['06:30', 'dsa', 60], ['18:00', 'cs', 40], ['18:50', 'dsa', 60], ['20:00', 'rev', 20], ['20:45', 'proj', 45], ['21:35', 'startup', 75]],
    break: [['08:00', 'dsa', 120], ['10:30', 'cs', 60], ['12:00', 'rev', 30], ['15:00', 'startup', 120], ['17:30', 'proj', 90], ['20:30', 'dsa', 60]],
    sat: [['09:00', 'dsa', 120], ['11:30', 'cs', 45], ['12:30', 'rev', 30], ['15:00', 'startup', 150], ['18:00', 'proj', 120], ['21:00', 'dsa', 50]],
    sun: [['08:00', 'contest', 90], ['10:00', 'rev', 50], ['11:00', 'dsa', 60], ['12:15', 'viva', 30], ['15:00', 'startup', 120], ['17:30', 'proj', 90]],
    exam: [['20:30', 'dsa', 35], ['21:15', 'rev', 10]],
    busy: [['21:30', 'dsa', 35], ['22:15', 'rev', 10]],
    off: []
  };
  const hm = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const mh = n => String(Math.floor(n / 60) % 24).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  function blocks(p0, days, s) {
    const p = prof(p0), type = dayType(p, days, s), ph = phaseOf(p, s), f = ph && ph.f || {};
    const src = (p.blocks && p.blocks[type]) || BLOCKS[type]; let end = 0;
    return src.map(([at, k, m]) => {
      const scale = type === 'exam' || type === 'busy' ? 1 : f[k] == null ? 1 : f[k];
      const mm = k === 'contest' ? m : Math.round(m * scale / 5) * 5;
      if (mm < 10) return null;
      const st = Math.max(hm(at), end ? end + 10 : 0); end = st + mm;
      return { at: mh(st), end: mh(end), k, m: mm };
    }).filter(Boolean);
  }
  const PHASES = [
    { n: 'Foundation', a: 0, b: 0.29, f: { startup: 1, proj: 1, dsa: 1, cs: 1, rev: 1 } },
    { n: 'Depth', a: 0.29, b: 0.67, f: { startup: 0.6, proj: 1, dsa: 1.1, cs: 1, rev: 1.3 } },
    { n: 'Placement sprint', a: 0.67, b: 0.91, f: { startup: 0.4, proj: 0.7, dsa: 1.25, cs: 1.3, rev: 1.6 } },
    { n: 'Mocks and revision', a: 0.91, b: 1, f: { startup: 0.25, proj: 0.4, dsa: 0.8, cs: 1.5, rev: 3 } }
  ];
  function phases(p0) {
    const p = prof(p0); if (p.phases && p.phases.length) return p.phases;
    const a = num(p.start), L = num(p.end) - a + 1;
    return PHASES.map((x, i) => ({ n: x.n, from: str(a + Math.round(L * x.a)), to: str(i === 3 ? num(p.end) : a + Math.round(L * x.b) - 1), f: x.f }));
  }
  const phaseOf = (p, s) => inside(phases(p), s);
  function hours(p0, days) {
    const p = prof(p0);
    return phases(p).map(ph => {
      const t = {}; let d = 0;
      for (let n = num(ph.from); n <= num(ph.to); n++) {
        d++; for (const b of blocks(p, days, str(n))) { const k = b.k === 'contest' ? 'dsa' : b.k === 'viva' ? 'cs' : b.k; t[k] = (t[k] || 0) + b.m; }
      }
      const w = d / 7, o = {}; for (const k of ['dsa', 'rev', 'cs', 'proj', 'startup']) o[k] = Math.round((t[k] || 0) / 60 / w * 10) / 10;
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

  root.Engine = { num, str, dow, add, prof, dayType, weight, order, spread, plan, baseline, grade, take, reviews, csToday, csWhen, blocks, phases, phaseOf, hours, weak, streak, inside, LADDER, MIN, LOAD, CAP, hm, mh, BLOCKS };
  if (typeof module !== 'undefined') module.exports = root.Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
