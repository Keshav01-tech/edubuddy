// The assistant's tools. Read tools answer questions from the signed-in user's own institute data (already
// filtered by role in api/db.js `load`). "propose_*" tools never write: they check the request and return an
// action card that the user confirms in the app, which then saves it through the normal app store.
import { feeStatus, studentBatches, teachesBatch, monthlyFee } from '../../src/services/batchRules.js';

/* ───────── helpers ───────── */

const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (part, whole) => (whole ? round1((part / whole) * 100) : null);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const inRange = (date, from, to) => (!from || (date || '') >= from) && (!to || (date || '') <= to);
const numberIn = (text) => String(text || '').match(/\d+/)?.[0];
const phone10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const clampLimit = (v, def, max) => Math.max(1, Math.min(max, Math.round(Number(v)) || def));
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MODES = ['Cash', 'UPI', 'Bank transfer', 'Cheque'];
const SOURCES = ['Call', 'WhatsApp', 'Walk-in', 'Reference', 'Online form'];
const LEAD_STATUSES = ['new', 'contacted', 'visit', 'joined', 'dropped'];

/** Today in India (the app's market), as YYYY-MM-DD. */
export const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

class ToolError extends Error {}

/* ───────── context: one pass over the institute's data ───────── */

export function buildContext(data, session) {
  const today = todayIST();
  const role = session.role;
  const canMoney = role !== 'teacher';
  const classes = data.classes || [];
  const students = data.students || [];
  const byId = new Map(students.map((s) => [s.id, s]));
  const classOf = (name) => classes.find((c) => c.name === name);
  const subjectOf = (className, section) => classOf(className)?.timings?.[section || '']?.subject || '';

  // Attendance per student: [{ date, section, mark }].
  const att = new Map(students.map((s) => [s.id, []]));
  Object.entries(data.batchAttendance || {}).forEach(([date, byBatch]) => {
    Object.entries(byBatch || {}).forEach(([key, marks]) => {
      const [className, section = ''] = key.split('||');
      Object.entries(marks || {}).forEach(([id, mark]) => {
        const s = byId.get(id);
        if (s && s.className === className) att.get(id).push({ date, section, mark: mark === 'P' ? 'P' : 'A' });
      });
    });
  });
  Object.entries(data.attendance || {}).forEach(([date, marks]) => {
    Object.entries(marks || {}).forEach(([id, mark]) => {
      const list = att.get(id);
      if (list && !list.some((e) => e.date === date)) list.push({ date, section: '', mark: mark === 'P' ? 'P' : 'A' });
    });
  });
  att.forEach((list) => list.sort((a, b) => b.date.localeCompare(a.date)));

  // Tests with their class statistics.
  const tests = (data.tests || []).map((t) => {
    const scores = Object.entries(t.scores || {})
      .filter(([id, v]) => v !== '' && v != null && Number.isFinite(Number(v)) && byId.has(id))
      .map(([id, v]) => ({ id, marks: Number(v) }))
      .sort((a, b) => b.marks - a.marks);
    const max = Number(t.maxMarks) || 0;
    const sum = scores.reduce((s, x) => s + x.marks, 0);
    return {
      id: t.id, title: t.title || 'Test', className: t.className, section: t.section || '',
      subject: t.subject || subjectOf(t.className, t.section), date: t.date || '', maxMarks: max, scores,
      average: scores.length ? round1(sum / scores.length) : null,
      highest: scores.length ? scores[0].marks : null,
      lowest: scores.length ? scores[scores.length - 1].marks : null,
    };
  });
  const reaches = (s, className, section) => s.className === className
    && (!section || studentBatches(s).includes(section) || !studentBatches(s).length);

  const paid = new Map();
  (data.payments || []).forEach((p) => paid.set(p.studentId, (paid.get(p.studentId) || 0) + (Number(p.amount) || 0)));

  const ctx = {
    data, session, role, today, canMoney, classes, students, byId, att, tests, paid, classOf, subjectOf, reaches,
    teacher: session.teacher || null,
  };
  return ctx;
}

function feeOf(ctx, s) {
  if (!ctx.canMoney) return undefined;
  const st = feeStatus(s, ctx.paid.get(s.id) || 0, ctx.today);
  const charged = Number(st.fee) || 0;
  const paidSoFar = ctx.paid.get(s.id) || 0;
  const balance = Math.max(0, charged - paidSoFar);
  return {
    monthly_fee: st.monthly || null,
    total_charged: charged,
    paid: paidSoFar,
    balance,
    due_date: balance > 0 ? st.feeDate || null : null,
    overdue: !!(balance > 0 && st.feeDate && st.feeDate < ctx.today),
  };
}

function batchText(ctx, s) {
  const list = studentBatches(s);
  if (!list.length) return '';
  return list.map((b) => {
    const subj = ctx.subjectOf(s.className, b);
    return subj ? `${b} (${subj})` : b;
  }).join(', ');
}

function metrics(ctx, s, { from, to } = {}) {
  const entries = (ctx.att.get(s.id) || []).filter((e) => inRange(e.date, from, to));
  const present = entries.filter((e) => e.mark === 'P').length;
  const myTests = ctx.tests
    .filter((t) => ctx.reaches(s, t.className, t.section) && inRange(t.date, from, to))
    .map((t) => ({ t, score: t.scores.find((x) => x.id === s.id) }))
    .filter((x) => x.score);
  const pcts = myTests.filter((x) => x.t.maxMarks > 0).map((x) => (x.score.marks / x.t.maxMarks) * 100);
  return {
    attendance: { classes_marked: entries.length, present, absent: entries.length - present, pct: pct(present, entries.length) },
    tests: { count: myTests.length, avg_pct: pcts.length ? round1(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null },
  };
}

function studentRow(ctx, s, range) {
  const m = metrics(ctx, s, range);
  const row = {
    id: s.id, name: s.name, class: s.className || '', batches: batchText(ctx, s),
    joined: s.createdAt || null, attendance: m.attendance, tests: m.tests,
  };
  if (ctx.canMoney) {
    row.phone = s.phone || null;
    row.fee = feeOf(ctx, s);
  }
  return row;
}

/* ───────── matching names to records ───────── */

function findClass(ctx, name, { required = true } = {}) {
  const want = norm(name);
  if (!want) {
    if (required) throw new ToolError('Which class? Available: ' + ctx.classes.map((c) => c.name).join(', '));
    return null;
  }
  const exact = ctx.classes.find((c) => norm(c.name) === want);
  if (exact) return exact;
  const n = numberIn(want);
  const byNumber = n ? ctx.classes.filter((c) => numberIn(c.name) === n) : [];
  if (byNumber.length === 1) return byNumber[0];
  const loose = ctx.classes.filter((c) => norm(c.name).includes(want) || want.includes(norm(c.name)));
  if (loose.length === 1) return loose[0];
  if (!required) return null;
  throw new ToolError(`No class matches "${name}". Classes: ${ctx.classes.map((c) => c.name).join(', ') || 'none yet'}.`);
}

/** A batch of a class, matched by its name or, when unique, by its subject. '' for a class without batches. */
function findBatch(ctx, cls, batch) {
  const sections = cls.sections || [];
  const want = norm(batch);
  if (!sections.length) {
    if (want) throw new ToolError(`${cls.name} has no batches yet. Create the batch first (propose_create_batch).`);
    return '';
  }
  if (!want) {
    if (sections.length === 1) return sections[0];
    throw new ToolError(`Which batch of ${cls.name}? Batches: ${describeSections(cls)}.`);
  }
  const exact = sections.find((s) => norm(s) === want);
  if (exact) return exact;
  const bySubject = sections.filter((s) => norm(cls.timings?.[s]?.subject) === want);
  if (bySubject.length === 1) return bySubject[0];
  const loose = sections.filter((s) => norm(s).includes(want) || norm(cls.timings?.[s]?.subject).includes(want));
  if (loose.length === 1) return loose[0];
  throw new ToolError(`No single batch of ${cls.name} matches "${batch}". Batches: ${describeSections(cls)}.`);
}

const describeSections = (cls) => (cls.sections || [])
  .map((s) => (cls.timings?.[s]?.subject ? `${s} (${cls.timings[s].subject})` : s)).join(', ');

function findStudent(ctx, who, pool = ctx.students) {
  const raw = String(who || '').trim();
  if (!raw) throw new ToolError('Which student?');
  const byId = pool.find((s) => s.id === raw);
  if (byId) return byId;
  const want = norm(raw);
  const exact = pool.filter((s) => norm(s.name) === want);
  if (exact.length === 1) return exact[0];
  const p = phone10(raw);
  if (p.length === 10 && ctx.canMoney) {
    const byPhone = pool.filter((s) => phone10(s.phone) === p);
    if (byPhone.length === 1) return byPhone[0];
  }
  const loose = (exact.length ? exact : pool.filter((s) => norm(s.name).includes(want)
    || want.split(' ').every((w) => norm(s.name).includes(w))));
  if (loose.length === 1) return loose[0];
  if (!loose.length) throw new ToolError(`No student matches "${raw}".`);
  throw new ToolError(`More than one student matches "${raw}": ${loose.slice(0, 10).map((s) => `${s.name} (${s.className}${studentBatches(s).length ? ` ${studentBatches(s).join('/')}` : ''}, id ${s.id})`).join('; ')}. Ask which one, or pass the id.`);
}

function matchesFilters(ctx, s, args) {
  if (args.className) {
    const cls = findClass(ctx, args.className);
    if (s.className !== cls.name) return false;
    if (args.batch) {
      const sec = findBatch(ctx, cls, args.batch);
      if (sec && !studentBatches(s).includes(sec)) return false;
    }
  }
  if (args.subject) {
    const want = norm(args.subject);
    if (!studentBatches(s).some((b) => norm(ctx.subjectOf(s.className, b)).includes(want))) return false;
  }
  if (args.search) {
    const want = norm(args.search);
    if (!norm(`${s.name} ${s.phone || ''}`).includes(want)) return false;
  }
  return true;
}

/* ───────── read tools ───────── */

function instituteOverview(ctx) {
  const { data } = ctx;
  const classes = ctx.classes.map((c) => ({
    class: c.name,
    batches: (c.sections?.length ? c.sections : ['']).map((sec) => {
      const t = c.timings?.[sec] || {};
      return {
        batch: sec || '(whole class)', subject: t.subject || '', days: (t.days || []).join(' '), time: t.start ? `${t.start}-${t.end || ''}` : '',
        room: t.room || '', ...(ctx.canMoney ? { monthly_fee: Number(t.fee) || 0 } : {}),
        teachers: (data.teachers || []).filter((tc) => teachesBatch(tc, c.name, sec)).map((tc) => tc.name),
        students: ctx.students.filter((s) => s.className === c.name && (sec ? studentBatches(s).includes(sec) : true)).length,
      };
    }),
  }));
  const openLeads = (data.leads || []).filter((l) => !['joined', 'dropped'].includes(l.status));
  return {
    institute: data.school || data.institute?.name || '',
    today: ctx.today,
    your_role: ctx.role,
    counts: {
      students: ctx.students.length, classes: ctx.classes.length,
      batches: ctx.classes.reduce((n, c) => n + Math.max(1, (c.sections || []).length), 0),
      teachers: (data.teachers || []).length, tests: ctx.tests.length, open_leads: openLeads.length,
    },
    classes,
    teachers: ctx.role === 'admin' ? (data.teachers || []).map((t) => ({ name: t.name, subject: t.subject || '', batches: (t.assignments || []).map((a) => `${a.className}${a.section ? ` ${a.section}` : ''}`) })) : undefined,
  };
}

const SORTS = {
  name: { get: (r) => r.name, asc: true },
  attendance_pct: { get: (r) => r.attendance.pct },
  absences: { get: (r) => r.attendance.absent },
  presents: { get: (r) => r.attendance.present },
  test_avg_pct: { get: (r) => r.tests.avg_pct },
  fee_balance: { get: (r) => r.fee?.balance },
  joined: { get: (r) => r.joined },
};

function findStudents(ctx, args) {
  const range = { from: isDate(args.from) ? args.from : '', to: isDate(args.to) ? args.to : '' };
  let pool = ctx.students.filter((s) => matchesFilters(ctx, s, args));
  if (args.absent_on && isDate(args.absent_on)) {
    pool = pool.filter((s) => (ctx.att.get(s.id) || []).some((e) => e.date === args.absent_on && e.mark === 'A'));
  }
  let rows = pool.map((s) => studentRow(ctx, s, range));
  if (args.fee_status && ctx.canMoney) {
    rows = rows.filter((r) => (args.fee_status === 'overdue' ? r.fee.overdue
      : args.fee_status === 'due' ? r.fee.balance > 0
        : args.fee_status === 'paid' ? r.fee.balance === 0 && r.fee.total_charged > 0 : true));
  }
  if (Number(args.min_classes) > 0) rows = rows.filter((r) => r.attendance.classes_marked >= Number(args.min_classes));
  const sort = SORTS[args.sort_by] || SORTS.name;
  const desc = args.order ? args.order === 'desc' : !sort.asc;
  rows.sort((a, b) => {
    const x = sort.get(a);
    const y = sort.get(b);
    if (x == null && y == null) return a.name.localeCompare(b.name);
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return (desc ? -c : c) || a.name.localeCompare(b.name);
  });
  const limit = clampLimit(args.limit, 20, 200);
  return {
    period: range.from || range.to ? `${range.from || 'start'} to ${range.to || 'today'}` : 'all time',
    total_matching: rows.length,
    showing: Math.min(limit, rows.length),
    students: rows.slice(0, limit),
  };
}

function studentProfile(ctx, args) {
  const s = findStudent(ctx, args.student);
  const range = { from: isDate(args.from) ? args.from : '', to: isDate(args.to) ? args.to : '' };
  const entries = (ctx.att.get(s.id) || []).filter((e) => inRange(e.date, range.from, range.to));
  const months = {};
  entries.forEach((e) => {
    const m = e.date.slice(0, 7);
    months[m] ||= { present: 0, absent: 0 };
    months[m][e.mark === 'P' ? 'present' : 'absent'] += 1;
  });
  const tests = ctx.tests
    .filter((t) => ctx.reaches(s, t.className, t.section) && inRange(t.date, range.from, range.to))
    .map((t) => {
      const mine = t.scores.find((x) => x.id === s.id);
      if (!mine) return null;
      return {
        title: t.title, subject: t.subject, batch: t.section, date: t.date, marks: mine.marks, max: t.maxMarks,
        pct: t.maxMarks ? round1((mine.marks / t.maxMarks) * 100) : null,
        class_avg: t.average, highest: t.highest, rank: 1 + t.scores.filter((x) => x.marks > mine.marks).length, out_of: t.scores.length,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const out = {
    ...studentRow(ctx, s, range),
    medium: s.medium === 'hi' ? 'Hindi' : 'English',
    attendance_by_month: Object.entries(months).sort(([a], [b]) => b.localeCompare(a))
      .map(([month, v]) => ({ month, ...v, pct: pct(v.present, v.present + v.absent) })),
    absent_dates: entries.filter((e) => e.mark === 'A').slice(0, 60).map((e) => `${e.date}${e.section ? ` (${e.section})` : ''}`),
    recent_attendance: entries.slice(0, 15),
    test_marks: tests,
    link: `/students/${s.id}`,
  };
  if (ctx.canMoney) {
    out.payments = (ctx.data.payments || []).filter((p) => p.studentId === s.id)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .map((p) => ({ date: p.date, amount: p.amount, mode: p.mode, receipt: p.receiptNo, note: p.note || '' }));
    out.fee_by_batch = monthlyFee(s, ctx.classes).lines.map((l) => ({ batch: l.section, fee: l.fee, listed: l.listed }));
  }
  return out;
}

function testResults(ctx, args) {
  let list = ctx.tests.filter((t) => inRange(t.date, isDate(args.from) ? args.from : '', isDate(args.to) ? args.to : ''));
  if (args.className) {
    const cls = findClass(ctx, args.className);
    list = list.filter((t) => t.className === cls.name);
    if (args.batch) {
      const sec = findBatch(ctx, cls, args.batch);
      list = list.filter((t) => !t.section || t.section === sec);
    }
  }
  if (args.subject) list = list.filter((t) => norm(t.subject).includes(norm(args.subject)));
  if (args.title) list = list.filter((t) => norm(t.title).includes(norm(args.title)));
  list = [...list].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const limit = clampLimit(args.limit, 10, 50);
  return {
    total_matching: list.length,
    tests: list.slice(0, limit).map((t) => ({
      id: t.id, title: t.title, class: t.className, batch: t.section, subject: t.subject, date: t.date, max_marks: t.maxMarks,
      students_marked: t.scores.length, average: t.average, average_pct: t.maxMarks && t.average != null ? round1((t.average / t.maxMarks) * 100) : null,
      highest: t.highest, lowest: t.lowest,
      toppers: t.scores.filter((x) => x.marks === t.highest).map((x) => ctx.byId.get(x.id)?.name),
      ...(args.include_scores ? {
        ranking: t.scores.slice(0, 150).map((x, i, arr) => ({
          rank: 1 + arr.filter((y) => y.marks > x.marks).length, id: x.id, name: ctx.byId.get(x.id)?.name, marks: x.marks,
          pct: t.maxMarks ? round1((x.marks / t.maxMarks) * 100) : null,
        })),
      } : {}),
    })),
  };
}

function attendanceReport(ctx, args) {
  const from = isDate(args.date) ? args.date : isDate(args.from) ? args.from : ctx.today;
  const to = isDate(args.date) ? args.date : isDate(args.to) ? args.to : (isDate(args.from) ? ctx.today : ctx.today);
  let cls = null;
  let sec = null;
  if (args.className) {
    cls = findClass(ctx, args.className);
    if (args.batch) sec = findBatch(ctx, cls, args.batch);
  }
  const sessions = [];
  Object.entries(ctx.data.batchAttendance || {}).forEach(([date, byBatch]) => {
    if (!inRange(date, from, to)) return;
    Object.entries(byBatch || {}).forEach(([key, marks]) => {
      const [className, section = ''] = key.split('||');
      if (cls && className !== cls.name) return;
      if (sec != null && section !== sec) return;
      const rows = Object.entries(marks || {}).filter(([id]) => ctx.byId.has(id));
      if (!rows.length) return;
      const absent = rows.filter(([, m]) => m !== 'P').map(([id]) => ctx.byId.get(id).name);
      sessions.push({ date, class: className, batch: section, subject: ctx.subjectOf(className, section), present: rows.length - absent.length, absent: absent.length, absent_names: absent.slice(0, 40) });
    });
  });
  sessions.sort((a, b) => b.date.localeCompare(a.date) || a.class.localeCompare(b.class) || a.batch.localeCompare(b.batch));
  const present = sessions.reduce((n, s) => n + s.present, 0);
  const total = present + sessions.reduce((n, s) => n + s.absent, 0);
  // Batches that meet on a single day asked about but have no attendance marked yet.
  let unmarked;
  if (from === to) {
    const day = DAYS[(new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7];
    unmarked = [];
    ctx.classes.filter((c) => !cls || c.name === cls.name).forEach((c) => (c.sections || []).forEach((s) => {
      if (sec != null && s !== sec) return;
      const t = c.timings?.[s] || {};
      if ((t.days || []).includes(day) && !sessions.some((x) => x.class === c.name && x.batch === s)) unmarked.push(`${c.name} ${s}`);
    }));
  }
  return {
    period: from === to ? from : `${from} to ${to}`,
    overall: { marks: total, present, absent: total - present, pct: pct(present, total) },
    sessions: sessions.slice(0, 80),
    sessions_total: sessions.length,
    ...(unmarked ? { scheduled_but_not_marked: unmarked } : {}),
  };
}

function feesReport(ctx, args) {
  if (!ctx.canMoney) throw new ToolError('Teachers do not have access to fees.');
  const month = ctx.today.slice(0, 7);
  const from = isDate(args.from) ? args.from : `${month}-01`;
  const to = isDate(args.to) ? args.to : ctx.today;
  let pool = ctx.students;
  if (args.className) {
    const cls = findClass(ctx, args.className);
    pool = pool.filter((s) => s.className === cls.name);
  }
  const ids = new Set(pool.map((s) => s.id));
  const pays = (ctx.data.payments || []).filter((p) => ids.has(p.studentId) && inRange(p.date, from, to));
  const byMode = {};
  pays.forEach((p) => { byMode[p.mode || 'Other'] = (byMode[p.mode || 'Other'] || 0) + (Number(p.amount) || 0); });
  const byMonth = {};
  (ctx.data.payments || []).filter((p) => ids.has(p.studentId)).forEach((p) => {
    const m = String(p.date || '').slice(0, 7);
    if (m) byMonth[m] = (byMonth[m] || 0) + (Number(p.amount) || 0);
  });
  const dues = pool.map((s) => ({ id: s.id, name: s.name, class: s.className, phone: s.phone || null, ...feeOf(ctx, s) }))
    .filter((d) => d.balance > 0)
    .sort((a, b) => b.balance - a.balance);
  return {
    period: `${from} to ${to}`,
    collected: pays.reduce((n, p) => n + (Number(p.amount) || 0), 0),
    payments_count: pays.length,
    by_mode: byMode,
    collected_by_month_last_12: Object.entries(byMonth).sort(([a], [b]) => b.localeCompare(a)).slice(0, 12).map(([m, amount]) => ({ month: m, amount })),
    outstanding_total: dues.reduce((n, d) => n + d.balance, 0),
    students_with_dues: dues.length,
    overdue_count: dues.filter((d) => d.overdue).length,
    top_dues: dues.slice(0, clampLimit(args.limit, 20, 200)),
    recent_payments: pays.sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 15)
      .map((p) => ({ date: p.date, student: ctx.byId.get(p.studentId)?.name, amount: p.amount, mode: p.mode, receipt: p.receiptNo })),
  };
}

function leadsReport(ctx, args) {
  let list = ctx.data.leads || [];
  if (args.status && LEAD_STATUSES.includes(args.status)) list = list.filter((l) => (l.status || 'new') === args.status);
  if (args.open_only) list = list.filter((l) => !['joined', 'dropped'].includes(l.status));
  if (args.className) list = list.filter((l) => norm(l.className).includes(norm(args.className)) || numberIn(l.className) === numberIn(args.className));
  if (isDate(args.from) || isDate(args.to)) list = list.filter((l) => inRange(l.createdAt, args.from, args.to));
  if (args.follow_up_due) list = list.filter((l) => !['joined', 'dropped'].includes(l.status) && l.followUp && l.followUp <= ctx.today);
  const count = (key) => list.reduce((acc, l) => ({ ...acc, [l[key] || 'unknown']: (acc[l[key] || 'unknown'] || 0) + 1 }), {});
  return {
    total: list.length,
    by_status: count('status'),
    by_source: count('source'),
    leads: [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, clampLimit(args.limit, 30, 200))
      .map((l) => ({ name: l.name, phone: l.phone || null, class: l.className, status: l.status || 'new', source: l.source, follow_up: l.followUp || null, created: l.createdAt, note: l.note || '' })),
  };
}

/* ───────── proposals (confirmed by the user in the app) ───────── */

const action = (type, title, lines, payload, warnings = []) => ({
  id: newId(), type, title, lines: lines.filter((l) => l && l[1] !== undefined && l[1] !== null && l[1] !== ''), warnings, payload, status: 'pending',
});
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const cleanDays = (list) => [...new Set((Array.isArray(list) ? list : String(list || '').split(/[\s,]+/))
  .map((d) => DAYS.find((x) => norm(d).startsWith(x.toLowerCase()))).filter(Boolean))]
  .sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));
const cleanTime = (t) => {
  const m = String(t || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return '';
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3]) h = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};
const requireRole = (ctx, roles, what) => {
  if (!roles.includes(ctx.role)) throw new ToolError(`Your account (${ctx.role}) cannot ${what}.`);
};
const ownBatch = (ctx, className, section) => {
  if (ctx.role === 'teacher' && !teachesBatch(ctx.teacher, className, section)) {
    throw new ToolError(`You do not teach ${className}${section ? ` batch ${section}` : ''}. Only the admin can do this.`);
  }
};

function resolveBatches(ctx, cls, batches) {
  const list = (Array.isArray(batches) ? batches : batches ? [batches] : []).filter((b) => String(b || '').trim());
  if (!list.length) return (cls.sections || []).length ? [findBatch(ctx, cls, '')] : [];
  return [...new Set(list.map((b) => findBatch(ctx, cls, b)))];
}

function proposeAddStudent(ctx, a) {
  requireRole(ctx, ['admin', 'teacher', 'receptionist'], 'add students');
  const name = String(a.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) throw new ToolError('The student needs a name.');
  const cls = findClass(ctx, a.className);
  const batches = resolveBatches(ctx, cls, a.batches);
  batches.forEach((b) => ownBatch(ctx, cls.name, b));
  if (ctx.role === 'teacher' && !batches.length) ownBatch(ctx, cls.name, '');
  const phone = a.phone ? phone10(a.phone) : '';
  if (a.phone && phone.length !== 10) throw new ToolError(`"${a.phone}" is not a 10-digit phone number.`);
  const fee = a.fee != null && a.fee !== '' ? Math.max(0, Math.round(Number(a.fee)) || 0) : '';
  const feeDate = isDate(a.feeDate) ? a.feeDate : '';
  const medium = a.medium === 'hi' || norm(a.medium).startsWith('hin') ? 'hi' : (a.medium ? 'en' : '');
  const priced = monthlyFee({ className: cls.name, batches }, ctx.classes);
  const warnings = [];
  const same = ctx.students.find((s) => norm(s.name) === norm(name) && s.className === cls.name);
  if (same) warnings.push(`${same.name} is already a student in ${cls.name}. This adds a second record.`);
  if (phone && ctx.canMoney) {
    const sib = ctx.students.filter((s) => phone10(s.phone) === phone);
    if (sib.length) warnings.push(`This number is already saved for ${sib.map((s) => s.name).join(', ')} (siblings share a parent login).`);
  }
  return action('add_student', `Add student · ${name}`, [
    ['Name', name],
    ['Class', cls.name],
    ['Batches', batches.length ? batches.map((b) => [b, ctx.subjectOf(cls.name, b)].filter(Boolean).join(' · ')).join(', ') : 'Whole class'],
    ['Phone', phone || 'Not given'],
    ctx.canMoney ? ['Fee', priced.priced ? `${money(priced.total)} / month (from batch fees)` : fee !== '' ? money(fee) : 'Not set'] : null,
    feeDate ? ['Fee due date', feeDate] : null,
    medium ? ['Medium', medium === 'hi' ? 'Hindi' : 'English'] : null,
  ], { name, className: cls.name, batches, phone, fee: priced.priced ? '' : fee, feeDate, medium }, warnings);
}

function proposeUpdateStudent(ctx, a) {
  requireRole(ctx, ['admin', 'teacher', 'receptionist'], 'edit students');
  const s = findStudent(ctx, a.student);
  const c = a.changes || {};
  const patch = {};
  const lines = [['Student', `${s.name} · ${s.className}`]];
  if (c.name && String(c.name).trim() !== s.name) { patch.name = String(c.name).trim().slice(0, 80); lines.push(['Name', `${s.name} → ${patch.name}`]); }
  let cls = ctx.classOf(s.className);
  if (c.className) {
    if (ctx.role === 'teacher') throw new ToolError('Only the admin or front desk can move a student to another class.');
    cls = findClass(ctx, c.className);
    if (cls.name !== s.className) { patch.className = cls.name; lines.push(['Class', `${s.className} → ${cls.name}`]); }
  }
  if (c.batches !== undefined || patch.className) {
    if (!cls) throw new ToolError(`${s.className} no longer exists. Choose a class.`);
    const batches = resolveBatches(ctx, cls, c.batches);
    batches.forEach((b) => ownBatch(ctx, cls.name, b));
    patch.batches = batches;
    lines.push(['Batches', `${studentBatches(s).join(', ') || 'none'} → ${batches.join(', ') || 'whole class'}`]);
  }
  if (c.phone !== undefined) {
    if (ctx.role === 'teacher') throw new ToolError('Teachers cannot change a saved phone number.');
    const p = phone10(c.phone);
    if (c.phone && p.length !== 10) throw new ToolError(`"${c.phone}" is not a 10-digit phone number.`);
    patch.phone = p;
    lines.push(['Phone', `${s.phone || 'none'} → ${p || 'removed'}`]);
  }
  if (c.fee !== undefined) {
    if (!ctx.canMoney) throw new ToolError('Teachers cannot change fees here.');
    patch.fee = Math.max(0, Math.round(Number(c.fee)) || 0);
    lines.push(['Fee', money(patch.fee)]);
  }
  if (c.feeDate !== undefined && ctx.canMoney) {
    if (c.feeDate && !isDate(c.feeDate)) throw new ToolError('The due date must be YYYY-MM-DD.');
    patch.feeDate = c.feeDate || '';
    lines.push(['Fee due date', patch.feeDate || 'removed']);
  }
  if (c.medium) { patch.medium = norm(c.medium).startsWith('hi') ? 'hi' : 'en'; lines.push(['Medium', patch.medium === 'hi' ? 'Hindi' : 'English']); }
  if (Object.keys(patch).length === 0) throw new ToolError('Nothing to change.');
  return action('update_student', `Edit student · ${s.name}`, lines, { studentId: s.id, patch });
}

function proposeRecordPayment(ctx, a) {
  requireRole(ctx, ['admin', 'receptionist'], 'record fees');
  const s = findStudent(ctx, a.student);
  const amount = Math.round(Number(a.amount));
  if (!(amount > 0)) throw new ToolError('The amount must be more than ₹0.');
  const mode = MODES.find((m) => norm(m).startsWith(norm(a.mode || 'cash').slice(0, 3))) || 'Cash';
  const date = isDate(a.date) ? a.date : ctx.today;
  if (date > ctx.today) throw new ToolError('The payment date cannot be in the future.');
  const fee = feeOf(ctx, s);
  const warnings = amount > fee.balance && fee.balance > 0 ? [`This is more than the ${money(fee.balance)} due; the extra counts as advance.`] : [];
  if (fee.balance === 0) warnings.push('Nothing is due for this student right now; this will count as advance.');
  return action('record_payment', `Record fee · ${s.name}`, [
    ['Student', `${s.name} · ${s.className}`],
    ['Amount', money(amount)],
    ['Mode', mode],
    ['Date', date],
    ['Note', String(a.note || '').trim().slice(0, 200)],
    ['Balance', `${money(fee.balance)} → ${money(Math.max(0, fee.balance - amount))}`],
  ], { studentId: s.id, amount, mode, date, note: String(a.note || '').trim().slice(0, 200) }, warnings);
}

function proposeAddLead(ctx, a) {
  const name = String(a.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) throw new ToolError('The inquiry needs a name.');
  const phone = a.phone ? phone10(a.phone) : '';
  if (a.phone && phone.length !== 10) throw new ToolError(`"${a.phone}" is not a 10-digit phone number.`);
  const cls = a.className ? findClass(ctx, a.className, { required: false }) : null;
  const className = cls?.name || String(a.className || '').trim();
  if (ctx.role === 'teacher' && !(ctx.teacher?.assignments || []).some((x) => x.className === className)) {
    throw new ToolError('Teachers can only add inquiries for the classes they teach.');
  }
  const source = SOURCES.find((s) => norm(s) === norm(a.source)) || 'Call';
  const followUp = isDate(a.followUp) ? a.followUp : ctx.today;
  return action('add_lead', `New inquiry · ${name}`, [
    ['Name', name], ['Phone', phone || 'Not given'], ['Class', className || 'Not given'], ['Source', source], ['Follow up', followUp], ['Note', String(a.note || '').trim()],
  ], { name, phone, className, source, note: String(a.note || '').trim().slice(0, 400), followUp });
}

function proposeMarkAttendance(ctx, a) {
  requireRole(ctx, ['admin', 'teacher'], 'mark attendance');
  const cls = findClass(ctx, a.className);
  const section = findBatch(ctx, cls, a.batch);
  ownBatch(ctx, cls.name, section);
  const date = isDate(a.date) ? a.date : ctx.today;
  if (date > ctx.today) throw new ToolError('Attendance cannot be marked for a future date.');
  const pool = ctx.students.filter((s) => s.className === cls.name && (section ? studentBatches(s).includes(section) : !studentBatches(s).length));
  if (!pool.length) throw new ToolError(`No students in ${cls.name} ${section}.`);
  const absentNames = Array.isArray(a.absent) ? a.absent : [];
  const presentNames = Array.isArray(a.present) ? a.present : [];
  let absent;
  let present;
  if (presentNames.length && !absentNames.length) {
    present = presentNames.map((n) => findStudent(ctx, n, pool));
    absent = pool.filter((s) => !present.includes(s));
  } else {
    absent = absentNames.map((n) => findStudent(ctx, n, pool));
    present = pool.filter((s) => !absent.includes(s));
  }
  const already = ctx.data.batchAttendance?.[date]?.[`${cls.name}||${section}`];
  return action('mark_attendance', `Attendance · ${cls.name}${section ? ` ${section}` : ''} · ${date}`, [
    ['Batch', `${cls.name}${section ? ` · ${section}` : ''}${ctx.subjectOf(cls.name, section) ? ` · ${ctx.subjectOf(cls.name, section)}` : ''}`],
    ['Date', date],
    ['Present', `${present.length}`],
    ['Absent', absent.length ? `${absent.length}: ${absent.map((s) => s.name).join(', ')}` : 'None'],
  ], { date, className: cls.name, section, presentIds: present.map((s) => s.id), absentIds: absent.map((s) => s.id) },
  already && Object.keys(already).length ? ['Attendance for this batch and date is already marked; this replaces it.'] : []);
}

function proposeCreateBatch(ctx, a) {
  requireRole(ctx, ['admin', 'teacher'], 'create batches');
  const className = String(a.className || '').trim();
  const section = String(a.batch || '').trim().slice(0, 40);
  if (!className) throw new ToolError('Which class is the batch for?');
  if (!section) throw new ToolError('Give the batch a name, e.g. "A" or "Morning".');
  const existingClass = findClass(ctx, className, { required: false });
  const clsName = existingClass?.name || className.slice(0, 60);
  const existing = existingClass && (existingClass.sections || []).find((s) => norm(s) === norm(section));
  const before = existing ? existingClass.timings?.[existing] || {} : {};
  if (existing) ownBatch(ctx, clsName, existing);
  let teacherId = '';
  const teachers = ctx.data.teachers || [];
  if (a.teacher && ctx.role === 'admin') {
    const want = norm(a.teacher);
    const hits = teachers.filter((t) => norm(t.name) === want || norm(t.name).includes(want));
    if (hits.length !== 1) throw new ToolError(hits.length ? `More than one teacher matches "${a.teacher}": ${hits.map((t) => t.name).join(', ')}.` : `No teacher matches "${a.teacher}". Teachers: ${teachers.map((t) => t.name).join(', ') || 'none'}.`);
    teacherId = hits[0].id;
  } else if (existing) {
    teacherId = teachers.find((t) => teachesBatch(t, clsName, existing))?.id || '';
  }
  const days = a.days !== undefined ? cleanDays(a.days) : before.days || [];
  const start = a.start !== undefined ? cleanTime(a.start) : before.start || '';
  const end = a.end !== undefined ? cleanTime(a.end) : before.end || '';
  if (a.start && !start) throw new ToolError(`"${a.start}" is not a time. Use e.g. 16:00 or 4 PM.`);
  if (a.end && !end) throw new ToolError(`"${a.end}" is not a time. Use e.g. 17:30 or 5:30 PM.`);
  const payload = {
    className: clsName, section: existing || section,
    days, start, end,
    subject: a.subject !== undefined ? String(a.subject).trim().slice(0, 60) : before.subject || '',
    room: a.room !== undefined ? String(a.room).trim().slice(0, 40) : before.room || '',
    medium: a.medium ? (norm(a.medium).startsWith('hi') ? 'hi' : 'en') : before.medium || 'en',
    fee: a.fee !== undefined ? Math.max(0, Math.round(Number(a.fee)) || 0) : Number(before.fee) || 0,
    teacherId: ctx.role === 'admin' ? teacherId : '',
    original: existing ? { className: clsName, section: existing } : null,
  };
  return action('create_batch', `${existing ? 'Update' : 'Create'} batch · ${clsName} ${payload.section}`, [
    ['Class', `${clsName}${existingClass ? '' : ' (new class)'}`],
    ['Batch', payload.section],
    ['Subject', payload.subject || 'Not set'],
    ['Days', payload.days.join(', ') || 'Not set'],
    ['Time', payload.start ? `${payload.start}${payload.end ? ` – ${payload.end}` : ''}` : 'Not set'],
    ['Room', payload.room],
    ctx.canMoney ? ['Monthly fee', payload.fee ? money(payload.fee) : 'Not set'] : null,
    ctx.role === 'admin' ? ['Teacher', teachers.find((t) => t.id === teacherId)?.name || 'None'] : null,
  ], payload, existing ? ['This batch already exists; its details will be updated.'] : []);
}

function proposeSaveTestMarks(ctx, a) {
  requireRole(ctx, ['admin', 'teacher'], 'enter test marks');
  const cls = findClass(ctx, a.className);
  const section = findBatch(ctx, cls, a.batch);
  ownBatch(ctx, cls.name, section);
  const title = String(a.title || '').trim().slice(0, 120);
  if (!title) throw new ToolError('Give the test a name.');
  const maxMarks = Number(a.maxMarks);
  if (!(maxMarks > 0)) throw new ToolError('What are the maximum marks?');
  const date = isDate(a.date) ? a.date : ctx.today;
  const pool = ctx.students.filter((s) => s.className === cls.name && (section ? studentBatches(s).includes(section) : true));
  const scores = {};
  const shown = [];
  for (const row of Array.isArray(a.scores) ? a.scores : []) {
    const s = findStudent(ctx, row.student, pool);
    const marks = Number(row.marks);
    if (!Number.isFinite(marks) || marks < 0 || marks > maxMarks) throw new ToolError(`${s.name}'s marks must be between 0 and ${maxMarks}.`);
    scores[s.id] = marks;
    shown.push(`${s.name} ${marks}`);
  }
  if (!shown.length) throw new ToolError('Give at least one student\'s marks.');
  const missing = pool.filter((s) => scores[s.id] === undefined);
  return action('save_test', `Test marks · ${title}`, [
    ['Test', title],
    ['Batch', `${cls.name}${section ? ` · ${section}` : ''}`],
    ['Subject', String(a.subject || ctx.subjectOf(cls.name, section) || '').trim()],
    ['Date', date],
    ['Max marks', String(maxMarks)],
    ['Marks', shown.join(', ')],
  ], {
    title, className: cls.name, section, subject: String(a.subject || ctx.subjectOf(cls.name, section) || '').trim(), date, maxMarks, scores,
  }, missing.length ? [`No marks given for ${missing.length} student(s): ${missing.slice(0, 8).map((s) => s.name).join(', ')}${missing.length > 8 ? '…' : ''}.`] : []);
}

/* ───────── tool list for the model ───────── */

const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });
const DATE = 'Date as YYYY-MM-DD';
const CLASS_FILTERS = {
  className: str('Class name, e.g. "Class 10" (optional)'),
  batch: str('Batch name or its subject within the class (optional; needs className)'),
};

const TOOLS = [
  {
    name: 'institute_overview', label: 'Checking classes and batches',
    description: 'Institute summary: today\'s date, counts, every class with its batches (subject, days, time, room, fee, teachers, student count), and teachers. Call this first when you need class or batch names.',
    parameters: { type: 'object', properties: {} },
    run: instituteOverview,
  },
  {
    name: 'find_students', label: 'Looking up students',
    description: 'Lists students with attendance (classes marked, present, absent, %), test average %, and (admin/front desk) phone and fee status. Filter, sort and limit to answer "top 10 by marks", "most absences this month", "who owes fees", "who was absent on a date". Metrics use only the from/to period when given.',
    parameters: {
      type: 'object',
      properties: {
        ...CLASS_FILTERS,
        subject: str('Only students in a batch of this subject (optional)'),
        search: str('Part of a name or phone number (optional)'),
        from: str(`${DATE}: start of the period for attendance and test metrics (optional)`),
        to: str(`${DATE}: end of the period (optional)`),
        absent_on: str(`${DATE}: only students marked absent on this day (optional)`),
        fee_status: { type: 'string', enum: ['due', 'overdue', 'paid'], description: 'Fee filter (admin/front desk only, optional)' },
        min_classes: num('Only students with at least this many attendance marks in the period (optional)'),
        sort_by: { type: 'string', enum: Object.keys(SORTS), description: 'Sort key (default name)' },
        order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order; numbers default to desc' },
        limit: num('How many to return (default 20, max 200)'),
      },
    },
    run: findStudents,
  },
  {
    name: 'student_profile', label: 'Opening the student\'s record',
    description: 'Everything about one student: batches, attendance by month, absent dates, every test with rank, payments and fee status.',
    parameters: {
      type: 'object',
      properties: { student: str('Student name, id or phone'), from: str(`${DATE} (optional)`), to: str(`${DATE} (optional)`) },
      required: ['student'],
    },
    run: studentProfile,
  },
  {
    name: 'test_results', label: 'Checking test marks',
    description: 'Tests with averages, highest/lowest, toppers; with include_scores the full ranked list of students for each test.',
    parameters: {
      type: 'object',
      properties: {
        ...CLASS_FILTERS,
        subject: str('Subject (optional)'), title: str('Part of the test name (optional)'),
        from: str(`${DATE} (optional)`), to: str(`${DATE} (optional)`),
        include_scores: { type: 'boolean', description: 'Include each student\'s marks and rank' },
        limit: num('How many tests (default 10)'),
      },
    },
    run: testResults,
  },
  {
    name: 'attendance_report', label: 'Checking attendance',
    description: 'Attendance sessions (date, batch, present/absent counts and absent names) for a day or period, with overall %. For a single day it also lists batches scheduled that day that have no attendance marked. Defaults to today.',
    parameters: {
      type: 'object',
      properties: { ...CLASS_FILTERS, date: str(`${DATE}: a single day`), from: str(`${DATE}: start`), to: str(`${DATE}: end`) },
    },
    run: attendanceReport,
  },
  {
    name: 'fees_report', label: 'Checking fees', roles: ['admin', 'receptionist'],
    description: 'Fee collection for a period (default this month): total collected, by mode, by month, outstanding dues sorted by balance, overdue count, recent payments.',
    parameters: {
      type: 'object',
      properties: { className: str('Class (optional)'), from: str(`${DATE} (optional)`), to: str(`${DATE} (optional)`), limit: num('How many dues to list (default 20)') },
    },
    run: feesReport,
  },
  {
    name: 'leads_report', label: 'Checking inquiries',
    description: 'Inquiries (leads) with counts by status and source. Statuses: new, contacted, visit, joined, dropped.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: LEAD_STATUSES }, open_only: { type: 'boolean', description: 'Exclude joined and dropped' },
        follow_up_due: { type: 'boolean', description: 'Only open leads whose follow-up date is today or earlier' },
        className: str('Class (optional)'), from: str(`${DATE}: created from`), to: str(`${DATE}: created to`), limit: num('Default 30'),
      },
    },
    run: leadsReport,
  },
  {
    name: 'propose_add_student', label: 'Preparing a new student', write: true,
    description: 'Prepare adding a student. Does NOT save: shows the user a card to confirm. Class must exist; batch is required when the class has more than one.',
    parameters: {
      type: 'object',
      properties: {
        name: str('Full name'), className: str('Class name'),
        batches: { type: 'array', items: { type: 'string' }, description: 'Batch names or subjects in that class' },
        phone: str('Parent phone, 10 digits (optional)'), fee: num('Total fee in rupees, only when the batches have no monthly fee (optional)'),
        feeDate: str(`${DATE}: fee due date (optional)`), medium: { type: 'string', enum: ['en', 'hi'], description: 'Teaching medium (optional)' },
      },
      required: ['name', 'className'],
    },
    run: proposeAddStudent,
  },
  {
    name: 'propose_update_student', label: 'Preparing student changes', write: true,
    description: 'Prepare editing a student (name, class, batches, phone, fee, fee due date, medium). Does NOT save: the user confirms a card.',
    parameters: {
      type: 'object',
      properties: {
        student: str('Student name or id'),
        changes: {
          type: 'object',
          properties: {
            name: str('New name'), className: str('New class'), batches: { type: 'array', items: { type: 'string' }, description: 'The full new list of batches' },
            phone: str('New phone'), fee: num('New fee'), feeDate: str(DATE), medium: { type: 'string', enum: ['en', 'hi'] },
          },
        },
      },
      required: ['student', 'changes'],
    },
    run: proposeUpdateStudent,
  },
  {
    name: 'propose_record_payment', label: 'Preparing a fee entry', write: true, roles: ['admin', 'receptionist'],
    description: 'Prepare recording a fee payment. Does NOT save: the user confirms a card.',
    parameters: {
      type: 'object',
      properties: {
        student: str('Student name or id'), amount: num('Rupees'), mode: { type: 'string', enum: MODES },
        date: str(`${DATE} (default today)`), note: str('Optional, e.g. "October fee"'),
      },
      required: ['student', 'amount'],
    },
    run: proposeRecordPayment,
  },
  {
    name: 'propose_add_lead', label: 'Preparing an inquiry', write: true,
    description: 'Prepare saving a new inquiry (lead). Does NOT save: the user confirms a card.',
    parameters: {
      type: 'object',
      properties: {
        name: str('Name'), phone: str('10-digit phone (optional)'), className: str('Class asked about (optional)'),
        source: { type: 'string', enum: SOURCES }, note: str('Optional'), followUp: str(`${DATE} (default today)`),
      },
      required: ['name'],
    },
    run: proposeAddLead,
  },
  {
    name: 'propose_mark_attendance', label: 'Preparing attendance', write: true, roles: ['admin', 'teacher'],
    description: 'Prepare marking one batch\'s attendance for a day: give the absent students (everyone else present), or only the present students. Does NOT save: the user confirms.',
    parameters: {
      type: 'object',
      properties: {
        className: str('Class'), batch: str('Batch or subject'), date: str(`${DATE} (default today)`),
        absent: { type: 'array', items: { type: 'string' }, description: 'Names of absent students' },
        present: { type: 'array', items: { type: 'string' }, description: 'Names of present students (when only these are given, the rest are absent)' },
      },
      required: ['className'],
    },
    run: proposeMarkAttendance,
  },
  {
    name: 'propose_create_batch', label: 'Preparing a batch', write: true, roles: ['admin', 'teacher'],
    description: 'Prepare creating a batch (or updating one if it exists). A new class name creates the class. Does NOT save: the user confirms.',
    parameters: {
      type: 'object',
      properties: {
        className: str('Class, e.g. "Class 10"'), batch: str('Batch name, e.g. "A" or "Evening"'), subject: str('Subject'),
        days: { type: 'array', items: { type: 'string', enum: DAYS } }, start: str('Start time, e.g. 16:00'), end: str('End time'),
        room: str('Room'), fee: num('Monthly fee in rupees'), teacher: str('Teacher name (admin only)'), medium: { type: 'string', enum: ['en', 'hi'] },
      },
      required: ['className', 'batch'],
    },
    run: proposeCreateBatch,
  },
  {
    name: 'propose_save_test_marks', label: 'Preparing test marks', write: true, roles: ['admin', 'teacher'],
    description: 'Prepare saving a new test with students\' marks for one batch. Does NOT save: the user confirms.',
    parameters: {
      type: 'object',
      properties: {
        className: str('Class'), batch: str('Batch or subject'), title: str('Test name'), subject: str('Subject (optional)'),
        date: str(`${DATE} (default today)`), maxMarks: num('Maximum marks'),
        scores: { type: 'array', items: { type: 'object', properties: { student: str('Name'), marks: num('Marks') }, required: ['student', 'marks'] } },
      },
      required: ['className', 'title', 'maxMarks', 'scores'],
    },
    run: proposeSaveTestMarks,
  },
];

/** The tools this role may use, in the OpenAI Responses "function" format. */
export function toolsFor(role) {
  return TOOLS.filter((t) => !t.roles || t.roles.includes(role))
    .map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters }));
}

export const toolLabel = (name) => TOOLS.find((t) => t.name === name)?.label || 'Working';

/** Runs one tool. Returns { output } for the model and, for proposals, the `action` card for the user. */
export function runTool(ctx, name, rawArgs) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool || (tool.roles && !tool.roles.includes(ctx.role))) return { output: { error: `Tool ${name} is not available for your role.` } };
  let args = {};
  try {
    args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : rawArgs || {};
  } catch {
    return { output: { error: 'The tool arguments were not valid JSON.' } };
  }
  try {
    const result = tool.run(ctx, args);
    if (tool.write) {
      return {
        action: result,
        output: { proposed: true, action_id: result.id, summary: result.title, details: Object.fromEntries(result.lines), warnings: result.warnings, note: 'Shown to the user as a card. It is NOT saved until they press Confirm.' },
      };
    }
    return { output: result };
  } catch (err) {
    if (err instanceof ToolError) return { output: { error: err.message } };
    console.error('[assistant tool]', name, err);
    return { output: { error: 'This lookup failed. Try a simpler question.' } };
  }
}
