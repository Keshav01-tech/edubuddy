import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, Clock, Loader2, PhoneCall, PhoneOff, Settings2, Sparkles, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { PageHeader, EmptyState } from '../components/ui';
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

function Badge({ call }) {
  if (LIVE[call.status]) {
    return <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[#eef7fc] text-[#005a9c] ring-1 ring-[#cfe6f5] text-[11px] font-semibold"><Loader2 className="w-3 h-3 animate-spin" />{LIVE[call.status]}</span>;
  }
  if (call.status === 'failed') return <span className="inline-flex items-center h-6 px-2 rounded-full bg-rose-50 text-rose-700 ring-1 ring-rose-200 text-[11px] font-semibold">Could not call</span>;
  const o = OUTCOME[call.outcome] || OUTCOME.unclear;
  return <span className={`inline-flex items-center h-6 px-2 rounded-full ring-1 text-[11px] font-semibold ${o.tone}`}>{o.label}</span>;
}

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const mins = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');

function SettingsCard({ settings, canEdit, onSaved }) {
  const [form, setForm] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => setForm(settings), [settings]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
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
  return (
    <section className="bg-white rounded-3xl shadow-card p-5 space-y-4">
      <div className="flex items-center gap-2"><Settings2 className="w-4 h-4 text-neutral-500" /><h2 className="text-sm font-semibold text-neutral-900">Call settings</h2></div>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={!!form.auto} onChange={set('auto')} disabled={!canEdit} className="mt-1 h-4 w-4 accent-[#005a9c]" />
        <span>
          <span className="block text-sm font-medium text-neutral-900">Call automatically every day</span>
          <span className="block text-xs text-neutral-500">Around 10:30 AM, parents whose fee is overdue. Not again within the gap days, and not before a promised date.</span>
        </span>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="block text-xs font-semibold text-neutral-600 mb-1">Speak in</span>
          <select value={form.language} onChange={set('language')} disabled={!canEdit} className={field}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="block"><span className="block text-xs font-semibold text-neutral-600 mb-1">Office number (for "talk to someone")</span>
          <input value={form.officeNumber} onChange={set('officeNumber')} disabled={!canEdit} placeholder="98xxxxxxxx" className={field} />
        </label>
        <label className="block"><span className="block text-xs font-semibold text-neutral-600 mb-1">Days between calls</span>
          <input type="number" min="1" max="60" value={form.gapDays} onChange={set('gapDays')} disabled={!canEdit} className={field} />
        </label>
        <label className="block"><span className="block text-xs font-semibold text-neutral-600 mb-1">Wait after due date (days)</span>
          <input type="number" min="0" max="60" value={form.graceDays} onChange={set('graceDays')} disabled={!canEdit} className={field} />
        </label>
      </div>
      {canEdit ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={save} disabled={busy} className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save settings'}</button>
          {msg && <span className={`text-xs ${msg === 'Saved' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg}</span>}
        </div>
      ) : <p className="text-xs text-neutral-500">Only the institute admin can change these.</p>}
    </section>
  );
}

function CallRow({ call }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-3">
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full text-left flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-neutral-900 truncate">{call.studentName} <span className="font-normal text-neutral-500">· {call.className}</span></span>
          <span className="block text-xs text-neutral-500">{when(call.createdAt)} · {formatMoney(call.due)} due · ••{call.phoneLast4}{call.durationSec ? ` · ${mins(call.durationSec)}` : ''}{call.by ? ` · ${call.by}` : ''}</span>
        </span>
        {call.promiseDate && <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CalendarClock className="w-3.5 h-3.5" />{formatDate(call.promiseDate)}</span>}
        <Badge call={call} />
        {(call.transcript?.length > 0 || call.note || call.error) && <ChevronDown className={`w-4 h-4 text-neutral-400 transition ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <div className="mt-3 rounded-2xl bg-neutral-50 p-3 space-y-2 text-sm">
          {call.note && <p className="text-neutral-800"><span className="font-semibold">Note: </span>{call.note}</p>}
          {call.error && <p className="text-rose-700">{call.error}</p>}
          {call.agentError && <p className="text-rose-700">Agent: {call.agentError}</p>}
          {call.transcript?.length > 0 && (
            <ol className="space-y-1.5 max-h-72 overflow-y-auto">
              {call.transcript.map((l, i) => (
                <li key={i} className={`flex gap-2 ${l.role === 'parent' ? '' : 'text-neutral-600'}`}>
                  <span className={`shrink-0 w-14 text-[11px] font-bold uppercase tracking-wide pt-0.5 ${l.role === 'parent' ? 'text-[#005a9c]' : 'text-neutral-400'}`}>{l.role === 'parent' ? 'Parent' : 'AI'}</span>
                  <span>{l.text}</span>
                </li>
              ))}
            </ol>
          )}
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

  const load = useCallback(() => callsApi('list').then((r) => { setData(r); setError(''); }).catch((err) => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  // While calls are live, refresh every few seconds.
  const live = data?.calls?.some((c) => LIVE[c.status]);
  useEffect(() => {
    if (!live) return undefined;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [live, load]);

  const owing = useMemo(() => (data?.owing || []).filter((o) => filter === 'all' || (filter === 'due' && o.dueToday)), [data, filter]);
  const callable = owing.filter((o) => o.hasPhone);
  const totalDue = (data?.owing || []).reduce((s, o) => s + o.due, 0);
  const promised = (data?.calls || []).filter((c) => c.outcome === 'promised' && c.promiseDate >= new Date().toISOString().slice(0, 10)).length;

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

  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(0, 25)));

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-14">
        <PageHeader icon={PhoneCall} eyebrow="AI · Fees" title="AI fee calls"
          subtitle="The AI calls parents, tells them the pending fee, answers questions about fees, attendance and marks, notes when they will pay, and can connect them to your office." />

        {error && <p className="mb-4 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}
        {!data ? (
          !error && <div className="py-16 grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-neutral-400" /></div>
        ) : (
          <div className="space-y-5">
            {!data.setup.ready && (
              <div className="rounded-2xl bg-amber-50 ring-1 ring-amber-200 p-4 text-sm text-amber-900">
                <p className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> AI calls are not set up yet</p>
                <p className="mt-1">Add these in Vercel → Settings → Environment Variables, then redeploy: <span className="font-mono text-xs">{data.setup.missing.join(', ')}</span>. Steps are in <span className="font-mono text-xs">voice-bridge/README.md</span>.</p>
              </div>
            )}
            {!data.callHours.open && (
              <p className="rounded-xl bg-neutral-100 text-neutral-700 text-sm px-3 py-2 flex items-center gap-2"><Clock className="w-4 h-4" /> Calls go out only between {data.callHours.from} AM and {data.callHours.to - 12} PM.</p>
            )}
            {notice && <p className="rounded-xl bg-[#eef7fc] text-[#0b3d66] text-sm px-3 py-2 flex items-center justify-between gap-2">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss"><X className="w-4 h-4" /></button></p>}

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="rounded-3xl bg-white shadow-card p-4"><p className="text-xs font-semibold text-neutral-500">Pending fees</p><p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(totalDue)}</p><p className="text-xs text-neutral-500">{data.owing.length} students</p></div>
              <div className="rounded-3xl bg-white shadow-card p-4"><p className="text-xs font-semibold text-neutral-500">Due for a call today</p><p className="mt-1 text-2xl font-semibold tabular-nums">{data.owing.filter((o) => o.dueToday).length}</p><p className="text-xs text-neutral-500">Overdue, not called recently</p></div>
              <div className="rounded-3xl bg-white shadow-card p-4"><p className="text-xs font-semibold text-neutral-500">Promises to pay</p><p className="mt-1 text-2xl font-semibold tabular-nums">{promised}</p><p className="text-xs text-neutral-500">Dates still ahead</p></div>
            </div>

            <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
              <div className="space-y-5 min-w-0">
                <section className="bg-white rounded-3xl shadow-card p-5">
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <h2 className="text-sm font-semibold text-neutral-900 mr-auto">Parents to call</h2>
                    <div className="inline-flex rounded-xl bg-neutral-100 p-1">
                      {[['all', 'All pending'], ['due', 'Due today']].map(([id, label]) => (
                        <button key={id} type="button" onClick={() => setFilter(id)} className={`h-8 px-3 rounded-lg text-xs font-semibold ${filter === id ? 'bg-white text-[#005a9c] shadow-sm' : 'text-neutral-600'}`}>{label}</button>
                      ))}
                    </div>
                    <button type="button" disabled={busy || !picked.length || !data.setup.ready || !data.callHours.open} onClick={() => start(picked)}
                      className="h-9 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Call selected ({picked.length})
                    </button>
                  </div>
                  {owing.length === 0 ? (
                    <EmptyState icon={CheckCircle2} title={filter === 'due' ? 'Nobody is due for a call today' : 'No pending fees'} text="Parents with pending fees appear here." />
                  ) : (
                    <div className="overflow-x-auto -mx-5">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-neutral-500 border-b border-neutral-100">
                            <th className="py-2 pl-5 pr-2 w-8">
                              <input type="checkbox" aria-label="Select all" className="h-4 w-4 accent-[#005a9c]"
                                checked={callable.length > 0 && callable.slice(0, 25).every((o) => picked.includes(o.id))}
                                onChange={(e) => setPicked(e.target.checked ? callable.slice(0, 25).map((o) => o.id) : [])} />
                            </th>
                            <th className="py-2 px-2">Student</th>
                            <th className="py-2 px-2 text-right">Due</th>
                            <th className="py-2 px-2 hidden md:table-cell">Due date</th>
                            <th className="py-2 px-2 hidden sm:table-cell">Last call</th>
                            <th className="py-2 pl-2 pr-5 text-right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {owing.map((o) => {
                            const overdue = o.feeDate && o.feeDate < new Date().toISOString().slice(0, 10);
                            return (
                              <tr key={o.id} className="hover:bg-neutral-50/60">
                                <td className="py-2.5 pl-5 pr-2"><input type="checkbox" disabled={!o.hasPhone} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} className="h-4 w-4 accent-[#005a9c]" aria-label={`Select ${o.name}`} /></td>
                                <td className="py-2.5 px-2">
                                  <Link to={`/students/${o.id}`} className="font-medium text-neutral-900 hover:text-[#005a9c]">{o.name}</Link>
                                  <p className="text-xs text-neutral-500">{o.className}{o.hasPhone ? ` · ••${o.phoneLast4}` : ' · no phone'}{o.dueToday && <span className="ml-1.5 text-[#005a9c] font-semibold">· due today</span>}</p>
                                </td>
                                <td className="py-2.5 px-2 text-right font-semibold tabular-nums">{formatMoney(o.due)}</td>
                                <td className={`py-2.5 px-2 hidden md:table-cell whitespace-nowrap ${overdue ? 'text-rose-700 font-medium' : 'text-neutral-600'}`}>{formatDate(o.feeDate) || '—'}</td>
                                <td className="py-2.5 px-2 hidden sm:table-cell">
                                  {o.lastCall ? <div className="flex flex-col items-start gap-0.5"><Badge call={o.lastCall} /><span className="text-[11px] text-neutral-400">{when(o.lastCall.createdAt)}</span></div> : <span className="text-xs text-neutral-400">Never</span>}
                                </td>
                                <td className="py-2.5 pl-2 pr-5 text-right">
                                  <button type="button" onClick={() => start([o.id])} disabled={busy || !o.hasPhone || !data.setup.ready || !data.callHours.open}
                                    className="h-8 px-3 rounded-lg ring-1 ring-neutral-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-neutral-50 disabled:opacity-40" title={o.hasPhone ? 'Call this parent with AI' : 'No phone number saved'}>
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
                </section>

                <section className="bg-white rounded-3xl shadow-card p-5">
                  <h2 className="text-sm font-semibold text-neutral-900">Recent calls</h2>
                  {data.calls.length === 0 ? (
                    <p className="mt-3 text-sm text-neutral-500">No calls yet.</p>
                  ) : (
                    <ul className="mt-1 divide-y divide-neutral-100">{data.calls.map((c) => <CallRow key={c.id} call={c} />)}</ul>
                  )}
                </section>
              </div>

              <div className="space-y-5">
                <SettingsCard settings={data.settings} canEdit={user?.role === 'admin'} onSaved={(s) => setData((d) => ({ ...d, settings: s }))} />
                <section className="rounded-3xl bg-white shadow-card p-5 text-sm text-neutral-600 space-y-2">
                  <h2 className="text-sm font-semibold text-neutral-900">What the AI does on a call</h2>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>Says it is your institute's AI assistant and checks it is speaking to the parent before sharing anything.</li>
                    <li>Tells the pending fee and due date, and answers questions about fees, attendance and recent marks.</li>
                    <li>Notes the date the parent promises to pay; no more calls until then.</li>
                    <li>Connects the parent to your office number when they ask for a person.</li>
                    <li>Never threatens, offers discounts or shares details with anyone else.</li>
                  </ul>
                </section>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
