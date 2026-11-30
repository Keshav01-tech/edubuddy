// Spreads the correct answers of MCQs over A, B, C and D. The AI usually writes the correct option first.
// Shared by the app and the server (api/db.js), so it has no imports.

// Options that only make sense where they are: "All of the above" stays, and the rest move around it.
const LAST = /\b(all|none|both|any)\b.{0,12}\b(above|these|the options)\b|उपरोक्त|उपर्युक्त|इनमें से/i;
// Text that names options by letter, or relies on their order, such as "Both A and B". The whole question is left alone.
const LETTERED = /\b(both|only|either|neither)\s+\(?[A-D]\)?\b|\b[A-D]\)?\s+(and|or|nor)\s+\(?[A-D]\b|\boptions?\s*\(?[A-D]\b|\([A-D]\)|\b(first|second|third|fourth|last)\s+option\b|विकल्प\s*\(?[A-Dकखगघ]/i;

const shuffled = (list, random) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** The same sequence every time for the same text. */
export function seeded(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A new option order for each { options, answer, text }: order[newPlace] = oldPlace.
 * Every letter is used about equally, and no letter is correct three times in a row when it can be avoided.
 */
export function mixedOrders(items, random = Math.random) {
  const used = [0, 0, 0, 0];
  const placed = [];
  return items.map(({ options, answer, text = '' }) => {
    const keep = [0, 1, 2, 3];
    const valid = Array.isArray(options) && options.length === 4 && answer >= 0 && answer < 4;
    if (!valid || options.some((o) => LETTERED.test(String(o))) || LETTERED.test(String(text))) {
      if (valid) { used[answer] += 1; placed.push(answer); }
      return keep;
    }
    const free = keep.filter((i) => !LAST.test(String(options[i])));
    const order = [...keep];
    let target = answer;
    if (free.includes(answer)) {
      const [a, b] = placed.slice(-2);
      const spread = free.filter((p) => !(a === b && a === p));
      const choices = spread.length ? spread : free;
      const least = Math.min(...choices.map((p) => used[p]));
      target = shuffled(choices.filter((p) => used[p] === least), random)[0];
      order[target] = answer;
    }
    const places = free.filter((p) => p !== target || !free.includes(answer));
    const others = shuffled(free.filter((i) => i !== answer), random);
    places.forEach((p, i) => { order[p] = others[i]; });
    used[target] += 1;
    placed.push(target);
    return order;
  });
}

/** True when nearly every question has the same correct letter. */
export function isLopsided(answers) {
  if (answers.length < 3) return false;
  return [0, 1, 2, 3].some((letter) => answers.filter((a) => a === letter).length >= answers.length * 0.8);
}

/** Quiz questions { question, options, answer } with their options mixed. */
export function mixQuiz(questions, random) {
  const orders = mixedOrders(questions.map((q) => ({ ...q, text: q.question })), random);
  return questions.map((q, i) => ({ ...q, options: orders[i].map((o) => q.options[o]), answer: orders[i].indexOf(q.answer) }));
}

const same = (text) => String(text || '').replace(/\s+/g, ' ').trim();

/** Paper questions with the options of each MCQ mixed. The answer is kept as text, so only the options move. */
export function mixPaper(questions, random) {
  const mcqs = questions.filter((q) => q.type === 'mcq');
  const orders = mixedOrders(mcqs.map((q) => ({
    options: q.options,
    answer: (q.options || []).findIndex((o) => same(o) === same(q.correctAnswer)),
    text: `${q.question || ''} ${q.explanation || ''}`,
  })), random);
  return questions.map((q) => {
    const at = mcqs.indexOf(q);
    return at < 0 || q.options?.length !== 4 ? q : { ...q, options: orders[at].map((o) => q.options[o]) };
  });
}
