import {catalog, draw, gameResult, numberMatches, train} from './game.js';

const $ = id => document.getElementById(id);
let mnemonics, cards, matches, questions, history, streak, best, reviewing;

async function init() {
  try {
    const response = await fetch('../../data.json');
    if (!response.ok) throw new Error('Catalog unavailable');
    const data = await response.json();
    mnemonics = data.karutaMnemonics ?? {};
    cards = catalog(data.documents);
    if (!cards.length) throw new Error('No OAuth RFCs');
    matches = train(cards, data.karutaAliases);
    $('loading').textContent = cards.length + ' 枚からランダムに ' + Math.min(cards.length, 10) + ' 問 ・ 時間制限なし';
    $('start').disabled = false;
  } catch {
    $('loading').textContent = '出題データを読み込めませんでした。ページを再読み込みしてください。';
  }
}

function start(review) {
  reviewing = review;
  questions = review ? history.filter(h => !h.correct).map(h => h.question) : draw(cards);
  history = [];
  streak = best = 0;
  $('intro').hidden = $('result').hidden = true;
  $('round').hidden = false;
  $('bar').max = questions.length;
  show();
}

function update() {
  $('bar').value = history.length;
  $('score').textContent = '正解 ' + history.filter(h => h.correct).length;
  $('streak').textContent = '連続正解 ' + streak;
}

function show() {
  const {card, askNumber} = questions[history.length];
  update();
  $('count').textContent = (reviewing ? '復習 ' : '第 ') + (history.length + 1) + ' / ' + questions.length + ' 問';
  $('card').className = 'card';
  $('title').textContent = '';
  document.querySelector('.back').inert = true;
  document.querySelector('.back').setAttribute('aria-hidden', 'true');
  document.querySelector('.front').inert = false;
  $('kind').textContent = askNumber ? 'TITLE' : 'NUMBER';
  $('prompt').textContent = askNumber ? card.title : 'RFC ' + card.number;
  $('prompt').lang = 'en';
  $('feedback').hidden = true;
  $('form').hidden = false;
  $('label').textContent = askNumber ? 'RFC 番号は？' : 'この RFC のタイトルは？';
  $('answer').value = '';
  $('answer').inputMode = askNumber ? 'numeric' : 'text';
  $('answer').placeholder = askNumber ? '数字を入力' : '英語・略称・日本語で入力';
  $('answer').focus();
}

function submit(answer) {
  const question = questions[history.length];
  const {card, askNumber} = question;
  const correct = !!answer && (askNumber ? numberMatches : matches)(answer, card.number);
  history.push({question, correct, answer});
  streak = correct ? streak + 1 : 0;
  best = Math.max(best, streak);
  update();
  $('form').hidden = true;
  $('feedback').hidden = false;
  $('verdict').textContent = correct ? '✓ 正解！' : answer ? '不正解' : 'パス';
  $('number').textContent = 'RFC ' + card.number;
  $('title').textContent = card.title;
  $('source').href = card.url;
  $('given').textContent = answer ? 'あなたの回答　' + answer : 'この札はあとで復習できます。';
  $('next').textContent = history.length === questions.length ? '結果を見る →' : '次の札へ →';
  document.querySelector('.front').inert = true;
  document.querySelector('.back').inert = false;
  document.querySelector('.back').setAttribute('aria-hidden', 'false');
  $('card').classList.add('flipped', correct ? 'hit' : 'miss');
  $('next').focus();
}

function appendMnemonic(row, number) {
  if (!mnemonics[number]) return;
  const [reading, lead, rest] = mnemonics[number];
  const hint = document.createElement('div');
  hint.className = 'mnemonic';
  const phrase = document.createElement('strong');
  phrase.textContent = lead;
  const pairs = document.createElement('div');
  pairs.className = 'reading';
  const sounds = reading.split('・');
  // Group leading digits such as 10 or 100 under the first sound.
  const first = number.length - sounds.length + 1;
  const groups = [number.slice(0, first), ...number.slice(first)];
  sounds.forEach((sound, i) => {
    const pair = document.createElement('span');
    const digit = document.createElement('b');
    digit.textContent = groups[i];
    pair.append(sound, digit);
    pairs.append(pair);
  });
  hint.append(phrase, rest, pairs);
  row.append(hint);
}

function finish() {
  $('round').hidden = true;
  $('result').hidden = false;
  const missed = history.filter(h => !h.correct);
  const total = history.length;
  const score = total - missed.length;
  $('summary').textContent = reviewing ? '復習の結果' : 'ゲーム結果';
  const result = gameResult(score, total, best, reviewing);
  $('points').textContent = result.points;
  $('record').textContent = result.record;
  $('share').href = result.shareUrl;
  $('review').hidden = !missed.length;
  $('mistakes').textContent = missed.length ? '間違えた札・パスした札' : '全問正解！';
  $('list').replaceChildren();
  for (const {question:{card}, answer} of missed) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = card.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'RFC ' + card.number + '　' + card.title + ' ↗';
    row.append(link, document.createElement('br'), 'あなたの回答　' + (answer || 'パス'));
    appendMnemonic(row, card.number);
    $('list').append(row);
  }
  $(missed.length ? 'review' : 'again').focus();
}

$('start').onclick = $('again').onclick = () => start(false);
$('review').onclick = () => start(true);
$('form').onsubmit = event => {
  event.preventDefault();
  const answer = $('answer').value.trim();
  if (answer) submit(answer);
};
$('pass').onclick = () => submit('');
$('next').onclick = () => history.length === questions.length ? finish() : show();
init();
