import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardCheck, FileText, Loader2, Plus, Sparkles, Trash2, X, PencilLine } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { PageHeader, Picker, EmptyState } from '../components/ui';
import { useClassroom, todayISO, formatDate } from '../services/classroom';
import { batchOptions } from '../services/teachers';
import { callDb } from '../services/cloud';
import { evalApi } from '../services/evaluate';

const field = 'w-full h-11 px-3 text-sm bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c] placeholder:text-neutral-400';
const area = 'w-full px-3 py-2 text-sm bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c] placeholder:text-neutral-400';
const blankQuestion = () => ({ key: Math.random().toString(36).slice(2), type: 'short', maxMarks: 3, text: '', answer: '', optionsText: '' });

function paperLabel(p) {
  return [p.subject_name, p.chapter_name].filter(Boolean).join(' – ') || 'Test paper';
}

function NewEvaluation({ onClose }) {
  const navigate = useNavigate();
  const room = useClassroom();
  const batches = batchOptions(room.classes);
  const [batch, setBatch] = useState(batches[0]?.value || '');
  const [source, setSource] = useState('paper');
  const [papers, setPapers] = useState(null);
  const [paperId, setPaperId] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayISO());
  const [questions, setQuestions] = useState([blankQuestion()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    callDb('papers.list')
      .then((r) => setPapers((r.papers || []).filter((p) => Array.isArray(p.questions) && p.questions.length)))
      .catch(() => setPapers([]));
  }, []);
  useEffect(() => { if (papers && !papers.length) setSource('manual'); }, [papers]);

  const [className, section = ''] = batch.split('||');
  const subject = room.classes.find((c) => c.name === className)?.timings?.[section]?.subject || '';
  const paper = papers?.find((p) => p.id === paperId);
  const manualTotal = questions.reduce((s, q) => s + (Number(q.maxMarks) || 0), 0);
  const setQ = (key, patch) => setQuestions((list) => list.map((q) => (q.key === key ? { ...q, ...patch } : q)));

  const create = async () => {
    setError('');
    if (!batch) { setError('Choose a batch.'); return; }
    if (source === 'paper' && !paperId) { setError('Choose a test paper.'); return; }
    setBusy(true);
    try {
      const payload = { className, section, title: title.trim(), subject, date };
      if (source === 'paper') payload.paperId = paperId;
      else {
        payload.questions = questions.map((q) => ({
          type: q.type, maxMarks: Number(q.maxMarks), text: q.text,
          options: q.type === 'mcq' ? q.optionsText.split('\n').map((o) => o.trim()).filter(Boolean) : [],
          answer: q.answer,
        }));
      }
      const { evaluation } = await evalApi('create', payload);
      navigate(`/evaluate/${evaluation.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-neutral-900/40 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-2xl max-h-[94dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#005a9c]">AI answer checking</p>
            <h2 className="text-lg font-semibold text-neutral-900">New evaluation</h2>
          </div>
          <button type="button" onClick={onClose} className="h-9 w-9 grid place-items-center rounded-xl text-neutral-400 hover:bg-neutral-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        {batches.length === 0 ? (
          <p className="text-sm text-neutral-600">You have no batches yet. Create a batch first.</p>
        ) : (
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <Picker label="Batch" value={batch} onChange={setBatch} options={batches} />
              <label className="block">
                <span className="block text-xs font-semibold text-neutral-600 mb-1">Test date</span>
                <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className={field} />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-xl bg-neutral-100 p-1">
              {[['paper', 'From My tests', FileText], ['manual', 'Type the questions', PencilLine]].map(([id, label, Icon]) => (
                <button key={id} type="button" onClick={() => setSource(id)}
                  className={`h-10 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 ${source === id ? 'bg-white text-[#005a9c] shadow-sm' : 'text-neutral-600'}`}>
                  <Icon className="w-4 h-4" /> {label}
                </button>
              ))}
            </div>

            {source === 'paper' ? (
              papers === null ? (
                <div className="py-6 grid place-items-center"><Loader2 className="w-5 h-5 animate-spin text-neutral-400" /></div>
              ) : papers.length === 0 ? (
                <p className="text-sm text-neutral-500">No papers in My tests yet. <Link to="/tests" className="text-[#005a9c] font-semibold">Make one</Link> or type the questions.</p>
              ) : (
                <ul className="max-h-64 overflow-y-auto space-y-1.5">
                  {papers.map((p) => {
                    const total = p.questions.reduce((s, q) => s + (Number(q.marks) || 1), 0);
                    return (
                      <li key={p.id}>
                        <button type="button" onClick={() => { setPaperId(p.id); if (!title) setTitle(paperLabel(p)); }}
                          className={`w-full text-left rounded-xl px-3 py-2.5 ring-1 transition ${paperId === p.id ? 'ring-2 ring-[#005a9c] bg-[#eef7fc]' : 'ring-neutral-200 hover:bg-neutral-50'}`}>
                          <p className="text-sm font-semibold text-neutral-900">{paperLabel(p)}</p>
                          <p className="text-xs text-neutral-500">{[p.class_name, `${p.questions.length} questions`, `${total} marks`, p.created_at ? formatDate(p.created_at.slice(0, 10)) : null].filter(Boolean).join(' · ')}</p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : (
              <div className="space-y-3">
                {questions.map((q, i) => (
                  <div key={q.key} className="rounded-2xl ring-1 ring-neutral-200 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-neutral-700 w-8">Q{i + 1}</span>
                      <select value={q.type} onChange={(e) => setQ(q.key, { type: e.target.value, maxMarks: e.target.value === 'mcq' ? 1 : e.target.value === 'long' ? 5 : 3 })} className="h-9 px-2 text-sm rounded-lg ring-1 ring-neutral-200 bg-white">
                        <option value="short">Short answer</option>
                        <option value="long">Long answer</option>
                        <option value="mcq">MCQ</option>
                      </select>
                      <input type="number" min="0.5" step="0.5" value={q.maxMarks} onChange={(e) => setQ(q.key, { maxMarks: e.target.value })} className="h-9 w-20 px-2 text-sm rounded-lg ring-1 ring-neutral-200" aria-label="Marks" />
                      <span className="text-xs text-neutral-500">marks</span>
                      {questions.length > 1 && (
                        <button type="button" onClick={() => setQuestions((list) => list.filter((x) => x.key !== q.key))} className="ml-auto h-8 w-8 grid place-items-center rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50" aria-label={`Remove Q${i + 1}`}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <textarea rows={2} value={q.text} onChange={(e) => setQ(q.key, { text: e.target.value })} placeholder="Question" className={area} />
                    {q.type === 'mcq' ? (
                      <div className="grid sm:grid-cols-[1fr_120px] gap-2">
                        <textarea rows={4} value={q.optionsText} onChange={(e) => setQ(q.key, { optionsText: e.target.value })} placeholder={'Options, one per line\nPhotosynthesis\nRespiration\n…'} className={area} />
                        <input value={q.answer} onChange={(e) => setQ(q.key, { answer: e.target.value })} placeholder="Correct: A–D" className={field} />
                      </div>
                    ) : (
                      <textarea rows={2} value={q.answer} onChange={(e) => setQ(q.key, { answer: e.target.value })} placeholder="Answer key or key points (optional — AI will draft a marking scheme you can edit)" className={area} />
                    )}
                  </div>
                ))}
                <div className="flex items-center justify-between">
                  <button type="button" onClick={() => setQuestions((list) => [...list, blankQuestion()])} className="h-9 px-3 rounded-xl ring-1 ring-neutral-200 text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-neutral-50">
                    <Plus className="w-4 h-4" /> Add question
                  </button>
                  <span className="text-sm text-neutral-600">Total <b>{manualTotal}</b> marks</span>
                </div>
              </div>
            )}

            <label className="block">
              <span className="block text-xs font-semibold text-neutral-600 mb-1">Name of the test</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={paper ? paperLabel(paper) : 'e.g. Unit Test 2 – Science'} className={field} />
            </label>

            {error && <p className="rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}
            <button type="button" onClick={create} disabled={busy}
              className="w-full h-11 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Create and prepare marking scheme
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Evaluate() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    evalApi('list').then((r) => setList(r.evaluations || [])).catch((err) => { setError(err.message); setList([]); });
  }, []);

  const rows = useMemo(() => list || [], [list]);

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-14">
        <PageHeader
          icon={ClipboardCheck}
          eyebrow="AI · Teaching"
          title="Check answer sheets"
          subtitle="Upload photos of answer sheets. AI suggests marks, missing points and feedback; you approve the final marks."
          actions={(
            <button type="button" onClick={() => setCreating(true)} className="h-11 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> New evaluation
            </button>
          )}
        />

        {error && <p className="mb-4 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}

        {list === null ? (
          <div className="py-16 grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-neutral-400" /></div>
        ) : rows.length === 0 ? (
          <div className="bg-white rounded-3xl shadow-card">
            <EmptyState icon={ClipboardCheck} title="No evaluations yet"
              text="Pick a test from My tests (or type the questions), choose the batch, then photograph each student's answer sheet."
              action={<button type="button" onClick={() => setCreating(true)} className="h-10 px-4 rounded-xl bg-[#005a9c] text-white text-sm font-semibold">Start the first one</button>} />
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {rows.map((e) => {
              const done = e.counts.approved;
              const touched = e.counts.uploaded + e.counts.review + e.counts.approved;
              return (
                <Link key={e.id} to={`/evaluate/${e.id}`} className="bg-white rounded-3xl shadow-card p-5 block">
                  <p className="text-xs font-semibold text-neutral-500">{[e.className, e.section, e.subject].filter(Boolean).join(' · ')}</p>
                  <h3 className="mt-1 text-base font-semibold text-neutral-900 truncate">{e.title}</h3>
                  <p className="text-xs text-neutral-500">{formatDate(e.date)} · {e.totalMarks} marks{e.createdByName ? ` · ${e.createdByName}` : ''}</p>
                  <div className="mt-4 flex items-center justify-between text-xs text-neutral-600">
                    <span>{done} approved · {e.counts.review} to review · {e.counts.uploaded} to check</span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-neutral-100 overflow-hidden">
                    <div className="h-full bg-[#005a9c] rounded-full" style={{ width: `${touched ? (done / touched) * 100 : 0}%` }} />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
      {creating && <NewEvaluation onClose={() => setCreating(false)} />}
    </div>
  );
}
