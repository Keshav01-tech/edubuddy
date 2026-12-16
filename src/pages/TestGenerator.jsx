import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useStudy } from '../context/StudyContext';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle, BookOpen, Trash2, ChevronDown, Minus, Plus, Search, Check, Sparkles, FileText, ClipboardList, KeyRound, X,
} from 'lucide-react';
import { Orb } from '../components/AiWorking';
import { SetupModal } from '../components/SetupModal';
import { AppHeader } from '../components/AppHeader';
import { isOpenAIConfigured } from '../services/openai';
import { useClassroom } from '../services/classroom';
import { sameClass } from '../services/teachers';
import { ncertSyllabus, streamsFor, subjectsFor, chaptersFor, hasTextbook, chapterScopeLabel } from '../data/ncertData';
import {
  MARKS,
  PAPER_MODES,
  buildBlueprint,
  totalOf,
  questionCount,
  MARK_SHORTCUTS,
  MAX_MARKS,
} from '../data/paperBlueprint';

const classes = Object.keys(ncertSyllabus);

const MAX_QUESTIONS = 60;
const MAX_MARKS_EACH = 20;
const LETTERS = 'ABCDEFGH';

const TYPE_META = {
  mcq: { label: 'MCQ', pill: 'bg-sky-50 text-sky-800 ring-sky-200', bar: 'bg-sky-400', dot: '#38bdf8' },
  short: { label: 'Short answer', pill: 'bg-indigo-50 text-indigo-800 ring-indigo-200', bar: 'bg-indigo-500', dot: '#6366f1' },
  long: { label: 'Long answer', pill: 'bg-[#e7eef8] text-[#1b365d] ring-[#c3d3ea]', bar: 'bg-[#1b365d]', dot: '#1b365d' },
};
const MODE_SHAPE = {
  mcq: ['A', 'B', 'C'],
  short: ['—', '—'],
  long: ['≡'],
  mixed: ['A', '—', '≡'],
};

const PATTERN_LABEL = { mixed: 'Mixed', mcq: 'MCQ', short: 'Short', long: 'Long' };

let nextSectionId = 1;
const withIds = (sections) => sections.map((section) => ({ ...section, id: nextSectionId++ }));

function presetSections(mode, total) {
  const merged = [];
  for (const section of buildBlueprint(mode, total).sections) {
    const same = merged.find((item) => item.type === section.type && item.marksEach === section.marksEach);
    if (same) same.count += section.count;
    else merged.push({ ...section });
  }
  return withIds(merged);
}

function chip(on) {
  return `h-11 rounded-xl text-sm font-semibold transition-all ${
    on
      ? 'bg-neutral-900 text-white shadow-sm'
      : 'bg-white ring-1 ring-neutral-200 text-neutral-600 hover:ring-neutral-300 hover:text-neutral-900'
  }`;
}

const pillOn = (on) => `h-10 px-4 rounded-xl text-sm font-medium whitespace-nowrap transition-all ${
  on ? 'bg-[#005a9c] text-white shadow-[0_6px_14px_-8px_rgba(0,90,156,.8)]' : 'bg-white text-neutral-700 ring-1 ring-inset ring-neutral-200 hover:ring-neutral-400'
}`;

const PAPER_LANGUAGES = [
  { id: 'en', label: 'English', hint: 'English only' },
  { id: 'hi', label: 'हिंदी', hint: 'केवल हिंदी' },
  { id: 'bi', label: 'Bilingual', hint: 'English + हिंदी नीचे' },
];

function Card({ step, title, hint, aside, done, children }) {
  return (
    <section className="bg-white rounded-3xl ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 sm:p-6">
      <header className="flex items-center gap-3 mb-5">
        <span className={`h-8 w-8 shrink-0 rounded-full text-sm font-bold grid place-items-center ${done ? 'bg-emerald-500 text-white' : 'bg-neutral-900 text-white'}`}>
          {done ? <Check className="w-4 h-4" strokeWidth={3} /> : step}
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-neutral-900">{title}</h2>
          {hint && <p className="text-xs text-neutral-500">{hint}</p>}
        </div>
        {aside && <div className="ml-auto min-w-0 text-right">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

function Stepper({ label, value, min, max, onChange }) {
  const set = (next) => onChange(Math.min(max, Math.max(min, next)));
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium text-neutral-500 mb-1">{label}</p>
      <div className="flex items-center h-10 rounded-xl bg-neutral-50 ring-1 ring-neutral-200">
        <button
          type="button"
          onClick={() => set(value - 1)}
          disabled={value <= min}
          className="h-10 w-9 shrink-0 grid place-items-center text-neutral-500 disabled:opacity-30"
          aria-label={`Fewer ${label.toLowerCase()}`}
        >
          <Minus className="w-4 h-4" />
        </button>
        <input
          inputMode="numeric"
          value={value}
          onChange={(event) => {
            const n = parseInt(event.target.value.replace(/\D/g, ''), 10);
            set(Number.isFinite(n) ? n : min);
          }}
          aria-label={label}
          className="flex-1 min-w-0 w-full text-center bg-transparent text-base font-semibold tabular-nums text-neutral-900 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => set(value + 1)}
          disabled={value >= max}
          className="h-10 w-9 shrink-0 grid place-items-center text-neutral-500 disabled:opacity-30"
          aria-label={`More ${label.toLowerCase()}`}
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export default function TestGenerator() {
  const { signOut } = useAuth();
  const { sessions, processingSession, createSession } = useStudy();
  const navigate = useNavigate();
  const room = useClassroom();

  // A teacher makes papers only for the classes they teach. A class name with no syllabus match
  // (such as "Foundation") cannot be narrowed down, so that teacher keeps the full list.
  const taught = classes.filter((name) => room.classes.some((c) => sameClass(c.name, name)));
  const classChoices = !room.isTeacher ? classes : taught.length ? taught : room.classes.length ? classes : [];
  const noClass = room.isTeacher && !room.loading && classChoices.length === 0;

  const [cls, setCls] = useState(classes[4] ?? classes[0]);
  const [stream, setStream] = useState('Science');
  const [sub, setSub] = useState('');
  const [selected, setSelected] = useState([]);
  const [custom, setCustom] = useState('');
  const [query, setQuery] = useState('');

  const [preset, setPreset] = useState({ mode: 'mixed', total: 20 });
  const [sections, setSections] = useState(() => presetSections('mixed', 20));
  const [customOpen, setCustomOpen] = useState(false);

  const [error, setError] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  // English only, Hindi only, or bilingual (Hindi under each English line).
  const [language, setLanguage] = useState('en');

  const streamNames = streamsFor(cls);
  const subjectNames = subjectsFor(cls, stream);

  const choicesKey = classChoices.join('|');
  useEffect(() => {
    if (classChoices.length && !classChoices.includes(cls)) setCls(classChoices[0]);
  }, [choicesKey, cls]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const names = subjectsFor(cls, stream);
    setSub(names[0] ?? '');
  }, [cls, stream]);

  useEffect(() => {
    const list = chaptersFor(cls, sub);
    setSelected(list[0] ? [list[0]] : []);
    setCustom('');
    setQuery('');
  }, [cls, sub]);

  const chapters = chaptersFor(cls, sub);
  const fromTextbook = hasTextbook(cls, sub);
  const visibleChapters = chapters.filter((name) =>
    name.toLowerCase().includes(query.trim().toLowerCase())
  );
  const bookPicked = chapters.filter((name) => selected.includes(name));
  const extra = custom.trim();
  const picked = extra ? [...bookPicked, extra] : bookPicked;
  const wholeBook = chapters.length > 0 && bookPicked.length === chapters.length;
  const scopeLabel = chapterScopeLabel(picked, extra ? [] : chapters);
  const typedChapter = query.trim();
  const typedIsNew = typedChapter
    && !chapters.some((name) => name.toLowerCase() === typedChapter.toLowerCase())
    && typedChapter.toLowerCase() !== extra.toLowerCase();

  const blueprint = sections
    .filter((section) => section.count > 0)
    .map(({ type, marksEach, count }) => ({ type, marksEach, count }));
  const totalMarks = totalOf(blueprint);
  const totalQuestions = questionCount(blueprint);
  const tooManyMarks = totalMarks > MAX_MARKS;
  const tooManyQuestions = totalQuestions > MAX_QUESTIONS;
  const paperValid = blueprint.length > 0 && !tooManyMarks && !tooManyQuestions;

  const toggleChapter = (name) => {
    setSelected((current) => (
      current.includes(name) ? current.filter((item) => item !== name) : [...current, name]
    ));
  };

  const toggleWholeBook = () => setSelected(wholeBook ? [] : [...chapters]);

  const applyPreset = (mode, total) => {
    setPreset({ mode, total });
    setSections(presetSections(mode, total));
  };

  const updateSection = (id, patch) => {
    setPreset(null);
    setSections((current) => current.map((section) => (section.id === id ? { ...section, ...patch } : section)));
  };

  const removeSection = (id) => {
    setPreset(null);
    setSections((current) => current.filter((section) => section.id !== id));
  };

  const addSection = () => {
    const used = sections.map((section) => section.type);
    const type = ['mcq', 'short', 'long'].find((item) => !used.includes(item)) || 'mcq';
    setPreset(null);
    setSections((current) => [...current, ...withIds([{ type, marksEach: MARKS[type], count: 2 }])]);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    if (room.isTeacher && !classChoices.includes(cls)) return setError('Ask your admin to assign you a class first.');
    if (!picked.length) return setError('Choose at least one chapter.');
    if (!blueprint.length) return setError('Add at least one section.');
    if (tooManyMarks) return setError(`Keep the paper at ${MAX_MARKS} marks or less.`);
    if (tooManyQuestions) return setError(`Keep the paper at ${MAX_QUESTIONS} questions or less.`);
    if (!isOpenAIConfigured()) {
      setSettingsOpen(true);
      return;
    }
    const types = [...new Set(blueprint.map((section) => section.type))];
    try {
      const session = await createSession(cls, sub, scopeLabel, {
        mode: types.length > 1 ? 'mixed' : types[0],
        types,
        blueprint,
        totalMarks,
        count: totalQuestions,
        chapters: picked,
        language,
      });
      navigate(`/test?id=${session.id}`);
    } catch (err) {
      setError(err.message || 'Something went wrong. Try again.');
    }
  };

  return (
    <div className="h-dvh flex flex-col app-canvas">
      <div className="shrink-0">
        <AppHeader
          nav
          onSettings={() => setSettingsOpen(true)}
          onSignOut={async () => { await signOut(); navigate('/login'); }}
        />
      </div>

      <main className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain w-full">
       <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-0.5 text-[11.5px] font-bold text-violet-700"><Sparkles className="w-3.5 h-3.5" /> AI</p>
            <h1 className="mt-1.5 text-[1.6rem] sm:text-[1.9rem] leading-tight font-semibold tracking-tight text-neutral-900">Make a test paper</h1>
            <p className="mt-0.5 text-sm text-neutral-500">Pick class, chapters and marks. You get the question paper, a worksheet and the answer key.</p>
          </div>
          {sessions.length > 0 && (
            <Link
              to="/papers"
              className="shrink-0 h-10 px-4 rounded-xl bg-white ring-1 ring-neutral-200 text-sm font-medium text-neutral-800 hover:bg-neutral-50 transition flex items-center gap-2"
            >
              <BookOpen className="w-4 h-4" />
              My tests
              <span className="rounded-md bg-neutral-100 px-1.5 text-xs text-neutral-500 tabular-nums">{sessions.length}</span>
            </Link>
          )}
        </div>

        {!isOpenAIConfigured() && (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="mb-5 w-full flex items-center gap-3 px-4 py-3 bg-amber-50 ring-1 ring-amber-200 rounded-2xl text-left hover:brightness-95 transition"
          >
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="text-sm font-medium text-amber-900">Add an OpenAI key to create tests</span>
          </button>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start">
        <form id="builder" onSubmit={handleCreate} className="space-y-5 min-w-0">
          <Card step="1" title="Class & subject" hint="Choose class and subject." done={!!sub}>
            <p className="text-xs font-medium text-neutral-500 mb-2">Class</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Class">
              {classChoices.map((name) => (
                <button key={name} type="button" role="radio" aria-checked={cls === name} onClick={() => setCls(name)} className={pillOn(cls === name)}>
                  {name.replace(/^Class\s*/i, 'Class ')}
                </button>
              ))}
            </div>
            {noClass && <p className="mt-2 text-sm text-rose-700" role="alert">Ask your admin to assign you a class first.</p>}

            {streamNames.length > 0 && (
              <>
                <p className="text-xs font-medium text-neutral-500 mt-5 mb-2">Stream</p>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#f7f7f7] rounded-2xl">
                  {streamNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setStream(name)}
                      className={`h-10 rounded-xl text-sm font-medium transition-all ${
                        stream === name ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
                      }`}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </>
            )}

            <p className="text-xs font-medium text-neutral-500 mt-5 mb-2">Subject</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Subject">
              {subjectNames.map((name) => (
                <button key={name} type="button" role="radio" aria-checked={sub === name} onClick={() => setSub(name)} className={pillOn(sub === name)}>
                  {name}
                </button>
              ))}
            </div>
          </Card>

          <Card
            step="2"
            done={picked.length > 0}
            title="Chapters"
            hint="Select or type chapters."
            aside={(
              <span className={`text-xs font-medium px-3 py-1.5 rounded-full ${
                picked.length ? 'bg-[#eef4fb] text-[#005a9c]' : 'bg-amber-50 text-amber-800'
              }`}
              >
                {wholeBook ? 'All chapters' : picked.length ? `${picked.length} selected` : 'None selected'}
              </span>
            )}
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  if (typedIsNew) { setCustom(typedChapter); setQuery(''); }
                  else if (visibleChapters.length === 1 && !selected.includes(visibleChapters[0])) {
                    setSelected((current) => [...current, visibleChapters[0]]);
                  }
                }}
                placeholder="Search or type a chapter"
                className="w-full h-12 pl-11 pr-4 text-sm bg-white ring-1 ring-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#005a9c]/40 placeholder:text-neutral-400"
              />
            </div>

            {!wholeBook && picked.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Selected chapters">
                {picked.map((name) => (
                  <li key={name} className="max-w-full">
                    <button
                      type="button"
                      onClick={() => (name === extra ? setCustom('') : toggleChapter(name))}
                      className="max-w-full min-h-8 pl-3 pr-2 py-1 rounded-full bg-[#eef4fb] text-[#1b365d] hover:bg-[#e0ebf7] text-xs font-medium leading-snug text-left break-words inline-flex items-center gap-1.5"
                    >
                      {name}
                      <X className="w-3 h-3 shrink-0 opacity-60" />
                      <span className="sr-only">, deselect</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div
              className="chapter-list mt-3 overflow-y-auto overscroll-y-contain rounded-2xl border border-neutral-200 divide-y divide-neutral-100"
              style={{ maxHeight: 'min(30rem, 54dvh)' }}
            >
              <ChapterRow on={wholeBook} onClick={toggleWholeBook} label="Select all" strong />
              {extra && (
                <ChapterRow on onClick={() => setCustom('')} label={extra} strong />
              )}
              {visibleChapters.length === 0 && !extra && (
                <p className="px-3 py-6 text-sm text-neutral-400">
                  {typedIsNew ? `Press Enter to add “${typedChapter}”.` : 'No chapters match.'}
                </p>
              )}
              {visibleChapters.map((name) => (
                <ChapterRow
                  key={name}
                  on={selected.includes(name)}
                  onClick={() => toggleChapter(name)}
                  number={fromTextbook ? undefined : chapters.indexOf(name) + 1}
                  label={name}
                />
              ))}
            </div>
          </Card>

          <Card
            step="3"
            done={paperValid}
            title="Paper pattern"
            hint="Question types and total marks."
            aside={(
              <span className="text-xs font-medium px-3 py-1.5 rounded-full bg-neutral-100 text-neutral-600">
                {preset ? `${PATTERN_LABEL[preset.mode]} · ${preset.total}` : 'Custom'}
              </span>
            )}
          >
            <fieldset>
              <legend className="text-sm font-medium text-neutral-800 mb-2.5">What type of questions?</legend>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup">
                {PAPER_MODES.map((item) => {
                  const on = preset?.mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => applyPreset(item.id, preset?.total ?? (totalMarks || 20))}
                      className={`text-left rounded-2xl p-3 ring-1 transition ${on ? 'ring-2 ring-[#005a9c] bg-[#f4f8fd]' : 'ring-neutral-200 hover:ring-neutral-300 bg-white'}`}
                    >
                      <span className="flex gap-1" aria-hidden="true">
                        {MODE_SHAPE[item.id].map((g, i) => (
                          <span key={i} className={`h-6 min-w-6 px-1 rounded-md grid place-items-center text-[11px] font-bold ${on ? 'bg-[#005a9c] text-white' : 'bg-neutral-100 text-neutral-500'}`}>{g}</span>
                        ))}
                      </span>
                      <span className="mt-2.5 block text-sm font-semibold text-neutral-900">{PATTERN_LABEL[item.id]}</span>
                      <span className="block text-[11.5px] text-neutral-500">{item.hint}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="mt-5">
              <legend className="text-sm font-medium text-neutral-800 mb-2.5">Total marks</legend>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup">
                {MARK_SHORTCUTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={preset?.total === value}
                    onClick={() => applyPreset(preset?.mode ?? 'mixed', value)}
                    className={chip(preset?.total === value)}
                  >
                    {value} marks
                  </button>
                ))}
              </div>
            </fieldset>

            <button
              type="button"
              onClick={() => setCustomOpen((open) => !open)}
              aria-expanded={customOpen}
              className="mt-6 w-full flex items-center justify-between gap-3 h-12 px-4 rounded-xl bg-neutral-50 ring-1 ring-neutral-200 hover:bg-neutral-100 text-left transition-colors"
            >
              <span className="min-w-0 text-sm text-neutral-600 truncate">
                {blueprint.map((section) => `${section.count} ${TYPE_META[section.type].label}`).join(' · ') || 'No sections'}
              </span>
              <span className="shrink-0 flex items-center gap-1 text-sm font-medium text-[#005a9c]">
                {customOpen ? 'Hide' : 'Customise'}
                <ChevronDown className={`w-4 h-4 transition-transform ${customOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {customOpen && (
            <>
            <div className="mt-2 space-y-2">
              {sections.map((section, index) => {
                const meta = TYPE_META[section.type];
                return (
                  <div key={section.id} className="relative rounded-2xl border border-neutral-200 bg-white pl-5 pr-3 py-3 overflow-hidden">
                    <span className={`absolute left-0 inset-y-0 w-1 ${meta.bar}`} />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-neutral-400">Section {LETTERS[index] || index + 1}</span>
                      <span className="relative">
                        <select
                          value={section.type}
                          onChange={(event) => {
                            const type = event.target.value;
                            updateSection(section.id, { type, marksEach: MARKS[type] });
                          }}
                          className={`h-7 pl-2.5 pr-7 rounded-full text-xs font-semibold ring-1 appearance-none focus:outline-none ${meta.pill}`}
                        >
                          {Object.entries(TYPE_META).map(([id, item]) => (
                            <option key={id} value={id}>{item.label}</option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 opacity-60" />
                      </span>
                      <span className="ml-auto text-sm font-semibold text-neutral-900 tabular-nums">
                        {section.count * section.marksEach}
                        <span className="text-xs font-normal text-neutral-400"> marks</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSection(section.id)}
                        className="h-8 w-8 -mr-1 rounded-full text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 grid place-items-center"
                        aria-label={`Remove section ${LETTERS[index] || index + 1}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                      <Stepper
                        label="Questions"
                        value={section.count}
                        min={1}
                        max={MAX_QUESTIONS}
                        onChange={(count) => updateSection(section.id, { count })}
                      />
                      <span className="pb-2.5 text-neutral-300 text-sm">×</span>
                      <Stepper
                        label="Marks each"
                        value={section.marksEach}
                        min={1}
                        max={MAX_MARKS_EACH}
                        onChange={(marksEach) => updateSection(section.id, { marksEach })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={addSection}
              disabled={sections.length >= LETTERS.length}
              className="mt-2 w-full h-12 rounded-2xl border-2 border-dashed border-neutral-200 text-sm font-medium text-[#005a9c] hover:bg-neutral-50 flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              Add section
            </button>
            </>
            )}

            {(tooManyMarks || tooManyQuestions) && (
              <p className="mt-3 rounded-2xl bg-[#fde2e4] px-4 py-3 text-sm text-[#9b1c2e] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                {tooManyMarks
                  ? `${totalMarks} marks is over the ${MAX_MARKS}-mark limit.`
                  : `${totalQuestions} questions is over the ${MAX_QUESTIONS}-question limit.`}
              </p>
            )}
          </Card>

          <Card step="4" title="Paper language" hint="For Hindi-medium batches. The paper is written in English, then translated." done>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Paper language">
              {PAPER_LANGUAGES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={language === item.id}
                  onClick={() => setLanguage(item.id)}
                  className={`text-left rounded-2xl px-4 py-3 ring-1 transition-colors ${
                    language === item.id ? 'ring-2 ring-[#005a9c] bg-[#f4f8fd]' : 'ring-neutral-200 hover:bg-neutral-50'
                  }`}
                >
                  <span className="block text-sm font-semibold text-neutral-900">{item.label}</span>
                  <span className="block text-xs text-neutral-500" lang={item.id === 'en' ? 'en' : 'hi'}>{item.hint}</span>
                </button>
              ))}
            </div>
          </Card>

        </form>

        {/* live paper preview (desktop) */}
        <aside className="hidden xl:block xl:sticky xl:top-2">
          <PaperPreview
            cls={cls}
            sub={sub}
            scopeLabel={scopeLabel}
            blueprint={blueprint}
            totalMarks={totalMarks}
            totalQuestions={totalQuestions}
            language={language}
            institute={room.institute?.name || room.school || ''}
          />

          {error && (
            <p className="mt-4 rounded-2xl bg-[#fde2e4] px-4 py-3 text-sm text-[#9b1c2e] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{error}
            </p>
          )}

          <button
            type="submit"
            form="builder"
            disabled={!picked.length || !paperValid || processingSession}
            className="mt-4 w-full h-14 rounded-2xl bg-[#005a9c] text-white text-[15px] font-semibold hover:bg-[#1b365d] disabled:opacity-40 flex items-center justify-center gap-2.5 transition shadow-[0_12px_26px_-14px_rgba(0,90,156,.8)]"
          >
            {processingSession ? <Orb size={22} busy /> : <Sparkles className="w-4 h-4" />}
            {processingSession ? 'Starting…' : `Create ${totalMarks}-mark test`}
          </button>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {[[FileText, 'Question paper'], [ClipboardList, 'Worksheet'], [KeyRound, 'Answer key']].map(([Icon, name]) => (
              <span key={name} className="inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-neutral-200 px-2.5 py-1 text-[11.5px] font-medium text-neutral-600"><Icon className="w-3.5 h-3.5" />{name}</span>
            ))}
          </div>
          {!picked.length && <p className="mt-2 text-center text-xs text-neutral-500">Choose at least one chapter to continue.</p>}
        </aside>
        </div>
       </div>
      </main>

      {/* sticky bar (tablet & phone) */}
      <div className="xl:hidden shrink-0 z-30 bg-white/90 backdrop-blur-xl border-t border-white">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {error && (
            <p className="mb-2 rounded-2xl bg-[#fde2e4] px-3 py-2 text-sm text-[#9b1c2e] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              {error}
            </p>
          )}
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xl font-medium text-neutral-900 tabular-nums leading-tight">
                {totalMarks} <span className="text-sm font-normal text-neutral-500">marks</span>
              </p>
              <p className="text-xs text-neutral-500 leading-snug line-clamp-2">
                {totalQuestions} questions · {blueprint.length} {blueprint.length === 1 ? 'section' : 'sections'} · {scopeLabel || 'No chapter'}
              </p>
            </div>
            <button
              type="submit"
              form="builder"
              disabled={!picked.length || !paperValid || processingSession}
              className="h-12 px-6 rounded-2xl bg-[#005a9c] text-white text-sm font-semibold hover:bg-[#1b365d] disabled:opacity-40 flex items-center gap-2 transition"
            >
              {processingSession ? <Orb size={20} busy /> : <Sparkles className="w-4 h-4" />}
              {processingSession ? 'Starting…' : 'Create test'}
            </button>
          </div>
        </div>
      </div>

      <SetupModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

function ChapterRow({ on, onClick, number, label, strong }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`w-full min-h-12 px-3 py-2.5 flex items-start gap-3 text-left transition-colors ${
        on ? 'bg-[#f4f8fd]' : 'hover:bg-neutral-50'
      }`}
    >
      <span className={`mt-0.5 h-6 w-6 shrink-0 rounded-lg grid place-items-center ${
        on ? 'bg-[#005a9c] text-white' : 'ring-1 ring-neutral-300 bg-white'
      }`}
      >
        {on && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
      </span>
      {number != null && (
        <span className={`mt-1 w-6 shrink-0 text-xs tabular-nums text-right ${on ? 'text-[#005a9c] font-semibold' : 'text-neutral-400'}`}>
          {number}
        </span>
      )}
      <span className={`min-w-0 flex-1 text-sm leading-5 break-words ${
        on ? 'text-neutral-900 font-medium' : strong ? 'text-neutral-900 font-medium' : 'text-neutral-600'
      }`}
      >
        {label}
      </span>
    </button>
  );
}

/** The top of the real paper, as it will print: institute, class, chapters, and the section table. */
function PaperPreview({ cls, sub, scopeLabel, blueprint, totalMarks, totalQuestions, language, institute }) {
  const serif = { fontFamily: 'Georgia, "Times New Roman", serif' };
  return (
    <section className="rounded-3xl bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-neutral-100">
        <p className="text-[13px] font-semibold text-neutral-900">Your paper</p>
        <span className="text-[12px] text-neutral-500">{PAPER_LANGUAGES.find((l) => l.id === language)?.label} · updates as you choose</span>
      </div>

      <div className="m-4 rounded-xl bg-[#fdfdfb] ring-1 ring-neutral-200 px-5 py-5" style={serif}>
        <div className="text-center">
          {institute && <p className="text-[15px] font-bold uppercase tracking-wide text-neutral-900">{institute}</p>}
          <p className={`${institute ? 'mt-0.5 text-[14px]' : 'text-[15px] font-bold'} text-neutral-800`}>{cls} · {sub || 'Subject'}</p>
          <p className="mt-1 text-[12.5px] italic text-neutral-500 line-clamp-2">{scopeLabel || 'Choose chapters'}</p>
        </div>
        <div className="mt-3 flex justify-between border-y border-neutral-800 py-1.5 text-[12.5px] text-neutral-800 tabular-nums">
          <span>Questions: {totalQuestions}</span>
          <span>Max. Marks: {totalMarks}</span>
        </div>

        {blueprint.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-neutral-400">Add a section to see the paper.</p>
        ) : (
          <table className="mt-3 w-full text-[13px] text-neutral-800">
            <tbody>
              {blueprint.map((section, i) => (
                <tr key={i} className="border-b border-dotted border-neutral-300">
                  <td className="py-2 pr-2 font-bold whitespace-nowrap">Section {LETTERS[i] || i + 1}</td>
                  <td className="py-2 pr-2">{TYPE_META[section.type].label}</td>
                  <td className="py-2 pr-2 text-right text-neutral-500 whitespace-nowrap tabular-nums">{section.count} × {section.marksEach}</td>
                  <td className="py-2 text-right font-bold tabular-nums w-8">{section.count * section.marksEach}</td>
                </tr>
              ))}
              <tr>
                <td className="pt-2.5 font-bold" colSpan={3}>Total</td>
                <td className="pt-2.5 text-right font-bold tabular-nums">{totalMarks}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
