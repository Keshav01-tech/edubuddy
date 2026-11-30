// Sends fixed WhatsApp messages through Twilio: absence alerts to parents and visit invites to inquiries.
// Credentials stay in server env: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM.
// Optional approved WhatsApp templates:
//   TWILIO_CONTENT_SID        absence ({{1}} name, {{2}} date)
//   TWILIO_INVITE_CONTENT_SID invite  ({{1}} name, {{2}} institute)

import { readToken, bearer } from './_lib/auth.js';
import { getDb } from './_lib/db.js';
import { teachesBatch, teachesStudent, studentBatches } from '../src/services/batchRules.js';

// One click never sends more than this many messages.
export const MAX_MESSAGES = 40;
// Messages handed to Twilio at the same time, so a full click finishes well inside the server's time limit.
const PARALLEL = 5;

export function whatsAppAddress(phone) {
  let digits = String(phone || '').replace(/[^\d]/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (!/^[1-9]\d{10,14}$/.test(digits)) return '';
  return `whatsapp:+${digits}`;
}

function cleanName(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function cleanDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function absenceText(name, dateLabel, subject = '') {
  return subject
    ? `Dear parent, ${name} was marked absent from the ${subject} class on ${dateLabel}.`
    : `Dear parent, ${name} was marked absent on ${dateLabel}.`;
}

export function inviteText(name, institute) {
  return `Hi ${name}, thank you for your inquiry. ${institute || 'We'} would love to invite you for a visit to see our classes. Reply to this message to pick a time.`;
}

export function explainTwilioError(message, code) {
  const text = String(message || '');
  if (code === 63007 || /could not find a channel/i.test(text)) {
    return 'The From number is not a WhatsApp sender on Twilio. Set TWILIO_WHATSAPP_FROM to your approved WhatsApp sender, or to the Twilio sandbox number.';
  }
  if (code === 63016 || /outside the allowed window/i.test(text)) {
    return "WhatsApp allows free text only within 24 hours of the parent's last reply. Add an approved template (TWILIO_CONTENT_SID) to message at any time.";
  }
  if (code === 63015 || /sandbox/i.test(text)) {
    return 'This parent has not joined the Twilio WhatsApp sandbox. They must first send the join code to the sandbox number.';
  }
  if (/verified recipient|trial phone number is assigned/i.test(text)) {
    return 'This parent number is not a verified Twilio trial recipient. In Twilio, open Messaging → Try out SMS, add this phone, and enter the code Twilio sends to it. Then use the From number shown on that page.';
  }
  return text || 'Twilio could not send the message.';
}

function twilioConfig(env) {
  const sid = env.TWILIO_ACCOUNT_SID || '';
  const token = env.TWILIO_AUTH_TOKEN || '';
  const fromRaw = env.TWILIO_WHATSAPP_FROM || '';
  if (!sid || !token || !fromRaw) return null;
  const from = fromRaw.startsWith('whatsapp:')
    ? fromRaw
    : `whatsapp:+${fromRaw.replace(/[^\d]/g, '')}`;
  return { sid, from, auth: Buffer.from(`${sid}:${token}`).toString('base64') };
}

// buildParams(name, item) returns the Body or ContentSid fields for one recipient.
// An item may carry claim() (resolves false when the parent was already told) and release() (undoes the claim).
async function sendEach(list, config, buildParams, missingPhone) {
  const sent = [];
  const failed = [];
  const skipped = [];
  const sendOne = async (item) => {
    const name = cleanName(item?.name);
    const to = whatsAppAddress(item?.phone);
    if (!name || !to) {
      failed.push({ name: name || 'Contact', error: missingPhone });
      return;
    }
    const tracked = typeof item.claim === 'function';
    let claimed = false;
    try {
      if (tracked) {
        if (!(await item.claim())) {
          skipped.push(name);
          return;
        }
        claimed = true;
      }
      const params = new URLSearchParams({ From: config.from, To: to, ...buildParams(name, item) });
      const upstream = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.sid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${config.auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      });
      const payload = await upstream.json().catch(() => ({}));
      if (upstream.ok) {
        sent.push(name);
        return;
      }
      failed.push({ name, error: explainTwilioError(payload.message, payload.code) });
    } catch {
      failed.push({ name, error: tracked && !claimed ? 'Could not save this alert. Try again.' : 'Could not reach Twilio.' });
    }
    // Not sent, so the next click may try this parent again.
    if (claimed) await item.release().catch(() => {});
  };
  const waiting = list.slice(0, MAX_MESSAGES);
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (waiting.length) await sendOne(waiting.shift());
  }));
  return { ok: true, configured: true, sent, failed, skipped };
}

export async function sendAbsences(list, date, env = process.env) {
  const dateLabel = cleanDate(date);
  if (!dateLabel) return { ok: false, error: 'Pick a valid date.' };
  const config = twilioConfig(env);
  if (!config) return { ok: false, configured: false };
  return sendEach(list, config, (name, item) => (env.TWILIO_CONTENT_SID
    ? { ContentSid: env.TWILIO_CONTENT_SID, ContentVariables: JSON.stringify({ 1: name, 2: dateLabel }) }
    : { Body: absenceText(name, dateLabel, cleanName(item.subject)) }), 'Add a valid parent WhatsApp number.');
}

export async function sendInvites(list, institute, env = process.env) {
  const config = twilioConfig(env);
  if (!config) return { ok: false, configured: false };
  const place = cleanName(institute);
  return sendEach(list, config, (name) => (env.TWILIO_INVITE_CONTENT_SID
    ? { ContentSid: env.TWILIO_INVITE_CONTENT_SID, ContentVariables: JSON.stringify({ 1: name, 2: place || 'our institute' }) }
    : { Body: inviteText(name, place) }), 'Add a valid WhatsApp number.');
}

/** Only signed-in admins and teachers may send messages from the institute's Twilio number. */
export function allowedToSend(req) {
  const session = readToken(bearer(req));
  return !!session && ['admin', 'teacher'].includes(session.role);
}

/**
 * The chosen students the signed-in user may alert who are marked absent on this date, or null if the account is gone.
 * With `batchKey` only that batch counts; without it, every batch the user can see.
 * Numbers are read here so they never pass through a teacher's browser.
 */
export async function absenceRecipients(db, session, ids, date, batchKey = '') {
  let instituteId = session.instituteId;
  let teacher = null;
  if (session.role === 'admin') {
    const admin = await db.collection('admins').findOne({ _id: session.adminId });
    if (!admin?.active) return null;
    instituteId = `admin-${admin._id}`;
  } else {
    teacher = await db.collection('teachers').findOne({ _id: `${instituteId}:${session.teacherId}` });
    if (!teacher) return null;
  }
  const keys = [...new Set(ids.map(String))].slice(0, MAX_MESSAGES).map((id) => `${instituteId}:${id}`);
  const students = await db.collection('students').find({ _id: { $in: keys } }).toArray();
  const [attendance, classes] = await Promise.all([
    db.collection('attendance').find({ instituteId, date }).toArray(),
    db.collection('classes').find({ instituteId }).toArray(),
  ]);
  const marksOf = new Map(attendance.map((a) => [a.batchKey, a.marks || {}]));
  // Same rule as the attendance page: the batch's marks, else the older single mark for the day.
  const markIn = (key, id) => (marksOf.get(key) || marksOf.get('day') || {})[id];
  const alerts = db.collection('absenceAlerts');

  return students
    .filter((s) => !teacher || teachesStudent(teacher, s))
    .map((s) => {
      const sections = studentBatches(s);
      const missed = (sections.length ? sections : [''])
        .filter((section) => !teacher || teachesBatch(teacher, s.className, section))
        .map((section) => ({
          key: `${s.className}||${section}`,
          subject: classes.find((c) => c.name === s.className)?.timings?.[section]?.subject || '',
        }))
        .filter((b) => (!batchKey || b.key === batchKey) && markIn(b.key, s.id) === 'A');
      const recipient = { name: s.name, phone: s.phone, subject: '', missed: missed.length };
      let claimedIds = [];
      // One record per student, batch and day. Inserting it first means two clicks, or two people
      // clicking at once, cannot message the same parent twice.
      recipient.claim = async () => {
        const fresh = [];
        for (const batch of missed) {
          const _id = `${instituteId}:${date}:${s.id}:${batch.key}`;
          try {
            await alerts.insertOne({ _id, instituteId, date, studentId: s.id, batchKey: batch.key, by: session.role, at: new Date() });
            claimedIds.push(_id);
            fresh.push(batch);
          } catch (err) {
            if (err.code !== 11000) {
              await recipient.release().catch(() => {});
              throw err;
            }
          }
        }
        // Name the subjects only when every newly reported batch has one.
        if (fresh.every((b) => b.subject)) recipient.subject = [...new Set(fresh.map((b) => b.subject))].join(', ');
        return fresh.length > 0;
      };
      recipient.release = async () => {
        await alerts.deleteMany({ _id: { $in: claimedIds } });
        claimedIds = [];
      };
      return recipient;
    })
    .filter((r) => r.missed);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!allowedToSend(req)) {
    res.status(401).json({ error: 'Please sign in again.' });
    return;
  }
  let body = req.body || {};
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body || '{}');
    } catch {
      res.status(400).json({ error: 'The request was not valid JSON.' });
      return;
    }
  }
  if (body.kind === 'invite') {
    const leads = Array.isArray(body.leads) ? body.leads.slice(0, MAX_MESSAGES) : [];
    if (!leads.length) {
      res.status(400).json({ error: 'No inquiries to invite.' });
      return;
    }
    const result = await sendInvites(leads, body.institute);
    res.status(result.error ? 400 : 200).json(result);
    return;
  }
  const ids = Array.isArray(body.studentIds) ? body.studentIds : [];
  if (!ids.length) {
    res.status(400).json({ error: 'No students to notify.' });
    return;
  }
  if (ids.length > MAX_MESSAGES) {
    res.status(400).json({ error: `Send at most ${MAX_MESSAGES} students at a time.` });
    return;
  }
  if (!cleanDate(body.date)) {
    res.status(400).json({ error: 'Pick a valid date.' });
    return;
  }
  const session = readToken(bearer(req));
  let students;
  try {
    students = await absenceRecipients(await getDb(), session, ids, String(body.date), String(body.batchKey || ''));
  } catch {
    res.status(500).json({ error: 'Could not read the student list. Try again.' });
    return;
  }
  if (!students) {
    res.status(401).json({ error: 'Please sign in again.' });
    return;
  }
  if (!students.length) {
    res.status(400).json({ error: 'None of these students is marked absent in a batch you can see. Reload the page and check attendance.' });
    return;
  }
  const result = await sendAbsences(students, body.date, process.env);
  // Twilio's error text can quote the number, so a teacher gets a plain message instead.
  if (session.role === 'teacher' && result.failed) {
    result.failed = result.failed.map(({ name }) => ({ name, error: 'Could not send this message.' }));
  }
  res.status(result.error ? 400 : 200).json(result);
}
