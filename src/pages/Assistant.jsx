import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CalendarCheck, CalendarX, Check, CheckCircle2, ChevronDown, CircleHelp, ClipboardList, Copy,
  EllipsisVertical, Forward, Inbox, Layers, Loader2, LogOut, MessageCircle, MessageCircleMore, Mic, PanelLeft, Pencil,
  Plus, Receipt, Search, Send, Square, Trash2, Trophy, UserPlus, Wallet, X, XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Markdown } from '../components/Markdown';
import { LogoMark } from '../components/Logo';
import { Initials } from '../components/ui';
import { useClassroom, todayISO } from '../services/classroom';
import { getToken } from '../services/cloud';
import { homeFor } from '../services/roles';

/* ───────── server ───────── */

async function api(op, payload = {}) {
  const res = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ op, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

/** Sends a message and calls onEvent for each streamed line: chat, tool, text, action, error, done. */
async function stream(payload, onEvent, signal) {
  const res = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ op: 'send', ...payload }),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, cut).trim();
      buffer = buffer.slice(cut + 1);
      if (line) { try { onEvent(JSON.parse(line)); } catch { /* ignore a broken line */ } }
    }
  }
}

/* ───────── confirmed actions run through the app's own store ───────── */

function applyAction(room, action) {
  const p = action.payload || {};
  switch (action.type) {
    case 'add_student': {
      const ok = room.addStudent({ name: p.name, className: p.className, batches: p.batches, phone: p.phone, fee: p.fee, feeDate: p.feeDate, medium: p.medium });
      return ok ? { ok, note: `Added ${p.name} to ${p.className}${p.batches?.length ? ` (${p.batches.join(', ')})` : ''}` } : { ok, note: 'You cannot add a student to this batch.' };
    }
    case 'update_student': {
      const ok = room.updateStudent(p.studentId, p.patch);
      return ok ? { ok, note: 'Student updated' } : { ok, note: 'This student was not found any more.' };
    }
    case 'record_payment': {
      if (room.isTeacher) return { ok: false, note: 'Teachers cannot record fees.' };
      const saved = room.addPayment({ studentId: p.studentId, amount: p.amount, date: p.date, mode: p.mode, note: p.note || '', source: 'assistant', createdAt: new Date().toISOString() });
      return saved ? { ok: true, note: `Receipt ${saved.receiptNo}` } : { ok: false, note: 'The payment could not be recorded.' };
    }
    case 'add_lead':
      room.addLead({ name: p.name, phone: p.phone, className: p.className, source: p.source, note: p.note, followUp: p.followUp, status: 'new', createdAt: todayISO() });
      return { ok: true, note: 'Inquiry saved' };
    case 'mark_attendance':
      if (room.isReceptionist) return { ok: false, note: 'The front desk cannot mark attendance.' };
      room.markBatch(p.date, p.className, p.section, p.presentIds || [], 'P');
      room.markBatch(p.date, p.className, p.section, p.absentIds || [], 'A');
      return { ok: true, note: `${(p.presentIds || []).length} present, ${(p.absentIds || []).length} absent` };
    case 'create_batch':
      if (room.isReceptionist) return { ok: false, note: 'The front desk cannot create batches.' };
      room.saveBatch(p);
      return { ok: true, note: `Batch ${p.className} ${p.section} saved` };
    case 'save_test': {
      const id = room.saveTest({ title: p.title, className: p.className, section: p.section, subject: p.subject, date: p.date, maxMarks: p.maxMarks, scores: p.scores });
      return id ? { ok: true, note: 'Marks saved' } : { ok: false, note: 'You cannot enter marks for this batch.' };
    }
    default:
      return { ok: false, note: 'Unknown action.' };
  }
}

/* ───────── what each role sees ───────── */

const CARDS = {
  admin: [
    { icon: Trophy, title: 'Top performers', text: 'Top 10 students by test marks.', prompt: 'Show the top 10 students by test average.' },
    { icon: CalendarX, title: 'Attendance watch', text: 'Most classes missed this month.', prompt: 'Which 10 students missed the most classes this month?' },
    { icon: Wallet, title: 'Fee dues', text: 'Overdue fees, biggest first.', prompt: 'Which students have fees overdue? Sort by amount.' },
  ],
  teacher: [
    { icon: Trophy, title: 'Top performers', text: 'Best scores in your batches.', prompt: 'Show the top 10 students in my batches by test average.' },
    { icon: CalendarX, title: 'Absent today', text: 'Who did not come to your classes.', prompt: 'Who was absent today in my batches?' },
    { icon: ClipboardList, title: 'Needs attention', text: 'Attendance below 75% or low marks.', prompt: 'Which students in my batches have attendance below 75% or a test average below 40%?' },
  ],
  receptionist: [
    { icon: Wallet, title: 'Fee dues', text: 'Overdue fees, biggest first.', prompt: 'Which students have fees overdue? Sort by amount.' },
    { icon: Receipt, title: 'Collected today', text: 'Today\'s fee collection by mode.', prompt: 'How much fee was collected today, by payment mode?' },
    { icon: Inbox, title: 'Follow-ups', text: 'Inquiries to call back today.', prompt: 'Which inquiries need a follow-up today?' },
  ],
};

const ACTIONS = [
  { icon: UserPlus, label: 'Add a student', prompt: 'Add a new student: name , class , batch , parent phone ' },
  { icon: Receipt, label: 'Record a fee', prompt: 'Record fee: student , amount , mode ', roles: ['admin', 'receptionist'] },
  { icon: Inbox, label: 'New inquiry', prompt: 'New inquiry: name , phone , class , note ' },
  { icon: CalendarCheck, label: 'Mark attendance', prompt: 'Mark attendance for today: class , batch , absent: ', roles: ['admin', 'teacher'] },
  { icon: ClipboardList, label: 'Enter test marks', prompt: 'Save test marks: test name , class , batch , out of , marks: ', roles: ['admin', 'teacher'] },
  { icon: Layers, label: 'Create a batch', prompt: 'Create a batch: class , batch name , subject , days , time , monthly fee ', roles: ['admin', 'teacher'] },
];

const LANGUAGES = [
  { id: 'auto', label: 'Auto language', short: 'Auto', hint: 'Replies the way you write' },
  { id: 'en', label: 'English', hint: '' },
  { id: 'hi', label: 'हिन्दी', hint: 'Hindi' },
  { id: 'hinglish', label: 'Hinglish', hint: 'Hindi in English letters' },
];

const ROLE_NAMES = { admin: 'Institute admin', teacher: 'Teacher', receptionist: 'Front desk' };
const BACK_LABELS = { admin: 'Back to Dashboard', teacher: 'Back to My batches', receptionist: 'Back to Front desk' };

const TIPS = [
  'Top 10 students by marks in Class 10 Science',
  'Is mahine sabse zyada absent kaun raha?',
  'Tell me everything about Riya Sharma',
  'How much fee is pending in Class 9?',
  'Add Priya Das to Class 10 Maths batch, phone 98765 43210',
  'Mark attendance for Class 10 A today, Aman absent',
];

/* ───────── small pieces ───────── */

function Orb({ size = 112, busy = false }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span className="eb-orb-glow" />
      <span className={`eb-orb block h-full w-full ${busy ? 'is-busy' : ''}`} />
    </span>
  );
}

/** A small menu that closes on outside click or Escape. */
function Menu({ open, onClose, className = '', children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    // Clicks on the menu or on its own button (same wrapper) are not "outside".
    const down = (e) => { if (ref.current && !ref.current.parentElement.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    const timer = setTimeout(() => document.addEventListener('mousedown', down), 0);
    document.addEventListener('keydown', key);
    return () => { clearTimeout(timer); document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div ref={ref} role="menu" className={`absolute z-40 min-w-56 rounded-2xl bg-white/95 backdrop-blur-xl p-1.5 shadow-[0_18px_50px_-12px_rgba(15,23,42,0.25)] ring-1 ring-neutral-200/80 ${className}`}>
      {children}
    </div>
  );
}

function MenuItem({ icon: Icon, label, hint, onClick, active, danger }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={`w-full flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition ${danger ? 'text-rose-600 hover:bg-rose-50' : 'text-neutral-800 hover:bg-neutral-100'}`}>
      {Icon && <Icon className="w-4 h-4 shrink-0 text-neutral-500" />}
      <span className="flex-1 min-w-0">
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
      </span>
      {active && <Check className="w-4 h-4 text-[#4f46e5]" />}
    </button>
  );
}

function ActionCard({ action, busy, onConfirm, onCancel }) {
  const done = action.status === 'done';
  const failed = action.status === 'failed';
  const cancelled = action.status === 'cancelled';
  return (
    <div className={`mt-3 rounded-2xl bg-white ring-1 overflow-hidden shadow-[0_8px_30px_-16px_rgba(15,23,42,0.25)] ${done ? 'ring-emerald-200' : failed ? 'ring-rose-200' : 'ring-neutral-200'}`}>
      <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-neutral-100">
        <p className="text-sm font-semibold text-neutral-900 truncate">{action.title}</p>
        {done && <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Saved</span>}
        {cancelled && <span className="shrink-0 text-xs font-semibold text-neutral-500">Cancelled</span>}
        {failed && <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-rose-700"><XCircle className="w-4 h-4" /> Failed</span>}
        {action.status === 'pending' && <span className="shrink-0 h-6 px-2 rounded-full bg-[#eef0fd] text-[#4338ca] text-[11px] font-semibold grid place-items-center">Needs your OK</span>}
      </div>
      <dl className="px-4 py-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {(action.lines || []).map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-neutral-500 whitespace-nowrap">{label}</dt>
            <dd className="text-neutral-900 font-medium break-words">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
      {(action.warnings || []).length > 0 && (
        <div className="mx-4 mb-3 rounded-xl bg-amber-50 text-amber-800 text-xs px-3 py-2 space-y-1">
          {action.warnings.map((w) => <p key={w} className="flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />{w}</p>)}
        </div>
      )}
      {(done || failed) && action.note && <p className={`px-4 pb-3 text-xs ${failed ? 'text-rose-700' : 'text-neutral-500'}`}>{action.note}</p>}
      {action.status === 'pending' && (
        <div className="px-4 pb-4 flex gap-2">
          <button type="button" onClick={onConfirm} disabled={busy}
            className="h-10 px-5 rounded-full bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
            <Check className="w-4 h-4" /> Confirm
          </button>
          <button type="button" onClick={onCancel} disabled={busy}
            className="h-10 px-5 rounded-full ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 text-sm font-semibold text-neutral-700 disabled:opacity-40">
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

function Typing() {
  return (
    <span className="inline-flex gap-1 py-2" aria-label="Thinking">
      {[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 rounded-full bg-neutral-400 animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />)}
    </span>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" aria-label="Copy reply"
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}
      className="h-7 px-2 rounded-lg text-xs text-neutral-400 hover:text-neutral-700 hover:bg-white/80 inline-flex items-center gap-1">
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/* ───────── sidebar ───────── */

function Sidebar({ user, chats, activeId, onOpen, onNew, onDelete, onCollapse, onSignOut, mobile }) {
  const [query, setQuery] = useState('');
  const shown = chats.filter((c) => !query.trim() || (c.title || '').toLowerCase().includes(query.trim().toLowerCase()));
  const name = user?.user_metadata?.full_name || 'You';
  return (
    <div className="h-full flex flex-col rounded-[28px] bg-white shadow-[0_10px_40px_-16px_rgba(15,23,42,0.18)] ring-1 ring-black/[0.04]">
      <div className="flex items-center justify-between px-5 pt-5">
        <Link to={homeFor(user)} className="inline-flex items-center gap-2.5" title="Back to EduBuddy">
          <LogoMark className="h-10 w-10 rounded-xl" />
          <span className="text-[15px] font-bold tracking-tight text-neutral-900">Ask EduBuddy</span>
        </Link>
        <button type="button" onClick={onCollapse} className="h-9 w-9 grid place-items-center rounded-xl text-neutral-500 hover:bg-neutral-100" aria-label={mobile ? 'Close chats' : 'Hide sidebar'}>
          {mobile ? <X className="w-5 h-5" /> : <PanelLeft className="w-5 h-5" />}
        </button>
      </div>

      <div className="px-4 pt-6 space-y-2.5">
        <button type="button" onClick={onNew}
          className="w-full h-12 rounded-2xl bg-[#eef0fd] hover:bg-[#e4e7fc] text-[#4338ca] text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition">
          <Plus className="w-5 h-5" /> New Chat
        </button>
        <label className="relative block">
          <Search className="w-[18px] h-[18px] text-neutral-500 absolute left-4 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats.."
            style={{ boxShadow: 'none' }}
            className="w-full h-12 pl-11 pr-3 rounded-2xl bg-neutral-50 hover:bg-neutral-100 focus:bg-white focus:ring-2 focus:ring-[#c7d2fe] text-sm placeholder:text-neutral-500 outline-none transition" />
        </label>
      </div>

      <div className="mt-4 border-t border-neutral-100" />
      <p className="px-5 pt-4 pb-2 text-xs font-medium text-neutral-500">All Chats</p>
      <ul className="flex-1 overflow-y-auto px-3 space-y-1">
        {shown.map((c) => {
          const active = c.id === activeId;
          return (
            <li key={c.id} className="group relative">
              <button type="button" onClick={() => onOpen(c.id)}
                className={`w-full flex items-center gap-3 rounded-2xl pl-3 pr-9 py-3 text-left text-sm transition ${active ? 'bg-white ring-1 ring-neutral-200 shadow-[0_4px_18px_-8px_rgba(15,23,42,0.2)] text-neutral-900' : 'text-neutral-700 hover:bg-neutral-50'}`}>
                {active ? <MessageCircleMore className="w-5 h-5 shrink-0 fill-neutral-900 text-white" /> : <MessageCircle className="w-5 h-5 shrink-0 text-neutral-500" />}
                <span className="truncate">{c.title || 'Untitled chat'}</span>
              </button>
              <button type="button" onClick={() => onDelete(c)} aria-label={`Delete chat ${c.title}`}
                className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 grid place-items-center rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 opacity-0 group-hover:opacity-100 focus:opacity-100">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          );
        })}
        {!shown.length && <li className="px-3 py-4 text-xs text-neutral-400">{chats.length ? 'No chats match.' : 'Your chats will appear here.'}</li>}
      </ul>

      <div className="p-3 space-y-2">
        <Link to={homeFor(user)}
          className="w-full h-11 px-4 rounded-2xl bg-neutral-50 hover:bg-neutral-100 text-sm font-semibold text-neutral-800 inline-flex items-center gap-2.5 transition">
          <ArrowLeft className="w-[18px] h-[18px]" /> {BACK_LABELS[user?.role] || 'Back to the app'}
        </Link>
        <div className="flex items-center gap-3 rounded-2xl ring-1 ring-neutral-100 bg-white shadow-[0_4px_18px_-10px_rgba(15,23,42,0.18)] p-3">
          <Initials name={name} className="h-11 w-11 text-sm" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-neutral-900 truncate">{name}</p>
            <p className="text-xs text-neutral-500">{ROLE_NAMES[user?.role] || 'Staff'}</p>
          </div>
          <button type="button" onClick={onSignOut} className="h-9 w-9 grid place-items-center rounded-xl text-neutral-500 hover:bg-neutral-100" aria-label="Sign out" title="Sign out">
            <LogOut className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────── page ───────── */

const SpeechRecognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export default function Assistant() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const room = useClassroom();
  const role = user?.role === 'teacher' ? 'teacher' : user?.role === 'receptionist' ? 'receptionist' : 'admin';
  const firstName = String(user?.user_metadata?.full_name || '').split(' ')[0];

  const [chats, setChats] = useState([]);
  const [chatId, setChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const [acting, setActing] = useState(null);
  const [sidebar, setSidebar] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState('');
  const [listening, setListening] = useState(false);
  const [toast, setToast] = useState('');
  const [language, setLanguage] = useState(() => {
    try { return localStorage.getItem('eb_assistant_lang') || 'auto'; } catch { return 'auto'; }
  });

  const abortRef = useRef(null);
  const textareaRef = useRef(null);
  const scrollRef = useRef(null);
  const stick = useRef(true);
  const syncRef = useRef(room.syncState);
  const lastAction = useRef(0);
  const recognition = useRef(null);
  syncRef.current = room.syncState;

  const closeMenu = useCallback(() => setMenu(''), []);
  const refreshChats = useCallback(() => api('chats').then((r) => setChats(r.chats || [])).catch(() => {}), []);
  useEffect(() => { refreshChats(); }, [refreshChats]);
  useEffect(() => { try { localStorage.setItem('eb_assistant_lang', language); } catch { /* private mode */ } }, [language]);

  // Keep the newest message in view while it streams, unless the user scrolled up to read.
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 160;
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // The message box grows with its text.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input, messages.length]);

  const flash = (text) => { setToast(text); setTimeout(() => setToast(''), 1800); };
  const patchLast = (fn) => setMessages((list) => list.map((m, i) => (i === list.length - 1 ? fn(m) : m)));
  const focusBox = (at) => setTimeout(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    if (at != null) el.setSelectionRange(at, at);
  }, 0);

  const newChat = () => {
    abortRef.current?.abort();
    setChatId(null);
    setMessages([]);
    setError('');
    setDrawer(false);
    focusBox();
  };

  const openChat = async (id) => {
    if (busy) abortRef.current?.abort();
    setDrawer(false);
    setOpening(true);
    setError('');
    try {
      const r = await api('chat', { id });
      setChatId(r.chat.id);
      setMessages(r.chat.messages || []);
      stick.current = true;
    } catch (err) {
      setError(err.message);
    } finally {
      setOpening(false);
    }
  };

  const deleteChat = async (chat) => {
    if (!confirm(`Delete the chat "${chat.title}"?`)) return;
    await api('delete', { id: chat.id }).catch(() => {});
    if (chat.id === chatId) newChat();
    refreshChats();
  };

  const renameChat = async () => {
    setMenu('');
    const current = chats.find((c) => c.id === chatId)?.title || '';
    const title = prompt('Name this chat', current);
    if (!title || !title.trim() || title.trim() === current) return;
    try {
      await api('rename', { id: chatId, title: title.trim() });
      setChats((list) => list.map((c) => (c.id === chatId ? { ...c, title: title.trim() } : c)));
    } catch (err) { setError(err.message); }
  };

  const shareChat = async () => {
    const title = chats.find((c) => c.id === chatId)?.title || 'Ask EduBuddy';
    const text = [title, '', ...messages.map((m) => `${m.role === 'user' ? 'You' : 'EduBuddy'}: ${m.text || ''}`.trim())].join('\n\n');
    if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) {
      try { await navigator.share({ title, text }); return; } catch { /* cancelled */ }
    }
    try { await navigator.clipboard.writeText(text); flash('Chat copied'); } catch { flash('Could not copy'); }
  };

  // Changes confirmed a moment ago are saved before the assistant reads the data again.
  const waitForSaves = async () => {
    const since = Date.now() - lastAction.current;
    if (since < 1200) await new Promise((r) => setTimeout(r, 1200 - since));
    for (let i = 0; i < 25 && syncRef.current === 'saving'; i += 1) await new Promise((r) => setTimeout(r, 200));
  };

  const send = async (text = input) => {
    const message = text.trim();
    if (!message || busy) return;
    recognition.current?.stop();
    setInput('');
    setError('');
    setBusy(true);
    stick.current = true;
    setMessages((list) => [...list,
      { id: `u${Date.now()}`, role: 'user', text: message },
      { id: `a${Date.now()}`, role: 'assistant', text: '', tools: [], actions: [], streaming: true }]);
    const controller = new AbortController();
    abortRef.current = controller;
    let isNew = !chatId;
    try {
      await waitForSaves();
      await stream({ chatId, message, language }, (ev) => {
        if (ev.t === 'chat') { setChatId(ev.id); if (isNew) { isNew = false; setChats((c) => [{ id: ev.id, title: ev.title }, ...c.filter((x) => x.id !== ev.id)]); } }
        else if (ev.t === 'text') patchLast((m) => ({ ...m, text: m.text + ev.d }));
        else if (ev.t === 'tool') patchLast((m) => ({ ...m, tools: [...(m.tools || []), ev.label] }));
        else if (ev.t === 'action') patchLast((m) => ({ ...m, actions: [...(m.actions || []), ev.action] }));
        else if (ev.t === 'error') patchLast((m) => ({ ...m, error: ev.message }));
        else if (ev.t === 'done') patchLast((m) => ({ ...m, id: ev.messageId || m.id }));
      }, controller.signal);
    } catch (err) {
      if (err.name !== 'AbortError') patchLast((m) => ({ ...m, error: err.message }));
    } finally {
      patchLast((m) => ({ ...m, streaming: false, text: m.text || (controller.signal.aborted && !m.actions?.length ? '_Stopped._' : m.text) }));
      setBusy(false);
      abortRef.current = null;
      refreshChats();
    }
  };

  // A question typed on the dashboard arrives with the page and is sent once.
  const askedFromDashboard = useRef(false);
  useEffect(() => {
    const ask = location.state?.ask;
    if (!ask || askedFromDashboard.current) return;
    askedFromDashboard.current = true;
    navigate(location.pathname, { replace: true, state: null });
    send(ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const decide = async (msgIndex, action, confirmIt) => {
    setActing(action.id);
    let status = 'cancelled';
    let note = '';
    if (confirmIt) {
      try {
        const r = applyAction(room, action);
        status = r.ok ? 'done' : 'failed';
        note = r.note;
        lastAction.current = Date.now();
      } catch (err) {
        status = 'failed';
        note = err.message;
      }
    }
    setMessages((list) => list.map((m, i) => (i !== msgIndex ? m : {
      ...m, actions: m.actions.map((a) => (a.id === action.id ? { ...a, status, note } : a)),
    })));
    if (chatId) await api('action', { chatId, actionId: action.id, status, note }).catch(() => {});
    setActing(null);
  };

  const fillTemplate = (prompt) => {
    setMenu('');
    setInput(prompt);
    focusBox(prompt.indexOf(' ,') + 1 || prompt.length);
  };

  const toggleVoice = () => {
    if (!SpeechRecognition) return;
    if (listening) { recognition.current?.stop(); return; }
    const rec = new SpeechRecognition();
    rec.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    const before = input ? `${input.trim()} ` : '';
    rec.onresult = (e) => {
      const said = [...e.results].map((r) => r[0].transcript).join('');
      setInput(before + said);
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed') flash('Allow the microphone to speak your question'); };
    rec.onend = () => { setListening(false); recognition.current = null; focusBox(); };
    recognition.current = rec;
    setListening(true);
    rec.start();
  };
  useEffect(() => () => recognition.current?.abort(), []);

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const doSignOut = async () => { await signOut(); navigate('/login'); };
  const empty = messages.length === 0 && !opening;
  const lang = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
  const actions = ACTIONS.filter((a) => !a.roles || a.roles.includes(role));
  const pendingCount = messages.reduce((n, m) => n + (m.actions || []).filter((a) => a.status === 'pending').length, 0);
  const chatTitle = chats.find((c) => c.id === chatId)?.title;

  const composer = (
    <div className="eb-rainbow rounded-[28px] bg-white shadow-[0_18px_50px_-24px_rgba(15,23,42,0.35)]">
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="px-4 sm:px-6 pt-4 pb-3">
        <textarea ref={textareaRef} rows={empty ? 2 : 1} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown}
          placeholder={listening ? 'Listening…' : 'Ask Anything...'} style={{ boxShadow: 'none' }} aria-label="Message"
          className="w-full resize-none bg-transparent text-[16px] leading-7 text-neutral-900 placeholder:text-neutral-500 outline-none max-h-52" />
        <div className="mt-2 flex items-center gap-2">
          <div className="relative">
            <button type="button" onClick={() => setMenu(menu === 'actions' ? '' : 'actions')} aria-label="Quick actions" aria-expanded={menu === 'actions'}
              className="h-11 w-11 grid place-items-center rounded-full bg-neutral-50 hover:bg-neutral-100 text-neutral-800 transition">
              <Plus className="w-5 h-5" />
            </button>
            <Menu open={menu === 'actions'} onClose={closeMenu} className={empty ? 'top-12 left-0' : 'bottom-12 left-0'}>
              <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">Quick actions</p>
              {actions.map((a) => <MenuItem key={a.label} icon={a.icon} label={a.label} onClick={() => fillTemplate(a.prompt)} />)}
            </Menu>
          </div>
          <div className="relative">
            <button type="button" onClick={() => setMenu(menu === 'lang' ? '' : 'lang')} aria-expanded={menu === 'lang'} aria-label="Reply language"
              className="h-11 px-3 sm:px-4 rounded-full bg-neutral-50 hover:bg-neutral-100 text-[15px] text-neutral-900 inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap transition">
              <span className="sm:hidden">{lang.short || lang.label}</span><span className="hidden sm:inline">{lang.label}</span> <ChevronDown className="w-4 h-4" />
            </button>
            <Menu open={menu === 'lang'} onClose={closeMenu} className={empty ? 'top-12 left-0' : 'bottom-12 left-0'}>
              <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">Reply in</p>
              {LANGUAGES.map((l) => <MenuItem key={l.id} label={l.label} hint={l.hint} active={l.id === language} onClick={() => { setLanguage(l.id); setMenu(''); }} />)}
            </Menu>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {SpeechRecognition && (
              <button type="button" onClick={toggleVoice} aria-label={listening ? 'Stop listening' : 'Speak your question'} aria-pressed={listening}
                className={`h-11 w-11 grid place-items-center rounded-full ring-1 transition ${listening ? 'bg-rose-50 ring-rose-200 text-rose-600 animate-pulse' : 'bg-white ring-neutral-200 text-neutral-800 hover:bg-neutral-50'}`}>
                <Mic className="w-5 h-5" />
              </button>
            )}
            {busy ? (
              <button type="button" onClick={() => abortRef.current?.abort()} aria-label="Stop"
                className="h-11 w-[84px] grid place-items-center rounded-full bg-neutral-950 text-white">
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button type="submit" disabled={!input.trim()} aria-label="Send"
                className="h-11 w-[84px] grid place-items-center rounded-full bg-neutral-950 hover:bg-neutral-800 text-white disabled:cursor-not-allowed transition">
                <Send className="w-5 h-5 -rotate-12" />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );

  return (
    <div className="eb-aurora fixed inset-0 flex overflow-hidden text-neutral-900">
      {/* Sidebar (desktop) */}
      {sidebar && (
        <aside className="hidden md:block w-[320px] shrink-0 p-3 pr-0">
          <Sidebar user={user} chats={chats} activeId={chatId} onOpen={openChat} onNew={newChat} onDelete={deleteChat}
            onCollapse={() => setSidebar(false)} onSignOut={doSignOut} />
        </aside>
      )}
      {/* Sidebar (phone) */}
      {drawer && (
        <div className="md:hidden fixed inset-0 z-50">
          <button type="button" aria-label="Close chats" className="absolute inset-0 bg-neutral-900/30 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-[320px] max-w-[88vw] p-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <Sidebar mobile user={user} chats={chats} activeId={chatId} onOpen={openChat} onNew={newChat} onDelete={deleteChat}
              onCollapse={() => setDrawer(false)} onSignOut={doSignOut} />
          </div>
        </div>
      )}

      <main className="relative flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="flex items-center gap-2 px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-2">
          <button type="button" onClick={() => setDrawer(true)} className="md:hidden h-11 w-11 grid place-items-center rounded-full bg-white/80 ring-1 ring-black/5 text-neutral-700" aria-label="Open chats">
            <PanelLeft className="w-5 h-5" />
          </button>
          {!sidebar && (
            <>
              <button type="button" onClick={() => setSidebar(true)} className="hidden md:grid h-11 w-11 place-items-center rounded-full bg-white/80 ring-1 ring-black/5 text-neutral-700 hover:bg-white" aria-label="Show sidebar">
                <PanelLeft className="w-5 h-5" />
              </button>
              <button type="button" onClick={newChat} className="hidden md:inline-flex h-11 px-4 rounded-full bg-white/80 ring-1 ring-black/5 text-sm font-semibold text-[#4338ca] items-center gap-1.5 hover:bg-white">
                <Plus className="w-4 h-4" /> New Chat
              </button>
            </>
          )}
          {!empty && <p className="min-w-0 truncate text-sm font-semibold text-neutral-700 md:pl-2">{chatTitle || 'New chat'}</p>}
          <div className="ml-auto flex items-center gap-2">
            {chatId && (
              <button type="button" onClick={shareChat} className="h-12 w-12 grid place-items-center rounded-full bg-white/70 ring-1 ring-black/5 text-neutral-800 hover:bg-white transition" aria-label="Share chat" title="Share or copy this chat">
                <Forward className="w-5 h-5" />
              </button>
            )}
            <div className="relative">
              <button type="button" onClick={() => setMenu(menu === 'more' ? '' : 'more')} className="h-12 w-12 grid place-items-center rounded-full bg-white/70 ring-1 ring-black/5 text-neutral-800 hover:bg-white transition" aria-label="More">
                <EllipsisVertical className="w-5 h-5" />
              </button>
              <Menu open={menu === 'more'} onClose={closeMenu} className="top-14 right-0">
                <MenuItem icon={Plus} label="New chat" onClick={() => { setMenu(''); newChat(); }} />
                {chatId && <MenuItem icon={Pencil} label="Rename chat" onClick={renameChat} />}
                {chatId && <MenuItem icon={Copy} label="Copy chat" onClick={() => { setMenu(''); shareChat(); }} />}
                <MenuItem icon={ArrowLeft} label="Back to the app" onClick={() => navigate(homeFor(user))} />
                {chatId && <MenuItem icon={Trash2} label="Delete chat" danger onClick={() => { setMenu(''); deleteChat({ id: chatId, title: chatTitle || 'this chat' }); }} />}
              </Menu>
            </div>
          </div>
        </header>

        {empty ? (
          /* Welcome */
          <div className="flex-1 overflow-y-auto">
            <div className="min-h-full flex flex-col items-center justify-center px-4 sm:px-6 pb-16 pt-4">
              <Orb size={112} />
              <p className="mt-9 text-lg text-neutral-600">Hey! {firstName || 'there'} <span aria-hidden>👋</span></p>
              <h1 className="mt-1 text-center text-[32px] sm:text-[40px] leading-tight font-semibold tracking-tight text-neutral-800">
                Ask about your <span className="eb-fade-word">institute</span>
              </h1>
              <div className="mt-12 sm:mt-16 w-full max-w-[800px]">{composer}</div>
              <div className="mt-10 sm:mt-14 w-full max-w-[930px] grid sm:grid-cols-3 gap-4">
                {CARDS[role].map((c) => (
                  <button key={c.title} type="button" onClick={() => send(c.prompt)}
                    className="group h-full flex flex-col items-start text-left rounded-3xl bg-white/60 hover:bg-white/90 backdrop-blur-md ring-1 ring-white/80 shadow-[0_8px_30px_-18px_rgba(15,23,42,0.25)] hover:shadow-[0_18px_40px_-18px_rgba(79,70,229,0.35)] p-5 transition">
                    <c.icon className="w-6 h-6 text-neutral-700 group-hover:text-[#4338ca] transition" strokeWidth={1.6} />
                    <p className="mt-4 text-[17px] font-semibold text-neutral-900">{c.title}</p>
                    <p className="mt-1 text-sm text-neutral-500 tracking-wide">{c.text}</p>
                  </button>
                ))}
              </div>
              {error && <p className="mt-6 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}
            </div>
          </div>
        ) : (
          /* Conversation */
          <>
            <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
              <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-8">
                {opening ? (
                  <div className="py-24 grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-neutral-400" /></div>
                ) : (
                  <div className="space-y-7">
                    {messages.map((m, i) => (m.role === 'user' ? (
                      <div key={m.id || i} className="flex justify-end">
                        <div className="max-w-[85%] rounded-[22px] rounded-br-md bg-white ring-1 ring-black/5 shadow-[0_6px_24px_-16px_rgba(15,23,42,0.3)] px-4 py-2.5 text-[15px] leading-relaxed text-neutral-900 whitespace-pre-wrap break-words">{m.text}</div>
                      </div>
                    ) : (
                      <div key={m.id || i} className="flex gap-3">
                        <span className="mt-1"><Orb size={30} busy={m.streaming} /></span>
                        <div className="min-w-0 flex-1">
                          {(m.tools || []).length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mb-2">
                              {m.tools.map((t, j) => {
                                const running = m.streaming && j === m.tools.length - 1 && !m.text;
                                return (
                                  <span key={t} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white/70 ring-1 ring-black/5 text-[11px] font-medium text-neutral-600">
                                    {running ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3 text-emerald-600" />} {t}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                          {m.text ? (
                            <div className="rounded-[22px] rounded-tl-md bg-white/75 backdrop-blur-md ring-1 ring-white px-4 py-3 shadow-[0_6px_24px_-18px_rgba(15,23,42,0.3)]">
                              <Markdown text={m.text} />
                            </div>
                          ) : m.streaming && !(m.actions || []).length ? <Typing /> : null}
                          {(m.actions || []).map((a) => (
                            <ActionCard key={a.id} action={a} busy={m.streaming || acting === a.id}
                              onConfirm={() => decide(i, a, true)} onCancel={() => decide(i, a, false)} />
                          ))}
                          {m.error && <p className="mt-2 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{m.error}</p>}
                          {!m.streaming && m.text && <div className="mt-1"><CopyButton text={m.text} /></div>}
                        </div>
                      </div>
                    )))}
                  </div>
                )}
                {error && <p className="mt-4 rounded-xl bg-rose-50 text-rose-700 text-sm px-3 py-2">{error}</p>}
              </div>
            </div>
            <div className="px-3 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
              <div className="max-w-3xl mx-auto">
                {pendingCount > 1 && !busy && <p className="mb-2 text-center text-xs text-neutral-500">{pendingCount} changes are waiting for your Confirm.</p>}
                {composer}
                <p className="mt-2 text-center text-[11px] text-neutral-500">Answers come from your institute's data; AI can still make mistakes. Nothing changes until you press Confirm.</p>
              </div>
            </div>
          </>
        )}

        {/* Help */}
        {empty && (
          <div className="hidden sm:block absolute right-5 bottom-5">
            <button type="button" onClick={() => setMenu(menu === 'help' ? '' : 'help')} className="h-10 w-10 grid place-items-center rounded-full text-neutral-700 hover:bg-white/70" aria-label="What can I ask?">
              <CircleHelp className="w-6 h-6" strokeWidth={1.6} />
            </button>
            <Menu open={menu === 'help'} onClose={closeMenu} className="bottom-12 right-0 w-80">
              <p className="px-3 pt-2 pb-1 text-sm font-semibold text-neutral-900">Try asking</p>
              {TIPS.map((t) => <MenuItem key={t} label={t} onClick={() => { setMenu(''); setInput(t); focusBox(t.length); }} />)}
              <p className="px-3 py-2 text-xs text-neutral-500">Changes (adding students, fees, attendance) always ask for your Confirm first.</p>
            </Menu>
          </div>
        )}

        {toast && (
          <div className="absolute left-1/2 -translate-x-1/2 top-20 z-50 rounded-full bg-neutral-900 text-white text-sm px-4 py-2 shadow-lg">{toast}</div>
        )}
      </main>
    </div>
  );
}
