import React, { useState } from 'react';
import { Check, Copy, Gift, MessageCircle } from 'lucide-react';

/** Refer & Earn, kept small: the owner's code, share buttons and the free months earned. */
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

  const invited = referral.referredCount || (referral.referred || []).length || 0;
  const earned = referral.freeMonthsEarned || 0;
  const onTrial = Math.max(0, invited - earned);

  return (
    <section className="relative overflow-hidden rounded-3xl bg-[linear-gradient(135deg,#fff7ec_0%,#fff_55%)] ring-1 ring-amber-200/60 p-4">
      <div className="flex items-center gap-3">
        <span className="h-9 w-9 shrink-0 rounded-xl grid place-items-center bg-amber-100 text-amber-700 rotate-[-6deg]"><Gift className="w-[18px] h-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold leading-tight text-neutral-900">Refer &amp; Earn</p>
          <p className="text-[12px] text-neutral-500 truncate">1 month free for every coaching that joins</p>
        </div>
        <p className="shrink-0 text-right leading-tight" title={`${invited} invited${onTrial ? `, ${onTrial} still on trial` : ''}`}>
          <b className="block text-[1.2rem] font-semibold text-emerald-700 tabular-nums">{earned}</b>
          <span className="text-[11px] text-neutral-500">month{earned === 1 ? '' : 's'} free</span>
        </p>
      </div>

      <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-white ring-1 ring-neutral-200 pl-3 pr-1 py-1">
        <p className="min-w-0 flex-1 font-mono text-[13.5px] font-bold tracking-wide text-neutral-900 truncate">{referral.code}</p>
        <button type="button" onClick={copyLink} aria-label="Copy referral link"
          className="h-8 px-2.5 shrink-0 rounded-lg text-neutral-700 hover:bg-neutral-100 text-[12px] font-semibold inline-flex items-center gap-1">
          {copied ? <><Check className="w-3.5 h-3.5 text-emerald-600" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Copy</>}
        </button>
        <a href={`https://wa.me/?text=${waText}`} target="_blank" rel="noopener noreferrer"
          className="h-8 px-2.5 shrink-0 rounded-lg bg-[#25d366] hover:brightness-95 text-white text-[12px] font-semibold inline-flex items-center gap-1">
          <MessageCircle className="w-3.5 h-3.5" /> Share
        </a>
      </div>

      <p className="mt-2 text-[11.5px] text-neutral-500">
        {invited ? `${invited} invited · ${earned} joined${onTrial ? ` · ${onTrial} on trial` : ''}` : 'Share your link with a coaching owner you know.'}
      </p>
    </section>
  );
}
