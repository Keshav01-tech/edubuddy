// Proxy from the Vercel/Node app to the Python exam-intel worker (hybrid architecture).
// The heavy work (ingestion, embeddings, stats, prediction, paper assembly) runs on the
// worker; this route just authenticates the staff user and forwards the request.
//
// POST /api/exam-intel { action, ...payload } with the app's Bearer token.
//   status                          → { configured, demo }
//   run { currentYear, board, academicClass, subject, syllabusConcepts?, sampleConcepts? }
//                                    → { configured, demo?, coverage, predictions, papers, disclaimer }
//
// Env: EXAM_INTEL_URL (e.g. https://exam-intel.up.railway.app), EXAM_INTEL_TOKEN (shared secret).
// When EXAM_INTEL_URL is not set, `run` returns a clearly-labelled DEMO result so the screen
// is usable before the worker is deployed. Admin + teacher only.
import { getDb } from './_lib/db.js';
import { sessionOf } from './db.js';

export const config = { maxDuration: 60 };

const workerUrl = () => (process.env.EXAM_INTEL_URL || '').replace(/\/+$/, '');
const workerToken = () => process.env.EXAM_INTEL_TOKEN || '';

async function callWorker(path, body) {
  const url = workerUrl();
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(workerToken() ? { Authorization: `Bearer ${workerToken()}` } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || data.error || `The exam-intel worker failed (${res.status}).`);
  return data;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  let db;
  try { db = await getDb(); }
  catch { res.status(503).json({ error: 'The database is not configured on this server.' }); return; }

  let session;
  try { session = await sessionOf(req, db); }
  catch (err) { res.status(err.status || 401).json({ error: err.message || 'Please sign in again.' }); return; }
  if (!(session.role === 'admin' || session.role === 'teacher')) {
    res.status(403).json({ error: 'Only teachers and institute admins can use exam intelligence.' });
    return;
  }

  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const action = body.action;
  const configured = Boolean(workerUrl());

  try {
    if (action === 'status') {
      res.status(200).json({ configured, demo: !configured });
      return;
    }
    if (action === 'run') {
      if (!configured) { res.status(200).json({ ...DEMO, configured: false, demo: true }); return; }
      const payload = {
        current_year: Number(body.currentYear) || new Date().getFullYear() + 1,
        board: body.board || 'CBSE',
        academic_class: body.academicClass || '10',
        subject: body.subject || 'Mathematics',
        syllabus_concepts: body.syllabusConcepts ?? null,
        sample_concepts: body.sampleConcepts ?? [],
      };
      const data = await callWorker('/run', payload);
      res.status(200).json({ ...data, configured: true, demo: false });
      return;
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (err) {
    res.status(502).json({ error: err.message || 'The exam-intel worker could not be reached.' });
  }
}

// ── Compact demo result (shape matches the worker's /run) ───────────────────
const q = (text, marks, concept, qtype, options = []) => ({ text, marks, concept, qtype, options, source_year: 2024 });
const DEMO = {
  run_id: 'demo',
  coverage: { years_present: [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026], years_missing_in_span: [], distinct_concepts: 9, total_questions: 304, unmapped_questions: 4 },
  disclaimer: 'Demo data — connect the exam-intel worker (EXAM_INTEL_URL) for live predictions from your own ingested papers. Priority scores are explainable rankings, not probabilities or guaranteed questions.',
  predictions: [
    { concept: 'Quadratic equations', chapter: 'Quadratic Equations', priority_score: 100, priority_band: 'very_high', expected_marks: '1-5', evidence: { reason: 'tested in 8 of the analysed years; strong recent presence; in the latest sample paper; usually ~1.9 marks', appeared_in_years: [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026], distinct_years: 8, avg_marks: 1.9, in_current_syllabus: true, in_latest_sample_paper: true } },
    { concept: 'Surface areas and volumes', chapter: 'Surface Areas and Volumes', priority_score: 98.6, priority_band: 'very_high', expected_marks: '1-5', evidence: { reason: 'tested in 8 years; strong recent presence; in the latest sample paper; usually ~2.0 marks', appeared_in_years: [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026], distinct_years: 8, avg_marks: 2.0, in_current_syllabus: true, in_latest_sample_paper: true } },
    { concept: 'Trigonometric ratios', chapter: 'Introduction to Trigonometry', priority_score: 96.4, priority_band: 'very_high', expected_marks: '1-5', evidence: { reason: 'tested in 8 years; strong recent presence; usually ~2.4 marks', appeared_in_years: [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026], distinct_years: 8, avg_marks: 2.4, in_current_syllabus: true, in_latest_sample_paper: true } },
    { concept: 'Circles - tangents', chapter: 'Circles', priority_score: 92.1, priority_band: 'very_high', expected_marks: '1-5', evidence: { reason: 'tested in 7 years; strong recent presence; usually ~2.1 marks', appeared_in_years: [2019, 2020, 2021, 2022, 2024, 2025, 2026], distinct_years: 7, avg_marks: 2.1, in_current_syllabus: true, in_latest_sample_paper: true } },
    { concept: 'Arithmetic progressions', chapter: 'Arithmetic Progressions', priority_score: 89.0, priority_band: 'very_high', expected_marks: '1-5', evidence: { reason: 'tested in 7 years; strong recent presence; usually ~1.9 marks', appeared_in_years: [2019, 2021, 2022, 2023, 2024, 2025, 2026], distinct_years: 7, avg_marks: 1.9, in_current_syllabus: true, in_latest_sample_paper: true } },
    { concept: 'Probability', chapter: 'Probability', priority_score: 78.3, priority_band: 'high', expected_marks: '1-4', evidence: { reason: 'tested in 6 years; usually ~1.9 marks', appeared_in_years: [2019, 2020, 2022, 2023, 2024, 2026], distinct_years: 6, avg_marks: 1.9, in_current_syllabus: true, in_latest_sample_paper: false } },
    { concept: 'Statistics - mean/median/mode', chapter: 'Statistics', priority_score: 71.5, priority_band: 'high', expected_marks: '1-5', evidence: { reason: 'tested in 6 years; usually ~2.6 marks', appeared_in_years: [2019, 2020, 2021, 2023, 2024, 2025], distinct_years: 6, avg_marks: 2.6, in_current_syllabus: true, in_latest_sample_paper: false } },
    { concept: 'Heights and distances', chapter: 'Some Applications of Trigonometry', priority_score: 58.2, priority_band: 'medium', expected_marks: '2-5', evidence: { reason: 'tested in 5 years; usually ~3.1 marks', appeared_in_years: [2020, 2021, 2023, 2024, 2025], distinct_years: 5, avg_marks: 3.1, in_current_syllabus: true, in_latest_sample_paper: false } },
    { concept: 'Linear equations in two variables', chapter: 'Pair of Linear Equations', priority_score: 0, priority_band: 'low', expected_marks: '1-5', evidence: { reason: 'Excluded: not in the current syllabus.', appeared_in_years: [2019, 2020, 2021], distinct_years: 3, avg_marks: 2.5, in_current_syllabus: false, in_latest_sample_paper: false } },
  ],
  papers: [{
    set: 'A', board: 'CBSE', class: '10', subject: 'Mathematics', year_pattern: '2023-24',
    duration_minutes: 180, max_marks: 80, assembled_marks: 80,
    general_instructions: [
      'This question paper contains 38 questions. All questions are compulsory.',
      'Section A has 20 questions of 1 mark each. Section B has 5 of 2 marks. Section C has 6 of 3 marks. Section D has 4 of 5 marks. Section E has 3 case-based of 4 marks.',
      'Internal choice is provided in some questions. Use of calculators is not allowed.',
    ],
    sections: [
      { section: 'A', marks_each: 1, required: 20, shortfall: 0, questions: [
        q('MCQ on quadratic equations: The roots of x² − 5x + 6 = 0 are:', 1, 'Quadratic equations', 'mcq', ['2 and 3', '1 and 6', '−2 and −3', '0 and 5']),
        q('MCQ on surface areas and volumes: The volume of a cone of radius 7 cm and height 12 cm (approx) is:', 1, 'Surface areas and volumes', 'mcq', ['616 cm³', '264 cm³', '1232 cm³', '154 cm³']),
        q('MCQ on probability: A die is thrown once. The probability of getting a number greater than 4 is:', 1, 'Probability', 'mcq', ['1/3', '1/2', '2/3', '1/6']),
      ] },
      { section: 'B', marks_each: 2, required: 5, shortfall: 0, questions: [
        q('Find the roots of the quadratic equation 2x² − 7x + 3 = 0 by factorisation.', 2, 'Quadratic equations', 'very_short'),
        q('If sin A = 3/5, find the value of cos A and tan A.', 2, 'Trigonometric ratios', 'very_short'),
      ] },
      { section: 'C', marks_each: 3, required: 6, shortfall: 0, questions: [
        q('Find the sum of the first 20 terms of the A.P. 5, 9, 13, ...', 3, 'Arithmetic progressions', 'short'),
        q('The angle of elevation of the top of a tower from a point 30 m away is 30°. Find the height of the tower.', 3, 'Heights and distances', 'short'),
      ] },
      { section: 'D', marks_each: 5, required: 4, shortfall: 0, questions: [
        q('Prove that the tangent to a circle is perpendicular to the radius at the point of contact.', 5, 'Circles - tangents', 'long'),
        q('A solid is in the shape of a cylinder with a hemisphere on top. Find its total surface area given radius 7 cm and height 10 cm.', 5, 'Surface areas and volumes', 'long'),
      ] },
      { section: 'E', marks_each: 4, required: 3, shortfall: 0, questions: [
        q('Case study (statistics): The marks of 50 students are given in a frequency table. (i) Find the modal class. (ii) Find the mean. (iii) Find the median class.', 4, 'Statistics - mean/median/mode', 'case_study'),
      ] },
    ],
  }],
};
