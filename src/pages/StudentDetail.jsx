import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  IndianRupee,
  Layers,
  ListChecks,
  MessageCircle,
  Pencil,
  Phone,
  PhoneCall,
  Sparkles,
  Languages,
  Clock,
  Receipt,
  Send,
  TrendingUp,
  UserX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { Panel, StatCard, TrendChart, Meter, EmptyState, Initials } from '../components/ui';
import { Spinner } from '../components/Spinner';
import { ProgressCardModal } from '../components/ProgressCardModal';
import { useClassroom, formatMoney, formatDate, todayISO } from '../services/classroom';
import { studentBatchDetails, describeDays, teachesBatch } from '../services/teachers';
import { studentBatches, monthlyFee } from '../services/batchRules';
import { callDb } from '../services/cloud';
import { sendWhatsApp } from '../services/whatsapp';
import { StudentForm, MediumTag } from './Students';
import { callsApi } from './FeeCalls';

/* ───────── helpers ───────── */

const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
const monthKey = (iso) => String(iso || '').slice(0, 7);
const monthLabel = (key, style = 'long') => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: style, year: 'numeric' });
};
const shiftMonth = (key, by) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const shiftDay = (iso, by) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + by);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const weekday = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });

// A test or quiz for a batch reaches the student when it is for their class and the whole class or one of their batches.
const reaches = (student, className, section) =>
  student.className === className
  && (!section || studentBatches(student).includes(section) || !studentBatches(student).length);

/** Every attendance mark of one student: [{ date, section, subject, mark }], newest first. */
function attendanceOf(student, room) {
  const subjectOf = (section) => room.classes.find((c) => c.name === student.className)?.timings?.[section]?.subject || '';
  const out = [];
  Object.entries(room.batchAttendance || {}).forEach(([date, byBatch]) => {
    Object.entries(byBatch || {}).forEach(([key, marks]) => {
      const mark = marks?.[student.id];
      if (!mark) return;
      const [className, section = ''] = key.split('||');
      if (className !== student.className) return;
      out.push({ date, section, subject: subjectOf(section), mark });
    });
  });
  // Older day-level marks, for days that have no batch mark for this student.
  Object.entries(room.legacyAttendance || {}).forEach(([date, marks]) => {
    const mark = marks?.[student.id];
    if (mark && !out.some((e) => e.date === date)) out.push({ date, section: '', subject: '', mark });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.section.localeCompare(b.section));
}

/** One mark per day: present if present in any batch that day. */
function dayMarks(entries) {
  const days = new Map();
  entries.forEach((e) => {
    const cur = days.get(e.date) || { P: 0, A: 0, entries: [] };
    cur[e.mark === 'P' ? 'P' : 'A'] += 1;
    cur.entries.push(e);
    days.set(e.date, cur);
  });
  return days;
}

/* ───────── small pieces ───────── */

function Mark({ mark }) {
  return mark === 'P' ? (
    <span className="inline-flex h-6 px-2 items-center rounded-full bg-[#eef7fc] text-[#005a9c] text-[11px] font-bold">Present</span>
  ) : (
    <span className="inline-flex h-6 px-2 items-center rounded-full bg-rose-50 text-rose-700 text-[11px] font-bold">Absent</span>
  );
}

function Tabs({ value, onChange, options }) {
  return (
    <div className="inline-flex rounded-xl bg-neutral-100 p-1" role="tablist">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`h-8 px-3 rounded-lg text-xs font-semibold transition ${value === id ? 'bg-white text-[#005a9c] shadow-sm' : 'text-neutral-600 hover:text-neutral-900'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Month calendar: each day coloured by the student's mark that day. */
function AttendanceCalendar({ days, month, onMonth, firstMonth }) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const count = new Date(y, m, 0).getDate();
  const today = todayISO();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const inMonth = [...days.entries()].filter(([d]) => d.startsWith(month));
  const present = inMonth.filter(([, v]) => v.P > 0).length;
  const absent = inMonth.length - present;

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3">
        <button type="button" onClick={() => onMonth(shiftMonth(month, -1))} disabled={month <= firstMonth}
          className="h-9 w-9 grid place-items-center rounded-xl ring-1 ring-neutral-200 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40" aria-label="Previous month">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold text-neutral-900">{monthLabel(month)}</p>
          <p className="text-[11px] text-neutral-500">
            {inMonth.length ? `${present} present · ${absent} absent · ${pct(present, inMonth.length)}%` : 'No classes marked'}
          </p>
        </div>
        <button type="button" onClick={() => onMonth(shiftMonth(month, 1))} disabled={month >= monthKey(today)}
          className="h-9 w-9 grid place-items-center rounded-xl ring-1 ring-neutral-200 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40" aria-label="Next month">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={i} className="text-[10px] font-semibold text-neutral-400 pb-1">{d}</span>
        ))}
        {cells.map((date, i) => {
          if (!date) return <span key={`x${i}`} />;
          const v = days.get(date);
          const tone = !v
            ? 'bg-neutral-50 text-neutral-400'
            : v.A === 0
              ? 'bg-[#005a9c] text-white'
              : v.P === 0
                ? 'bg-rose-100 text-rose-700'
                : 'bg-[#cfe6f5] text-[#0b3d66]';
          const title = v ? v.entries.map((e) => `${e.section || 'Class'}${e.subject ? ` (${e.subject})` : ''}: ${e.mark === 'P' ? 'Present' : 'Absent'}`).join('\n') : 'Not marked';
          return (
            <span key={date} title={`${formatDate(date)}\n${title}`}
              className={`aspect-square min-h-8 rounded-lg grid place-items-center text-xs font-semibold tabular-nums ${tone} ${date === today ? 'ring-2 ring-offset-1 ring-neutral-900' : ''}`}>
              {Number(date.slice(8))}
            </span>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-neutral-500">
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-[#005a9c]" />Present</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-rose-100 ring-1 ring-rose-200" />Absent</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-[#cfe6f5]" />Absent in some batches</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded bg-neutral-100" />Not marked</span>
      </div>
    </div>
  );
}

/* ───────── page ───────── */

export default function StudentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const room = useClassroom();
  const student = room.students.find((s) => s.id === id);
  const today = todayISO();
  const showMoney = !room.isTeacher;
  const canQuiz = user?.role === 'admin' || user?.role === 'teacher';

  const [editing, setEditing] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [logFilter, setLogFilter] = useState('all');
  const [logLimit, setLogLimit] = useState(30);
  const [month, setMonth] = useState('');
  const [aiCall, setAiCall] = useState({ busy: false, msg: '' });
  const [waState, setWaState] = useState({ busy: false, msg: '' });
  const [quizzes, setQuizzes] = useState(null);
  const [tab, setTab] = useState('overview');

  useEffect(() => {
    if (!canQuiz || !student) return undefined;
    let alive = true;
    callDb('quizzes.list')
      .then((r) => { if (alive) setQuizzes(r.quizzes || []); })
      .catch(() => { if (alive) setQuizzes([]); });
    return () => { alive = false; };
  }, [canQuiz, student?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* attendance */
  const entries = useMemo(() => (student ? attendanceOf(student, room) : []), [student, room.batchAttendance, room.legacyAttendance, room.classes]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => dayMarks(entries), [entries]);
  const dayList = [...days.entries()].sort(([a], [b]) => b.localeCompare(a));
  const presentDays = dayList.filter(([, v]) => v.P > 0).length;
  const attPct = pct(presentDays, dayList.length);
  const firstMonth = dayList.length ? monthKey(dayList[dayList.length - 1][0]) : monthKey(student?.createdAt || today);
  const shownMonth = month || (dayList.length ? monthKey(dayList[0][0]) : monthKey(today));
  let streak = 0;
  for (const [, v] of dayList) { if (v.P > 0) streak += 1; else break; }
  const lastAbsent = dayList.find(([, v]) => v.P === 0)?.[0];
  const trend = Array.from({ length: 6 }, (_, i) => shiftMonth(monthKey(today), i - 5)).map((key) => {
    const inMonth = dayList.filter(([d]) => d.startsWith(key));
    return { label: monthLabel(key, 'short').split(' ')[0], value: pct(inMonth.filter(([, v]) => v.P > 0).length, inMonth.length) };
  });

  /* batches */
  const batches = student ? studentBatchDetails(student, room.classes) : [];
  const teacherOf = (section) => room.teachers.filter((t) => teachesBatch(t, student.className, section)).map((t) => t.name).join(', ');
  const batchStats = (batches.length ? batches.map((b) => b.section) : ['']).map((section) => {
    const list = entries.filter((e) => e.section === section);
    const present = list.filter((e) => e.mark === 'P').length;
    return { section, subject: batches.find((b) => b.section === section)?.subject || '', present, total: list.length };
  });

  /* marks */
  const tests = useMemo(() => (student ? room.tests : [])
    .filter((t) => reaches(student, t.className, t.section || ''))
    .filter((t) => t.scores && t.scores[student.id] !== undefined && t.scores[student.id] !== '')
    .map((t) => {
      const all = Object.values(t.scores).map(Number).filter(Number.isFinite);
      const score = Number(t.scores[student.id]);
      const max = Number(t.maxMarks) || 0;
      return {
        id: t.id, title: t.title || 'Test', date: t.date || '', section: t.section || '',
        subject: t.subject || room.classes.find((c) => c.name === t.className)?.timings?.[t.section || '']?.subject || '',
        score, maxMarks: max, pct: max ? Math.round((score / max) * 100) : null,
        average: all.length ? Math.round((all.reduce((s, n) => s + n, 0) / all.length) * 10) / 10 : null,
        highest: all.length ? Math.max(...all) : null,
        rank: 1 + all.filter((n) => n > score).length,
        of: all.length,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date)), [student, room.tests, room.classes]);
  const scored = tests.filter((t) => t.pct != null);
  const avgPct = scored.length ? Math.round(scored.reduce((s, t) => s + t.pct, 0) / scored.length) : null;
  const bySubject = Object.entries(scored.reduce((acc, t) => {
    const key = t.subject || 'General';
    (acc[key] ||= []).push(t.pct);
    return acc;
  }, {})).map(([subject, list]) => ({ subject, avg: Math.round(list.reduce((s, n) => s + n, 0) / list.length), count: list.length }))
    .sort((a, b) => b.avg - a.avg);
  const marksTrend = [...scored].reverse().slice(-10).map((t) => ({ label: t.date ? formatDate(t.date).split(' ').slice(0, 2).join(' ') : t.title, value: t.pct }));
  const best = scored.reduce((b, t) => (!b || t.pct > b.pct ? t : b), null);

  /* quizzes */
  const myQuizzes = (quizzes || [])
    .filter((q) => student && reaches(student, q.className, q.section || ''))
    .map((q) => ({ ...q, result: (q.results || []).find((r) => r.studentId === student.id) }));

  /* fees */
  const payments = (room.payments || []).filter((p) => p.studentId === student?.id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const paid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const charged = Number(student?.fee) || 0;
  const balance = Math.max(0, charged - paid);
  const overdue = balance > 0 && student?.feeDate && student.feeDate < today;
  const feeLines = student && showMoney ? monthlyFee(student, room.classes).lines.filter((l) => l.fee || l.listed) : [];

  if (room.loading) {
    return <div className="min-h-dvh grid place-items-center app-canvas"><Spinner size="lg" /></div>;
  }

  if (!student) {
    return (
      <div className="min-h-dvh app-canvas">
        <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
        <main className="max-w-3xl mx-auto px-4 pt-10">
          <Panel>
            <EmptyState icon={UserX} title="Student not found" text="This student was removed, or is not in one of your batches."
              action={<Link to="/students" className="h-10 px-4 rounded-xl bg-[#005a9c] text-white text-sm font-semibold inline-flex items-center gap-1.5"><ArrowLeft className="w-4 h-4" /> All students</Link>} />
          </Panel>
        </main>
      </div>
    );
  }

  const phone10 = String(student.phone || '').replace(/\D/g, '').slice(-10);
  const prefLang = student.preferredLanguage === 'hi' ? 'hi' : 'en';
  const sendStudentWa = async (payload) => {
    setWaState({ busy: true, msg: '' });
    const res = await sendWhatsApp(payload);
    setWaState({ busy: false, msg: res.statusText });
  };
  const callParent = async () => {
    setAiCall({ busy: true, msg: '' });
    try {
      const r = await callsApi('start', { studentIds: [student.id] });
      setAiCall({ busy: false, msg: r.placed.length ? 'The AI is calling the parent now.' : (r.failed[0]?.error || 'The call could not start.') });
    } catch (err) {
      setAiCall({ busy: false, msg: err.message });
    }
  };
  const logRows = entries.filter((e) => logFilter === 'all' || e.mark === logFilter);
  const card = {
    id: student.id, name: student.name, className: student.className, batches: studentBatches(student),
    attendance: entries.map(({ date, section, subject, mark }) => ({ date, batch: section, subject, mark })),
    tests: tests.map(({ id: tid, title, subject, date, score, maxMarks }) => ({ id: tid, title, subject, date, score, maxMarks })),
    quizzes: myQuizzes.map((q) => ({ id: q.id, title: q.title, questions: q.questions || [], attempt: q.result?.attempts ? { best: q.result.best, attempts: q.result.attempts } : null })),
  };

  const paidPct = charged ? pct(Math.min(paid, charged), charged) : null;
  const absentDays = dayList.length - presentDays;
  const lastPay = payments[0];
  const lastTwo = marksTrend.slice(-2);
  const markDelta = lastTwo.length === 2 && lastTwo[0].value != null && lastTwo[1].value != null ? lastTwo[1].value - lastTwo[0].value : null;

  /* last 8 months, present vs absent days */
  const monthly = Array.from({ length: 8 }, (_, i) => shiftMonth(monthKey(today), i - 7)).map((key) => {
    const inMonth = dayList.filter(([d]) => d.startsWith(key));
    const p = inMonth.filter(([, v]) => v.P > 0).length;
    return { key, label: monthLabel(key, 'short').split(' ')[0], p, a: inMonth.length - p };
  });
  const monthMax = Math.max(1, ...monthly.map((m) => m.p + m.a));

  /* recent activity, newest first */
  const rel = (d) => (d === today ? 'Today' : d === shiftDay(today, -1) ? 'Yesterday' : formatDate(d));
  const activity = [
    ...(showMoney ? payments.map((p) => ({ date: p.date, title: `Fee paid · ${formatMoney(p.amount)}`, sub: [p.mode, p.receiptNo].filter(Boolean).join(' · ') || 'Payment recorded', tone: 'good' })) : []),
    ...tests.filter((t) => t.date).map((t) => ({ date: t.date, title: `${t.title} · ${t.score}/${t.maxMarks || '—'}`, sub: `Rank ${t.rank} of ${t.of}${t.subject ? ` · ${t.subject}` : ''}`, tone: 'info' })),
    ...dayList.filter(([, v]) => v.P === 0).slice(0, 5).map(([d, v]) => ({ date: d, title: 'Absent', sub: v.entries.map((e) => e.section).filter(Boolean).join(', ') || 'Whole day', tone: 'bad' })),
    ...(student.createdAt ? [{ date: student.createdAt.slice(0, 10), title: 'Joined the institute', sub: student.className || '', tone: 'muted' }] : []),
  ].filter((e) => e.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);

  const SUBJECT_COLORS = ['#005a9c', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#0ea5e9'];
  const markTone = (p) => (p == null ? ['bg-neutral-100 text-neutral-500', '—'] : p >= 75 ? ['bg-emerald-50 text-emerald-700', 'Strong'] : p < 40 ? ['bg-rose-50 text-rose-700', 'Weak'] : ['bg-amber-50 text-amber-700', 'Average']);
  const feeStatus = !charged ? ['bg-neutral-100 text-neutral-600', 'No fee set'] : !balance ? ['bg-emerald-50 text-emerald-700', 'Paid'] : overdue ? ['bg-rose-50 text-rose-700', 'Overdue'] : ['bg-amber-50 text-amber-700', 'Due'];

  const TABS = [
    ['overview', 'Overview'],
    ['attendance', 'Attendance'],
    ['marks', 'Marks'],
    ...(showMoney ? [['fees', 'Fees']] : []),
    ...(canQuiz ? [['quizzes', 'Quizzes']] : []),
  ];

  const CARD = 'rounded-2xl bg-white border border-neutral-200/80 p-5 min-w-0';
  const Head = ({ title, to, label = 'View all' }) => (
    <div className="mb-4 flex items-center justify-between gap-3 min-h-[34px]">
      <h2 className="text-[16.5px] font-semibold tracking-tight text-neutral-900">{title}</h2>
      {to && <button type="button" onClick={() => setTab(to)} className="h-8 px-3 rounded-full border border-neutral-200 text-[12.5px] font-medium text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1">{label} <ChevronRight className="w-3.5 h-3.5" /></button>}
    </div>
  );
  const Pill = ({ cls, children, dot = true }) => (
    <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12.5px] font-medium whitespace-nowrap ${cls}`}>{dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{children}</span>
  );
  const Tile = ({ label, children }) => (
    <div className="rounded-xl border border-neutral-200/80 px-4 py-3.5 min-w-0">
      <p className="text-[12.5px] text-neutral-500">{label}</p>
      <div className="mt-1 text-[15px] font-semibold text-neutral-900 tabular-nums truncate">{children}</div>
    </div>
  );
  const Empty = ({ children }) => <p className="py-6 text-center text-[13px] text-neutral-500">{children}</p>;

  const monthlyChart = (
    <div>
      <div className="flex items-end gap-2 h-40" role="img" aria-label="Present and absent days per month">
        {monthly.map((m) => {
          const tot = m.p + m.a;
          return (
            <div key={m.key} className="group relative flex-1 h-full flex flex-col justify-end items-center">
              {tot > 0 && (
                <div className="pointer-events-none absolute bottom-full mb-1 hidden group-hover:block whitespace-nowrap rounded-lg bg-neutral-900 px-2 py-1 text-[11px] text-white z-10">
                  {monthLabel(m.key, 'short')}: {m.p} present · {m.a} absent
                </div>
              )}
              <div className="w-full max-w-[26px] flex flex-col gap-[2px]" style={{ height: `${(tot / monthMax) * 100}%` }}>
                {m.a > 0 && <div className="w-full rounded-t-[4px] bg-rose-500" style={{ flexGrow: m.a }} />}
                {m.p > 0 && <div className={`w-full bg-[#5b8def] ${m.a ? '' : 'rounded-t-[4px]'}`} style={{ flexGrow: m.p }} />}
                {!tot && <div className="w-full h-[3px] rounded bg-neutral-200" />}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2">
        {monthly.map((m) => <span key={m.key} className="flex-1 text-center text-[11.5px] text-neutral-500">{m.label}</span>)}
      </div>
    </div>
  );

  const attendanceRecord = (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-[13px] text-neutral-500">{entries.length} {entries.length === 1 ? 'class' : 'classes'} marked</p>
        <Tabs value={logFilter} onChange={(v) => { setLogFilter(v); setLogLimit(30); }}
          options={[['all', 'All'], ['P', `Present ${entries.filter((e) => e.mark === 'P').length}`], ['A', `Absent ${entries.filter((e) => e.mark !== 'P').length}`]]} />
      </div>
      <div className="rounded-xl border border-neutral-200/80 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[#f3f6fb] text-[12.5px] text-neutral-600 text-left">
              <th className="py-3 px-4 font-medium">Date</th>
              <th className="py-3 px-3 font-medium">Batch</th>
              <th className="py-3 px-3 font-medium hidden sm:table-cell">Subject</th>
              <th className="py-3 px-4 font-medium text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {logRows.slice(0, logLimit).map((e) => (
              <tr key={`${e.date}|${e.section}`}>
                <td className="py-3 px-4 whitespace-nowrap text-neutral-800">{formatDate(e.date)} <span className="text-xs text-neutral-400">{weekday(e.date)}</span></td>
                <td className="py-3 px-3 text-neutral-700">{e.section || <span className="text-neutral-400">Whole day</span>}</td>
                <td className="py-3 px-3 text-neutral-500 hidden sm:table-cell">{e.subject || '—'}</td>
                <td className="py-3 px-4 text-right">{e.mark === 'P' ? <Pill cls="bg-emerald-50 text-emerald-700">Present</Pill> : <Pill cls="bg-rose-50 text-rose-700">Absent</Pill>}</td>
              </tr>
            ))}
            {!logRows.length && <tr><td colSpan={4}><Empty>Nothing here.</Empty></td></tr>}
          </tbody>
        </table>
      </div>
      {logRows.length > logLimit && (
        <button type="button" onClick={() => setLogLimit((n) => n + 60)} className="mt-3 w-full h-10 rounded-xl border border-neutral-200 text-sm font-medium text-neutral-700 hover:bg-neutral-50">
          Show more ({logRows.length - logLimit} left)
        </button>
      )}
    </div>
  );

  const marksTable = (full) => (
    <div className="rounded-xl border border-neutral-200/80 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-[#f3f6fb] text-[12.5px] text-neutral-600 text-left">
            <th className="py-3 px-4 font-medium">Test</th>
            <th className="py-3 px-3 font-medium text-right">Marks</th>
            {full && <th className="py-3 px-3 font-medium text-right hidden sm:table-cell">Class avg</th>}
            {full && <th className="py-3 px-3 font-medium text-right hidden sm:table-cell">Highest</th>}
            {full && <th className="py-3 px-3 font-medium text-right">Rank</th>}
            <th className="py-3 px-4 font-medium text-right">Status</th>
            {full && student.hasPhone && <th className="py-3 px-4 font-medium text-right">WhatsApp</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {(full ? tests : tests.slice(0, 5)).map((t) => {
            const [cls, word] = markTone(t.pct);
            return (
              <tr key={t.id}>
                <td className="py-3 px-4 min-w-0">
                  <p className="font-medium text-neutral-900 truncate">{t.title}</p>
                  {full && <p className="text-xs text-neutral-500">{[t.subject, t.section, t.date ? formatDate(t.date) : null].filter(Boolean).join(' · ')}</p>}
                </td>
                <td className="py-3 px-3 text-right tabular-nums text-neutral-800 whitespace-nowrap">{t.score}/{t.maxMarks || '—'}</td>
                {full && <td className="py-3 px-3 text-right tabular-nums text-neutral-600 hidden sm:table-cell">{t.average ?? '—'}</td>}
                {full && <td className="py-3 px-3 text-right tabular-nums text-neutral-600 hidden sm:table-cell">{t.highest ?? '—'}</td>}
                {full && <td className="py-3 px-3 text-right tabular-nums text-neutral-700 whitespace-nowrap">{t.rank}<span className="text-neutral-400">/{t.of}</span></td>}
                <td className="py-3 px-4 text-right"><Pill cls={cls}>{t.pct == null ? '—' : `${t.pct}%`}{full ? ` · ${word}` : ''}</Pill></td>
                {full && student.hasPhone && (
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={waState.busy}
                      onClick={() => sendStudentWa({ kind: 'test_result', testId: t.id, studentIds: [student.id] })}
                      className="h-7 px-2.5 rounded-lg bg-[#eef7fc] hover:bg-[#dceefa] text-[#005a9c] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Send className="w-3 h-3" /> Send
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const subjectBars = bySubject.length === 0 ? <Empty>Subject progress shows after the first test.</Empty> : (
    <div className="space-y-5">
      {bySubject.map((s, i) => (
        <div key={s.subject}>
          <div className="flex items-center justify-between text-[14px]">
            <span className="text-neutral-700">{s.subject} <span className="text-neutral-400 text-[12.5px]">· {s.count} {s.count === 1 ? 'test' : 'tests'}</span></span>
            <span className="font-semibold tabular-nums text-neutral-900">{s.avg}%</span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-neutral-100 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${s.avg}%`, background: SUBJECT_COLORS[i % SUBJECT_COLORS.length] }} />
          </div>
        </div>
      ))}
    </div>
  );

  const feeTiles = (
    <div className="grid grid-cols-2 gap-3">
      <Tile label="Total fee">{formatMoney(charged)}</Tile>
      <Tile label="Paid"><span className="text-emerald-700">{formatMoney(paid)}</span></Tile>
      <Tile label="Balance"><span className={overdue ? 'text-rose-600' : ''}>{formatMoney(balance)}</span></Tile>
      <Tile label="Last payment">{lastPay ? formatDate(lastPay.date) : <span className="font-normal text-neutral-400">None yet</span>}</Tile>
      <Tile label="Due date">{student.feeDate ? formatDate(student.feeDate) : <span className="font-normal text-neutral-400">Not set</span>}</Tile>
      <div className="rounded-xl border border-neutral-200/80 px-4 py-3.5">
        <p className="text-[12.5px] text-neutral-500">Status</p>
        <div className="mt-1"><Pill cls={feeStatus[0]} dot={false}>{feeStatus[1]}</Pill></div>
      </div>
    </div>
  );

  const feeActions = (
    <div className="mt-4 flex flex-wrap gap-2">
      <Link to="/fees" className="flex-1 h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5"><Receipt className="w-4 h-4" /> Record fee</Link>
      {balance > 0 && phone10.length === 10 && (
        <>
          <button
            type="button"
            disabled={waState.busy}
            onClick={() => sendStudentWa({ kind: overdue ? 'fee_overdue' : 'fee_reminder', studentId: student.id })}
            title={overdue ? 'Send overdue fee alert on WhatsApp' : 'Send fee reminder on WhatsApp'}
            className={`h-10 px-3.5 rounded-xl border text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${overdue ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}
          >
            <Send className="w-3.5 h-3.5" /> {overdue ? 'Overdue WA' : 'Remind WA'}
          </button>
          <button type="button" disabled={aiCall.busy} onClick={callParent} title="The AI calls the parent about this fee"
            className="flex-1 h-10 px-4 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50">
            <Sparkles className="w-4 h-4 text-violet-500" /> {aiCall.busy ? 'Calling…' : 'AI fee call'}
          </button>
        </>
      )}
    </div>
  );

  const quizList = quizzes === null ? <div className="py-6 grid place-items-center"><Spinner /></div> : myQuizzes.length === 0
    ? <Empty>No quizzes sent to this student's batches yet.</Empty> : (
      <ul className="divide-y divide-neutral-100">
        {myQuizzes.map((q) => {
          const total = q.questions?.length || 0;
          const r = q.result;
          const score = r?.attempts && total ? Math.round((r.best / total) * 100) : null;
          return (
            <li key={q.id} className="py-3 flex items-center gap-3">
              <span className="h-9 w-9 shrink-0 rounded-xl grid place-items-center bg-amber-50 text-amber-700"><ListChecks className="w-4 h-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-neutral-900 truncate">{q.title}</p>
                <p className="text-xs text-neutral-500 truncate">{[q.subject, q.section, q.createdAt ? formatDate(q.createdAt.slice(0, 10)) : null].filter(Boolean).join(' · ')}</p>
              </div>
              {r?.attempts
                ? <Pill cls={markTone(score)[0]}>{r.best}/{total} · {r.attempts} {r.attempts === 1 ? 'try' : 'tries'}</Pill>
                : <Pill cls="bg-neutral-100 text-neutral-500" dot={false}>Not attempted</Pill>}
            </li>
          );
        })}
      </ul>
    );

  const info = [
    [BookOpen, 'Class', student.className || '—'],
    [Layers, 'Batch', batches.map((b) => b.section).join(', ') || 'Whole class'],
    [CalendarDays, 'Joined', student.createdAt ? formatDate(student.createdAt) : '—'],
    [Languages, 'Medium', student.medium === 'hi' ? 'Hindi' : 'English'],
    ...(showMoney ? [[IndianRupee, 'Fee due', student.feeDate ? formatDate(student.feeDate) : '—'], [Phone, 'Phone', student.phone || '—']] : []),
  ];

  const stats = [
    ['Attendance', attPct == null ? '—' : `${attPct}%`, attPct == null ? 'Not marked yet' : `${presentDays} of ${dayList.length} days · ${streak}-day streak`, attPct != null && attPct < 75 ? 'text-rose-600' : 'text-neutral-500'],
    ['Test average', avgPct == null ? '—' : `${avgPct}%`, markDelta == null ? (scored.length ? `Based on ${scored.length} ${scored.length === 1 ? 'test' : 'tests'}` : 'No marks yet') : `${markDelta >= 0 ? '↑' : '↓'} ${Math.abs(markDelta)}% from the last test`, markDelta == null ? 'text-neutral-500' : markDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'],
    showMoney
      ? ['Fee balance', formatMoney(balance), !charged ? 'No fee set' : !balance ? 'All fees paid' : overdue ? `Overdue since ${formatDate(student.feeDate)}` : `${paidPct}% paid`, overdue ? 'text-rose-600' : 'text-neutral-500']
      : ['Best test', best ? `${best.pct}%` : '—', best ? best.title : 'No marks yet', 'text-neutral-500'],
  ];

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav title={student.name} onSignOut={async () => { await signOut(); navigate('/login'); }} />

      <main className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-14">
        {/* title row */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Link to="/students" aria-label="All students" className="h-9 w-9 -ml-2 grid place-items-center rounded-xl text-neutral-700 hover:bg-white"><ArrowLeft className="w-5 h-5" /></Link>
            <h1 className="text-[22px] sm:text-[24px] font-medium tracking-tight text-neutral-900">Student details</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {showMoney && phone10.length === 10 && (
              <>
                <button
                  type="button"
                  disabled={waState.busy}
                  onClick={() => sendStudentWa({ kind: 'admission_welcome', studentId: student.id })}
                  className="h-10 px-3.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                  title="Send admission welcome on WhatsApp"
                >
                  <Send className="w-4 h-4 text-[#005a9c]" /><span className="hidden sm:inline">Welcome</span>
                </button>
                <a href={`https://wa.me/91${phone10}`} target="_blank" rel="noopener noreferrer"
                  className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-medium inline-flex items-center gap-2">
                  WhatsApp <MessageCircle className="w-4 h-4" />
                </a>
              </>
            )}
            {student.hasPhone && !room.isReceptionist && (
              <button
                type="button"
                disabled={waState.busy}
                onClick={() => sendStudentWa({ kind: 'monthly_progress', month: todayISO().slice(0, 7), studentId: student.id })}
                className="h-10 px-3.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                title="Send monthly progress on WhatsApp"
              >
                <Send className="w-4 h-4 text-emerald-600" /><span className="hidden sm:inline">Send progress</span>
              </button>
            )}
            <button type="button" onClick={() => setCardOpen(true)} aria-label="Progress card" title="Progress card"
              className="h-10 px-3.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-sm font-medium inline-flex items-center gap-1.5">
              <Award className="w-4 h-4" /><span className="hidden sm:inline">Progress card</span>
            </button>
            <button type="button" onClick={() => setEditing(true)} aria-label="Edit student" title="Edit"
              className="h-10 w-10 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 grid place-items-center"><Pencil className="w-4 h-4" /></button>
          </div>
        </div>

        {/* profile */}
        <section className="rounded-2xl bg-white border border-neutral-200/80">
          <div className="flex flex-wrap items-center gap-4 px-5 sm:px-6 py-5">
            <Initials name={student.name} className="h-14 w-14 text-lg" />
            <div className="min-w-0 flex-1">
              <p className="text-[19px] font-semibold tracking-tight text-neutral-900 truncate">{student.name}{student.medium === 'hi' && <MediumTag />}</p>
              <p className="text-[13.5px] text-neutral-500 truncate">{[student.className, batches.map((b) => b.subject).filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'No class yet'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-xl border border-neutral-200/80 bg-neutral-50 px-2.5 py-1">
                <span className="text-[11.5px] font-medium text-neutral-500">WhatsApp lang</span>
                <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-neutral-200" role="radiogroup" aria-label="Preferred WhatsApp language">
                  {[['en', 'EN'], ['hi', 'हिंदी']].map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      role="radio"
                      aria-checked={prefLang === code}
                      onClick={() => room.updateStudent(student.id, { preferredLanguage: code })}
                      className={`h-6 px-2 rounded-md text-[11.5px] font-semibold transition-colors ${prefLang === code ? 'bg-[#005a9c] text-white' : 'text-neutral-600 hover:text-neutral-900'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {overdue && showMoney
                ? <Pill cls="bg-rose-50 text-rose-700">Fee overdue</Pill>
                : <Pill cls="bg-emerald-50 text-emerald-700">Active</Pill>}
            </div>
          </div>
          <div className="border-t border-neutral-100 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
            {info.map(([Icon, label, value]) => (
              <div key={label} className="flex items-start gap-3 px-5 sm:px-6 py-4 min-w-0">
                <Icon className="w-[18px] h-[18px] mt-0.5 shrink-0 text-neutral-500" />
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-neutral-900">{label}</p>
                  <p className="text-[13px] text-neutral-500 truncate">{value}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* tabs */}
        <div className="mt-6 mb-5 flex gap-6 overflow-x-auto border-b border-neutral-200" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`relative shrink-0 pb-3 pt-1 text-[15px] transition ${tab === id ? 'text-[#005a9c] font-medium' : 'text-neutral-500 hover:text-neutral-800'}`}>
              {label}
              {tab === id && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-[#005a9c]" />}
            </button>
          ))}
        </div>

        {waState.msg && (
          <p className="mb-4 flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2.5 text-[13px] text-white" role="status">
            {waState.msg}
            <button type="button" onClick={() => setWaState({ busy: false, msg: '' })} className="ml-auto shrink-0 text-white/70" aria-label="Close"><X className="w-4 h-4" /></button>
          </p>
        )}

        {aiCall.msg && (
          <p className="mb-4 rounded-xl bg-[#eef7fc] text-[#0b3d66] text-[13px] px-4 py-2.5">{aiCall.msg} <Link to="/fee-calls" className="font-semibold underline">See calls</Link></p>
        )}

        {tab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {stats.map(([label, value, hint, hintCls]) => (
                <div key={label} className="rounded-2xl bg-white border border-neutral-200/80 px-5 py-4">
                  <p className="text-[13.5px] text-neutral-500">{label}</p>
                  <p className="mt-2 text-[34px] leading-none font-normal tracking-tight tabular-nums text-neutral-900 truncate">{value}</p>
                  <p className={`mt-3 text-[12.5px] truncate ${hintCls}`}>{hint}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <section className={CARD}>
                <Head title="Attendance" to="attendance" />
                {dayList.length === 0 ? <Empty>Not marked yet.</Empty> : (
                  <>
                    {monthlyChart}
                    <div className="mt-5 pt-4 border-t border-neutral-100 space-y-3">
                      <div className="flex items-center justify-between"><span className="flex items-center gap-2 text-[14px] text-neutral-700"><span className="h-2.5 w-2.5 rounded-full bg-[#5b8def]" /> Present · {presentDays} {presentDays === 1 ? 'day' : 'days'}</span><Pill cls="bg-emerald-50 text-emerald-700">{attPct}%</Pill></div>
                      <div className="flex items-center justify-between"><span className="flex items-center gap-2 text-[14px] text-neutral-700"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Absent · {absentDays} {absentDays === 1 ? 'day' : 'days'}</span><Pill cls="bg-rose-50 text-rose-700">{100 - attPct}%</Pill></div>
                    </div>
                  </>
                )}
              </section>

              {showMoney ? (
                <section className={CARD}>
                  <Head title="Fee summary" to="fees" />
                  {feeTiles}
                  {feeActions}
                </section>
              ) : (
                <section className={CARD}>
                  <Head title="Subject progress" to="marks" />
                  {subjectBars}
                </section>
              )}

              <section className={CARD}>
                <Head title="Test marks" to="marks" />
                {tests.length === 0 ? <Empty>No marks yet.</Empty> : marksTable(false)}
              </section>

              {showMoney && (
                <section className={CARD}>
                  <Head title="Subject progress" to="marks" />
                  {subjectBars}
                </section>
              )}

              <section className={CARD}>
                <Head title="Activity timeline" />
                {activity.length === 0 ? <Empty>Nothing yet.</Empty> : (
                  <ol className="relative">
                    {activity.map((e, i) => (
                      <li key={`${e.date}-${i}`} className="grid grid-cols-[76px_20px_minmax(0,1fr)] gap-x-2">
                        <span className="pt-0.5 text-[12px] text-neutral-500 tabular-nums">{rel(e.date)}</span>
                        <span className="relative flex justify-center">
                          {i < activity.length - 1 && <span className="absolute top-4 bottom-0 w-[2px] bg-[#c9d8f0]" />}
                          <span className={`relative mt-1 h-3.5 w-3.5 rounded-full border-2 bg-white ${e.tone === 'bad' ? 'border-rose-500' : e.tone === 'good' ? 'border-emerald-500' : e.tone === 'muted' ? 'border-neutral-300' : 'border-[#005a9c]'} ${i === 0 ? '!bg-current text-[#005a9c] border-[#005a9c]' : ''}`} />
                        </span>
                        <div className="pb-5 min-w-0">
                          <p className="text-[14px] font-medium text-neutral-900 truncate">{e.title}</p>
                          <p className="text-[12.5px] text-neutral-500 truncate">{e.sub}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section className={`${CARD} ${showMoney ? '' : 'lg:col-span-2'}`}>
                <Head title="Classes & schedule" />
                {batches.length === 0 ? <Empty>{student.className ? `Whole ${student.className} class, no batch.` : 'Not in a class yet.'}</Empty> : (
                  <ul className="divide-y divide-neutral-100">
                    {batches.map((b) => {
                      const st = batchStats.find((x) => x.section === b.section);
                      const p = st?.total ? pct(st.present, st.total) : null;
                      return (
                        <li key={b.section} className="py-3.5 flex items-center gap-3">
                          <Clock className="w-[18px] h-[18px] shrink-0 text-neutral-500" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-medium text-neutral-900 truncate">{b.section}{b.subject ? ` · ${b.subject}` : ''}</p>
                            <p className="text-[12.5px] text-neutral-500 truncate">{[describeDays(b.timing.days || []), b.time, !room.isTeacher && teacherOf(b.section)].filter(Boolean).join(' · ') || 'No time set'}</p>
                          </div>
                          {p != null && <Pill cls={p >= 75 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'} dot={false}>{p}%</Pill>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}

        {tab === 'attendance' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <div className="space-y-4">
              <section className={CARD}>
                <Head title="Calendar" />
                {dayList.length === 0 ? <Empty>Not marked yet.</Empty> : <AttendanceCalendar days={days} month={shownMonth} onMonth={setMonth} firstMonth={firstMonth} />}
              </section>
              <section className={CARD}>
                <Head title="By month" />
                {monthlyChart}
                {batchStats.some((b) => b.total) && (
                  <div className="mt-5 pt-4 border-t border-neutral-100 space-y-3">
                    {batchStats.filter((b) => b.total).map((b) => (
                      <Meter key={b.section} value={b.present} max={b.total} label={[b.section || student.className, b.subject].filter(Boolean).join(' · ')} right={`${pct(b.present, b.total)}% (${b.present}/${b.total})`} />
                    ))}
                  </div>
                )}
              </section>
            </div>
            <section className={`${CARD} lg:col-span-2`}>
              <Head title="Every class" />
              {dayList.length === 0 ? <Empty>Marks appear here once attendance is taken.</Empty> : attendanceRecord}
            </section>
          </div>
        )}

        {tab === 'marks' && (
          <div className="space-y-4">
            {tests.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className={CARD}>
                  <Head title="Score trend" />
                  {marksTrend.length > 1 ? <TrendChart data={marksTrend} height={200} /> : <Empty>The trend appears after two tests.</Empty>}
                </section>
                <section className={CARD}>
                  <Head title="Subject progress" />
                  {subjectBars}
                </section>
              </div>
            )}
            <section className={CARD}>
              <Head title="All tests" />
              {tests.length === 0 ? <Empty>Marks entered on the Marks page show up here.</Empty> : marksTable(true)}
            </section>
          </div>
        )}

        {tab === 'fees' && showMoney && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <section className={CARD}>
              <Head title="Fee summary" />
              {feeTiles}
              {feeActions}
              {feeLines.length > 0 && (
                <div className="mt-5 pt-4 border-t border-neutral-100">
                  <p className="text-[13px] text-neutral-500 mb-2">Monthly fee by batch</p>
                  <ul className="text-sm space-y-1.5">
                    {feeLines.map((l) => (
                      <li key={l.section} className="flex justify-between gap-2">
                        <span className="text-neutral-700">{l.section || student.className}</span>
                        <span className="tabular-nums">{l.custom && <s className="text-neutral-400 mr-1.5">{formatMoney(l.listed)}</s>}{formatMoney(l.fee)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
            <section className={`${CARD} lg:col-span-2`}>
              <Head title="Payments" />
              {payments.length === 0 ? <Empty>No payments recorded.</Empty> : (
                <div className="rounded-xl border border-neutral-200/80 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-[#f3f6fb] text-[12.5px] text-neutral-600 text-left">
                        <th className="py-3 px-4 font-medium">Date</th>
                        <th className="py-3 px-3 font-medium">Receipt</th>
                        <th className="py-3 px-3 font-medium">Mode</th>
                        <th className="py-3 px-4 font-medium text-right">Amount</th>
                        {phone10.length === 10 && <th className="py-3 px-4 font-medium text-right">WhatsApp</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 px-4 whitespace-nowrap text-neutral-800">{formatDate(p.date)}</td>
                          <td className="py-3 px-3 text-neutral-600">{p.receiptNo || '—'}</td>
                          <td className="py-3 px-3"><Pill cls="bg-neutral-100 text-neutral-700" dot={false}>{p.mode || 'Cash'}</Pill></td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-neutral-900">{formatMoney(p.amount)}</td>
                          {phone10.length === 10 && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                disabled={waState.busy}
                                onClick={() => sendStudentWa({ kind: 'fee_receipt', paymentId: p.id })}
                                className="h-7 px-2.5 rounded-lg bg-[#eef7fc] hover:bg-[#dceefa] text-[#005a9c] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <Send className="w-3 h-3" /> Receipt
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'quizzes' && canQuiz && (
          <section className={CARD}>
            <Head title="Practice quizzes" />
            {quizList}
          </section>
        )}
      </main>

      <ProgressCardModal open={cardOpen} onClose={() => setCardOpen(false)} child={card} institute={room.institute} />

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-900/40 backdrop-blur-sm" onClick={() => setEditing(false)}>
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-5 sm:p-6 max-h-[94dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-neutral-900 mb-4 pb-2 border-b border-neutral-100">Edit Student Details</h3>
            <StudentForm
              initial={student}
              classes={room.classes}
              lockBatches={room.isTeacher}
              ownsBatch={(section, className) => !room.isTeacher || teachesBatch(room.teacher, className, section)}
              onSave={(patch) => { room.updateStudent(student.id, patch); setEditing(false); }}
              onCancel={() => setEditing(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
