import React, { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUp, ArrowDown, ArrowUpRight, Sparkles, ChevronRight, ChevronDown, CalendarDays, Lightbulb,
  Phone, MessageCircle, Footprints, Users, Globe, ArrowUpDown,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { useClassroom, todayISO, formatMoney } from '../services/classroom';
import { inBatch, batchKey, describeTime } from '../services/teachers';
import { compactMoney } from '../components/ui';

/* ───────────── look ───────────── */
const CARD = 'rounded-[28px] bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const BRAND = '#005a9c';
const PERIODS = [[7, '7 days'], [30, '30 days'], [90, '90 days']];
const SOURCES = [
  ['Call', Phone], ['WhatsApp', MessageCircle], ['Walk-in', Footprints], ['Reference', Users], ['Online form', Globe],
];

/* ───────────── dates ───────────── */
const shift = (iso, n) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const daysOf = (from, to) => { const out = []; for (let d = from; d <= to; d = shift(d, 1)) out.push(d); return out; };
const inRange = (iso, from, to) => !!iso && iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
const shortDay = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const sum = (list) => list.reduce((s, v) => s + v, 0);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

/* ───────────── small pieces ───────────── */

/** A change against the previous period. `good` says which way is good, so a drop in pending fees is green. */
function Delta({ now, before, unit = '%', good = 'up', points = false }) {
  if (now == null || before == null || (!points && !before)) return <span className="text-[13px] text-neutral-400">no earlier data</span>;
  const change = points ? now - before : Math.round(((now - before) / before) * 1000) / 10;
  const up = change >= 0;
  const fine = change === 0 || (good === 'up' ? up : !up);
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-neutral-500">
      <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] font-semibold tabular-nums ${fine ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>
        {up ? <ArrowUp className="w-3.5 h-3.5" strokeWidth={2.6} /> : <ArrowDown className="w-3.5 h-3.5" strokeWidth={2.6} />}
        {Math.abs(change)}{points ? ' pts' : unit}
      </span>
      vs previous
    </span>
  );
}

/** The two small icons on every card: ask EduBuddy about it, or open the page behind it. */
function CardTools({ ask, to }) {
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-1 shrink-0">
      {ask && (
        <button type="button" onClick={() => navigate('/assistant', { state: { ask } })} title="Ask EduBuddy about this"
          className="h-9 w-9 grid place-items-center rounded-xl text-neutral-400 hover:text-violet-600 hover:bg-violet-50 transition">
          <Sparkles className="w-[18px] h-[18px]" />
        </button>
      )}
      {to && (
        <Link to={to} title="Open" className="h-9 w-9 grid place-items-center rounded-xl text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition">
          <ArrowUpRight className="w-[18px] h-[18px]" />
        </Link>
      )}
    </div>
  );
}

function Card({ title, sub, ask, to, className = '', children }) {
  return (
    <section className={`${CARD} p-5 sm:p-6 min-w-0 ${className}`}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[19px] font-medium tracking-tight text-neutral-900">{title}</h2>
          {sub && <p className="mt-0.5 text-[13px] text-neutral-500">{sub}</p>}
        </div>
        <CardTools ask={ask} to={to} />
      </header>
      {children}
    </section>
  );
}

/* ───────────── funnel ───────────── */
function Funnel({ steps }) {
  const top = Math.max(1, steps[0].count);
  return (
    <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
      {steps.map((s, i) => {
        const h = Math.max(s.count ? 8 : 0, (s.count / top) * 100);
        const drop = i && steps[i - 1].count ? Math.round((1 - s.count / steps[i - 1].count) * 100) : null;
        return (
          <div key={s.label} className="min-w-0">
            <div className="relative h-[250px] rounded-[18px] overflow-hidden bg-[repeating-linear-gradient(135deg,#f1f3f7_0_6px,#fafbfc_6px_12px)]">
              <div className={`absolute inset-x-0 bottom-0 rounded-[18px] transition-[height] duration-700 ${i === 0 ? 'bg-[#e8f0f9] ring-1 ring-inset ring-[#d4e3f3]' : ''}`}
                style={{ height: `${h}%`, background: i === 0 ? undefined : `linear-gradient(180deg, ${['', '#2f7fd0', '#1e6bb8', BRAND][i]}, ${['', '#2873c2', '#155ea8', '#004a82'][i]})` }}>
                <span className={`absolute inset-x-0 bottom-4 text-center text-[17px] sm:text-[19px] font-semibold tabular-nums ${i === 0 ? 'text-neutral-900' : 'text-white'}`}>{s.count.toLocaleString('en-IN')}</span>
                <span className={`absolute left-1/2 bottom-2 h-[3px] w-6 -translate-x-1/2 rounded-full ${i === 0 ? 'bg-[#2f7fd0]' : 'bg-white/70'}`} />
              </div>
              {drop != null && s.count > 0 && (
                <span className="absolute left-1/2 -translate-x-1/2 inline-flex items-center gap-0.5 rounded-lg bg-white px-2 py-1 text-[12.5px] font-semibold text-rose-600 shadow-[0_4px_12px_-4px_rgba(15,23,42,.25)] tabular-nums whitespace-nowrap"
                  style={{ bottom: `calc(${h}% - 16px)` }}>
                  <ArrowDown className="w-3 h-3" strokeWidth={3} />{drop}%
                </span>
              )}
            </div>
            <p className="mt-3 text-center text-[13.5px] text-neutral-500 truncate">{s.label}</p>
          </div>
        );
      })}
    </div>
  );
}

/* ───────────── step trend ───────────── */
function StepTrend({ buckets, series, format }) {
  const box = useRef(null);
  const [hover, setHover] = useState(null);
  const W = 520;
  const H = 250;
  const pad = { l: 6, r: 6, t: 14, b: 4 };
  const n = buckets.length;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i) => pad.l + (i / n) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const path = (vals) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} L${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const pick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))));
  };
  return (
    <div className="relative" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[250px] touch-pan-y" preserveAspectRatio="none" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)} role="img" aria-label="Trend">
        <defs>
          {series.map((s) => (
            <linearGradient key={s.name} id={`g-${s.name}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={s.color} stopOpacity="0.16" /><stop offset="1" stopColor={s.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="#f1f1f4" vectorEffect="non-scaling-stroke" />)}
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="#e5e7eb" vectorEffect="non-scaling-stroke" />
        {hover != null && <rect x={x(hover)} y={pad.t - 6} width={x(1) - x(0)} height={H - pad.t - pad.b + 6} fill="#f5f6fa" />}
        {series.map((s) => (
          <g key={s.name}>
            <path d={`${path(s.values)} L${x(n).toFixed(1)},${H - pad.b} L${x(0).toFixed(1)},${H - pad.b} Z`} fill={`url(#g-${s.name})`} />
            <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute top-1 -translate-x-1/2 rounded-xl bg-neutral-900 px-3 py-2 text-white shadow-lg z-10 whitespace-nowrap"
          style={{ left: `${Math.min(85, Math.max(15, ((hover + 0.5) / n) * 100))}%` }}>
          <p className="text-[11px] text-white/60">{buckets[hover].label}</p>
          {series.map((s) => (
            <p key={s.name} className="text-[13px] font-semibold tabular-nums flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.name} {format(s.values[hover])}
            </p>
          ))}
        </div>
      )}
      <div className="mt-2 flex justify-between text-[12.5px] text-neutral-400">
        <span>{buckets[0]?.label}</span><span>{buckets[Math.floor(n / 2)]?.label}</span><span>{buckets[n - 1]?.label}</span>
      </div>
    </div>
  );
}

/* ───────────── tiny bars in the table ───────────── */
function Spark({ values }) {
  if (!values.length) return <span className="text-[12px] text-neutral-400">no classes yet</span>;
  return (
    <span className="inline-flex items-end gap-[3px] h-7" aria-hidden="true">
      {values.map((v, i) => (
        <span key={i} className={`w-[4px] rounded-full ${v == null ? 'bg-neutral-200' : v >= 85 ? 'bg-emerald-500' : v >= 75 ? 'bg-amber-400' : 'bg-rose-500'}`}
          style={{ height: `${v == null ? 18 : Math.max(18, v)}%` }} />
      ))}
    </span>
  );
}

/* ───────────── page ───────────── */
export default function Analytics() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const room = useClassroom();
  const [days, setDays] = useState(30);
  const [metric, setMetric] = useState('fees');
  const [sort, setSort] = useState({ key: 'attendance', dir: 1 });
  const [open, setOpen] = useState(null);

  const today = todayISO();
  const from = shift(today, -(days - 1));
  const prevTo = shift(from, -1);
  const prevFrom = shift(prevTo, -(days - 1));

  const data = useMemo(() => {
    const students = room.students;
    const ids = new Set(students.map((s) => s.id));
    const batchAtt = room.batchAttendance || {};
    const legacy = room.legacyAttendance || {};

    /* attendance: every mark in a window, batch sheets and the older day sheet together */
    const marksIn = (a, b, filter = () => true) => {
      let p = 0;
      let t = 0;
      const byStudent = {};
      const tally = (sid, m) => {
        if (!ids.has(sid) || !filter(sid) || (m !== 'P' && m !== 'A')) return;
        t += 1; if (m === 'P') p += 1;
        const st = byStudent[sid] || (byStudent[sid] = { p: 0, t: 0 });
        st.t += 1; if (m === 'P') st.p += 1;
      };
      Object.entries(batchAtt).forEach(([day, byBatch]) => { if (day >= a && day <= b) Object.values(byBatch || {}).forEach((ms) => Object.entries(ms || {}).forEach(([sid, m]) => tally(sid, m))); });
      Object.entries(legacy).forEach(([day, ms]) => { if (day >= a && day <= b && !batchAtt[day]) Object.entries(ms || {}).forEach(([sid, m]) => tally(sid, m)); });
      return { rate: pct(p, t), present: p, total: t, byStudent };
    };

    /* test scores as % of max, in a window */
    const scoresIn = (a, b, test = () => true) => {
      const list = [];
      (room.tests || []).forEach((tt) => {
        if (!inRange(tt.date, a, b) || !test(tt) || !Number(tt.maxMarks)) return;
        Object.entries(tt.scores || {}).forEach(([sid, v]) => { const n = Number(v); if (v !== '' && Number.isFinite(n) && ids.has(sid)) list.push({ sid, p: (n / Number(tt.maxMarks)) * 100 }); });
      });
      return { avg: list.length ? Math.round(sum(list.map((x) => x.p)) / list.length) : null, list };
    };

    const paidBy = {};
    room.payments.forEach((p) => { paidBy[p.studentId] = (paidBy[p.studentId] || 0) + (p.amount || 0); });
    const pendingOf = (s) => Math.max(0, (s.fee || 0) - (paidBy[s.id] || 0));
    const totalFee = sum(students.map((s) => s.fee || 0));
    const totalPaid = sum(students.map((s) => Math.min(s.fee || 0, paidBy[s.id] || 0)));
    const pending = sum(students.map(pendingOf));
    const owing = students.filter((s) => pendingOf(s) > 0).length;

    const feesIn = (a, b) => sum(room.payments.filter((p) => inRange(p.date, a, b)).map((p) => p.amount || 0));
    const joinedIn = (a, b) => students.filter((s) => inRange(s.createdAt, a, b)).length;
    const leadsIn = (a, b) => room.leads.filter((l) => inRange(l.createdAt, a, b));

    const att = marksIn(from, today);
    const attPrev = marksIn(prevFrom, prevTo);
    const sc = scoresIn(from, today);
    const scPrev = scoresIn(prevFrom, prevTo);

    /* funnel of enquiries made in this period: each step counts those that got at least that far */
    const leads = leadsIn(from, today);
    const reached = (list) => leads.filter((l) => list.includes(l.status || 'new')).length;
    const funnel = [
      { label: 'Enquiries', count: leads.length },
      { label: 'Contacted', count: reached(['contacted', 'visit', 'joined']) },
      { label: 'Visited', count: reached(['visit', 'joined']) },
      { label: 'Joined', count: reached(['joined']) },
    ];

    /* trend buckets: days, or weeks for 90 days */
    const step = days > 31 ? 7 : days > 7 ? 3 : 1;
    const buckets = [];
    for (let a = from; a <= today; a = shift(a, step)) {
      const b = shift(a, step - 1) > today ? today : shift(a, step - 1);
      buckets.push({ from: a, to: b, label: step === 1 || a === b ? shortDay(a) : `${shortDay(a)} – ${shortDay(b)}` });
    }
    const trend = {
      fees: [{ name: 'Collected', color: BRAND, values: buckets.map((k) => feesIn(k.from, k.to)) }],
      enquiries: [
        { name: 'Enquiries', color: '#60a5fa', values: buckets.map((k) => leadsIn(k.from, k.to).length) },
        { name: 'Joined', color: '#7c3aed', values: buckets.map((k) => leadsIn(k.from, k.to).filter((l) => l.status === 'joined').length) },
      ],
      attendance: [{ name: 'Present', color: '#059669', values: buckets.map((k) => marksIn(k.from, k.to).rate ?? 0) }],
    };

    /* enquiries by source, against the previous period */
    const prevLeads = leadsIn(prevFrom, prevTo);
    const known = SOURCES.map(([s]) => s);
    const sources = [...SOURCES, ['Other', Globe]].map(([name, icon]) => {
      const match = (l) => (name === 'Other' ? !known.includes(l.source) : l.source === name);
      return { name, icon, count: leads.filter(match).length, prev: prevLeads.filter(match).length };
    }).filter((s) => s.count || s.prev || s.name !== 'Other');

    /* per batch */
    const batches = room.classes.flatMap((c) => (c.sections?.length ? c.sections : ['']).map((section) => {
      const timing = c.timings?.[section] || {};
      const key = batchKey(c.name, section);
      const list = students.filter((s) => inBatch(s, c.name, section));
      const inThis = new Set(list.map((s) => s.id));
      const a = marksIn(from, today, (sid) => inThis.has(sid));
      const ap = marksIn(prevFrom, prevTo, (sid) => inThis.has(sid));
      const testMatch = (tt) => tt.className === c.name && (tt.section || '') === section;
      const s1 = scoresIn(from, today, testMatch);
      const due = sum(list.map(pendingOf));
      const dueCount = list.filter((s) => pendingOf(s) > 0).length;
      // the last 14 days this batch was marked
      const sessions = Object.keys(batchAtt).filter((d) => d <= today && batchAtt[d]?.[key]).sort().slice(-14);
      const spark = sessions.map((d) => { const ms = Object.entries(batchAtt[d][key] || {}).filter(([sid]) => inThis.has(sid)); return pct(ms.filter(([, m]) => m === 'P').length, ms.length); });
      const low = Object.entries(a.byStudent).filter(([, st]) => st.t >= 3 && st.p / st.t < 0.75).map(([sid]) => students.find((s) => s.id === sid)?.name).filter(Boolean);
      const best = s1.list.length ? (() => { const byS = {}; s1.list.forEach((x) => { (byS[x.sid] = byS[x.sid] || []).push(x.p); }); const [sid, ps] = Object.entries(byS).sort((m, n) => sum(n[1]) / n[1].length - sum(m[1]) / m[1].length)[0]; return { name: students.find((s) => s.id === sid)?.name, p: Math.round(sum(ps) / ps.length) }; })() : null;
      const insight = [
        a.rate != null && ap.rate != null && a.rate !== ap.rate ? `Attendance ${a.rate > ap.rate ? 'went up' : 'fell'} from ${ap.rate}% to ${a.rate}%.` : a.rate != null ? `Attendance is ${a.rate}%.` : 'No attendance marked in this period.',
        low.length ? `${low.length} below 75%: ${low.slice(0, 3).join(', ')}${low.length > 3 ? '…' : ''}.` : '',
        best ? `Top scorer ${best.name} (${best.p}%).` : '',
        due ? `${formatMoney(due)} fees pending from ${dueCount} student${dueCount === 1 ? '' : 's'}.` : 'No fees pending.',
      ].filter(Boolean).join(' ');
      const flag = (a.rate != null && ap.rate != null && ap.rate - a.rate >= 5) || low.length >= 3;
      return {
        id: key, name: `${c.name}${section ? ` · ${section}` : ''}`, subject: timing.subject || '', time: describeTime({ start: timing.start }),
        students: list.length, attendance: a.rate, prevAttendance: ap.rate, score: s1.avg, due, spark, insight, flag,
      };
    })).filter((b) => b.students > 0);

    /* students by their own attendance this period */
    const graded = Object.values(att.byStudent).filter((st) => st.t >= 2).map((st) => st.p / st.t);
    const bands = graded.length ? {
      on: pct(graded.filter((r) => r >= 0.85).length, graded.length),
      risk: pct(graded.filter((r) => r >= 0.75 && r < 0.85).length, graded.length),
      off: pct(graded.filter((r) => r < 0.75).length, graded.length),
      n: graded.length,
    } : null;

    return {
      fees: feesIn(from, today), feesPrev: feesIn(prevFrom, prevTo),
      joined: joinedIn(from, today), joinedPrev: joinedIn(prevFrom, prevTo),
      att, attPrev, sc, scPrev, pending, owing, totalFee, totalPaid,
      funnel, buckets, trend, sources, batches, bands,
      conversion: pct(funnel[3].count, funnel[0].count),
    };
  }, [room.students, room.payments, room.leads, room.tests, room.classes, room.batchAttendance, room.legacyAttendance, from, today, prevFrom, prevTo, days]);

  const sortedBatches = [...data.batches].sort((a, b) => {
    const va = a[sort.key] ?? -1; const vb = b[sort.key] ?? -1;
    return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * sort.dir;
  });
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : (key === 'name' ? 1 : -1) }));
  const topSource = [...data.sources].sort((a, b) => b.count - a.count)[0];
  const maxSource = Math.max(1, ...data.sources.map((s) => s.count));
  const collectionRate = pct(data.totalPaid, data.totalFee);
  const label = PERIODS.find(([d]) => d === days)[1];
  const trendFormat = metric === 'fees' ? compactMoney : metric === 'attendance' ? (v) => `${v}%` : (v) => String(v);

  const kpis = [
    { label: 'Fees collected', value: compactMoney(data.fees), delta: <Delta now={data.fees} before={data.feesPrev} /> },
    { label: 'New admissions', value: data.joined.toLocaleString('en-IN'), delta: <Delta now={data.joined} before={data.joinedPrev} /> },
    { label: 'Attendance', value: data.att.rate == null ? '—' : `${data.att.rate}%`, delta: <Delta now={data.att.rate} before={data.attPrev.rate} points /> },
    { label: 'Avg. test score', value: data.sc.avg == null ? '—' : `${data.sc.avg}%`, delta: <Delta now={data.sc.avg} before={data.scPrev.avg} points /> },
    { label: 'Fees pending', value: compactMoney(data.pending), delta: <span className="text-[13px] text-neutral-500"><span className="rounded-lg bg-neutral-100 px-2 py-1 font-semibold text-neutral-700 tabular-nums">{collectionRate ?? 0}%</span> collected so far</span> },
  ];

  const goals = [
    { label: 'Fee collection', icon: '₹', current: collectionRate ?? 0, target: 90, unit: '%', to: '/fees' },
    { label: 'Attendance', icon: '✓', current: data.att.rate ?? 0, target: 85, unit: '%', to: '/attendance' },
    { label: 'Enquiry → admission', icon: '↗', current: data.conversion ?? 0, target: 25, unit: '%', to: '/leads' },
  ];

  const summaryAsk = `Mere institute ka pichhle ${days} din ka analysis do: fees ${formatMoney(data.fees)} aayi, ${data.joined} naye admissions, attendance ${data.att.rate ?? '—'}%, average test score ${data.sc.avg ?? '—'}%, ${formatMoney(data.pending)} fees pending. Kya sudharna chahiye?`;

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
      <main className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-14">
        {/* title row */}
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-[2rem] sm:text-[2.6rem] leading-tight font-normal tracking-tight text-neutral-900">Institute Performance</h1>
          <button type="button" onClick={() => navigate('/assistant', { state: { ask: summaryAsk } })} title="Ask EduBuddy for a summary"
            className="h-12 w-12 grid place-items-center rounded-2xl eb-rainbow text-neutral-800 hover:text-violet-700">
            <Sparkles className="w-5 h-5" />
          </button>
          <div className="h-12 inline-flex items-center gap-1 rounded-2xl bg-white ring-1 ring-neutral-200 p-1" role="radiogroup" aria-label="Period">
            <CalendarDays className="ml-2.5 mr-1 w-[18px] h-[18px] text-neutral-500" />
            {PERIODS.map(([d, l]) => (
              <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => { setDays(d); setOpen(null); }}
                className={`h-10 px-3 sm:px-3.5 rounded-xl text-[14px] font-medium whitespace-nowrap transition ${days === d ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}>
                <span className="sm:hidden">{d} din</span><span className="hidden sm:inline">Last {l}</span>
              </button>
            ))}
          </div>
        </div>

        {/* KPI strip */}
        <section className={`${CARD} grid grid-cols-2 lg:grid-cols-5 overflow-hidden`}>
          {kpis.map((k, i) => (
            <div key={k.label} className={`p-5 sm:p-6 min-w-0 ${i ? 'lg:border-l' : ''} ${i % 2 ? 'border-l lg:border-l' : ''} ${i >= 2 ? 'border-t lg:border-t-0' : ''} border-neutral-100`}>
              <p className="text-[15px] text-neutral-500">{k.label}</p>
              <p className="mt-3 text-[2.1rem] sm:text-[2.5rem] leading-none font-normal tracking-tight tabular-nums text-neutral-900 truncate">{k.value}</p>
              <div className="mt-4">{k.delta}</div>
            </div>
          ))}
        </section>

        {/* funnel · trend · sources */}
        <div className="mt-5 grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.9fr)] gap-5">
          <Card title="Admissions Funnel" sub={`Enquiries made in the last ${label}`} to="/leads"
            ask={`Admissions funnel (last ${days} din): ${data.funnel.map((s) => `${s.label} ${s.count}`).join(', ')}. Sabse zyada log kahan chhod rahe hain aur kya karun?`}>
            {data.funnel[0].count ? <Funnel steps={data.funnel} /> : <p className="py-16 text-center text-sm text-neutral-500">No enquiries in this period.</p>}
          </Card>

          <Card title="Trend" to={metric === 'fees' ? '/fees' : metric === 'attendance' ? '/attendance' : '/leads'}
            ask={metric === 'fees' ? `Pichhle ${days} din me fees collection ka trend samjhao.` : metric === 'attendance' ? `Pichhle ${days} din ki attendance ka trend samjhao.` : `Pichhle ${days} din me enquiries aur admissions ka trend samjhao.`}>
            <div className="-mt-2 mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Trend">
              {[['fees', 'Fees'], ['enquiries', 'Enquiries'], ['attendance', 'Attendance']].map(([id, l]) => (
                <button key={id} type="button" role="radio" aria-checked={metric === id} onClick={() => setMetric(id)}
                  className={`h-8 px-3 rounded-lg text-[13px] font-medium transition ${metric === id ? 'bg-[#eef4fb] text-[#005a9c] ring-1 ring-[#cfe0f2]' : 'text-neutral-500 hover:bg-neutral-100'}`}>{l}</button>
              ))}
            </div>
            <div className="mb-2 flex flex-wrap gap-4 text-[13px] text-neutral-600">
              {data.trend[metric].map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded" style={{ background: s.color }} />{s.name}</span>)}
            </div>
            <StepTrend buckets={data.buckets} series={data.trend[metric]} format={trendFormat} />
          </Card>

          <Card title="Enquiries by Source" sub={`Last ${label}`} to="/leads"
            ask={`Enquiries kahan se aa rahi hain (last ${days} din): ${data.sources.map((s) => `${s.name} ${s.count}`).join(', ')}. Kis source par zyada dhyan doon?`}>
            <ul className="space-y-3.5">
              {data.sources.map(({ name, icon: Icon, count, prev }) => {
                const top = topSource && name === topSource.name && count > 0;
                const change = prev ? Math.round(((count - prev) / prev) * 100) : null;
                return (
                  <li key={name} className="flex items-center gap-3">
                    <span className="h-10 w-10 shrink-0 rounded-xl grid place-items-center bg-white ring-1 ring-neutral-200 text-neutral-600" title={name}><Icon className="w-[18px] h-[18px]" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 text-[13px]">
                        <span className="flex items-center gap-2 min-w-0"><span className="text-neutral-700 truncate">{name}</span>
                          {top && change != null && <span className="rounded-md bg-neutral-900 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">{change >= 0 ? '+' : ''}{change}%</span>}</span>
                        <span className="font-semibold tabular-nums text-neutral-900">{count}</span>
                      </div>
                      <div className="relative mt-1.5 h-3.5 rounded-md bg-neutral-100">
                        <div className={`h-full rounded-md ${top ? 'bg-[repeating-linear-gradient(115deg,#4f46e5_0_5px,#7c3aed_5px_10px)]' : 'bg-[#c7d2fe]'}`} style={{ width: `${(count / maxSource) * 100}%` }} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        {/* batches · goals */}
        <div className="mt-5 grid grid-cols-1 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-5 items-start">
          <Card title="Batch Insights" sub="Attendance, marks and fees for each batch" to="/classes">
            {sortedBatches.length === 0 ? <p className="py-12 text-center text-sm text-neutral-500">Add batches and students to see this.</p> : (
              <div className="-mx-2 overflow-x-auto">
                <table className="w-full min-w-[660px] text-left">
                  <thead>
                    <tr className="text-[13px] text-neutral-500">
                      {[['name', 'Batch'], ['students', 'Students'], ['attendance', 'Attendance'], ['score', 'Avg. score'], ['due', 'Fees pending']].map(([k, l]) => (
                        <th key={k} className="px-2 py-2.5 font-normal">
                          <button type="button" onClick={() => sortBy(k)} className="inline-flex items-center gap-1 hover:text-neutral-900">{l}<ArrowUpDown className={`w-3.5 h-3.5 ${sort.key === k ? 'text-neutral-900' : 'text-neutral-300'}`} /></button>
                        </th>
                      ))}
                      <th className="px-2 py-2.5 font-normal">Last 14 classes</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  {sortedBatches.map((b) => {
                    const isOpen = open === b.id;
                    return (
                      <tbody key={b.id} className={isOpen ? 'bg-neutral-50/80' : ''}>
                        <tr className={`border-t border-neutral-100 ${isOpen ? '' : 'hover:bg-neutral-50/60'}`}>
                          <td className="px-2 py-3.5">
                            <button type="button" onClick={() => setOpen(isOpen ? null : b.id)} aria-expanded={isOpen} className="flex items-center gap-2 text-left">
                              {isOpen ? <ChevronDown className="w-4 h-4 text-neutral-500" /> : <ChevronRight className="w-4 h-4 text-neutral-400" />}
                              <span className="min-w-0">
                                <span className="flex items-center gap-1.5 text-[15px] font-medium text-neutral-900">{b.name}{b.flag && <span className="h-2.5 w-2.5 rounded-full bg-amber-400" title="Needs attention" />}</span>
                                <span className="block text-[12.5px] text-neutral-500">{[b.subject, b.time].filter(Boolean).join(' · ') || '—'}</span>
                              </span>
                            </button>
                          </td>
                          <td className="px-2 py-3.5 text-[15px] tabular-nums text-neutral-800">{b.students}</td>
                          <td className="px-2 py-3.5 text-[15px] tabular-nums">
                            {b.attendance == null ? <span className="text-neutral-400">—</span> : <span className={b.attendance < 75 ? 'text-rose-600 font-medium' : 'text-neutral-900'}>{b.attendance}%</span>}
                          </td>
                          <td className="px-2 py-3.5 text-[15px] tabular-nums text-neutral-900">{b.score == null ? <span className="text-neutral-400">—</span> : `${b.score}%`}</td>
                          <td className="px-2 py-3.5 text-[15px] tabular-nums text-neutral-900">{b.due ? formatMoney(b.due) : <span className="text-emerald-700">₹0</span>}</td>
                          <td className="px-2 py-3.5"><Spark values={b.spark} /></td>
                          <td className="px-1 py-3.5">
                            <CardTools ask={`${b.name}${b.subject ? ` (${b.subject})` : ''} batch ke baare me batao: ${b.insight} Kya karna chahiye?`} />
                          </td>
                        </tr>
                        {isOpen && (
                          <tr>
                            <td colSpan={7} className="px-2 pb-3 whitespace-normal">
                              <p className="flex items-start gap-2.5 rounded-2xl bg-white ring-1 ring-neutral-200 px-4 py-3 text-[14.5px] text-neutral-700">
                                <span className="h-7 w-7 shrink-0 rounded-lg grid place-items-center bg-[#e8f0fe] text-[#2563eb]"><Lightbulb className="w-4 h-4" /></span>
                                <span className="pt-0.5"><span className="font-medium text-[#2563eb]">Insight:</span> {b.insight}</span>
                              </p>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    );
                  })}
                </table>
              </div>
            )}
          </Card>

          <Card title="Goal Tracking" sub={`Students by their attendance, last ${label}`} to="/attendance">
            {data.bands ? (
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  ['On track', data.bands.on, 'bg-emerald-50 text-emerald-700', 'bg-emerald-100', '85% or more'],
                  ['At risk', data.bands.risk, 'bg-sky-50 text-sky-700', 'bg-sky-100', '75–84%'],
                  ['Off track', data.bands.off, 'bg-[#005a9c] text-white', 'bg-[#2f7fd0]', 'below 75%'],
                ].map(([l, v, tone, tab, hint]) => (
                  <div key={l} className="relative pt-3">
                    <span className={`absolute left-0 top-0 h-6 w-1/2 rounded-t-xl ${tab}`} />
                    <div className={`relative rounded-2xl rounded-tl-none p-3.5 sm:p-4 ${tone}`}>
                      <div className="h-5 -mt-1 mb-3 rounded-lg bg-white/70" />
                      <p className="text-[13px] font-medium opacity-90">{l}</p>
                      <p className="mt-1 text-[2.1rem] leading-none font-normal tracking-tight tabular-nums">{v}%</p>
                      <p className="mt-1.5 text-[11.5px] opacity-75">{hint}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="py-6 text-center text-sm text-neutral-500">Mark attendance to see who is on track.</p>}

            <ul className="mt-6 divide-y divide-neutral-100">
              {goals.map((g) => {
                const reachedGoal = g.current >= g.target;
                return (
                  <li key={g.label} className="py-4 first:pt-0">
                    <Link to={g.to} className="group block">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2.5 text-[15px] font-medium text-neutral-900">
                          <span className="h-7 w-7 rounded-lg grid place-items-center bg-[#eef4fb] text-[#005a9c] text-[13px] font-bold">{g.icon}</span>{g.label}
                        </span>
                        <span className={`text-[12.5px] font-semibold ${reachedGoal ? 'text-emerald-700' : 'text-amber-700'}`}>{reachedGoal ? 'Target met' : `${g.target - g.current} pts to go`}</span>
                      </div>
                      <div className="mt-3 flex justify-between text-[12.5px] text-neutral-500"><span>Current</span><span>Target</span></div>
                      <div className="relative mt-1.5 h-1.5 rounded-full bg-neutral-100">
                        <div className={`h-full rounded-full ${reachedGoal ? 'bg-emerald-500' : 'bg-[#2f7fd0]'}`} style={{ width: `${Math.min(100, (g.current / Math.max(g.target, 1)) * 100)}%` }} />
                        <span className={`absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 -translate-x-1/2 rounded-full ring-2 ring-white ${reachedGoal ? 'bg-emerald-500' : 'bg-[#2f7fd0]'}`} style={{ left: `${Math.min(100, (g.current / Math.max(g.target, 1)) * 100)}%` }} />
                      </div>
                      <div className="mt-2 flex justify-between text-[17px] tabular-nums text-neutral-900"><span>{g.current}{g.unit}</span><span>{g.target}{g.unit}</span></div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </main>
    </div>
  );
}
