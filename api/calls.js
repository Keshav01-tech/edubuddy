// AI fee calls over Vobiz. The app rings a parent; Vobiz streams the call audio to the voice bridge
// (voice-bridge/server.js), which talks with the parent through OpenAI's realtime voice model. The agent tells the
// parent the pending fee, answers questions about fees, attendance and marks, notes a promised payment date and,
// when asked, connects the parent to the institute's office.
//
//   POST /api/calls                       signed-in admin or front desk: { action: 'list' | 'start' | 'settings' }
//   POST /api/calls?step=answer&call&sig  Vobiz: the parent picked up → XML that streams audio to the bridge
//   POST /api/calls?step=hangup&call&sig  Vobiz: the call ended
//   POST /api/calls?step=dial&call&sig    Vobiz (after a transfer): XML that connects the office number
//   POST /api/calls?step=context&call&sig the bridge: instructions and tools for this call
//   POST /api/calls?step=event&call&sig   the bridge: outcome, transcript, transfer, status
//   GET  /api/calls?step=cron             Vercel Cron (Authorization: Bearer CRON_SECRET): daily automatic calls
//
// Environment: VOBIZ_AUTH_ID, VOBIZ_AUTH_TOKEN, VOBIZ_FROM_NUMBER (your Vobiz number), VOICE_BRIDGE_URL
// (wss://…/stream), CALLS_SECRET (shared with the bridge), PUBLIC_BASE_URL (https://your-app), CRON_SECRET.
import crypto from 'node:crypto';
import { getDb } from './_lib/db.js';
import { readToken, bearer } from './_lib/auth.js';
import { feeStatus, studentBatches } from '../src/services/batchRules.js';

export const config = { maxDuration: 60 };

export const MAX_PER_START = 25;
const MAX_PER_INSTITUTE_RUN = 30;
// Vobiz cuts the call after this many seconds; the agent is told to finish well before.
const CALL_TIME_LIMIT = 360;
const DEFAULT_SETTINGS = { auto: false, language: 'hi', gapDays: 7, graceDays: 0, officeNumber: '' };
export const OUTCOMES = ['promised', 'paid_already', 'callback', 'dispute', 'refused', 'wrong_person', 'transferred', 'not_reached', 'unclear'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const newId = () => crypto.randomUUID();
const istNow = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600 * 1000);
export const istToday = (now = new Date()) => istNow(now).toISOString().slice(0, 10);
const addDays = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const xml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ───────── numbers, settings, signatures ───────── */

/** A dialable Indian number as Vobiz expects it (country code, digits only), or ''. */
export function callNumber(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return /^[1-9]\d{10,14}$/.test(digits) ? digits : '';
}

export function cleanSettings(value = {}) {
  const int = (v, lo, hi, d) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  return {
    auto: value.auto === true,
    language: ['hi', 'hinglish', 'en'].includes(value.language) ? value.language : 'hi',
    gapDays: int(value.gapDays, 1, 60, DEFAULT_SETTINGS.gapDays),
    graceDays: int(value.graceDays, 0, 60, DEFAULT_SETTINGS.graceDays),
    officeNumber: callNumber(value.officeNumber),
  };
}

const callsSecret = (env) => env.CALLS_SECRET || '';
/** The per-call key that Vobiz and the bridge send back, so nobody else can act on a call. */
export function signCall(callId, env = process.env) {
  return crypto.createHmac('sha256', callsSecret(env)).update(`call:${callId}`).digest('base64url').slice(0, 32);
}
export function callSignatureOk(callId, sig, env = process.env) {
  if (!callsSecret(env) || !callId || !sig) return false;
  const want = Buffer.from(signCall(callId, env));
  const got = Buffer.from(String(sig));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function setupStatus(env = process.env) {
  const missing = ['VOBIZ_AUTH_ID', 'VOBIZ_AUTH_TOKEN', 'VOBIZ_FROM_NUMBER', 'VOICE_BRIDGE_URL', 'CALLS_SECRET', 'PUBLIC_BASE_URL']
    .filter((k) => !env[k]);
  return { ready: missing.length === 0, missing };
}

const baseUrl = (env) => String(env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
/** The bridge's WebSocket address: wss://…/stream, even if it was saved as https://host. */
export function bridgeUrl(value) {
  let v = String(value || '').trim();
  if (!v) return '';
  v = v.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  if (!/^wss?:\/\//i.test(v)) v = `wss://${v}`;
  const u = new URL(v);
  if (u.pathname === '/' || u.pathname === '') u.pathname = '/stream';
  return u.toString();
}
const stepUrl = (env, step, callId) => `${baseUrl(env)}/api/calls?step=${step}&call=${encodeURIComponent(callId)}&sig=${signCall(callId, env)}`;

async function vobiz(env, path, body) {
  const res = await fetch(`https://api.vobiz.ai/api/v1/Account/${encodeURIComponent(env.VOBIZ_AUTH_ID)}/${path}`, {
    method: 'POST',
    headers: { 'X-Auth-ID': env.VOBIZ_AUTH_ID, 'X-Auth-Token': env.VOBIZ_AUTH_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => { throw new HttpError(502, 'Could not reach Vobiz.'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, data.error || data.message || `Vobiz refused the request (${res.status}).`);
  return data;
}

/* ───────── who owes what ───────── */

/** Students with a fee balance and a number to call: { student, due, feeDate, monthly }. */
export function owingStudents(students, payments, today) {
  const paid = new Map();
  payments.forEach((p) => paid.set(p.studentId, (paid.get(p.studentId) || 0) + (Number(p.amount) || 0)));
  return students.map((s) => {
    const st = feeStatus(s, paid.get(s.id) || 0, today);
    const due = Math.max(0, (Number(st.fee) || 0) - (paid.get(s.id) || 0));
    return { student: s, due, paid: paid.get(s.id) || 0, charged: Number(st.fee) || 0, feeDate: st.feeDate || s.feeDate || '', monthly: st.monthly || 0 };
  }).filter((o) => o.due > 0);
}

/**
 * Whom the daily run calls: a balance whose due date passed more than graceDays ago, a phone number, not reached in the
 * last gapDays, not tried today, and no promised date that is still ahead.
 */
export function dueForCall(owing, calls, settings, today) {
  const reached = new Map();
  const tried = new Map();
  const promised = new Map();
  const later = (map, key, value) => { if (value > (map.get(key) || '')) map.set(key, value); };
  calls.forEach((c) => {
    const at = new Date(c.createdAt);
    if (Number.isNaN(at.getTime())) return;
    const day = istToday(at);
    later(tried, c.studentId, day);
    if (c.outcome && c.outcome !== 'not_reached') later(reached, c.studentId, day);
    if (c.outcome === 'promised' && c.promiseDate) later(promised, c.studentId, c.promiseDate);
  });
  const cutoff = addDays(today, -settings.graceDays);
  return owing.filter((o) => o.feeDate && o.feeDate < cutoff
    && callNumber(o.student.phone)
    && !(reached.get(o.student.id) && reached.get(o.student.id) > addDays(today, -settings.gapDays))
    && !(tried.get(o.student.id) && tried.get(o.student.id) >= today)
    && !(promised.get(o.student.id) && promised.get(o.student.id) >= today));
}

/* ───────── what the agent knows ───────── */

const parseKey = (key) => { const [className, section = ''] = String(key || '').split('||'); return { className, section }; };
const reaches = (s, className, section) => s.className === className && (!section || studentBatches(s).includes(section) || !studentBatches(s).length);

/** The facts the agent may share about one student: fees, attendance (last 30 days) and recent marks. */
export async function studentFacts(db, instituteId, student, today) {
  const by = (name, extra = {}) => db.collection(name).find({ instituteId, ...extra }).toArray();
  const [classes, payments, attendance, tests] = await Promise.all([
    by('classes'), by('payments', { studentId: student.id }), by('attendance'), by('tests'),
  ]);
  const cls = classes.find((c) => c.name === student.className);
  const subjectOf = (section) => cls?.timings?.[section]?.subject || '';
  const paid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const st = feeStatus(student, paid, today);
  const charged = Number(st.fee) || 0;
  const lastPay = [...payments].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];

  const since = addDays(today, -30);
  const days = new Map();
  const absences = [];
  attendance.forEach((a) => {
    const mark = a.marks?.[student.id];
    if (!mark || a.date < since || a.date > today) return;
    if (a.batchKey !== 'day' && parseKey(a.batchKey).className !== student.className) return;
    const prev = days.get(a.date);
    days.set(a.date, prev === 'P' || mark === 'P' ? 'P' : 'A');
    if (mark !== 'P') absences.push(`${a.date}${a.batchKey !== 'day' && subjectOf(parseKey(a.batchKey).section) ? ` (${subjectOf(parseKey(a.batchKey).section)})` : ''}`);
  });
  const present = [...days.values()].filter((m) => m === 'P').length;

  const marks = tests
    .filter((t) => reaches(student, t.className, t.section) && t.scores && t.scores[student.id] !== undefined && t.scores[student.id] !== '')
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .slice(0, 5)
    .map((t) => {
      const all = Object.values(t.scores).map(Number).filter(Number.isFinite);
      return {
        test: t.title || 'Test', subject: t.subject || subjectOf(t.section) || '', date: t.date || '',
        marks: Number(t.scores[student.id]), outOf: Number(t.maxMarks) || null,
        classAverage: all.length ? Math.round((all.reduce((s, n) => s + n, 0) / all.length) * 10) / 10 : null,
      };
    });

  return {
    student: student.name,
    class: student.className || '',
    batches: studentBatches(student).map((b) => [b, subjectOf(b)].filter(Boolean).join(' ')).join(', '),
    fees: {
      monthlyFee: st.monthly || null,
      monthsBilled: st.months || null,
      totalCharged: charged,
      paid,
      balance: Math.max(0, charged - paid),
      dueDate: st.feeDate || student.feeDate || null,
      lastPayment: lastPay ? { date: lastPay.date, amount: Number(lastPay.amount) || 0, mode: lastPay.mode || '' } : null,
    },
    attendanceLast30Days: {
      daysMarked: days.size, present, absent: days.size - present,
      percent: days.size ? Math.round((present / days.size) * 100) : null,
      absentOn: absences.slice(-8),
    },
    recentTests: marks,
  };
}

const LANGUAGE_RULES = {
  hi: 'Speak natural, polite Hindi (Devanagari words, the way people speak on the phone). Use simple words; English words like "fees", "test", "batch" are fine.',
  hinglish: 'Speak natural Hinglish — a friendly mix of Hindi and English, the way parents in Indian cities talk.',
  en: 'Speak clear, simple Indian English.',
};

export function agentInstructions({ institute, settings, facts, today }) {
  const canTransfer = !!settings.officeNumber;
  return [
    `You are the friendly AI phone assistant of "${institute.name}", a coaching institute. You are on an outgoing phone call to the parent or guardian of ${facts.student}.`,
    `Today is ${today}.`,
    LANGUAGE_RULES[settings.language] || LANGUAGE_RULES.hi,
    'If the parent clearly prefers another language (Hindi, Hinglish or English), switch to it.',
    '',
    'How the call goes:',
    `1. Greet them, say you are the AI assistant calling from ${institute.name}, and ask if you are speaking with ${facts.student}'s parent or guardian. Keep this to one or two short sentences.`,
    '2. Only after they confirm, share any details. If it is someone else, politely ask them to have the parent call the institute, call record_outcome with outcome "wrong_person", say goodbye and call end_call. Never share fees, attendance or marks with anyone else.',
    '3. Tell them politely how much fee is pending and since when, using the facts below. Speak amounts in rupees, naturally (e.g. "barah hazaar paanch sau rupaye").',
    '4. Ask when they will be able to pay. If they give a day, turn it into a date (YYYY-MM-DD, using today\'s date), repeat it back, and call record_outcome with outcome "promised" and that promise_date.',
    '5. Answer their questions about this student\'s fees, recent attendance and recent test marks — only from the facts below. If you do not know something (discounts, fee changes, refunds, payment links, anything not in the facts), say the office will help with that.',
    canTransfer
      ? '6. If they want to talk to someone at the institute, or the matter needs a person (discount, dispute, complaint), offer to connect them; if they agree, say one short line that you are connecting them, then call transfer_to_office.'
      : `6. If they want to talk to someone at the institute, ask them to call the institute${institute.phone ? ` on ${institute.phone}` : ''}.`,
    '7. Before the call ends, always call record_outcome once with the best outcome: promised, paid_already (they say they already paid — say the office will check and update), callback (asked to be called later), dispute (they disagree with the amount), refused, wrong_person, or unclear. Put a one-line note in English for the office.',
    '8. End warmly: thank them, say your last sentence, then call end_call in the same turn.',
    '',
    'Rules: Be warm, respectful and brief — this is a reminder, not a demand. Never threaten, shame, mention penalties or late fees that are not in the facts, or pressure the parent. Do not promise discounts or changes. Keep each reply to one or two short sentences and let them speak. If they are busy, offer to call later (outcome "callback"). Keep the whole call under three minutes.',
    '',
    `Facts you may use (JSON):\n${JSON.stringify({ institute: { name: institute.name, phone: institute.phone || null }, ...facts })}`,
  ].join('\n');
}

export function agentTools(settings) {
  return [
    {
      type: 'function',
      name: 'record_outcome',
      description: 'Save how the call went for the institute office. Call once before ending; call again only if it changed.',
      parameters: {
        type: 'object',
        properties: {
          outcome: { type: 'string', enum: ['promised', 'paid_already', 'callback', 'dispute', 'refused', 'wrong_person', 'unclear'] },
          promise_date: { type: 'string', description: 'YYYY-MM-DD the parent promised to pay by, or empty' },
          note: { type: 'string', description: 'One short line in English for the office' },
        },
        required: ['outcome', 'promise_date', 'note'],
      },
    },
    ...(settings.officeNumber ? [{
      type: 'function',
      name: 'transfer_to_office',
      description: 'Connect the parent to a person at the institute office. Say one short line first.',
      parameters: { type: 'object', properties: {} },
    }] : []),
    {
      type: 'function',
      name: 'end_call',
      description: 'Hang up after your goodbye sentence.',
      parameters: { type: 'object', properties: { reason: { type: 'string' } } },
    },
  ];
}

/* ───────── placing calls ───────── */

async function instituteInfo(db, instituteId) {
  const inst = await db.collection('institutes').findOne({ _id: instituteId });
  return {
    name: inst?.profile?.name || inst?.school || 'your coaching institute',
    phone: inst?.profile?.phone || '',
    settings: cleanSettings({ ...DEFAULT_SETTINGS, ...(inst?.callSettings || {}) }),
  };
}

async function callStudents(db, instituteId, list, info, by, env) {
  const status = setupStatus(env);
  if (!status.ready) throw new HttpError(400, `AI calls are not set up yet. Missing: ${status.missing.join(', ')}.`);
  const placed = [];
  const failed = [];
  for (const o of list) {
    const s = o.student;
    const to = callNumber(s.phone);
    if (!to) { failed.push({ studentId: s.id, name: s.name, error: 'No valid phone number.' }); continue; }
    const id = newId();
    const call = {
      _id: `${instituteId}:${id}`, id, instituteId, studentId: s.id, studentName: s.name, className: s.className || '',
      phoneLast4: to.slice(-4), due: o.due, feeDate: o.feeDate || '', language: info.settings.language,
      by, status: 'queued', outcome: '', promiseDate: '', note: '', transcript: [], createdAt: new Date(),
    };
    await db.collection('feeCalls').insertOne(call);
    try {
      const r = await vobiz(env, 'Call/', {
        from: callNumber(env.VOBIZ_FROM_NUMBER) || env.VOBIZ_FROM_NUMBER,
        to,
        answer_url: stepUrl(env, 'answer', id),
        answer_method: 'POST',
        hangup_url: stepUrl(env, 'hangup', id),
        hangup_method: 'POST',
        time_limit: CALL_TIME_LIMIT,
        hangup_on_ring: 45,
        caller_name: info.name.slice(0, 50),
      });
      await db.collection('feeCalls').updateOne({ _id: call._id }, { $set: { status: 'ringing', requestUuid: r.request_uuid || '' } });
      placed.push({ id, studentId: s.id, name: s.name });
    } catch (err) {
      await db.collection('feeCalls').updateOne({ _id: call._id }, { $set: { status: 'failed', outcome: 'not_reached', error: err.message } });
      failed.push({ studentId: s.id, name: s.name, error: err.message });
    }
  }
  return { placed, failed };
}

async function owingIn(db, instituteId, today) {
  const [students, payments] = await Promise.all([
    db.collection('students').find({ instituteId }).toArray(),
    db.collection('payments').find({ instituteId }).toArray(),
  ]);
  return owingStudents(students, payments, today);
}

export async function runCron(db, env = process.env, now = new Date()) {
  if (!setupStatus(env).ready) return { skipped: 'not set up' };
  const today = istToday(now);
  const institutes = await db.collection('institutes').find({ 'callSettings.auto': true }).toArray();
  const report = [];
  for (const inst of institutes) {
    const info = await instituteInfo(db, inst._id);
    const owing = await owingIn(db, inst._id, today);
    const past = await db.collection('feeCalls').find({ instituteId: inst._id }).toArray();
    const list = dueForCall(owing, past, info.settings, today).slice(0, MAX_PER_INSTITUTE_RUN);
    if (!list.length) continue;
    try {
      const r = await callStudents(db, inst._id, list, info, 'Daily automatic calls', env);
      report.push({ institute: inst._id, placed: r.placed.length, failed: r.failed.length });
    } catch (err) {
      report.push({ institute: inst._id, error: err.message });
    }
  }
  return { ok: true, report };
}

/* ───────── Vobiz and bridge steps ───────── */

const sendXml = (res, body) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml');
  res.end(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`);
};
const sendJson = (res, status, data) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
};
const speak = (line, language) => `<Speak voice="WOMAN" language="${language === 'en' ? 'en-IN' : 'hi-IN'}">${xml(line)}</Speak>`;

/** "yyyy-MM-dd HH:mm:ss" → ms; both of Vobiz's times are in the same zone, so their difference is right. */
const vobizTime = (v) => { const t = Date.parse(String(v || '').replace(' ', 'T') + 'Z'); return Number.isFinite(t) ? t : null; };

export async function callStep(db, step, callId, params, env = process.env) {
  const col = db.collection('feeCalls');
  const call = await col.findOne({ id: callId });
  if (!call) throw new HttpError(404, 'Unknown call.');
  const info = await instituteInfo(db, call.instituteId);

  if (step === 'answer') {
    console.log('[api/calls] answered', call.id, params.CallUUID || '');
    await col.updateOne({ _id: call._id }, { $set: { status: 'in-progress', callUuid: text(params.CallUUID, 80), answeredAt: new Date() } });
    const bridge = bridgeUrl(env.VOICE_BRIDGE_URL);
    if (!bridge) return { xml: `${speak('Maaf kijiye, abhi call jud nahi paayi. Kripya institute se sampark karein.', call.language)}<Hangup/>` };
    const sig = signCall(call.id, env);
    const url = `${bridge}${bridge.includes('?') ? '&' : '?'}call=${encodeURIComponent(call.id)}&sig=${sig}`;
    return {
      xml: `<Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000" streamTimeout="${CALL_TIME_LIMIT}" maxRetries="2" statusCallbackUrl="${xml(stepUrl(env, 'stream', call.id))}" statusCallbackMethod="POST">${xml(url)}</Stream><Hangup/>`,
    };
  }

  if (step === 'hangup') {
    const answered = vobizTime(params.AnswerTime);
    const ended = vobizTime(params.EndTime);
    const set = { status: 'completed', endedAt: new Date() };
    if (answered && ended && ended >= answered) set.durationSec = Math.round((ended - answered) / 1000);
    console.log('[api/calls] hangup', call.id, params.HangupCause || params.HangupCauseName || '', params.Duration || '');
    if (!call.outcome) set.outcome = call.answeredAt && (call.transcript || []).length ? 'unclear' : 'not_reached';
    // Picked up, but the AI never spoke: say so instead of a bare "Not reached".
    if (call.answeredAt && !(call.transcript || []).length && !call.error) {
      set.error = call.streamStatus && call.streamStatus !== 'connected'
        ? `The parent picked up, but the AI voice could not connect (${call.streamStatus}).`
        : 'The parent picked up, but the AI voice did not start.';
    }
    if (!call.answeredAt && params.HangupCause) set.error = `Not answered (${text(params.HangupCause, 60)}).`;
    await col.updateOne({ _id: call._id }, { $set: set });
    return { json: { ok: true } };
  }

  if (step === 'stream') {
    const status = text(params.Event || params.StreamStatus || params.Status || params.status || '', 40);
    console.log('[api/calls] stream', call.id, status, params.Error || params.Reason || '');
    await col.updateOne({ _id: call._id }, { $set: { streamStatus: status, ...(params.Error || params.Reason ? { streamError: text(params.Error || params.Reason, 200) } : {}) } });
    return { json: { ok: true } };
  }

  if (step === 'dial') {
    if (!info.settings.officeNumber) return { xml: `${speak('Maaf kijiye, office abhi uplabdh nahi hai.', call.language)}<Hangup/>` };
    const line = call.language === 'en' ? 'Please hold, connecting you to the office.' : 'Kripya line par bane rahiye, aapko office se jod rahe hain.';
    return { xml: `${speak(line, call.language)}<Dial callerId="${xml(callNumber(env.VOBIZ_FROM_NUMBER) || env.VOBIZ_FROM_NUMBER || '')}"><Number>${xml(info.settings.officeNumber)}</Number></Dial>` };
  }

  if (step === 'context') {
    const student = await db.collection('students').findOne({ instituteId: call.instituteId, id: call.studentId });
    if (!student) throw new HttpError(404, 'This student was removed.');
    const today = istToday();
    const facts = await studentFacts(db, call.instituteId, student, today);
    await col.updateOne({ _id: call._id }, { $set: { agentConnectedAt: new Date() } });
    return {
      json: {
        instructions: agentInstructions({ institute: info, settings: { ...info.settings, language: call.language || info.settings.language }, facts, today }),
        tools: agentTools(info.settings),
        maxSeconds: CALL_TIME_LIMIT - 30,
      },
    };
  }

  if (step === 'event') {
    const type = params.type;
    if (type === 'outcome') {
      const outcome = OUTCOMES.includes(params.outcome) ? params.outcome : 'unclear';
      const promiseDate = outcome === 'promised' && isDate(params.promise_date) && params.promise_date >= istToday() ? params.promise_date : '';
      await col.updateOne({ _id: call._id }, { $set: { outcome, promiseDate, note: text(params.note, 300) } });
      return { json: { ok: true, outcome, promiseDate } };
    }
    if (type === 'transcript') {
      const lines = (Array.isArray(params.lines) ? params.lines : []).slice(0, 80)
        .map((l) => ({ role: l?.role === 'parent' ? 'parent' : 'ai', text: text(l?.text, 500) })).filter((l) => l.text);
      await col.updateOne({ _id: call._id }, { $set: { transcript: lines } });
      return { json: { ok: true } };
    }
    if (type === 'transfer') {
      if (!info.settings.officeNumber) return { json: { ok: false, error: 'No office number is set.' } };
      if (!call.callUuid) return { json: { ok: false, error: 'The call is not live.' } };
      await vobiz(env, `Call/${encodeURIComponent(call.callUuid)}/`, { legs: 'aleg', aleg_url: stepUrl(env, 'dial', call.id), aleg_method: 'POST' });
      await col.updateOne({ _id: call._id }, { $set: { transferredAt: new Date(), ...(call.outcome && call.outcome !== 'unclear' ? {} : { outcome: 'transferred' }) } });
      return { json: { ok: true } };
    }
    if (type === 'status') {
      await col.updateOne({ _id: call._id }, { $set: { agentStatus: text(params.status, 40), agentError: text(params.error, 300) } });
      return { json: { ok: true } };
    }
    throw new HttpError(400, 'Unknown event.');
  }
  throw new HttpError(400, 'Unknown step.');
}

/* ───────── the app's requests ───────── */

async function staffSession(db, req) {
  const token = readToken(bearer(req));
  if (!token) throw new HttpError(401, 'Please sign in again.');
  if (token.role === 'admin') {
    const admin = await db.collection('admins').findOne({ _id: token.adminId });
    if (!admin?.active) throw new HttpError(401, 'This admin account is turned off.');
    return { role: 'admin', instituteId: `admin-${admin._id}`, name: admin.name || 'Admin' };
  }
  if (token.role === 'receptionist') {
    const r = await db.collection('receptionists').findOne({ _id: `${token.instituteId}:${token.receptionistId}` });
    if (!r || r.active === false) throw new HttpError(401, 'This front desk account was removed or turned off.');
    return { role: 'receptionist', instituteId: r.instituteId, name: r.name || 'Front desk' };
  }
  throw new HttpError(403, 'AI fee calls are for the admin and the front desk.');
}

// What the app sees of a call: never the full phone number.
const publicCall = ({ _id, instituteId: _i, requestUuid: _r, callUuid: _c, ...rest }) => rest;

export async function appAction(db, req, body, env = process.env, now = new Date()) {
  const session = await staffSession(db, req);
  const { instituteId } = session;
  const info = await instituteInfo(db, instituteId);
  const today = istToday(now);

  if (body.action === 'list') {
    const [calls, owing] = await Promise.all([
      db.collection('feeCalls').find({ instituteId }).sort({ createdAt: -1 }).limit(150).toArray(),
      owingIn(db, instituteId, today),
    ]);
    const due = new Set(dueForCall(owing, calls, info.settings, today).map((o) => o.student.id));
    const lastCall = new Map();
    calls.forEach((c) => { if (!lastCall.has(c.studentId)) lastCall.set(c.studentId, c); });
    return {
      settings: info.settings,
      setup: setupStatus(env),
      owing: owing.map((o) => ({
        id: o.student.id, name: o.student.name, className: o.student.className || '', due: o.due, feeDate: o.feeDate,
        hasPhone: !!callNumber(o.student.phone), phoneLast4: callNumber(o.student.phone).slice(-4),
        dueToday: due.has(o.student.id),
        lastCall: lastCall.has(o.student.id) ? { outcome: lastCall.get(o.student.id).outcome, status: lastCall.get(o.student.id).status, createdAt: lastCall.get(o.student.id).createdAt, promiseDate: lastCall.get(o.student.id).promiseDate } : null,
      })).sort((a, b) => b.due - a.due),
      calls: calls.map(publicCall),
    };
  }

  if (body.action === 'settings') {
    if (session.role !== 'admin') throw new HttpError(403, 'Only the admin can change call settings.');
    const incoming = body.settings || {};
    if (incoming.officeNumber && !callNumber(incoming.officeNumber)) throw new HttpError(400, 'Enter a valid office phone number.');
    const settings = cleanSettings({ ...info.settings, ...incoming });
    await db.collection('institutes').updateOne({ _id: instituteId }, { $set: { callSettings: settings } }, { upsert: true });
    return { settings };
  }

  if (body.action === 'start') {
    const ids = [...new Set((Array.isArray(body.studentIds) ? body.studentIds : []).map(String))];
    if (!ids.length) throw new HttpError(400, 'Choose at least one student.');
    if (ids.length > MAX_PER_START) throw new HttpError(400, `At most ${MAX_PER_START} calls at a time.`);
    const owing = (await owingIn(db, instituteId, today)).filter((o) => ids.includes(o.student.id));
    if (!owing.length) throw new HttpError(400, 'None of these students has a pending fee.');
    // A parent is never called twice within ten minutes.
    const recent = await db.collection('feeCalls').find({ instituteId, studentId: { $in: owing.map((o) => o.student.id) } }).toArray();
    const busy = new Set(recent.filter((c) => now - new Date(c.createdAt) < 10 * 60 * 1000).map((c) => c.studentId));
    const list = owing.filter((o) => !busy.has(o.student.id));
    if (!list.length) throw new HttpError(400, 'These parents were called in the last 10 minutes.');
    const result = await callStudents(db, instituteId, list, info, session.name, env);
    return { ...result, skipped: owing.length - list.length };
  }
  throw new HttpError(400, 'Unknown action.');
}

function bodyOf(req) {
  const b = req.body;
  if (b && typeof b === 'object') return b;
  const raw = String(b || '');
  if (raw.trim().startsWith('{')) { try { return JSON.parse(raw); } catch { return {}; } }
  return Object.fromEntries(new URLSearchParams(raw));
}

// `database` is only passed by tests.
export default async function handler(req, res, database, env = process.env) {
  const db = () => (database ? Promise.resolve(database) : getDb());
  const url = new URL(req.url, 'http://local');
  const step = url.searchParams.get('step') || '';
  try {
    if (step === 'cron') {
      if (!env.CRON_SECRET || req.headers.authorization !== `Bearer ${env.CRON_SECRET}`) { sendJson(res, 401, { error: 'Not allowed.' }); return; }
      sendJson(res, 200, await runCron(await db(), env));
      return;
    }
    if (req.method !== 'POST') { sendJson(res, 405, { error: 'Method not allowed' }); return; }
    if (step) {
      const callId = url.searchParams.get('call') || '';
      if (!callSignatureOk(callId, url.searchParams.get('sig'), env)) { sendJson(res, 403, { error: 'Invalid signature.' }); return; }
      const out = await callStep(await db(), step, callId, bodyOf(req), env);
      if (out.xml !== undefined) sendXml(res, out.xml);
      else sendJson(res, 200, out.json);
      return;
    }
    sendJson(res, 200, await appAction(await db(), req, bodyOf(req), env));
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[api/calls]', err);
    sendJson(res, status, { error: status === 500 ? 'Something went wrong with AI calls.' : err.message });
  }
}
