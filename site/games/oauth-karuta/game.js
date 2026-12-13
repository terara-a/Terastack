import {examples} from './examples.js';

export function catalog(documents) {
  return documents.filter(d => d.type === 'RFC' && /^rfc\d+$/.test(d.name) && /oauth/i.test(d.title))
    .map(d => ({number:d.name.slice(3), title:d.title, url:d.url}));
}

export function draw(cards, random = Math.random) {
  const pool = cards.slice();
  const questions = [];
  while (pool.length && questions.length < 10) {
    const [card] = pool.splice(Math.floor(random() * pool.length), 1);
    questions.push({card, askNumber:random() < 0.5});
  }
  return questions;
}

export const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function numberMatches(answer, number) {
  return answer.normalize('NFKC').trim().replace(/^rfc\s*/i, '') === number;
}

// A supervised bag-of-subwords encoder. Learn one embedding per character
// n-gram from bilingual examples, with one semantic axis per catalog entry.
function features(text) {
  const s = '^' + normalize(text) + '$';
  const grams = new Set();
  for (let n = 2; n <= 4; n++) {
    for (let i = 0; i <= s.length - n; i++) grams.add(s.slice(i, i+n));
  }
  return [...grams];
}

export function train(cards, aliases = {}) {
  const weights = new Map();
  const exact = new Map();
  const samples = [];
  const vector = () => new Float32Array(cards.length);
  const encode = grams => {
    const result = vector();
    for (const gram of grams) {
      const w = weights.get(gram);
      if (w) for (let i = 0; i < w.length; i++) result[i] += w[i];
    }
    return result.map(x => x / Math.sqrt(grams.length));
  };

  cards.forEach(({number, title}, index) => {
    for (const phrase of [title, ...(examples[number] ?? aliases[number] ?? [])]) {
      exact.set(normalize(phrase), number);
      const grams = features(phrase);
      for (const g of grams) if (!weights.has(g)) weights.set(g, vector());
      samples.push({index, grams});
    }
  });

  // Generic or related concepts should map near the origin.
  for (const phrase of ['認可コード', '認可コードフロー', 'トークンの有効期限', 'アクセストークン', 'OAuth 2.0', '認可リクエスト', 'JSON Web Token', 'Token']) {
    const grams = features(phrase);
    for (const g of grams) if (!weights.has(g)) weights.set(g, vector());
    samples.push({index:-1, grams});
  }

  // Minimize squared distance to the RFC's unit vector by gradient descent.
  for (let epoch = 0; epoch < 12; epoch++) {
    for (const {index, grams} of samples) {
      const error = encode(grams);
      if (index >= 0) error[index] -= 1;
      const rate = 0.5 / Math.sqrt(grams.length);
      for (const gram of grams) {
        const w = weights.get(gram);
        for (let i = 0; i < w.length; i++) w[i] -= rate * error[i];
      }
    }
  }

  return (answer, number) => {
    const raw = normalize(answer);
    if (exact.has(raw)) return exact.get(raw) === number;
    const key = raw.replace(/^oauth(20|2)?の?/, '');
    if (exact.has(key)) return exact.get(key) === number;
    if (key.length < 4 || /^(oauth(20)?|jwt|認可コード|トークン|アクセストークン|認可リクエスト|クライアント認証)$/.test(key)) return false;
    const embedding = encode(features(key));
    const target = cards.findIndex(card => card.number === number);
    const score = embedding[target];
    const runnerUp = Math.max(0, ...embedding.filter((_, i) => i !== target));
    // Reject weak evidence and ambiguous answers even when ranked first.
    return score >= 0.48 && score - runnerUp >= 0.2;
  };
}

export const karutaUrl = 'https://terara-a.github.io/Terastack/games/oauth-karuta/';

export function gameResult(score, total, best, reviewing) {
  const points = `${score} / ${total} 問正解`;
  const record = `正答率 ${Math.round(score / total * 100)}%　最長連続正解 ${best} 問`;
  const title = reviewing ? 'OAuth RFC かるた（復習）' : 'OAuth RFC かるた';
  const intent = new URL('https://x.com/intent/tweet');
  intent.searchParams.set('text', [title, points, record, '#Terastack'].join('\n'));
  intent.searchParams.set('url', !reviewing && total === 10 ? karutaUrl + 'result/' + score + '/' : karutaUrl);
  return {points, record, shareUrl: intent.href};
}
