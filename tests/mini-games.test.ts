import {test} from 'node:test';
import assert from 'node:assert/strict';
import {judge, shift} from '../site/games/kushinama/game.js';
import {level, createDealer} from '../site/games/high-low/game.js';
import {actors, levels, scramble, firstError, move} from '../site/games/flow/levels.js';

test('kushinama serves ten distinct tickets per shift with advanced checks at the end', () => {
  for (const value of [0, .4, .999]) {
    const tickets = shift(() => value);
    assert.equal(tickets.length, 10);
    assert.equal(new Set(tickets.map(ticket => ticket.order)).size, 10);
    for (const [i, ticket] of tickets.entries()) {
      assert.equal(Boolean(ticket.proof || ticket.items.includes('history')), i >= 6);
      assert.ok(judge(ticket).reason);
    }
  }
});

test('kushinama checks token validity, permissions and step-up in order', () => {
  const beer = {type:'アクセストークン', aud:'kushinama', minutes:1, scope:'order:alcohol', items:['beer'], mfa:true};
  const verdict = (patch:object) => {
    const {choice, status} = judge({...beer, ...patch});
    return [choice, status];
  };
  assert.deepEqual(verdict({proof:'一致'}), ['allow','200']);
  for (const patch of [{type:'IDトークン'}, {aud:'tonariya'}, {minutes:0}, {minutes:-1}, {proof:'なし'}, {proof:'別の鍵'}]) {
    assert.deepEqual(verdict({...patch, scope:'', mfa:false}), ['invalid','401']);
  }
  assert.deepEqual(verdict({items:['food','beer'], scope:'order:food', mfa:false}), ['scope','403']);
  assert.deepEqual(verdict({scope:'order:alcohol-extra'}), ['scope','403']);
  assert.deepEqual(verdict({mfa:false}), ['step','401']);
  assert.deepEqual(verdict({items:['food'], scope:'order:food', mfa:false}), ['allow','200']);
  const history = {items:['history'], scope:'history:self'};
  assert.deepEqual(verdict(history), ['allow','200']);
  assert.deepEqual(verdict({...history, other:true}), ['scope','403']);
});

test('high-low compares numeric RFCs in either direction and needs two distinct numbers', () => {
  const small = {number:'9999'}, large = {number:'10000'};
  assert.throws(() => createDealer([]));
  assert.throws(() => createDealer([small, small]));
  assert.deepEqual(createDealer([small,large], () => 0)(0), {base:small,target:large,answer:'high'});
  assert.deepEqual(createDealer([small,large], () => .9)(20), {base:large,target:small,answer:'low'});
});

test('high-low narrows the gap after 5, 10 and 20 wins and rotates the closest pairs', () => {
  assert.deepEqual([0,4,5,9,10,19,20,21].map(level), [0,0,1,1,2,2,3,3]);
  const cards = Array.from({length:32}, (_, i) => ({number:String(9980 + i)}));
  const deal = createDealer(cards, () => .33);
  const seen = new Set();
  const gaps = [[],[],[],[]] as number[][];
  for (let i = 0; i < 51; i++) {
    const {base, target, answer} = deal(i);
    const a = Number(base.number), b = Number(target.number);
    assert.equal(answer, a < b ? 'high' : 'low');
    gaps[level(i)].push(Math.abs(a-b));
    seen.add([a,b].sort().join('/'));
  }
  assert.equal(seen.size, 51);
  for (let i = 1; i <= 3; i++) assert.ok(Math.max(...gaps[i]) <= Math.min(...gaps[i-1]));
  assert.ok(gaps[3].every(gap => gap === 1));
});

test('every flow starts unsolved, has distinct steps and can be solved by moving rows', () => {
  assert.equal(levels.length, 5);
  for (const {steps} of levels) {
    const original = [...steps];
    assert.equal(new Set(steps.map(step => step[2])).size, steps.length);
    for (const [from,to] of steps) assert.ok(actors.includes(from) && actors.includes(to));
    for (const value of [0,.45,.999]) {
      const order = scramble(steps, () => value);
      assert.notEqual(firstError(steps, order), -1);
      for (let i = 0; i < steps.length; i++) {
        const from = order.indexOf(steps[i]);
        assert.ok(from >= i);
        if (from !== i) assert.equal(firstError(steps, order), i);
        move(order, from, i);
      }
      assert.equal(firstError(steps, order), -1);
      assert.deepEqual(steps, original);
    }
  }
});

test('flow moves insert at the requested position and respect list boundaries', () => {
  const order = ['A','B','C'];
  move(order, 0, 2);
  move(order, 2, 3);
  move(order, 0, -1);
  assert.deepEqual(order, ['B','C','A']);
});

// Scripted decisions also serve as an independent solution for the story.
