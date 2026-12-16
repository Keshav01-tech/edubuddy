import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera, Upload, ScanLine, CheckCircle2, AlertTriangle, RotateCcw, Search, X, Image as ImageIcon, Loader2,
  Sparkles, FileText, Smartphone, PenLine, ArrowRight, Wallet, ClipboardPaste, Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { Initials } from '../components/ui';
import { Orb } from '../components/AiWorking';
import { useClassroom, todayISO, formatMoney, formatDate } from '../services/classroom';
import { sendWhatsApp } from '../services/whatsapp';
import { describeStudentBatches } from '../services/teachers';
import { photoToDataUrl, readReceipt, saveReceiptPhoto, getReceiptPhoto, matchStudents } from '../services/receipts';

const field = 'w-full h-11 px-3 text-[15px] bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c]/40 placeholder:text-neutral-400';
const CARD = 'rounded-3xl bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const MODES = ['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Card'];
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const READING = ['Finding the amount and date', 'Reading the name and class', 'Matching with your students'];

/** Shows a stored receipt photo. */
export function ReceiptPhoto({ receiptId, onClose }) {
  const [state, setState] = useState({ loading: true });
  React.useEffect(() => {
    let live = true;
    getReceiptPhoto(receiptId)
      .then((r) => live && setState({ image: r.image }))
      .catch((err) => live && setState({ error: err.message }));
    return () => { live = false; };
  }, [receiptId]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/60 p-4" role="dialog" aria-modal="true" aria-label="Receipt photo" onClick={onClose}>
      <div className="relative max-h-[92dvh] max-w-3xl w-full overflow-auto rounded-2xl bg-white p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} className="absolute right-3 top-3 h-9 w-9 grid place-items-center rounded-full bg-white/90 text-neutral-600 hover:bg-neutral-100" aria-label="Close"><X className="w-5 h-5" /></button>
        {state.loading && <p className="p-10 text-center text-sm text-neutral-500">Loading the photo…</p>}
        {state.error && <p className="p-10 text-center text-sm text-rose-600">{state.error}</p>}
        {state.image && <img src={state.image} alt="Scanned fee receipt" className="w-full h-auto rounded-xl" />}
      </div>
    </div>
  );
}

function StudentPicker({ students, classes, onPick }) {
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const list = students.filter((s) => !term || `${s.name} ${s.phone || ''} ${s.className || ''}`.toLowerCase().includes(term)).slice(0, 8);
  return (
    <div className="mt-2 rounded-2xl ring-1 ring-neutral-200 p-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
        <input className={`${field} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, phone or class" aria-label="Search student" autoFocus />
      </div>
      <ul className="mt-1 max-h-64 overflow-y-auto">
        {list.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onPick(s)} className="w-full flex items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-neutral-50">
              <Initials name={s.name} className="h-8 w-8 text-xs" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-neutral-900 truncate">{s.name}</span>
                <span className="block text-xs text-neutral-500 truncate">{describeStudentBatches(s, classes)}{s.phone ? ` · ${s.phone}` : ''}</span>
              </span>
            </button>
          </li>
        ))}
        {!list.length && <li className="px-2 py-3 text-sm text-neutral-500">No student found.</li>}
      </ul>
    </div>
  );
}

/** The photo, with a scan line passing over it while the AI reads. */
function PhotoPane({ image, reading }) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-[repeating-conic-gradient(#f5f5f5_0_25%,#fafafa_0_50%)] bg-[length:18px_18px]">
      {image && <img src={image} alt="Receipt to record" className={`w-full h-auto max-h-[68dvh] object-contain transition ${reading ? 'saturate-50' : ''}`} />}
      {reading && (
        <>
          <span aria-hidden="true" className="eb-scanline pointer-events-none absolute inset-x-0 h-24 bg-gradient-to-b from-transparent via-[#2a7de1]/25 to-transparent">
            <span className="absolute inset-x-0 bottom-1/2 h-0.5 bg-[#2a7de1] shadow-[0_0_14px_2px_rgba(42,125,225,.7)]" />
          </span>
          <span aria-hidden="true" className="pointer-events-none absolute inset-3 rounded-xl ring-2 ring-[#2a7de1]/40 [mask:linear-gradient(#000_0_0)_top_left/24px_24px_no-repeat,linear-gradient(#000_0_0)_top_right/24px_24px_no-repeat,linear-gradient(#000_0_0)_bottom_left/24px_24px_no-repeat,linear-gradient(#000_0_0)_bottom_right/24px_24px_no-repeat]" />
        </>
      )}
    </div>
  );
}

/** While reading: the three things the AI is doing, ticking off in turn. */
function ReadingSteps() {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setAt((n) => Math.min(n + 1, READING.length - 1)), 1400);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="py-4">
      <div className="flex flex-col items-center text-center">
        <Orb size={96} busy />
        <h2 className="mt-5 text-lg font-semibold text-neutral-900">EduBuddy is reading the receipt</h2>
        <p className="text-sm text-neutral-500">Usually takes a few seconds.</p>
      </div>
      <ol className="mt-7 mx-auto max-w-xs space-y-3">
        {READING.map((label, i) => (
          <li key={label} className={`flex items-center gap-3 text-[14.5px] transition ${i > at ? 'text-neutral-400' : 'text-neutral-800'}`}>
            <span className={`h-6 w-6 rounded-full grid place-items-center ${i < at ? 'bg-emerald-500 text-white' : i === at ? 'bg-[#eef4fb] text-[#005a9c]' : 'bg-neutral-100'}`}>
              {i < at ? <CheckCircle2 className="w-4 h-4" /> : i === at ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            </span>
            {label}
          </li>
        ))}
      </ol>
      <div className="mt-7 space-y-2.5" aria-hidden="true">
        {[70, 92, 55].map((w) => <div key={w} className="h-10 rounded-xl bg-neutral-100 animate-pulse" style={{ width: `${w}%` }} />)}
      </div>
    </div>
  );
}

/** What it was read as: a short row of chips, and a warning when it was hard to read. */
function ReadChips({ read }) {
  if (!read) return null;
  const chips = [
    read.studentName && ['Student', read.studentName],
    read.parentName && ['Parent', read.parentName],
    read.className && ['Class', read.className],
    read.phone && ['Phone', read.phone],
  ].filter(Boolean);
  if (!chips.length) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-violet-700"><Sparkles className="w-3.5 h-3.5" /> Read:</span>
      {chips.map(([k, v]) => (
        <span key={k} className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-1 text-[12px] text-violet-900">
          <span className="text-violet-500">{k}</span> {v}
        </span>
      ))}
      {read.confidence === 'low' && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[12px] font-medium text-amber-800">Hard to read, check carefully</span>}
    </div>
  );
}

function Section({ n, title, children, done }) {
  return (
    <div className="relative pl-10">
      <span className={`absolute left-0 top-0 h-7 w-7 rounded-full grid place-items-center text-[12px] font-bold ${done ? 'bg-emerald-500 text-white' : 'bg-neutral-900 text-white'}`}>
        {done ? <CheckCircle2 className="w-4 h-4" /> : n}
      </span>
      <h3 className="mb-3 pt-0.5 text-[15px] font-semibold text-neutral-900">{title}</h3>
      {children}
    </div>
  );
}

/** The recorded payment, shown as a clean digital receipt. */
function DigitalReceipt({ saved, institute }) {
  const { payment, student, dueAfter } = saved;
  return (
    <div className="relative mx-auto max-w-sm text-left">
      <div className="relative rounded-2xl bg-white ring-1 ring-neutral-200 shadow-[0_24px_50px_-28px_rgba(11,27,54,.45)] overflow-hidden eb-receipt-in">
        <div className="bg-[#0f1f3a] px-5 py-4 text-white">
          <p className="text-[11px] uppercase tracking-widest text-white/50">Fee receipt</p>
          <p className="mt-0.5 pr-24 font-semibold truncate">{institute || 'Your institute'}</p>
        </div>
        <dl className="px-5 py-4 space-y-2.5 text-[14px]">
          {[
            ['Receipt no.', payment.receiptNo],
            ['Student', student.name],
            ['Date', formatDate(payment.date)],
            ['Paid by', payment.mode + (payment.reference ? ` · ${payment.reference}` : '')],
            payment.note && ['For', payment.note],
          ].filter(Boolean).map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-4">
              <dt className="text-neutral-500 shrink-0">{k}</dt>
              <dd className="font-medium text-neutral-900 text-right truncate">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mx-5 border-t-2 border-dashed border-neutral-200" />
        <div className="px-5 py-4 flex items-end justify-between gap-4">
          <div>
            <p className="text-[12px] text-neutral-500">Amount paid</p>
            <p className="text-[1.9rem] leading-none font-semibold tracking-tight tabular-nums text-neutral-900">{formatMoney(payment.amount)}</p>
          </div>
          <p className={`text-right text-[12.5px] font-medium ${dueAfter > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {dueAfter > 0 ? <>{formatMoney(dueAfter)}<br />still due</> : <>Fee paid<br />in full</>}
          </p>
        </div>
        <span aria-hidden="true" className="eb-stamp absolute right-5 top-3.5 rotate-[-12deg] rounded-lg border-[3px] border-emerald-400 px-2.5 py-0.5 text-[17px] font-black tracking-[0.2em] text-emerald-400">PAID</span>
      </div>
    </div>
  );
}

export default function ScanReceipt() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const room = useClassroom();
  const camera = useRef(null);
  const upload = useRef(null);

  const [image, setImage] = useState('');
  const [step, setStep] = useState('pick'); // pick | reading | confirm | saving | done
  const [error, setError] = useState('');
  const [read, setRead] = useState(null);
  const [studentId, setStudentId] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [form, setForm] = useState({ amount: '', date: todayISO(), mode: 'Cash', reference: '', note: '' });
  const [saved, setSaved] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [waState, setWaState] = useState({ busy: false, text: '' });

  const paidBy = (id) => room.payments.filter((p) => p.studentId === id).reduce((sum, p) => sum + (p.amount || 0), 0);
  const matches = useMemo(() => (read ? matchStudents(read, room.students).slice(0, 4) : []), [read, room.students]);
  const student = room.students.find((s) => s.id === studentId) || null;
  const amount = Number(form.amount) || 0;
  const dueBefore = student ? Math.max(0, (student.fee || 0) - paidBy(student.id)) : 0;
  const reference = form.reference.trim();
  const duplicate = reference && room.payments.find((p) => (p.reference || '').trim().toLowerCase() === reference.toLowerCase());
  const allScanned = [...room.payments].filter((p) => p.receiptId).sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)));
  const scanned = allScanned.slice(0, 8);
  const today = todayISO();
  const scannedToday = allScanned.filter((p) => String(p.createdAt || p.date).slice(0, 10) === today);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const reset = () => {
    setImage(''); setStep('pick'); setError(''); setRead(null); setStudentId(''); setChoosing(false); setSaved(null);
    setWaState({ busy: false, text: '' });
    setForm({ amount: '', date: todayISO(), mode: 'Cash', reference: '', note: '' });
  };

  const handleFile = async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) { setError('Please choose a photo or screenshot (JPG, PNG or WebP).'); return; }
    setError('');
    try {
      const data = await photoToDataUrl(file);
      setImage(data);
      setStep('reading');
      const fields = await readReceipt(data);
      setRead(fields);
      if (!fields.isReceipt) setError('This does not look like a payment receipt. Check the details below, or try another photo.');
      setForm({
        amount: fields.amount ? String(fields.amount) : '',
        date: /^\d{4}-\d{2}-\d{2}$/.test(fields.date || '') && fields.date <= todayISO() ? fields.date : todayISO(),
        mode: MODES.includes(fields.mode) ? fields.mode : 'Cash',
        reference: fields.reference || '',
        note: fields.note || '',
      });
      const best = matchStudents(fields, room.students);
      // Pre-select only a clear winner; otherwise the receptionist chooses.
      if (best[0] && best[0].score >= 60 && (!best[1] || best[0].score - best[1].score >= 20)) setStudentId(best[0].student.id);
      setStep('confirm');
    } catch (err) {
      setError(err.message || 'Could not read this receipt.');
      // The photo stays, and the details can still be typed in by hand.
      setRead({ isReceipt: false, studentName: '', parentName: '', phone: '', className: '', amount: 0, date: '', mode: '', reference: '', note: '', confidence: 'low' });
      setStep('confirm');
    }
  };
  const onFile = (e) => { const file = e.target.files?.[0]; e.target.value = ''; handleFile(file); };

  // A screenshot can be pasted straight onto the page while it waits for a receipt.
  useEffect(() => {
    if (step !== 'pick') return undefined;
    const onPaste = (e) => {
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (item) { e.preventDefault(); handleFile(item.getAsFile()); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const confirm = async () => {
    if (!student || !(amount > 0)) return;
    setStep('saving');
    setError('');
    const receiptId = newId();
    const payment = room.addPayment({
      studentId: student.id, amount, date: form.date, mode: form.mode, note: form.note.trim(),
      reference, receiptId, source: 'receipt-scan', createdAt: new Date().toISOString(),
    });
    try {
      await saveReceiptPhoto({ id: receiptId, paymentId: payment.id, studentId: student.id, image, read }, payment);
    } catch (err) {
      // The payment itself is saved by the app either way; only the photo failed.
      setError(`The fee is recorded, but the photo was not stored: ${err.message}`);
    }
    setSaved({ payment, student, dueAfter: Math.max(0, dueBefore - amount) });
    setStep('done');
  };

  const paidShare = student && student.fee ? Math.min(1, (student.fee - dueBefore) / student.fee) : 0;
  const newShare = student && student.fee ? Math.min(1 - paidShare, amount / student.fee) : 0;

  return (
    <div className="min-h-dvh app-canvas">
      <style>{`
        @keyframes eb-scan { 0% { top: -6rem; } 100% { top: 100%; } }
        .eb-scanline { animation: eb-scan 1.8s cubic-bezier(.45,.05,.55,.95) infinite alternate; }
        @keyframes eb-receipt-in { from { opacity: 0; transform: translateY(14px) rotateX(18deg); } to { opacity: 1; transform: none; } }
        .eb-receipt-in { animation: eb-receipt-in .55s cubic-bezier(.2,.8,.2,1) both; transform-origin: top center; }
        @keyframes eb-stamp { 0% { opacity: 0; transform: rotate(-12deg) scale(2.2); } 60% { opacity: 1; transform: rotate(-12deg) scale(.92); } 100% { opacity: 1; transform: rotate(-12deg) scale(1); } }
        .eb-stamp { animation: eb-stamp .45s .45s cubic-bezier(.2,.8,.2,1) both; }
        @media (prefers-reduced-motion: reduce) { .eb-scanline, .eb-receipt-in, .eb-stamp { animation: none; } .eb-scanline { top: 40%; } }
      `}</style>
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
      <main className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-14">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-0.5 text-[11.5px] font-bold text-violet-700"><Sparkles className="w-3.5 h-3.5" /> AI</p>
            <h1 className="mt-1.5 text-[1.6rem] sm:text-[1.9rem] leading-tight font-semibold tracking-tight text-neutral-900">Scan a receipt</h1>
            <p className="mt-0.5 text-sm text-neutral-500">Photo of a receipt or UPI screenshot in, fee entry out. You check it before anything is saved.</p>
          </div>
          {step !== 'pick' ? (
            <button type="button" onClick={reset} className="h-10 px-4 shrink-0 rounded-xl bg-white ring-1 ring-neutral-200 text-sm font-medium text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4" /> New scan
            </button>
          ) : (
            <div className="flex items-center gap-2 text-[13px]">
              <span className="rounded-xl bg-white ring-1 ring-neutral-200 px-3 py-2 text-neutral-600">Today <b className="ml-1 text-neutral-900 tabular-nums">{scannedToday.length}</b> scanned</span>
              <span className="rounded-xl bg-white ring-1 ring-neutral-200 px-3 py-2 text-neutral-600"><b className="text-neutral-900 tabular-nums">{formatMoney(scannedToday.reduce((s, p) => s + (p.amount || 0), 0))}</b> recorded</span>
            </div>
          )}
        </div>

        <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
        <input ref={upload} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onFile} />

        {step === 'pick' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-stretch">
            <section
              className={`${CARD} relative p-3 sm:p-4 transition ${dragging ? 'ring-2 ring-[#005a9c] bg-[#f4f8fd]' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files?.[0]); }}
            >
              <div className="h-full rounded-2xl border-2 border-dashed border-neutral-200 px-6 py-10 sm:py-14 flex flex-col items-center justify-center text-center">
                {/* three kinds of receipt, fanned out */}
                <div className="relative h-32 w-64" aria-hidden="true">
                  <div className="absolute left-2 top-4 h-28 w-20 rounded-lg bg-[#fbf6e6] ring-1 ring-amber-200 -rotate-12 shadow-sm p-2 text-left">
                    <PenLine className="w-3.5 h-3.5 text-amber-700" />
                    <div className="mt-2 space-y-1.5">{[80, 60, 70, 45].map((w) => <div key={w} className="h-1 rounded bg-[#22316a]/30" style={{ width: `${w}%` }} />)}</div>
                    <p className="mt-2 font-semibold text-[11px] text-[#22316a]">₹4,500</p>
                  </div>
                  <div className="absolute right-2 top-4 h-28 w-20 rounded-xl bg-white ring-1 ring-neutral-200 rotate-12 shadow-sm p-2 text-left">
                    <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                    <div className="mt-2 mx-auto h-6 w-6 rounded-full bg-emerald-500 grid place-items-center"><CheckCircle2 className="w-4 h-4 text-white" /></div>
                    <p className="mt-1.5 text-center font-semibold text-[11px] text-neutral-900">₹3,000</p>
                    <div className="mt-1 mx-auto h-1 w-10 rounded bg-neutral-200" />
                  </div>
                  <div className="absolute left-1/2 top-0 -translate-x-1/2 h-32 w-24 rounded-lg bg-white ring-1 ring-neutral-200 shadow-md p-2.5 text-left">
                    <FileText className="w-3.5 h-3.5 text-[#005a9c]" />
                    <div className="mt-2 space-y-1.5">{[90, 70, 85, 60, 75].map((w, i) => <div key={i} className="h-1 rounded bg-neutral-200" style={{ width: `${w}%` }} />)}</div>
                    <div className="mt-2 flex items-center justify-between"><span className="h-1 w-6 rounded bg-neutral-300" /><span className="font-semibold text-[11px] text-neutral-900">₹6,000</span></div>
                    <span className="absolute inset-x-0 top-1/2 h-0.5 bg-[#2a7de1] shadow-[0_0_10px_rgba(42,125,225,.8)]" />
                  </div>
                </div>

                <h2 className="mt-6 text-xl font-semibold text-neutral-900">Drop a receipt photo here</h2>
                <p className="mt-1 text-sm text-neutral-500 max-w-md">Handwritten slips, printed receipts and UPI screenshots all work. You can also paste a screenshot with Ctrl V.</p>
                <div className="mt-6 flex flex-col sm:flex-row justify-center gap-2 w-full sm:w-auto">
                  <button type="button" onClick={() => camera.current?.click()} className="h-12 px-6 rounded-xl bg-[#005a9c] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#1b365d]">
                    <Camera className="w-4 h-4" /> Take photo
                  </button>
                  <button type="button" onClick={() => upload.current?.click()} className="h-12 px-6 rounded-xl bg-white ring-1 ring-neutral-200 text-sm font-semibold text-neutral-800 inline-flex items-center justify-center gap-2 hover:bg-neutral-50">
                    <Upload className="w-4 h-4" /> Upload image
                  </button>
                </div>
                <p className="mt-3 hidden sm:inline-flex items-center gap-1.5 text-[12px] text-neutral-400"><ClipboardPaste className="w-3.5 h-3.5" /> Paste works too</p>
                {error && <p className="mt-4 text-sm font-medium text-rose-600">{error}</p>}
              </div>
            </section>

            <aside className={`${CARD} p-5 sm:p-6`}>
              <h2 className="text-[15px] font-semibold text-neutral-900">How it works</h2>
              <ol className="mt-4 space-y-5">
                {[
                  [ScanLine, 'Add the photo', 'Take it on the phone, or drop a file or screenshot here.'],
                  [Sparkles, 'AI reads it', 'Amount, date, mode, reference, and the student’s name and class.'],
                  [CheckCircle2, 'You check and confirm', 'Pick the right student if needed. Nothing is saved until you confirm.'],
                  [Wallet, 'Fee is updated', 'A receipt number is given and the photo is kept with the payment.'],
                ].map(([Icon, title, text], i, list) => (
                  <li key={title} className="relative flex gap-3.5">
                    {i < list.length - 1 && <span aria-hidden="true" className="absolute left-[17px] top-10 bottom-[-14px] w-px bg-neutral-200" />}
                    <span className="h-9 w-9 shrink-0 rounded-xl grid place-items-center bg-[#eef4fb] text-[#005a9c]"><Icon className="w-[18px] h-[18px]" /></span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold text-neutral-900">{title}</span>
                      <span className="block text-[13px] leading-snug text-neutral-500">{text}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-6 rounded-2xl bg-neutral-50 px-3.5 py-3 text-[12.5px] text-neutral-600">Tip: keep the amount and the name in focus, and avoid shadows on the paper.</p>
            </aside>
          </div>
        )}

        {step !== 'pick' && (
          <div className={`grid grid-cols-1 gap-5 items-start ${step === 'done' ? 'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]' : 'lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]'}`}>
            <section className={`${CARD} p-3 lg:sticky lg:top-5`}>
              <PhotoPane image={image} reading={step === 'reading'} />
              <p className="px-1.5 pt-2.5 pb-0.5 text-[12px] text-neutral-500 flex items-center gap-1.5"><ImageIcon className="w-3.5 h-3.5" /> The photo is kept with the payment.</p>
            </section>

            <section className={`${CARD} p-5 sm:p-6`}>
              {step === 'reading' && <ReadingSteps />}

              {(step === 'confirm' || step === 'saving') && (
                <>
                  <h2 className="text-lg font-semibold text-neutral-900">Check and confirm</h2>
                  <ReadChips read={read} />
                  {error && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{error}</p>}

                  <div className="mt-6 space-y-7">
                    <Section n={1} title="Which student?" done={!!student}>
                      {student ? (
                        <div className="flex items-center gap-3 rounded-2xl bg-[#eef4fb] ring-1 ring-[#cfe0f2] p-3">
                          <Initials name={student.name} className="h-11 w-11 text-sm" />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-neutral-900 truncate">{student.name}</p>
                            <p className="text-xs text-neutral-600 truncate">{describeStudentBatches(student, room.classes)}{student.phone ? ` · ${student.phone}` : ''}</p>
                          </div>
                          <button type="button" onClick={() => { setStudentId(''); setChoosing(true); }} className="h-9 px-3 rounded-lg text-xs font-semibold text-[#005a9c] hover:bg-white">Change</button>
                        </div>
                      ) : (
                        <>
                          {matches.length > 0 && !choosing && (
                            <ul className="space-y-1.5">
                              {matches.map(({ student: s, reasons, score }, i) => (
                                <li key={s.id}>
                                  <button type="button" onClick={() => setStudentId(s.id)} className="group w-full flex items-center gap-3 rounded-2xl ring-1 ring-neutral-200 px-3 py-2.5 text-left hover:ring-[#005a9c]/50 hover:bg-[#f7fafd]">
                                    <Initials name={s.name} className="h-9 w-9 text-xs" />
                                    <span className="min-w-0 flex-1">
                                      <span className="flex items-center gap-2">
                                        <span className="text-sm font-semibold text-neutral-900 truncate">{s.name}</span>
                                        {i === 0 && score >= 40 && <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700">Best match</span>}
                                      </span>
                                      <span className="block text-xs text-neutral-500 truncate">{describeStudentBatches(s, room.classes)} · {reasons.join(', ')}</span>
                                    </span>
                                    <span className="text-xs font-semibold text-[#005a9c] inline-flex items-center gap-1">Choose <ArrowRight className="w-3.5 h-3.5 transition group-hover:translate-x-0.5" /></span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          {matches.length === 0 && !choosing && <p className="text-sm text-neutral-500">No student matched the name on the receipt. Choose the student:</p>}
                          {choosing || matches.length === 0
                            ? <StudentPicker students={room.students} classes={room.classes} onPick={(s) => { setStudentId(s.id); setChoosing(false); }} />
                            : <button type="button" onClick={() => setChoosing(true)} className="mt-2 text-sm font-medium text-[#005a9c] hover:underline">Someone else…</button>}
                        </>
                      )}
                    </Section>

                    <Section n={2} title="Payment details" done={amount > 0}>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-neutral-500">Amount</span>
                        <span className="relative block">
                          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-semibold text-neutral-400">₹</span>
                          <input className="w-full h-16 pl-10 pr-4 rounded-2xl bg-white ring-1 ring-neutral-200 text-[1.9rem] font-semibold tracking-tight tabular-nums text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#005a9c]/40"
                            inputMode="decimal" value={form.amount} onChange={set('amount')} aria-label="Amount" placeholder="0" />
                        </span>
                      </label>
                      <div className="mt-3">
                        <span className="mb-1 block text-xs font-medium text-neutral-500">Paid by</span>
                        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Payment mode">
                          {MODES.map((m) => (
                            <button key={m} type="button" role="radio" aria-checked={form.mode === m} onClick={() => setForm((f) => ({ ...f, mode: m }))}
                              className={`h-9 px-3.5 rounded-xl text-[13px] font-medium transition ${form.mode === m ? 'bg-neutral-900 text-white' : 'bg-white ring-1 ring-neutral-200 text-neutral-700 hover:bg-neutral-50'}`}>
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block"><span className="mb-1 block text-xs font-medium text-neutral-500">Date</span>
                          <input className={field} type="date" max={todayISO()} value={form.date} onChange={set('date')} aria-label="Payment date" /></label>
                        <label className="block"><span className="mb-1 block text-xs font-medium text-neutral-500">Receipt / UPI ref.</span>
                          <input className={field} value={form.reference} onChange={set('reference')} aria-label="Reference" placeholder="Optional" /></label>
                        <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-medium text-neutral-500">For</span>
                          <input className={field} value={form.note} onChange={set('note')} placeholder="e.g. November fee" aria-label="Note" /></label>
                      </div>
                      {duplicate && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />A payment with this reference is already recorded ({duplicate.receiptNo}, {formatMoney(duplicate.amount)} on {formatDate(duplicate.date)}). Make sure this is not the same receipt.</p>}
                    </Section>

                    {student && (
                      <div className="rounded-2xl bg-neutral-50 p-4">
                        <div className="flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="text-neutral-500">Fee for {student.name.split(' ')[0]}</span>
                          <span className="font-semibold text-neutral-900 tabular-nums">{formatMoney(student.fee || 0)}</span>
                        </div>
                        <div className="mt-2.5 h-3 rounded-full bg-white ring-1 ring-neutral-200 overflow-hidden flex" aria-hidden="true">
                          <span className="h-full bg-[#005a9c]" style={{ width: `${paidShare * 100}%` }} />
                          <span className="h-full bg-emerald-500 border-l-2 border-white" style={{ width: `${newShare * 100}%` }} />
                        </div>
                        <dl className="mt-3 grid grid-cols-3 gap-2 text-[12.5px]">
                          <div><dt className="flex items-center gap-1.5 text-neutral-500"><span className="h-2 w-2 rounded-sm bg-[#005a9c]" />Paid before</dt><dd className="font-semibold tabular-nums">{formatMoney((student.fee || 0) - dueBefore)}</dd></div>
                          <div><dt className="flex items-center gap-1.5 text-neutral-500"><span className="h-2 w-2 rounded-sm bg-emerald-500" />This receipt</dt><dd className="font-semibold tabular-nums">{formatMoney(amount)}</dd></div>
                          <div className="text-right"><dt className="text-neutral-500">Due after</dt><dd className={`font-semibold tabular-nums ${dueBefore - amount <= 0 ? 'text-emerald-700' : 'text-neutral-900'}`}>{formatMoney(Math.max(0, dueBefore - amount))}</dd></div>
                        </dl>
                        {amount > dueBefore && amount > 0 && <p className="mt-2 text-xs text-amber-700">This is {formatMoney(amount - dueBefore)} more than what is due.</p>}
                      </div>
                    )}
                  </div>

                  <button type="button" onClick={confirm} disabled={!student || !(amount > 0) || step === 'saving'}
                    className="mt-6 w-full h-13 py-3.5 rounded-2xl bg-[#005a9c] text-white text-[15px] font-semibold hover:bg-[#1b365d] disabled:opacity-40 inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_-12px_rgba(0,90,156,.7)]">
                    {step === 'saving' ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</> : <><CheckCircle2 className="w-4 h-4" /> Confirm and record {amount > 0 ? formatMoney(amount) : 'payment'}</>}
                  </button>
                  {(!student || !(amount > 0)) && <p className="mt-2 text-center text-[12px] text-neutral-400">{!student ? 'Choose the student to continue.' : 'Enter the amount to continue.'}</p>}
                </>
              )}

              {step === 'done' && saved && (
                <div className="py-2 sm:py-4 text-center">
                  <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[13px] font-semibold text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Recorded</p>
                  <h2 className="mt-3 text-xl font-semibold text-neutral-900">{formatMoney(saved.payment.amount)} recorded for {saved.student.name}</h2>
                  <p className="mt-1 mb-6 text-sm text-neutral-500">The fee and the student’s balance are updated.</p>
                  <DigitalReceipt saved={saved} institute={room.institute?.name || room.school} />
                  {error && <p className="mt-4 text-sm text-amber-700">{error}</p>}
                  {waState.text && <p className="mt-3 text-sm text-neutral-600">{waState.text}</p>}
                  <div className="mt-7 flex flex-col sm:flex-row justify-center gap-2">
                    <button
                      type="button"
                      disabled={waState.busy}
                      onClick={async () => {
                        setWaState({ busy: true, text: '' });
                        const res = await sendWhatsApp({ kind: 'fee_receipt', paymentId: saved.payment.id });
                        setWaState({ busy: false, text: res.statusText });
                      }}
                      className="h-11 px-5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" /> {waState.busy ? 'Sending…' : 'Send receipt on WhatsApp'}
                    </button>
                    <button type="button" onClick={reset} className="h-11 px-5 rounded-xl bg-[#005a9c] text-white text-sm font-semibold hover:bg-[#1b365d] inline-flex items-center justify-center gap-2"><ScanLine className="w-4 h-4" /> Scan next receipt</button>
                    <button type="button" onClick={() => navigate('/fees')} className="h-11 px-5 rounded-xl bg-white ring-1 ring-neutral-200 text-sm font-semibold text-neutral-800 hover:bg-neutral-50">Open fees</button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {scanned.length > 0 && (
          <section className="mt-8">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="text-base font-semibold text-neutral-900">Recently scanned</h2>
              <button type="button" onClick={() => navigate('/fees')} className="text-sm text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1">All fees <ArrowRight className="w-4 h-4" /></button>
            </div>
            <ul className={`${CARD} divide-y divide-neutral-100 overflow-hidden`}>
              {scanned.map((p) => {
                const s = room.students.find((x) => x.id === p.studentId);
                return (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-neutral-50/60">
                    <Initials name={s?.name || '?'} className="h-9 w-9 text-xs" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-neutral-900 truncate">{s?.name || 'Deleted student'}</span>
                      <span className="block text-xs text-neutral-500 truncate">{p.receiptNo} · {formatDate(p.date)}</span>
                    </span>
                    <span className="hidden sm:inline-flex rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11.5px] font-medium text-neutral-600">{p.mode}</span>
                    <span className="w-24 text-right font-semibold tabular-nums">{formatMoney(p.amount)}</span>
                    <button type="button" onClick={() => setViewing(p.receiptId)} className="h-8 px-2.5 rounded-lg text-xs font-medium text-[#005a9c] hover:bg-[#eef4fb] inline-flex items-center gap-1"><ImageIcon className="w-3.5 h-3.5" /> Photo</button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
      {viewing && <ReceiptPhoto receiptId={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
