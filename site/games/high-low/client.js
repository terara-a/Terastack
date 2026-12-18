import {$} from '../shared.js';
import {catalog} from '../oauth-karuta/game.js';
import {createDealer, level} from './game.js';

const key = 'terastack.high-low.best';
let deal, pair, best = 0, wins = 0;
try { best = Number(localStorage.getItem(key)) || 0; } catch { /* storage disabled */ }

function show() {
  pair = deal(wins);
  $('stage').textContent = ['初級','中級','上級','超接戦'][level(wins)];
  $('left').textContent = pair.base.title;
  $('base').textContent = 'RFC ' + pair.base.number;
  $('right').textContent = pair.target.title;
  $('guess').textContent = 'RFC ????';
  $('wins').textContent = wins;
  $('best').textContent = best;
  $('choices').hidden = false;
  $('outcome').hidden = true;
}

function answer(choice) {
  if ($('choices').hidden) return;
  const correct = pair.answer === choice;
  if (correct) wins++;
  if (wins > best) {
    best = wins;
    try { localStorage.setItem(key, String(best)); } catch { /* session only */ }
  }
  $('choices').hidden = true;
  $('wins').textContent = wins;
  $('best').textContent = best;
  $('guess').textContent = 'RFC ' + pair.target.number;
  $('source').href = pair.target.url;
  $('verdict').textContent = correct ? '正解！ ' + wins + '連勝' : '終了！ 記録は ' + wins + '連勝';
  const sign = pair.answer === 'high' ? ' > ' : ' < ';
  $('gap').textContent = pair.answer.toUpperCase() + '　' + pair.target.number + sign + pair.base.number;
  $('outcome').classList.toggle('bad', !correct);
  $('outcome').hidden = false;
  $('next').textContent = correct ? '次の勝負へ →' : 'もう一度挑戦';
  $('next').onclick = () => {
    if (!correct) wins = 0;
    show();
    $('high').focus({preventScroll:true});
    $('table').scrollIntoView({block:'nearest'});
  };
  $('next').focus();
}

$('high').onclick = () => answer('high');
$('low').onclick = () => answer('low');
$('retry').onclick = () => location.reload();
try {
  const response = await fetch('../../data.json');
  if (!response.ok) throw new Error('Catalog unavailable');
  deal = createDealer(catalog((await response.json()).documents));
  show();
  $('loading').hidden = true;
  $('table').hidden = false;
} catch {
  $('loading').textContent = '出題データを用意できませんでした。OAuth RFC が2件以上必要です。';
  $('retry').hidden = false;
}
