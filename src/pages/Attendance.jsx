import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Send, Users, X, Search, Check, CheckCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { useClassroom, todayISO } from '../services/classroom';
import { getToken, callDb } from '../services/cloud';
import { Picker } from '../components/ui';
import { WhatsAppLink } from '../components/WhatsAppLink';
import { absenceMessage } from '../services/absenceMessage';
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


// The server takes this many students per request (MAX_MESSAGES in api/whatsapp.js).
const PER_REQUEST = 40;

const nameList = (names) => (names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', '));

/** One plain line saying who was told and who was not. */
function describeResult({ sent, skipped, failed }, noPhone) {
  const parts = [];
  if (sent.length) parts.push(`Message sent to ${sent.length} parent${sent.length > 1 ? 's' : ''}.`);
  if (skipped.length) parts.push(`${skipped.length} already told.`);
  if (failed.length) {
    parts.push(`Not sent: ${nameList(failed.map((f) => f.name))}. ${[...new Set(failed.map((f) => f.error))].slice(0, 2).join(' ')}`);
  }
  if (noPhone.length) parts.push(`No parent number: ${nameList(noPhone.map((s) => s.name))}.`);
  return parts.join(' ') || 'No message could be sent.';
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
  const [dayNotice, setDayNotice] = useState(null);
  const [sending, setSending] = useState('');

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

  // Today everyone counts as present until marked absent. Past days show only what was recorded.
  const statusOf = (id) => marks[id] || (isToday ? 'P' : undefined);
  const absent = students.filter((s) => statusOf(s.id) === 'A');
  const present = students.filter((s) => statusOf(s.id) === 'P');

  // Opening a batch only shows that default, so nobody is recorded just by looking. It is saved with the
  // first change or the Save button, which also confirms the roll is in the database.
  const unmarked = students.filter((s) => !marks[s.id]);
  const [saving, setSaving] = useState(false);

  const setMark = (student, status) => {
    // Copy any older day-level marks into this batch first, so the rest of the roll is kept.
    const others = students.filter((s) => s.id !== student.id && marks[s.id]);
    if (!batchMarks) others.forEach((s) => room.markBatch(date, activeGroup.className, activeGroup.section, [s.id], marks[s.id]));
    // Everyone shown as present by default is recorded along with this change.
    const defaults = isToday ? unmarked.filter((s) => s.id !== student.id).map((s) => s.id) : [];
    if (defaults.length) room.markBatch(date, activeGroup.className, activeGroup.section, defaults, 'P');
    room.markBatch(date, activeGroup.className, activeGroup.section, [student.id], status);
  };
  const toggle = (student) => setMark(student, statusOf(student.id) === 'A' ? 'P' : 'A');
  const markRestPresent = () => {
    if (!batchMarks) students.filter((s) => marks[s.id]).forEach((s) => room.markBatch(date, activeGroup.className, activeGroup.section, [s.id], marks[s.id]));
    room.markBatch(date, activeGroup.className, activeGroup.section, unmarked.map((s) => s.id), 'P');
  };
  // Records the batch (everyone not marked absent counts present today) and waits until the database has it.
  const saveAttendance = async () => {
    if (isToday && unmarked.length) markRestPresent();
    setSaving(true);
    setNotice(null);
    try {
      await room.saveNow();
      const p = students.filter((s) => (isToday ? statusOf(s.id) !== 'A' : marks[s.id] === 'P')).length;
      const a = absent.length;
      setNotice(`Attendance saved: ${p} present, ${a} absent.`);
    } catch {
      setNotice('Attendance is not saved yet. Check the internet and tap Save again.');
    } finally {
      setSaving(false);
    }
  };

  const saveButton = (full) => (
    <button type="button" onClick={saveAttendance} disabled={saving || !students.length}
      className={`${full ? 'w-full h-12 shadow-lg rounded-xl' : 'h-9 px-3 rounded-lg'} bg-[#17784a] hover:bg-[#125f3a] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50`}>
      <Check className="w-4 h-4" /> {saving ? 'Saving…' : 'Save attendance'}
    </button>
  );

  const goTo = (next) => { setDate(next); setNotice(null); setDayNotice(null); };

  // Tells the parents of these absent students: in one batch, or with no batch in every batch they missed.
  // The server checks the saved marks and never tells a parent twice about the same class.
  const sendAlerts = async (list, batch, report) => {
    const withPhone = list.filter((s) => s.hasPhone);
    const noPhone = list.filter((s) => !s.hasPhone);
    if (!withPhone.length) {
      report('No absent student has a phone number.');
      return;
    }
    setSending(batch ? 'batch' : 'day');
    report(null);
    const total = { sent: [], skipped: [], failed: [] };
    let problem = '';
    try {
      try {
        await room.saveNow();
      } catch {
        report('Attendance is not saved yet, so no message was sent. Check the internet and try again.');
        return;
      }
      for (let i = 0; i < withPhone.length && !problem; i += PER_REQUEST) {
        const response = await fetch('/api/whatsapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
          body: JSON.stringify({ date, batchKey: batch, studentIds: withPhone.slice(i, i + PER_REQUEST).map((s) => s.id) }),
        });
        const result = await response.json().catch(() => ({}));
        if (result.configured === false) problem = 'WhatsApp is not set up yet.';
        else if (!response.ok) problem = `WhatsApp failed: ${result.error || 'please try again.'}`;
        else ['sent', 'skipped', 'failed'].forEach((k) => total[k].push(...(result[k] || [])));
      }
    } catch {
      problem = 'WhatsApp is not available right now.';
    } finally {
      setSending('');
    }
    const done = total.sent.length + total.skipped.length + total.failed.length > 0;
    report([done || !problem ? describeResult(total, noPhone) : '', problem].filter(Boolean).join(' '));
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
  // Every absent student of the day, each once, across all batches this person can see.
  const absentToday = room.students.filter((s) => groups.some((g) => inBatch(s, g.className, g.section) && markOn(date, g.id, s.id) === 'A'));
  const term = query.trim().toLowerCase();
  const shown = term ? students.filter((s) => s.name.toLowerCase().includes(term)) : students;
  const allPresent = () => room.markBatch(date, activeGroup.className, activeGroup.section, students.map((s) => s.id), 'P');
  const setStatus = (student, status) => { if (marks[student.id] !== status) setMark(student, status); };
  const pickBatch = (id) => { setSelectedGroup(id); setNotice(null); setQuery(''); };
  const pickClass = (value) => { setClassFilter(value); setSubjectFilter('all'); pickBatch(''); };
  const pickSubject = (value) => { setSubjectFilter(value); pickBatch(''); };

  // Teachers never hold parent numbers. Once a student's absence is saved, the server gives the teacher
  // that one parent's number, so the WhatsApp button works for them as it does for the admin.
  const [teacherPhones, setTeacherPhones] = useState({});
  const absentKey = room.isTeacher ? absent.filter((s) => s.hasPhone).map((s) => s.id).join(',') : '';
  useEffect(() => {
    if (!absentKey || !activeGroup.id) return undefined;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        await room.saveNow();
        const { phones } = await callDb('attendance.phones', { date, batchKey: activeGroup.id, studentIds: absentKey.split(',') });
        if (!stale) setTeacherPhones((prev) => ({ ...prev, ...phones }));
      } catch { /* the button stays grey; the Tell parents button still works */ }
    }, 600);
    return () => { stale = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [absentKey, activeGroup.id, date]);

  // Opens WhatsApp on the parent's chat with the absence message typed.
  const absenceLink = (student, className) => (
    <WhatsAppLink student={room.isTeacher ? { ...student, phone: teacherPhones[student.id] } : student} className={className}
      label={`WhatsApp absence message for ${student.name}`}
      text={absenceMessage({ student, subject: activeGroup.timing.subject, date, isToday, institute: room.school })} />
  );

  const notifyButton = (full) => (
    <button
      type="button"
      onClick={() => sendAlerts(absent, activeGroup.id, setNotice)}
      disabled={!!sending || !absent.length}
      className={`${full ? 'w-full h-12 shadow-lg' : 'h-10 px-4 text-sm'} rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 whitespace-nowrap`}
    >
      <Send className="w-4 h-4" />
      {sending === 'batch' ? 'Sending…' : absent.length ? `Tell ${absent.length} absent parent${absent.length === 1 ? '' : 's'}` : 'No absent students'}
    </button>
  );

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />

      <main className="max-w-5xl lg:max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-8 pb-44 lg:pb-12">
        <div className="flex items-center justify-between gap-3 mb-4 lg:mb-5">
          <h1 className="text-2xl font-medium tracking-tight text-neutral-900">Attendance</h1>
          <div className="flex items-center gap-1 lg:rounded-xl lg:bg-white lg:shadow-card lg:p-1">
            <button type="button" onClick={() => goTo(shiftDate(date, -1))} className="h-10 w-10 lg:h-9 lg:w-9 grid place-items-center rounded-lg text-neutral-600 hover:bg-neutral-100" aria-label="Previous day">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button type="button" onClick={() => goTo(today)} className="min-w-24 lg:min-w-40 h-10 lg:h-9 px-2 rounded-lg text-sm font-semibold text-neutral-900 hover:bg-neutral-100" title="Go to today">
              {isToday ? <><span>Today</span><span className="hidden lg:inline font-normal text-neutral-500"> · {formatDisplayDate(date)}</span></> : formatDisplayDate(date)}
            </button>
            <button type="button" onClick={() => goTo(shiftDate(date, 1))} disabled={isToday} className="h-10 w-10 lg:h-9 lg:w-9 grid place-items-center rounded-lg text-neutral-600 hover:bg-neutral-100 disabled:opacity-30" aria-label="Next day">
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        {room.students.length === 0 ? (
          <div className="bg-white rounded-3xl p-10 text-center shadow-card">
            <Users className="w-10 h-10 mx-auto text-neutral-300" />
            <p className="mt-3 text-sm text-neutral-500">Add students to take attendance.</p>
            <Link to="/students" className="mt-4 inline-flex h-11 items-center px-5 rounded-xl bg-[#005a9c] text-white text-sm font-semibold">
              Add students
            </Link>
          </div>
        ) : (
          <>
            {/* Class, subject and batch filters, laid out like the Students page. */}
            <div className="mb-4 bg-white rounded-3xl shadow-card p-4 grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
              <div>
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">1 · Class</span>
                <Picker
                  label="Filter by class"
                  countLabel="students"
                  value={classFilter}
                  onChange={pickClass}
                  options={[
                    { value: 'all', label: 'All classes', count: room.students.length },
                    ...room.classes.map((item) => ({
                      value: item.name,
                      label: item.name,
                      count: room.students.filter((s) => s.className === item.name).length,
                    })),
                  ]}
                />
              </div>
              <div>
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">2 · Subject</span>
                <Picker
                  label="Filter by subject"
                  countLabel="students"
                  value={subjectFilter}
                  onChange={pickSubject}
                  options={[
                    { value: 'all', label: 'All subjects', count: countIn(inClass) },
                    ...subjects.map((subject) => ({
                      value: subject,
                      label: subject,
                      count: countIn(inClass.filter((g) => g.subject === subject)),
                    })),
                  ]}
                />
              </div>
              <div>
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">3 · Batch</span>
                <Picker
                  label="Choose batch"
                  placeholder="Choose batch"
                  countLabel="students"
                  value={activeGroup.id}
                  onChange={pickBatch}
                  options={inSubject.map((g) => {
                    const away = absentIn(g);
                    return {
                      value: g.id,
                      label: [
                        classFilter === 'all' && g.className,
                        g.section ? `Batch ${g.section}` : 'Whole class',
                        subjectFilter === 'all' && g.subject,
                        describeTime({ start: g.timing.start }),
                        away > 0 && `${away} absent`,
                      ].filter(Boolean).join(' · '),
                      count: countIn([g]),
                    };
                  })}
                />
              </div>
            </div>

            {/* One click for the whole day, whichever batch is open. */}
            {(absentToday.length > 0 || dayNotice) && (
              <section className="mb-4 bg-white rounded-3xl shadow-card p-4" aria-label="Absent in all batches">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-sm text-neutral-600">
                    <strong className="font-semibold text-rose-600">{absentToday.length}</strong> absent across all batches {isToday ? 'today' : `on ${formatDisplayDate(date)}`}
                  </p>
                  <button
                    type="button"
                    onClick={() => sendAlerts(absentToday, '', setDayNotice)}
                    disabled={!!sending || !absentToday.length}
                    className="h-11 sm:h-10 px-4 rounded-xl bg-[#17784a] hover:bg-[#125f3a] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" />
                    {sending === 'day' ? 'Sending…' : 'WhatsApp all absent parents'}
                  </button>
                </div>
                {dayNotice && (
                  <div role="status" className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-neutral-900 text-white text-sm px-4 py-2.5">
                    <span>{dayNotice}</span>
                    <button type="button" onClick={() => setDayNotice(null)} aria-label="Close" className="shrink-0"><X className="w-4 h-4" /></button>
                  </div>
                )}
              </section>
            )}

            {!active ? (
              <div className="bg-white rounded-3xl p-10 text-center shadow-card">
                <Users className="w-10 h-10 mx-auto text-neutral-300" />
                <p className="mt-3 text-sm text-neutral-500">{groups.length ? 'Choose a batch to take attendance.' : 'No batches yet.'}</p>
              </div>
            ) : (
            <>
            {/* ───────── Phone: tap grid (unchanged) ───────── */}
            <div className="lg:hidden">
              <p className="mb-3 text-sm text-neutral-600">
                <strong className="font-semibold text-neutral-900">{present.length}</strong> present
                {' · '}
                <strong className={`font-semibold ${absent.length ? 'text-rose-600' : 'text-neutral-900'}`}>{absent.length}</strong> absent
                {!isToday && unmarked.length > 0 && <> · <strong className="font-semibold text-neutral-900">{unmarked.length}</strong> not marked</>}
                <span className="text-neutral-400"> · tap a name to mark absent</span>
              </p>
              {!isToday && unmarked.length > 0 && (
                <button type="button" onClick={markRestPresent} className="mb-3 h-10 px-4 rounded-xl bg-white shadow-card text-sm font-semibold text-neutral-800 inline-flex items-center gap-1.5">
                  <CheckCheck className="w-4 h-4" /> Mark remaining present
                </button>
              )}
              {students.length === 0 ? (
                <p className="py-12 text-center text-sm text-neutral-500">No students in this batch.</p>
              ) : (
                <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {students.map((student, index) => {
                    const status = statusOf(student.id);
                    return (
                      <li key={student.id}>
                        <button type="button" onClick={() => toggle(student)} aria-pressed={status === 'A'}
                          className={`w-full h-16 px-2 rounded-2xl text-sm font-semibold leading-tight text-left break-words flex items-center gap-1.5 transition-colors active:scale-95 ${
                            status === 'A' ? 'bg-rose-600 text-white shadow-sm' : status === 'P' ? 'bg-white text-neutral-900 shadow-card' : 'bg-neutral-100 text-neutral-400'
                          }`}
                          title={status === 'A' ? 'Absent. Tap to mark present.' : 'Tap to mark absent.'}>
                          <span className={`shrink-0 text-xs tabular-nums ${status === 'A' ? 'text-white/80' : 'text-neutral-400'}`}>{index + 1}.</span>
                          <span className="min-w-0 flex-1 line-clamp-2">{student.name}</span>
                          {status === 'P' && <Check className="w-4 h-4 shrink-0 text-[#17784a]" strokeWidth={3} aria-label="Present" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {absent.length > 0 && (
                <section className="mt-4 rounded-2xl bg-white shadow-card overflow-hidden" aria-label="Absent students">
                  <h2 className="px-4 pt-3 pb-2 text-sm font-semibold text-neutral-900">Absent students</h2>
                  <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
                    {absent.map((student) => (
                      <li key={student.id} className="flex items-center gap-2 pl-2 pr-4 py-1.5">
                        {absenceLink(student, 'h-11 w-11')}
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-neutral-900">{student.name}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>

            {/* ───────── Desktop: one simple attendance sheet ───────── */}
            <section className="hidden lg:block bg-white rounded-3xl shadow-card overflow-hidden">
              <div className="flex items-center justify-between gap-6 px-6 py-5">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-neutral-900 truncate">
                    {activeGroup.className}{activeGroup.section ? ` · Batch ${activeGroup.section}` : ''}
                    {activeGroup.timing.subject && <span className="font-normal text-neutral-500"> · {activeGroup.timing.subject}</span>}
                  </h2>
                  <p className="mt-0.5 text-sm text-neutral-500">
                    {[describeTime(activeGroup.timing), describeDays(activeGroup.timing.days || []), activeGroup.timing.room].filter(Boolean).join(' · ') || 'No time set'}
                  </p>
                </div>
                <div className="flex items-center gap-5 shrink-0">
                  <div className="flex items-center gap-5 text-sm">
                    <span><span className="text-2xl font-semibold tabular-nums text-neutral-900">{present.length}</span> <span className="text-neutral-500">present</span></span>
                    <span className="h-8 w-px bg-neutral-200" />
                    <span><span className={`text-2xl font-semibold tabular-nums ${absent.length ? 'text-rose-600' : 'text-neutral-900'}`}>{absent.length}</span> <span className="text-neutral-500">absent</span></span>
                  </div>
                  {notifyButton(false)}
                </div>
              </div>

              {notice && (
                <div className="mx-6 mb-4 flex items-center justify-between gap-3 rounded-xl bg-neutral-900 text-white text-sm px-4 py-2.5">
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice(null)} aria-label="Close" className="shrink-0"><X className="w-4 h-4" /></button>
                </div>
              )}

              <div className="flex items-center gap-3 px-6 py-3 border-y border-neutral-100 bg-neutral-50/60">
                <div className="relative w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student" aria-label="Search student"
                    className="w-full h-9 pl-9 pr-3 text-sm bg-white rounded-lg ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-brand-400" />
                </div>
                <p className="text-xs text-neutral-500">{isToday ? (unmarked.length ? 'Everyone starts present. Switch a student to Absent, then Save.' : 'Attendance is recorded. Changes save as you make them.') : `${unmarked.length} not marked. Nothing changes until you mark it.`}</p>
                <span className="ml-auto" />
                {saveButton(false)}
                <button type="button" onClick={allPresent} disabled={!absent.length && !unmarked.length}
                  className="h-9 px-3 rounded-lg text-sm font-medium text-neutral-700 hover:bg-white hover:shadow-sm inline-flex items-center gap-1.5 disabled:opacity-40">
                  <CheckCheck className="w-4 h-4" /> Mark all present
                </button>
              </div>

              {students.length === 0 ? (
                <p className="py-16 text-center text-sm text-neutral-500">No students in this batch.</p>
              ) : (
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      <th className="pl-6 pr-3 py-3 w-12">#</th>
                      <th className="px-3 py-3">Student</th>
                      <th className="px-3 py-3">Last {sessions.length} classes</th>
                      <th className="px-3 py-3">30-day rate</th>
                      <th className="pl-3 pr-6 py-3 text-right">Today</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {shown.length === 0 && (
                      <tr><td colSpan={5} className="py-10 text-center text-sm text-neutral-500">No student matches.</td></tr>
                    )}
                    {shown.map((student) => {
                      const status = statusOf(student.id);
                      const rate = rateOf(student.id);
                      const others = studentBatchDetails(student, room.classes).filter((b) => b.section !== activeGroup.section);
                      return (
                        <tr key={student.id} className={status === 'A' ? 'bg-rose-50/50' : 'hover:bg-neutral-50/60'}>
                          <td className="pl-6 pr-3 py-3 text-sm tabular-nums text-neutral-400">{students.indexOf(student) + 1}</td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className={`h-9 w-9 shrink-0 rounded-full grid place-items-center text-xs font-bold ${status === 'A' ? 'bg-rose-100 text-rose-700' : 'bg-[#eef6fc] text-[#005a9c]'}`}>{initialsOf(student.name)}</span>
                              <div className="min-w-0">
                                <p className="font-medium text-neutral-900 truncate">{student.name}</p>
                                <p className="text-xs text-neutral-500 truncate">
                                  {others.length ? `Also ${others.map((b) => [b.section, b.subject].filter(Boolean).join(' · ')).join(', ')}` : !student.hasPhone ? 'No parent number' : room.isTeacher ? 'Parent number saved' : student.phone}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className="inline-flex items-center gap-1.5">
                              {sessions.map((day) => {
                                const m = markOn(day, activeGroup.id, student.id);
                                return (
                                  <span key={day} title={`${formatDisplayDate(day)}: ${m === 'P' ? 'present' : m === 'A' ? 'absent' : 'not marked'}`}
                                    className={`h-2.5 w-2.5 rounded-full ${m === 'P' ? 'bg-[#17784a]' : m === 'A' ? 'bg-rose-500' : 'bg-neutral-200'}`} />
                                );
                              })}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-sm">
                            {rate == null ? <span className="text-neutral-400">—</span> : (
                              <span className={`font-medium tabular-nums ${rate < 75 ? 'text-rose-600' : 'text-neutral-900'}`}>{rate}%</span>
                            )}
                          </td>
                          <td className="pl-3 pr-6 py-2.5 text-right whitespace-nowrap">
                            <div role="radiogroup" aria-label={`${student.name} today`} className="inline-flex rounded-lg bg-neutral-100 p-0.5">
                              <button type="button" role="radio" aria-checked={status === 'P'} onClick={() => setStatus(student, 'P')}
                                className={`h-8 px-3.5 rounded-md text-sm font-medium transition-colors ${status === 'P' ? 'bg-white text-[#17653a] shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}>
                                {status === 'P' && <Check className="inline w-4 h-4 mr-1 -mt-0.5 text-[#17784a]" strokeWidth={3} aria-hidden="true" />}Present
                              </button>
                              <button type="button" role="radio" aria-checked={status === 'A'} onClick={() => setStatus(student, 'A')}
                                className={`h-8 px-3.5 rounded-md text-sm font-medium transition-colors ${status === 'A' ? 'bg-rose-600 text-white shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}>
                                Absent
                              </button>
                            </div>
                            <span className="ml-2 inline-grid h-9 w-9 align-middle">{status === 'A' && absenceLink(student)}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>
            </>
            )}
          </>
        )}
      </main>

      {/* Phone: send bar at the bottom */}
      {((active && students.length > 0) || notice) && (
        <div className="lg:hidden no-print fixed inset-x-0 md:left-[15.5rem] bottom-0 z-20 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-gradient-to-t from-[#f4f4f5] to-transparent">
          <div className="max-w-5xl mx-auto space-y-2">
            {active && students.length > 0 && saveButton(true)}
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
