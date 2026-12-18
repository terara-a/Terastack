import {$, element} from '../shared.js';
import {decisions, shift, judge} from './game.js';

let tickets, mistakes, index, review;

function start(retry, initial = false) {
  review = retry;
  tickets = retry ? mistakes : shift();
  mistakes = [];
  index = 0;
  $('shift').hidden = false;
  $('closing').hidden = true;
  $('stamps').replaceChildren(...tickets.map(() => document.createElement('span')));
  show();
  if (!initial) {
    $('choices').firstElementChild.focus({preventScroll:true});
    $('shift').scrollIntoView({block:'start'});
  }
}

function updateScore() {
  $('score').textContent = '正解 ' + (index - mistakes.length) + ' / ' + tickets.length;
}

function show() {
  const ticket = tickets[index];
  $('clock').textContent = review ? '復習営業' : index < 3 ? '開店' : index < 6 ? '混雑中' : 'ラストオーダー';
  updateScore();
  $('guest').textContent = ticket.name;
  $('serial').textContent = '伝票 ' + (index + 1) + ' / ' + tickets.length;
  $('order').textContent = '「' + ticket.order + '」';
  const rows = [
    ['種類', ticket.type],
    ['宛先 aud', ticket.aud],
    ['有効期限', ticket.minutes > 0 ? '残り' + ticket.minutes + '分' : -ticket.minutes + '分前に失効'],
    ['権限 scope', ticket.scope],
    ['認証方法', ticket.mfa ? '多要素認証' : 'パスワードのみ']
  ];
  if (ticket.proof) rows.push(['DPoP 必須', '証明 ' + ticket.proof]);
  $('facts').replaceChildren(...rows.flatMap(([key,value]) => [element('dt',key), element('dd',value)]));
  $('choices').hidden = false;
  $('answer').hidden = true;
}

function serve(choice) {
  if ($('choices').hidden) return;
  const ticket = tickets[index];
  const result = judge(ticket);
  const correct = result.choice === choice;
  if (!correct) mistakes.push(ticket);
  $('stamps').children[index].className = correct ? 'hit' : 'miss';
  index++;
  updateScore();
  $('judgment').textContent = (correct ? '正解！' : 'おしい！') + ' ' + decisions[result.choice] + '（' + result.status + '）';
  $('explanation').textContent = result.reason;
  $('answer').classList.toggle('bad', !correct);
  $('choices').hidden = true;
  $('answer').hidden = false;
  $('next').textContent = index === tickets.length ? '営業日報を見る' : '次のお客さん →';
  $('next').focus();
}

function finish() {
  $('shift').hidden = true;
  $('closing').hidden = false;
  $('points').textContent = (tickets.length - mistakes.length) + ' / ' + tickets.length + ' 組正解';
  $('rank').textContent = !mistakes.length ? '全組正解！ お見事！' : 'お疲れさま！ 注文を振り返ろう';
  $('missed').replaceChildren(...mistakes.map(ticket => {
    const result = judge(ticket);
    const row = element('li', '');
    row.append(element('b', ticket.order + ' → ' + decisions[result.choice]), document.createElement('br'), result.reason);
    return row;
  }));
  $('review').hidden = !mistakes.length;
  $(mistakes.length ? 'review' : 'again').focus();
}

for (const [choice, label] of Object.entries(decisions)) {
  const button = element('button', label);
  button.onclick = () => serve(choice);
  $('choices').append(button);
}
$('next').onclick = () => {
  if (index === tickets.length) finish();
  else {
    show();
    $('choices').firstElementChild.focus({preventScroll:true});
    $('shift').scrollIntoView({block:'nearest'});
  }
};
$('review').onclick = () => start(true);
$('again').onclick = () => start(false);
start(false, true);
