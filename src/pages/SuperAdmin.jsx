import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, ShieldCheck, LogOut, X, Trash2, Copy, Check, RefreshCw, KeyRound, Pencil,
  Search, Users, GraduationCap, IndianRupee, Megaphone, Building2, LayoutDashboard,
  Menu, ArrowUpDown, ArrowUp, ArrowDown, ChevronRight, BarChart3, TrendingUp, Receipt, Target,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { suggestPassword } from '../services/admins';
import { callDb } from '../services/cloud';

const field = 'w-full h-12 px-4 text-base bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c] placeholder:text-neutral-400';

/* ───────── format helpers ───────── */
const fmtINR = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const fmtShort = (n) => {
  const v = Number(n) || 0;
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(v % 10000000 ? 1 : 0)}Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(v % 100000 ? 1 : 0)}L`;
  if (v >= 1000) return `₹${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k`;
  return `₹${v}`;
};
const fmtNum = (n) => (Number(n) || 0).toLocaleString('en-IN');
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
};
const lastMonths = (n) => {
  const out = [];
  const d = new Date();
  d.setDate(1);
  for (let i = n - 1; i >= 0; i -= 1) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(monthKey(x));
  }
  return out;
};

/* ───────── charts ───────── */
function BarChart({ series, color = '#005a9c', money = false, height = 180 }) {
  const [hover, setHover] = useState(-1);
  const max = Math.max(1, ...series.map((d) => d.value));
  return (
    <div>
      <div className="relative flex items-end gap-2" style={{ height }}>
        {series.map((d, i) => {
          const h = Math.max(2, Math.round((d.value / max) * (height - 24)));
          return (
            <div key={d.label + i} className="group relative flex-1 flex flex-col items-center justify-end"
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(-1)}>
              {hover === i && (
                <div className="pointer-events-none absolute -top-1 z-10 -translate-y-full whitespace-nowrap rounded-lg bg-neutral-900 px-2 py-1 text-[11px] font-medium text-white">
                  {money ? fmtINR(d.value) : fmtNum(d.value)}
                </div>
              )}
              <div className="w-full max-w-[34px] rounded-t-[4px] transition-opacity"
                style={{ height: h, background: color, opacity: hover === -1 || hover === i ? 1 : 0.5 }} />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2">
        {series.map((d, i) => <span key={d.label + i} className="flex-1 text-center text-[11px] text-neutral-500">{d.label}</span>)}
      </div>
    </div>
  );
}

function TopBars({ rows, money = true, color = '#005a9c' }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-neutral-400">No data yet.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate text-neutral-700">{r.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-neutral-900">{money ? fmtINR(r.value) : fmtNum(r.value)}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-neutral-100 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ───────── forms ───────── */
function AdminForm({ onDone, onCancel }) {
  const [draft, setDraft] = useState(() => ({ name: '', institute: '', loginId: '', password: suggestPassword(), referredBy: '' }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => { setError(''); setDraft((d) => ({ ...d, [key]: e.target.value })); };
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try { const { admin } = await callDb('admins.create', draft); onDone(admin); }
    catch (err) { setError(err.message); } finally { setSaving(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-neutral-600">Institute name</span>
        <input className={field} value={draft.institute} onChange={set('institute')} placeholder="e.g. Bright Future Coaching" autoFocus />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-neutral-600">Owner name</span>
        <input className={field} value={draft.name} onChange={set('name')} placeholder="e.g. Rakesh Gupta" />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-neutral-600">Login ID *</span>
        <input className={field} value={draft.loginId} onChange={set('loginId')} placeholder="e.g. brightfuture" autoCapitalize="none" autoCorrect="off" required />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-neutral-600">Password *</span>
        <div className="flex gap-2">
          <input className={`${field} font-mono`} value={draft.password} onChange={set('password')} required minLength={6} />
          <button type="button" onClick={() => setDraft((d) => ({ ...d, password: suggestPassword() }))} className="h-12 w-12 shrink-0 grid place-items-center rounded-xl ring-1 ring-neutral-200 text-neutral-600 hover:bg-neutral-50" aria-label="New random password" title="New random password">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-neutral-600">Referred by code (optional)</span>
        <input className={`${field} font-mono uppercase`} value={draft.referredBy} onChange={set('referredBy')} placeholder="e.g. EDU-KMC123" />
      </label>
      {error && <p className="text-sm font-medium text-rose-600">{error}</p>}
      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onCancel} className="h-12 px-5 rounded-xl bg-neutral-100 text-sm font-semibold text-neutral-700 hover:bg-neutral-200">Cancel</button>
        <button type="submit" disabled={saving} className="flex-1 h-12 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold disabled:opacity-60">Create admin</button>
      </div>
    </form>
  );
}

function EditForm({ admin, onDone, onCancel }) {
  const [draft, setDraft] = useState({ institute: admin.institute || '', name: admin.name || '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => { setError(''); setDraft((d) => ({ ...d, [key]: e.target.value })); };
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try { await callDb('admins.update', { id: admin.id, institute: draft.institute, name: draft.name }); onDone(); }
    catch (err) { setError(err.message); } finally { setSaving(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm text-neutral-500">Login ID <span className="font-mono text-neutral-800">{admin.loginId}</span> can't be changed.</p>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-neutral-600">Institute name</span>
        <input className={field} value={draft.institute} onChange={set('institute')} placeholder="Institute name" autoFocus />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-neutral-600">Owner name</span>
        <input className={field} value={draft.name} onChange={set('name')} placeholder="Owner name" />
      </label>
      {error && <p className="text-sm font-medium text-rose-600">{error}</p>}
      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onCancel} className="h-12 px-5 rounded-xl bg-neutral-100 text-sm font-semibold text-neutral-700 hover:bg-neutral-200">Cancel</button>
        <button type="submit" disabled={saving} className="flex-1 h-12 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold disabled:opacity-60">Save changes</button>
      </div>
    </form>
  );
}

function CopyRow({ label, value, mono = true }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 py-1.5">
      <span className="w-24 shrink-0 text-xs text-neutral-500">{label}</span>
      <span className={`flex-1 min-w-0 truncate text-neutral-900 ${mono ? 'font-mono' : ''}`}>{value || '—'}</span>
      {value && (
        <button type="button" onClick={() => navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
          className="h-8 w-8 shrink-0 grid place-items-center rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100" aria-label={`Copy ${label}`}>
          {done ? <Check className="w-4 h-4 text-[#17653a]" /> : <Copy className="w-4 h-4" />}
        </button>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-neutral-900/40 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-xl pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-base font-semibold text-neutral-900">{title}</h2>
          <button type="button" onClick={onClose} className="h-10 w-10 -mr-2 grid place-items-center rounded-xl text-neutral-400 hover:bg-neutral-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-5 pb-5">{children}</div>
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, sub, tone = 'text-neutral-900' }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-medium text-neutral-500">{label}</p>
        <span className="h-8 w-8 grid place-items-center rounded-lg bg-[#eef4fb] text-[#005a9c]"><Icon className="w-4 h-4" /></span>
      </div>
      <p className={`mt-2 text-[26px] leading-none font-semibold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="mt-1.5 text-xs text-neutral-500">{sub}</p>}
    </div>
  );
}

const Card = ({ title, action, children, className = '' }) => (
  <section className={`rounded-2xl bg-white p-5 ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>
    {(title || action) && (
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-neutral-900">{title}</h3>
        {action}
      </div>
    )}
    {children}
  </section>
);

function LineChart({ series, color = '#005a9c', money = false, height = 180 }) {
  const [hover, setHover] = useState(-1);
  const W = 560; const H = height; const pad = 10;
  const max = Math.max(1, ...series.map((d) => d.value));
  const n = series.length;
  const x = (i) => pad + (i * (W - pad * 2)) / Math.max(1, n - 1);
  const y = (v) => H - 22 - (v / max) * (H - 36);
  const pts = series.map((d, i) => `${x(i)},${y(d.value)}`).join(' ');
  const area = `${pad},${H - 22} ${pts} ${W - pad},${H - 22}`;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} preserveAspectRatio="none"
        onMouseLeave={() => setHover(-1)}>
        <defs>
          <linearGradient id={`g-${color.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.18" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={area} fill={`url(#g-${color.replace('#', '')})`} />
        <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {series.map((d, i) => (
          <g key={i}>
            <rect x={x(i) - (W / n) / 2} y="0" width={W / n} height={H - 20} fill="transparent" onMouseEnter={() => setHover(i)} />
            <circle cx={x(i)} cy={y(d.value)} r={hover === i ? 4 : 2.5} fill="#fff" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
      <div className="relative -mt-1 flex">
        {series.map((d, i) => (
          <span key={i} className="flex-1 text-center text-[11px] text-neutral-500">{d.label}</span>
        ))}
      </div>
      {hover >= 0 && (
        <p className="mt-1 text-center text-xs font-medium text-neutral-700">{series[hover].label}: {money ? fmtINR(series[hover].value) : fmtNum(series[hover].value)}</p>
      )}
    </div>
  );
}

function Donut({ segments, centerLabel, centerValue }) {
  const total = Math.max(1, segments.reduce((s, x) => s + x.value, 0));
  const R = 54; const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex items-center gap-5">
      <svg viewBox="0 0 140 140" className="w-32 h-32 shrink-0">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#f1f5f9" strokeWidth="16" />
        {segments.map((s, i) => {
          const len = (s.value / total) * C;
          const el = (
            <circle key={i} cx="70" cy="70" r={R} fill="none" stroke={s.color} strokeWidth="16"
              strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" strokeLinecap="butt" />
          );
          offset += len;
          return el;
        })}
        <text x="70" y="66" textAnchor="middle" className="fill-neutral-900" style={{ fontSize: 22, fontWeight: 700 }}>{centerValue}</text>
        <text x="70" y="84" textAnchor="middle" className="fill-neutral-500" style={{ fontSize: 10 }}>{centerLabel}</text>
      </svg>
      <ul className="space-y-2 text-sm">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            <span className="text-neutral-600">{s.label}</span>
            <span className="ml-auto font-semibold tabular-nums text-neutral-900">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function KpiRow({ icon: Icon, label, value, sub }) {
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-neutral-200/70">
      <div className="flex items-center gap-1.5 text-neutral-500"><Icon className="w-3.5 h-3.5" /><span className="text-[11px] font-semibold">{label}</span></div>
      <p className="mt-1.5 text-xl font-bold tabular-nums text-neutral-900">{value}</p>
      {sub && <p className="text-[11px] text-neutral-500">{sub}</p>}
    </div>
  );
}

function AnalyticsView({ stats, admins, statOf, active }) {
  const t = stats.totals;
  const months = useMemo(() => lastMonths(6), []);
  const ser = (map, i = false) => months.map((k) => ({ label: monthLabel(k), value: (map && map[k]) || 0 }));
  const revSeries = ser(stats.revenueByMonth);
  const stuSeries = ser(stats.studentsByMonth);
  const paySeries = ser(stats.paymentsByMonth);
  const leadSeries = ser(stats.leadsByMonth);
  const instSeries = useMemo(() => {
    const byM = {};
    admins.forEach((a) => { const k = String(a.createdAt || '').slice(0, 7); if (k) byM[k] = (byM[k] || 0) + 1; });
    return months.map((k) => ({ label: monthLabel(k), value: byM[k] || 0 }));
  }, [admins, months]);
  const topStudents = useMemo(() => admins.map((a) => ({ label: a.institute || a.loginId, value: statOf(a).students || 0 })).sort((x, y) => y.value - x.value).slice(0, 6), [admins, stats]); // eslint-disable-line react-hooks/exhaustive-deps
  const topEnquiry = useMemo(() => admins.map((a) => ({ label: a.institute || a.loginId, value: statOf(a).leads || 0 })).sort((x, y) => y.value - x.value).slice(0, 6), [admins, stats]); // eslint-disable-line react-hooks/exhaustive-deps

  const inst = admins.length || 1;
  const avgStudents = t ? Math.round(t.students / inst) : 0;
  const avgRevenue = t ? Math.round(t.revenue / inst) : 0;
  const perTeacher = t && t.teachers ? Math.round(t.students / t.teachers) : 0;
  const avgPay = t && t.payments ? Math.round(t.revenue / t.payments) : 0;
  const perEnquiry = t && t.leads ? (t.students / t.leads) : 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <KpiRow icon={Users} label="Avg students / institute" value={fmtNum(avgStudents)} />
        <KpiRow icon={IndianRupee} label="Avg fees / institute" value={fmtShort(avgRevenue)} sub={fmtINR(avgRevenue)} />
        <KpiRow icon={GraduationCap} label="Students per teacher" value={perTeacher || '—'} />
        <KpiRow icon={Receipt} label="Avg fee / payment" value={fmtINR(avgPay)} sub={t ? `${fmtNum(t.payments)} payments` : ''} />
        <KpiRow icon={Target} label="Students per enquiry" value={perEnquiry ? `${perEnquiry.toFixed(1)}×` : '—'} sub={t ? `${fmtNum(t.students)} students · ${fmtNum(t.leads)} enquiries` : ''} />
        <KpiRow icon={ShieldCheck} label="Active institutes" value={`${admins.length ? Math.round((active / admins.length) * 100) : 0}%`} sub={`${active} of ${admins.length}`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="New students" action={<span className="text-xs text-neutral-500">Last 6 months</span>}>
          <BarChart series={stuSeries} color="#005a9c" />
        </Card>
        <Card title="Fees collected" action={<span className="text-xs text-neutral-500">Last 6 months</span>}>
          <LineChart series={revSeries} color="#005a9c" money />
        </Card>
        <Card title="Payments volume" action={<span className="text-xs text-neutral-500">Last 6 months</span>}>
          <BarChart series={paySeries} color="#8b5cf6" />
        </Card>
        <Card title="New enquiries" action={<span className="text-xs text-neutral-500">Last 6 months</span>}>
          <LineChart series={leadSeries} color="#14b8a6" />
        </Card>
        <Card title="New institutes" action={<span className="text-xs text-neutral-500">Last 6 months</span>}>
          <BarChart series={instSeries} color="#f59e0b" />
        </Card>
        <Card title="Active vs off">
          <Donut
            segments={[{ label: 'Active', value: active, color: '#17653a' }, { label: 'Off', value: admins.length - active, color: '#cbd5e1' }]}
            centerLabel="institutes" centerValue={admins.length}
          />
        </Card>
        <Card title="Top institutes by students">
          <TopBars rows={topStudents} money={false} color="#005a9c" />
        </Card>
        <Card title="Top institutes by enquiries">
          <TopBars rows={topEnquiry} money={false} color="#14b8a6" />
        </Card>
      </div>
    </div>
  );
}

/* ───────── detail drawer ───────── */
function Drawer({ admin, m, onClose, onEdit, onResetPassword, onToggle, onDelete }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-neutral-900/40" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Institute details" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full overflow-y-auto bg-[#f8f8f9] shadow-2xl animate-[slideIn_.2s_ease]">
        <div className="sticky top-0 bg-white/90 backdrop-blur border-b border-neutral-200/70 px-5 h-14 flex items-center justify-between">
          <span className="font-semibold text-neutral-900 truncate">{admin.institute || admin.loginId}</span>
          <button type="button" onClick={onClose} className="h-10 w-10 -mr-2 grid place-items-center rounded-xl text-neutral-400 hover:bg-neutral-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3">
            <span className="h-12 w-12 shrink-0 grid place-items-center rounded-2xl bg-[#005a9c] text-white font-semibold">{(admin.institute || admin.loginId || '?').slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0">
              <p className="font-semibold text-neutral-900 truncate">{admin.institute || admin.loginId}</p>
              <p className="text-xs text-neutral-500 truncate">{[admin.name, admin.createdAt && `added ${admin.createdAt}`].filter(Boolean).join(' · ')}</p>
            </div>
            <span className={`ml-auto shrink-0 h-7 px-3 rounded-full text-xs font-semibold grid place-items-center ${admin.active ? 'bg-[#e6f5ee] text-[#17653a]' : 'bg-neutral-100 text-neutral-600'}`}>{admin.active ? 'Active' : 'Off'}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[[Users, 'Students', fmtNum(m.students || 0)], [GraduationCap, 'Teachers', fmtNum(m.teachers || 0)], [IndianRupee, 'Fees collected', fmtINR(m.revenue || 0)], [Megaphone, 'Enquiries', fmtNum(m.leads || 0)]].map(([Icon, label, value]) => (
              <div key={label} className="rounded-xl bg-white p-3 ring-1 ring-neutral-200/70">
                <div className="flex items-center gap-1.5 text-neutral-500"><Icon className="w-3.5 h-3.5" /><span className="text-[11px] font-semibold">{label}</span></div>
                <p className="mt-1 text-lg font-bold tabular-nums text-neutral-900">{value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-white p-4 ring-1 ring-neutral-200/70">
            <p className="mb-1 text-xs font-semibold text-neutral-500">Credentials</p>
            <CopyRow label="Login ID" value={admin.loginId} />
            <CopyRow label="Password" value={admin.password} />
            <CopyRow label="Referral" value={admin.referralCode} />
            <p className="mt-1 text-xs text-neutral-500">
              {admin.referralsCount || 0} referred{admin.referredBy ? ` · joined via ${admin.referredBy}` : ''}
              {admin.password ? '' : ' · password is stored hashed; reset to get a new one'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onEdit} className="h-11 rounded-xl ring-1 ring-neutral-200 bg-white text-sm font-semibold text-neutral-700 hover:bg-neutral-50 inline-flex items-center justify-center gap-1.5"><Pencil className="w-4 h-4" /> Edit</button>
            <button type="button" onClick={onResetPassword} className="h-11 rounded-xl ring-1 ring-neutral-200 bg-white text-sm font-semibold text-neutral-700 hover:bg-neutral-50 inline-flex items-center justify-center gap-1.5"><KeyRound className="w-4 h-4" /> New password</button>
            <button type="button" onClick={onToggle} className="h-11 rounded-xl ring-1 ring-neutral-200 bg-white text-sm font-semibold text-neutral-700 hover:bg-neutral-50">{admin.active ? 'Turn off' : 'Turn on'}</button>
            <button type="button" onClick={onDelete} className="h-11 rounded-xl bg-rose-50 text-sm font-semibold text-rose-700 hover:bg-rose-100 inline-flex items-center justify-center gap-1.5"><Trash2 className="w-4 h-4" /> Delete</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ───────── main ───────── */
export default function SuperAdmin() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [admins, setAdmins] = useState([]);
  const [stats, setStats] = useState({ byInstitute: {}, totals: null, revenueByMonth: {}, leadsByMonth: {} });
  const [view, setView] = useState('overview');
  const [navOpen, setNavOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [created, setCreated] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState({ key: 'institute', dir: 'asc' });

  const load = async () => {
    const [{ admins: list }, s] = await Promise.all([
      callDb('admins.list'),
      callDb('admins.stats').catch(() => ({ stats: null })),
    ]);
    setAdmins(list);
    if (s?.stats) setStats((prev) => ({ ...prev, ...s.stats }));
    return list;
  };

  useEffect(() => {
    let cancelled = false;
    load().catch((err) => { if (!cancelled) setLoadError(err.message); });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => load().then((list) => {
    setDetail((d) => (d ? list.find((a) => a.id === d.id) || null : null));
  }).catch((err) => setLoadError(err.message));

  const statOf = (admin) => stats.byInstitute[`admin-${admin.id}`] || {};
  const active = admins.filter((a) => a.active).length;

  const months = useMemo(() => lastMonths(6), []);
  const revSeries = months.map((k) => ({ label: monthLabel(k), value: stats.revenueByMonth?.[k] || 0 }));
  const leadSeries = months.map((k) => ({ label: monthLabel(k), value: stats.leadsByMonth?.[k] || 0 }));
  const topInstitutes = useMemo(() => admins
    .map((a) => ({ label: a.institute || a.loginId, value: statOf(a).revenue || 0 }))
    .sort((x, y) => y.value - x.value).slice(0, 5), [admins, stats]); // eslint-disable-line react-hooks/exhaustive-deps
  const recent = useMemo(() => [...admins].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 5), [admins]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let rows = admins;
    if (status !== 'all') rows = rows.filter((a) => (status === 'active' ? a.active : !a.active));
    if (q) rows = rows.filter((a) => [a.institute, a.name, a.loginId, a.referralCode].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));
    const val = (a) => {
      switch (sort.key) {
        case 'students': return statOf(a).students || 0;
        case 'teachers': return statOf(a).teachers || 0;
        case 'revenue': return statOf(a).revenue || 0;
        case 'leads': return statOf(a).leads || 0;
        case 'createdAt': return a.createdAt || '';
        case 'loginId': return (a.loginId || '').toLowerCase();
        default: return (a.institute || a.loginId || '').toLowerCase();
      }
    };
    return [...rows].sort((a, b) => {
      const x = val(a); const y = val(b);
      const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.dir === 'asc' ? c : -c;
    });
  }, [admins, stats, query, status, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn) => { try { setLoadError(''); await fn(); } catch (err) { setLoadError(err.message); } };
  const resetPassword = (admin) => run(async () => {
    const next = suggestPassword();
    if (!confirm(`Give ${admin.loginId} a new password? The old one will stop working.`)) return;
    await callDb('admins.update', { id: admin.id, password: next });
    setCreated({ ...admin, password: next });
    await refresh();
  });
  const setActive = (admin) => run(async () => { await callDb('admins.update', { id: admin.id, active: !admin.active }); await refresh(); });
  const remove = (admin) => run(async () => {
    if (!confirm(`Delete the admin "${admin.loginId}"? They will not be able to sign in. Their institute data stays in the database.`)) return;
    await callDb('admins.delete', { id: admin.id });
    setDetail(null);
    await refresh();
  });

  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'institute' || key === 'loginId' ? 'asc' : 'desc' }));
  const SortHead = ({ k, label, align = 'left' }) => (
    <th className={`py-3 px-3 font-medium text-${align}`}>
      <button type="button" onClick={() => toggleSort(k)} className={`inline-flex items-center gap-1 hover:text-neutral-900 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        {label}
        {sort.key === k ? (sort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 text-neutral-300" />}
      </button>
    </th>
  );

  const navItems = [['overview', 'Overview', LayoutDashboard], ['analytics', 'Analytics', BarChart3], ['institutes', 'Institutes', Building2]];
  const titles = { overview: 'Overview', analytics: 'Analytics', institutes: 'Institutes' };

  return (
    <div className="min-h-dvh bg-[#f4f4f5]">
      {/* sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-neutral-200/70 flex flex-col transition-transform lg:translate-x-0 ${navOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="h-16 px-5 flex items-center gap-2 border-b border-neutral-200/70">
          <span className="h-9 w-9 grid place-items-center rounded-xl bg-[#005a9c] text-white"><ShieldCheck className="w-5 h-5" /></span>
          <div className="leading-tight">
            <p className="text-sm font-semibold text-neutral-900">EduBuddy</p>
            <p className="text-[11px] text-neutral-500">Super admin</p>
          </div>
          <button type="button" onClick={() => setNavOpen(false)} className="ml-auto lg:hidden h-9 w-9 -mr-2 grid place-items-center rounded-lg text-neutral-400 hover:bg-neutral-100" aria-label="Close menu"><X className="w-5 h-5" /></button>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {navItems.map(([key, label, Icon]) => (
            <button key={key} type="button" onClick={() => { setView(key); setNavOpen(false); }}
              className={`w-full h-11 px-3 rounded-xl text-sm font-medium inline-flex items-center gap-3 ${view === key ? 'bg-[#eef4fb] text-[#005a9c]' : 'text-neutral-600 hover:bg-neutral-50'}`}>
              <Icon className="w-[18px] h-[18px]" /> {label}
            </button>
          ))}
        </nav>
        <div className="p-3 border-t border-neutral-200/70">
          <button type="button" onClick={async () => { await signOut(); navigate('/login'); }} className="w-full h-11 px-3 rounded-xl text-sm font-medium text-neutral-600 hover:bg-neutral-50 inline-flex items-center gap-3">
            <LogOut className="w-[18px] h-[18px]" /> Sign out
          </button>
        </div>
      </aside>
      {navOpen && <div className="fixed inset-0 z-30 bg-neutral-900/30 lg:hidden" onClick={() => setNavOpen(false)} />}

      {/* main */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 bg-[#f4f4f5]/80 backdrop-blur border-b border-neutral-200/60 pt-[env(safe-area-inset-top)]">
          <div className="h-16 px-4 sm:px-6 flex items-center gap-3">
            <button type="button" onClick={() => setNavOpen(true)} className="lg:hidden h-10 w-10 -ml-2 grid place-items-center rounded-xl text-neutral-600 hover:bg-neutral-100" aria-label="Menu"><Menu className="w-5 h-5" /></button>
            <h1 className="text-lg font-semibold text-neutral-900">{titles[view]}</h1>
            <button type="button" onClick={() => { setCreated(null); setFormOpen(true); }} className="ml-auto h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm">
              <Plus className="w-4 h-4" /> New admin
            </button>
          </div>
        </header>

        <main className="px-4 sm:px-6 py-6 max-w-[1200px]">
          {loadError && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-700">{loadError}</p>}
          {created && (
            <div className="mb-4 rounded-2xl bg-[#e6f5ee] p-4 ring-1 ring-[#17653a]/10">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-[#17653a]">Share these details with {created.name || created.institute || 'the owner'}:</p>
                <button type="button" onClick={() => setCreated(null)} className="text-[#17653a]/70" aria-label="Close"><X className="w-4 h-4" /></button>
              </div>
              <p className="mt-2 text-sm text-neutral-800">Login ID: <span className="font-mono font-semibold">{created.loginId}</span></p>
              <p className="text-sm text-neutral-800">Password: <span className="font-mono font-semibold">{created.password}</span></p>
            </div>
          )}

          {view === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <StatCard icon={Building2} label="Institutes" value={fmtNum(admins.length)} sub={`${active} active · ${admins.length - active} off`} />
                <StatCard icon={Users} label="Total students" value={stats.totals ? fmtNum(stats.totals.students) : '—'} />
                <StatCard icon={GraduationCap} label="Total teachers" value={stats.totals ? fmtNum(stats.totals.teachers) : '—'} />
                <StatCard icon={IndianRupee} label="Fees collected" value={stats.totals ? fmtShort(stats.totals.revenue) : '—'} sub={stats.totals ? fmtINR(stats.totals.revenue) : ''} tone="text-[#005a9c]" />
                <StatCard icon={Megaphone} label="Enquiries" value={stats.totals ? fmtNum(stats.totals.leads) : '—'} />
                <StatCard icon={ShieldCheck} label="Active rate" value={admins.length ? `${Math.round((active / admins.length) * 100)}%` : '—'} sub={`${active} of ${admins.length}`} tone="text-[#17653a]" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Card title="Fees collected" action={<span className="text-xs text-neutral-500">Last 6 months</span>}>
                  <BarChart series={revSeries} color="#005a9c" money />
                </Card>
                <Card title="New enquiries" action={<span className="text-xs text-neutral-500">Last 6 months</span>}>
                  <BarChart series={leadSeries} color="#14b8a6" />
                </Card>
                <Card title="Top institutes by fees">
                  <TopBars rows={topInstitutes} />
                </Card>
                <Card title="Recently added">
                  {recent.length === 0 ? <p className="py-6 text-center text-sm text-neutral-400">No institutes yet.</p> : (
                    <ul className="divide-y divide-neutral-100">
                      {recent.map((a) => (
                        <li key={a.id} className="py-2.5 flex items-center gap-3">
                          <span className="h-9 w-9 shrink-0 grid place-items-center rounded-xl bg-[#eef4fb] text-[#005a9c] text-sm font-semibold">{(a.institute || a.loginId || '?').slice(0, 1).toUpperCase()}</span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-neutral-900 truncate">{a.institute || a.loginId}</p>
                            <p className="text-xs text-neutral-500 truncate">{[a.name, a.createdAt].filter(Boolean).join(' · ')}</p>
                          </div>
                          <span className="text-xs font-semibold tabular-nums text-neutral-700">{fmtNum(statOf(a).students || 0)} students</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </div>
          )}

          {view === 'analytics' && (
            <AnalyticsView stats={stats} admins={admins} statOf={statOf} active={active} />
          )}

          {view === 'institutes' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search institute, owner, login ID or referral"
                    className="w-full h-11 pl-9 pr-9 text-sm bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c] placeholder:text-neutral-400" />
                  {query && <button type="button" onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 grid place-items-center rounded-lg text-neutral-400 hover:bg-neutral-100" aria-label="Clear"><X className="w-4 h-4" /></button>}
                </div>
                <div className="inline-flex rounded-xl bg-white ring-1 ring-neutral-200 p-1">
                  {[['all', 'All'], ['active', 'Active'], ['off', 'Off']].map(([k, l]) => (
                    <button key={k} type="button" onClick={() => setStatus(k)} className={`h-9 px-3.5 rounded-lg text-sm font-medium ${status === k ? 'bg-[#005a9c] text-white' : 'text-neutral-600 hover:bg-neutral-50'}`}>{l}</button>
                  ))}
                </div>
              </div>

              {admins.length === 0 ? (
                <Card><div className="py-10 text-center"><Building2 className="w-10 h-10 mx-auto text-neutral-300" /><p className="mt-3 text-sm text-neutral-500">No admins yet. Create one for each institute.</p></div></Card>
              ) : filtered.length === 0 ? (
                <Card><p className="py-8 text-center text-sm text-neutral-500">No institute matches your filters.</p></Card>
              ) : (
                <>
                  {/* desktop table */}
                  <div className="hidden md:block rounded-2xl bg-white ring-1 ring-neutral-200/70 overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-[#f6f8fb] text-[12.5px] text-neutral-600 text-left">
                          <SortHead k="institute" label="Institute" />
                          <SortHead k="loginId" label="Login ID" />
                          <SortHead k="students" label="Students" align="right" />
                          <SortHead k="teachers" label="Teachers" align="right" />
                          <SortHead k="revenue" label="Fees" align="right" />
                          <SortHead k="leads" label="Enquiries" align="right" />
                          <th className="py-3 px-3 font-medium">Status</th>
                          <th className="py-3 px-3 font-medium w-8"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {filtered.map((a) => {
                          const m = statOf(a);
                          return (
                            <tr key={a.id} onClick={() => setDetail(a)} className={`cursor-pointer hover:bg-neutral-50 ${a.active ? '' : 'opacity-60'}`}>
                              <td className="py-3 px-3">
                                <p className="font-medium text-neutral-900">{a.institute || a.loginId}</p>
                                <p className="text-xs text-neutral-500">{a.name || '—'}</p>
                              </td>
                              <td className="py-3 px-3 font-mono text-neutral-700">{a.loginId}</td>
                              <td className="py-3 px-3 text-right tabular-nums text-neutral-800">{fmtNum(m.students || 0)}</td>
                              <td className="py-3 px-3 text-right tabular-nums text-neutral-800">{fmtNum(m.teachers || 0)}</td>
                              <td className="py-3 px-3 text-right tabular-nums font-semibold text-neutral-900">{fmtINR(m.revenue || 0)}</td>
                              <td className="py-3 px-3 text-right tabular-nums text-neutral-800">{fmtNum(m.leads || 0)}</td>
                              <td className="py-3 px-3"><span className={`inline-flex h-6 px-2.5 items-center rounded-full text-[11px] font-semibold ${a.active ? 'bg-[#e6f5ee] text-[#17653a]' : 'bg-neutral-100 text-neutral-600'}`}>{a.active ? 'Active' : 'Off'}</span></td>
                              <td className="py-3 px-3 text-neutral-300"><ChevronRight className="w-4 h-4" /></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* mobile cards */}
                  <ul className="md:hidden space-y-2">
                    {filtered.map((a) => {
                      const m = statOf(a);
                      return (
                        <li key={a.id} onClick={() => setDetail(a)} className={`bg-white rounded-2xl ring-1 ring-neutral-200/70 p-4 ${a.active ? '' : 'opacity-60'}`}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-semibold text-neutral-900 truncate">{a.institute || a.loginId}</p>
                              <p className="text-xs text-neutral-500 truncate font-mono">{a.loginId}</p>
                            </div>
                            <span className={`shrink-0 h-7 px-3 rounded-full text-xs font-semibold grid place-items-center ${a.active ? 'bg-[#e6f5ee] text-[#17653a]' : 'bg-neutral-100 text-neutral-600'}`}>{a.active ? 'Active' : 'Off'}</span>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
                            <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5 text-neutral-400" /><b className="font-semibold text-neutral-800">{fmtNum(m.students || 0)}</b></span>
                            <span className="inline-flex items-center gap-1"><GraduationCap className="w-3.5 h-3.5 text-neutral-400" /><b className="font-semibold text-neutral-800">{fmtNum(m.teachers || 0)}</b></span>
                            <span className="inline-flex items-center gap-1"><IndianRupee className="w-3.5 h-3.5 text-neutral-400" /><b className="font-semibold text-neutral-800">{fmtINR(m.revenue || 0)}</b></span>
                            <span className="inline-flex items-center gap-1"><Megaphone className="w-3.5 h-3.5 text-neutral-400" /><b className="font-semibold text-neutral-800">{fmtNum(m.leads || 0)}</b></span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="text-xs text-neutral-400 px-1">{filtered.length} of {admins.length} institutes</p>
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {formOpen && (
        <Modal title="New admin" onClose={() => setFormOpen(false)}>
          <AdminForm onCancel={() => setFormOpen(false)} onDone={(admin) => { setFormOpen(false); setCreated(admin); refresh(); }} />
        </Modal>
      )}
      {editing && (
        <Modal title="Edit institute" onClose={() => setEditing(null)}>
          <EditForm admin={editing} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); refresh(); }} />
        </Modal>
      )}
      {detail && (
        <Drawer
          admin={detail}
          m={statOf(detail)}
          onClose={() => setDetail(null)}
          onEdit={() => setEditing(detail)}
          onResetPassword={() => resetPassword(detail)}
          onToggle={() => setActive(detail)}
          onDelete={() => remove(detail)}
        />
      )}
    </div>
  );
}
