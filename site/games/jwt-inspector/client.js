import {$, element} from '../shared.js';
import {visitor, days, checks, judge, clock, records, newspaper, ending, total} from './game.js';

import {ledger, issue, decode, verify} from './tokens.js';

import {slip, passage, restoreItem, inspectPass, boardingReceipt} from './passage.js';

let item = 'none';
// Before this change Mio presented a valid JWT and offered the slip separately.
let legacy = false;
const key = 'terastack.jwt-inspector.v3';
let token, checked;
let skipped = [];
let choices = [];
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? localStorage.getItem('terastack.jwt-inspector.v2') ?? localStorage.getItem('terastack.jwt-inspector.v1'));
  const previous = Array.isArray(saved) ? saved : saved?.choices;
  if (Array.isArray(previous) && previous.length <= total && previous.every(x => typeof x === 'boolean')) {
    choices = previous;
    legacy = choices.length >= 11 && saved.legacy !== false;
    item = restoreItem(choices.length, saved.item);
    skipped = choices.map((_,i) => Array.isArray(saved.skipped) && saved.skipped[i] === true);
  }
} catch {
  $('save-info').textContent = '保存データを読み込めませんでした。';
}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify({choices, skipped, item, legacy}));
    $('warning').hidden = true;
  } catch {
    $('warning').hidden = false;
  }
}

function showSection(id) {
  for (const section of ['intro', 'event', 'desk', 'end']) $(section).hidden = section !== id;
  $('port').classList.toggle('compact', id === 'desk');
  $('port').classList.toggle('night', id === 'end' || (id === 'event' && choices.length === total));
}

function updateScore() {
  $('score').textContent = '署名確認漏れ ' + skipped.filter(Boolean).length + ' 件';
}

function decodedPass() {
  const decoded = decode(token);
  if (!decoded) {
    $('verification').textContent = 'デコード失敗。JWT の区切りがありません。';
    return;
  }
  const {header, payload} = decoded;
  $('json').textContent = [header,payload].map(obj => JSON.stringify(obj, null, 2)).join('\n');
  $('times').textContent = 'UTC 換算　nbf ' + clock(payload.nbf) + ' ／ exp ' + clock(payload.exp);
  $('raw').open = false;
  $('decoded').hidden = false;
  $('decode').hidden = true;
}

$('decode').onclick = decodedPass;
$('key').onchange = () => {
  checked = false;
  $('verification').textContent = '未検証';
  $('verify').disabled = !$('key').value;
};

$('verify').onclick = async () => {
  $('verify').disabled = $('key').disabled = true;
  $('allow').disabled = $('deny').disabled = true;
  try {
    const result = await verify(token, $('key').value, visitor(choices).day);
    $('error').hidden = true;
    checked = result.checked;
    $('verification').textContent = result.message;
  } catch {
    $('error').hidden = false;
  } finally {
    $('verify').disabled = $('key').disabled = false;
    $('allow').disabled = $('deny').disabled = !$('error').hidden;
  }
};

$('slip').textContent = slip;
$('read-slip').onclick = () => {
  $('unreadable').textContent = '読み取り失敗。JWT の区切りがありません。この文字列だけでは用途が分かりません。';
};

function showEvent(event) {
  showSection('event');
  $('when').textContent = event.when;
  $('event-title').textContent = event.title;
  $('story').textContent = event.story;
  $('paper-slip').textContent = slip;
  $('options').replaceChildren(...event.options.map(([label,state]) => {
    const button = element('button', label);
    button.onclick = () => {
      if (state === 'used') {
        const result = inspectPass(slip, choices.length, item);
        if (!result.active || result.scope !== 'ferry:board') return;
      }
      item = state;
      save();
      present();
    };
    return button;
  }));
  $('event-title').focus();
  $('event').scrollIntoView({block:'nearest'});
}

async function present() {
  const event = passage(choices.length, item);
  if (event) return showEvent(event);
  if (choices.length === total) return finish();
  const person = visitor(choices);
  const [title, news] = days[person.day - 1];
  showSection('desk');
  $('day').textContent = person.day + '日目';
  $('headline').textContent = title;
  $('news').textContent = news;
  $('position').textContent = '本日 ' + (person.slot + 1) + '人目 / 3人';
  updateScore();
  $('face').setAttribute('href', './crew.svg#' + person.id);
  $('name').textContent = person.name;
  const hint = item === 'kept' && person.day === 11 && person.id === 'gen'
    ? '……紙片を持ってるのか？　国境が閉じる夜、桟橋の奥に時刻表にない船が来るぞ。' : '';
  $('quote').textContent = '「' + person.line + hint + '」';
  $('bag').hidden = item !== 'held' && item !== 'kept';
  $('bag').open = false;
  $('unreadable').textContent = '';
  $('clock').textContent = clock(person.now);
  const headline = newspaper(choices, legacy);
  $('press').hidden = !headline;
  $('press').textContent = '灯ノ浦日報　' + headline;
  $('allow').disabled = $('deny').disabled = false;
  const rules = checks(person).filter(row => row.key !== 'signature');
  $('rows').replaceChildren(element('dt','署名'), element('dd','有効な鍵で一致'),
    ...rules.flatMap(row => [element('dt',row.name + ' ' + row.key), element('dd',row.rule)]));
  $('key').replaceChildren(new Option('公開鍵を選択…', ''),
    ...ledger(person.day).map(([iss,kid,status]) => new Option([iss,kid,status].join(' / '),iss + '/' + kid)));
  $('key').onchange();
  $('raw').open = true;
  $('decoded').hidden = $('report').hidden = $('error').hidden = true;
  $('actions').hidden = $('tools').hidden = true;
  $('shift').focus({preventScroll:true});
  $('shift').scrollIntoView({block:'start',behavior:'instant'});
  try {
    token = await issue(person);
    $('token').textContent = token;
    $('actions').hidden = $('tools').hidden = $('decode').hidden = false;
  } catch {
    $('error').hidden = false;
  }
}

function decide(allow) {
  if ($('actions').hidden || choices.length >= total) return;
  const person = visitor(choices);
  const answer = judge(person);
  // A non-JWT document has no signature to verify.
  const missedCheck = !person.opaque && !checked && (allow || answer.field !== 'alg');
  if (person.opaque) {
    item = allow ? 'held' : 'refused';
    $('bag').hidden = !allow;
  }
  skipped.push(missedCheck);
  choices.push(allow);
  save();
  $('actions').hidden = true;
  $('tools').hidden = true;
  $('stamp').textContent = allow ? '通行許可' : '差し戻し';
  $('stamp').classList.toggle('red', !allow);
  $('result').textContent = answer.allow ? '規則上は有効' : '規則上は無効';
  const handoff = person.opaque ? (allow ? ' ミオは紙片を窓口に残して船に乗った。' : ' ミオに紙片を返した。') : '';
  $('reason').textContent = answer.reason + handoff + (missedCheck ? ' 署名の確認が漏れています。' : '');
  updateScore();
  $('next').textContent = choices.length === total ? '国の行方を見る →' : person.slot === 2 ? '翌朝へ →' : '次の旅客へ →';
  $('report').hidden = false;
  $('result').focus({preventScroll:true});
  $('report').scrollIntoView({block:'nearest'});
}

function finish() {
  showSection('end');
  const [title, text] = ending(choices, item, legacy);
  $('terminal').hidden = item !== 'used';
  $('terminal').open = false;
  $('receipt').textContent = item === 'used' ? JSON.stringify(boardingReceipt, null, 2) : '';
  $('ending').textContent = title;
  $('epilogue').textContent = text;
  const log = records(choices, legacy);
  const aligned = log.filter(entry => entry.granted === entry.allow).length;
  $('stats').textContent = '規則に沿った判断 ' + aligned + ' / ' + total + ' 件　署名確認漏れ ' + skipped.filter(Boolean).length + ' 件';
  $('log-title').textContent = '通行記録を見る';
  $('journal').open = false;
  $('log').replaceChildren(...log.map(({person,allow,reason,granted},i) => {
    const item = element('li', '');
    const heading = person.day + '日目 ' + clock(person.now) + '　' + person.name;
    item.append(element('b', heading), element('div', granted ? '通行許可' : '差し戻し'),
      element('div', '規則上は' + (allow ? '有効' : '無効') + '。' + reason + (skipped[i] ? ' 署名未確認。' : '')));
    return item;
  }));
  $('ending').focus({preventScroll:true});
  $('end').scrollIntoView({block:'nearest'});
}

function reset() {
  legacy = false;
  item = 'none';
  choices = [];
  skipped = [];
  save();
  present();
}

if (choices.length) {
  $('resume').textContent = 'このブラウザで ' + choices.length + ' / ' + total + ' 人を審査済み';
  $('start').textContent = choices.length === total && !passage(total,item) ? '結末を見る →' : '勤務を再開する →';
  $('reset').hidden = false;
}
$('start').disabled = false;
$('start').onclick = $('next').onclick = present;
$('again').onclick = $('reset').onclick = reset;
$('allow').onclick = () => decide(true);
$('deny').onclick = () => decide(false);
