import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Send, Users, X, Search, CheckCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { useClassroom, todayISO } from '../services/classroom';
import { sendWhatsApp } from '../services/whatsapp';
import { Picker } from '../components/ui';
import { inBatch, batchKey, describeTime, describeDays, studentBatchDetails, narrowBatches } from '../services/teachers';

export { StudentForm, PdfImport } from './Students';

function formatDisplayDate(isoString) {
  if (!isoString) return '';
  const [year, month, day] = isoString.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

const initialsOf = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function shiftDate(isoString, deltaDays) {
  const [year, month, day] = isoString.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + deltaDays);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}


export default function Attendance() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const room = useClassroom();

  const today = todayISO();
  const [date, setDate] = useState(today);
  // Three linked filters, as on the Students page: class, then subject, then batch.
  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [notice, setNotice] = useState(null);
  const [sending, setSending] = useState(false);

  const isToday = date === today;

  // Attendance is taken one batch at a time, in the order the batches meet.
  // A student in two batches (say Science and Maths) is marked in each separately.
  const groups = room.classes.flatMap((item) => {
    const sects = item.sections?.length ? item.sections : [''];
    return sects.map((section) => {
      const timing = item.timings?.[section] || {};
      return {
        id: batchKey(item.name, section),
        className: item.name,
        section,
        subject: timing.subject || '',
        timing,
        // Short enough for the picker on a phone, e.g. "10A · Science · 9:30 AM".
        label: [`${item.name.replace(/^Class\s*/i, '')}${section}`, timing.subject, describeTime({ start: timing.start })].filter(Boolean).join(' · '),
      };
    });
  }).sort((a, b) => (a.timing.start || '99').localeCompare(b.timing.start || '99') || a.label.localeCompare(b.label));
  const { subjects, inClass, inSubject, active } = narrowBatches(groups, classFilter, subjectFilter, selectedGroup);
  // Nothing is shown or marked until one batch is chosen, so passing through the filters records no attendance.
  const activeGroup = active || { id: '', className: '', section: '', timing: {} };
  const countIn = (list) => room.students.filter((s) => list.some((g) => inBatch(s, g.className, g.section))).length;

  // This batch's marks for the day. Days marked before batch-wise attendance fall back to the old single mark.
  const batchMarks = room.batchAttendance?.[date]?.[activeGroup.id];
  const marks = batchMarks || room.legacyAttendance?.[date] || {};

  // Students in the chosen batch, A to Z.
  const students = room.students
    .filter((s) => inBatch(s, activeGroup.className, activeGroup.section))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

  const absent = students.filter((s) => marks[s.id] === 'A');
  const present = students.filter((s) => marks[s.id] === 'P');

  // For a teacher taking the class, everyone starts Present today; tap a name to mark that student Absent.
  // An admin may only be looking, so opening the page never marks anyone for them.
  const unmarked = students.filter((s) => !marks[s.id]);
  const unmarkedKey = unmarked.map((s) => s.id).join(',');
  useEffect(() => {
    if (!room.isTeacher || !isToday || !unmarkedKey) return;
    room.markBatch(date, activeGroup.className, activeGroup.section, unmarkedKey.split(','), 'P');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.isTeacher, isToday, date, unmarkedKey, activeGroup.id]);

  const setMark = (student, status) => {
    // Copy any older day-level marks into this batch first, so the rest of the roll is kept.
    const others = students.filter((s) => s.id !== student.id && marks[s.id]);
    if (!batchMarks) others.forEach((s) => room.markBatch(date, activeGroup.className, activeGroup.section, [s.id], marks[s.id]));
    room.markBatch(date, activeGroup.className, activeGroup.section, [student.id], status);
  };
  const toggle = (student) => setMark(student, marks[student.id] === 'A' ? 'P' : 'A');
  const markRestPresent = () => {
    if (!batchMarks) students.filter((s) => marks[s.id]).forEach((s) => room.markBatch(date, activeGroup.className, activeGroup.section, [s.id], marks[s.id]));
    room.markBatch(date, activeGroup.className, activeGroup.section, unmarked.map((s) => s.id), 'P');
  };

  const goTo = (next) => { setDate(next); setNotice(null); };

  const notifyParents = async () => {
    const withPhone = absent.filter((s) => s.hasPhone);
    if (!withPhone.length) {
      setNotice('No absent student has a phone number.');
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const subjectLabel = [
        activeGroup.timing.subject,
        activeGroup.section ? `Batch ${activeGroup.section}` : '',
      ].filter(Boolean).join(' ') || activeGroup.className;
      const result = await sendWhatsApp({
        kind: 'absence_alert',
        date,
        subject: subjectLabel,
        studentIds: withPhone.map((s) => s.id),
      });
      setNotice(result.statusText);
    } finally {
      setSending(false);
    }
  };

  const [query, setQuery] = useState('');

  // A student's mark in a batch on a day: the batch mark, else the older day-level mark.
  const markOn = (day, key, id) => {
    const byBatch = room.batchAttendance?.[day]?.[key];
    return byBatch ? byBatch[id] : room.legacyAttendance?.[day]?.[id];
  };
  // The last six days this batch met, up to the chosen day.
  const weekdayOf = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short' });
  const meets = (day) => !(activeGroup.timing.days || []).length || activeGroup.timing.days.includes(weekdayOf(day));
  const sessions = Array.from({ length: 14 }, (_, i) => shiftDate(date, i - 13)).filter(meets).slice(-6);
  const monthAgo = shiftDate(date, -30);
  const allDays = [...new Set([...Object.keys(room.batchAttendance || {}), ...Object.keys(room.legacyAttendance || {})])];
  // Present share for one student in this batch over the 30 days before the chosen day.
  const rateOf = (id) => {
    let total = 0;
    let here = 0;
    allDays.forEach((day) => {
      if (day < monthAgo || day > date) return;
      const m = markOn(day, activeGroup.id, id);
      if (!m) return;
      total += 1;
      if (m === 'P') here += 1;
    });
    return total ? Math.round((here / total) * 100) : null;
  };
  const absentIn = (g) => room.students.filter((s) => inBatch(s, g.className, g.section) && markOn(date, g.id, s.id) === 'A').length;
  const term = query.trim().toLowerCase();
  const shown = term ? students.filter((s) => s.name.toLowerCase().includes(term)) : students;
  const allPresent = () => room.markBatch(date, activeGroup.className, activeGroup.section, students.map((s) => s.id), 'P');
  const setStatus = (student, status) => { if (marks[student.id] !== status) setMark(student, status); };
  const pickBatch = (id) => { setSelectedGroup(id); setNotice(null); setQuery(''); };
  const pickClass = (value) => { setClassFilter(value); setSubjectFilter('all'); pickBatch(''); };
  const pickSubject = (value) => { setSubjectFilter(value); pickBatch(''); };

  const notifyButton = (full) => (
    <button
      type="button"
      onClick={notifyParents}
      disabled={sending || !absent.length}
      className={`${full ? 'w-full h-12 shadow-lg' : 'h-10 px-4 text-sm'} rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 whitespace-nowrap`}
    >
      <Send className="w-4 h-4" />
      {sending ? 'Sending…' : absent.length ? `Tell ${absent.length} absent parent${absent.length === 1 ? '' : 's'}` : 'No absent students'}
    </button>
  );

  // Per batch on the chosen day: who is marked, and whether the batch meets that weekday.
  const statusIn = (g) => {
    const list = room.students.filter((s) => inBatch(s, g.className, g.section));
    let p = 0;
    let a = 0;
    list.forEach((s) => { const m = markOn(date, g.id, s.id); if (m === 'P') p += 1; if (m === 'A') a += 1; });
    return { total: list.length, present: p, absent: a, marked: p + a };
  };
  const meetsOn = (g) => !(g.timing.days || []).length || g.timing.days.includes(weekdayOf(date));
  const todays = inSubject.filter(meetsOn);
  const otherBatches = inSubject.filter((g) => !meetsOn(g));
  const presentShare = students.length ? present.length / students.length : 0;
  const doneBatches = todays.filter((g) => { const st = statusIn(g); return st.total > 0 && st.marked === st.total; }).length;

  // An admin is only looking, so the first batch still to mark opens by itself. A teacher picks the batch,
  // because opening one today marks everyone present for them.
  const autoKey = `${date}|${classFilter}|${subjectFilter}|${todays.map((g) => g.id).join(',')}`;
  useEffect(() => {
    if (room.isTeacher || active || !todays.length) return;
    const first = todays.find((g) => { const st = statusIn(g); return st.total > 0 && st.marked < st.total; }) || todays[0];
    setSelectedGroup(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey, room.isTeacher]);

  const scheduleRow = (g, last) => {
    const st = statusIn(g);
    const on = activeGroup.id === g.id;
    const done = st.total > 0 && st.marked === st.total;
    return (
      <li key={g.id} className="relative pl-[5.1rem]">
        <span className="absolute left-0 top-3 w-[3.9rem] text-right text-[11.5px] font-semibold tabular-nums whitespace-nowrap text-neutral-500">{describeTime({ start: g.timing.start }) || '—'}</span>
        {!last && <span aria-hidden="true" className="absolute left-[4.6rem] top-7 -bottom-1 w-px bg-neutral-200" />}
        <span aria-hidden="true" className={`absolute left-[4.35rem] top-[0.95rem] h-2.5 w-2.5 rounded-full ring-2 ring-white ${done ? 'bg-emerald-500' : st.marked ? 'bg-amber-400' : 'bg-neutral-300'}`} />
        <button type="button" onClick={() => pickBatch(g.id)} aria-pressed={on}
          className={`w-full text-left rounded-xl px-3 py-2.5 transition ${on ? 'bg-[#005a9c] text-white shadow-[0_8px_18px_-10px_rgba(0,90,156,.8)]' : 'hover:bg-neutral-100'}`}>
          <span className="flex items-center justify-between gap-2">
            <span className={`font-semibold truncate ${on ? 'text-white' : 'text-neutral-900'}`}>{g.className.replace(/^Class\s*/i, 'Class ')}{g.section ? ` · ${g.section}` : ''}</span>
            <span className={`shrink-0 text-[11px] font-semibold tabular-nums ${on ? 'text-white/80' : done ? 'text-emerald-700' : st.marked ? 'text-amber-700' : 'text-neutral-400'}`}>
              {st.total === 0 ? '—' : done ? 'Done' : st.marked ? `${st.marked}/${st.total}` : 'To mark'}
            </span>
          </span>
          <span className={`block text-[12px] truncate ${on ? 'text-white/70' : 'text-neutral-500'}`}>
            {g.subject || 'All subjects'} · {st.total} student{st.total === 1 ? '' : 's'}{st.absent ? ` · ${st.absent} absent` : ''}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />

      <main className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-28 lg:pb-10">
        {room.students.length === 0 ? (
          <div className="bg-white rounded-3xl p-10 text-center ring-1 ring-neutral-200/70">
            <Users className="w-10 h-10 mx-auto text-neutral-300" />
            <p className="mt-3 text-sm text-neutral-500">Add students to take attendance.</p>
            <Link to="/students" className="mt-4 inline-flex h-11 items-center px-5 rounded-xl bg-[#005a9c] text-white text-sm font-semibold">
              Add students
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-5 items-start">
            {/* ───────── left: the day and its schedule ───────── */}
            <aside className="lg:sticky lg:top-5 rounded-3xl bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="p-4 border-b border-neutral-100">
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => goTo(shiftDate(date, -1))} className="h-10 w-10 grid place-items-center rounded-xl text-neutral-600 hover:bg-neutral-100" aria-label="Previous day">
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <div className="flex-1 text-center">
                    <p className="text-[15px] font-semibold text-neutral-900">{formatDisplayDate(date)}</p>
                    {isToday ? <p className="text-[11.5px] font-medium text-[#005a9c]">Today</p>
                      : <button type="button" onClick={() => goTo(today)} className="text-[11.5px] font-medium text-[#005a9c] hover:underline">Back to today</button>}
                  </div>
                  <button type="button" onClick={() => goTo(shiftDate(date, 1))} disabled={isToday} className="h-10 w-10 grid place-items-center rounded-xl text-neutral-600 hover:bg-neutral-100 disabled:opacity-30" aria-label="Next day">
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Picker label="Filter by class" countLabel="students" size="sm" value={classFilter} onChange={pickClass}
                    options={[{ value: 'all', label: 'All classes', count: room.students.length }, ...room.classes.map((item) => ({ value: item.name, label: item.name, count: room.students.filter((s) => s.className === item.name).length }))]} />
                  {subjects.length > 1 && (
                    <Picker label="Filter by subject" countLabel="students" size="sm" value={subjectFilter} onChange={pickSubject}
                      options={[{ value: 'all', label: 'All subjects', count: countIn(inClass) }, ...subjects.map((subject) => ({ value: subject, label: subject, count: countIn(inClass.filter((g) => g.subject === subject)) }))]} />
                  )}
                </div>
              </div>

              <div className="p-3 sm:p-4">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="text-[13px] font-semibold text-neutral-900">{isToday ? 'Today’s classes' : 'Classes that day'}</h2>
                  {todays.length > 0 && <span className="text-[12px] text-neutral-500 tabular-nums">{doneBatches} of {todays.length} done</span>}
                </div>
                {inSubject.length === 0 ? (
                  <p className="px-1 py-6 text-center text-sm text-neutral-500">{groups.length ? 'No batch matches these filters.' : 'No batches yet.'}</p>
                ) : (
                  <>
                    {todays.length === 0 && <p className="px-1 py-3 text-[13px] text-neutral-500">No batch meets on this day.</p>}
                    <ol className="space-y-1">{todays.map((g, i) => scheduleRow(g, i === todays.length - 1))}</ol>
                    {otherBatches.length > 0 && (
                      <details className="mt-3 group/other" open={todays.length === 0 || otherBatches.some((g) => g.id === activeGroup.id)}>
                        <summary className="cursor-pointer list-none px-1 text-[12.5px] font-medium text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1">
                          <ChevronRight className="w-4 h-4 transition group-open/other:rotate-90" /> Not on this day ({otherBatches.length})
                        </summary>
                        <ol className="mt-2 space-y-1">{otherBatches.map((g, i) => scheduleRow(g, i === otherBatches.length - 1))}</ol>
                      </details>
                    )}
                  </>
                )}
              </div>
            </aside>

            {/* ───────── right: the register ───────── */}
            {!active ? (
              <div className="rounded-3xl border-2 border-dashed border-neutral-200 p-12 text-center lg:min-h-[420px] grid place-items-center">
                <div>
                  <Users className="w-9 h-9 mx-auto text-neutral-300" />
                  <p className="mt-3 text-sm text-neutral-500">{groups.length ? 'Choose a class from the schedule to take attendance.' : 'No batches yet.'}</p>
                </div>
              </div>
            ) : (
            <section className="rounded-3xl bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden min-w-0">
              <div className="px-4 sm:px-6 pt-5 pb-4">
                <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <h1 className="text-xl font-semibold tracking-tight text-neutral-900 truncate">
                      {activeGroup.className}{activeGroup.section ? ` · Batch ${activeGroup.section}` : ''}
                      {activeGroup.timing.subject && <span className="font-normal text-neutral-500"> · {activeGroup.timing.subject}</span>}
                    </h1>
                    <p className="mt-0.5 text-sm text-neutral-500 truncate">
                      {[describeTime(activeGroup.timing), describeDays(activeGroup.timing.days || []), activeGroup.timing.room].filter(Boolean).join(' · ') || 'No time set'}
                    </p>
                  </div>
                  <div className="hidden lg:block">{notifyButton(false)}</div>
                </div>

                {/* the day's count as one bar */}
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /><b className="tabular-nums text-neutral-900">{present.length}</b> <span className="text-neutral-500">present</span></span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /><b className={`tabular-nums ${absent.length ? 'text-rose-600' : 'text-neutral-900'}`}>{absent.length}</b> <span className="text-neutral-500">absent</span></span>
                  {unmarked.length > 0 && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-neutral-300" /><b className="tabular-nums text-neutral-900">{unmarked.length}</b> <span className="text-neutral-500">not marked</span></span>}
                  <span className="ml-auto text-[13px] font-semibold tabular-nums text-neutral-900">{students.length ? Math.round(presentShare * 100) : 0}% present</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-neutral-100 overflow-hidden flex" aria-hidden="true">
                  <span className="h-full bg-emerald-500 transition-all" style={{ width: `${presentShare * 100}%` }} />
                  <span className="h-full bg-rose-500 transition-all" style={{ width: `${students.length ? (absent.length / students.length) * 100 : 0}%` }} />
                </div>

                {notice && (
                  <div className="hidden lg:flex mt-4 items-center justify-between gap-3 rounded-xl bg-neutral-900 text-white text-sm px-4 py-2.5">
                    <span>{notice}</span>
                    <button type="button" onClick={() => setNotice(null)} aria-label="Close" className="shrink-0"><X className="w-4 h-4" /></button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 px-4 sm:px-6 py-3 border-y border-neutral-100 bg-neutral-50/60">
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student" aria-label="Search student"
                    className="w-full h-9 pl-9 pr-3 text-sm bg-white rounded-lg ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c]/40" />
                </div>
                <p className="text-xs text-neutral-500 lg:hidden">Tap a name to mark absent.</p>
                <p className="hidden lg:block text-xs text-neutral-500">{room.isTeacher ? 'Everyone starts present. Switch a student to Absent.' : 'Nothing changes until you mark it.'}</p>
                <button type="button" onClick={unmarked.length ? markRestPresent : allPresent} disabled={!absent.length && present.length === students.length}
                  className="ml-auto h-9 px-3 rounded-lg text-sm font-medium text-neutral-700 bg-white ring-1 ring-neutral-200 hover:bg-neutral-50 inline-flex items-center gap-1.5 disabled:opacity-40">
                  <CheckCheck className="w-4 h-4" /> {unmarked.length ? 'Mark remaining present' : 'Mark all present'}
                </button>
              </div>

              {students.length === 0 ? (
                <p className="py-16 text-center text-sm text-neutral-500">No students in this batch.</p>
              ) : (
                <>
                  {/* Phone: tap cards */}
                  <ul className="lg:hidden grid grid-cols-2 sm:grid-cols-3 gap-2 p-4">
                    {shown.map((student) => {
                      const status = marks[student.id];
                      return (
                        <li key={student.id}>
                          <button type="button" onClick={() => toggle(student)} aria-pressed={status === 'A'}
                            className={`w-full h-16 px-2.5 rounded-2xl text-left flex items-center gap-2.5 transition active:scale-95 ${
                              status === 'A' ? 'bg-rose-600 text-white shadow-sm' : status === 'P' ? 'bg-white ring-1 ring-neutral-200 text-neutral-900' : 'bg-neutral-100 text-neutral-400'
                            }`}
                            title={status === 'A' ? 'Absent. Tap to mark present.' : 'Tap to mark absent.'}>
                            <span className={`h-9 w-9 shrink-0 rounded-full grid place-items-center text-[11px] font-bold ${status === 'A' ? 'bg-white/20 text-white' : status === 'P' ? 'bg-emerald-50 text-emerald-700' : 'bg-white text-neutral-400'}`}>{initialsOf(student.name)}</span>
                            <span className="min-w-0 text-[13.5px] font-semibold leading-tight line-clamp-2">{student.name}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {/* Desktop: the register */}
                  <table className="hidden lg:table w-full text-left">
                    <thead>
                      <tr className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                        <th className="pl-6 pr-3 py-3 w-12">#</th>
                        <th className="px-3 py-3">Student</th>
                        <th className="px-3 py-3 hidden xl:table-cell">Last {sessions.length} classes</th>
                        <th className="px-3 py-3">30 days</th>
                        <th className="pl-3 pr-6 py-3 text-right">{isToday ? 'Today' : formatDisplayDate(date)}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {shown.length === 0 && (
                        <tr><td colSpan={5} className="py-10 text-center text-sm text-neutral-500">No student matches.</td></tr>
                      )}
                      {shown.map((student) => {
                        const status = marks[student.id];
                        const rate = rateOf(student.id);
                        const others = studentBatchDetails(student, room.classes).filter((b) => b.section !== activeGroup.section);
                        return (
                          <tr key={student.id} className={`transition-colors ${status === 'A' ? 'bg-rose-50/60' : 'hover:bg-neutral-50/60'}`}>
                            <td className="pl-6 pr-3 py-2.5 text-sm tabular-nums text-neutral-400">{students.indexOf(student) + 1}</td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-3 min-w-0">
                                <span className={`h-9 w-9 shrink-0 rounded-full grid place-items-center text-xs font-bold ${status === 'A' ? 'bg-rose-100 text-rose-700' : status === 'P' ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-500'}`}>{initialsOf(student.name)}</span>
                                <div className="min-w-0">
                                  <p className="font-medium text-neutral-900 truncate">{student.name}</p>
                                  <p className="text-xs text-neutral-500 truncate">
                                    {others.length ? `Also ${others.map((b) => [b.section, b.subject].filter(Boolean).join(' · ')).join(', ')}` : !student.hasPhone ? 'No parent number' : room.isTeacher ? 'Parent number saved' : student.phone}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 hidden xl:table-cell">
                              <span className="inline-flex items-center gap-1">
                                {sessions.map((day) => {
                                  const m = markOn(day, activeGroup.id, student.id);
                                  return (
                                    <span key={day} title={`${formatDisplayDate(day)}: ${m === 'P' ? 'present' : m === 'A' ? 'absent' : 'not marked'}`}
                                      className={`h-5 w-5 rounded-md grid place-items-center text-[9.5px] font-bold ${m === 'P' ? 'bg-emerald-100 text-emerald-700' : m === 'A' ? 'bg-rose-100 text-rose-700' : 'bg-neutral-100 text-neutral-300'}`}>
                                      {m === 'P' ? 'P' : m === 'A' ? 'A' : '·'}
                                    </span>
                                  );
                                })}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-sm">
                              {rate == null ? <span className="text-neutral-400">—</span> : (
                                <span className={`font-medium tabular-nums ${rate < 75 ? 'text-rose-600' : 'text-neutral-900'}`}>{rate}%</span>
                              )}
                            </td>
                            <td className="pl-3 pr-6 py-2 text-right">
                              <div role="radiogroup" aria-label={`${student.name} today`} className="inline-flex rounded-xl bg-neutral-100 p-0.5">
                                <button type="button" role="radio" aria-checked={status === 'P'} onClick={() => setStatus(student, 'P')}
                                  className={`h-8 px-3.5 rounded-lg text-sm font-medium transition-colors ${status === 'P' ? 'bg-emerald-600 text-white shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}>
                                  Present
                                </button>
                                <button type="button" role="radio" aria-checked={status === 'A'} onClick={() => setStatus(student, 'A')}
                                  className={`h-8 px-3.5 rounded-lg text-sm font-medium transition-colors ${status === 'A' ? 'bg-rose-600 text-white shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}>
                                  Absent
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </section>
            )}
          </div>
        )}
      </main>

      {/* Phone: send bar at the bottom */}
      {(absent.length > 0 || notice) && (
        <div className="lg:hidden no-print fixed inset-x-0 md:left-[15.5rem] bottom-0 z-20 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-gradient-to-t from-[#f4f4f5] to-transparent">
          <div className="max-w-5xl mx-auto space-y-2">
            {notice && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-neutral-900 text-white text-sm px-4 py-3">
                <span>{notice}</span>
                <button type="button" onClick={() => setNotice(null)} aria-label="Close" className="shrink-0">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {absent.length > 0 && notifyButton(true)}
          </div>
        </div>
      )}
    </div>
  );
}
