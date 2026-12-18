import {$, element} from '../shared.js';
import {levels, actors, firstError, move, scramble} from './levels.js';

let level, order, attempts, moves, selected;
const cleared = new Set();
const menu = $('level');
levels.forEach(({title, grade}, index) => menu.add(new Option((index + 1) + '. ' + grade + '　' + title)));

function updateProgress() {
  $('cleared').textContent = cleared.size + ' / ' + levels.length + ' 開通';
  [...menu.options].forEach((option, index) => {
    const {grade, title} = levels[index];
    option.text = (cleared.has(index) ? '✓ ' : '') + (index + 1) + '. ' + grade + '　' + title;
  });
}

function start() {
  level = levels[menu.selectedIndex];
  order = scramble(level.steps);
  attempts = moves = 0;
  selected = null;
  $('task').textContent = level.task;
  $('spec').href = level.ref;
  $('done').hidden = true;
  $('build').hidden = false;
  $('tip').textContent = '';
  updateProgress();
  render();
}

function shift(from, to, control = 'label') {
  selected = null;
  if (from !== to) moves++;
  move(order, from, to);
  $('tip').textContent = from === to ? '' : (from + 1) + '番を' + (to + 1) + '番へ移動';
  render();
  const row = $('steps').children[to];
  const button = row.querySelector('.' + control);
  (button.disabled ? row.querySelector('.label') : button).focus({preventScroll:true});
  row.scrollIntoView({block:'nearest',behavior:'instant'});
}

function render() {
  $('steps').replaceChildren(...order.map(([, , text], i) => {
    const row = element('li', '');
    const label = element('button', text, 'label');
    label.setAttribute('aria-pressed', String(selected === i));
    label.prepend(element('span', String(i + 1).padStart(2,'0')));
    label.onclick = () => {
      if (selected !== null) return shift(selected, i);
      selected = i;
      label.setAttribute('aria-pressed', 'true');
      $('tip').textContent = (i + 1) + '番を選択中。移動先を選ぶか、同じ行で解除。';
    };
    row.append(label);
    for (const [delta, icon, name, control] of [[-1,'↑','上','up'], [1,'↓','下','down']]) {
      const button = element('button', icon, control);
      button.disabled = !order[i + delta];
      button.setAttribute('aria-label', (i + 1) + '番を' + name + 'へ移動');
      button.onclick = () => shift(i, i + delta, control);
      row.append(button);
    }
    label.draggable = true;
    label.ondragstart = e => {
      e.dataTransfer.setData('application/x-terastack-step', String(i));
      e.dataTransfer.effectAllowed = 'move';
    };
    row.ondragover = e => {
      if (e.dataTransfer.types.includes('application/x-terastack-step')) {
        e.preventDefault();
        row.classList.add('target');
      }
    };
    row.ondragleave = () => row.classList.remove('target');
    row.ondrop = e => {
      e.preventDefault();
      const data = e.dataTransfer.getData('application/x-terastack-step');
      if (/^\d+$/.test(data) && order[Number(data)]) shift(Number(data), i);
    };
    return row;
  }));
}

function diagram() {
  const used = actors.filter(actor => order.some(([from,to]) => actor === from || actor === to));
  const header = element('div', '', 'lanes');
  header.append(...used.map(actor => element('b', actor)));
  $('sequence').className = 'columns-' + used.length;
  $('sequence').replaceChildren(header);
  order.forEach(([from, to, text], i) => {
    const line = element('div', '', 'lanes');
    const a = used.indexOf(from), b = used.indexOf(to);
    const arrow = element('span', a === b ? '↻' : '', 'route ' + (a === b ? 'local' : a < b ? 'right' : 'left'));
    arrow.setAttribute('role','img');
    arrow.setAttribute('aria-label', a === b ? from + '内の処理' : from + 'から' + to + 'へ');
    arrow.classList.add('start-' + Math.min(a,b), 'end-' + Math.max(a,b));
    line.append(arrow);
    $('sequence').append(element('p', (i + 1) + '. ' + text), line);
  });
}

$('check').onclick = () => {
  attempts++;
  const wrong = firstError(level.steps, order);
  if (wrong >= 0) {
    selected = null;
    render();
    const row = $('steps').children[wrong];
    row.classList.add('wrong');
    $('tip').textContent = (wrong + 1) + '番を見直そう。次は「' + level.steps[wrong][2] + '」';
    row.scrollIntoView({block:'center'});
    return;
  }
  cleared.add(menu.selectedIndex);
  updateProgress();
  $('build').hidden = true;
  $('done').hidden = false;
  $('success').textContent = cleared.size === levels.length ? '全区間、開通！' : level.title + ' 開通！';
  $('stats').textContent = '移動 ' + moves + ' 回　完成チェック ' + attempts + ' 回';
  $('next').hidden = cleared.size === levels.length;
  $('next').textContent = '次の工事へ →';
  diagram();
  $('success').focus();
  $('done').scrollIntoView({block:'start'});
};
$('next').onclick = () => {
  if (cleared.size === levels.length) return;
  do { menu.selectedIndex = (menu.selectedIndex + 1) % levels.length; }
  while (cleared.has(menu.selectedIndex));
  start();
  menu.focus();
};
menu.onchange = start;
$('reset').onclick = $('repeat').onclick = () => {
  start();
  menu.focus();
  menu.scrollIntoView({block:'center'});
};
start();
