import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Bot, CalendarClock, CheckCircle2, ChevronDown, HandCoins, Headphones, Loader2, PhoneCall, PhoneOff, Search, Settings2,
  ShieldCheck, Sparkles, Wallet, X, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { EmptyState } from '../components/ui';
import { formatMoney, formatDate } from '../services/classroom';
import { getToken } from '../services/cloud';

export async function callsApi(action, payload = {}) {
  let res;
  try {
    res = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your internet connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

export const OUTCOME = {
  promised: { label: 'Promised to pay', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  paid_already: { label: 'Says already paid', tone: 'bg-sky-50 text-sky-700 ring-sky-200' },
  callback: { label: 'Call back later', tone: 'bg-amber-50 text-amber-800 ring-amber-200' },
  dispute: { label: 'Disputes the fee', tone: 'bg-rose-50 text-rose-700 ring-rose-200' },
  refused: { label: 'Refused', tone: 'bg-rose-50 text-rose-700 ring-rose-200' },
  wrong_person: { label: 'Wrong person', tone: 'bg-neutral-100 text-neutral-700 ring-neutral-200' },
  transferred: { label: 'Sent to office', tone: 'bg-indigo-50 text-indigo-700 ring-indigo-200' },
  not_reached: { label: 'Not reached', tone: 'bg-neutral-100 text-neutral-600 ring-neutral-200' },
  unclear: { label: 'Unclear', tone: 'bg-neutral-100 text-neutral-700 ring-neutral-200' },
};
const LIVE = { queued: 'Starting…', ringing: 'Ringing…', 'in-progress': 'On call…' };
const LANGS = [['hi', 'Hindi'], ['hinglish', 'Hinglish'], ['en', 'English']];
const todayIso = () => new Date().toISOString().slice(0, 10);
const daysLate = (iso) => (iso ? Math.floor((Date.parse(todayIso()) - Date.parse(iso)) / 86400000) : 0);
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const mins = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');

function Badge({ call }) {
  if (LIVE[call.status]) {
    return <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[#eef7fc] text-[#005a9c] ring-1 ring-[#cfe6f5] text-[11px] font-semibold whitespace-nowrap"><Loader2 className="w-3 h-3 animate-spin" />{LIVE[call.status]}</span>;
  }
  if (call.status === 'failed') return <span className="inline-flex items-center h-6 px-2 rounded-full bg-rose-50 text-rose-700 ring-1 ring-rose-200 text-[11px] font-semibold whitespace-nowrap">Could not call</span>;
  const o = OUTCOME[call.outcome] || OUTCOME.unclear;
  return <span className={`inline-flex items-center h-6 px-2 rounded-full ring-1 text-[11px] font-semibold whitespace-nowrap ${o.tone}`}>{o.label}</span>;
}

function Stat({ icon: Icon, label, value, hint, tone }) {
  return (
    <div className="rounded-2xl bg-white ring-1 ring-neutral-200/70 p-4 flex items-start gap-3.5">
      <span className={`h-10 w-10 shrink-0 rounded-xl grid place-items-center ${tone}`}><Icon className="w-[18px] h-[18px]" /></span>
      <div className="min-w-0">
        <p className="text-[12.5px] font-medium text-neutral-500">{label}</p>
        <p className="mt-0.5 text-[1.45rem] leading-tight font-semibold tracking-tight text-neutral-900 tabular-nums">{value}</p>
        <p className="mt-0.5 text-xs text-neutral-400 truncate">{hint}</p>
      </div>
    </div>
  );
}

const PAGE_SIZES = [10, 25, 50];

/** Page numbers with gaps: 1 … 4 5 6 … 12 */
function pageList(page, pages) {
  const want = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const out = [];
  [...want].sort((a, b) => a - b).forEach((n, i, arr) => { if (i && n - arr[i - 1] > 1) out.push('gap' + n); out.push(n); });
  return out;
}

function Pagination({ page, pages, size, total, onPage, onSize }) {
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(page * size, total);
  const btn = 'h-8 min-w-8 px-2 rounded-lg text-xs font-semibold grid place-items-center transition';
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-neutral-100">
      <p className="text-xs text-neutral-500 mr-auto">Showing <span className="font-semibold text-neutral-800">{from}–{to}</span> of <span className="font-semibold text-neutral-800">{total}</span></p>
      <label className="hidden sm:flex items-center gap-2 text-xs text-neutral-500">Rows
        <select value={size} onChange={(e) => onSize(Number(e.target.value))} className="!h-8 !py-0 !pl-2.5 !pr-7 !text-xs rounded-lg ring-1 ring-neutral-200 bg-white">
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      {pages > 1 && (
        <nav className="flex items-center gap-1" aria-label="Pages">
          <button type="button" onClick={() => onPage(page - 1)} disabled={page === 1} className={`${btn} text-neutral-600 ring-1 ring-neutral-200 hover:bg-neutral-50 disabled:opacity-40`} aria-label="Previous page"><ChevronLeft className="w-4 h-4" /></button>
          {pageList(page, pages).map((n) => (typeof n === 'string'
            ? <span key={n} className="px-1 text-xs text-neutral-400">…</span>
            : <button key={n} type="button" onClick={() => onPage(n)} aria-current={n === page ? 'page' : undefined}
                className={`${btn} ${n === page ? 'bg-[#005a9c] text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}>{n}</button>))}
          <button type="button" onClick={() => onPage(page + 1)} disabled={page === pages} className={`${btn} text-neutral-600 ring-1 ring-neutral-200 hover:bg-neutral-50 disabled:opacity-40`} aria-label="Next page"><ChevronRight className="w-4 h-4" /></button>
        </nav>
      )}
    </div>
  );
}

function Switch({ checked, onChange, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-[#005a9c]' : 'bg-neutral-300'}`}>
      <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  );
}

function SettingsCard({ settings, canEdit, onSaved }) {
  const [form, setForm] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => setForm(settings), [settings]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(settings);
  const save = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await callsApi('settings', { settings: { ...form, gapDays: Number(form.gapDays), graceDays: Number(form.graceDays) } });
      onSaved(r.settings);
      setMsg('Saved');
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  };
  const field = 'w-full h-10 px-3 text-sm bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c] disabled:bg-neutral-50';
  const label = 'block text-[12.5px] font-medium text-neutral-700 mb-1.5';
  return (
    <section className="bg-white rounded-2xl ring-1 ring-neutral-200/70">
      <div className="flex items-center gap-2 px-5 h-14 border-b border-neutral-100">
        <Settings2 className="w-4 h-4 text-neutral-400" /><h2 className="text-[15px] font-semibold text-neutral-900">Call settings</h2>
      </div>
      <div className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-4 rounded-xl bg-neutral-50 p-3.5">
          <span>
            <span className="block text-sm font-semibold text-neutral-900">Call automatically every day</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-neutral-500">Around 10:30 AM, parents with overdue fees. Skips anyone called within the gap, or who promised a later date.</span>
          </span>
          <Switch checked={!!form.auto} disabled={!canEdit} onChange={(v) => setForm((f) => ({ ...f, auto: v }))} />
        </div>
        <label className="block"><span className={label}>AI speaks in</span>
          <select value={form.language} onChange={set('language')} disabled={!canEdit} className={field}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="block"><span className={label}>Office number</span>
          <input value={form.officeNumber} onChange={set('officeNumber')} disabled={!canEdit} placeholder="98xxxxxxxx" inputMode="tel" className={field} />
          <span className="mt-1 block text-[11.5px] text-neutral-400">Parents who ask for a person are connected here.</span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={label}>Days between calls</span>
            <input type="number" min="1" max="60" value={form.gapDays} onChange={set('gapDays')} disabled={!canEdit} className={field} />
          </label>
          <label className="block"><span className={label}>Wait after due date</span>
            <input type="number" min="0" max="60" value={form.graceDays} onChange={set('graceDays')} disabled={!canEdit} className={field} />
          </label>
        </div>
        {canEdit ? (
          <div className="flex items-center gap-3 pt-1">
            <button type="button" onClick={save} disabled={busy || !dirty} className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Save settings'}</button>
            {msg && <span className={`text-xs ${msg === 'Saved' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg}</span>}
          </div>
        ) : <p className="text-xs text-neutral-500">Only the institute admin can change these.</p>}
      </div>
    </section>
  );
}

const STEPS = [
  [ShieldCheck, 'Checks it is the parent', 'Introduces itself as your AI assistant before sharing anything.'],
  [Wallet, 'Tells the pending fee', 'And answers questions on fees, attendance and recent marks.'],
  [CalendarClock, 'Notes a promise to pay', 'No more calls until that date.'],
  [Headphones, 'Connects to your office', 'When the parent asks to talk to a person.'],
];

function HowItWorks() {
  return (
    <section className="bg-white rounded-2xl ring-1 ring-neutral-200/70 p-5">
      <h2 className="text-[15px] font-semibold text-neutral-900">What the AI does on a call</h2>
      <ol className="mt-4 space-y-4">
        {STEPS.map(([Icon, title, text]) => (
          <li key={title} className="flex gap-3">
            <span className="h-8 w-8 shrink-0 rounded-lg grid place-items-center bg-brand-50 text-[#005a9c]"><Icon className="w-4 h-4" /></span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold text-neutral-900">{title}</span>
              <span className="block text-xs leading-relaxed text-neutral-500">{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 rounded-lg bg-neutral-50 px-3 py-2 text-[11.5px] text-neutral-500">It never threatens, offers discounts, or shares details with anyone else.</p>
    </section>
  );
}

function CallRow({ call }) {
  const [open, setOpen] = useState(false);
  const more = call.transcript?.length > 0 || call.note || call.error || call.agentError;
  return (
    <li>
      <button type="button" onClick={() => more && setOpen((v) => !v)} className={`w-full text-left flex items-center gap-3 px-5 py-3.5 ${more ? 'hover:bg-neutral-50/70' : 'cursor-default'}`}>
        <span className="h-9 w-9 shrink-0 rounded-full grid place-items-center bg-neutral-100 text-[12px] font-semibold text-neutral-600">{initials(call.studentName)}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-neutral-900 truncate">{call.studentName} <span className="font-normal text-neutral-400">· {call.className}</span></span>
          <span className="block text-xs text-neutral-500 truncate">
            {when(call.createdAt)}{call.durationSec ? ` · ${mins(call.durationSec)} min` : ''} · {formatMoney(call.due)} due{call.by ? ` · ${call.by}` : ''}
          </span>
        </span>
        {call.promiseDate && <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap"><CalendarClock className="w-3.5 h-3.5" />{formatDate(call.promiseDate)}</span>}
        <Badge call={call} />
        <ChevronDown className={`w-4 h-4 shrink-0 transition ${more ? 'text-neutral-400' : 'text-transparent'} ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-5 pb-4 sm:pl-[4.25rem]">
          <div className="rounded-xl bg-neutral-50 ring-1 ring-neutral-100 p-3.5 space-y-2.5 text-sm">
            {call.note && <p className="text-neutral-800"><span className="font-semibold">Note: </span>{call.note}</p>}
            {call.error && <p className="flex items-start gap-1.5 text-rose-700"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{call.error}</p>}
            {call.agentError && <p className="text-rose-700">Agent: {call.agentError}</p>}
            {call.transcript?.length > 0 && (
              <ol className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {call.transcript.map((l, i) => (
                  <li key={i} className={`flex ${l.role === 'parent' ? 'justify-end' : ''}`}>
                    <span className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13px] leading-snug ${l.role === 'parent' ? 'bg-[#005a9c] text-white rounded-br-md' : 'bg-white ring-1 ring-neutral-200 text-neutral-800 rounded-bl-md'}`}>
                      <span className={`block text-[10px] font-bold uppercase tracking-wide mb-0.5 ${l.role === 'parent' ? 'text-white/70' : 'text-neutral-400'}`}>{l.role === 'parent' ? 'Parent' : 'AI'}</span>
                      {l.text}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export default function FeeCalls() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);

  const load = useCallback(() => callsApi('list').then((r) => { setData(r); setError(''); }).catch((err) => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  // While calls are live, refresh every few seconds.
  const live = data?.calls?.some((c) => LIVE[c.status]);
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [live, load]);

  const q = query.trim().toLowerCase();
  const owing = useMemo(() => (data?.owing || [])
    .filter((o) => filter === 'all' || (filter === 'due' && o.dueToday))
    .filter((o) => !q || o.name.toLowerCase().includes(q) || String(o.className || '').toLowerCase().includes(q)), [data, filter, q]);
  const pages = Math.max(1, Math.ceil(owing.length / size));
  const current = Math.min(page, pages);
  const rows = owing.slice((current - 1) * size, current * size);
  // A new search or filter starts again at page 1.
  useEffect(() => { setPage(1); }, [filter, q, size]);
  const callable = rows.filter((o) => o.hasPhone);
  const all = data?.owing || [];
  const calls = data?.calls || [];
  const totalDue = all.reduce((s, o) => s + o.due, 0);
  const dueToday = all.filter((o) => o.dueToday && o.hasPhone);
  const promises = calls.filter((c) => c.outcome === 'promised' && c.promiseDate >= todayIso());
  const weekAgo = Date.now() - 7 * 86400000;
  const week = calls.filter((c) => Date.parse(c.createdAt) >= weekAgo && !LIVE[c.status]);
  const reached = week.filter((c) => c.status !== 'failed' && c.outcome && c.outcome !== 'not_reached').length;

  const start = async (ids) => {
    setBusy(true);
    setNotice('');
    try {
      const r = await callsApi('start', { studentIds: ids });
      setNotice(`${r.placed.length} call${r.placed.length === 1 ? '' : 's'} started${r.failed.length ? `, ${r.failed.length} could not start (${r.failed[0].error})` : ''}${r.skipped ? `, ${r.skipped} skipped (called in the last 10 minutes)` : ''}.`);
      setPicked([]);
      load();
    } catch (err) { setNotice(err.message); }
    setBusy(false);
  };
  const callDueToday = () => {
    const ids = dueToday.slice(0, 25).map((o) => o.id);
    if (ids.length && window.confirm(`Call ${ids.length} parent${ids.length === 1 ? '' : 's'} now?`)) start(ids);
  };
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(0, 25)));
  const allPicked = callable.length > 0 && callable.slice(0, 25).every((o) => picked.includes(o.id));

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-14">
        {error && <p className="mb-4 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}
        {!data ? (
          !error && <div className="py-24 grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-neutral-400" /></div>
        ) : (
          <div className="space-y-5">
            {/* Status strip: is the caller ready, what runs on its own, and the one big action. */}
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white ring-1 ring-neutral-200/70 px-4 py-3">
              <span className={`h-10 w-10 shrink-0 rounded-xl grid place-items-center ${data.setup.ready ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
                {data.setup.ready ? <Bot className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
                  {data.setup.ready ? <>AI caller is ready <span className="h-2 w-2 rounded-full bg-emerald-500" /></> : 'AI calls are not set up yet'}
                </p>
                <p className="text-xs text-neutral-500 truncate">
                  {data.setup.ready
                    ? (data.settings.auto ? `Calls overdue parents every day around 10:30 AM · speaks ${LANGS.find(([v]) => v === data.settings.language)?.[1] || 'Hindi'}` : 'Automatic daily calls are off · use the Call buttons below')
                    : <>Missing in Vercel: <span className="font-mono">{data.setup.missing.join(', ')}</span></>}
                </p>
              </div>
              <button type="button" onClick={callDueToday} disabled={busy || !dueToday.length || !data.setup.ready}
                className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <PhoneCall className="w-4 h-4" />} Call all due today{dueToday.length ? ` (${Math.min(dueToday.length, 25)})` : ''}
              </button>
            </div>

            {notice && (
              <p className="rounded-xl bg-[#eef7fc] ring-1 ring-[#cfe6f5] text-[#0b3d66] text-sm px-4 py-2.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</span>
                <button type="button" onClick={() => setNotice('')} aria-label="Dismiss" className="h-7 w-7 grid place-items-center rounded-lg hover:bg-white"><X className="w-4 h-4" /></button>
              </p>
            )}

            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
              <Stat icon={Wallet} tone="bg-rose-50 text-rose-600" label="Pending fees" value={formatMoney(totalDue)} hint={`${all.length} students`} />
              <Stat icon={CalendarClock} tone="bg-amber-50 text-amber-600" label="Due for a call today" value={all.filter((o) => o.dueToday).length} hint="Overdue, not called recently" />
              <Stat icon={PhoneCall} tone="bg-brand-50 text-[#005a9c]" label="Calls this week" value={week.length} hint={week.length ? `${reached} reached a parent` : 'No calls yet'} />
              <Stat icon={HandCoins} tone="bg-emerald-50 text-emerald-600" label="Promised to pay" value={formatMoney(promises.reduce((s, c) => s + (c.due || 0), 0))} hint={`${promises.length} parent${promises.length === 1 ? '' : 's'}, dates ahead`} />
            </div>

            <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
              <div className="space-y-5 min-w-0">
                <section className="bg-white rounded-2xl ring-1 ring-neutral-200/70 overflow-hidden">
                  <div className="flex flex-wrap items-center gap-3 px-5 py-3.5 border-b border-neutral-100">
                    <h2 className="text-[15px] font-semibold text-neutral-900 mr-auto">Parents to call <span className="ml-1 text-sm font-normal text-neutral-400">{owing.length}</span></h2>
                    <label className="flex items-center gap-2 h-9 w-full sm:w-52 px-3 rounded-xl bg-neutral-50 ring-1 ring-neutral-200 focus-within:ring-2 focus-within:ring-brand-300">
                      <Search className="w-4 h-4 text-neutral-400" />
                      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student" className="!h-auto !p-0 !ring-0 !shadow-none !border-0 !bg-transparent min-w-0 flex-1 text-sm outline-none" />
                    </label>
                    <div className="inline-flex rounded-xl bg-neutral-100 p-1">
                      {[['all', 'All pending'], ['due', 'Due today']].map(([id, label]) => (
                        <button key={id} type="button" onClick={() => setFilter(id)} className={`h-7 px-3 rounded-lg text-xs font-semibold transition ${filter === id ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}>{label}</button>
                      ))}
                    </div>
                  </div>

                  {picked.length > 0 && (
                    <div className="flex items-center gap-3 px-5 py-2.5 bg-[#eef7fc] border-b border-[#cfe6f5]">
                      <span className="text-sm font-semibold text-[#0b3d66]">{picked.length} selected</span>
                      <button type="button" onClick={() => setPicked([])} className="text-xs font-semibold text-[#005a9c] hover:underline">Clear</button>
                      <button type="button" disabled={busy || !data.setup.ready} onClick={() => start(picked)}
                        className="ml-auto h-8 px-3.5 rounded-lg bg-[#005a9c] hover:bg-[#1b365d] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Call {picked.length} with AI
                      </button>
                    </div>
                  )}

                  {owing.length === 0 ? (
                    <EmptyState icon={CheckCircle2} title={q ? 'No student matches' : filter === 'due' ? 'Nobody is due for a call today' : 'No pending fees'} text={q ? 'Try another name or class.' : 'Parents with pending fees appear here.'} />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-neutral-400 bg-neutral-50/70">
                            <th className="py-2.5 pl-5 pr-2 w-10">
                              <input type="checkbox" aria-label="Select all" className="h-4 w-4 accent-[#005a9c] align-middle" checked={allPicked}
                                onChange={(e) => setPicked(e.target.checked ? callable.slice(0, 25).map((o) => o.id) : [])} />
                            </th>
                            <th className="py-2.5 px-2 font-semibold">Student</th>
                            <th className="py-2.5 px-2 font-semibold text-right">Due</th>
                            <th className="py-2.5 px-3 font-semibold hidden md:table-cell">Due date</th>
                            <th className="py-2.5 px-2 font-semibold hidden sm:table-cell">Last call</th>
                            <th className="py-2.5 pl-2 pr-5" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {rows.map((o) => {
                            const late = daysLate(o.feeDate);
                            return (
                              <tr key={o.id} className={`transition-colors ${picked.includes(o.id) ? 'bg-[#f5fafd]' : 'hover:bg-neutral-50/70'}`}>
                                <td className="py-3 pl-5 pr-2"><input type="checkbox" disabled={!o.hasPhone} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} className="h-4 w-4 accent-[#005a9c] align-middle" aria-label={`Select ${o.name}`} /></td>
                                <td className="py-3 px-2">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <span className="hidden sm:grid h-9 w-9 shrink-0 rounded-full place-items-center bg-neutral-100 text-[12px] font-semibold text-neutral-600">{initials(o.name)}</span>
                                    <div className="min-w-0">
                                      <Link to={`/students/${o.id}`} className="block truncate font-semibold text-neutral-900 hover:text-[#005a9c]">{o.name}</Link>
                                      <p className="flex items-center gap-1.5 text-xs text-neutral-500 whitespace-nowrap">
                                        {o.className}<span className="text-neutral-300">·</span>{o.hasPhone ? `••${o.phoneLast4}` : <span className="text-rose-600">No phone</span>}
                                        {o.dueToday && <span className="ml-1 inline-flex h-[18px] items-center rounded-md bg-amber-50 px-1.5 text-[10.5px] font-semibold text-amber-700 ring-1 ring-amber-200">Due today</span>}
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-2 text-right font-semibold text-neutral-900 tabular-nums whitespace-nowrap">{formatMoney(o.due)}</td>
                                <td className="py-3 px-3 hidden md:table-cell whitespace-nowrap">
                                  <span className="block text-neutral-700">{formatDate(o.feeDate) || '—'}</span>
                                  {late > 0 && <span className="block text-xs font-medium text-rose-600">{late} day{late === 1 ? '' : 's'} late</span>}
                                </td>
                                <td className="py-3 px-2 hidden sm:table-cell">
                                  {o.lastCall ? <div className="flex flex-col items-start gap-0.5"><Badge call={o.lastCall} /><span className="text-[11px] text-neutral-400">{when(o.lastCall.createdAt)}</span></div> : <span className="text-xs text-neutral-400">Not called yet</span>}
                                </td>
                                <td className="py-3 pl-2 pr-5 text-right">
                                  <button type="button" onClick={() => start([o.id])} disabled={busy || !o.hasPhone || !data.setup.ready}
                                    className="h-8 px-3 rounded-lg bg-white ring-1 ring-neutral-200 text-xs font-semibold text-neutral-800 inline-flex items-center gap-1.5 hover:bg-[#005a9c] hover:text-white hover:ring-[#005a9c] transition disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-neutral-800 disabled:hover:ring-neutral-200"
                                    title={o.hasPhone ? 'Call this parent with AI' : 'No phone number saved'}>
                                    {o.hasPhone ? <PhoneCall className="w-3.5 h-3.5" /> : <PhoneOff className="w-3.5 h-3.5" />} Call
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {owing.length > 0 && (
                    <Pagination page={current} pages={pages} size={size} total={owing.length} onSize={setSize}
                      onPage={(n) => setPage(Math.min(Math.max(1, n), pages))} />
                  )}
                </section>

                <section className="bg-white rounded-2xl ring-1 ring-neutral-200/70 overflow-hidden">
                  <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-neutral-100">
                    <h2 className="text-[15px] font-semibold text-neutral-900">Recent calls</h2>
                    {live && <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#005a9c]"><span className="h-2 w-2 rounded-full bg-[#005a9c] animate-pulse" />Live</span>}
                  </div>
                  {calls.length === 0 ? (
                    <EmptyState icon={PhoneCall} title="No calls yet" text="Calls you start, and the daily automatic calls, appear here with what the parent said." />
                  ) : (
                    <ul className="divide-y divide-neutral-100">{calls.map((c) => <CallRow key={c.id} call={c} />)}</ul>
                  )}
                </section>
              </div>

              <div className="space-y-5 lg:sticky lg:top-20">
                <SettingsCard settings={data.settings} canEdit={user?.role === 'admin'} onSaved={(s) => setData((d) => ({ ...d, settings: s }))} />
                <HowItWorks />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
