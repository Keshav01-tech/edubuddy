import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Settings, LogOut, FileText, CalendarCheck, Wallet, Inbox, Menu, X, Users, GraduationCap, LayoutDashboard,
  Building2, Sparkles, Plus, ChevronDown, FolderOpen, CalendarDays, ArrowRight, UserCog, ScanLine,
  ClipboardList, ClipboardCheck, BookOpen, ListChecks, PhoneCall, Languages, Search, Ellipsis, MessageCircle, TrendingUp, Target,
} from 'lucide-react';
import { useClassroom, todayISO } from '../services/classroom';
import { useAuth } from '../context/AuthContext';
import { describeAssignments } from '../services/teachers';
import { LogoMark } from './Logo';
import { useT, LanguageSwitch } from '../i18n';
import { InstallNavItem } from './InstallApp';

const ICON_BUTTON = 'h-10 w-10 grid place-items-center rounded-xl text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

const PAGE_TITLES = {
  '/dashboard': ['Dashboard', 'Overview'],
  '/analytics': ['Analytics', 'Overview'],
  '/exam-intel': ['Predicted papers', 'Teaching'],
  '/assistant': ['Ask EduBuddy', 'AI assistant'],
  '/students': ['Students', 'Institute'],
  '/classes': ['Classes & batches', 'Institute'],
  '/attendance': ['Attendance', 'Institute'],
  '/fees': ['Fees', 'Institute'],
  '/fee-calls': ['AI fee calls', 'Institute'],
  '/leads': ['Leads & inquiries', 'Institute'],
  '/teachers': ['Teachers & staff', 'Institute'],
  '/scan-receipt': ['Scan receipt', 'Front desk'],
  '/tests': ['Test generator', 'Teaching'],
  '/papers': ['My tests', 'Teaching'],
  '/marks': ['Test marks', 'Teaching'],
  '/evaluate': ['Check answer sheets', 'Teaching'],
  '/quizzes': ['Practice quiz', 'Teaching'],
  '/notes': ['Notes', 'Teaching'],
  '/profile': ['Institute profile', 'Account'],
  '/settings': ['Settings', 'Account'],
  '/whatsapp-test': ['WhatsApp test', 'Account'],
};

/** Live counts shown as badges in the sidebar, so the owner sees what needs attention. */
function useNavBadges() {
  const room = useClassroom();
  const today = todayISO();
  const marks = room.attendance[today] || {};
  const unmarked = room.students.filter((s) => !marks[s.id]).length;
  const owing = room.students.filter((s) => {
    const paid = room.payments.filter((p) => p.studentId === s.id).reduce((sum, p) => sum + (p.amount || 0), 0);
    return (s.fee || 0) - paid > 0;
  }).length;
  const due = room.leads.filter((l) => l.status !== 'joined' && l.status !== 'dropped' && l.followUp && l.followUp <= today).length;
  return { room, unmarked, owing, due };
}

function navGroups(b) {
  const teacher = b.room.isTeacher;
  const ai = { to: '/assistant', label: 'Ask EduBuddy', icon: Sparkles, badge: 'AI' };
  if (b.room.isReceptionist) {
    // The front desk: fees first, with receipt scanning, then students and inquiries.
    return [{
      label: 'Front desk',
      items: [
        ai,
        { to: '/scan-receipt', label: 'Scan receipt', icon: ScanLine, badge: 'AI' },
        { to: '/fees', label: 'Fees', icon: Wallet, count: b.owing || null, countTone: 'danger', countTitle: 'students with fees due' },
        { to: '/fee-calls', label: 'AI fee calls', icon: PhoneCall, badge: 'AI' },
        { to: '/students', label: 'Students', icon: Users, count: b.room.students.length || null, countTone: 'muted' },
        { to: '/leads', label: 'Leads', icon: Inbox, count: b.due || null, countTone: 'warn', countTitle: 'follow-ups due' },
      ],
    }];
  }
  return [
    // Teachers have no dashboard: their panel starts at their own classes.
    { label: '', items: [...(teacher ? [] : [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true }, { to: '/analytics', label: 'Analytics', icon: TrendingUp }]), ai] },
    {
      label: 'Institute',
      items: [
        { to: '/students', label: 'Students', icon: Users, count: b.room.students.length || null, countTone: 'muted' },
        { to: '/classes', label: teacher ? 'My batches' : 'Batches', icon: GraduationCap },
        { to: '/attendance', label: 'Attendance', icon: CalendarCheck, count: b.room.students.length && b.unmarked ? b.unmarked : null, countTone: 'warn', countTitle: 'students not marked today' },
        ...(teacher ? [] : [
        ]),
        { to: '/leads', label: 'Leads', icon: Inbox, count: b.due || null, countTone: 'warn', countTitle: 'follow-ups due' },
        ...(teacher ? [] : [{ to: '/teachers', label: 'Teachers', icon: UserCog, count: b.room.teachers.length || null, countTone: 'muted' }]),
      ],
    },
    ...(teacher ? [] : [{
      label: 'Fees',
      items: [
        { to: '/fees', label: 'Fees', icon: Wallet, count: b.owing || null, countTone: 'danger', countTitle: 'students with fees due' },
        { to: '/scan-receipt', label: 'Scan receipt', icon: ScanLine, badge: 'AI' },
        { to: '/fee-calls', label: 'AI fee calls', icon: PhoneCall, badge: 'AI' },
      ],
    }]),
    {
      label: 'Teaching',
      items: [
        { to: '/tests', label: 'Test generator', icon: FileText, badge: 'AI' },
        { to: '/exam-intel', label: 'Predicted papers', icon: Target, badge: 'AI' },
        { to: '/papers', label: 'My tests', icon: FolderOpen },
        { to: '/marks', label: 'Test marks', icon: ClipboardList },
        { to: '/evaluate', label: 'Check answers', icon: ClipboardCheck, badge: 'AI' },
        { to: '/quizzes', label: 'Practice quiz', icon: ListChecks },
        { to: '/notes', label: 'Notes', icon: BookOpen },
      ],
    },
  ];
}

const COUNT_TONES = {
  muted: 'bg-neutral-100 text-neutral-500 ring-1 ring-neutral-200/80',
  warn: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
  danger: 'bg-rose-50 text-rose-600 ring-1 ring-rose-200/80',
};

const itemClass = (isActive) => `group relative flex items-center gap-3 h-9 px-2.5 rounded-lg text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
  isActive ? 'bg-neutral-100 text-neutral-900' : 'text-neutral-700 hover:text-neutral-900 hover:bg-neutral-50'
}`;
const iconClass = (isActive) => `w-[18px] h-[18px] shrink-0 transition-colors ${isActive ? 'text-neutral-900' : 'text-neutral-400 group-hover:text-neutral-600'}`;
const readJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const writeJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

export function BrandMark({ size = 'md' }) {
  const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : size === 'lg' ? 'h-11 w-11 rounded-2xl' : 'h-9 w-9 rounded-xl';
  return <LogoMark className={box} />;
}

function InstituteLogo({ name, logo }) {
  if (logo) return <img src={logo} alt="" className="h-9 w-9 shrink-0 rounded-[10px] object-contain bg-white ring-1 ring-neutral-200" />;
  if (name) {
    return (
      <span className="h-9 w-9 shrink-0 rounded-[10px] grid place-items-center bg-neutral-900 text-[15px] font-black text-white">
        {name.charAt(0).toUpperCase()}
      </span>
    );
  }
  return <LogoMark className="h-9 w-9 rounded-[10px]" />;
}

/** Top of the sidebar: institute, a line about it, and the button that folds the sidebar into icons. */
function Brand({ room }) {
  const { t } = useT();
  const name = room.institute?.name?.trim();
  const home = room.isTeacher ? '/classes' : room.isReceptionist ? '/scan-receipt' : '/dashboard';
  const sub = room.isTeacher ? t('Teacher panel') : room.isReceptionist ? t('Front desk')
    : room.students.length ? `${room.students.length} ${t('students')}` : t('Institute workspace');
  return (
    <div className="flex items-center gap-3 px-3 h-[4.5rem] shrink-0 border-b border-neutral-100">
      <Link to={home} className="flex min-w-0 flex-1 items-center gap-2.5">
        <InstituteLogo name={name} logo={room.institute?.logo} />
        <span className="leading-tight min-w-0">
          <span className="block text-[14.5px] font-semibold tracking-tight text-neutral-900 truncate">{name || 'EduBuddy'}</span>
          <span className="flex items-center gap-1 text-[12px] text-neutral-500 truncate"><Users className="w-3 h-3" /> {sub}</span>
        </span>
      </Link>
    </div>
  );
}

function SearchBox({ value, onChange, onEnter, inputRef }) {
  const { t } = useT();
  return (
    <label className="mx-3 mt-3 mb-1 flex items-center gap-2 h-9 px-2.5 rounded-lg bg-neutral-50 ring-1 ring-neutral-200/80 focus-within:ring-2 focus-within:ring-brand-300 focus-within:bg-white transition">
      <Search className="w-4 h-4 shrink-0 text-neutral-400" />
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); onEnter(); }
          if (e.key === 'Escape') { onChange(''); e.currentTarget.blur(); }
        }}
        placeholder={t('Search')}
        className="!h-auto !p-0 !ring-0 !shadow-none !border-0 !bg-transparent min-w-0 flex-1 text-[13.5px] text-neutral-900 placeholder:text-neutral-400 outline-none"
      />
      {!value && <kbd className="shrink-0 rounded-md bg-white px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-500 ring-1 ring-neutral-200 font-sans">{isMac ? '⌘' : 'Ctrl '}K</kbd>}
    </label>
  );
}

const AiMark = () => <Sparkles className="w-3.5 h-3.5 shrink-0 text-violet-500" aria-label="AI" />;

function NavItem({ to, label, icon: Icon, end, badge, count, countTone, countTitle, onNavigate }) {
  const { t } = useT();
  return (
    <NavLink to={to} end={end} onClick={onNavigate} className={({ isActive }) => itemClass(isActive)}>
      {({ isActive }) => (
        <>
          <Icon className={iconClass(isActive)} />
          <span className="flex-1 truncate">{t(label)}</span>
          {badge && <AiMark />}
          {count != null && (
            <span title={countTitle ? `${count} ${t(countTitle)}` : undefined} className={`min-w-6 h-5 px-1.5 rounded-md text-[11px] font-medium grid place-items-center tabular-nums ${COUNT_TONES[countTone]}`}>
              {count}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

/** A labelled group that folds away; the group holding the open page always stays open. */
function NavGroup({ label, items, folded, onToggle, onNavigate }) {
  const { t } = useT();
  const { pathname } = useLocation();
  const list = <div className="space-y-0.5">{items.map((item) => <NavItem key={item.to} {...item} onNavigate={onNavigate} />)}</div>;
  if (!label) return <div className="pt-2">{list}</div>;
  const holdsActive = items.some((i) => (i.end ? pathname === i.to : pathname.startsWith(i.to)));
  const open = !folded || holdsActive;
  return (
    <div className="pt-3">
      <button
        type="button"
        onClick={onToggle}
        disabled={holdsActive}
        aria-expanded={open}
        className="w-full flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[12.5px] font-medium text-neutral-500 hover:text-neutral-800 disabled:hover:text-neutral-500 disabled:cursor-default"
      >
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? '' : '-rotate-90'}`} />
        {t(label)}
      </button>
      {open && <div className="mt-0.5">{list}</div>}
    </div>
  );
}

/** Sidebar card for a signed-in teacher: which classes they take. */
function TeacherCard({ room }) {
  const { t } = useT();
  const lines = describeAssignments(room.teacher);
  return (
    <div className="mx-3 mb-3 rounded-xl bg-neutral-50 ring-1 ring-neutral-200/70 p-3.5">
      <p className="text-[12.5px] font-semibold text-neutral-900">{t('You teach')}</p>
      {lines.length === 0 ? (
        <p className="mt-1 text-xs text-neutral-500">{t('No classes assigned yet. Ask your admin.')}</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1">
          {lines.map((line) => <span key={line} className="rounded-md bg-white ring-1 ring-neutral-200 px-2 py-0.5 text-[11.5px] font-medium text-neutral-700">{line}</span>)}
        </div>
      )}
    </div>
  );
}

const NEWS_KEY = 'eb_nav_news_hidden';

/** A dismissible "what's new" note at the bottom of the sidebar. */
function WhatsNew({ onNavigate }) {
  const { t } = useT();
  const [hidden, setHidden] = useState(() => readJson(NEWS_KEY, false));
  if (hidden) return null;
  return (
    <div className="relative mx-3 mb-3 hidden md:block overflow-hidden rounded-xl bg-neutral-50 ring-1 ring-neutral-200/70 p-3.5">
      <svg aria-hidden viewBox="0 0 120 70" className="pointer-events-none absolute -right-3 -bottom-3 w-28 text-brand-300/70" fill="none" stroke="currentColor" strokeWidth="1">
        <path d="M60 6 100 26 60 46 20 26Z" /><path d="M20 26v30l40 20 40-20V26" /><path d="M60 46v30" /><path d="M40 16l40 20M80 16 40 36" /><path d="M40 36v30M80 36v30" />
      </svg>
      <button type="button" onClick={() => { setHidden(true); writeJson(NEWS_KEY, true); }} className="absolute right-1.5 top-1.5 h-7 w-7 grid place-items-center rounded-md text-neutral-500 hover:text-neutral-900 hover:bg-white" aria-label={t('Close')}>
        <X className="w-3.5 h-3.5" />
      </button>
      <p className="relative pr-6 text-[13px] font-semibold text-neutral-900">{t("What's New")}</p>
      <p className="relative mt-1 pr-6 text-[12.5px] leading-snug text-neutral-500">{t('AI test papers in a minute.')}</p>
      <Link to="/tests" onClick={onNavigate} className="relative mt-2.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-neutral-900 hover:gap-1.5 transition-all">
        {t('Try it now')} <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}

const ROLE_LABELS = { admin: 'Admin', teacher: 'Teacher', receptionist: 'Front desk', superadmin: 'Super admin' };

function Avatar({ name, size = 'h-9 w-9 text-[13px]' }) {
  return (
    <span className={`relative shrink-0 rounded-full grid place-items-center bg-gradient-to-br from-[#60c1e5] to-[#1b365d] font-bold text-white ${size}`}>
      {String(name).trim().charAt(0).toUpperCase()}
      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
    </span>
  );
}

/** The account row at the bottom: one tap opens profile, settings, install, language and sign out. */
function AccountMenu({ room, onSignOut, onNavigate }) {
  const { t } = useT();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const name = (room.isTeacher && room.teacher?.name) || user?.user_metadata?.full_name || room.institute?.name || t('My account');
  const role = t(ROLE_LABELS[user?.role] || (room.isTeacher ? 'Teacher' : room.isReceptionist ? 'Front desk' : 'Admin'));
  const sub = user?.email || role;
  const admin = !room.isTeacher && !room.isReceptionist;
  const row = 'group flex w-full items-center gap-2.5 h-9 px-2.5 rounded-lg text-[13.5px] font-medium text-neutral-700 hover:bg-neutral-50 hover:text-neutral-900';
  const ico = 'w-4 h-4 text-neutral-400 group-hover:text-neutral-700';

  return (
    <div ref={ref} className="relative border-t border-neutral-100 px-1.5 py-2">
      {open && (
        <div className="absolute z-20 bottom-full left-3 right-3 mb-2 rounded-2xl bg-white shadow-[0_20px_50px_-12px_rgba(15,23,42,0.3)] ring-1 ring-neutral-200/80 animate-fade-up">
          <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-neutral-100">
            <Avatar name={name} />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[13.5px] font-semibold text-neutral-900">{name}</span>
              <span className="block truncate text-[12px] text-neutral-500">{role} · {t('Online')}</span>
            </span>
          </div>
          <div className="p-1.5 border-b border-neutral-100">
            {admin && <Link to="/profile" onClick={onNavigate} className={row}><Building2 className={ico} />{t('Institute profile')}</Link>}
            <Link to="/settings" onClick={onNavigate} className={row}><Settings className={ico} />{t('Settings')}</Link>
            {admin && <Link to="/whatsapp-test" onClick={onNavigate} className={row}><MessageCircle className={ico} />{t('WhatsApp test')}</Link>}
            <div className="flex items-center justify-between gap-2 h-10 px-2.5">
              <span className="flex items-center gap-2.5 text-[13.5px] font-medium text-neutral-700"><Languages className="w-4 h-4 text-neutral-400" />{t('Language')}</span>
              <LanguageSwitch />
            </div>
          </div>
          <div className="p-1.5 border-b border-neutral-100 empty:hidden">
            <InstallNavItem className={row} />
          </div>
          {onSignOut && (
            <div className="p-1.5">
              <button type="button" onClick={onSignOut} className={`${row} hover:text-rose-600 hover:bg-rose-50`}>
                <LogOut className="w-4 h-4 text-neutral-400 group-hover:text-rose-500" />{t('Sign out')}
              </button>
            </div>
          )}
        </div>
      )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition-colors ${open ? 'bg-neutral-50' : 'hover:bg-neutral-50'}`}
        >
          <Avatar name={name} />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13.5px] font-semibold text-neutral-900">{name}</span>
            <span className="block truncate text-[12px] text-neutral-500">{sub}</span>
          </span>
          <Ellipsis className="w-4 h-4 shrink-0 text-neutral-400" />
        </button>
    </div>
  );
}

const FOLD_KEY = 'eb_nav_folded';

function SideNav({ onSignOut, onNavigate, shortcut = false }) {
  const { t } = useT();
  const navigate = useNavigate();
  const badges = useNavBadges();
  const room = badges.room;
  const groups = navGroups(badges)
    .map((g) => ({ ...g, items: g.items.filter((i) => i.to !== '/assistant') }))
    .filter((g) => g.items.length);
  const [folded, setFolded] = useState(() => readJson(FOLD_KEY, {}));
  const toggle = (label) => setFolded((f) => { const next = { ...f, [label]: !f[label] }; writeJson(FOLD_KEY, next); return next; });
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  const admin = !room.isTeacher && !room.isReceptionist;

  // ⌘K / Ctrl+K jumps to the search box.
  useEffect(() => {
    if (!shortcut) return undefined;
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut]);

  const ask = { to: '/assistant', label: 'Ask EduBuddy', icon: Sparkles };
  const q = query.trim().toLowerCase();
  const matches = q ? [ask, ...groups.flatMap((g) => g.items)].filter((i) => t(i.label).toLowerCase().includes(q) || i.label.toLowerCase().includes(q)) : [];
  const go = () => { if (matches[0]) { navigate(matches[0].to); setQuery(''); onNavigate?.(); } };

  return (
    <div className="flex flex-col h-full">
      <Brand room={room} />
      <SearchBox value={query} onChange={setQuery} onEnter={go} inputRef={searchRef} />
      <nav className="eb-nav-scroll flex-1 overflow-y-auto px-3 pb-3" aria-label="Main">
        {q ? (
          <div className="pt-2 space-y-0.5">
            {matches.length ? matches.map((item) => <NavItem key={item.to} {...item} onNavigate={() => { setQuery(''); onNavigate?.(); }} />)
              : <p className="px-2.5 py-6 text-center text-[13px] text-neutral-400">{t('Nothing found')}</p>}
          </div>
        ) : (
          <>
            <NavGroup label="" items={[ask, ...(groups.find((g) => !g.label)?.items || [])]} onNavigate={onNavigate} />
            {groups.filter((g) => g.label).map((g) => (
              <NavGroup key={g.label} label={g.label} items={g.items} folded={!!folded[g.label]} onToggle={() => toggle(g.label)} onNavigate={onNavigate} />
            ))}
          </>
        )}
      </nav>
      {room.isTeacher && <TeacherCard room={room} />}
      {admin && <WhatsNew onNavigate={onNavigate} />}
      <AccountMenu room={room} onSignOut={onSignOut} onNavigate={onNavigate} />
    </div>
  );
}

/** Whether changes have reached the database: Loading / Saving / Saved / Not saved (tap to retry). */
export function SyncStatus({ compact = false }) {
  const { t } = useT();
  const room = useClassroom();
  const state = room.loading ? 'loading' : room.syncState;
  if (compact && state !== 'error') return null;
  const look = {
    loading: [t('Loading…'), 'bg-white text-neutral-500', 'bg-neutral-300'],
    saving: [t('Saving…'), 'bg-white text-neutral-600', 'bg-amber-400 animate-pulse'],
    saved: [t('Saved'), 'bg-white text-neutral-600', 'bg-[#17784a]'],
    error: [`${t('Not saved')} · ${t('Retry')}`, 'bg-rose-50 text-rose-700 hover:bg-rose-100', 'bg-rose-500'],
  }[state] || [t('Saved'), 'bg-white text-neutral-600', 'bg-[#17784a]'];
  return (
    <button
      type="button"
      onClick={state === 'error' ? room.retrySync : undefined}
      title={state === 'error' ? room.syncError : 'Changes are saved to the database'}
      className={`${compact ? 'h-9 px-3' : 'hidden md:inline-flex h-10 px-4'} inline-flex items-center gap-1.5 rounded-full text-xs font-medium ${look[1]} ${state === 'error' ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <span className={`h-2 w-2 rounded-full ${look[2]}`} /> {look[0]}
    </button>
  );
}

const QUICK = [
  { to: '/attendance', label: 'Mark attendance', hint: "Today's roll call", icon: CalendarCheck, tone: 'text-neutral-900 bg-neutral-50', only: ['teacher'] },
  { to: '/scan-receipt', label: 'Scan a fee receipt', hint: 'Read it, confirm, record', icon: ScanLine, tone: 'text-brand-600 bg-brand-50', only: ['admin', 'receptionist'] },
  { to: '/students', label: 'Add student', hint: 'Enrol a new student', icon: Users, tone: 'text-brand-600 bg-brand-50' },
  { to: '/fees', label: 'Record fee payment', hint: 'And print a receipt', icon: Wallet, tone: 'text-neutral-900 bg-neutral-50', only: ['admin', 'receptionist'] },
  { to: '/leads', label: 'New inquiry', hint: 'Save a call or walk-in', icon: Inbox, tone: 'text-neutral-900 bg-neutral-50' },
  { to: '/tests', label: 'Create test paper', hint: 'From NCERT chapters', icon: FileText, tone: 'text-neutral-900 bg-neutral-50', only: ['admin', 'teacher'] },
];

function QuickMenu() {
  const { t } = useT();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="h-10 pl-4 pr-3 rounded-2xl bg-[#005a9c] text-white text-sm font-medium inline-flex items-center gap-1.5 hover:brightness-95 transition"
      >
        <Plus className="w-4 h-4" /> {t('New')} <ChevronDown className={`w-3.5 h-3.5 opacity-80 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-72 rounded-3xl bg-white shadow-[0_24px_60px_-12px_rgba(0,0,0,0.3)] p-2 z-50 animate-fade-up">
          <p className="px-2.5 pt-1.5 pb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-400">{t('What do you want to do?')}</p>
          {QUICK.filter((q) => !q.only || q.only.includes(user?.role)).map(({ to, label, hint, icon: Icon, tone }) => (
            <Link key={to} to={to} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-neutral-50">
              <span className={`h-9 w-9 rounded-xl grid place-items-center ${tone}`}><Icon className="w-[18px] h-[18px]" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-neutral-800">{t(label)}</span>
                <span className="block text-xs text-neutral-500">{t(hint)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function TopBar({ leading, title, subtitle }) {
  const { t, lang } = useT();
  const { pathname } = useLocation();
  const [routeTitle] = PAGE_TITLES[pathname] || ['EduBuddy', ''];
  const date = new Date().toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <div className="no-print hidden md:flex sticky top-0 z-30 h-16 items-center gap-3 px-6 lg:px-8 bg-white/50 backdrop-blur-xl border-b border-white/70">
      {leading}
      <div className="min-w-0 flex-1">
        {title ? (
          <>
            <p className="text-sm font-bold text-neutral-900 truncate">{title}</p>
            {subtitle && <p className="text-xs text-neutral-500 truncate">{subtitle}</p>}
          </>
        ) : (
          <p className="truncate text-[1.35rem] font-medium tracking-tight text-neutral-900">{t(routeTitle)}</p>
        )}
      </div>
      <SyncStatus />
      <LanguageSwitch className="hidden md:inline-flex" />
      <span className="hidden lg:inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-white text-xs font-medium text-neutral-700">
        <CalendarDays className="w-3.5 h-3.5 text-neutral-400" /> {date}
      </span>
      <QuickMenu />
    </div>
  );
}

export function AppHeader({ leading, title, subtitle, onSignOut, nav = false, topBar = true }) {
  const { user } = useAuth();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (!nav) {
    return (
      <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-xl border-b border-neutral-200/70 pt-[env(safe-area-inset-top)]">
        <div className="h-14 max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {leading}
            <p className={`items-center gap-2 text-[15px] font-bold tracking-tight text-neutral-900 shrink-0 ${title ? 'hidden sm:flex' : 'flex'}`}>
              <BrandMark size="sm" />
              EduBuddy
            </p>
            {title && (
              <div className="min-w-0 sm:pl-3 sm:ml-1 sm:border-l sm:border-neutral-200">
                <p className="text-sm font-semibold text-neutral-800 truncate">{title}</p>
                {subtitle && <p className="text-xs text-neutral-400 truncate">{subtitle}</p>}
              </div>
            )}
          </div>
          {onSignOut && (
            <button type="button" onClick={onSignOut} className={ICON_BUTTON} aria-label="Sign out">
              <LogOut className="w-[18px] h-[18px]" />
            </button>
          )}
        </div>
      </header>
    );
  }

  const sidebarBg = 'bg-white border-r border-neutral-200/80';

  return (
    <>
      <aside data-app-sidebar className={`no-print hidden md:flex fixed inset-y-0 left-0 z-40 w-62 flex-col ${sidebarBg}`}>
        <SideNav onSignOut={onSignOut} shortcut />
      </aside>

      <header className="no-print md:hidden sticky top-0 z-30 bg-white/90 backdrop-blur-xl text-neutral-900 border-b border-neutral-200/70 pt-[env(safe-area-inset-top)]">
        <div className="h-14 px-2 flex items-center gap-1.5">
          <button type="button" onClick={() => setOpen(true)} className="h-10 w-10 grid place-items-center rounded-xl text-neutral-600 hover:bg-neutral-100" aria-label="Open menu">
            <Menu className="w-5 h-5" />
          </button>
          {leading}
          {!title && <BrandMark size="sm" />}
          <p className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight">{title || t(PAGE_TITLES[pathname]?.[0] || 'EduBuddy')}</p>
          <SyncStatus compact />
          {user?.role === 'teacher' && (
            <Link to="/attendance" className="h-9 px-3 rounded-xl bg-neutral-100 text-xs font-semibold inline-flex items-center gap-1.5" aria-label="Mark attendance">
              <CalendarCheck className="w-4 h-4" /> Attendance
            </Link>
          )}
        </div>
      </header>

      {open && (
        <div className="md:hidden fixed inset-0 z-50">
          <button type="button" className="absolute inset-0 bg-neutral-900/50 backdrop-blur-[2px] animate-fade-up" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className={`absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl flex flex-col pt-[env(safe-area-inset-top)] ${sidebarBg}`}>
            <button type="button" onClick={() => setOpen(false)} className="h-9 w-9 grid place-items-center rounded-lg text-neutral-500 hover:bg-neutral-100 absolute top-3.5 right-2.5 z-10" aria-label="Close menu">
              <X className="w-5 h-5" />
            </button>
            <SideNav onSignOut={onSignOut} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      {topBar && <TopBar leading={leading} title={title} subtitle={subtitle} />}
    </>
  );
}
