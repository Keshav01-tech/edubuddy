import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Camera, Check, CheckCircle2, ChevronLeft, ChevronRight, ImageOff, ListChecks, Loader2,
  Minus, Plus, RotateCcw, Search, Sparkles, Trash2, X, ZoomIn,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { useClassroom, formatDate } from '../services/classroom';
import { evalApi, pagePhoto, pageImage, rememberPage, forgetPage, startingMarks, STATUS } from '../services/evaluate';

const area = 'w-full px-3 py-2 text-sm bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c] placeholder:text-neutral-400';
const half = (n) => Math.round(Number(n) * 2) / 2;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

/* ───────── photos ───────── */

function PageImage({ pageId, className = '', onClick }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc('');
    setFailed(false);
    pageImage(pageId).then((s) => { if (alive) setSrc(s); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [pageId]);
  if (failed) return <div className={`grid place-items-center bg-neutral-100 text-neutral-400 ${className}`}><ImageOff className="w-5 h-5" /></div>;
  if (!src) return <div className={`grid place-items-center bg-neutral-100 ${className}`}><Loader2 className="w-4 h-4 animate-spin text-neutral-400" /></div>;
  return <img src={src} alt="Answer sheet page" onClick={onClick} className={`object-contain bg-white ${onClick ? 'cursor-zoom-in' : ''} ${className}`} />;
}

function Zoom({ pages, start, onClose }) {
  const [i, setI] = useState(start);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setI((n) => Math.min(pages.length - 1, n + 1));
      if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [pages.length, onClose]);
  return (
    <div className="fixed inset-0 z-[60] bg-neutral-950/90 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between p-3 text-white" onClick={(e) => e.stopPropagation()}>
        <span className="text-sm">Page {i + 1} of {pages.length}</span>
        <button type="button" onClick={onClose} className="h-10 w-10 grid place-items-center rounded-xl hover:bg-white/10" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 overflow-auto px-2 pb-4" onClick={(e) => e.stopPropagation()}>
        <PageImage pageId={pages[i]} className="mx-auto w-full max-w-4xl min-h-[60vh]" />
      </div>
      {pages.length > 1 && (
        <div className="flex justify-center gap-3 pb-4" onClick={(e) => e.stopPropagation()}>
          <button type="button" disabled={i === 0} onClick={() => setI(i - 1)} className="h-10 px-4 rounded-xl bg-white/10 text-white disabled:opacity-30"><ChevronLeft className="w-5 h-5" /></button>
          <button type="button" disabled={i === pages.length - 1} onClick={() => setI(i + 1)} className="h-10 px-4 rounded-xl bg-white/10 text-white disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
        </div>
      )}
    </div>
  );
}

/* ───────── marking scheme ───────── */

function SchemeEditor({ evaluation, locked, onSaved, onClose }) {
  const [questions, setQuestions] = useState(() => evaluation.questions.map((q) => ({ ...q, rubric: (q.rubric || []).map((p) => ({ ...p })) })));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const setQ = (no, patch) => setQuestions((list) => list.map((q) => (q.no === no ? { ...q, ...patch } : q)));
  const setPoint = (no, i, patch) => setQuestions((list) => list.map((q) => (q.no !== no ? q : { ...q, rubric: q.rubric.map((p, j) => (j === i ? { ...p, ...patch } : p)) })));

  const save = async () => {
    setBusy('save');
    setError('');
    try {
      const { evaluation: ev } = await evalApi('save', {
        id: evaluation.id,
        questions: questions.map((q) => ({ ...q, maxMarks: Number(q.maxMarks), rubric: q.rubric.map((p) => ({ point: p.point, marks: Number(p.marks) })) })),
      });
      onSaved(ev);
    } catch (err) { setError(err.message); }
    setBusy('');
  };
  const regenerate = async () => {
    setBusy('ai');
    setError('');
    try {
      const { evaluation: ev } = await evalApi('rubric', { id: evaluation.id });
      setQuestions(ev.questions);
      onSaved(ev, true);
    } catch (err) { setError(err.message); }
    setBusy('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-neutral-900/40 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-3xl max-h-[94dvh] flex flex-col bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 p-5 pb-3 border-b border-neutral-100">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900">Marking scheme</h2>
            <p className="text-xs text-neutral-500">The AI checks every sheet against these points. Edit them once; every student is marked the same way.</p>
          </div>
          <button type="button" onClick={onClose} className="h-9 w-9 grid place-items-center rounded-xl text-neutral-400 hover:bg-neutral-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {questions.map((q) => {
            const sum = half(q.rubric.reduce((s, p) => s + (Number(p.marks) || 0), 0));
            return (
              <div key={q.no} className="rounded-2xl ring-1 ring-neutral-200 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-sm font-bold">Q{q.no}</span>
                  <span className="text-xs text-neutral-500 uppercase">{q.type === 'mcq' ? 'MCQ' : `${q.type} answer`}</span>
                  <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-neutral-600">
                    Marks
                    <input type="number" min="0.5" step="0.5" value={q.maxMarks} disabled={locked} onChange={(e) => setQ(q.no, { maxMarks: e.target.value })} className="h-8 w-16 px-2 rounded-lg ring-1 ring-neutral-200 text-sm" />
                  </label>
                </div>
                <p className="text-sm text-neutral-800 whitespace-pre-wrap">{q.text}</p>
                {q.type === 'mcq' ? (
                  <ul className="mt-2 text-sm space-y-0.5">
                    {q.options.map((o, i) => (
                      <li key={i} className={o === q.answer ? 'font-semibold text-[#005a9c]' : 'text-neutral-600'}>{LETTERS[i]}) {o}{o === q.answer && ' ✓'}</li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <label className="block mt-3">
                      <span className="block text-xs font-semibold text-neutral-500 mb-1">Model answer</span>
                      <textarea rows={2} value={q.answer} onChange={(e) => setQ(q.no, { answer: e.target.value })} className={area} />
                    </label>
                    <p className="mt-3 mb-1 text-xs font-semibold text-neutral-500">Marking points</p>
                    <div className="space-y-1.5">
                      {q.rubric.map((p, i) => (
                        <div key={i} className="flex gap-2">
                          <input value={p.point} onChange={(e) => setPoint(q.no, i, { point: e.target.value })} className="flex-1 h-9 px-3 rounded-lg ring-1 ring-neutral-200 text-sm" />
                          <input type="number" min="0.5" step="0.5" value={p.marks} onChange={(e) => setPoint(q.no, i, { marks: e.target.value })} className="w-16 h-9 px-2 rounded-lg ring-1 ring-neutral-200 text-sm" aria-label="Marks for this point" />
                          <button type="button" onClick={() => setQ(q.no, { rubric: q.rubric.filter((_, j) => j !== i) })} className="h-9 w-9 grid place-items-center rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Remove point"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <button type="button" onClick={() => setQ(q.no, { rubric: [...q.rubric, { point: '', marks: 1 }] })} className="text-xs font-semibold text-[#005a9c]">+ Add point</button>
                      <span className={`text-xs ${sum === Number(q.maxMarks) ? 'text-neutral-500' : 'text-amber-700 font-semibold'}`}>Points add up to {sum} of {q.maxMarks}</span>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <div className="p-4 border-t border-neutral-100 flex flex-wrap items-center gap-2">
          {error && <p className="w-full rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}
          <button type="button" onClick={regenerate} disabled={!!busy} className="h-10 px-3 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            {busy === 'ai' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Write again with AI
          </button>
          <button type="button" onClick={save} disabled={!!busy} className="ml-auto h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save scheme
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────── review ───────── */

function MarksInput({ value, max, onChange }) {
  const n = value === '' ? '' : Number(value);
  const set = (v) => onChange(v === '' ? '' : Math.min(max, Math.max(0, half(v))));
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={() => set((Number(n) || 0) - 0.5)} className="h-9 w-9 grid place-items-center rounded-lg ring-1 ring-neutral-200 hover:bg-neutral-50" aria-label="Half mark less"><Minus className="w-4 h-4" /></button>
      <input type="number" inputMode="decimal" min="0" max={max} step="0.5" value={n} onChange={(e) => set(e.target.value === '' ? '' : e.target.value)}
        className="h-9 w-16 text-center rounded-lg ring-1 ring-neutral-200 text-base font-semibold tabular-nums" aria-label="Marks" />
      <button type="button" onClick={() => set((Number(n) || 0) + 0.5)} className="h-9 w-9 grid place-items-center rounded-lg ring-1 ring-neutral-200 hover:bg-neutral-50" aria-label="Half mark more"><Plus className="w-4 h-4" /></button>
      <span className="text-sm text-neutral-500 tabular-nums">/ {max}</span>
    </div>
  );
}

function QuestionCard({ q, ai, value, onChange, locked }) {
  const changed = ai && value.marks !== '' && Number(value.marks) !== ai.marks;
  return (
    <div className={`rounded-2xl bg-white ring-1 p-4 ${ai?.needsReview && !locked ? 'ring-amber-300' : 'ring-neutral-200'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-neutral-500">Q{q.no} · {q.type === 'mcq' ? 'MCQ' : `${q.type} answer`} · {q.maxMarks} {q.maxMarks === 1 ? 'mark' : 'marks'}</p>
          <p className="mt-0.5 text-sm text-neutral-900 line-clamp-3">{q.text}</p>
        </div>
        {locked ? (
          <span className="text-lg font-semibold tabular-nums">{value.marks}<span className="text-sm text-neutral-400"> / {q.maxMarks}</span></span>
        ) : (
          <div className="text-right">
            <MarksInput value={value.marks} max={q.maxMarks} onChange={(marks) => onChange({ ...value, marks })} />
            {ai && <p className={`mt-1 text-[11px] ${changed ? 'text-amber-700 font-semibold' : 'text-neutral-400'}`}>AI suggested {ai.marks}</p>}
          </div>
        )}
      </div>

      {ai?.needsReview && !locked && (
        <p className="mt-2 rounded-lg bg-amber-50 text-amber-800 text-xs px-2.5 py-1.5 flex gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> Please check: {ai.reviewReason || 'the AI is not sure about this answer.'}
        </p>
      )}

      {ai && (
        <div className="mt-3 space-y-2 text-sm">
          {ai.answerRead && (
            <details className="group">
              <summary className="cursor-pointer text-xs font-semibold text-neutral-500 select-none">What the student wrote{q.type === 'mcq' && ai.chosen ? `: option ${ai.chosen}` : ''}</summary>
              <p className="mt-1 rounded-lg bg-neutral-50 px-3 py-2 text-neutral-700 whitespace-pre-wrap">{ai.answerRead}</p>
            </details>
          )}
          {ai.covered.length > 0 && (
            <ul className="space-y-0.5">{ai.covered.map((p) => <li key={p} className="flex gap-1.5 text-neutral-700"><Check className="w-4 h-4 text-[#005a9c] shrink-0 mt-0.5" />{p}</li>)}</ul>
          )}
          {ai.missing.length > 0 && (
            <ul className="space-y-0.5">{ai.missing.map((p) => <li key={p} className="flex gap-1.5 text-rose-700"><X className="w-4 h-4 shrink-0 mt-0.5" />Missing: {p}</li>)}</ul>
          )}
          {ai.mistakes.length > 0 && (
            <ul className="space-y-0.5">{ai.mistakes.map((p) => <li key={p} className="flex gap-1.5 text-amber-800"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{p}</li>)}</ul>
          )}
        </div>
      )}

      {locked ? (
        value.feedback && <p className="mt-3 text-sm text-neutral-600 italic">“{value.feedback}”</p>
      ) : (
        <textarea rows={2} value={value.feedback} onChange={(e) => onChange({ ...value, feedback: e.target.value })} placeholder="Feedback for the student (optional)" className={`${area} mt-3`} />
      )}
    </div>
  );
}

function Review({ evaluation, student, sheet, onSheet, onNext, reload }) {
  const [marks, setMarks] = useState(() => startingMarks(evaluation, sheet));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(null);
  const locked = sheet?.status === 'approved';
  const ai = new Map((sheet?.ai?.questions || []).map((q) => [q.no, q]));
  const total = half(marks.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0));
  const blanks = marks.questions.filter((q) => q.marks === '').length;
  const pages = sheet?.pages || [];
  // Questions the AI flagged come first, then the rest in order.
  const order = [...evaluation.questions].sort((a, b) => (locked ? 0 : (ai.get(b.no)?.needsReview ? 1 : 0) - (ai.get(a.no)?.needsReview ? 1 : 0)) || a.no - b.no);

  const send = async (op) => {
    setBusy(op);
    setError('');
    try {
      const { sheet: next } = await evalApi(op, { evaluationId: evaluation.id, studentId: student.id, final: marks });
      onSheet(next);
      if (op === 'sheet.approve') { reload?.(); onNext(); }
    } catch (err) { setError(err.message); }
    setBusy('');
  };
  const reopen = async () => {
    setBusy('reopen');
    try { const { sheet: next } = await evalApi('sheet.reopen', { evaluationId: evaluation.id, studentId: student.id }); onSheet(next); } catch (err) { setError(err.message); }
    setBusy('');
  };

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-5 items-start">
      {/* Pages */}
      <div className="xl:sticky xl:top-20 space-y-2">
        {pages.length ? pages.map((id, i) => (
          <div key={id} className="relative rounded-2xl overflow-hidden ring-1 ring-neutral-200 bg-white">
            <PageImage pageId={id} className="w-full max-h-[75vh]" onClick={() => setZoom(i)} />
            <span className="absolute top-2 left-2 h-6 px-2 rounded-full bg-neutral-900/70 text-white text-[11px] font-semibold grid place-items-center">Page {i + 1}</span>
            <button type="button" onClick={() => setZoom(i)} className="absolute top-2 right-2 h-8 w-8 rounded-lg bg-white/90 grid place-items-center" aria-label="Zoom"><ZoomIn className="w-4 h-4" /></button>
          </div>
        )) : (
          <div className="rounded-2xl ring-1 ring-neutral-200 bg-white p-6 text-center text-sm text-neutral-500">
            {sheet?.photosDeleted ? 'Photos were deleted after approval.' : 'No photos — marks entered by hand.'}
          </div>
        )}
      </div>

      {/* Marks */}
      <div className="space-y-3">
        {sheet?.ai?.nameMismatch && !locked && (
          <p className="rounded-xl bg-amber-50 text-amber-800 text-sm px-3 py-2 flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> The name on the sheet looks like “{sheet.ai.nameOnSheet}”, not {student.name}. Check that these are the right pages.
          </p>
        )}
        {sheet?.stale && !locked && (
          <p className="rounded-xl bg-amber-50 text-amber-800 text-sm px-3 py-2">Pages changed after the AI check. Check again for an updated suggestion.</p>
        )}
        {!locked && sheet?.ai?.reviewCount > 0 && (
          <p className="text-xs text-neutral-500">{sheet.ai.reviewCount} answer{sheet.ai.reviewCount === 1 ? '' : 's'} flagged for you to look at — shown first.</p>
        )}
        {order.map((q) => (
          <QuestionCard key={q.no} q={q} ai={ai.get(q.no)} locked={locked}
            value={marks.questions.find((m) => m.no === q.no)}
            onChange={(v) => setMarks((m) => ({ ...m, questions: m.questions.map((x) => (x.no === q.no ? v : x)) }))} />
        ))}

        <div className="rounded-2xl bg-white ring-1 ring-neutral-200 p-4 space-y-2">
          <p className="text-sm font-semibold text-neutral-900">Overall feedback</p>
          {sheet?.ai && (sheet.ai.strengths.length > 0 || sheet.ai.improve.length > 0) && (
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              {sheet.ai.strengths.length > 0 && <div><p className="text-xs font-semibold text-neutral-500 mb-1">Did well</p><ul className="list-disc pl-5 space-y-0.5 text-neutral-700">{sheet.ai.strengths.map((s) => <li key={s}>{s}</li>)}</ul></div>}
              {sheet.ai.improve.length > 0 && <div><p className="text-xs font-semibold text-neutral-500 mb-1">To improve</p><ul className="list-disc pl-5 space-y-0.5 text-neutral-700">{sheet.ai.improve.map((s) => <li key={s}>{s}</li>)}</ul></div>}
            </div>
          )}
          {locked ? (marks.overall && <p className="text-sm text-neutral-700">{marks.overall}</p>) : (
            <textarea rows={3} value={marks.overall} onChange={(e) => setMarks((m) => ({ ...m, overall: e.target.value }))} placeholder="A short note for the student" className={area} />
          )}
        </div>

        {error && <p className="rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}

        <div className="sticky bottom-0 z-10 -mx-1 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 bg-gradient-to-t from-[#f4f4f5] via-[#f4f4f5] to-transparent">
          <div className="rounded-2xl bg-white shadow-card ring-1 ring-neutral-200 p-3 flex flex-wrap items-center gap-3">
            <div className="mr-auto">
              <p className="text-xl font-semibold tabular-nums text-neutral-900">{total} <span className="text-sm font-normal text-neutral-500">/ {evaluation.totalMarks}</span></p>
              <p className="text-[11px] text-neutral-500">
                {locked ? `Approved${sheet.approvedByName ? ` by ${sheet.approvedByName}` : ''}${sheet.approvedAt ? ` · ${formatDate(sheet.approvedAt.slice(0, 10))}` : ''}`
                  : sheet?.ai ? `AI suggested ${sheet.ai.total}` : 'Entered by hand'}
                {!locked && blanks > 0 && ` · ${blanks} without marks`}
              </p>
            </div>
            {locked ? (
              <button type="button" onClick={reopen} disabled={!!busy} className="h-10 px-4 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold inline-flex items-center gap-1.5">
                {busy === 'reopen' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />} Reopen
              </button>
            ) : (
              <>
                <button type="button" onClick={() => send('sheet.save')} disabled={!!busy || blanks > 0} className="h-10 px-4 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold disabled:opacity-50">
                  {busy === 'sheet.save' ? 'Saving…' : 'Save draft'}
                </button>
                <button type="button" onClick={() => send('sheet.approve')} disabled={!!busy || blanks > 0}
                  className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                  {busy === 'sheet.approve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Approve {total} & next
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {zoom != null && <Zoom pages={pages} start={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

/* ───────── page ───────── */

export default function EvaluateWork() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const room = useClassroom();
  const [evaluation, setEvaluation] = useState(null);
  const [students, setStudents] = useState([]);
  const [sheets, setSheets] = useState({});
  const [selected, setSelected] = useState('');
  const [checking, setChecking] = useState({});
  const [uploading, setUploading] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [scheme, setScheme] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [manual, setManual] = useState({});
  const [query, setQuery] = useState('');
  const [batchRun, setBatchRun] = useState(false);
  const fileRef = useRef(null);
  const autoScheme = useRef(false);

  const setSheet = useCallback((studentId, sheet) => setSheets((all) => ({ ...all, [studentId]: sheet })), []);
  const setErr = (studentId, msg) => setErrors((all) => ({ ...all, [studentId]: msg }));

  useEffect(() => {
    evalApi('get', { id }).then((r) => {
      setEvaluation(r.evaluation);
      setStudents(r.students);
      setSheets(Object.fromEntries(r.sheets.map((s) => [s.studentId, s])));
      setSelected((cur) => cur || r.students[0]?.id || '');
    }).catch((err) => setError(err.message));
  }, [id]);

  // A new evaluation gets its marking scheme from the AI right away.
  useEffect(() => {
    if (!evaluation || evaluation.rubricReady || autoScheme.current) return;
    autoScheme.current = true;
    setPreparing(true);
    evalApi('rubric', { id: evaluation.id })
      .then((r) => { setEvaluation(r.evaluation); setScheme(true); })
      .catch((err) => setError(`The marking scheme could not be prepared: ${err.message}`))
      .finally(() => setPreparing(false));
  }, [evaluation]);

  const statusOf = (sid) => (checking[sid] ? 'checking' : sheets[sid]?.status || 'none');
  const counts = useMemo(() => {
    const c = { none: 0, uploaded: 0, review: 0, approved: 0 };
    students.forEach((s) => { const st = sheets[s.id]?.status || 'none'; c[st === 'empty' ? 'none' : st] = (c[st === 'empty' ? 'none' : st] || 0) + 1; });
    return c;
  }, [students, sheets]);
  const ready = students.filter((s) => sheets[s.id]?.status === 'uploaded' && sheets[s.id]?.pages?.length && !checking[s.id]);
  const approvedMarks = students.map((s) => sheets[s.id]).filter((sh) => sh?.status === 'approved').map((sh) => sh.final?.total || 0);
  const avg = approvedMarks.length ? half(approvedMarks.reduce((a, b) => a + b, 0) / approvedMarks.length) : null;

  const student = students.find((s) => s.id === selected);
  const sheet = sheets[selected];

  const nextStudent = () => {
    const i = students.findIndex((s) => s.id === selected);
    const after = [...students.slice(i + 1), ...students.slice(0, i)];
    const next = after.find((s) => sheets[s.id]?.status === 'review') || after.find((s) => (sheets[s.id]?.status || 'none') !== 'approved');
    if (next) { setSelected(next.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };

  const check = async (sid) => {
    setChecking((c) => ({ ...c, [sid]: true }));
    setErr(sid, '');
    try {
      const { sheet: next } = await evalApi('sheet.check', { evaluationId: id, studentId: sid });
      setSheet(sid, next);
    } catch (err) { setErr(sid, err.message); }
    setChecking((c) => { const { [sid]: _gone, ...rest } = c; return rest; });
  };

  const checkAll = async () => {
    setBatchRun(true);
    const queue = [...ready.map((s) => s.id)];
    const worker = async () => { while (queue.length) await check(queue.shift()); };
    await Promise.all([worker(), worker()]);
    setBatchRun(false);
  };

  const addPages = async (files) => {
    const sid = selected;
    setErr(sid, '');
    for (const file of files) {
      setUploading(sid);
      try {
        const image = await pagePhoto(file);
        const { pageId } = await evalApi('page.add', { evaluationId: id, studentId: sid, image });
        rememberPage(pageId, image);
        setSheets((all) => {
          const cur = all[sid] || { studentId: sid, pages: [], ai: null, final: null };
          return { ...all, [sid]: { ...cur, pages: [...(cur.pages || []), pageId], status: 'uploaded', stale: !!cur.ai } };
        });
      } catch (err) { setErr(sid, err.message); break; }
    }
    setUploading('');
  };

  const removePage = async (pageId) => {
    const sid = selected;
    try {
      await evalApi('page.delete', { evaluationId: id, studentId: sid, pageId });
      forgetPage(pageId);
      setSheets((all) => {
        const cur = all[sid];
        const pages = cur.pages.filter((p) => p !== pageId);
        return { ...all, [sid]: { ...cur, pages, status: pages.length ? 'uploaded' : 'empty', stale: !!cur.ai } };
      });
    } catch (err) { setErr(sid, err.message); }
  };

  const purge = async () => {
    if (!confirm('Delete the photos of all approved answer sheets? The approved marks stay.')) return;
    try {
      const { deleted } = await evalApi('pages.purge', { evaluationId: id });
      setSheets((all) => Object.fromEntries(Object.entries(all).map(([k, s]) => [k, s.status === 'approved' ? { ...s, pages: [], photosDeleted: true } : s])));
      alert(`${deleted} photo${deleted === 1 ? '' : 's'} deleted.`);
    } catch (err) { setError(err.message); }
  };

  const remove = async () => {
    if (!confirm('Delete this evaluation with all its photos? Marks already approved stay in Test marks.')) return;
    try { await evalApi('delete', { id }); navigate('/evaluate'); } catch (err) { setError(err.message); }
  };

  if (error && !evaluation) {
    return (
      <div className="min-h-dvh app-canvas">
        <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
        <main className="max-w-xl mx-auto px-4 pt-10 text-center">
          <p className="rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-3">{error}</p>
          <Link to="/evaluate" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-[#005a9c]"><ArrowLeft className="w-4 h-4" /> All evaluations</Link>
        </main>
      </div>
    );
  }
  if (!evaluation) return <div className="min-h-dvh grid place-items-center app-canvas"><Loader2 className="w-6 h-6 animate-spin text-neutral-400" /></div>;

  const shown = students.filter((s) => !query.trim() || s.name.toLowerCase().includes(query.trim().toLowerCase()));
  const pages = sheet?.pages || [];
  const canUpload = sheet?.status !== 'approved';

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav title={evaluation.title} subtitle="Check answer sheets" onSignOut={async () => { await signOut(); navigate('/login'); }} />
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-14">
        <Link to="/evaluate" className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-neutral-900"><ArrowLeft className="w-4 h-4" /> All evaluations</Link>

        <section className="mt-3 bg-white rounded-3xl shadow-card p-5 flex flex-wrap items-center gap-4">
          <div className="min-w-0 mr-auto">
            <p className="text-xs font-semibold text-neutral-500">{[evaluation.className, evaluation.section, evaluation.subject].filter(Boolean).join(' · ')} · {formatDate(evaluation.date)}</p>
            <h1 className="text-xl font-semibold text-neutral-900">{evaluation.title}</h1>
            <p className="text-sm text-neutral-500">
              {evaluation.questions.length} questions · {evaluation.totalMarks} marks · {counts.approved}/{students.length} approved
              {avg != null && ` · class average ${avg}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setScheme(true)} disabled={preparing} className="h-10 px-3 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
              {preparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListChecks className="w-4 h-4" />} {preparing ? 'Preparing scheme…' : 'Marking scheme'}
            </button>
            {ready.length > 0 && (
              <button type="button" onClick={checkAll} disabled={batchRun || !evaluation.rubricReady} className="h-10 px-3 rounded-xl bg-[#005a9c] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
                {batchRun ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Check all uploaded ({ready.length})
              </button>
            )}
            {counts.approved > 0 && <Link to="/marks" className="h-10 px-3 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold inline-flex items-center">See in Test marks</Link>}
            {counts.approved > 0 && <button type="button" onClick={purge} className="h-10 px-3 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold text-neutral-600">Delete approved photos</button>}
            <button type="button" onClick={remove} className="h-10 w-10 grid place-items-center rounded-xl ring-1 ring-neutral-200 text-neutral-400 hover:text-rose-600" aria-label="Delete evaluation"><Trash2 className="w-4 h-4" /></button>
          </div>
        </section>
        {error && <p className="mt-3 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}

        <div className="mt-5 grid lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
          {/* Students */}
          <aside className="bg-white rounded-3xl shadow-card p-3 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] flex flex-col">
            <label className="relative block mb-2">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`${students.length} students`} className="w-full h-9 pl-9 pr-3 rounded-xl ring-1 ring-neutral-200 text-sm" />
            </label>
            <ul className="overflow-y-auto max-h-60 lg:max-h-none space-y-0.5">
              {shown.map((s) => {
                const st = statusOf(s.id);
                const sh = sheets[s.id];
                return (
                  <li key={s.id}>
                    <button type="button" onClick={() => setSelected(s.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl flex items-center gap-2 ${selected === s.id ? 'bg-[#eef7fc]' : 'hover:bg-neutral-50'}`}>
                      <span className="flex-1 min-w-0 text-sm font-medium text-neutral-900 truncate">{s.name}</span>
                      {st === 'approved' ? (
                        <span className="text-xs font-semibold tabular-nums text-[#1b365d]">{sh.final?.total}</span>
                      ) : (
                        <span className={`shrink-0 h-5 px-1.5 rounded-full text-[10px] font-bold grid place-items-center ${STATUS[st]?.tone}`}>
                          {st === 'checking' ? <Loader2 className="w-3 h-3 animate-spin" /> : st === 'review' && sh?.ai?.reviewCount ? `Review · ${sh.ai.reviewCount} flagged` : STATUS[st]?.label}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
              {!students.length && <li className="px-3 py-4 text-xs text-neutral-500">No students in this batch.</li>}
            </ul>
          </aside>

          {/* Selected student */}
          {student && (
            <section className="min-w-0 space-y-4">
              <div className="bg-white rounded-3xl shadow-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="mr-auto">
                    <h2 className="text-lg font-semibold text-neutral-900">{student.name}</h2>
                    <p className="text-xs text-neutral-500">{STATUS[statusOf(student.id)]?.label}{pages.length ? ` · ${pages.length} page${pages.length === 1 ? '' : 's'}` : ''}</p>
                  </div>
                  {canUpload && (
                    <>
                      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden"
                        onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) addPages(files); }} />
                      <button type="button" onClick={() => fileRef.current?.click()} disabled={!!uploading || pages.length >= 8}
                        className="h-10 px-3 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                        {uploading === student.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />} {pages.length ? 'Add pages' : 'Photograph answer sheet'}
                      </button>
                      {pages.length > 0 && (
                        <button type="button" onClick={() => check(student.id)} disabled={!!checking[student.id] || !!uploading || !evaluation.rubricReady}
                          className="h-10 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
                          {checking[student.id] ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                          {checking[student.id] ? 'Checking… (up to a minute)' : sheet?.ai ? 'Check again' : 'Check with AI'}
                        </button>
                      )}
                    </>
                  )}
                </div>

                {canUpload && pages.length > 0 && (
                  <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                    {pages.map((p, i) => (
                      <div key={p} className="relative shrink-0">
                        <PageImage pageId={p} className="h-28 w-20 rounded-lg ring-1 ring-neutral-200" />
                        <span className="absolute bottom-1 left-1 text-[10px] font-bold bg-white/90 rounded px-1">{i + 1}</span>
                        <button type="button" onClick={() => removePage(p)} className="absolute -top-1.5 -right-1.5 h-6 w-6 rounded-full bg-white shadow ring-1 ring-neutral-200 grid place-items-center text-neutral-500 hover:text-rose-600" aria-label={`Remove page ${i + 1}`}>
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {canUpload && !pages.length && !sheet?.final && (
                  <p className="mt-3 text-sm text-neutral-500">
                    Take a clear photo of each page, in order, in good light. Up to 8 pages.
                    {' '}<button type="button" onClick={() => setManual((m) => ({ ...m, [student.id]: true }))} className="font-semibold text-[#005a9c]">Or enter marks by hand</button>
                  </p>
                )}
                {errors[student.id] && <p className="mt-3 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{errors[student.id]}</p>}
              </div>

              {(sheet?.ai || sheet?.final || manual[student.id]) ? (
                <Review key={`${student.id}|${sheet?.checkedAt || ''}|${sheet?.status || ''}`} evaluation={evaluation} student={student} sheet={sheet}
                  onSheet={(next) => setSheet(student.id, next)} onNext={nextStudent} reload={room.reload} />
              ) : checking[student.id] ? (
                <div className="bg-white rounded-3xl shadow-card p-10 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#005a9c] mx-auto" />
                  <p className="mt-3 text-sm text-neutral-600">Reading the handwriting and checking each answer against the marking scheme…</p>
                </div>
              ) : null}
            </section>
          )}
        </div>
      </main>
      {scheme && (
        <SchemeEditor evaluation={evaluation} locked={counts.approved > 0}
          onSaved={(ev, keepOpen) => { setEvaluation(ev); if (!keepOpen) setScheme(false); }} onClose={() => setScheme(false)} />
      )}
    </div>
  );
}
