// Sends WhatsApp template messages through MSG91 (primary) with Twilio fallback and test helpers.
//
// MSG91 environment variables:
//   MSG91_AUTH_KEY              (required for MSG91)
//   MSG91_WHATSAPP_NUMBER       (e.g. 919266030461)
//   MSG91_TEMPLATE_NAMESPACE    (optional: auto-discovered from MSG91 get-template-client if omitted)
//   MSG91_TEMPLATE_LANGUAGE     (default: en)
//
// Twilio fallback environment variables (used only when MSG91_AUTH_KEY is not set):
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM,
//   TWILIO_CONTENT_SID, TWILIO_INVITE_CONTENT_SID

import { readToken, bearer } from './_lib/auth.js';
import { getDb } from './_lib/db.js';
import { teachesStudent, teachesBatch, studentBatches, feeStatus } from '../src/services/batchRules.js';

// One click never sends more than this many messages.
export const MAX_MESSAGES = 100;
const DEFAULT_MSG91_NUMBER = '919266030461';
const TEMPLATE_CACHE_MS = 10 * 60 * 1000;
const templateCache = new Map();

export const KIND_ALIASES = {
  absence: 'absence_alert',
  absence_alert: 'absence_alert',
  invite: 'visit_invite',
  visit_invite: 'visit_invite',
  appointment: 'appointment_confirmation_1',
  appointment_confirmation_1: 'appointment_confirmation_1',
  welcome: 'admission_welcome',
  admission_welcome: 'admission_welcome',
  fee_reminder: 'fee_reminder',
  fee_overdue: 'fee_overdue',
  fee_receipt: 'fee_receipt',
  test_result: 'test_result',
  monthly_progress: 'monthly_progress',
  class_rescheduled: 'class_rescheduled',
  holiday_notice: 'holiday_notice',
};

const TEACHER_KINDS = new Set([
  'absence_alert',
  'test_result',
  'monthly_progress',
  'class_rescheduled',
  'holiday_notice',
]);

const RECEPTION_KINDS = new Set([
  'visit_invite',
  'appointment_confirmation_1',
  'admission_welcome',
  'fee_reminder',
  'fee_overdue',
  'fee_receipt',
]);

/** Clean 10+ digit WhatsApp number without '+' (e.g. "919876543210"). */
export function msg91Phone(phone) {
  let digits = String(phone || '').replace(/[^\d]/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return /^[1-9]\d{10,14}$/.test(digits) ? digits : '';
}

export function whatsAppAddress(phone) {
  const digits = msg91Phone(phone);
  return digits ? `whatsapp:+${digits}` : '';
}

export function normalizeLang(value) {
  return String(value || '').trim().toLowerCase() === 'hi' ? 'hi' : 'en';
}

function cleanName(value, max = 100) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatMoneyRs(value) {
  return `Rs ${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
}

function monthLabel(ym) {
  if (!/^\d{4}-\d{2}$/.test(String(ym || ''))) {
    return new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function todayISO() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function formatTime12(hhmm) {
  if (!/^\d{2}:\d{2}$/.test(String(hhmm || ''))) return cleanName(hhmm, 24);
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function absenceText(name, dateLabel, subject = '') {
  return subject
    ? `${name} is not attending today's ${subject} class (${dateLabel}).`
    : `${name} is not attending today (${dateLabel}).`;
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

/* ───────── Twilio fallback & test helpers ───────── */

function twilioConfig(env) {
  const sid = env.TWILIO_ACCOUNT_SID || '';
  const token = env.TWILIO_AUTH_TOKEN || '';
  const fromRaw = env.TWILIO_WHATSAPP_FROM || '';
  if (!sid || !token || !fromRaw) return null;
  const from = fromRaw.startsWith('whatsapp:') ? fromRaw : `whatsapp:+${fromRaw.replace(/[^\d]/g, '')}`;
  return { sid, from, auth: Buffer.from(`${sid}:${token}`).toString('base64') };
}

async function sendTwilioEach(list, config, buildParams, missingPhone) {
  const sent = [];
  const failed = [];
  for (const item of list.slice(0, MAX_MESSAGES)) {
    const name = cleanName(item?.name, 80);
    const to = whatsAppAddress(item?.phone);
    if (!name || !to) {
      failed.push({ name: name || 'Contact', error: missingPhone });
      continue;
    }
    const params = new URLSearchParams({ From: config.from, To: to, ...buildParams(name) });
    try {
      const upstream = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.sid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${config.auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      });
      const payload = await upstream.json().catch(() => ({}));
      if (upstream.ok) sent.push(name);
      else failed.push({ name, error: explainTwilioError(payload.message, payload.code) });
    } catch {
      failed.push({ name, error: 'Could not reach Twilio.' });
    }
  }
  return { ok: true, provider: 'twilio', configured: true, sent, failed };
}

const SANDBOX_FROM = 'whatsapp:+14155238886';
const maskSid = (sid) => (sid ? `${sid.slice(0, 2)}…${sid.slice(-4)}` : '');
const maskTo = (to) => String(to || '').replace(/(\d{2})\d+(\d{3})$/, '$1•••••$2');

export function testStatus(env = process.env) {
  const sid = env.TWILIO_ACCOUNT_SID || '';
  const fromRaw = env.TWILIO_WHATSAPP_FROM || '';
  const config = twilioConfig(env);
  return {
    ok: true,
    configured: !!config,
    accountSid: maskSid(sid),
    hasToken: !!env.TWILIO_AUTH_TOKEN,
    from: config ? config.from : fromRaw,
    sandbox: !!config && config.from === SANDBOX_FROM,
    absenceTemplate: !!env.TWILIO_CONTENT_SID,
    inviteTemplate: !!env.TWILIO_INVITE_CONTENT_SID,
    missing: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM'].filter((k) => !env[k]),
  };
}

export async function testSend(body, env = process.env) {
  const config = twilioConfig(env);
  if (!config) return { ok: false, configured: false, error: 'Twilio is not set up yet.' };
  const to = whatsAppAddress(body.phone);
  if (!to) return { ok: false, error: 'Enter a valid mobile number, e.g. 98765 43210.' };
  const name = cleanName(body.name, 80) || 'Aarav';
  const kind = ['text', 'absence', 'invite'].includes(body.type) ? body.type : 'text';
  let params;
  let usedTemplate = false;
  if (kind === 'absence') {
    const dateLabel = cleanDate(new Date().toISOString().slice(0, 10));
    usedTemplate = !!env.TWILIO_CONTENT_SID;
    params = usedTemplate
      ? { ContentSid: env.TWILIO_CONTENT_SID, ContentVariables: JSON.stringify({ 1: name, 2: dateLabel }) }
      : { Body: absenceText(name, dateLabel, cleanName(body.subject, 60)) };
  } else if (kind === 'invite') {
    usedTemplate = !!env.TWILIO_INVITE_CONTENT_SID;
    const place = cleanName(body.institute, 80);
    params = usedTemplate
      ? { ContentSid: env.TWILIO_INVITE_CONTENT_SID, ContentVariables: JSON.stringify({ 1: name, 2: place || 'our institute' }) }
      : { Body: inviteText(name, place) };
  } else {
    const text = String(body.text || '').trim().slice(0, 1000);
    if (!text) return { ok: false, error: 'Type a message to send.' };
    params = { Body: text };
  }
  try {
    const upstream = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${config.auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: config.from, To: to, ...params }),
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return { ok: false, code: payload.code || upstream.status, error: explainTwilioError(payload.message, payload.code) };
    return { ok: true, sid: payload.sid, status: payload.status, to: maskTo(to), usedTemplate, body: params.Body || '' };
  } catch {
    return { ok: false, error: 'Could not reach Twilio.' };
  }
}

export async function testCheck(body, env = process.env) {
  const config = twilioConfig(env);
  if (!config) return { ok: false, error: 'Twilio is not set up yet.' };
  const sid = String(body.sid || '');
  if (!/^(SM|MM)[0-9a-f]{32}$/i.test(sid)) return { ok: false, error: 'Unknown message.' };
  try {
    const upstream = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.sid}/Messages/${sid}.json`, {
      headers: { Authorization: `Basic ${config.auth}` },
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return { ok: false, error: explainTwilioError(payload.message, payload.code) };
    return {
      ok: true,
      sid,
      status: payload.status,
      errorCode: payload.error_code || null,
      error: payload.error_code ? explainTwilioError(payload.error_message, payload.error_code) : '',
      updated: payload.date_updated || '',
    };
  } catch {
    return { ok: false, error: 'Could not reach Twilio.' };
  }
}

/* ───────── MSG91 WhatsApp API v5 ───────── */

function msg91Config(env = process.env) {
  const key = String(env.MSG91_AUTH_KEY || '').trim();
  const number = String(env.MSG91_WHATSAPP_NUMBER || env.MSG91_INTEGRATED_NUMBER || env.TWILIO_WHATSAPP_FROM || DEFAULT_MSG91_NUMBER).replace(/[^\d]/g, '');
  if (!key || !number) return null;
  const namespace = String(env.MSG91_TEMPLATE_NAMESPACE || env.MSG91_WHATSAPP_NAMESPACE || '').trim();
  return { key, number, namespace, language: normalizeLang(env.MSG91_TEMPLATE_LANGUAGE || 'en') };
}

export function msg91Status(env = process.env) {
  const config = msg91Config(env);
  return {
    configured: !!config,
    hasKey: !!env.MSG91_AUTH_KEY,
    number: config ? `+${config.number}` : '',
    namespace: !!(env.MSG91_TEMPLATE_NAMESPACE || env.MSG91_WHATSAPP_NAMESPACE),
    absenceTemplate: env.MSG91_ABSENCE_TEMPLATE || 'absence_alert',
    inviteTemplate: env.MSG91_INVITE_TEMPLATE || 'visit_invite',
    missing: ['MSG91_AUTH_KEY', 'MSG91_WHATSAPP_NUMBER'].filter((k) => !env[k]),
  };
}

function msg91Result(res, payload) {
  const failed = !res.ok || payload.hasError === true || payload.type === 'error' || payload.status === 'fail' || payload.status === 'error';
  if (!failed) {
    const id = payload.request_id || payload.data?.request_id || payload.data?.[0]?.request_id || (typeof payload.data === 'string' ? payload.data : '');
    return { ok: true, requestId: String(id || '') };
  }
  const raw = payload.errors || payload.message || payload.msg || payload.data || `MSG91 refused the request (${res.status}).`;
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw).slice(0, 300);
  if (res.status === 401 || /auth ?key|unauthori[sz]ed/i.test(text)) return { ok: false, error: 'MSG91 did not accept the auth key. Check MSG91_AUTH_KEY.' };
  if (/24|session|window/i.test(text)) return { ok: false, error: `${text} Free text works only within 24 hours of the person's last message. Use an approved template instead.` };
  return { ok: false, error: text };
}

async function msg91Post(url, config, body) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authkey: config.key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await res.json().catch(() => ({}));
    return msg91Result(res, payload);
  } catch {
    return { ok: false, error: 'Could not reach MSG91.' };
  }
}

export const msg91Text = (config, to, text) => msg91Post('https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/', config, {
  integrated_number: config.number, recipient_number: to, content_type: 'text', text,
});

export function msg91Template(config, to, name, values = [], language = config.language) {
  const components = Object.fromEntries(values.map((value, i) => [`body_${i + 1}`, { type: 'text', value: String(value || '-') }]));
  return msg91Post('https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/', config, {
    integrated_number: config.number,
    content_type: 'template',
    payload: {
      messaging_product: 'whatsapp',
      type: 'template',
      template: {
        name,
        language: { code: language || 'en', policy: 'deterministic' },
        ...(config.namespace ? { namespace: config.namespace } : {}),
        to_and_components: [{ to: [to], components }],
      },
    },
  });
}

export async function msg91TestSend(body, env = process.env) {
  const config = msg91Config(env);
  if (!config) return { ok: false, configured: false, error: 'MSG91 is not set up yet.' };
  const phone = msg91Phone(body.phone);
  if (!phone) return { ok: false, error: 'Enter a valid mobile number, e.g. 98765 43210.' };
  const name = cleanName(body.name, 80) || 'Aarav';
  const kind = ['text', 'absence', 'invite', 'template'].includes(body.type) ? body.type : 'text';
  const place = cleanName(body.institute, 80) || 'EduBuddy Institute';
  const lang = normalizeLang(body.language || config.language);
  let result;
  let usedTemplate = '';
  let text = '';
  if (kind === 'template') {
    const template = String(body.template || '').trim().replace(/[^\w]/g, '');
    if (!template) return { ok: false, error: 'Enter the template name exactly as approved in MSG91.' };
    const values = (Array.isArray(body.values) ? body.values : []).map((v) => cleanName(v)).filter(Boolean).slice(0, 10);
    usedTemplate = template;
    result = await msg91Template(config, phone, template, values, String(body.language || '').trim() || lang);
  } else if (kind === 'absence') {
    usedTemplate = env.MSG91_ABSENCE_TEMPLATE || 'absence_alert';
    result = await msg91Template(config, phone, usedTemplate, [place, name, cleanDate(todayISO()), cleanName(body.subject, 50) || 'today’s'], lang);
  } else if (kind === 'invite') {
    usedTemplate = env.MSG91_INVITE_TEMPLATE || 'visit_invite';
    result = await msg91Template(config, phone, usedTemplate, [name, place], lang);
  } else {
    text = String(body.text || '').trim().slice(0, 1000);
    if (!text) return { ok: false, error: 'Type a message to send.' };
    result = await msg91Text(config, phone, text);
  }
  if (!result.ok) return { ok: false, provider: 'msg91', error: result.error };
  return { ok: true, provider: 'msg91', sid: result.requestId, status: 'accepted', to: maskTo(`whatsapp:+${phone}`), usedTemplate: !!usedTemplate, template: usedTemplate, body: text };
}

/* ───────── MSG91 template catalog & exact variable builder ───────── */

function countPlaceholders(text) {
  const matches = String(text || '').match(/\{\{[^}]+\}\}/g);
  return matches ? matches.length : 0;
}

function inspectEntry(raw) {
  const name = raw?.template_name || raw?.name || '';
  const namespace = raw?.namespace || '';
  const entries = [];
  const langs = Array.isArray(raw?.languages) ? raw.languages : [];
  if (langs.length) {
    langs.forEach((l) => {
      const code = l?.language || l?.code || 'en';
      const blocks = Array.isArray(l?.code) ? l.code : Array.isArray(l?.components) ? l.components : [];
      const header = blocks.find((c) => String(c?.type || '').toUpperCase() === 'HEADER');
      const body = blocks.find((c) => String(c?.type || '').toUpperCase() === 'BODY');
      const btns = blocks.find((c) => String(c?.type || '').toUpperCase() === 'BUTTONS');
      const urlBtn = (btns?.buttons || []).find((b) => String(b?.type || '').toUpperCase() === 'URL' && /\{\{[^}]+\}\}/.test(b?.url || ''));
      const bodyVars = Array.isArray(l?.variables) ? l.variables.filter((v) => v.startsWith('body_')).length : countPlaceholders(body?.text);
      entries.push({
        name,
        namespace: l?.namespace || namespace,
        language: code,
        status: String(l?.status || raw?.status || '').toLowerCase(),
        headerVars: header?.format === 'TEXT' ? countPlaceholders(header?.text) : 0,
        bodyVars,
        hasUrlButtonVar: !!urlBtn,
      });
    });
  } else if (name) {
    const blocks = Array.isArray(raw?.components) ? raw.components : [];
    const header = blocks.find((c) => String(c?.type || '').toUpperCase() === 'HEADER');
    const body = blocks.find((c) => String(c?.type || '').toUpperCase() === 'BODY');
    const btns = blocks.find((c) => String(c?.type || '').toUpperCase() === 'BUTTONS');
    const urlBtn = (btns?.buttons || []).find((b) => String(b?.type || '').toUpperCase() === 'URL' && /\{\{[^}]+\}\}/.test(b?.url || ''));
    entries.push({
      name,
      namespace,
      language: raw?.language || 'en',
      status: String(raw?.status || '').toLowerCase(),
      headerVars: header?.format === 'TEXT' ? countPlaceholders(header?.text) : 0,
      bodyVars: countPlaceholders(body?.text),
      hasUrlButtonVar: !!urlBtn,
    });
  }
  return entries.filter((e) => e.name);
}

async function fetchMsg91Catalog(config) {
  const key = `${config.number}:${config.key.slice(-8)}`;
  const cached = templateCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.catalog;

  try {
    const res = await fetch(
      `https://control.msg91.com/api/v5/whatsapp/get-template-client/${encodeURIComponent(config.number)}?template_status=approved&pagination=true&page_size=100&page_num=1`,
      { method: 'GET', headers: { authkey: config.key, accept: 'application/json' } },
    );
    const payload = await res.json().catch(() => ({}));
    const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.data?.templates) ? payload.data.templates : [];
    const byName = new Map();
    let defaultNamespace = config.namespace || '';
    list.forEach((raw) => {
      inspectEntry(raw).forEach((entry) => {
        if (entry.namespace && !defaultNamespace) defaultNamespace = entry.namespace;
        const k = entry.name.toLowerCase();
        if (!byName.has(k)) byName.set(k, []);
        byName.get(k).push(entry);
      });
    });
    const catalog = { byName, defaultNamespace };
    if (byName.size > 0) templateCache.set(key, { catalog, expiresAt: Date.now() + TEMPLATE_CACHE_MS });
    return catalog;
  } catch {
    return { byName: new Map(), defaultNamespace: config.namespace || '' };
  }
}

function pickTemplateVariant(catalog, templateName, preferredLang, expectedVarsCount) {
  const variants = catalog.byName.get(String(templateName || '').toLowerCase()) || [];
  const want = normalizeLang(preferredLang);
  const matchesLang = (v, code) => String(v.language || '').toLowerCase().startsWith(code);
  const healthy = (v) => !expectedVarsCount || v.bodyVars > 0;

  // Prefer requested language when its template has placeholders; otherwise fall back to a healthy approved variant.
  const chosen = variants.find((v) => matchesLang(v, want) && healthy(v))
    || variants.find((v) => matchesLang(v, 'en') && healthy(v))
    || variants.find(healthy)
    || variants.find((v) => matchesLang(v, want))
    || variants[0]
    || null;

  return {
    language: chosen?.language || want,
    namespace: chosen?.namespace || catalog.defaultNamespace || '',
    headerVars: chosen?.headerVars ?? 0,
    bodyVars: chosen?.bodyVars ?? expectedVarsCount ?? null,
    hasUrlButtonVar: chosen?.hasUrlButtonVar ?? false,
  };
}

export function buildMsg91Components(item, variant) {
  const components = {};
  if (variant.headerVars > 0 && item.headerValue) {
    components.header_1 = { type: 'text', value: cleanName(item.headerValue, 60) || '-' };
  }
  const values = Array.isArray(item.bodyValues) ? item.bodyValues : [];
  const count = variant.bodyVars != null ? variant.bodyVars : values.length;
  for (let i = 0; i < count; i += 1) {
    const val = cleanName(values[i] ?? values[values.length - 1] ?? '-', 300) || '-';
    components[`body_${i + 1}`] = { type: 'text', value: val };
  }
  if (variant.hasUrlButtonVar && item.buttonValue) {
    components.button_1 = { subtype: 'url', type: 'text', value: cleanName(item.buttonValue, 120) };
  }
  return components;
}

export function buildMsg91Payload({ integratedNumber, templateName, language, namespace, items, variant }) {
  return {
    integrated_number: integratedNumber,
    content_type: 'template',
    payload: {
      messaging_product: 'whatsapp',
      type: 'template',
      template: {
        name: templateName,
        language: { code: language, policy: 'deterministic' },
        ...(namespace ? { namespace } : {}),
        to_and_components: items.map((item) => ({
          to: [item.phone],
          components: buildMsg91Components(item, variant),
        })),
      },
    },
  };
}

async function sendMsg91Bulk(templateName, recipients, config, env = process.env) {
  const sent = [];
  const failed = [];
  const valid = [];

  for (const item of recipients.slice(0, MAX_MESSAGES)) {
    const name = cleanName(item?.name, 80) || 'Contact';
    const phone = msg91Phone(item?.phone);
    if (!phone) {
      failed.push({ name, error: 'Add a valid 10-digit WhatsApp number.' });
      continue;
    }
    valid.push({ ...item, name, phone, lang: normalizeLang(item?.preferredLanguage) });
  }

  if (!valid.length) return { ok: true, provider: 'msg91', configured: true, sent, failed };

  const catalog = await fetchMsg91Catalog(config);
  const groups = new Map();

  for (const item of valid) {
    const variant = pickTemplateVariant(catalog, templateName, item.lang, item.bodyValues?.length || 0);
    const ns = config.namespace || variant.namespace || env.MSG91_TEMPLATE_NAMESPACE || '';
    const key = `${variant.language}::${ns}`;
    if (!groups.has(key)) groups.set(key, { variant: { ...variant, namespace: ns }, items: [] });
    groups.get(key).items.push(item);
  }

  for (const { variant, items } of groups.values()) {
    const body = buildMsg91Payload({
      integratedNumber: config.number,
      templateName,
      language: variant.language,
      namespace: variant.namespace,
      items,
      variant,
    });
    const res = await msg91Post('https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/', config, body);
    if (res.ok) {
      items.forEach((it) => sent.push(it.name));
    } else {
      items.forEach((it) => failed.push({ name: it.name, error: res.error }));
    }
  }

  return { ok: true, provider: 'msg91', configured: true, sent, failed };
}

/* ───────── High-level senders used across the app ───────── */

export async function sendAbsences(list, date, env = process.env, subject = '', institute = '') {
  const dateLabel = cleanDate(date);
  if (!dateLabel) return { ok: false, error: 'Pick a valid date.' };
  const msg91 = msg91Config(env);
  if (msg91) {
    const place = cleanName(institute, 80) || 'our institute';
    const subj = cleanName(subject, 60) || 'today’s';
    const template = env.MSG91_ABSENCE_TEMPLATE || 'absence_alert';
    // absence_alert: {{1}} institute, {{2}} student, {{3}} date, {{4}} subject/batch
    return sendMsg91Bulk(template, list.map((s) => ({
      ...s,
      bodyValues: [place, cleanName(s.name, 80), dateLabel, subj],
    })), msg91, env);
  }
  const config = twilioConfig(env);
  if (!config) return { ok: false, configured: false };
  return sendTwilioEach(list, config, (name) => (env.TWILIO_CONTENT_SID
    ? { ContentSid: env.TWILIO_CONTENT_SID, ContentVariables: JSON.stringify({ 1: name, 2: dateLabel }) }
    : { Body: absenceText(name, dateLabel, cleanName(subject, 60)) }), 'Add a valid parent WhatsApp number.');
}

export async function sendInvites(list, institute, env = process.env) {
  const place = cleanName(institute, 80) || 'our institute';
  const msg91 = msg91Config(env);
  if (msg91) {
    const template = env.MSG91_INVITE_TEMPLATE || 'visit_invite';
    // visit_invite: {{1}} lead name, {{2}} institute
    return sendMsg91Bulk(template, list.map((l) => ({
      ...l,
      bodyValues: [cleanName(l.name, 80), place],
    })), msg91, env);
  }
  const config = twilioConfig(env);
  if (!config) return { ok: false, configured: false };
  return sendTwilioEach(list, config, (name) => (env.TWILIO_INVITE_CONTENT_SID
    ? { ContentSid: env.TWILIO_INVITE_CONTENT_SID, ContentVariables: JSON.stringify({ 1: name, 2: place }) }
    : { Body: inviteText(name, place) }), 'Add a valid WhatsApp number.');
}

/* ───────── Auth & DB helpers ───────── */

export function allowedToSend(req) {
  const session = readToken(bearer(req));
  return !!session && ['admin', 'teacher', 'receptionist'].includes(session.role);
}

function roleAllowedForKind(role, kind) {
  if (role === 'admin') return true;
  if (role === 'teacher') return TEACHER_KINDS.has(kind);
  if (role === 'receptionist') return RECEPTION_KINDS.has(kind);
  return false;
}

async function resolveSessionContext(db, session) {
  let instituteId = session.instituteId;
  let teacher = null;
  if (session.role === 'admin') {
    const admin = await db.collection('admins').findOne({ _id: session.adminId });
    if (!admin?.active) return null;
    instituteId = `admin-${admin._id}`;
  } else if (session.role === 'teacher') {
    teacher = await db.collection('teachers').findOne({ _id: `${instituteId}:${session.teacherId}` });
    if (!teacher) return null;
  } else if (session.role === 'receptionist') {
    const rec = await db.collection('receptionists').findOne({ _id: `${instituteId}:${session.receptionistId}` });
    if (!rec || rec.active === false) return null;
  } else {
    return null;
  }
  const inst = await db.collection('institutes').findOne({ _id: instituteId });
  const instituteName = cleanName(inst?.profile?.name || inst?.school || '', 80) || 'our institute';
  return { instituteId, teacher, instituteName, slug: inst?.slug || '' };
}

async function fetchScopedStudents(db, ctx, ids) {
  const keys = [...new Set((ids || []).map(String))].slice(0, MAX_MESSAGES).map((id) => `${ctx.instituteId}:${id}`);
  if (!keys.length) return [];
  const students = await db.collection('students').find({ _id: { $in: keys } }).toArray();
  return students.filter((s) => !ctx.teacher || teachesStudent(ctx.teacher, s));
}

async function fetchBatchStudents(db, ctx, className, section = '') {
  const query = { instituteId: ctx.instituteId, ...(className ? { className } : {}) };
  const all = await db.collection('students').find(query).toArray();
  return all.filter((s) => {
    if (ctx.teacher && !teachesStudent(ctx.teacher, s)) return false;
    if (!className) return true;
    if (!section) return s.className === className;
    const batches = studentBatches(s);
    return s.className === className && (batches.includes(section) || !batches.length);
  });
}

export async function absenceRecipients(db, session, ids) {
  const ctx = await resolveSessionContext(db, session);
  if (!ctx) return null;
  const students = await fetchScopedStudents(db, ctx, ids);
  return students.map((s) => ({
    name: s.name,
    phone: s.phone,
    preferredLanguage: normalizeLang(s.preferredLanguage),
  }));
}

function studentBatchSummary(student, classes) {
  const clsDoc = classes.find((c) => c.name === student.className);
  const batches = studentBatches(student);
  const batchText = batches.length
    ? batches.map((b) => {
      const sub = clsDoc?.timings?.[b]?.subject;
      return sub ? `${student.className} ${sub} (Batch ${b})` : `${student.className} (Batch ${b})`;
    }).join(', ')
    : student.className || 'Regular batch';
  const firstTiming = batches.map((b) => clsDoc?.timings?.[b]).find((t) => t?.start || t?.days?.length);
  const timingParts = [];
  if (firstTiming?.days?.length) timingParts.push(firstTiming.days.length === 6 ? 'Mon-Sat' : firstTiming.days.join(', '));
  if (firstTiming?.start) timingParts.push(formatTime12(firstTiming.start));
  const timingText = timingParts.join(', ') || 'As per timetable';
  return { batchText, timingText };
}

function summarizeStudentProgress(student, attendanceDocs, testDocs, month) {
  const days = new Map();
  attendanceDocs.forEach((a) => {
    const mark = a.marks?.[student.id];
    if (!mark) return;
    if (month && !String(a.date || '').startsWith(month)) return;
    days.set(a.date, days.get(a.date) === 'P' || mark === 'P' ? 'P' : 'A');
  });
  if (!days.size && month) {
    attendanceDocs.forEach((a) => {
      const mark = a.marks?.[student.id];
      if (mark) days.set(a.date, days.get(a.date) === 'P' || mark === 'P' ? 'P' : 'A');
    });
  }
  const attTotal = days.size;
  const attPresent = [...days.values()].filter((m) => m === 'P').length;
  const attPct = attTotal ? `${Math.round((attPresent / attTotal) * 100)}%` : 'N/A';

  const scored = testDocs
    .filter((t) => t.scores && t.scores[student.id] !== undefined && t.scores[student.id] !== '' && (!month || String(t.date || '').startsWith(month)))
    .map((t) => (Number(t.maxMarks) > 0 ? Math.round((Number(t.scores[student.id]) / Number(t.maxMarks)) * 100) : null))
    .filter((n) => n !== null);
  const avgPct = scored.length ? `${Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)}%` : 'N/A';
  return { attPct, avgPct };
}

export async function dispatchKind(kind, body, db, ctx, env = process.env) {
  const msg91 = msg91Config(env);
  const place = cleanName(body.institute || ctx.instituteName, 80) || 'our institute';

  if (kind === 'absence_alert') {
    const ids = Array.isArray(body.studentIds) ? body.studentIds : [];
    if (!ids.length) return { status: 400, payload: { error: 'No students to notify.' } };
    const students = await fetchScopedStudents(db, ctx, ids);
    if (!students.length) return { status: 403, payload: { error: 'You can only notify parents of your own students.' } };
    const result = await sendAbsences(
      students.map((s) => ({ name: s.name, phone: s.phone, preferredLanguage: normalizeLang(s.preferredLanguage) })),
      body.date,
      env,
      body.subject,
      place,
    );
    return { status: result.error ? 400 : 200, payload: result };
  }

  if (kind === 'visit_invite') {
    const leads = Array.isArray(body.leads) ? body.leads.slice(0, MAX_MESSAGES) : [];
    if (!leads.length) return { status: 400, payload: { error: 'No inquiries to invite.' } };
    const result = await sendInvites(
      leads.map((l) => ({ ...l, preferredLanguage: normalizeLang(l.preferredLanguage) })),
      place,
      env,
    );
    return { status: result.error ? 400 : 200, payload: result };
  }

  if (!msg91) {
    return {
      status: 200,
      payload: { ok: false, configured: false, error: 'Add MSG91_AUTH_KEY and MSG91_WHATSAPP_NUMBER to .env to send this WhatsApp template.' },
    };
  }

  if (kind === 'appointment_confirmation_1') {
    const leads = Array.isArray(body.leads) ? body.leads.slice(0, MAX_MESSAGES) : [];
    if (!leads.length) return { status: 400, payload: { error: 'No visits to confirm.' } };
    // appointment_confirmation_1: {{1}} name, {{2}} institute, {{3}} purpose, {{4}} date, {{5}} time
    const list = leads.map((l) => ({
      name: l.name,
      phone: l.phone,
      preferredLanguage: 'en',
      bodyValues: [
        cleanName(l.name, 80),
        place,
        cleanName(l.className ? `${l.className} Demo Visit` : 'Demo Class & Counselling', 60),
        cleanDate(l.date) || cleanName(l.date, 40) || cleanDate(todayISO()),
        cleanName(l.time, 30) || '11:00 AM',
      ],
    }));
    return { status: 200, payload: await sendMsg91Bulk('appointment_confirmation_1', list, msg91, env) };
  }

  if (kind === 'admission_welcome') {
    const ids = Array.isArray(body.studentIds) ? body.studentIds : body.studentId ? [body.studentId] : [];
    if (!ids.length) return { status: 400, payload: { error: 'Select at least one student.' } };
    const [students, classes] = await Promise.all([
      fetchScopedStudents(db, ctx, ids),
      db.collection('classes').find({ instituteId: ctx.instituteId }).toArray(),
    ]);
    if (!students.length) return { status: 404, payload: { error: 'Student not found.' } };
    // admission_welcome: {{1}} student, {{2}} institute, {{3}} batch, {{4}} timing, {{5}} start date
    const list = students.map((s) => {
      const { batchText, timingText } = studentBatchSummary(s, classes);
      return {
        name: s.name,
        phone: s.phone,
        preferredLanguage: normalizeLang(s.preferredLanguage),
        bodyValues: [
          cleanName(s.name, 80),
          place,
          cleanName(batchText, 80),
          cleanName(timingText, 60),
          cleanDate(s.createdAt) || cleanDate(todayISO()),
        ],
      };
    });
    return { status: 200, payload: await sendMsg91Bulk('admission_welcome', list, msg91, env) };
  }

  if (kind === 'fee_reminder' || kind === 'fee_overdue') {
    const ids = Array.isArray(body.studentIds) ? body.studentIds : body.studentId ? [body.studentId] : [];
    if (!ids.length) return { status: 400, payload: { error: 'Select at least one student.' } };
    const students = await fetchScopedStudents(db, ctx, ids);
    if (!students.length) return { status: 404, payload: { error: 'No matching students found.' } };
    const payments = await db.collection('payments').find({ instituteId: ctx.instituteId, studentId: { $in: students.map((s) => s.id) } }).toArray();
    const today = todayISO();
    const paidBy = new Map();
    payments.forEach((p) => paidBy.set(p.studentId, (paidBy.get(p.studentId) || 0) + (Number(p.amount) || 0)));

    const list = students
      .map((s) => {
        const paid = paidBy.get(s.id) || 0;
        const st = feeStatus(s, paid, today);
        const due = Math.max(0, (Number(st.fee) || 0) - paid);
        if (due <= 0) return null;
        const rawDueDate = st.feeDate || s.feeDate;
        const dueLabel = cleanDate(rawDueDate) || 'at the earliest';
        const periodLabel = monthLabel((rawDueDate || today).slice(0, 7));
        // fee_reminder: {{1}} institute, {{2}} student, {{3}} amount, {{4}} month, {{5}} due date
        // fee_overdue:  {{1}} institute, {{2}} student, {{3}} amount, {{4}} due date
        const bodyValues = kind === 'fee_reminder'
          ? [place, cleanName(s.name, 80), formatMoneyRs(due), periodLabel, dueLabel]
          : [place, cleanName(s.name, 80), formatMoneyRs(due), dueLabel];
        return {
          name: s.name,
          phone: s.phone,
          preferredLanguage: normalizeLang(s.preferredLanguage),
          bodyValues,
        };
      })
      .filter(Boolean);

    if (!list.length) return { status: 400, payload: { error: 'Selected students have no pending fee balance.' } };
    return { status: 200, payload: await sendMsg91Bulk(kind, list, msg91, env) };
  }

  if (kind === 'fee_receipt') {
    let payment = null;
    if (body.paymentId) {
      payment = await db.collection('payments').findOne({ _id: `${ctx.instituteId}:${body.paymentId}` });
    }
    const studentId = payment?.studentId || body.studentId;
    if (!studentId) return { status: 400, payload: { error: 'Select a student payment first.' } };
    const [student] = await fetchScopedStudents(db, ctx, [studentId]);
    if (!student) return { status: 404, payload: { error: 'Student not found.' } };
    const amount = Number(payment?.amount ?? body.amount) || 0;
    if (!(amount > 0)) return { status: 400, payload: { error: 'Invalid payment amount.' } };

    const allPayments = await db.collection('payments').find({ instituteId: ctx.instituteId, studentId: student.id }).toArray();
    const totalPaid = allPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const st = feeStatus(student, totalPaid, todayISO());
    const remaining = Math.max(0, (Number(st.fee) || 0) - totalPaid);

    const receiptNo = cleanName(payment?.receiptNo || body.receiptNo || 'R-0001', 40);
    const dateLabel = cleanDate(payment?.date || body.date || todayISO()) || 'today';
    // fee_receipt: {{1}} institute, {{2}} amount, {{3}} student, {{4}} receipt no, {{5}} date, {{6}} remaining balance
    const list = [{
      name: student.name,
      phone: student.phone,
      preferredLanguage: normalizeLang(student.preferredLanguage),
      bodyValues: [place, formatMoneyRs(amount), cleanName(student.name, 80), receiptNo, dateLabel, formatMoneyRs(remaining)],
    }];
    return { status: 200, payload: await sendMsg91Bulk('fee_receipt', list, msg91, env) };
  }

  if (kind === 'test_result') {
    if (!body.testId) return { status: 400, payload: { error: 'Select a test to send results.' } };
    const test = await db.collection('tests').findOne({ _id: `${ctx.instituteId}:${body.testId}` });
    if (!test) return { status: 404, payload: { error: 'Test not found.' } };
    if (ctx.teacher && !teachesBatch(ctx.teacher, test.className, test.section || '')) {
      return { status: 403, payload: { error: 'You can only send results for your own batches.' } };
    }
    const allScores = Object.values(test.scores || {}).map(Number).filter(Number.isFinite);
    const totalAppeared = allScores.length || 1;
    const targetIds = Array.isArray(body.studentIds) && body.studentIds.length
      ? body.studentIds.map(String)
      : Object.keys(test.scores || {});
    const students = await fetchScopedStudents(db, ctx, targetIds);
    // test_result: {{1}} institute, {{2}} student, {{3}} test title, {{4}} score/max, {{5}} rank
    const list = students
      .filter((s) => test.scores && test.scores[s.id] !== undefined && test.scores[s.id] !== '')
      .map((s) => {
        const scoreNum = Number(test.scores[s.id]);
        const max = Number(test.maxMarks) || 0;
        const marksText = max ? `${scoreNum}/${max}` : String(scoreNum);
        const rank = Number.isFinite(scoreNum) ? 1 + allScores.filter((n) => n > scoreNum).length : 1;
        return {
          name: s.name,
          phone: s.phone,
          preferredLanguage: normalizeLang(s.preferredLanguage),
          bodyValues: [
            place,
            cleanName(s.name, 80),
            cleanName([test.subject, test.title].filter(Boolean).join(' · ') || test.title || 'Test', 60),
            marksText,
            `${rank} of ${totalAppeared}`,
          ],
        };
      });
    if (!list.length) return { status: 400, payload: { error: 'No scored students found for this test.' } };
    return { status: 200, payload: await sendMsg91Bulk('test_result', list, msg91, env) };
  }

  if (kind === 'monthly_progress') {
    const ids = Array.isArray(body.studentIds) ? body.studentIds : body.studentId ? [body.studentId] : [];
    if (!ids.length) return { status: 400, payload: { error: 'Select at least one student.' } };
    const students = await fetchScopedStudents(db, ctx, ids);
    if (!students.length) return { status: 403, payload: { error: 'No matching students found.' } };
    const month = /^\d{4}-\d{2}$/.test(String(body.month || '')) ? body.month : todayISO().slice(0, 7);
    const mLabel = monthLabel(month);
    const baseUrl = String(env.PUBLIC_BASE_URL || 'https://edubuddy.in').replace(/\/+$/, '');
    const portalUrl = `${baseUrl}/parent`;
    const [attendanceDocs, testDocs] = await Promise.all([
      db.collection('attendance').find({ instituteId: ctx.instituteId }).toArray(),
      db.collection('tests').find({ instituteId: ctx.instituteId }).toArray(),
    ]);
    // monthly_progress: {{1}} institute, {{2}} student, {{3}} month, {{4}} attendance %, {{5}} test avg %, {{6}} parent portal url
    const list = students.map((s) => {
      const p = summarizeStudentProgress(s, attendanceDocs, testDocs, month);
      return {
        name: s.name,
        phone: s.phone,
        preferredLanguage: normalizeLang(s.preferredLanguage),
        bodyValues: [place, cleanName(s.name, 80), mLabel, p.attPct, p.avgPct, portalUrl],
      };
    });
    return { status: 200, payload: await sendMsg91Bulk('monthly_progress', list, msg91, env) };
  }

  if (kind === 'class_rescheduled') {
    const className = cleanName(body.className, 50);
    const section = cleanName(body.section, 30);
    const newDate = cleanDate(body.newDate) || cleanName(body.newDate, 50);
    const newTime = formatTime12(body.newTime) || cleanName(body.newTime, 40);
    if (!className || !newDate || !newTime) {
      return { status: 400, payload: { error: 'Choose class, new date, and new time.' } };
    }
    if (ctx.teacher && !teachesBatch(ctx.teacher, className, section)) {
      return { status: 403, payload: { error: 'You can only notify your own batches.' } };
    }
    const students = await fetchBatchStudents(db, ctx, className, section);
    if (!students.length) return { status: 400, payload: { error: 'No students found in this batch.' } };
    const batchLabel = [className, cleanName(body.subject, 40), section ? `(Batch ${section})` : ''].filter(Boolean).join(' ');
    // class_rescheduled: {{1}} institute, {{2}} batch, {{3}} date, {{4}} new time
    const list = students.map((s) => ({
      name: s.name,
      phone: s.phone,
      preferredLanguage: normalizeLang(s.preferredLanguage),
      bodyValues: [place, cleanName(batchLabel, 70), newDate, newTime],
    }));
    return { status: 200, payload: await sendMsg91Bulk('class_rescheduled', list, msg91, env) };
  }

  if (kind === 'holiday_notice') {
    const className = cleanName(body.className, 50);
    const section = cleanName(body.section, 30);
    const dateText = cleanDate(body.date) || cleanName(body.date, 60);
    const reason = cleanName(body.reason, 100) || 'Institute holiday';
    let resumeText = cleanDate(body.resumeDate) || cleanName(body.resumeDate, 60);
    if (!resumeText && /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ''))) {
      const next = new Date(`${body.date}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      resumeText = cleanDate(next.toISOString().slice(0, 10));
    }
    resumeText ||= 'next scheduled class';
    if (!dateText) return { status: 400, payload: { error: 'Enter the holiday date.' } };
    if (ctx.teacher && !className) {
      return { status: 403, payload: { error: 'Choose one of your batches to notify.' } };
    }
    if (ctx.teacher && !teachesBatch(ctx.teacher, className, section)) {
      return { status: 403, payload: { error: 'You can only notify your own batches.' } };
    }
    const students = await fetchBatchStudents(db, ctx, className, section);
    if (!students.length) return { status: 400, payload: { error: 'No students found to notify.' } };
    // holiday_notice: {{1}} institute, {{2}} holiday date, {{3}} reason, {{4}} resume date
    const list = students.map((s) => ({
      name: s.name,
      phone: s.phone,
      preferredLanguage: normalizeLang(s.preferredLanguage),
      bodyValues: [place, dateText, reason, resumeText],
    }));
    return { status: 200, payload: await sendMsg91Bulk('holiday_notice', list, msg91, env) };
  }

  return { status: 400, payload: { error: 'Unknown WhatsApp template type.' } };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const session = readToken(bearer(req));
  if (!session || !['admin', 'teacher', 'receptionist'].includes(session.role)) {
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
  if (body.kind === 'test-status' || body.kind === 'test-send' || body.kind === 'test-check') {
    if (session.role !== 'admin') {
      res.status(403).json({ error: 'Only the admin can use the WhatsApp test.' });
      return;
    }
    const result = body.kind === 'test-status'
      ? { ...testStatus(), msg91: msg91Status() }
      : body.kind === 'test-send'
        ? (body.provider === 'msg91' ? await msg91TestSend(body) : await testSend(body))
        : await testCheck(body);
    res.status(200).json(result);
    return;
  }

  const rawKind = body.kind || (Array.isArray(body.leads) ? 'visit_invite' : 'absence_alert');
  const kind = KIND_ALIASES[rawKind];
  if (!kind) {
    res.status(400).json({ error: 'Unknown WhatsApp message type.' });
    return;
  }
  if (!roleAllowedForKind(session.role, kind)) {
    res.status(403).json({ error: 'Your account role cannot send this message.' });
    return;
  }

  let ctx;
  try {
    ctx = await resolveSessionContext(await getDb(), session);
  } catch {
    res.status(500).json({ error: 'Could not read institute data. Try again.' });
    return;
  }
  if (!ctx) {
    res.status(401).json({ error: 'Please sign in again.' });
    return;
  }

  const { status, payload } = await dispatchKind(kind, body, await getDb(), ctx, process.env);
  if (session.role === 'teacher' && payload?.failed) {
    payload.failed = payload.failed.map(({ name }) => ({ name, error: 'Could not send this message.' }));
  }
  res.status(status).json(payload);
}
