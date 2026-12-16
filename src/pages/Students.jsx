import React, { useRef, useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UserPlus,
  Users,
  Search,
  Upload,
  FileText,
  Loader2,
  Pencil,
  Trash2,
  Phone,
  MessageCircle,
  Send,
  CheckCircle2,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { useClassroom, formatMoney, formatDate, todayISO } from '../services/classroom';
import { Picker } from '../components/ui';
import { studentsFromPdf } from '../services/studentPdf';
import { teachesBatch, batchOptions, studentBatches, timingsOverlap, describeTime, describeDays, inBatch, studentBatchDetails } from '../services/teachers';
import { StudentBatches } from '../components/StudentBatches';
import { monthlyFee } from '../services/batchRules';
import { sendWhatsApp } from '../services/whatsapp';
import { useT } from '../i18n';

const field = 'w-full h-11 px-3 text-base bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-brand-400 placeholder:text-neutral-400';

// A student sits in one class and may join several of its batches (one per subject or time).
// With lockBatches (teachers), only existing batches the teacher takes can be ticked, and the class stays fixed when editing.
/** A small "Hindi medium" tag beside a Hindi-medium student or batch. */
export function MediumTag() {
  const { t } = useT();
  return <span className="ml-1.5 inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 align-middle text-[10.5px] font-semibold text-amber-800 ring-1 ring-amber-200" lang="hi">{t('Hindi medium')}</span>;
}

// `ownsBatch(section, className)` says which batches' fees this user may change for a student (a teacher: only their own).
export function StudentForm({ initial, onSave, onCancel, classes = [], lockBatches = false, ownsBatch = () => true }) {
  const { t } = useT();
  // Teachers cannot see or change a saved phone number; they can only give one for a new student.
  const hidePhone = lockBatches && !!initial;
  const startClass = initial?.className || classes[0]?.name || '';
  const firstBatches = (name) => {
    const item = classes.find((c) => c.name === name);
    return lockBatches && item?.sections?.length === 1 ? [item.sections[0]] : [];
  };
  const [form, setForm] = useState({
    name: initial?.name || '',
    className: startClass,
    batches: initial ? studentBatches(initial) : firstBatches(startClass),
    phone: initial?.phone || '',
    fee: initial?.fee ?? '',
    feeDate: initial?.feeDate || '',
    // Teaching medium: 'en' English or 'hi' Hindi. A new student takes the medium of the batch they join.
    medium: initial?.medium || '',
    // Preferred WhatsApp notification language: defaults to 'en'.
    preferredLanguage: initial?.preferredLanguage === 'hi' ? 'hi' : 'en',
  });
  // This student's own monthly amount per batch, as typed. Blank means the batch fee.
  const [batchFees, setBatchFees] = useState(() => Object.fromEntries(Object.entries(initial?.batchFees || {}).map(([k, v]) => [k, String(v)])));
  const [feeError, setFeeError] = useState('');

  const chosen = classes.find((item) => item.name === form.className);
  const sections = chosen?.sections || [];
  const timingOf = (sec) => chosen?.timings?.[sec] || {};
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  // A teacher editing sees only their own batches; others the student attends are kept as they are.
  const shown = form.batches.filter((b) => sections.includes(b));
  const clashWith = (sec) => shown.find((other) => other !== sec && timingsOverlap(timingOf(sec), timingOf(other)));
  const subjects = shown.map((b) => timingOf(b).subject).filter(Boolean);
  const repeatedSubject = subjects.find((sub, i) => subjects.indexOf(sub) !== i);
  const needsBatch = lockBatches && sections.length > 0 && shown.length === 0;
  // The medium of the first ticked batch, used when the medium is not chosen by hand.
  const mediumOfBatches = shown.map((b) => timingOf(b).medium).find(Boolean) || '';
  const medium = form.medium || mediumOfBatches || 'en';

  // Monthly fee from the ticked batches, with this student's own amounts.
  const typedFees = Object.fromEntries(Object.entries(batchFees).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
  const fees = monthlyFee({ className: form.className, batches: shown, batchFees: typedFees }, classes);
  const feeLines = fees.lines.filter((l) => l.listed > 0 && ownsBatch(l.section, form.className));
  const setBatchFee = (sec, value) => { setFeeError(''); setBatchFees((current) => ({ ...current, [sec]: value.replace(/\D/g, '').slice(0, 7) })); };

  const toggle = (sec) => setForm((current) => ({
    ...current,
    batches: current.batches.includes(sec) ? current.batches.filter((b) => b !== sec) : [...current.batches, sec],
  }));

  const submit = (event) => {
    event.preventDefault();
    if (!form.name.trim() || needsBatch) return;
    if (lockBatches && !chosen) return;
    const tooHigh = lockBatches && feeLines.find((l) => typedFees[l.section] > l.listed);
    if (tooHigh) { setFeeError(`The fee for Batch ${tooHigh.section} cannot be more than ₹${tooHigh.listed.toLocaleString('en-IN')}.`); return; }
    // Only amounts for batches this user handles are sent; the rest stay as saved.
    const ownFees = Object.fromEntries(Object.entries(typedFees).filter(([sec]) => shown.includes(sec) && ownsBatch(sec, form.className)));
    onSave({
      name: form.name.trim(),
      className: form.className.trim(),
      batches: form.batches,
      ...(hidePhone ? {} : { phone: form.phone.trim() }),
      // Teachers do not handle fees, so their form leaves them out.
      ...(lockBatches ? {} : { fee: fees.priced ? fees.total : Number(form.fee) || 0, feeDate: form.feeDate }),
      batchFees: lockBatches ? ownFees : typedFees,
      medium: form.medium || mediumOfBatches || 'en',
      preferredLanguage: form.preferredLanguage === 'hi' ? 'hi' : 'en',
    });
    if (!initial) {
      setForm({ name: '', className: form.className, batches: firstBatches(form.className), phone: '', fee: form.fee, feeDate: '', medium: form.medium, preferredLanguage: form.preferredLanguage });
      setBatchFees({});
    }
  };

  const classLocked = lockBatches && !!initial;

  return (
    <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
      <label className="block sm:col-span-2">
        <span className="mb-1 block text-xs font-semibold text-neutral-700">{t('Student name *')}</span>
        <input
          className={field}
          placeholder="Kartik Sharma"
          value={form.name}
          onChange={set('name')}
          aria-label="Student name"
          required
          autoFocus={!!initial}
        />
      </label>

      <div className="sm:col-span-2">
        <span className="mb-1.5 block text-xs font-semibold text-neutral-700">{t('Class')}{lockBatches ? ' *' : ''}</span>
        {classLocked ? (
          <p className={`${field} flex items-center bg-neutral-50 text-neutral-700`}>{form.className}</p>
        ) : classes.length > 0 ? (
          <Picker
            label="Choose class"
            placeholder="Choose a class"
            value={form.className}
            onChange={(name) => setForm((current) => ({ ...current, className: name, batches: firstBatches(name) }))}
            options={[
              ...(form.className && !classes.some((item) => item.name === form.className) ? [{ value: form.className, label: form.className }] : []),
              ...classes.map((item) => ({ value: item.name, label: item.name })),
            ]}
          />
        ) : lockBatches ? (
          <p className="text-sm text-neutral-500">No batch is assigned to you yet. Ask your admin to add you to a batch.</p>
        ) : (
          <input className={field} placeholder="e.g. Class 10" value={form.className} onChange={set('className')} aria-label="Class" />
        )}
      </div>

      {chosen && (
        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-xs font-semibold text-neutral-700">
            {t('Batches')}{lockBatches ? ' *' : ''} <span className="font-normal text-neutral-400">· {t('tick every batch this student attends')}</span>
          </span>
          {sections.length === 0 ? (
            <p className="text-sm text-neutral-500">{chosen.name} has no batches yet.{!lockBatches && ' Create them on the Batches page.'}</p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {sections.map((sec) => {
                const t = timingOf(sec);
                const on = form.batches.includes(sec);
                const clash = !on && shown.find((other) => timingsOverlap(t, timingOf(other)));
                return (
                  <li key={sec}>
                    <label className={`flex items-start gap-2.5 rounded-xl px-3 py-2.5 ring-1 transition-colors ${
                      clash ? 'opacity-50 cursor-not-allowed ring-neutral-200' : on ? 'cursor-pointer ring-[#005a9c] bg-[#eef6fc]' : 'cursor-pointer ring-neutral-200 hover:bg-neutral-50'
                    }`}>
                      <input type="checkbox" checked={on} disabled={!!clash} onChange={() => toggle(sec)} className="mt-0.5 h-4 w-4 accent-[#005a9c]" />
                      <span className="min-w-0 leading-tight">
                        <span className="block text-sm font-semibold text-neutral-900">Batch {sec}{t.subject ? ` · ${t.subject}` : ''}</span>
                        <span className="block text-xs text-neutral-500">
                          {[describeTime(t), describeDays(t.days || []), t.room].filter(Boolean).join(' · ') || 'No time set'}
                        </span>
                        {clash && <span className="block text-xs text-rose-600">Same time as Batch {clash}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {clashWith && shown.some((b) => clashWith(b)) && <p className="mt-1.5 text-xs text-rose-600">Two ticked batches meet at the same time.</p>}
          {repeatedSubject && <p className="mt-1.5 text-xs text-amber-700">{repeatedSubject} is ticked twice. Usually a student needs only one batch per subject.</p>}
          {needsBatch && <p className="mt-1.5 text-xs text-rose-600">{t('Tick at least one batch.')}</p>}
        </div>
      )}

      {shown.length > 0 && !fees.lines.some((l) => l.listed > 0) && (
        <p className="sm:col-span-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {t(lockBatches
            ? 'No monthly fee is set for this batch yet. Ask the admin to add it on the Batches page; then you can give this student a discount here.'
            : 'No monthly fee is set for this batch yet. Add it on the Batches page (edit the batch → Monthly fee) and the student’s fee adds up by itself.')}
        </p>
      )}

      {feeLines.length > 0 && (
        <div className="sm:col-span-2 rounded-2xl bg-neutral-50 p-3.5">
          <span className="block text-xs font-semibold text-neutral-700">
            {t('Monthly fee by batch')} <span className="font-normal text-neutral-500">· {t('type a lower amount if this student gets a discount')}</span>
          </span>
          <ul className="mt-2 space-y-2">
            {feeLines.map((l) => {
              const tm = timingOf(l.section);
              const off = l.listed - l.fee;
              return (
                <li key={l.section} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-sm font-medium text-neutral-900">Batch {l.section}{tm.subject ? ` · ${tm.subject}` : ''}</span>
                    <span className="block text-xs text-neutral-500">
                      {t('Batch fee')} ₹{l.listed.toLocaleString('en-IN')}
                      {off > 0 && <span className="font-semibold text-[#17784a]"> · ₹{off.toLocaleString('en-IN')} {t('off')}</span>}
                    </span>
                  </span>
                  <span className="relative w-32 shrink-0">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-neutral-400">₹</span>
                    <input
                      className={`${field} pl-7`}
                      value={batchFees[l.section] ?? ''}
                      onChange={(e) => setBatchFee(l.section, e.target.value)}
                      placeholder={String(l.listed)}
                      inputMode="numeric"
                      aria-label={`Fee for Batch ${l.section}`}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
          {!lockBatches && fees.lines.length > 1 && (
            <p className="mt-2.5 flex justify-between border-t border-neutral-200 pt-2 text-sm">
              <span className="text-neutral-600">{t('Total per month')}</span>
              <strong className="font-semibold text-neutral-900">₹{fees.total.toLocaleString('en-IN')}</strong>
            </p>
          )}
          {feeError && <p className="mt-1.5 text-xs text-rose-600" role="alert">{feeError}</p>}
        </div>
      )}

      {!hidePhone && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-600">{t('Parent phone')}</span>
          <input
            className={field}
            placeholder={t('10-digit mobile number')}
            value={form.phone}
            onChange={set('phone')}
            aria-label={t('Parent phone')}
            inputMode="tel"
          />
        </label>
      )}

      {!lockBatches && fees.priced && (
        <div className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-600">{t('Monthly fee (₹)')}</span>
          <p className={`${field} flex items-center bg-neutral-50 font-semibold text-neutral-900`}>₹{fees.total.toLocaleString('en-IN')}</p>
        </div>
      )}

      {!lockBatches && !fees.priced && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-600">{t('Total fee (₹)')}</span>
          <input
            className={field}
            placeholder="12000"
            value={form.fee}
            onChange={set('fee')}
            aria-label="Total fee"
            inputMode="numeric"
          />
        </label>
      )}

      <div className="sm:col-span-2">
        <span className="mb-1.5 block text-xs font-medium text-neutral-600">{t('Medium')}</span>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('Medium')}>
          {[['en', 'English medium'], ['hi', 'Hindi medium']].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={medium === id}
              onClick={() => setForm((current) => ({ ...current, medium: id }))}
              className={`h-11 rounded-xl text-sm font-medium ring-1 transition-colors ${medium === id ? 'ring-2 ring-[#005a9c] bg-[#eef6fc] text-neutral-900' : 'ring-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>

      <div className="sm:col-span-2">
        <span className="mb-1.5 block text-xs font-medium text-neutral-600">{t('Preferred WhatsApp language')}</span>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('Preferred WhatsApp language')}>
          {[['en', 'English (default)'], ['hi', 'हिंदी (Hindi)']].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={form.preferredLanguage === id}
              onClick={() => setForm((current) => ({ ...current, preferredLanguage: id }))}
              className={`h-11 rounded-xl text-sm font-medium ring-1 transition-colors ${form.preferredLanguage === id ? 'ring-2 ring-[#005a9c] bg-[#eef6fc] text-neutral-900' : 'ring-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>

      {!lockBatches && (
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-neutral-600">{t(fees.priced ? 'Fee due date (same day every month)' : 'Fee due date')}</span>
          <input
            type="date"
            className={field}
            value={form.feeDate}
            onChange={set('feeDate')}
            aria-label="Fee due date"
          />
        </label>
      )}

      <div className="sm:col-span-2 flex gap-2 justify-end pt-2 border-t border-neutral-100">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="h-10 px-4 rounded-xl text-sm font-medium text-neutral-600 hover:bg-neutral-100 transition-colors"
          >
            {t('Cancel')}
          </button>
        )}
        <button
          type="submit"
          className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
        >
          {initial ? t('Save changes') : (<><UserPlus className="w-4 h-4" /> {t('Add student')}</>)}
        </button>
      </div>
    </form>
  );
}

// With `batches` (teachers), every imported student goes into the batch picked here.
export function PdfImport({ onAdd, onClose, batches = null }) {
  const [target, setTarget] = useState(batches?.[0]?.value || '');
  const inputRef = useRef(null);
  const [found, setFound] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const read = async (file) => {
    if (!file) return;
    setBusy(true);
    setMessage('');
    setFound(null);
    try {
      const students = await studentsFromPdf(file);
      if (!students.length) {
        setMessage('No students found. Use a Name and Class table.');
        return;
      }
      setFound(students);
      setPicked(students.map((_, index) => index));
    } catch {
      setMessage('Could not read that PDF. Try another file.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const toggle = (index) =>
    setPicked((current) =>
      current.includes(index) ? current.filter((item) => item !== index) : [...current, index]
    );

  return (
    <section className="bg-white rounded-3xl shadow-card p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-neutral-900">Import students from a PDF</h2>
          <p className="mt-0.5 text-sm text-neutral-500">Upload a class roster.</p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 grid place-items-center rounded-lg text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100"
            aria-label="Close PDF import"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        aria-label="Upload student list PDF"
        onChange={(event) => read(event.target.files?.[0])}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="mt-3 w-full h-12 rounded-xl border-2 border-dashed border-brand-200 text-sm font-medium text-brand-700 hover:bg-brand-50 inline-flex items-center justify-center gap-2 disabled:opacity-60"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
        {busy ? 'Reading PDF…' : 'Upload PDF roster'}
      </button>
      {message && <p className="mt-3 text-sm text-neutral-900" role="alert">{message}</p>}

      {found && (
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-sm font-medium text-neutral-700 inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-neutral-400" /> {found.length} found · {picked.length} selected
            </p>
            <button
              type="button"
              onClick={() => setPicked(picked.length === found.length ? [] : found.map((_, index) => index))}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              {picked.length === found.length ? 'Clear all' : 'Select all'}
            </button>
          </div>
          <ul className="max-h-72 overflow-y-auto rounded-xl ring-1 ring-neutral-200 divide-y divide-neutral-100">
            {found.map((student, index) => (
              <li key={`${student.name}-${index}`}>
                <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-neutral-50">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-600"
                    checked={picked.includes(index)}
                    onChange={() => toggle(index)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-neutral-900 truncate">{student.name}</span>
                    <span className="block text-xs text-neutral-500 truncate">
                      {[student.className && `Class ${student.className}`, student.section && `Batch ${student.section}`, !batches && student.fee ? formatMoney(student.fee) : ''].filter(Boolean).join(' · ') || 'Class not found'}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {batches && (
            <div className="mt-3">
              <span className="mb-1.5 block text-xs font-semibold text-neutral-700">Add them to</span>
              <Picker label="Batch for imported students" value={target} onChange={setTarget} options={batches} />
            </div>
          )}
          <div className="mt-3 flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => setFound(null)}
              className="h-10 px-4 rounded-xl text-sm font-medium text-neutral-600 hover:bg-neutral-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!picked.length || (batches && !target)}
              onClick={() => {
                const [className, section = ''] = target.split('||');
                onAdd(picked.map((index) => (batches ? { ...found[index], className, batches: section ? [section] : [] } : found[index])));
                setFound(null);
                if (onClose) onClose();
              }}
              className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 shadow-sm"
            >
              <UserPlus className="w-4 h-4" /> Add {picked.length} {picked.length === 1 ? 'student' : 'students'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function Students() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const room = useClassroom();
  // Teachers change a student's fee only for the batches they teach.
  const ownsBatch = (section, className) => !room.isTeacher || teachesBatch(room.teacher, className, section);

  const [query, setQuery] = useState('');
  // Three linked filters: class, then subject, then batch. Each narrows the next one's choices.
  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [batchFilter, setBatchFilter] = useState('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showPdfImport, setShowPdfImport] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [addedBanner, setAddedBanner] = useState(null);
  const [waNotice, setWaNotice] = useState('');
  const [waBusy, setWaBusy] = useState(false);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const term = query.trim().toLowerCase();

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [query, classFilter, subjectFilter, batchFilter]);

  // Every batch, with its class and subject, e.g. Class 10 · A · Science.
  const groups = room.classes.flatMap((item) => (
    (item.sections?.length ? item.sections : ['']).map((section) => ({
      id: `${item.name}||${section}`,
      className: item.name,
      section,
      subject: item.timings?.[section]?.subject || '',
    }))
  ));
  const countIn = (list) => room.students.filter((st) => list.some((g) => inBatch(st, g.className, g.section))).length;
  const inClass = groups.filter((g) => classFilter === 'all' || g.className === classFilter);
  const subjects = [...new Set(inClass.map((g) => g.subject).filter(Boolean))].sort();
  const inSubject = inClass.filter((g) => subjectFilter === 'all' || g.subject === subjectFilter);
  const activeBatches = inSubject.filter((g) => batchFilter === 'all' || g.id === batchFilter);
  const filtering = classFilter !== 'all' || subjectFilter !== 'all' || batchFilter !== 'all';
  const pickClass = (value) => { setClassFilter(value); setSubjectFilter('all'); setBatchFilter('all'); };
  const pickSubject = (value) => { setSubjectFilter(value); setBatchFilter('all'); };

  const filteredStudents = room.students.filter((student) => {
    if (classFilter !== 'all' && student.className !== classFilter) return false;
    if ((subjectFilter !== 'all' || batchFilter !== 'all') && !activeBatches.some((g) => inBatch(student, g.className, g.section))) return false;
    if (!term) return true;
    const batchText = studentBatchDetails(student, room.classes).map((b) => `${b.section} ${b.subject}`).join(' ');
    return [student.name, student.className, batchText, student.phone]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(term);
  });

  // Pagination slicing
  const totalFiltered = filteredStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalFiltered);
  const paginatedStudents = filteredStudents.slice(startIndex, endIndex);

  const rateOf = (id) => {
    let total = 0;
    let here = 0;
    for (const day of Object.values(room.attendance)) {
      if (day[id]) {
        total += 1;
        if (day[id] === 'P') here += 1;
      }
    }
    const pct = total ? Math.round((here / total) * 100) : null;
    return { pct, total, here };
  };

  const remove = (student) => {
    if (confirm(`Delete ${student.name}? Their ${room.isTeacher ? 'attendance records' : 'attendance and fee records'} will be removed too.`)) {
      room.deleteStudent(student.id);
    }
  };

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader
        nav
        onSignOut={async () => { await signOut(); navigate('/login'); }}
      />

      <main className="max-w-[1760px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-14">
        {/* Title & Top Actions */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-brand-600 mb-1">Institute</p>
            <h1 className="text-2xl sm:text-[1.7rem] font-extrabold tracking-tight text-neutral-900">Students</h1>
            <p className="mt-1 text-sm text-neutral-500 hidden sm:block">
              Every student in one place: {room.isTeacher ? 'batch and attendance' : 'contact, batch, fee and attendance'}. {room.students.length} {room.students.length === 1 ? 'student enrolled' : 'students enrolled'}.
            </p>
            {room.backend === 'cloud' && room.syncState === 'saving' && <p className="mt-1 text-xs font-medium text-neutral-500">Saving to the database…</p>}
            {room.backend === 'cloud' && room.syncState === 'error' && (
              <p className="mt-1 text-xs font-medium text-rose-600">
                Not saved to the database. {room.syncError}{' '}
                <button type="button" onClick={room.retrySync} className="underline">Try again</button>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!room.isReceptionist && filteredStudents.some((s) => s.hasPhone) && (
              <button
                type="button"
                disabled={waBusy}
                onClick={async () => {
                  const targets = filteredStudents.filter((s) => s.hasPhone);
                  if (targets.length > 1 && !confirm(`Send monthly progress report on WhatsApp to ${targets.length} parents?`)) return;
                  setWaBusy(true);
                  const res = await sendWhatsApp({
                    kind: 'monthly_progress',
                    month: todayISO().slice(0, 7),
                    studentIds: targets.map((s) => s.id),
                  });
                  setWaNotice(res.statusText);
                  setWaBusy(false);
                }}
                className="h-9 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 bg-white ring-1 ring-neutral-200 text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-[#005a9c]" />
                {waBusy ? 'Sending…' : `Send progress (${filteredStudents.filter((s) => s.hasPhone).length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => { setShowPdfImport((v) => !v); setShowAddForm(false); }}
              className={`h-9 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                showPdfImport
                  ? 'bg-neutral-200 text-neutral-800'
                  : 'bg-white ring-1 ring-neutral-200 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              <Upload className="w-4 h-4 text-neutral-500" />
              Import PDF
            </button>
            <button
              type="button"
              onClick={() => { setShowAddForm((v) => !v); setShowPdfImport(false); }}
              className="h-9 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              Add student
            </button>
          </div>
        </div>

        {waNotice && (
          <p className="mb-4 flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-3 text-sm text-white" role="status">
            {waNotice}
            <button type="button" onClick={() => setWaNotice('')} className="ml-auto shrink-0 text-white/70" aria-label="Close"><X className="w-4 h-4" /></button>
          </p>
        )}

        {addedBanner && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white px-4 py-3 text-sm text-neutral-800 shadow-card" role="status">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#17653a]" />
            <span className="flex-1 min-w-0">
              Added <strong>{addedBanner.name}</strong>.
            </span>
            {!room.isTeacher && addedBanner.hasPhone && (
              <button
                type="button"
                disabled={waBusy}
                onClick={async () => {
                  setWaBusy(true);
                  const res = await sendWhatsApp({ kind: 'admission_welcome', studentId: addedBanner.id });
                  setWaNotice(res.statusText);
                  setWaBusy(false);
                  setAddedBanner(null);
                }}
                className="h-8 px-3 rounded-lg bg-[#25d366] hover:brightness-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> Send welcome on WhatsApp
              </button>
            )}
            <button type="button" onClick={() => setAddedBanner(null)} className="text-neutral-400 hover:text-neutral-700" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {room.students.length > 0 && (() => {
          const rates = room.students.map((s) => rateOf(s.id).pct).filter((v) => v != null);
          const avg = rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null;
          const low = rates.filter((v) => v < 75).length;
          const noPhone = room.students.filter((s) => !s.hasPhone).length;
          const tiles = [
            ['Enrolled', room.students.length, `${room.classes.length} classes`, 'text-neutral-900'],
            ['Average attendance', avg != null ? `${avg}%` : '—', 'all time', avg != null && avg < 75 ? 'text-neutral-900' : 'text-neutral-900'],
            ['Below 75% attendance', low, low ? 'need attention' : 'none', low ? 'text-neutral-900' : 'text-neutral-900'],
            ['Missing phone number', noPhone, noPhone ? (room.isTeacher ? 'your admin can add these' : 'add for quick calls') : 'all added', noPhone ? 'text-neutral-900' : 'text-neutral-900'],
          ];
          return (
            <div className="mb-5 hidden sm:grid grid-cols-2 lg:grid-cols-4 gap-3">
              {tiles.map(([label, value, hint, tone]) => (
                <div key={label} className="bg-white rounded-3xl shadow-card px-4 py-3.5">
                  <p className="text-xs font-semibold text-neutral-500">{label}</p>
                  <p className={`mt-1 text-2xl font-extrabold tabular-nums ${tone}`}>{value}</p>
                  <p className="text-[11px] text-neutral-400">{hint}</p>
                </div>
              ))}
            </div>
          );
        })()}

        {/* Collapsible Add Student Form */}
        {showAddForm && (
          <section className="mb-5 bg-white rounded-3xl shadow-card p-5 animate-fade-up">
            <div className="flex items-center justify-between mb-4 pb-2 border-b border-neutral-100">
              <h2 className="text-sm font-semibold text-neutral-900">Add a new student</h2>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="h-8 w-8 grid place-items-center rounded-lg text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <StudentForm
              onSave={(student) => {
                const id = room.addStudent(student);
                setShowAddForm(false);
                if (id) {
                  setAddedBanner({
                    id,
                    name: student.name,
                    hasPhone: String(student.phone || '').replace(/\D/g, '').length >= 10,
                  });
                }
              }}
              onCancel={() => setShowAddForm(false)}
              classes={room.classes}
              lockBatches={room.isTeacher}
              ownsBatch={ownsBatch}
            />
          </section>
        )}

        {/* Collapsible PDF Importer */}
        {showPdfImport && (
          <div className="mb-5 animate-fade-up">
            <PdfImport
              onAdd={(students) => students.forEach((student) => room.addStudent({ phone: '', ...student }))}
              batches={room.isTeacher ? batchOptions(room.classes) : null}
              onClose={() => setShowPdfImport(false)}
            />
          </div>
        )}

        {/* Empty State */}
        {room.students.length === 0 && !showAddForm && !showPdfImport && (
          <div className="bg-white rounded-3xl p-10 text-center shadow-card">
            <Users className="w-10 h-10 mx-auto text-neutral-300" />
            <h2 className="mt-3 text-base font-semibold text-neutral-900">No students yet</h2>
            <p className="mt-1 text-sm text-neutral-500 max-w-sm mx-auto">
              Add students to get started.
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="h-10 px-4 rounded-xl bg-[#005a9c] text-white text-sm font-semibold hover:bg-[#1b365d] shadow-sm inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" /> Add first student
              </button>
              <button
                type="button"
                onClick={() => setShowPdfImport(true)}
                className="h-10 px-4 rounded-xl bg-white ring-1 ring-neutral-200 text-neutral-700 text-sm font-medium hover:bg-neutral-50 inline-flex items-center gap-1.5"
              >
                <Upload className="w-4 h-4" /> Upload PDF
              </button>
            </div>
          </div>
        )}

        {/* Students Table Section */}
        {room.students.length > 0 && (
          <div className="space-y-4">
            {/* Filters Bar */}
            <div className="bg-white rounded-3xl shadow-card p-4 space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={room.isTeacher ? 'Search by name, class, batch or subject…' : 'Search by name, class, batch, subject or phone…'}
                  aria-label="Search students"
                  className={`${field} pl-9`}
                />
              </div>

              {groups.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
                  <div className="sm:hidden">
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
                          count: room.students.filter((st) => st.className === item.name).length,
                        })),
                      ]}
                    />
                  </div>
                  <div className="hidden sm:block">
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
                          count: room.students.filter((st) => st.className === item.name).length,
                        })),
                      ]}
                    />
                  </div>
                  <div className="hidden sm:block">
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
                  <div className="hidden sm:block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">3 · Batch</span>
                    <Picker
                      label="Filter by batch"
                      countLabel="students"
                      value={batchFilter}
                      onChange={setBatchFilter}
                      options={[
                        { value: 'all', label: 'All batches', count: countIn(inSubject) },
                        ...inSubject.map((g) => ({
                          value: g.id,
                          // The class is already chosen, so only show it when it is not.
                          label: [classFilter === 'all' && g.className, g.section ? `Batch ${g.section}` : 'Whole class', subjectFilter === 'all' && g.subject].filter(Boolean).join(' · '),
                          count: countIn([g]),
                        })),
                      ]}
                    />
                  </div>
                </div>
              )}
              {filtering && (
                <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                  <span>{filteredStudents.length} {filteredStudents.length === 1 ? 'student' : 'students'} match</span>
                  <button type="button" onClick={() => pickClass('all')} className="font-semibold text-[#005a9c] hover:underline">Clear filters</button>
                </div>
              )}
            </div>

            {/* Table Container */}
            <div className="bg-white rounded-3xl shadow-card overflow-hidden">
              <ul className="md:hidden divide-y divide-neutral-100">
                {paginatedStudents.length === 0 ? (
                  <li className="py-12 text-center text-sm text-neutral-500">No matches.</li>
                ) : paginatedStudents.map((student) => (
                  <li key={student.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="h-9 w-9 shrink-0 rounded-full bg-brand-100 text-brand-700 font-bold grid place-items-center text-xs">
                      {student.name.trim().charAt(0).toUpperCase() || '?'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link to={`/students/${student.id}`} className="block font-semibold text-neutral-900 truncate hover:text-[#005a9c]">{student.name}{student.medium === 'hi' && <MediumTag />}</Link>
                      <p className="text-xs text-neutral-500 truncate">
                        {[student.className, student.phone, student.fee ? formatMoney(student.fee) : null].filter(Boolean).join(' · ') || 'No class yet'}
                      </p>
                    </div>
                    <button type="button" onClick={() => setEditingStudent(student)} className="h-9 w-9 shrink-0 grid place-items-center rounded-lg text-neutral-400 hover:bg-neutral-100" aria-label={`Edit ${student.name}`}>
                      <Pencil className="w-4 h-4" />
                    </button>
                    {!room.isReceptionist && (
                      <button type="button" onClick={() => remove(student)} className="h-9 w-9 shrink-0 grid place-items-center rounded-lg text-neutral-400 hover:bg-neutral-100" aria-label={`Delete ${student.name}`}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-neutral-50/80 border-b border-neutral-200 text-xs font-semibold text-neutral-500 uppercase tracking-wider">
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-3">Class</th>
                      <th className="py-3 px-3">Batches · Subject</th>
                      {!room.isTeacher && <th className="py-3 px-3">Contact</th>}
                      {!room.isTeacher && <th className="py-3 px-3">Total Fee</th>}
                      <th className="py-3 px-3">Attendance</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {paginatedStudents.length === 0 ? (
                      <tr>
                        <td colSpan={room.isTeacher ? 5 : 7} className="py-12 text-center text-sm text-neutral-500">
                          No matches.
                        </td>
                      </tr>
                    ) : (
                      paginatedStudents.map((student) => {
                        const initial = student.name.trim().charAt(0).toUpperCase() || '?';
                        const att = rateOf(student.id);

                        return (
                          <tr key={student.id} className="hover:bg-neutral-50/70 transition-colors">
                            {/* Student Name & Avatar */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <span className="h-9 w-9 shrink-0 rounded-full bg-brand-100 text-brand-700 font-bold grid place-items-center text-xs">
                                  {initial}
                                </span>
                                <Link to={`/students/${student.id}`} className="font-semibold text-neutral-900 hover:text-[#005a9c] hover:underline underline-offset-2">
                                  {student.name}
                                  {student.medium === 'hi' && <MediumTag />}
                                </Link>
                              </div>
                            </td>

                            {/* Class */}
                            <td className="py-3.5 px-3 whitespace-nowrap text-neutral-700 font-medium">
                              {student.className || <span className="text-neutral-400 italic">None</span>}
                            </td>

                            {/* Batch */}
                            <td className="py-3.5 px-3 min-w-44">
                              <StudentBatches student={student} classes={room.classes} />
                            </td>

                            {/* Contact & WhatsApp (not shown to teachers) */}
                            {!room.isTeacher && <td className="py-3.5 px-3 whitespace-nowrap">
                              {student.phone ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-mono text-neutral-700">{student.phone}</span>
                                  <a
                                    href={`https://wa.me/91${student.phone.replace(/[^\d]/g, '').slice(-10)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="h-7 px-2 rounded-lg text-neutral-900 bg-neutral-50 hover:bg-neutral-100 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                                    title={`WhatsApp parent of ${student.name}`}
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    WhatsApp
                                  </a>
                                  <a
                                    href={`tel:${student.phone}`}
                                    className="h-7 w-7 grid place-items-center rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
                                    title={`Call parent of ${student.name}`}
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                  </a>
                                </div>
                              ) : (
                                <span className="text-neutral-400 text-xs italic">No number</span>
                              )}
                            </td>}

                            {/* Total Fee & Due Date (not shown to teachers) */}
                            {!room.isTeacher && (
                              <td className="py-3.5 px-3 whitespace-nowrap">
                                {student.fee ? (
                                  <div>
                                    <span className="font-semibold text-neutral-900">
                                      {formatMoney(student.fee)}
                                    </span>
                                    {student.feeDate && (
                                      <span className="block text-[11px] text-neutral-400">
                                        Due {formatDate(student.feeDate)}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-neutral-400 text-xs">Not set</span>
                                )}
                              </td>
                            )}

                            {/* Attendance Rate */}
                            <td className="py-3.5 px-3 whitespace-nowrap">
                              {att.pct !== null ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                                      att.pct >= 75
                                        ? 'bg-neutral-50 text-neutral-900 border border-neutral-100'
                                        : att.pct >= 50
                                        ? 'bg-neutral-50 text-neutral-900 border border-neutral-100'
                                        : 'bg-neutral-50 text-neutral-900 border border-neutral-100'
                                    }`}
                                  >
                                    {att.pct}%
                                  </span>
                                  <span className="text-[11px] text-neutral-400">
                                    ({att.here}/{att.total}d)
                                  </span>
                                </div>
                              ) : (
                                <span className="text-neutral-400 text-xs italic">No record</span>
                              )}
                            </td>

                            {/* Actions */}
                            <td className="py-3.5 px-4 whitespace-nowrap text-right">
                              <div className="flex items-center justify-end gap-1">
                                <Link
                                  to={`/students/${student.id}`}
                                  className="h-8 px-2.5 rounded-lg text-xs font-semibold text-[#005a9c] hover:bg-[#eef7fc] inline-flex items-center transition-colors"
                                  title={`View ${student.name}`}
                                >
                                  View
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => setEditingStudent(student)}
                                  className="h-8 w-8 grid place-items-center rounded-lg text-neutral-400 hover:text-brand-700 hover:bg-brand-50 transition-colors"
                                  title={`Edit ${student.name}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {!room.isReceptionist && <button
                                  type="button"
                                  onClick={() => remove(student)}
                                  className="h-8 w-8 grid place-items-center rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-50 transition-colors"
                                  title={`Delete ${student.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              {totalFiltered > 0 && (
                <div className="px-4 py-3 bg-neutral-50/70 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-600">
                  <div className="flex items-center gap-2">
                    <span>Rows per page:</span>
                    <select
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="h-8 px-2 rounded-lg ring-1 ring-neutral-200 bg-white font-medium text-neutral-700 focus:outline-none"
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                    </select>
                    <span className="text-neutral-400">|</span>
                    <span>
                      Showing <strong className="text-neutral-900">{startIndex + 1}</strong> to{' '}
                      <strong className="text-neutral-900">{endIndex}</strong> of{' '}
                      <strong className="text-neutral-900">{totalFiltered}</strong> students
                    </span>
                  </div>

                  {/* Page Navigation */}
                  <div className="flex items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="h-8 px-2.5 rounded-lg ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1 font-medium transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" /> Previous
                    </button>

                    <div className="flex items-center gap-1 px-1">
                      {Array.from({ length: totalPages }).map((_, i) => {
                        const pageNum = i + 1;
                        // Show first, last, and current +- 1 pages if totalPages is large
                        if (
                          totalPages > 6 &&
                          pageNum !== 1 &&
                          pageNum !== totalPages &&
                          Math.abs(pageNum - safePage) > 1
                        ) {
                          if (pageNum === 2 || pageNum === totalPages - 1) {
                            return <span key={pageNum} className="text-neutral-400 px-0.5">…</span>;
                          }
                          return null;
                        }

                        return (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setCurrentPage(pageNum)}
                            className={`h-8 w-8 rounded-lg text-xs font-semibold transition-colors ${
                              safePage === pageNum
                                ? 'bg-[#ededed] text-neutral-900'
                                : 'bg-white ring-1 ring-neutral-200 text-neutral-700 hover:bg-neutral-100'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="h-8 px-2.5 rounded-lg ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1 font-medium transition-colors"
                    >
                      Next <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Edit Student Modal */}
        {editingStudent && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-900/40 backdrop-blur-sm animate-fade-up">
            <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4 pb-2 border-b border-neutral-100">
                <h3 className="text-base font-semibold text-neutral-900">Edit Student Details</h3>
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="h-8 w-8 grid place-items-center rounded-lg text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <StudentForm
                initial={editingStudent}
                classes={room.classes}
                lockBatches={room.isTeacher}
                ownsBatch={ownsBatch}
                onSave={(patch) => {
                  room.updateStudent(editingStudent.id, patch);
                  setEditingStudent(null);
                }}
                onCancel={() => setEditingStudent(null)}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
