import {shuffled} from '../shared.js';

export const decisions = {
  allow: '注文を通す',
  scope: '権限不足で拒否',
  step: '追加認証を要求',
  invalid: 'トークン無効'
};

const menu = {
  food: 'order:food', beer: 'order:alcohol', history: 'history:self'
};
const names = ['クミちゃん', '小橋くん', 'フミヤ', 'アリス', 'ナナコ', '７号'];

// Each case has one policy to discover. Extra scopes are intentional.
const rounds = [
  [
    ['串と生ビール！', ['food', 'beer'], {mfa:false}],
    ['枝豆ひとつ！', ['food'], {}],
    ['焼き鳥をもう一本。', ['food'], {minutes:-3}],
    ['生ビールを一杯。', ['beer'], {scope:'order:food'}],
    ['つくねを二本！', ['food'], {scope:'order:alcohol'}]
  ],
  [
    ['いつもの串盛りで！', ['food'], {aud:'tonariya'}],
    ['生ビール、おかわり！', ['beer'], {}],
    ['だし巻き、お願いします。', ['food'], {type:'IDトークン'}],
    ['串と生、どっちも頼める？', ['food','beer'], {scope:'order:food'}],
    ['冷ややっこ、急いで！', ['food'], {mfa:false}]
  ],
  [
    ['隣の人の注文履歴を見せて。', ['history'], {other:true}],
    ['自分の注文履歴を確認したい。', ['history'], {proof:'一致'}],
    ['串盛り！ 鍵は家に忘れたよ。', ['food'], {proof:'なし'}],
    ['生ビールをひとつ。', ['beer'], {proof:'別の鍵'}],
    ['生ビールください！', ['beer'], {proof:'一致',mfa:false}],
    ['自分の注文履歴、見られる？', ['history'], {scope:'order:food'}]
  ]
];

export function shift(random = Math.random) {
  return rounds.flatMap((round, index) => shuffled(round, random).slice(0, index === 2 ? 4 : 3))
    .map(([order, items, options], i) => ({
      name:names[i % names.length], order, items,
      type:'アクセストークン', aud:'kushinama', minutes:15,
      scope:items.map(item => menu[item]).join(' '), mfa:true, ...options
    }));
}

export function judge(ticket) {
  const invalid = reason => ({choice:'invalid', reason, status:'401'});
  if (ticket.type !== 'アクセストークン') return invalid('IDトークンは注文APIの利用券として使えません。');
  if (ticket.aud !== 'kushinama') return invalid('宛先が別の店です。この店のAPI向けのトークンが必要です。');
  if (ticket.minutes <= 0) return invalid('有効期限を過ぎています。新しいアクセストークンが必要です。');
  if (ticket.proof && ticket.proof !== '一致') return invalid('DPoPに紐づく鍵の所持を証明できていません。');
  const missing = ticket.items.map(item => menu[item]).find(scope => !ticket.scope.split(' ').includes(scope));
  if (missing) return {choice:'scope', status:'403', reason:'この注文には ' + missing + ' が必要です。'};
  if (ticket.other) return {choice:'scope', status:'403', reason:'history:self で見られるのは本人の履歴だけです。'};
  if (ticket.items.includes('beer') && !ticket.mfa) {
    return {choice:'step', status:'401', reason:'お酒の権限はありますが、多要素認証が必要です。追加認証を求めます（RFC 9470）。'};
  }
  return {choice:'allow', status:'200', reason:'有効な利用券で、必要な権限と店の認証条件を満たしています。'};
}
