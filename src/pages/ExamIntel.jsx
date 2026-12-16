import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles, Target, Download, Printer, AlertTriangle, Info, Calendar, BookOpen,
  Layers, CheckCircle2, Loader2, ChevronRight, Database, Lightbulb,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { callExam } from '../services/examIntel';

const CARD = 'rounded-2xl bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const BAND = {
  very_high: { label: 'Very high', cls: 'bg-emerald-50 text-emerald-700', bar: '#10b981' },
  high: { label: 'High', cls: 'bg-[#eef4fb] text-[#005a9c]', bar: '#005a9c' },
  medium: { label: 'Medium', cls: 'bg-amber-50 text-amber-700', bar: '#f59e0b' },
  low: { label: 'Low', cls: 'bg-neutral-100 text-neutral-500', bar: '#cbd5e1' },
};

const yearsLabel = (ys) => (!ys || !ys.length ? '—' : ys.length <= 3 ? ys.join(', ') : `${ys[0]}–${ys[ys.length - 1]} (${ys.length} yrs)`);

function paperMarkdown(p) {
  const lines = [
    `# ${p.board} Class ${p.class} — ${p.subject} · Predicted Paper (Set ${p.set})`,
    `Pattern ${p.year_pattern} · Time ${Math.round((p.duration_minutes || 180) / 60)}h · Max Marks ${p.max_marks} · Assembled ${p.assembled_marks}`,
    '', '**General Instructions**',
    ...(p.general_instructions || []).map((g, i) => `${i + 1}. ${g}`),
  ];
  let n = 0;
  for (const sec of p.sections || []) {
    lines.push('', `## Section ${sec.section} (${sec.marks_each} mark${sec.marks_each > 1 ? 's' : ''} each)`);
    for (const q of sec.questions || []) {
      n += 1;
      lines.push(`\n**${n}.** ${q.text}  *[${q.marks}]*`);
      (q.options || []).forEach((o, j) => lines.push(`   (${String.fromCharCode(97 + j)}) ${o}`));
    }
    if (sec.shortfall > 0) lines.push(`\n> Bank short by ${sec.shortfall} question(s) for this section.`);
  }
  return lines.join('\n');
}

function download(name, text) {
  const blob = new Blob([text], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

function PredictionRow({ p, rank }) {
  const band = BAND[p.priority_band] || BAND.low;
  const out = !p.evidence?.in_current_syllabus;
  return (
    <li className={`py-3.5 ${out ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 h-6 w-6 shrink-0 grid place-items-center rounded-lg bg-neutral-100 text-[12px] font-semibold text-neutral-600 tabular-nums">{rank}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-neutral-900 truncate">{p.concept}</p>
            <span className="shrink-0 text-[15px] font-semibold tabular-nums text-neutral-900">{p.priority_score}</span>
          </div>
          <p className="text-xs text-neutral-500 truncate">{p.chapter}</p>
          <div className="mt-2 h-2 rounded-full bg-neutral-100 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, p.priority_score)}%`, background: band.bar }} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[11.5px] font-semibold ${band.cls}`}>{band.label}</span>
            <span className="inline-flex items-center rounded-lg bg-neutral-100 px-2 py-0.5 text-[11.5px] font-medium text-neutral-600">~{p.expected_marks} marks</span>
            <span className="inline-flex items-center gap-1 rounded-lg bg-neutral-100 px-2 py-0.5 text-[11.5px] font-medium text-neutral-600"><Calendar className="w-3 h-3" /> {yearsLabel(p.evidence?.appeared_in_years)}</span>
            {p.evidence?.in_latest_sample_paper && <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-[11.5px] font-medium text-emerald-700"><CheckCircle2 className="w-3 h-3" /> in sample paper</span>}
          </div>
          <p className="mt-1.5 text-[12.5px] text-neutral-500">{p.evidence?.reason}</p>
        </div>
      </div>
    </li>
  );
}

function PaperView({ paper }) {
  let n = 0;
  const pct = paper.max_marks ? Math.round((paper.assembled_marks / paper.max_marks) * 100) : 0;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="text-sm text-neutral-600">
          <span className="font-semibold text-neutral-900">{paper.assembled_marks}</span>/{paper.max_marks} marks assembled · {Math.round((paper.duration_minutes || 180) / 60)}h
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => download(`Predicted_Set_${paper.set}.md`, paperMarkdown(paper))}
            className="h-9 px-3 rounded-xl ring-1 ring-neutral-200 text-[13px] font-medium text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1.5"><Download className="w-3.5 h-3.5" /> Download</button>
          <button type="button" onClick={() => window.print()}
            className="h-9 px-3 rounded-xl ring-1 ring-neutral-200 text-[13px] font-medium text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" /> Print</button>
        </div>
      </div>
      <div className="h-1.5 rounded-full bg-neutral-100 overflow-hidden mb-4"><div className="h-full rounded-full bg-[#005a9c]" style={{ width: `${pct}%` }} /></div>
      {(paper.sections || []).map((sec) => (
        <section key={sec.section} className="mb-5">
          <h4 className="mb-2 text-[13px] font-semibold text-neutral-500 uppercase tracking-wide">Section {sec.section} · {sec.marks_each} mark{sec.marks_each > 1 ? 's' : ''} each</h4>
          <ol className="space-y-2.5">
            {(sec.questions || []).map((qq) => { n += 1; return (
              <li key={n} className="rounded-xl bg-neutral-50 p-3">
                <div className="flex gap-2">
                  <span className="text-sm font-semibold text-neutral-500 tabular-nums">{n}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-neutral-900">{qq.text} <span className="text-neutral-400">[{qq.marks}]</span></p>
                    {(qq.options || []).length > 0 && (
                      <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5">
                        {qq.options.map((o, j) => <span key={j} className="text-[13px] text-neutral-600">({String.fromCharCode(97 + j)}) {o}</span>)}
                      </div>
                    )}
                    <span className="mt-1 inline-block text-[11px] text-neutral-400">{qq.concept}</span>
                  </div>
                </div>
              </li>
            ); })}
          </ol>
          {sec.shortfall > 0 && <p className="mt-2 text-[12.5px] text-amber-700">Bank short by {sec.shortfall} question(s) — add more papers.</p>}
        </section>
      ))}
    </div>
  );
}

export default function ExamIntel() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const nextYear = new Date().getFullYear() + 1;
  const [cfg, setCfg] = useState({ loading: true, configured: false, demo: true });
  const [form, setForm] = useState({ board: 'CBSE', academicClass: '10', subject: 'Mathematics', currentYear: nextYear });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [setTab, setSetTab] = useState('A');

  useEffect(() => {
    callExam('status').then((s) => setCfg({ loading: false, ...s })).catch(() => setCfg({ loading: false, configured: false, demo: true }));
  }, []);

  const run = async () => {
    setBusy(true); setError('');
    try {
      const out = await callExam('run', form);
      setResult(out);
      setSetTab(out.papers?.[0]?.set || 'A');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const paper = useMemo(() => result?.papers?.find((p) => p.set === setTab) || result?.papers?.[0], [result, setTab]);
  const cov = result?.coverage;

  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav title="Predicted papers" onSignOut={async () => { await signOut(); navigate('/login'); }} />

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-14">
        {/* intro */}
        <div className="mb-5 flex items-start gap-3">
          <span className="h-11 w-11 shrink-0 grid place-items-center rounded-2xl bg-[#1b365d] text-white"><Target className="w-5 h-5" /></span>
          <div>
            <h1 className="text-[22px] sm:text-[24px] font-medium tracking-tight text-neutral-900">Exam intelligence</h1>
            <p className="text-sm text-neutral-500">Ranks important concepts from past papers and builds predicted papers (Set A–D) on the official blueprint.</p>
          </div>
        </div>

        {(result?.demo || cfg.demo) && !cfg.loading && (
          <div className="mb-4 rounded-xl bg-[#eef4fb] text-[#1b365d] text-[13px] px-4 py-2.5 flex items-start gap-2">
            <Info className="w-4 h-4 mt-0.5 shrink-0" />
            <span>Showing <b>demo data</b>. Connect the exam-intel worker (set <code className="font-mono">EXAM_INTEL_URL</code>) to get live predictions from your own ingested papers.</span>
          </div>
        )}

        {/* controls */}
        <div className={`${CARD} p-4 mb-5`}>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            {[['board', 'Board', ['CBSE']], ['academicClass', 'Class', ['10']], ['subject', 'Subject', ['Mathematics']]].map(([key, label, opts]) => (
              <label key={key} className="block">
                <span className="mb-1 block text-xs font-semibold text-neutral-600">{label}</span>
                <select value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  className="w-full h-11 px-3 text-sm bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c]">
                  {opts.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </label>
            ))}
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-neutral-600">Predict for exam year</span>
              <input type="number" value={form.currentYear} onChange={(e) => setForm((f) => ({ ...f, currentYear: Number(e.target.value) }))}
                className="w-full h-11 px-3 text-sm bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c] tabular-nums" />
            </label>
            <button type="button" onClick={run} disabled={busy}
              className="h-11 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {busy ? 'Analysing…' : 'Generate'}
            </button>
          </div>
          <p className="mt-2 text-xs text-neutral-400">More boards, classes and subjects unlock as you ingest their past papers.</p>
        </div>

        {error && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-700">{error}</p>}

        {!result && !busy && (
          <div className={`${CARD} p-10 text-center`}>
            <Lightbulb className="w-10 h-10 mx-auto text-neutral-300" />
            <p className="mt-3 text-sm text-neutral-500 max-w-md mx-auto">Pick a subject and hit <b>Generate</b>. You'll get ranked concept predictions with evidence, plus four predicted papers built to the exam blueprint.</p>
          </div>
        )}

        {busy && !result && (
          <div className={`${CARD} p-10 grid place-items-center`}>
            <Loader2 className="w-8 h-8 text-[#005a9c] animate-spin" />
            <p className="mt-3 text-sm text-neutral-500">Reading past papers, ranking concepts and assembling papers…</p>
          </div>
        )}

        {result && (
          <>
            <div className="mb-4 rounded-xl bg-amber-50 text-amber-800 text-[12.5px] px-4 py-2.5 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{result.disclaimer}</span>
            </div>

            {cov && (
              <div className="mb-5 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                {[[Calendar, 'Years analysed', yearsLabel(cov.years_present)], [Database, 'Questions', (cov.total_questions || 0).toLocaleString('en-IN')], [BookOpen, 'Concepts', cov.distinct_concepts], [Layers, 'Missing years', cov.years_missing_in_span?.length ? cov.years_missing_in_span.join(', ') : 'none']].map(([Icon, label, value]) => (
                  <div key={label} className={`${CARD} p-3`}>
                    <div className="flex items-center gap-1.5 text-neutral-500"><Icon className="w-3.5 h-3.5" /><span className="text-[11px] font-semibold">{label}</span></div>
                    <p className="mt-1 text-[15px] font-semibold text-neutral-900 truncate">{value}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              <section className={`${CARD} p-5`}>
                <div className="mb-1 flex items-center justify-between">
                  <h3 className="text-[15px] font-semibold text-neutral-900">Concept predictions</h3>
                  <span className="text-xs text-neutral-400">{result.predictions?.length || 0} concepts</span>
                </div>
                <p className="text-xs text-neutral-500 mb-2">Explainable priority 0–100 — a ranking, not a probability.</p>
                <ul className="divide-y divide-neutral-100">
                  {(result.predictions || []).map((p, i) => <PredictionRow key={p.concept} p={p} rank={i + 1} />)}
                </ul>
              </section>

              <section className={`${CARD} p-5`}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-neutral-900">Predicted papers</h3>
                  <div className="inline-flex rounded-xl bg-neutral-100 p-1">
                    {(result.papers || []).map((p) => (
                      <button key={p.set} type="button" onClick={() => setSetTab(p.set)}
                        className={`h-8 px-3 rounded-lg text-[13px] font-semibold ${setTab === p.set ? 'bg-white text-[#005a9c] shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}>Set {p.set}</button>
                    ))}
                  </div>
                </div>
                {paper ? <PaperView paper={paper} /> : <p className="py-6 text-center text-sm text-neutral-500">No paper could be assembled — ingest more papers.</p>}
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
