import {$, element} from '../shared.js';
import {visitor, days, checks, judge, clock, records, ending, total} from './game.js';

import {ledger, issue, decode, verify} from './tokens.js';

const key = 'terastack.jwt-inspector.v2';
let token, checked;
let skipped = [];
let choices = [];
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? localStorage.getItem('terastack.jwt-inspector.v1'));
  const previous = Array.isArray(saved) ? saved : saved?.choices;
  if (Array.isArray(previous) && previous.length <= total && previous.every(x => typeof x === 'boolean')) {
    choices = previous;
    skipped = choices.map((_,i) => Array.isArray(saved.skipped) && saved.skipped[i] === true);
  }
} catch {
  $('save-info').textContent = '保存データを読み込めませんでした。';
}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify({choices, skipped}));
    $('warning').hidden = true;
  } catch {
    $('warning').hidden = false;
  }
}

function showSection(id) {
  for (const section of ['intro', 'desk', 'end']) $(section).hidden = section !== id;
  $('port').classList.toggle('compact', id === 'desk');
  $('port').classList.toggle('night', id === 'end');
}

function updateScore() {
  $('score').textContent = '監査 ' + audit() + ' 点';
}

function audit() {
  return records(choices).filter(r => r.correct).length - skipped.filter(Boolean).length;
}

function decodedPass() {
  const {header, payload} = decode(token);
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
    $('allow').disabled = $('deny').disabled = false;
  } catch {
    $('error').hidden = false;
  } finally {
    $('verify').disabled = $('key').disabled = false;
  }
};

async function present() {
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
  $('quote').textContent = '「' + person.line + '」';
  $('clock').textContent = clock(person.now);
  const yesterday = records(choices).slice(0, person.day * 3 - 3).slice(-3);
  const breach = yesterday.find(entry => entry.granted && !entry.allow);
  $('press').hidden = !breach;
  $('press').textContent = breach ? '灯ノ浦日報　昨日、' + breach.person.name + ' が無効な券で通過。港湾局が調査中。' : '';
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
  const correct = answer.allow === allow;
  // Rejecting an unsupported algorithm before verification is correct.
  const missedCheck = !checked && (allow || answer.field !== 'alg');
  skipped.push(missedCheck);
  choices.push(allow);
  save();
  $('actions').hidden = true;
  $('tools').hidden = true;
  $('stamp').textContent = allow ? '通行許可' : '差し戻し';
  $('stamp').classList.toggle('red', !allow);
  $('result').textContent = correct ? '正解' : '誤判定 ・ ' + (answer.allow ? '通せます' : '差し戻しが必要です');
  $('reason').textContent = answer.reason + (missedCheck ? ' 署名の確認漏れで監査 −1 点。' : '');
  updateScore();
  $('next').textContent = choices.length === total ? '灯送りの夜へ →' : person.slot === 2 ? '翌朝へ →' : '次の旅客へ →';
  $('report').hidden = false;
  $('result').focus({preventScroll:true});
  $('report').scrollIntoView({block:'nearest'});
}

function finish() {
  showSection('end');
  const [title, text] = ending(choices, skipped);
  $('ending').textContent = title;
  $('epilogue').textContent = text;
  const log = records(choices).map((item,i) => ({...item, skipped:skipped[i]}));
  const misses = log.filter(item => !item.correct || item.skipped);
  $('stats').textContent = '正解 ' + log.filter(r => r.correct).length + ' / ' + total + ' 人　未検証 ' + skipped.filter(Boolean).length + ' 件　監査 ' + audit() + ' 点';
  $('log-title').textContent = misses.length ? '監査記録を振り返る（' + misses.length + '件）' : '全員正解！　勤務記録を見る';
  $('journal').open = false;
  $('log').replaceChildren(...(misses.length ? misses : log).map(entry => {
    const {person,allow,reason} = entry;
    const item = element('li', '');
    const heading = person.day + '日目 ' + clock(person.now) + '　' + person.name;
    item.append(element('b', heading), element('div', '正しい判断は「' + (allow ? '通す' : '差し戻す') + '」。' + reason + (entry.skipped ? ' 署名未確認。' : '')));
    return item;
  }));
  $('ending').focus({preventScroll:true});
  $('end').scrollIntoView({block:'nearest'});
}

function reset() {
  choices = [];
  skipped = [];
  save();
  present();
}

if (choices.length) {
  $('resume').textContent = 'このブラウザで ' + choices.length + ' / ' + total + ' 人を審査済み';
  $('start').textContent = choices.length === total ? '結末を見る →' : '勤務を再開する →';
  $('reset').hidden = false;
}
$('start').disabled = false;
$('start').onclick = $('next').onclick = present;
$('again').onclick = $('reset').onclick = reset;
$('allow').onclick = () => decide(true);
$('deny').onclick = () => decide(false);
