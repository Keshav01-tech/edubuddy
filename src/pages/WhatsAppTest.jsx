import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2, XCircle, AlertTriangle, RefreshCw, Send, Loader2, MessageCircle, KeyRound, Phone, FileText, Clock, CheckCheck, ExternalLink,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { useClassroom } from '../services/classroom';
import { getToken } from '../services/cloud';

const CARD = 'rounded-3xl bg-white ring-1 ring-neutral-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const field = 'w-full h-11 px-3 text-[15px] bg-white rounded-xl ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#25d366]/50 placeholder:text-neutral-400';
const FINAL = ['delivered', 'read', 'failed', 'undelivered', 'canceled'];
const STEPS = ['queued', 'sent', 'delivered', 'read'];
const TYPES = [
  ['text', 'Custom text'],
  ['absence', 'Absence alert'],
  ['invite', 'Visit invite'],
  ['template', 'Template'],
];
const PROVIDERS = [['twilio', 'Twilio'], ['msg91', 'MSG91']];

async function waApi(kind, payload = {}) {
  let res;
  try {
    res = await fetch('/api/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ kind, ...payload }),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your internet connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

// The same wording the server sends when no approved template is set.
const todayLabel = () => new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const absencePreview = (name, subject) => (subject
  ? `${name} is not attending today's ${subject} class (${todayLabel()}).`
  : `${name} is not attending today (${todayLabel()}).`);
const invitePreview = (name, institute) => `Hi ${name}, thank you for your inquiry. ${institute || 'We'} would love to invite you for a visit to see our classes. Reply to this message to pick a time.`;

function Check({ ok, warn, label, value, hint }) {
  const Icon = ok ? CheckCircle2 : warn ? AlertTriangle : XCircle;
  return (
    <li className="flex items-start gap-3 py-3">
      <Icon className={`mt-0.5 w-5 h-5 shrink-0 ${ok ? 'text-emerald-600' : warn ? 'text-amber-500' : 'text-rose-500'}`} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium text-neutral-900">{label}</p>
        {hint && <p className="mt-0.5 text-[12.5px] leading-snug text-neutral-500">{hint}</p>}
      </div>
      {value && <span className="shrink-0 max-w-[45%] truncate rounded-lg bg-neutral-100 px-2 py-1 font-mono text-[12px] text-neutral-700">{value}</span>}
    </li>
  );
}

/** Queued → Sent → Delivered → Read, or a red failure with Twilio's reason. */
function StatusTrack({ status }) {
  if (status === 'accepted') {
    return <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-[12px] font-semibold text-sky-700"><CheckCircle2 className="w-3.5 h-3.5" />Accepted by MSG91</span>;
  }
  if (status === 'failed' || status === 'undelivered' || status === 'canceled') {
    return <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-[12px] font-semibold text-rose-700"><XCircle className="w-3.5 h-3.5" />{status === 'undelivered' ? 'Not delivered' : 'Failed'}</span>;
  }
  const at = STEPS.indexOf(status === 'accepted' || status === 'sending' ? 'queued' : status);
  return (
    <span className="inline-flex items-center gap-1" aria-label={`Status: ${status}`}>
      {STEPS.map((s, i) => (
        <React.Fragment key={s}>
          {i > 0 && <span className={`h-px w-3 ${i <= at ? 'bg-emerald-400' : 'bg-neutral-200'}`} />}
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${i < at ? 'bg-emerald-50 text-emerald-700' : i === at ? (s === 'read' || s === 'delivered' ? 'bg-emerald-600 text-white' : 'bg-sky-600 text-white') : 'bg-neutral-100 text-neutral-400'}`}>
            {s}
          </span>
        </React.Fragment>
      ))}
    </span>
  );
}

export default function WhatsAppTest() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const room = useClassroom();

  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [phone, setPhone] = useState('');
  const [provider, setProvider] = useState('twilio');
  const [type, setType] = useState('text');
  const [template, setTemplate] = useState('');
  const [language, setLanguage] = useState('en');
  const [values, setValues] = useState('');
  const [text, setText] = useState('Hello from EduBuddy! This is a test message.');
  const [name, setName] = useState('Aarav');
  const [subject, setSubject] = useState('Maths');
  const [institute, setInstitute] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [log, setLog] = useState([]);
  const logRef = useRef(log);
  logRef.current = log;

  useEffect(() => { if (!institute && room.institute?.name) setInstitute(room.institute.name); }, [room.institute?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError('');
    try {
      const r = await waApi('test-status');
      setStatus(r);
      if (!r.configured && r.msg91?.configured) setProvider('msg91');
    } catch (err) { setStatusError(err.message); }
    setLoadingStatus(false);
  }, []);
  useEffect(() => { loadStatus(); }, [loadStatus]);

  // Each message is checked every 3 seconds until it is delivered, read or failed (or two minutes pass).
  const pending = log.filter((m) => m.provider === 'twilio' && m.sid && !FINAL.includes(m.status) && Date.now() - m.at < 120000).map((m) => m.sid).join(',');
  useEffect(() => {
    if (!pending) return undefined;
    const t = setInterval(async () => {
      for (const sid of pending.split(',')) {
        try {
          const r = await waApi('test-check', { sid });
          if (r.ok) setLog((list) => list.map((m) => (m.sid === sid ? { ...m, status: r.status, error: r.error || m.error, errorCode: r.errorCode } : m)));
        } catch { /* try again on the next tick */ }
      }
    }, 3000);
    return () => clearInterval(t);
  }, [pending]);

  const m91 = status?.msg91 || null;
  const isMsg91 = provider === 'msg91';
  const hasAbsenceTemplate = isMsg91 ? !!m91?.absenceTemplate : !!status?.absenceTemplate;
  const hasInviteTemplate = isMsg91 ? !!m91?.inviteTemplate : !!status?.inviteTemplate;
  const kind = !isMsg91 && type === 'template' ? 'text' : type;
  const valueList = values.split(/\n|,/).map((v) => v.trim()).filter(Boolean);
  const preview = kind === 'absence'
    ? (hasAbsenceTemplate ? null : absencePreview(name || 'Aarav', subject))
    : kind === 'invite'
      ? (hasInviteTemplate ? null : invitePreview(name || 'Aarav', institute))
      : kind === 'template' ? null : text;
  const usesTemplate = (kind === 'absence' && hasAbsenceTemplate) || (kind === 'invite' && hasInviteTemplate) || kind === 'template';
  const digits = phone.replace(/\D/g, '');
  const ready = isMsg91 ? !!m91?.configured : !!status?.configured;
  const canSend = ready && digits.length >= 10 && (kind !== 'text' || text.trim()) && (kind !== 'template' || template.trim());

  const send = async (e) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    setSendError(null);
    try {
      const r = await waApi('test-send', { provider, phone, type: kind, text, name, subject, institute, template, language, values: valueList });
      if (!r.ok) setSendError({ error: r.error, code: r.code });
      else setLog((list) => [{ key: `${provider}-${r.sid || Date.now()}-${Date.now()}`, provider, sid: r.sid, status: r.status, to: r.to, type: kind, body: r.body || (r.template ? `Template “${r.template}”${valueList.length ? ` · ${valueList.join(', ')}` : ''}` : ''), usedTemplate: r.usedTemplate, at: Date.now() }, ...list].slice(0, 20));
    } catch (err) { setSendError({ error: err.message }); }
    setSending(false);
  };


  return (
    <div className="min-h-dvh app-canvas">
      <AppHeader nav onSignOut={async () => { await signOut(); navigate('/login'); }} />
      <main className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-14">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-[#e7f8ee] px-2.5 py-0.5 text-[11.5px] font-bold text-[#128c4b]"><MessageCircle className="w-3.5 h-3.5" /> WhatsApp · Twilio &amp; MSG91</p>
            <h1 className="mt-1.5 text-[1.6rem] sm:text-[1.9rem] leading-tight font-semibold tracking-tight text-neutral-900">WhatsApp test</h1>
            <p className="mt-0.5 text-sm text-neutral-500">Send a test message to your own number and watch it go from queued to delivered. Absence alerts and visit invites use this same setup.</p>
          </div>
          <span className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold ${loadingStatus ? 'bg-neutral-100 text-neutral-500' : ready ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
            <span className={`h-2 w-2 rounded-full ${loadingStatus ? 'bg-neutral-400 animate-pulse' : ready ? 'bg-emerald-500' : 'bg-rose-500'}`} />
            {loadingStatus ? 'Checking setup…' : ready ? `${isMsg91 ? 'MSG91' : 'Twilio'} connected${!isMsg91 && status.sandbox ? ' · sandbox' : ''}` : `${isMsg91 ? 'MSG91' : 'Twilio'} not set up`}
          </span>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-3">
          <span className="text-[13px] font-medium text-neutral-500">Send with</span>
          <div className="inline-flex rounded-xl bg-white ring-1 ring-neutral-200 p-1" role="radiogroup" aria-label="Provider">
            {PROVIDERS.map(([id, label]) => {
              const on = provider === id;
              const ok = id === 'msg91' ? m91?.configured : status?.configured;
              return (
                <button key={id} type="button" role="radio" aria-checked={on} onClick={() => { setProvider(id); setSendError(null); if (id === 'twilio' && type === 'template') setType('text'); }}
                  className={`h-9 px-4 rounded-lg text-[13.5px] font-semibold inline-flex items-center gap-2 transition ${on ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}>
                  <span className={`h-2 w-2 rounded-full ${loadingStatus ? 'bg-neutral-300' : ok ? 'bg-emerald-500' : 'bg-rose-500'}`} />{label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-5 items-start">
          {/* ───────── setup ───────── */}
          <div className="space-y-5 min-w-0">
            <section className={`${CARD} p-5 sm:p-6`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-neutral-900">1 · Setup</h2>
                <button type="button" onClick={loadStatus} disabled={loadingStatus} className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-neutral-600 hover:bg-neutral-100 inline-flex items-center gap-1.5 disabled:opacity-50">
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} /> Check again
                </button>
              </div>
              {statusError && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{statusError}</p>}
              {!isMsg91 && status && (
                <ul className="mt-1 divide-y divide-neutral-100">
                  <Check ok={!!status.accountSid} label="Account SID" value={status.accountSid || 'missing'} hint={status.accountSid ? null : 'Add TWILIO_ACCOUNT_SID (Twilio Console → Account info).'} />
                  <Check ok={status.hasToken} label="Auth token" value={status.hasToken ? 'set' : 'missing'} hint={status.hasToken ? null : 'Add TWILIO_AUTH_TOKEN.'} />
                  <Check ok={!!status.from} label="WhatsApp sender" value={status.from || 'missing'}
                    hint={!status.from ? 'Add TWILIO_WHATSAPP_FROM: the sandbox number +14155238886, or your approved WhatsApp sender.' : status.sandbox ? 'Twilio sandbox: only phones that joined the sandbox get messages.' : 'Your own WhatsApp sender.'} />
                  <Check ok={status.absenceTemplate} warn={!status.absenceTemplate} label="Absence alert template" value={status.absenceTemplate ? 'TWILIO_CONTENT_SID' : 'plain text'}
                    hint={status.absenceTemplate ? 'Approved template: can message parents any time.' : 'Plain text reaches a parent only within 24 hours of their last message (fine in the sandbox).'} />
                  <Check ok={status.inviteTemplate} warn={!status.inviteTemplate} label="Visit invite template" value={status.inviteTemplate ? 'TWILIO_INVITE_CONTENT_SID' : 'plain text'} />
                </ul>
              )}
              {!isMsg91 && status && !status.configured && (
                <div className="mt-3 rounded-2xl bg-neutral-900 p-4 text-[12.5px] text-white/80">
                  <p className="mb-2 font-semibold text-white flex items-center gap-1.5"><KeyRound className="w-4 h-4" /> Add these, then restart the dev server (or redeploy on Vercel)</p>
                  <pre className="font-mono text-[12px] leading-relaxed text-emerald-300 whitespace-pre-wrap">{status.missing.map((k) => `${k}=…`).join('\n')}</pre>
                  <p className="mt-2">Locally they go in <code className="text-white">.env</code>; on Vercel in Project → Settings → Environment Variables.</p>
                </div>
              )}
              {isMsg91 && m91 && (
                <>
                  <ul className="mt-1 divide-y divide-neutral-100">
                    <Check ok={m91.hasKey} label="Auth key" value={m91.hasKey ? 'set' : 'missing'} hint={m91.hasKey ? null : 'Add MSG91_AUTH_KEY (MSG91 → Authkey).'} />
                    <Check ok={!!m91.number} label="Integrated WhatsApp number" value={m91.number || 'missing'} hint={m91.number ? null : 'Add MSG91_WHATSAPP_NUMBER with country code, e.g. 919266030461.'} />
                    <Check ok={m91.namespace} warn={!m91.namespace} label="Template namespace" value={m91.namespace ? 'set' : 'not set'} hint={m91.namespace ? null : 'Optional. Add MSG91_TEMPLATE_NAMESPACE if MSG91 shows one for your templates.'} />
                    <Check ok={!!m91.absenceTemplate} warn={!m91.absenceTemplate} label="Absence alert template" value={m91.absenceTemplate || 'plain text'}
                      hint={m91.absenceTemplate ? 'Sent with {{1}} name and {{2}} date.' : 'Add MSG91_ABSENCE_TEMPLATE to reach parents any time; plain text works only within 24 hours of their last message.'} />
                    <Check ok={!!m91.inviteTemplate} warn={!m91.inviteTemplate} label="Visit invite template" value={m91.inviteTemplate || 'plain text'} />
                  </ul>
                  {!m91.configured && (
                    <div className="mt-3 rounded-2xl bg-neutral-900 p-4 text-[12.5px] text-white/80">
                      <p className="mb-2 font-semibold text-white flex items-center gap-1.5"><KeyRound className="w-4 h-4" /> Add these, then restart the dev server (or redeploy on Vercel)</p>
                      <pre className="font-mono text-[12px] leading-relaxed text-emerald-300 whitespace-pre-wrap">{m91.missing.map((k) => `${k}=…`).join('\n')}</pre>
                      <p className="mt-2">Locally they go in <code className="text-white">.env</code>; on Vercel in Project → Settings → Environment Variables.</p>
                    </div>
                  )}
                </>
              )}
            </section>

            {!isMsg91 && status?.sandbox && (
              <section className={`${CARD} p-5 sm:p-6`}>
                <h2 className="text-[15px] font-semibold text-neutral-900">2 · Join the sandbox from your phone</h2>
                <ol className="mt-3 space-y-2.5 text-[13.5px] text-neutral-700">
                  <li className="flex gap-2.5"><span className="h-5 w-5 shrink-0 rounded-full bg-neutral-900 text-white text-[11px] font-bold grid place-items-center">1</span><span>In Twilio Console open Messaging → Try it out → Send a WhatsApp message, and copy your <b>join code</b> (like “join happy-tiger”).</span></li>
                  <li className="flex gap-2.5"><span className="h-5 w-5 shrink-0 rounded-full bg-neutral-900 text-white text-[11px] font-bold grid place-items-center">2</span><span>From the phone you will test with, send that code on WhatsApp to <b className="whitespace-nowrap">+1 415 523 8886</b>.</span></li>
                  <li className="flex gap-2.5"><span className="h-5 w-5 shrink-0 rounded-full bg-neutral-900 text-white text-[11px] font-bold grid place-items-center">3</span><span>Wait for Twilio’s “You are all set” reply, then send a test here. Joining lasts 72 hours.</span></li>
                </ol>
                <a href="https://wa.me/14155238886" target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-[#25d366] px-4 text-[13px] font-semibold text-white hover:brightness-95">
                  <MessageCircle className="w-4 h-4" /> Open sandbox chat <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </section>
            )}
          </div>

          {/* ───────── send ───────── */}
          <div className="space-y-5 min-w-0">
            <form onSubmit={send} className={`${CARD} p-5 sm:p-6`}>
              <h2 className="text-[15px] font-semibold text-neutral-900">{!isMsg91 && status?.sandbox ? '3' : '2'} · Send a test message</h2>

              <label className="mt-4 block">
                <span className="mb-1 block text-xs font-medium text-neutral-500">Send to (WhatsApp number)</span>
                <span className="relative block">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input className={`${field} pl-9`} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210 (India) or +44 7700 900123" aria-label="Phone number" />
                </span>
                <span className="mt-1 block text-[11.5px] text-neutral-400">A 10-digit number is treated as Indian (+91).</span>
              </label>

              <div className="mt-4">
                <span className="mb-1 block text-xs font-medium text-neutral-500">What to send</span>
                <div className={`grid ${isMsg91 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'} gap-1 rounded-xl bg-neutral-100 p-1`} role="radiogroup" aria-label="Message type">
                  {TYPES.filter(([id]) => isMsg91 || id !== 'template').map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setType(id)}
                      className={`h-9 rounded-lg text-[13px] font-medium transition ${kind === id ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {kind === 'template' ? (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_7rem] gap-3">
                  <label className="block"><span className="mb-1 block text-xs font-medium text-neutral-500">Template name (as approved)</span>
                    <input className={field} value={template} onChange={(e) => setTemplate(e.target.value)} placeholder="e.g. apoinment" aria-label="Template name" /></label>
                  <label className="block"><span className="mb-1 block text-xs font-medium text-neutral-500">Language</span>
                    <input className={field} value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Template language" /></label>
                  <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-medium text-neutral-500">Variables in order ({'{{1}}'}, {'{{2}}'}, …), one per line</span>
                    <textarea className={`${field} h-20 py-2.5 resize-none`} value={values} onChange={(e) => setValues(e.target.value)} placeholder={'Diya\n10 Dec'} aria-label="Template variables" /></label>
                </div>
              ) : kind === 'text' ? (
                <label className="mt-4 block">
                  <span className="mb-1 block text-xs font-medium text-neutral-500">Message</span>
                  <textarea className={`${field} h-24 py-2.5 resize-none`} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} aria-label="Message" />
                </label>
              ) : (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block"><span className="mb-1 block text-xs font-medium text-neutral-500">{kind === 'absence' ? 'Student name' : 'Enquiry name'}</span>
                    <input className={field} value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" /></label>
                  {kind === 'absence'
                    ? <label className="block"><span className="mb-1 block text-xs font-medium text-neutral-500">Subject (optional)</span>
                      <input className={field} value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" /></label>
                    : <label className="block"><span className="mb-1 block text-xs font-medium text-neutral-500">Institute</span>
                      <input className={field} value={institute} onChange={(e) => setInstitute(e.target.value)} aria-label="Institute" /></label>}
                </div>
              )}

              {/* what the parent will see */}
              <div className="mt-5 rounded-2xl p-4 bg-[#efeae2] bg-[radial-gradient(rgba(0,0,0,.04)_1px,transparent_1px)] bg-[length:14px_14px]">
                <p className="mb-2 text-center text-[11px] font-medium text-neutral-500"><span className="rounded-md bg-white/80 px-2 py-0.5">Preview on WhatsApp</span></p>
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 shadow-sm">
                  {usesTemplate ? (
                    <p className="text-[13.5px] text-neutral-700 flex items-start gap-1.5"><FileText className="w-4 h-4 shrink-0 mt-0.5" />{kind === 'template'
                      ? `Template “${template || '…'}” will be sent${valueList.length ? ` with ${valueList.join(', ')}` : ''}. WhatsApp shows the approved wording.`
                      : `Your approved template will be sent, with ${name || 'the name'} and ${kind === 'absence' ? 'today’s date' : 'the institute'} filled in.`}</p>
                  ) : (
                    <p className="text-[14px] leading-snug text-neutral-900 whitespace-pre-wrap break-words">{preview || ' '}</p>
                  )}
                  <p className="mt-0.5 text-right text-[10.5px] text-neutral-500 inline-flex w-full justify-end items-center gap-1">
                    {new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} <CheckCheck className="w-3.5 h-3.5 text-sky-500" />
                  </p>
                </div>
              </div>

              {sendError && (
                <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 flex gap-2">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{sendError.error}{sendError.code ? <span className="ml-1 text-rose-400">(Twilio {sendError.code})</span> : null}</span>
                </p>
              )}

              <button type="submit" disabled={!canSend || sending}
                className="mt-5 w-full h-12 rounded-2xl bg-[#25d366] text-white text-[15px] font-semibold hover:brightness-95 disabled:opacity-40 inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_-14px_rgba(18,140,75,.9)]">
                {sending ? <><Loader2 className="w-4 h-4 animate-spin" /> Sending…</> : <><Send className="w-4 h-4" /> Send test message</>}
              </button>
              {!ready && !loadingStatus && <p className="mt-2 text-center text-[12px] text-neutral-500">Finish the setup on the left to send.</p>}
            </form>

            <section className={`${CARD} overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 px-5 sm:px-6 py-4">
                <h2 className="text-[15px] font-semibold text-neutral-900">Test log</h2>
                <span className="text-[12px] text-neutral-500">Status updates by itself every 3 seconds</span>
              </div>
              {log.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-neutral-500">Messages you send here appear in this list with their delivery status.</p>
              ) : (
                <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
                  {log.map((m) => (
                    <li key={m.key || m.sid} className="px-5 sm:px-6 py-3.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <span className="inline-flex items-center gap-1.5 text-[12px] text-neutral-500 tabular-nums"><Clock className="w-3.5 h-3.5" />{new Date(m.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span>
                        <span className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${m.provider === 'msg91' ? 'bg-orange-50 text-orange-700' : 'bg-red-50 text-red-700'}`}>{m.provider === 'msg91' ? 'MSG91' : 'Twilio'}</span>
                        <span className="font-mono text-[12.5px] text-neutral-800">{m.to}</span>
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600">{TYPES.find(([id]) => id === m.type)?.[1]}{m.usedTemplate && m.type !== 'template' ? ' · template' : ''}</span>
                        <span className="ml-auto"><StatusTrack status={m.status} /></span>
                      </div>
                      {m.body && <p className="mt-1.5 text-[13px] text-neutral-600 line-clamp-2">{m.body}</p>}
                      {m.error && <p className="mt-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[12.5px] text-rose-700">{m.error}{m.errorCode ? ` (Twilio ${m.errorCode})` : ''}</p>}
                      {m.provider === 'msg91' && <p className="mt-1.5 text-[12px] text-neutral-500">MSG91 took the message. Check your phone, or MSG91 → WhatsApp → Reports for delivered / read.</p>}
                      {m.sid && <p className="mt-1 font-mono text-[10.5px] text-neutral-400 truncate">{m.sid}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
