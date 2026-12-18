import {$, element} from '../shared.js';
import {visitor, days, checks, judge, clock, records, ending, total} from './game.js';

const key = 'terastack.jwt-inspector.v1';
let choices = [];
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (Array.isArray(saved) && saved.length <= total && saved.every(x => typeof x === 'boolean')) choices = saved;
} catch {
  $('save-info').textContent = '保存データを読み込めませんでした。';
}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(choices));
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
  $('score').textContent = '正解 ' + records(choices).filter(r => r.correct).length + ' 人';
}

function present() {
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
  $('rows').replaceChildren(...checks(person).map(({key, name, value, rule}) => {
    const row = element('tr', '');
    row.id = 'check-' + key;
    const label = element('th', name);
    label.scope = 'row';
    if (key !== 'signature') label.append(element('code', key));
    row.append(label, element('td',value), element('td',rule));
    return row;
  }));
  $('raw').open = false;
  $('json').textContent = JSON.stringify({header:person.header, payload:person.payload}, null, 2);
  $('actions').hidden = false;
  $('report').hidden = true;
  $('shift').focus({preventScroll:true});
  $('shift').scrollIntoView({block:'start',behavior:'instant'});
}

function decide(allow) {
  if ($('actions').hidden || choices.length >= total) return;
  const person = visitor(choices);
  const answer = judge(person);
  const correct = answer.allow === allow;
  choices.push(allow);
  save();
  $('actions').hidden = true;
  $('raw').open = false;
  if (answer.field) $('check-' + answer.field).className = 'flagged';
  $('stamp').textContent = allow ? '通行許可' : '差し戻し';
  $('stamp').classList.toggle('red', !allow);
  $('result').textContent = correct ? '正解' : '誤判定 ・ ' + (answer.allow ? '通せます' : '差し戻しが必要です');
  $('reason').textContent = answer.reason;
  updateScore();
  $('next').textContent = choices.length === total ? '灯送りの夜へ →' : person.slot === 2 ? '翌朝へ →' : '次の旅客へ →';
  $('report').hidden = false;
  $('result').focus({preventScroll:true});
  $('report').scrollIntoView({block:'nearest'});
}

function finish() {
  showSection('end');
  const [title, text] = ending(choices);
  $('ending').textContent = title;
  $('epilogue').textContent = text;
  const log = records(choices);
  const misses = log.filter(item => !item.correct);
  $('stats').textContent = '正解 ' + (total - misses.length) + ' / ' + total + ' 人';
  $('log-title').textContent = misses.length ? '誤判定を振り返る（' + misses.length + '件）' : '全員正解！　勤務記録を見る';
  $('journal').open = false;
  $('log').replaceChildren(...(misses.length ? misses : log).map(({person,allow,reason}) => {
    const item = element('li', '');
    const heading = person.day + '日目 ' + clock(person.now) + '　' + person.name;
    item.append(element('b', heading), element('div', '正しい判断は「' + (allow ? '通す' : '差し戻す') + '」。' + reason));
    return item;
  }));
  $('ending').focus({preventScroll:true});
  $('end').scrollIntoView({block:'nearest'});
}

function reset() {
  choices = [];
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
