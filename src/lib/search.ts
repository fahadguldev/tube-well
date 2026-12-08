/** Lowercase, drop accents / Urdu vowel marks, and unify look-alike Arabic/Urdu letters. */
export function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ھة]/g, 'ہ')
    .replace(/ه/g, 'ہ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** 0 = no match. Higher = better: whole name > starts with > a word starts with > every typed word found > anywhere. */
export function matchScore(c: { name: string; phone: string }, query: string): number {
  const q = norm(query);
  if (!q) return 1;
  const name = norm(c.name);
  const words = name.split(' ');
  const parts = q.split(' ');
  let score = 0;
  if (name === q) score = 100;
  else if (name.startsWith(q)) score = 80;
  else if (words.some((w) => w.startsWith(q))) score = 60;
  else if (parts.every((p) => words.some((w) => w.startsWith(p)))) score = 50;
  else if (name.includes(q)) score = 30;
  else if (parts.every((p) => name.includes(p))) score = 20;
  const digits = query.replace(/\D/g, '');
  if (!score && digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)) score = 40;
  return score;
}
