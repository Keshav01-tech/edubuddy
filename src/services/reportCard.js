/**
 * Generates shareable 1080x1350 PNG Monthly Progress Report Cards and Achievement Certificates
 * with the coaching institute's branding and a "Powered by EduBuddy" footer.
 */

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let line = '';
  let lines = 0;
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lines += 1;
      if (lines >= maxLines) {
        ctx.fillText(`${line.slice(0, -1)}…`, x, y);
        return y + lineHeight;
      }
      ctx.fillText(line, x, y);
      y += lineHeight;
      line = words[i];
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  return y;
}

export function availableMonths(child) {
  const set = new Set();
  (child?.attendance || []).forEach((a) => a.date && set.add(a.date.slice(0, 7)));
  (child?.tests || []).forEach((t) => t.date && set.add(t.date.slice(0, 7)));
  const current = new Date().toISOString().slice(0, 7);
  set.add(current);
  return [...set].sort().reverse();
}

export function computeMonthlySummary(child, month) {
  const daysMap = new Map();
  (child?.attendance || []).forEach((e) => {
    if (!e.date) return;
    if (month && !e.date.startsWith(month)) return;
    daysMap.set(e.date, daysMap.get(e.date) === 'P' || e.mark === 'P' ? 'P' : 'A');
  });
  // Fall back to overall attendance if the chosen month has no entries yet.
  if (daysMap.size === 0 && month) {
    (child?.attendance || []).forEach((e) => {
      if (e.date) daysMap.set(e.date, daysMap.get(e.date) === 'P' || e.mark === 'P' ? 'P' : 'A');
    });
  }
  const attTotal = daysMap.size;
  const attPresent = [...daysMap.values()].filter((m) => m === 'P').length;
  const attPct = attTotal ? Math.round((attPresent / attTotal) * 100) : null;

  const monthTests = (child?.tests || []).filter((t) => !month || (t.date || '').startsWith(month));
  const tests = monthTests.length ? monthTests : (child?.tests || []).slice(0, 4);
  const testPcts = tests
    .filter((t) => t.maxMarks > 0)
    .map((t) => Math.round((t.score / t.maxMarks) * 100));
  const avgPct = testPcts.length ? Math.round(testPcts.reduce((s, n) => s + n, 0) / testPcts.length) : null;

  const attemptedQuizzes = (child?.quizzes || []).filter((q) => q.attempt?.attempts > 0);
  const bestQuiz = attemptedQuizzes.reduce((best, q) => {
    const total = q.questions?.length || 1;
    const p = Math.round(((q.attempt?.best || 0) / total) * 100);
    return p > best ? p : best;
  }, 0);

  let badge = 'Active Learner';
  if (avgPct != null && avgPct >= 85) badge = 'Star Performer';
  else if (attPct != null && attPct >= 90) badge = 'Attendance Star';
  else if (attemptedQuizzes.length >= 2 && bestQuiz >= 80) badge = 'Quiz Champion';
  else if (avgPct != null && avgPct >= 70) badge = 'Consistent Progress';

  return {
    attPresent,
    attTotal,
    attPct,
    tests: tests.slice(0, 4),
    avgPct,
    quizzesDone: attemptedQuizzes.length,
    bestQuiz: attemptedQuizzes.length ? bestQuiz : null,
    badge,
  };
}

export const CERTIFICATE_TITLES = [
  'Certificate of Excellence',
  '100% Attendance Star',
  'Quiz Champion Award',
  'Most Consistent Student',
];

export async function renderProgressCardPng({
  child,
  institute,
  monthLabel,
  summary,
  mode = 'report',
  certificateTitle = 'Certificate of Excellence',
}) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const instName = institute?.name || 'Coaching Institute';
  const logoImg = await loadImage(institute?.logo);

  if (mode === 'certificate') {
    drawCertificate(ctx, { W, H, child, instName, logoImg, monthLabel, summary, certificateTitle });
  } else {
    drawReportCard(ctx, { W, H, child, instName, logoImg, monthLabel, summary });
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const dataUrl = canvas.toDataURL('image/png');
  const safeName = (child?.name || 'student').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const fileName = `${safeName}-${mode === 'certificate' ? 'certificate' : 'progress-report'}.png`;
  return { blob, dataUrl, fileName };
}

function drawReportCard(ctx, { W, H, child, instName, logoImg, monthLabel, summary }) {
  // Soft gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#eaf1ff');
  bg.addColorStop(1, '#f7f9fc');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Main white card
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 48, 48, W - 96, H - 96, 40);
  ctx.fill();
  ctx.strokeStyle = '#dbe4f3';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Header band
  ctx.save();
  roundRect(ctx, 48, 48, W - 96, 250, [40, 40, 0, 0]);
  ctx.clip();
  const hGrad = ctx.createLinearGradient(48, 48, W - 48, 298);
  hGrad.addColorStop(0, '#0b1b36');
  hGrad.addColorStop(1, '#1b365d');
  ctx.fillStyle = hGrad;
  ctx.fillRect(48, 48, W - 96, 250);
  ctx.restore();

  let leftX = 96;
  if (logoImg) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 96, 98, 92, 92, 22);
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImg, 102, 104, 80, 80);
    ctx.restore();
    leftX = 212;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#93c5fd';
  ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
  ctx.fillText('MONTHLY PROGRESS REPORT', leftX, 128);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, -apple-system, sans-serif';
  ctx.fillText(instName.slice(0, 28), leftX, 180);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(monthLabel, leftX, 222);

  // Student block
  ctx.fillStyle = '#f4f7fc';
  roundRect(ctx, 88, 332, W - 176, 150, 26);
  ctx.fill();

  ctx.fillStyle = '#0b1b36';
  ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
  ctx.fillText((child?.name || 'Student').slice(0, 24), 120, 396);

  const sub = [child?.className, child?.batches?.length ? `Batch ${child.batches.join(', ')}` : ''].filter(Boolean).join('  ·  ');
  ctx.fillStyle = '#475569';
  ctx.font = '500 25px system-ui, -apple-system, sans-serif';
  ctx.fillText(sub || 'Enrolled Student', 120, 442);

  // Badge pill on right
  const badgeText = `★ ${summary.badge}`;
  ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
  const bw = Math.min(280, ctx.measureText(badgeText).width + 44);
  ctx.fillStyle = '#e6f5ee';
  roundRect(ctx, W - 120 - bw, 366, bw, 52, 26);
  ctx.fill();
  ctx.fillStyle = '#17653a';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, W - 120 - bw / 2, 399);

  // 3 KPI boxes
  const kpis = [
    {
      label: 'ATTENDANCE',
      value: summary.attPct != null ? `${summary.attPct}%` : '—',
      sub: summary.attTotal ? `${summary.attPresent} of ${summary.attTotal} days` : 'No classes marked',
      accent: '#17653a',
    },
    {
      label: 'AVG TEST SCORE',
      value: summary.avgPct != null ? `${summary.avgPct}%` : '—',
      sub: summary.tests.length ? `${summary.tests.length} test${summary.tests.length === 1 ? '' : 's'} graded` : 'No tests yet',
      accent: '#005a9c',
    },
    {
      label: 'PRACTICE QUIZZES',
      value: summary.bestQuiz != null ? `${summary.bestQuiz}%` : String(summary.quizzesDone),
      sub: summary.quizzesDone ? `${summary.quizzesDone} quiz${summary.quizzesDone === 1 ? '' : 'zes'} done` : 'Start first quiz',
      accent: '#1b365d',
    },
  ];

  const boxW = (W - 176 - 32) / 3;
  kpis.forEach((k, idx) => {
    const bx = 88 + idx * (boxW + 16);
    const by = 514;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, bx, by, boxW, 174, 24);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.label, bx + 24, by + 44);

    ctx.fillStyle = k.accent;
    ctx.font = 'bold 52px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.value, bx + 24, by + 110);

    ctx.fillStyle = '#475569';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.sub, bx + 24, by + 148);
  });

  // Test scores section
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0b1b36';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('Recent Test Performance', 88, 746);

  if (summary.tests.length === 0) {
    ctx.fillStyle = '#f8fafc';
    roundRect(ctx, 88, 774, W - 176, 170, 22);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.font = '500 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Test marks will appear here once graded by teachers.', W / 2, 868);
  } else {
    summary.tests.forEach((t, idx) => {
      const ry = 776 + idx * 96;
      const pct = t.maxMarks > 0 ? Math.round((t.score / t.maxMarks) * 100) : 0;
      const barColor = pct >= 75 ? '#17784a' : pct >= 50 ? '#d97706' : '#dc2626';

      ctx.fillStyle = '#f8fafc';
      roundRect(ctx, 88, ry, W - 176, 80, 18);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
      ctx.fillText((t.title || 'Test').slice(0, 30), 112, ry + 34);

      ctx.fillStyle = '#64748b';
      ctx.font = '500 19px system-ui, -apple-system, sans-serif';
      ctx.fillText([t.subject, t.date].filter(Boolean).join(' · ') || 'Assessment', 112, ry + 62);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${t.score} / ${t.maxMarks}`, W - 114, ry + 36);

      ctx.fillStyle = barColor;
      ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${pct}%`, W - 114, ry + 64);

      // Mini progress bar
      ctx.fillStyle = '#e2e8f0';
      roundRect(ctx, 560, ry + 42, 210, 12, 6);
      ctx.fill();
      ctx.fillStyle = barColor;
      roundRect(ctx, 560, ry + 42, Math.max(12, Math.round((pct / 100) * 210)), 12, 6);
      ctx.fill();
    });
  }

  // Footer
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(88, H - 154);
  ctx.lineTo(W - 88, H - 154);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Verified by ${instName}`, 88, H - 102);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#005a9c';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('Powered by EduBuddy', W - 88, H - 102);
}

function drawCertificate(ctx, { W, H, child, instName, logoImg, monthLabel, summary, certificateTitle }) {
  // Warm ivory certificate background
  ctx.fillStyle = '#fcfaf4';
  ctx.fillRect(0, 0, W, H);

  // Outer navy border & inner gold border
  ctx.strokeStyle = '#0b1b36';
  ctx.lineWidth = 18;
  ctx.strokeRect(42, 42, W - 84, H - 84);

  ctx.strokeStyle = '#c89b3c';
  ctx.lineWidth = 5;
  ctx.strokeRect(68, 68, W - 136, H - 136);

  ctx.textAlign = 'center';
  let topY = 175;
  if (logoImg) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, W / 2 - 54, 108, 108, 108, 22);
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImg, W / 2 - 48, 114, 96, 96);
    ctx.restore();
    topY = 266;
  }

  ctx.fillStyle = '#0b1b36';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(instName.toUpperCase().slice(0, 34), W / 2, topY);

  // Ribbon pill
  ctx.fillStyle = '#eef3ff';
  roundRect(ctx, W / 2 - 190, topY + 34, 380, 48, 24);
  ctx.fill();
  ctx.fillStyle = '#2457d6';
  ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
  ctx.fillText(monthLabel.toUpperCase(), W / 2, topY + 65);

  // Certificate Title
  ctx.fillStyle = '#9a6e17';
  ctx.font = 'bold 54px Georgia, serif';
  ctx.fillText(certificateTitle.slice(0, 28), W / 2, topY + 165);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('THIS CERTIFICATE IS PROUDLY PRESENTED TO', W / 2, topY + 230);

  // Student Name
  ctx.fillStyle = '#0b1b36';
  ctx.font = 'bold 64px Georgia, serif';
  ctx.fillText((child?.name || 'Student').slice(0, 24), W / 2, topY + 322);

  // Divider line under name
  ctx.strokeStyle = '#c89b3c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(220, topY + 350);
  ctx.lineTo(W - 220, topY + 350);
  ctx.stroke();

  const classSub = [child?.className, child?.batches?.length ? `Batch ${child.batches.join(', ')}` : ''].filter(Boolean).join(' · ');
  if (classSub) {
    ctx.fillStyle = '#334155';
    ctx.font = '600 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(classSub, W / 2, topY + 394);
  }

  // Achievement description
  const facts = [];
  if (summary.avgPct != null) facts.push(`${summary.avgPct}% average score in tests`);
  if (summary.attPct != null) facts.push(`${summary.attPct}% class attendance`);
  if (summary.bestQuiz != null) facts.push(`${summary.bestQuiz}% best practice quiz score`);
  const desc = facts.length
    ? `In recognition of dedication and strong performance with ${facts.join(' and ')}.`
    : 'In recognition of consistent effort, discipline, and dedication towards academic excellence.';

  ctx.fillStyle = '#334155';
  ctx.font = '400 28px system-ui, -apple-system, sans-serif';
  wrapText(ctx, desc, W / 2, topY + 465, W - 260, 42, 3);

  // Gold Seal
  const sealY = H - 290;
  ctx.fillStyle = '#c89b3c';
  ctx.beginPath();
  ctx.arc(W / 2, sealY, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fcfaf4';
  ctx.beginPath();
  ctx.arc(W / 2, sealY, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#9a6e17';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('★', W / 2, sealY + 12);

  // Signature & Date
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(140, H - 225);
  ctx.lineTo(400, H - 225);
  ctx.moveTo(W - 400, H - 225);
  ctx.lineTo(W - 140, H - 225);
  ctx.stroke();

  ctx.fillStyle = '#334155';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }), 270, H - 240);
  ctx.fillText(instName.slice(0, 22), W - 270, H - 240);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('Date Issued', 270, H - 195);
  ctx.fillText('Institute Director', W - 270, H - 195);

  // Powered by EduBuddy footer
  ctx.fillStyle = '#005a9c';
  ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
  ctx.fillText('Verified by EduBuddy · edubuddy.in', W / 2, H - 110);
}
