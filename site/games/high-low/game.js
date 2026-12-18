import {shuffled} from '../shared.js';

export function level(wins) {
  if (wins >= 20) return 3;
  if (wins >= 10) return 2;
  if (wins >= 5) return 1;
  return 0;
}

// Rank unordered pairs by numeric distance so new RFCs participate automatically.
export function createDealer(cards, random = Math.random) {
  const pairs = [];
  for (const [i, a] of cards.entries()) {
    for (const b of cards.slice(i + 1)) {
      const gap = Math.abs(Number(a.number) - Number(b.number));
      if (gap > 0) pairs.push({a, b, gap});
    }
  }
  if (!pairs.length) throw new Error('Two distinct RFCs required');
  pairs.sort((x, y) => x.gap - y.gap);
  const closest = pairs.filter(pair => pair.gap === pairs[0].gap);
  const rest = pairs.slice(closest.length);
  // Reserve enough pairs for all ten advanced and five intermediate rounds.
  // For small catalogs, divide what remains into thirds instead.
  const near = rest.length < 20 ? Math.ceil(rest.length / 3) : Math.max(10, Math.ceil(rest.length * .08));
  const mid = rest.length < 20 ? Math.ceil(rest.length * 2 / 3) : Math.max(near + 5, Math.ceil(rest.length * .35));
  const pools = [rest.slice(mid), rest.slice(near, mid), rest.slice(0, near), closest];
  let stage, deck = [], last;
  return wins => {
    if (stage !== level(wins) || !deck.length) {
      stage = level(wins);
      deck = shuffled(pools[stage].length ? pools[stage] : pairs, random);
      if (deck.length > 1 && deck.at(-1) === last) deck.unshift(deck.pop());
    }
    last = deck.pop();
    const {a, b} = last;
    const [base, target] = random() < 0.5 ? [a, b] : [b, a];
    return {base, target, answer: Number(target.number) > Number(base.number) ? 'high' : 'low'};
  };
}
