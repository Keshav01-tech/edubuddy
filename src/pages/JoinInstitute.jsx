import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Clock, GraduationCap, MapPin, MessageCircle, Phone, Send, Sparkles } from 'lucide-react';
import { callDb } from '../services/cloud';
import { Spinner } from '../components/Spinner';
import { LogoMark } from '../components/Logo';

const field = 'w-full h-11 px-3.5 text-base sm:text-sm bg-[#f7f9fc] rounded-xl ring-1 ring-neutral-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#005a9c] placeholder:text-neutral-400';

const formatTime12 = (hhmm) => {
  if (!/^\d{2}:\d{2}$/.test(hhmm || '')) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
};

export default function JoinInstitute() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true, error: '', institute: null, classes: [] });
  const [form, setForm] = useState({ name: '', phone: '', className: '', batch: '', note: '', website: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    setState({ loading: true, error: '', institute: null, classes: [] });
    callDb('public.institute', { slug })
      .then((res) => {
        if (!active) return;
        setState({ loading: false, error: '', institute: res.institute, classes: res.classes || [] });
        document.title = `Admissions & Enquiry — ${res.institute.name}`;
        if (res.classes?.length === 1) {
          setForm((f) => ({ ...f, className: res.classes[0].name }));
        }
      })
      .catch((err) => {
        if (!active) return;
        setState({ loading: false, error: err.message || 'Coaching institute not found.', institute: null, classes: [] });
      });
    return () => { active = false; };
  }, [slug]);

  const set = (key) => (e) => {
    setSubmitError('');
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const selectedClass = state.classes.find((c) => c.name === form.className);
  const batches = selectedClass?.batches || [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    const digits = form.phone.replace(/\D/g, '').slice(-10);
    if (!form.name.trim()) { setSubmitError('Please enter student name.'); return; }
    if (!/^[6-9]\d{9}$/.test(digits)) { setSubmitError('Please enter a valid 10-digit mobile number.'); return; }

    setSubmitting(true);
    setSubmitError('');
    try {
      await callDb('public.enquiry', {
        slug,
        name: form.name.trim(),
        phone: digits,
        className: form.className.trim(),
        batch: form.batch.trim(),
        note: form.note.trim(),
        website: form.website,
      });
      setSubmitted(true);
    } catch (err) {
      setSubmitError(err.message || 'Could not submit your enquiry. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (state.loading) {
    return (
      <div className="min-h-dvh bg-[#f4f7fc] grid place-items-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (state.error || !state.institute) {
    return (
      <div className="min-h-dvh bg-[#f4f7fc] flex flex-col items-center justify-center p-4 text-center">
        <div className="max-w-sm w-full bg-white rounded-3xl p-7 ring-1 ring-neutral-200/80 shadow-sm">
          <LogoMark className="h-11 w-11 mx-auto" />
          <h1 className="mt-4 text-xl font-bold text-neutral-900">Form not found</h1>
          <p className="mt-2 text-sm text-neutral-500">{state.error || 'This admission link is invalid or currently closed.'}</p>
          <a href="/" className="mt-5 inline-flex h-11 items-center justify-center rounded-xl bg-[#005a9c] px-5 text-sm font-semibold text-white">
            Go to EduBuddy
          </a>
        </div>
      </div>
    );
  }

  const inst = state.institute;
  const fullAddress = [inst.address, inst.city, inst.state && `${inst.state} ${inst.pincode}`].filter(Boolean).join(', ');
  const instDigits = String(inst.phone || '').replace(/\D/g, '').slice(-10);
  const waHref = instDigits.length === 10
    ? `https://wa.me/91${instDigits}?text=${encodeURIComponent(`Hi ${inst.name}, I just submitted an admission enquiry for ${form.name.trim() || 'my child'}${form.className ? ` (${form.className})` : ''}.`)}`
    : '';

  return (
    <div className="min-h-dvh bg-gradient-to-b from-[#eef4ff] via-[#f6f8fc] to-[#f4f7fc] py-6 sm:py-10 px-4">
      <main className="mx-auto max-w-lg space-y-4">
        {/* Institute Header Card */}
        <section className="overflow-hidden rounded-3xl bg-white ring-1 ring-neutral-200/80 shadow-sm">
          <div className="bg-gradient-to-br from-[#0b1b36] to-[#1b365d] px-6 py-6 text-white">
            <div className="flex items-center gap-4">
              {inst.logo ? (
                <img src={inst.logo} alt={inst.name} className="h-14 w-14 shrink-0 rounded-2xl bg-white object-contain p-1" />
              ) : (
                <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/15 text-xl font-black text-white">
                  {inst.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-100">
                  <Sparkles className="h-3 w-3" /> Admissions Open
                </span>
                <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight truncate">{inst.name}</h1>
                {inst.tagline && <p className="text-xs sm:text-sm text-blue-100/85 truncate">{inst.tagline}</p>}
              </div>
            </div>
            {(fullAddress || inst.phone) && (
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-white/15 pt-3 text-xs text-blue-100/90">
                {fullAddress && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0" /> {fullAddress}
                  </span>
                )}
                {inst.phone && (
                  <a href={`tel:${inst.phone}`} className="inline-flex items-center gap-1.5 hover:text-white underline-offset-2 hover:underline">
                    <Phone className="h-3.5 w-3.5 shrink-0" /> {inst.phone}
                  </a>
                )}
              </div>
            )}
          </div>

          {submitted ? (
            <div className="p-6 sm:p-8 text-center">
              <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-[#17653a]">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h2 className="mt-4 text-xl font-bold text-neutral-900">Enquiry sent!</h2>
              <p className="mt-1.5 text-sm text-neutral-600">
                Thank you, <strong>{form.name.trim()}</strong>. <strong>{inst.name}</strong> has received your details and will contact you on <strong>+91 {form.phone.replace(/\D/g, '').slice(-10)}</strong>.
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                {waHref && (
                  <a href={waHref} target="_blank" rel="noopener noreferrer" className="h-11 rounded-xl bg-[#25d366] hover:brightness-95 text-white text-sm font-semibold inline-flex items-center justify-center gap-2">
                    <MessageCircle className="h-4 h-4" /> Message {inst.name} on WhatsApp
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setForm({ name: '', phone: '', className: state.classes.length === 1 ? state.classes[0].name : '', batch: '', note: '', website: '' });
                  }}
                  className="h-10 rounded-xl ring-1 ring-neutral-200 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Submit another enquiry
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4" noValidate>
              <div>
                <h2 className="text-base font-bold text-neutral-900">Admission & Batch Enquiry</h2>
                <p className="text-xs text-neutral-500">Fill your details below to book a demo class or get fee details.</p>
              </div>

              {/* Honeypot */}
              <input type="text" name="website" value={form.website} onChange={set('website')} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-neutral-700">Student name *</span>
                <input
                  className={field}
                  value={form.name}
                  onChange={set('name')}
                  placeholder="e.g. Aarav Sharma"
                  autoComplete="name"
                  required
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-neutral-700">Mobile / WhatsApp number *</span>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-neutral-400">+91</span>
                  <input
                    className={`${field} pl-12`}
                    type="tel"
                    inputMode="tel"
                    value={form.phone}
                    onChange={set('phone')}
                    placeholder="98765 43210"
                    autoComplete="tel-national"
                    required
                  />
                </div>
              </label>

              {state.classes.length > 0 ? (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-neutral-700">Class / Course</span>
                  <select
                    className={field}
                    value={form.className}
                    onChange={(e) => {
                      setSubmitError('');
                      setForm((f) => ({ ...f, className: e.target.value, batch: '' }));
                    }}
                  >
                    <option value="">Select class</option>
                    {state.classes.map((c) => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-neutral-700">Class / Course</span>
                  <input
                    className={field}
                    value={form.className}
                    onChange={set('className')}
                    placeholder="e.g. Class 10"
                  />
                </label>
              )}

              {batches.length > 0 && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-neutral-700">Preferred batch (optional)</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {batches.map((b) => {
                      const label = [
                        b.section ? `Batch ${b.section}` : 'General',
                        b.subject,
                        b.start ? formatTime12(b.start) : '',
                      ].filter(Boolean).join(' · ');
                      const on = form.batch === label;
                      return (
                        <button
                          key={b.section || label}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, batch: on ? '' : label }))}
                          className={`rounded-xl p-2.5 text-left ring-1 transition ${on ? 'bg-[#eef6fc] ring-[#005a9c] text-[#005a9c]' : 'bg-white ring-neutral-200 text-neutral-700 hover:bg-neutral-50'}`}
                        >
                          <span className="flex items-center gap-1.5 text-xs font-semibold">
                            <GraduationCap className="h-3.5 w-3.5 shrink-0" />
                            {b.section ? `Batch ${b.section}` : 'Batch'}{b.subject ? ` · ${b.subject}` : ''}
                          </span>
                          {(b.start || b.days?.length > 0) && (
                            <span className="mt-0.5 flex items-center gap-1 text-[11px] text-neutral-500">
                              <Clock className="h-3 w-3 shrink-0" />
                              {[b.start ? formatTime12(b.start) : '', b.days?.length ? b.days.slice(0, 3).join(', ') + (b.days.length > 3 ? '…' : '') : ''].filter(Boolean).join(' · ')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-neutral-700">Message / Questions (optional)</span>
                <textarea
                  rows={2}
                  className={`${field} h-auto py-2.5`}
                  value={form.note}
                  onChange={set('note')}
                  placeholder="e.g. Want evening batch timings and fee structure"
                />
              </label>

              {submitError && (
                <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700" role="alert">
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
              >
                {submitting ? <><Spinner size="sm" /> Sending…</> : <><Send className="w-4 h-4" /> Request Call Back / Demo Class</>}
              </button>
            </form>
          )}
        </section>

        {/* Viral Powered by EduBuddy footer */}
        <footer className="text-center pt-1 pb-4">
          <a
            href={`/?ref=${encodeURIComponent(slug || '')}`}
            className="inline-flex items-center gap-2 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-medium text-neutral-600 ring-1 ring-neutral-200/80 hover:text-[#005a9c] transition"
          >
            <LogoMark className="h-4 w-4 rounded" />
            <span>Powered by <strong className="font-semibold text-neutral-900">EduBuddy</strong> · Run your coaching in one app</span>
          </a>
        </footer>
      </main>
    </div>
  );
}
