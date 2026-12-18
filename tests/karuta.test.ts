import mnemonics from '../catalog/karuta-mnemonics.json' with {type:'json'};
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {examples} from '../site/games/oauth-karuta/examples.js';
import {catalog, draw, gameResult, numberMatches, train} from '../site/games/oauth-karuta/game.js';
import {publicData} from '../scripts/build-pages.ts';
import aliases from '../catalog/karuta-aliases.json' with {type:'json'};
import state from '../catalog/state.json' with {type:'json'};
import reviewed from '../catalog/reviewed.json' with {type:'json'};
import candidates from '../catalog/candidates.json' with {type:'json'};

const cards = catalog(publicData(state, [], reviewed, candidates).documents);
const matches = train(cards, aliases);

test('only RFCs with OAuth in their title are drawn, in either direction, without repeats', () => {
  assert.deepEqual(catalog([
    {type:'Draft', name:'draft-oauth', title:'OAuth'},
    {type:'RFC', name:'rfc7519', title:'JSON Web Token (JWT)'},
    {type:'RFC', name:'rfc12345', title:'A new oauth spec', url:'test'}
  ]), [{number:'12345', title:'A new oauth spec', url:'test'}]);
  const round = draw(cards, () => 0.3);
  assert.equal(round.length, 10);
  assert.equal(new Set(round.map(q => q.card.number)).size, 10);
  assert.ok(round.every(q => q.askNumber));
  assert.equal(draw(cards.slice(0,1), () => 0.8)[0].askNumber, false);
});

test('RFC numbers tolerate formatting only', () => {
  for (const answer of ['7636', 'RFC7636', ' ｒｆｃ ７６３６ ']) assert.ok(numberMatches(answer, '7636'));
  for (const answer of ['7635', '76360', '7636 or 7009', '']) assert.ok(!numberMatches(answer, '7636'));
});

test('official titles, acronyms and unseen paraphrases identify only the intended RFC', () => {
  for (const card of cards) assert.ok(matches(card.title, card.number));
  for (const [answer, expected] of [
    ['OAuth 2.0 PKCE','7636'], ['認可コードの横取りを防ぐ仕組み','7636'],
    ['トークンの失効処理','7009'], ['トークンの有効性を確認する','7662'],
    ['動的なクライアント登録の管理','7592'], ['Dynamic Client Registration','7591'],
    ['OAuth 2.0 token introspection JWT response','9701'], ['認可サーバのメタデータ','8414'],
    ['トークンを交換する','8693'], ['OAuth 2.0 の認可フレームワーク','6749']
  ]) {
    assert.deepEqual(cards.filter(c => matches(answer, c.number)).map(c => c.number), [expected], answer);
  }
});

test('generic and unrelated answers earn no points', () => {
  for (const answer of ['OAuth', 'OAuth 2.0', 'JWT', 'Token', '認可コードフロー', 'トークンの有効期限', '天気予報', '']) {
    assert.ok(!cards.some(c => matches(answer, c.number)), answer);
  }
});

test('X intent shares only the current score and public game URL', () => {
  for (const [result, path, expected] of [
    [gameResult(8, 10, 4, false), 'result/8/', 'OAuth RFC かるた\n8 / 10 問正解\n正答率 80%　最長連続正解 4 問'],
    [gameResult(2, 3, 1, true), '', 'OAuth RFC かるた（復習）\n2 / 3 問正解\n正答率 67%　最長連続正解 1 問']
  ] as const) {
    const intent = new URL(result.shareUrl);
    assert.equal(intent.origin + intent.pathname, 'https://x.com/intent/tweet');
    assert.deepEqual(Object.fromEntries(intent.searchParams), {
      text: expected + '\n#Terastack',
      url: 'https://terara-a.github.io/Terastack/games/oauth-karuta/' + path
    });
  }
});

test('published generated aliases identify only their intended active RFC', () => {
  for (const card of cards) {
    if (Object.hasOwn(examples, card.number)) continue;
    for (const phrase of aliases[card.number] ?? []) {
      assert.deepEqual(cards.filter(c => matches(phrase, c.number)).map(c => c.number), [card.number], phrase);
    }
  }
});

test('reviewed mnemonics group a leading 10 or 100 into a single sound', () => {
  assert.ok(Object.keys(mnemonics).length >= 32);
  for (const [number, [reading, lead, rest]] of Object.entries(mnemonics)) {
    assert.match(number, /^(?:\d{4}|10\d{3})$/);
    const sounds = reading.split('・');
    const prefix = sounds[0] === 'ひゃく' ? '100' : number.length === 5 ? '10' : number[0];
    assert.ok(number.startsWith(prefix) && sounds.every(Boolean));
    assert.equal(sounds.length, 1 + number.length - prefix.length);
    assert.ok(lead && rest);
  }
  assert.equal(mnemonics['10092'][0], 'ひゃく・く・に');
  assert.equal(mnemonics['7523'][1], '７号にサイン');
  assert.match(mnemonics['7628'][2], /SASLでアクセストークン/);
  assert.match(mnemonics['8707'][2], /リソースインジケーター/);
});
