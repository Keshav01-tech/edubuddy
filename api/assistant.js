// "Ask EduBuddy": a chat assistant over the signed-in user's own institute data.
// POST /api/assistant { op, ... } with the app's Bearer token.
//   op "send"   { chatId?, message }      → streams NDJSON lines: chat, tool, text, action, error, done
//   op "chats"                            → { chats: [{ id, title, updatedAt }] }
//   op "chat"   { id }                    → { chat: { id, title, messages } }
//   op "delete" { id }                    → { ok }
//   op "action" { chatId, actionId, status, note } → records what happened to a confirmed/cancelled action card
// The model reads data only through tools (api/_lib/assistantTools.js), which see exactly what `load` in api/db.js
// gives this user's role. It never writes: changes come back as action cards the user confirms in the app.
// Environment: OPENAI_API_KEY (required), OPENAI_ASSISTANT_MODEL (default gpt-6-luna),
// ASSISTANT_DAILY_LIMIT (messages per user per day, default 150).
import { getDb } from './_lib/db.js';
import { sessionOf, load } from './db.js';
import { buildContext, toolsFor, runTool, toolLabel, todayIST } from './_lib/assistantTools.js';

export const config = { maxDuration: 60 };

const MODEL = () => process.env.OPENAI_ASSISTANT_MODEL || 'gpt-6-luna';
const DAILY_LIMIT = () => Number(process.env.ASSISTANT_DAILY_LIMIT) || 150;
const MAX_ROUNDS = 8;
const HISTORY = 20;
const STAFF = ['admin', 'teacher', 'receptionist'];

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function instructions(ctx) {
  const roleNote = {
    admin: 'They are the institute owner (admin) and may see and change everything.',
    teacher: 'They are a teacher: they see only their own batches and never fees or parents\' phone numbers. Do not try to work around this.',
    receptionist: 'They work at the front desk: students, fees and inquiries. They cannot mark attendance, enter marks or create batches.',
  }[ctx.role];
  return [
    `You are EduBuddy Assistant inside the EduBuddy app for the coaching institute "${ctx.data.school || ctx.data.institute?.name || 'the institute'}".`,
    `Today is ${ctx.today} (India). You are talking to ${ctx.session.user?.user_metadata?.full_name || 'a staff member'}. ${roleNote}`,
    '',
    'How to work:',
    '- Answer only from tool results. Never guess names, numbers, marks, dates or fees. If a tool returns an error, explain it simply or ask a short question.',
    '- Use institute_overview when you need class or batch names. Use find_students for rankings and lists (e.g. top 10 by test_avg_pct, most absences, fee dues), student_profile for one student, test_results, attendance_report, fees_report and leads_report for those topics.',
    '- Turn relative dates ("this month", "last week", "yesterday") into exact YYYY-MM-DD dates from today\'s date before calling tools.',
    '- To change anything (add or edit a student, record a fee, add an inquiry, mark attendance, create a batch, save test marks) call the matching propose_* tool. It only shows a confirmation card; nothing is saved until the user presses Confirm. Never say something was saved or done; say it is ready to confirm.',
    '- When the user pastes or describes details for something to create, pull out every field. If a required detail is missing or a batch is ambiguous, ask one short question instead of guessing. Several students or entries can be proposed in one reply (one tool call each).',
    '- If a lookup needs several steps, do them all before answering.',
    '',
    'How to answer:',
    {
      en: '- Always reply in English, whatever language the user writes in.',
      hi: '- Always reply in Hindi (Devanagari script); keep names, class names and numbers as they are.',
      hinglish: '- Always reply in Hinglish: Hindi written in English (Latin) letters, the way people text in India.',
    }[ctx.replyLanguage] || '- Reply in the user\'s language: English, Hindi, or Hinglish (Hindi in Latin letters) — match how they write.',
    '- Be brief and clear. Lead with the answer. Use a markdown table for lists of students or tests (with a # rank column for rankings), bold for key numbers, and money as ₹12,500.',
    '- Link student names to their page like [Riya Sharma](/students/<id>) using the id from tool results.',
    '- Mention when a ranking is based on few data points (e.g. one test, or few attendance marks).',
    '- After an answer you may suggest one useful next step, but only something your tools can actually do.',
  ].join('\n');
}

/* ───────── chats ───────── */

const chatsOf = (db) => db.collection('assistantChats');
const owner = (session) => ({ instituteId: session.instituteId, userId: session.user.id });

async function ownChat(db, session, id) {
  if (!id) return null;
  const chat = await chatsOf(db).findOne({ _id: String(id), ...owner(session) });
  if (!chat) throw new HttpError(404, 'This chat was not found.');
  return chat;
}

/** Earlier turns as model input: text only (tool results are fetched fresh each turn). */
function historyInput(messages) {
  return (messages || []).slice(-HISTORY).map((m) => {
    if (m.role === 'user') return { role: 'user', content: m.text };
    const notes = (m.actions || []).map((a) => `[Card "${a.title}": ${a.status === 'done' ? `confirmed and saved${a.note ? ` (${a.note})` : ''}` : a.status === 'cancelled' ? 'cancelled by the user' : a.status === 'failed' ? `failed: ${a.note || ''}` : 'not confirmed yet'}]`);
    return { role: 'assistant', content: [m.text || '', ...notes].filter(Boolean).join('\n') || '(no reply)' };
  });
}

/* ───────── OpenAI streaming ───────── */

async function* sseEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');
    let cut;
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (!data || data === '[DONE]') continue;
      try { yield JSON.parse(data); } catch { /* skip a malformed line */ }
    }
  }
}

// Output items go back as input on the next round. Reasoning items keep their id (they carry encrypted content);
// other items drop server ids and status, since nothing is stored at OpenAI (store: false).
const asInput = (item) => {
  if (item.type === 'reasoning') return item;
  const { id: _id, status: _status, ...rest } = item;
  return rest;
};

async function runTurn({ ctx, history, message, send, isAborted }) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new HttpError(500, 'The server is missing OPENAI_API_KEY.');
  const tools = toolsFor(ctx.role);
  let input = [...history, { role: 'user', content: message }];
  let text = '';
  const actions = [];
  const used = [];

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    if (isAborted()) break;
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: MODEL(),
        store: false,
        stream: true,
        instructions: instructions(ctx),
        input,
        tools,
        parallel_tool_calls: true,
        reasoning: { effort: 'low' },
        include: ['reasoning.encrypted_content'],
        max_output_tokens: 6000,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new HttpError(502, err.error?.message || `The AI service failed (${res.status}).`);
    }
    const items = [];
    let roundText = '';
    for await (const ev of sseEvents(res)) {
      if (isAborted()) break;
      if (ev.type === 'response.output_text.delta' && ev.delta) {
        if (!roundText && text && !text.endsWith('\n')) { text += '\n\n'; send({ t: 'text', d: '\n\n' }); }
        roundText += ev.delta;
        text += ev.delta;
        send({ t: 'text', d: ev.delta });
      } else if (ev.type === 'response.output_item.done' && ev.item) {
        items.push(ev.item);
      } else if (ev.type === 'response.failed' || ev.type === 'error') {
        throw new HttpError(502, ev.response?.error?.message || ev.error?.message || ev.message || 'The AI service failed.');
      }
    }
    const calls = items.filter((i) => i.type === 'function_call');
    if (!calls.length || isAborted()) break;
    input = [...input, ...items.map(asInput)];
    for (const call of calls) {
      const label = toolLabel(call.name);
      if (!used.includes(label)) { used.push(label); send({ t: 'tool', label }); }
      const result = runTool(ctx, call.name, call.arguments);
      if (result.action) { actions.push(result.action); send({ t: 'action', action: result.action }); }
      input.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result.output) });
    }
    if (round === MAX_ROUNDS - 1) {
      const note = '\n\n_I stopped after several lookups. Try asking a narrower question._';
      text += note;
      send({ t: 'text', d: note });
    }
  }
  return { text, actions, tools: used };
}

/* ───────── handler ───────── */

async function countToday(db, session) {
  const key = `${session.user.id}:${todayIST()}`;
  const row = await db.collection('assistantUsage').findOneAndUpdate(
    { _id: key },
    { $inc: { count: 1 }, $setOnInsert: { instituteId: session.instituteId, at: new Date() } },
    { upsert: true, returnDocument: 'after' },
  );
  const count = row?.count ?? row?.value?.count ?? 1;
  if (count > DAILY_LIMIT()) throw new HttpError(429, `You have reached today's limit of ${DAILY_LIMIT()} questions. It resets at midnight.`);
}

async function send(req, res, db, session, body) {
  const message = String(body.message || '').trim().slice(0, 8000);
  if (!message) throw new HttpError(400, 'Type a message first.');
  let chat = await ownChat(db, session, body.chatId);
  await countToday(db, session);

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  let aborted = false;
  req.on?.('close', () => { if (!res.writableEnded) aborted = true; });
  const write = (obj) => { if (!aborted) { try { res.write(`${JSON.stringify(obj)}\n`); } catch { aborted = true; } } };

  const now = new Date();
  if (!chat) {
    chat = { _id: newId(), ...owner(session), title: message.replace(/\s+/g, ' ').slice(0, 60), messages: [], createdAt: now, updatedAt: now };
    await chatsOf(db).insertOne(chat);
  }
  write({ t: 'chat', id: chat._id, title: chat.title });

  const userMsg = { id: newId(), role: 'user', text: message, at: now };
  let reply = { id: newId(), role: 'assistant', text: '', actions: [], tools: [], at: new Date() };
  try {
    const data = await load(db, session);
    const ctx = buildContext(data, session);
    ctx.replyLanguage = ['en', 'hi', 'hinglish'].includes(body.language) ? body.language : 'auto';
    const out = await runTurn({ ctx, history: historyInput(chat.messages), message, send: write, isAborted: () => aborted });
    reply = { ...reply, ...out };
    if (aborted && !reply.text) reply.text = '_Stopped._';
  } catch (err) {
    const msg = err.status && err.status < 500 ? err.message : err.status === 502 ? err.message : 'Something went wrong. Please try again.';
    if (!err.status || err.status >= 500) console.error('[api/assistant]', err);
    reply.error = msg;
    write({ t: 'error', message: msg });
  }
  await chatsOf(db).updateOne(
    { _id: chat._id, ...owner(session) },
    { $push: { messages: { $each: [userMsg, reply] } }, $set: { updatedAt: new Date() } },
  );
  write({ t: 'done', messageId: reply.id });
  res.end();
}

async function handleJson(db, session, body) {
  const op = body.op;
  if (op === 'chats') {
    const list = await chatsOf(db).find(owner(session), { projection: { title: 1, updatedAt: 1 } }).sort({ updatedAt: -1 }).limit(100).toArray();
    return { chats: list.map((c) => ({ id: c._id, title: c.title, updatedAt: c.updatedAt })) };
  }
  if (op === 'chat') {
    const chat = await ownChat(db, session, body.id);
    return { chat: { id: chat._id, title: chat.title, messages: chat.messages || [] } };
  }
  if (op === 'delete') {
    await chatsOf(db).deleteOne({ _id: String(body.id || ''), ...owner(session) });
    return { ok: true };
  }
  if (op === 'rename') {
    const title = String(body.title || '').trim().slice(0, 80);
    if (!title) throw new HttpError(400, 'Give the chat a name.');
    await chatsOf(db).updateOne({ _id: String(body.id || ''), ...owner(session) }, { $set: { title } });
    return { ok: true };
  }
  if (op === 'action') {
    const status = ['done', 'cancelled', 'failed'].includes(body.status) ? body.status : null;
    if (!status) throw new HttpError(400, 'Unknown status.');
    const chat = await ownChat(db, session, body.chatId);
    const messages = (chat.messages || []).map((m) => (m.role !== 'assistant' ? m : {
      ...m,
      actions: (m.actions || []).map((a) => (a.id === body.actionId && a.status === 'pending'
        ? { ...a, status, note: String(body.note || '').slice(0, 300), decidedAt: new Date() } : a)),
    }));
    await chatsOf(db).updateOne({ _id: chat._id, ...owner(session) }, { $set: { messages } });
    return { ok: true };
  }
  throw new HttpError(400, 'Unknown request.');
}

export default async function handler(req, res) {
  const fail = (status, message) => {
    if (res.headersSent) { try { res.write(`${JSON.stringify({ t: 'error', message })}\n`); res.end(); } catch { /* closed */ } return; }
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: message }));
  };
  if (req.method !== 'POST') { fail(405, 'Method not allowed'); return; }
  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body || '{}'); } catch { fail(400, 'The request was not valid JSON.'); return; }
  }
  try {
    const db = await getDb();
    const session = await sessionOf(req, db);
    if (!STAFF.includes(session.role)) throw new HttpError(403, 'The assistant is for institute staff.');
    if (body.op === 'send') { await send(req, res, db, session, body); return; }
    const result = await handleJson(db, session, body);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result));
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error('[api/assistant]', err);
    fail(status, status === 500 ? 'Something went wrong.' : err.message);
  }
}
