import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Search, Bell, Plus, ArrowUp, ArrowDown, ArrowRight, ArrowUpRight, CheckCircle2, Circle, ChevronDown,
  Wallet, Phone, PhoneCall, Users, GraduationCap, Building2, CalendarCheck, HandCoins, ScanLine, FileText,
  PenLine, Send, Sparkles, UserPlus, Inbox,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader, SyncStatus } from '../components/AppHeader';
import { useClassroom, todayISO, formatMoney } from '../services/classroom';
import { describeStudentBatches, inBatch, batchKey, describeTime } from '../services/teachers';
import { compactMoney, lastMonths } from '../components/ui';
import { getToken } from '../services/cloud';
import GrowthChart from '../components/GrowthChart';
import { ReferralCard } from '../components/ReferralCard';

/* ───────────── look ───────────── */
const BLUE = '#f1f6fb';
const CARD = 'rounded-[28px] bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const AVATAR = [['#1b365d', '#ffffff'], ['#e7eef6', '#1b365d'], ['#525252', '#ffffff'], ['#f0f0f0', '#171717']];
const avatarColors = (name) => {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR[h % AVATAR.length];
};

/* ───────────── helpers ───────────── */
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sum = (list) => list.reduce((total, v) => total + v, 0);
const monthTitle = (key) => new Date(`${key}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/** The AI fee-call list (who is due a call, parents who promised to pay). Quietly empty when calls are not set up. */
async function loadFeeCalls() {
  try {
    const res = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ action: 'list' }),
    });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/* ───────────── small pieces ───────────── */
function Avatar({ name, className = 'h-10 w-10 text-xs' }) {
  const [bg, fg] = avatarColors(name);
  const letters = String(name || '?').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return <span className={`${className} shrink-0 rounded-full grid place-items-center font-semibold`} style={{ background: bg, color: fg }}>{letters}</span>;
}

function Orb({ size = 44, busy = false }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span className="eb-orb-glow" />
      <span className={`eb-orb block h-full w-full ${busy ? 'is-busy' : ''}`} />
    </span>
  );
}

/** A bento card: title, an optional link out, and its content. */
function Box({ title, to, right, className = '', bodyClass = '', children }) {
  return (
    <section className={`${CARD} p-5 sm:p-6 min-w-0 flex flex-col ${className}`}>
      {(title || to || right) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[18px] font-medium tracking-tight text-neutral-900">{title}</h2>
          <div className="flex items-center gap-1.5">
            {right}
            {to && <Link to={to} aria-label={`Open ${title}`} className="h-9 w-9 grid place-items-center rounded-xl text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100"><ArrowUpRight className="w-[18px] h-[18px]" /></Link>}
          </div>
        </header>
      )}
      <div className={`flex-1 min-h-0 ${bodyClass}`}>{children}</div>
    </section>
  );
}

/** A change against the period before, green when it moved the good way. */
function Delta({ now, before, good = 'up', points = false, suffix = '' }) {
  if (now == null || before == null || (!points && !before)) return null;
  const change = points ? now - before : Math.round(((now - before) / before) * 100);
  if (!change) return <span className="text-[12.5px] text-neutral-400">same as before</span>;
  const up = change > 0;
  const fine = good === 'up' ? up : !up;
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[12.5px] font-semibold tabular-nums ${fine ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>
      {up ? <ArrowUp className="w-3.5 h-3.5" strokeWidth={2.6} /> : <ArrowDown className="w-3.5 h-3.5" strokeWidth={2.6} />}
      {Math.abs(change)}{points ? ' pts' : '%'}{suffix}
    </span>
  );
}

/** "+ New" menu: the three things added most often. */
function NewMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const items = [['/students', 'Student', UserPlus], ['/fees', 'Fee payment', Wallet], ['/leads?new=1', 'Enquiry', Inbox]];
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="h-11 px-4 rounded-xl bg-[#005a9c] text-white text-[14px] font-semibold inline-flex items-center gap-1.5 hover:bg-[#1b365d] transition">
        <Plus className="w-4 h-4" /> New <ChevronDown className="w-4 h-4 opacity-70" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-52 rounded-2xl bg-white p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.25)] ring-1 ring-neutral-100 z-50 animate-fade-up">
          {items.map(([to, label, Icon]) => (
            <Link key={to} to={to} onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[14px] font-medium text-neutral-800 hover:bg-neutral-50">
              <Icon className="w-4 h-4 text-neutral-500" />{label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────── admissions funnel ───────────── */
const FUNNEL_TONES = ['#d6e6f5', '#9cc5e8', '#4a92d4', '#005a9c'];

function MiniFunnel({ leads }) {
  const at = (ids) => leads.filter((l) => ids.includes(l.status || 'new')).length;
  const steps = [
    ['Enquiries', leads.length],
    ['Contacted', at(['contacted', 'visit', 'joined'])],
    ['Visited', at(['visit', 'joined'])],
    ['Joined', at(['joined'])],
  ];
  const total = steps[0][1];
  if (!total) return <p className="py-10 text-center text-sm text-neutral-500">No enquiries yet.</p>;
  return (
    <div className="h-full flex flex-col">
      <p className="text-[2.2rem] leading-none font-normal tracking-tight tabular-nums text-neutral-900">{Math.round((steps[3][1] / total) * 100)}%<span className="ml-2 text-[13px] font-normal text-neutral-500">joined</span></p>
      <div className="mt-5 flex-1 grid grid-cols-4 items-end gap-2 min-h-[150px]">
        {steps.map(([label, n], i) => (
          <div key={label} className="h-full flex flex-col justify-end min-w-0" title={`${label}: ${n}`}>
            <div className="relative rounded-xl" style={{ height: `${Math.max(n ? 10 : 2, (n / total) * 100)}%`, background: FUNNEL_TONES[i] }}>
              <span className={`absolute inset-x-0 top-2 text-center text-[13px] font-semibold tabular-nums ${i >= 2 ? 'text-white' : 'text-[#1b365d]'}`}>{n}</span>
            </div>
            <span className="mt-2 text-center text-[11.5px] text-neutral-500 truncate">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────── notifications ───────────── */
function Notifications({ items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label="Notifications"
        className="relative h-11 w-11 rounded-xl bg-white ring-1 ring-neutral-200 grid place-items-center text-neutral-700 hover:text-neutral-900 hover:ring-neutral-300 transition">
        <Bell className="w-5 h-5" />
        {items.length > 0 && <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[85vw] rounded-3xl bg-white p-2 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.25)] ring-1 ring-neutral-100 z-50 animate-fade-up">
          <p className="px-3 pt-2 pb-2 text-sm font-medium text-neutral-800">Needs your attention</p>
          {items.length === 0 ? (
            <p className="px-3 pb-3 text-sm text-neutral-500 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-neutral-700" /> You're all caught up.</p>
          ) : items.map(({ to, icon: Icon, text }) => (
            <Link key={text} to={to} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-neutral-50">
              <span className="h-9 w-9 rounded-full grid place-items-center" style={{ background: BLUE }}><Icon className="w-4 h-4 text-neutral-800" /></span>
              <span className="flex-1 text-sm text-neutral-700">{text}</span>
              <ArrowRight className="w-4 h-4 text-neutral-400" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────── page ───────────── */
export default function Dashboard() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const room = useClassroom();

  const [query, setQuery] = useState('');
  const [ask, setAsk] = useState('');
  const [months, setMonths] = useState(6);
  const [calls, setCalls] = useState(null);
  useEffect(() => { let live = true; loadFeeCalls().then((r) => { if (live) setCalls(r); }); return () => { live = false; }; }, []);

  const today = todayISO();
  const yesterday = iso(addDays(new Date(), -1));
  const weekAgo = iso(addDays(new Date(), -6));
  const monthKey = today.slice(0, 7);
  const dayOfMonth = Number(today.slice(8, 10));
  const lastMonthKey = iso(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 15)).slice(0, 7);
  const totalStudents = room.students.length;
  const nameOf = (id) => room.students.find((s) => s.id === id)?.name || 'A student';
  const weekday = new Date().toLocaleDateString('en-US', { weekday: 'short' });

  /* fees */
  const paidBy = {};
  room.payments.forEach((p) => { paidBy[p.studentId] = (paidBy[p.studentId] || 0) + (p.amount || 0); });
  const owingList = room.students.map((s) => ({ ...s, remaining: Math.max(0, (s.fee || 0) - (paidBy[s.id] || 0)) })).filter((s) => s.remaining > 0);
  const pending = sum(owingList.map((s) => s.remaining));
  const overdue = owingList.filter((s) => s.feeDate && s.feeDate < today).sort((a, b) => a.feeDate.localeCompare(b.feeDate));
  const overdueAmount = sum(overdue.map((s) => s.remaining));
  const collectedMonth = sum(room.payments.filter((p) => (p.date || '').startsWith(monthKey)).map((p) => p.amount || 0));
  // the same days of last month, so a half-finished month is compared fairly
  const collectedLastMonth = sum(room.payments.filter((p) => (p.date || '').startsWith(lastMonthKey) && Number((p.date || '').slice(8, 10)) <= dayOfMonth).map((p) => p.amount || 0));
  const paidThisMonth = room.payments.filter((p) => (p.date || '').startsWith(monthKey)).length;

  /* AI fee calls */
  const callList = calls?.calls || [];
  const dueForCall = (calls?.owing || []).filter((o) => o.dueToday && o.hasPhone);
  const promisedToday = callList.filter((c) => c.outcome === 'promised' && c.promiseDate === today);
  const callsWeek = callList.filter((c) => (c.createdAt || '').slice(0, 10) >= weekAgo);

  /* enquiries */
  const activeLeads = room.leads.filter((l) => l.status !== 'joined' && l.status !== 'dropped');
  const followUpsDue = activeLeads.filter((l) => l.followUp && l.followUp <= today);
  const newLeadsWeek = room.leads.filter((l) => (l.createdAt || '') >= weekAgo).length;
  const addedThisWeek = room.students.filter((s) => (s.createdAt || '') >= weekAgo).length;

  /* attendance: today and yesterday, the batch sheets and the older day sheet together */
  const rateOn = (day) => {
    const marks = { ...(room.attendance?.[day] || {}) };
    Object.values(room.batchAttendance?.[day] || {}).forEach((byStudent) => Object.assign(marks, byStudent));
    const ids = Object.keys(marks).filter((id) => room.students.some((s) => s.id === id));
    const absent = ids.filter((id) => marks[id] === 'A');
    return { marked: ids.length, absent, rate: ids.length ? Math.round(((ids.length - absent.length) / ids.length) * 100) : null };
  };
  const att = rateOn(today);
  const attYesterday = rateOn(yesterday);

  /* today's classes, in time order */
  const classesToday = room.classes.flatMap((c) => (c.sections?.length ? c.sections : ['']).map((section) => {
    const timing = c.timings?.[section] || {};
    const list = room.students.filter((s) => inBatch(s, c.name, section));
    const marks = room.batchAttendance?.[today]?.[batchKey(c.name, section)] || {};
    const marked = list.filter((s) => marks[s.id]).length;
    const absent = list.filter((s) => marks[s.id] === 'A').length;
    return { id: batchKey(c.name, section), name: `${c.name.replace(/^Class\s*/i, 'Class ')}${section ? ` · ${section}` : ''}`, subject: timing.subject || '', start: timing.start || '', days: timing.days || [], total: list.length, marked, absent };
  })).filter((g) => g.total > 0 && (!g.days.length || g.days.includes(weekday)))
    .sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));

  /* to-do */
  const tasks = [
    overdue.length
      ? { key: 'fees', icon: Wallet, tone: 'bg-rose-50 text-rose-600', title: `${plural(overdue.length, 'fee')} past due`, meta: `${formatMoney(overdueAmount)} pending`, people: overdue.map((s) => s.name), action: { to: '/fee-calls', label: dueForCall.length ? `AI call ${dueForCall.length}` : 'Let AI call', ai: true } }
      : { key: 'fees', icon: Wallet, done: true, title: 'No fees past due', action: { to: '/fees', label: 'Fees' } },
    promisedToday.length > 0 && { key: 'promised', icon: HandCoins, tone: 'bg-emerald-50 text-emerald-700', title: `${plural(promisedToday.length, 'parent')} promised to pay today`, people: promisedToday.map((c) => c.studentName || nameOf(c.studentId)), action: { to: '/fees', label: 'Check' } },
    followUpsDue.length
      ? { key: 'leads', icon: Phone, tone: 'bg-amber-50 text-amber-700', title: `Call back ${plural(followUpsDue.length, 'enquiry', 'enquiries')}`, people: followUpsDue.map((l) => l.name), action: { to: '/leads', label: 'Open' } }
      : { key: 'leads', icon: Phone, done: true, title: 'No follow-ups due', action: { to: '/leads', label: 'Leads' } },
    totalStudents > 0 && (att.marked === 0
      ? { key: 'att', icon: CalendarCheck, tone: 'bg-sky-50 text-[#005a9c]', title: 'Mark today’s attendance', meta: plural(classesToday.length, 'class', 'classes') + ' today', action: { to: '/attendance', label: 'Mark' } }
      : { key: 'att', icon: CalendarCheck, done: true, title: `Attendance ${att.rate}% today`, meta: att.absent.length ? `${att.absent.length} absent` : '', people: att.absent.map(nameOf), action: { to: '/attendance', label: 'View' } }),
  ].filter(Boolean);
  const openTasks = tasks.filter((t) => !t.done).length;

  const todo = [
    overdue.length > 0 && { to: '/fees', icon: Wallet, text: `${overdue.length} fee${overdue.length > 1 ? 's' : ''} past due date` },
    followUpsDue.length > 0 && { to: '/leads', icon: Phone, text: `Call ${followUpsDue.length} inquir${followUpsDue.length > 1 ? 'ies' : 'y'} today` },
  ].filter(Boolean);

  const setup = [
    { done: !!room.institute?.name, label: 'Institute details', to: '/profile', icon: Building2 },
    { done: room.classes.length > 0, label: 'Classes & batches', to: '/classes', icon: GraduationCap },
    { done: totalStudents > 0, label: 'Add students', to: '/students', icon: Users },
    { done: room.teachers.length > 0, label: 'Add teachers', to: '/teachers', icon: Users },
  ];
  const setupDone = setup.filter((s) => s.done).length;
  const nextStep = setup.find((s) => !s.done);

  /* students: newest, or the search results */
  const q = query.trim().toLowerCase();
  const byNewest = [...room.students].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const rows = q ? byNewest.filter((s) => `${s.name} ${s.phone || ''} ${describeStudentBatches(s, room.classes)}`.toLowerCase().includes(q)).slice(0, 6) : byNewest.slice(0, 6);
  const joined = (s) => (s.createdAt ? new Date(`${s.createdAt}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');

  /* activity */
  const activity = [
    ...room.payments.map((p) => ({ key: `p${p.id}`, date: p.date || '', name: nameOf(p.studentId), before: '', after: ` paid ${formatMoney(p.amount)}`, kind: 'pay' })),
    ...room.students.filter((s) => s.createdAt).map((s) => ({ key: `s${s.id}`, date: s.createdAt, name: s.name, before: '', after: ' joined', kind: 'student' })),
    ...room.leads.map((l) => ({ key: `l${l.id}`, date: l.createdAt || '', name: l.name, before: 'Enquiry from ', after: '', kind: 'lead' })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const KIND = { pay: ['bg-emerald-50 text-emerald-700', Wallet], student: ['bg-sky-50 text-[#005a9c]', UserPlus], lead: ['bg-amber-50 text-amber-700', Phone] };

  /* fees by month */
  const span = lastMonths(months);
  const feeSeries = span.map(({ key, label }) => ({ label, title: monthTitle(key), value: sum(room.payments.filter((p) => (p.date || '').startsWith(key)).map((p) => p.amount || 0)) }));

  const instituteName = room.institute?.name || room.school || '';
  const dateLine = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const goAsk = (text) => { const m = String(text || '').trim(); if (m) navigate('/assistant', { state: { ask: m } }); };

  const kpis = [
    { label: 'Students', value: totalStudents.toLocaleString('en-IN'), foot: addedThisWeek ? <span className="text-[12.5px] font-semibold text-emerald-700">+{addedThisWeek} this week</span> : null, to: '/students' },
    { label: 'Collected this month', value: compactMoney(collectedMonth), foot: <Delta now={collectedMonth} before={collectedLastMonth} />, to: '/fees' },
    { label: 'Fees pending', value: compactMoney(pending), foot: <span className="text-[12.5px] text-neutral-500">{plural(owingList.length, 'student')}</span>, to: '/fees' },
    { label: 'Attendance today', value: att.rate == null ? '—' : `${att.rate}%`, foot: att.rate == null ? <span className="text-[12.5px] text-neutral-500">not marked yet</span> : <Delta now={att.rate} before={attYesterday.rate} points />, to: '/attendance' },
    { label: 'Open enquiries', value: activeLeads.length.toLocaleString('en-IN'), foot: newLeadsWeek ? <span className="text-[12.5px] font-semibold text-emerald-700">+{newLeadsWeek} this week</span> : null, to: '/leads' },
  ];

  const tools = [
    { to: '/fee-calls', icon: PhoneCall, tone: 'bg-[#eef4fb] text-[#005a9c]', title: 'AI fee calls', stat: calls ? `${plural(callsWeek.length, 'call')} this week` : `${plural(overdue.length, 'parent')} to call` },
    { to: '/evaluate', icon: PenLine, tone: 'bg-rose-50 text-rose-600', title: 'Answer checking', stat: 'Upload copies' },
    { to: '/tests', icon: FileText, tone: 'bg-amber-50 text-amber-700', title: 'Test paper', stat: 'Ready in a minute' },
    { to: '/scan-receipt', icon: ScanLine, tone: 'bg-emerald-50 text-emerald-700', title: 'Scan receipt', stat: `${plural(paidThisMonth, 'payment')} this month` },
  ];

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav topBar={false} onSignOut={async () => { await signOut(); navigate('/login'); }} />

      <main className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-14">
        {/* header */}
        <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-neutral-500">{dateLine}</p>
            <h1 className="mt-1 text-[1.9rem] sm:text-[2.4rem] leading-tight font-normal tracking-tight text-neutral-900 truncate">
              {greeting()}{instituteName ? <span className="text-neutral-400">, {instituteName}</span> : ''}
            </h1>
          </div>
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <label className="relative flex-1 sm:flex-none sm:w-64">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-neutral-400" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search students" aria-label="Search students"
                className="h-11 w-full rounded-xl bg-white ring-1 ring-neutral-200 pl-10 pr-3 text-[14.5px] text-neutral-900 placeholder:text-neutral-400 outline-none focus:ring-2 focus:ring-[#005a9c]/40" />
            </label>
            <span className="hidden sm:block"><SyncStatus /></span>
            <Notifications items={todo} />
            <NewMenu />
          </div>
        </div>

        {/* setup: one slim line until it is done */}
        {setupDone < setup.length && nextStep && (
          <Link to={nextStep.to} className={`${CARD} mb-5 flex items-center gap-4 px-5 py-3.5 hover:ring-neutral-300 transition`}>
            <span className="relative h-10 w-10 shrink-0" aria-hidden="true">
              <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90"><circle cx="18" cy="18" r="15" fill="none" stroke="#eef2f7" strokeWidth="4" /><circle cx="18" cy="18" r="15" fill="none" stroke="#005a9c" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(setupDone / setup.length) * 94.2} 94.2`} /></svg>
              <span className="absolute inset-0 grid place-items-center text-[11px] font-bold text-[#005a9c]">{setupDone}/{setup.length}</span>
            </span>
            <span className="min-w-0 flex-1 text-[14.5px] text-neutral-600">Finish setting up: <b className="font-semibold text-neutral-900">{nextStep.label}</b></span>
            <ArrowRight className="w-4 h-4 text-neutral-400" />
          </Link>
        )}

        {/* KPI strip */}
        <section className={`${CARD} grid grid-cols-2 lg:grid-cols-5 overflow-hidden`}>
          {kpis.map((k, i) => (
            <Link key={k.label} to={k.to} className={`group p-5 min-w-0 hover:bg-neutral-50/70 transition ${i ? 'lg:border-l' : ''} ${i % 2 ? 'border-l' : ''} ${i >= 2 ? 'border-t lg:border-t-0' : ''} border-neutral-100 ${i === 4 ? 'col-span-2 lg:col-span-1' : ''}`}>
              <p className="text-[14px] text-neutral-500 flex items-center justify-between gap-2">{k.label}<ArrowUpRight className="w-4 h-4 text-neutral-300 group-hover:text-neutral-700" /></p>
              <p className="mt-2.5 text-[2rem] sm:text-[2.3rem] leading-none font-normal tracking-tight tabular-nums text-neutral-900 truncate">{k.value}</p>
              <div className="mt-3 h-6">{k.foot}</div>
            </Link>
          ))}
        </section>

        {/* bento */}
        <div className="mt-5 grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* to-do */}
          <Box title="Today" className="xl:col-span-7"
            right={<span className={`rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${openTasks ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>{openTasks ? `${openTasks} to do` : 'All done'}</span>}>
            <ul className="-mx-2 divide-y divide-neutral-100">
              {tasks.map(({ key, icon: Icon, tone, title, meta, done, people = [], action }) => (
                <li key={key} className="flex items-center gap-3.5 px-2 py-4">
                  {done
                    ? <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-500" />
                    : <Circle className="w-6 h-6 shrink-0 text-neutral-300" />}
                  <span className={`h-10 w-10 shrink-0 rounded-xl grid place-items-center ${done ? 'bg-neutral-50 text-neutral-400' : tone}`}><Icon className="w-[18px] h-[18px]" /></span>
                  <div className="min-w-0 flex-1">
                    <p className={`text-[15.5px] font-medium ${done ? 'text-neutral-400' : 'text-neutral-900'}`}>{title}</p>
                    {meta && <p className="text-[13px] text-neutral-500">{meta}</p>}
                  </div>
                  {people.length > 0 && (
                    <div className="hidden md:flex -space-x-2 shrink-0" aria-hidden="true">
                      {people.slice(0, 3).map((n, i) => <Avatar key={`${n}${i}`} name={n} className="h-8 w-8 text-[10px] ring-2 ring-white" />)}
                      {people.length > 3 && <span className="h-8 w-8 rounded-full grid place-items-center bg-neutral-100 text-[10px] font-semibold text-neutral-600 ring-2 ring-white">+{people.length - 3}</span>}
                    </div>
                  )}
                  <Link to={action.to} className={`shrink-0 inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold transition ${action.ai ? 'bg-[#1b365d] text-white hover:bg-[#12284a]' : done ? 'text-neutral-500 hover:bg-neutral-100' : 'bg-neutral-100 text-neutral-900 hover:bg-neutral-200'}`}>
                    {action.ai && <Sparkles className="w-3.5 h-3.5" />}{action.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-4 pt-5 border-t border-neutral-100">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[15px] font-medium text-neutral-900">Classes today</h3>
                <Link to="/attendance" className="text-[13px] text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1">Attendance <ArrowRight className="w-3.5 h-3.5" /></Link>
              </div>
              {classesToday.length === 0 ? <p className="py-4 text-sm text-neutral-500">No classes today.</p> : (
                <ul className="space-y-1 -mx-1">
                  {classesToday.slice(0, 4).map((g) => {
                    const done = g.marked >= g.total;
                    return (
                      <li key={g.id}>
                        <Link to="/attendance" className="flex items-center gap-3 rounded-xl px-1 py-2 hover:bg-neutral-50">
                            <span className="w-16 shrink-0 text-[12.5px] font-semibold tabular-nums text-neutral-500">{describeTime({ start: g.start }) || '—'}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[14.5px] font-medium text-neutral-900 truncate">{g.name}</span>
                              <span className="block text-[12px] text-neutral-500 truncate">{g.subject || 'All subjects'} · {g.total}</span>
                            </span>
                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums ${done ? 'bg-emerald-50 text-emerald-700' : g.marked ? 'bg-amber-50 text-amber-800' : 'bg-neutral-100 text-neutral-500'}`}>
                              {done ? (g.absent ? `${g.absent} absent` : 'All present') : g.marked ? `${g.marked}/${g.total}` : 'To mark'}
                            </span>
                        </Link>
                      </li>
                    );
                  })}
                  {classesToday.length > 4 && <li className="px-1 pt-1 text-[12.5px] text-neutral-500">+{classesToday.length - 4} more</li>}
                </ul>
              )}
            </div>
          </Box>
          {/* right column: ask, AI tools, referral */}
          <div className="xl:col-span-5 flex flex-col gap-5 min-w-0">
            {/* ask */}
            <section className="relative overflow-hidden rounded-[28px] bg-[#0f1f3a] text-white p-5 sm:p-6">
              <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#2a64c8]/40 blur-3xl" />
              <span aria-hidden="true" className="pointer-events-none absolute -left-10 bottom-0 h-40 w-40 rounded-full bg-[#7c4dff]/25 blur-3xl" />
              <div className="relative flex items-center gap-3">
                <Orb size={42} />
                <h2 className="text-[18px] font-medium">Ask EduBuddy</h2>
              </div>
              <form className="relative mt-5" onSubmit={(e) => { e.preventDefault(); goAsk(ask); }}>
                <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Kis kis ki fees baaki hai?" aria-label="Ask EduBuddy"
                  className="h-12 w-full rounded-2xl bg-white/10 pl-4 pr-12 text-[15px] text-white placeholder:text-white/45 outline-none ring-1 ring-white/15 focus:ring-white/40" />
                <button type="submit" aria-label="Ask" disabled={!ask.trim()} className="absolute right-1.5 top-1.5 h-9 w-9 rounded-xl grid place-items-center bg-white text-[#0f1f3a] disabled:opacity-40"><Send className="w-4 h-4" /></button>
              </form>
              <div className="relative mt-3 flex flex-wrap gap-2">
                {['Aaj kaun absent tha?', 'Fee reminder likho'].map((s) => (
                  <button key={s} type="button" onClick={() => goAsk(s)} className="rounded-full bg-white/8 ring-1 ring-white/15 px-3 py-1.5 text-[12.5px] text-white/80 hover:bg-white/15 hover:text-white transition">{s}</button>
                ))}
              </div>
            </section>
            <div className="grid grid-cols-2 gap-3">
              {tools.map(({ to, icon: Icon, tone, title, stat }) => (
                <Link key={to} to={to} className={`${CARD} group p-4 min-w-0 transition hover:-translate-y-0.5 hover:shadow-[0_12px_30px_-18px_rgba(15,23,42,0.35)]`}>
                  <div className="flex items-center justify-between">
                    <span className={`h-9 w-9 rounded-xl grid place-items-center ${tone}`}><Icon className="w-[17px] h-[17px]" /></span>
                    <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                  </div>
                  <p className="mt-3 text-[14.5px] font-medium text-neutral-900 truncate">{title}</p>
                  <p className="text-[12.5px] text-neutral-500 truncate">{stat}</p>
                </Link>
              ))}
            </div>
            <ReferralCard referral={room.referral} instituteName={instituteName} />
          </div>
          {/* fees chart */}
          <Box title="Fees collected" to="/fees" className="xl:col-span-5"
            right={(
              <div className="inline-flex rounded-xl bg-neutral-100 p-1 text-[12.5px]" role="group" aria-label="Period">
                {[6, 12].map((n) => (
                  <button key={n} type="button" onClick={() => setMonths(n)} aria-pressed={months === n}
                    className={`h-7 px-2.5 rounded-lg transition ${months === n ? 'bg-white font-semibold text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-900'}`}>{n}M</button>
                ))}
              </div>
            )}>
            <p className="text-[2rem] leading-none font-normal tracking-tight tabular-nums text-neutral-900">{compactMoney(sum(feeSeries.map((d) => d.value)))}<span className="ml-2 text-[13px] text-neutral-500">in {months} months</span></p>
            <div className="mt-3"><GrowthChart data={feeSeries} color="#005a9c" format={(v) => compactMoney(Math.round(v))} ariaLabel="Fees collected by month" partialLast valueName="Collected" height={200} /></div>
          </Box>
          {/* admissions */}
          <Box title="Admissions" to="/leads" className="xl:col-span-3">
            <MiniFunnel leads={room.leads} />
          </Box>
          {/* activity */}
          <Box title="Recent activity" className="xl:col-span-4">
            {activity.length === 0 ? <p className="text-sm text-neutral-500">No activity yet.</p> : (
              <ol className="relative space-y-3.5 before:absolute before:left-[17px] before:top-2 before:bottom-2 before:w-px before:bg-neutral-200">
                {activity.map((a) => {
                  const [tone, Icon] = KIND[a.kind];
                  return (
                    <li key={a.key} className="relative flex items-center gap-3 min-w-0">
                      <span className={`relative h-9 w-9 shrink-0 rounded-full grid place-items-center ring-4 ring-white ${tone}`}><Icon className="w-4 h-4" /></span>
                      <p className="min-w-0 flex-1 truncate text-[14px] text-neutral-500" title={`${a.before}${a.name}${a.after}`}>{a.before}<span className="font-medium text-neutral-900">{a.name}</span>{a.after}</p>
                      <span className="shrink-0 text-[12px] text-neutral-400 tabular-nums">{a.date ? new Date(`${a.date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Box>
          {/* students */}
          <Box title={q ? `Results for “${query.trim()}”` : 'New students'} to="/students" className="xl:col-span-12">
            {rows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-200 py-10 text-center">
                <p className="text-sm font-medium text-neutral-800">{q ? 'No student matches your search' : 'No students yet'}</p>
                {!q && <Link to="/students" className="mt-3 inline-flex h-10 items-center rounded-full bg-[#005a9c] px-5 text-sm font-medium text-white hover:bg-[#1b365d]">Add your first student</Link>}
              </div>
            ) : (
              <ul className="-mx-2 grid grid-cols-1 lg:grid-cols-2 lg:gap-x-8 divide-y lg:divide-y-0 divide-neutral-100">
                {rows.map((s) => (
                  <li key={s.id} className="lg:border-b lg:border-neutral-100">
                    <Link to={`/students/${s.id}`} className="flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-neutral-50">
                      <Avatar name={s.name} className="h-10 w-10 text-xs" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14.5px] font-medium text-neutral-900 truncate">{s.name}</span>
                        <span className="block text-[12.5px] text-neutral-500 truncate">{describeStudentBatches(s, room.classes) || s.className || '—'}</span>
                      </span>
                      <span className="hidden sm:block w-28 shrink-0 text-[13px] tabular-nums text-neutral-500">{s.phone || '—'}</span>
                      <span className="w-16 shrink-0 text-right text-[12.5px] text-neutral-400">{joined(s)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Box>
        </div>
      </main>
    </div>
  );
}
