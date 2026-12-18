import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generate, suggestions} from '../scripts/karuta-aliases.ts';
import {train} from '../site/games/oauth-karuta/game.js';

const rotation = {number:'12345', title:'OAuth 2.0 Refresh Token Rotation'};
const other = {number:'12346', title:'OAuth 2.0 Device Registration (DReg)'};
const abstract = 'Refresh Token Rotation (RTR) also mentions JSON Web Tokens (JWT) and unrelated things (ABC).';

test('only missing RFCs are fetched, with no changes on a second run', async () => {
  const cards = [{number:'7636', title:'Proof Key for Code Exchange by OAuth Public Clients'}, rotation, other];
  const calls: string[] = [];
  const get = async (number: string) => { calls.push(number); return abstract; };
  const {result, pending} = await generate(cards, {}, get);
  assert.deepEqual(pending, []);
  assert.deepEqual(result, {
    12345: ['RTR', 'Refresh Token Rotation', 'リフレッシュトークンローテーション'],
    12346: ['DReg', 'Device Registration', 'デバイス登録']
  });
  const matches = train(cards, result);
  for (const [id, names] of Object.entries(result)) {
    for (const name of names) assert.deepEqual(cards.filter(c => matches(name, c.number)).map(c => c.number), [id]);
  }
  assert.ok(matches('PKCE', '7636'));
  assert.deepEqual(await generate(cards, result, get), {result, pending:[]});
  assert.deepEqual(calls, ['12345', '12346']);
});

test('avoid conflicting aliases and invented acronyms, keep the English short name', async () => {
  const {result} = await generate([rotation, {...other, title:'OAuth 2.0 Device Registration (PKCE)'}], {}, async () => '');
  assert.deepEqual(result['12345'], ['Refresh Token Rotation', 'リフレッシュトークンローテーション']);
  assert.deepEqual(result['12346'], ['Device Registration', 'デバイス登録']);
  assert.ok(suggestions('Proof Key for Code Exchange by OAuth Public Clients',
    'the use of Proof Key for Code Exchange (PKCE, pronounced "pixy").').includes('PKCE'));
});

test('failures stay pending without losing other results, and can be retried', async () => {
  const unknown = {number:'12347', title:'OAuth 2.0 XYZ'};
  const {result, pending} = await generate([rotation, other, unknown], {}, async id => {
    if (id === rotation.number) throw new Error('timeout');
    return '';
  });
  assert.deepEqual(pending, ['12345','12347']);
  assert.deepEqual(Object.keys(result), ['12346']);
  const retry = await generate([rotation], result, async () => abstract);
  assert.deepEqual(retry.pending, []);
  assert.deepEqual(retry.result['12346'], result['12346']);
  assert.ok(retry.result['12345'].includes('RTR'));
});

test('translate scope and chaining as phrases while preserving technical abbreviations', () => {
  assert.ok(suggestions('OAuth Identity and Authorization Chaining Across Domains', '')
    .includes('ドメイン間のアイデンティティと認可の連鎖'));
  assert.ok(suggestions('OAuth Token Exchange Across Domains', '').includes('ドメイン間のトークン交換'));
  assert.ok(suggestions('OAuth JWT Validation', '').includes('JWT検証'));
  assert.ok(suggestions('Updates to OAuth JWT Client Authentication', '').includes('JWTクライアント認証の更新'));
});

test('partial translations with unknown English words stay pending', async () => {
  const {result, pending} = await generate([{number:'12345', title:'OAuth Token Flibbertigibbet'}], {}, async () => '');
  assert.deepEqual(pending, ['12345']);
  assert.deepEqual(result, {});
});
