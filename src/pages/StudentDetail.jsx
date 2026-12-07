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
  Receipt,
  TrendingUp,
  UserX,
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
  const [quizzes, setQuizzes] = useState(null);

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

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav title={student.name} onSignOut={async () => { await signOut(); navigate('/login'); }} />

      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-14 space-y-5">
        <Link to="/students" className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-neutral-900">
          <ArrowLeft className="w-4 h-4" /> All students
        </Link>

        {/* Profile */}
        <section className="bg-white rounded-3xl shadow-card p-5 sm:p-6 flex flex-wrap items-center gap-4 sm:gap-5">
          <Initials name={student.name} className="h-16 w-16 text-xl" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-medium tracking-tight text-neutral-900">
              {student.name}{student.medium === 'hi' && <MediumTag />}
            </h1>
            <p className="mt-0.5 text-sm text-neutral-500">
              {[student.className || 'No class', batches.length ? `${batches.length} ${batches.length === 1 ? 'batch' : 'batches'}` : null,
                student.createdAt ? `Joined ${formatDate(student.createdAt)}` : null].filter(Boolean).join(' · ')}
            </p>
            {showMoney && (
              <p className="mt-1 text-sm text-neutral-700 font-mono">{student.phone || <span className="font-sans italic text-neutral-400">No phone number</span>}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {showMoney && phone10.length === 10 && (
              <>
                <a href={`https://wa.me/91${phone10}`} target="_blank" rel="noopener noreferrer"
                  className="h-10 px-3 rounded-xl ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 text-sm font-semibold inline-flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4" /> WhatsApp
                </a>
                <a href={`tel:${phone10}`} className="h-10 w-10 rounded-xl ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 grid place-items-center" aria-label="Call parent">
                  <Phone className="w-4 h-4" />
                </a>
              </>
            )}
            <button type="button" onClick={() => setCardOpen(true)}
              className="h-10 px-3 rounded-xl ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 text-sm font-semibold inline-flex items-center gap-1.5">
              <Award className="w-4 h-4" /> Progress card
            </button>
            <button type="button" onClick={() => setEditing(true)}
              className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5">
              <Pencil className="w-4 h-4" /> Edit
            </button>
          </div>
        </section>

        {/* Key numbers */}
        <div className={`grid grid-cols-2 ${showMoney ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3 sm:gap-4`}>
          <StatCard label="Attendance" icon={CalendarCheck} value={attPct == null ? '—' : `${attPct}%`}
            hint={dayList.length ? `${presentDays} of ${dayList.length} days present` : 'Not marked yet'} />
          <StatCard label="Test average" icon={TrendingUp} tone="emerald" value={avgPct == null ? '—' : `${avgPct}%`}
            hint={scored.length ? `${scored.length} ${scored.length === 1 ? 'test' : 'tests'}${best ? ` · best ${best.pct}%` : ''}` : 'No marks yet'} />
          <StatCard label="Present streak" icon={Award} tone="amber" value={`${streak} ${streak === 1 ? 'day' : 'days'}`}
            hint={lastAbsent ? `Last absent ${formatDate(lastAbsent)}` : dayList.length ? 'Never absent' : '—'} />
          {showMoney && (
            <StatCard label="Fee balance" icon={IndianRupee} tone="rose" value={formatMoney(balance)}
              hint={balance ? `${overdue ? 'Overdue since' : 'Due'} ${formatDate(student.feeDate) || '—'}` : charged ? 'All paid' : 'No fee set'} hintTone={overdue ? 'bad' : undefined} />
          )}
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
          <div className="space-y-5 min-w-0">
            {/* Attendance */}
            <Panel title="Attendance" subtitle="Every class marked for this student" icon={CalendarDays}>
              {dayList.length === 0 ? (
                <EmptyState icon={CalendarDays} title="No attendance yet" text="Marks appear here once attendance is taken for this student's batches." />
              ) : (
                <div className="space-y-6">
                  <div className="grid md:grid-cols-2 gap-6">
                    <AttendanceCalendar days={days} month={shownMonth} onMonth={setMonth} firstMonth={firstMonth} />
                    <div className="space-y-5">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-2">By batch</p>
                        <div className="space-y-3">
                          {batchStats.filter((b) => b.total).map((b) => (
                            <Meter key={b.section} value={b.present} max={b.total}
                              label={[b.section || student.className, b.subject].filter(Boolean).join(' · ')}
                              right={`${pct(b.present, b.total)}% (${b.present}/${b.total})`} />
                          ))}
                          {!batchStats.some((b) => b.total) && <p className="text-xs text-neutral-500">Only day-level marks so far.</p>}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-1">Last 6 months</p>
                        <TrendChart data={trend} height={150} target={75} />
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Full record · {entries.length} {entries.length === 1 ? 'class' : 'classes'}</p>
                      <Tabs value={logFilter} onChange={(v) => { setLogFilter(v); setLogLimit(30); }}
                        options={[['all', 'All'], ['P', `Present ${entries.filter((e) => e.mark === 'P').length}`], ['A', `Absent ${entries.filter((e) => e.mark !== 'P').length}`]]} />
                    </div>
                    <div className="rounded-2xl ring-1 ring-neutral-200 overflow-hidden">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="bg-neutral-50 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 text-left">
                            <th className="py-2.5 px-3">Date</th>
                            <th className="py-2.5 px-3">Batch</th>
                            <th className="py-2.5 px-3 hidden sm:table-cell">Subject</th>
                            <th className="py-2.5 px-3 text-right">Mark</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {logRows.slice(0, logLimit).map((e) => (
                            <tr key={`${e.date}|${e.section}`}>
                              <td className="py-2 px-3 whitespace-nowrap"><span className="font-medium text-neutral-800">{formatDate(e.date)}</span> <span className="text-xs text-neutral-400">{weekday(e.date)}</span></td>
                              <td className="py-2 px-3 text-neutral-700">{e.section || <span className="text-neutral-400">Whole day</span>}</td>
                              <td className="py-2 px-3 text-neutral-500 hidden sm:table-cell">{e.subject || '—'}</td>
                              <td className="py-2 px-3 text-right"><Mark mark={e.mark} /></td>
                            </tr>
                          ))}
                          {!logRows.length && <tr><td colSpan={4} className="py-6 text-center text-xs text-neutral-500">Nothing here.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                    {logRows.length > logLimit && (
                      <button type="button" onClick={() => setLogLimit((n) => n + 60)} className="mt-3 w-full h-10 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold text-neutral-700 hover:bg-neutral-50">
                        Show more ({logRows.length - logLimit} left)
                      </button>
                    )}
                  </div>
                </div>
              )}
            </Panel>

            {/* Marks */}
            <Panel title="Test marks" subtitle="Every test this student has marks for" icon={ClipboardList} tone="emerald">
              {tests.length === 0 ? (
                <EmptyState icon={ClipboardList} title="No marks yet" text="Marks entered on the Marks page show up here." />
              ) : (
                <div className="space-y-6">
                  <div className="grid md:grid-cols-2 gap-6">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-1">Score trend (%)</p>
                      {marksTrend.length > 1 ? <TrendChart data={marksTrend} height={150} /> : <p className="text-xs text-neutral-500 py-6">The trend appears after two tests.</p>}
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-2">By subject</p>
                      <div className="space-y-3">
                        {bySubject.map((s) => (
                          <Meter key={s.subject} value={s.avg} label={`${s.subject} · ${s.count} ${s.count === 1 ? 'test' : 'tests'}`} right={`${s.avg}%`} />
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-2xl ring-1 ring-neutral-200 overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-neutral-50 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 text-left">
                          <th className="py-2.5 px-3">Test</th>
                          <th className="py-2.5 px-3 hidden md:table-cell">Date</th>
                          <th className="py-2.5 px-3 text-right">Marks</th>
                          <th className="py-2.5 px-3 text-right">%</th>
                          <th className="py-2.5 px-3 text-right hidden sm:table-cell">Class avg</th>
                          <th className="py-2.5 px-3 text-right hidden sm:table-cell">Highest</th>
                          <th className="py-2.5 px-3 text-right">Rank</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {tests.map((t) => (
                          <tr key={t.id}>
                            <td className="py-2.5 px-3">
                              <p className="font-medium text-neutral-900">{t.title}</p>
                              <p className="text-xs text-neutral-500">{[t.subject, t.section, t.date ? formatDate(t.date) : null].filter(Boolean).join(' · ')}</p>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-neutral-600 hidden md:table-cell">{formatDate(t.date) || '—'}</td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-neutral-900 whitespace-nowrap">{t.score} / {t.maxMarks || '—'}</td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {t.pct == null ? '—' : (
                                <span className={`font-semibold ${t.pct >= 75 ? 'text-[#005a9c]' : t.pct < 40 ? 'text-rose-700' : 'text-neutral-800'}`}>{t.pct}%</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-neutral-600 hidden sm:table-cell">{t.average ?? '—'}</td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-neutral-600 hidden sm:table-cell">{t.highest ?? '—'}</td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-neutral-700 whitespace-nowrap">{t.rank}<span className="text-neutral-400">/{t.of}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Panel>

            {/* Quizzes */}
            {canQuiz && (
              <Panel title="Practice quizzes" subtitle="Quizzes sent to this student's batches" icon={ListChecks} tone="amber">
                {quizzes === null ? (
                  <div className="py-6 grid place-items-center"><Spinner /></div>
                ) : myQuizzes.length === 0 ? (
                  <EmptyState icon={ListChecks} title="No quizzes yet" text="Quizzes sent from the Quizzes page appear here with this student's score." />
                ) : (
                  <ul className="divide-y divide-neutral-100">
                    {myQuizzes.map((q) => {
                      const total = q.questions?.length || 0;
                      const r = q.result;
                      return (
                        <li key={q.id} className="py-2.5 flex items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-neutral-900 truncate">{q.title}</p>
                            <p className="text-xs text-neutral-500 truncate">{[q.subject, q.section, q.createdAt ? formatDate(q.createdAt.slice(0, 10)) : null].filter(Boolean).join(' · ')}</p>
                          </div>
                          {r?.attempts ? (
                            <div className="text-right">
                              <p className="text-sm font-semibold tabular-nums text-neutral-900">{r.best}/{total}</p>
                              <p className="text-[11px] text-neutral-500">{r.attempts} {r.attempts === 1 ? 'try' : 'tries'} · last {r.last}/{total}</p>
                            </div>
                          ) : (
                            <span className="text-xs italic text-neutral-400">Not attempted</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            )}
          </div>

          <div className="space-y-5 min-w-0">
            {/* Batches */}
            <Panel title="Batches" icon={Layers} tone="sky">
              {batches.length === 0 ? (
                <p className="text-sm text-neutral-500">{student.className ? `Whole ${student.className} class, no batch.` : 'Not in a class yet.'}</p>
              ) : (
                <ul className="space-y-3">
                  {batches.map((b) => (
                    <li key={b.section} className="rounded-2xl bg-neutral-50 p-3">
                      <p className="font-semibold text-neutral-900">{b.section}{b.subject && <span className="font-normal text-neutral-500"> · {b.subject}</span>}</p>
                      <p className="text-xs text-neutral-600 mt-0.5">
                        {[describeDays(b.timing.days || []), b.time, b.timing.room ? `Room ${b.timing.room}` : null].filter(Boolean).join(' · ') || 'No time set'}
                      </p>
                      {!room.isTeacher && teacherOf(b.section) && <p className="text-xs text-neutral-500 mt-0.5">Teacher: {teacherOf(b.section)}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            {/* Fees */}
            {showMoney && (
              <Panel title="Fees" icon={IndianRupee} tone="rose"
                action={(
                  <div className="flex items-center gap-1">
                    {balance > 0 && phone10.length === 10 && (
                      <button type="button" disabled={aiCall.busy} onClick={callParent} title="The AI calls the parent about this fee"
                        className="h-8 px-3 rounded-full text-xs font-semibold text-[#005a9c] hover:bg-[#eef7fc] inline-flex items-center gap-1 disabled:opacity-50">
                        <PhoneCall className="w-3.5 h-3.5" /> {aiCall.busy ? 'Calling…' : 'AI call'}
                      </button>
                    )}
                    <Link to="/fees" className="h-8 px-3 rounded-full text-xs font-semibold text-[#005a9c] hover:bg-[#eef7fc] inline-flex items-center gap-1"><Receipt className="w-3.5 h-3.5" /> Record fee</Link>
                  </div>
                )}>
                {aiCall.msg && (
                  <p className="mb-3 rounded-xl bg-[#eef7fc] text-[#0b3d66] text-xs px-3 py-2">
                    {aiCall.msg} <Link to="/fee-calls" className="font-semibold underline">See calls</Link>
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-y-2 text-sm">
                  {student.monthlyFee ? (<><dt className="text-neutral-500">Monthly fee</dt><dd className="text-right font-medium">{formatMoney(student.monthlyFee)}</dd></>) : null}
                  {student.monthsBilled ? (<><dt className="text-neutral-500">Months billed</dt><dd className="text-right">{student.monthsBilled}</dd></>) : null}
                  <dt className="text-neutral-500">Total charged</dt><dd className="text-right font-medium">{formatMoney(charged)}</dd>
                  <dt className="text-neutral-500">Paid</dt><dd className="text-right font-medium text-[#005a9c]">{formatMoney(paid)}</dd>
                  <dt className="text-neutral-900 font-semibold pt-2 border-t border-neutral-100">Balance</dt>
                  <dd className={`text-right font-semibold pt-2 border-t border-neutral-100 ${overdue ? 'text-rose-700' : 'text-neutral-900'}`}>{formatMoney(balance)}</dd>
                  {balance > 0 && student.feeDate && (<><dt className="text-neutral-500">{overdue ? 'Overdue since' : 'Next due'}</dt><dd className={`text-right ${overdue ? 'text-rose-700 font-semibold' : ''}`}>{formatDate(student.feeDate)}</dd></>)}
                </dl>
                {charged > 0 && <Meter className="mt-4" value={Math.min(paid, charged)} max={charged} right={`${pct(Math.min(paid, charged), charged)}% paid`} />}

                {feeLines.length > 0 && (
                  <div className="mt-5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-2">Monthly fee by batch</p>
                    <ul className="text-sm space-y-1">
                      {feeLines.map((l) => (
                        <li key={l.section} className="flex justify-between gap-2">
                          <span className="text-neutral-600">{l.section || student.className}</span>
                          <span className="tabular-nums">
                            {l.custom && <s className="text-neutral-400 mr-1.5">{formatMoney(l.listed)}</s>}{formatMoney(l.fee)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-2">Payments · {payments.length}</p>
                  {payments.length === 0 ? (
                    <p className="text-sm text-neutral-500">No payments recorded.</p>
                  ) : (
                    <ul className="divide-y divide-neutral-100">
                      {payments.map((p) => (
                        <li key={p.id} className="py-2 flex items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-neutral-900">{formatDate(p.date)}</p>
                            <p className="text-[11px] text-neutral-500 truncate">{[p.receiptNo, p.mode, p.note].filter(Boolean).join(' · ')}</p>
                          </div>
                          <span className="text-sm font-semibold tabular-nums">{formatMoney(p.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Panel>
            )}

            <Panel title="Quick summary" icon={BookOpen} tone="slate">
              <ul className="text-sm text-neutral-700 space-y-1.5">
                <li>Attendance: <b>{attPct == null ? 'not marked' : `${attPct}%`}</b>{attPct != null && attPct < 75 && <span className="text-rose-700"> · below 75%</span>}</li>
                <li>Tests taken: <b>{tests.length}</b>{avgPct != null && <> · average <b>{avgPct}%</b></>}</li>
                {bySubject.length > 1 && <li>Strongest: <b>{bySubject[0].subject}</b> · needs work: <b>{bySubject[bySubject.length - 1].subject}</b></li>}
                {canQuiz && quizzes && <li>Quizzes attempted: <b>{myQuizzes.filter((q) => q.result?.attempts).length}</b> of {myQuizzes.length}</li>}
                {showMoney && <li>Fees: <b>{balance ? `${formatMoney(balance)} due` : 'nothing due'}</b></li>}
              </ul>
            </Panel>
          </div>
        </div>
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
