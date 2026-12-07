import React, { useState } from 'react';
import { Check, Copy, Gift, MessageCircle, Users } from 'lucide-react';

export function ReferralCard({ referral, instituteName }) {
  const [copied, setCopied] = useState(false);

  if (!referral?.code) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://edubuddy.in';
  const shareUrl = `${origin}/?ref=${encodeURIComponent(referral.code)}`;
  const waText = encodeURIComponent(
    `Main apne coaching (${instituteName || 'institute'}) mein EduBuddy use kar raha hoon — attendance, fees receipts, test papers aur parent app sab ek jagah hai. Mere link se 14-day free trial lo (code: ${referral.code}):\n${shareUrl}`,
  );

  const copyLink = () => {
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <section className="rounded-3xl bg-gradient-to-br from-[#0b1b36] via-[#13294d] to-[#1b365d] p-5 text-white shadow-[0_8px_24px_-12px_rgba(11,27,54,0.45)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-blue-100">
            <Gift className="w-3.5 h-3.5" /> Refer & Earn
          </span>
          <h2 className="mt-2 text-base font-semibold leading-snug">Refer another coaching & get 1 month free</h2>
          <p className="mt-1 text-xs text-blue-100/80">
            Share your link with fellow institute owners. When they join, you get 1 month free.
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl bg-white/10 px-3.5 py-2.5 ring-1 ring-white/15">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wider text-blue-200">Your referral code</p>
          <p className="font-mono text-sm font-bold tracking-wide text-white truncate">{referral.code}</p>
        </div>
        <button
          type="button"
          onClick={copyLink}
          className="h-9 px-3 shrink-0 rounded-xl bg-white text-[#0b1b36] hover:bg-blue-50 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          {copied ? <><Check className="w-3.5 h-3.5 text-[#17653a]" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Copy link</>}
        </button>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-blue-100">
          <Users className="w-4 h-4 shrink-0 text-blue-200" />
          <span>
            <strong className="font-semibold text-white">{referral.referredCount || 0}</strong> referred ·{' '}
            <strong className="font-semibold text-emerald-300">{referral.freeMonthsEarned || 0}</strong> month{(referral.freeMonthsEarned || 0) === 1 ? '' : 's'} free
          </span>
        </div>
        <a
          href={`https://wa.me/?text=${waText}`}
          target="_blank"
          rel="noopener noreferrer"
          className="h-9 px-3 shrink-0 rounded-xl bg-[#25d366] hover:brightness-95 text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <MessageCircle className="w-3.5 h-3.5" /> Share
        </a>
      </div>
    </section>
  );
}
