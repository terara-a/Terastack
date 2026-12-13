import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Resvg} from '@resvg/resvg-js';
import {karutaUrl} from '../site/games/oauth-karuta/game.js';

const font = fileURLToPath(import.meta.resolve('@expo-google-fonts/noto-sans-jp/700Bold/NotoSansJP_700Bold.ttf'));

function scoreImage(score: number) {
  const perfect = score === 10;
  const ink = perfect ? '#593400' : '#123e32';
  const accent = perfect ? '#875000' : '#166c55';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="Noto Sans JP" font-weight="700" fill="${ink}">
    <defs>
      <linearGradient id="gold" x2="1" y2="1">
        <stop stop-color="#efb73f"/><stop offset=".48" stop-color="#fff2ac"/><stop offset="1" stop-color="#dda020"/>
      </linearGradient>
      <path id="star" d="M0 -22 Q3 -3 22 0 Q3 3 0 22 Q-3 3 -22 0 Q-3 -3 0 -22"/>
    </defs>
    <rect width="1200" height="630" fill="${perfect ? 'url(#gold)' : '#f5f7f2'}"/>
    <circle cx="920" cy="315" r="266" fill="${accent}" opacity=".08"/>
    <text x="80" y="104" font-size="36" fill="${accent}">Terastack</text>
    <text x="76" y="210" font-size="61">OAuth RFC かるた</text>
    <text x="70" y="404" font-size="170" fill="${accent}">${score}<tspan dx="20" font-size="62" fill="${ink}">/ 10 問正解</tspan></text>
    <text x="80" y="505" font-size="48">正答率 ${score * 10}%</text>
    <g transform="translate(920 315)" text-anchor="middle">
      <rect x="-127" y="-174" width="254" height="348" rx="25" transform="translate(-68 8) rotate(-16)" fill="${perfect ? '#fff9db' : '#cce5d9'}" stroke="${accent}"/>
      <rect x="-127" y="-174" width="254" height="348" rx="25" transform="translate(68 8) rotate(16)" fill="${perfect ? '#e7ad31' : '#f5e1ae'}" stroke="${accent}"/>
      <rect x="-127" y="-174" width="254" height="348" rx="25" fill="${perfect ? '#492b09' : '#155642'}"/>
      <rect x="-109" y="-156" width="218" height="312" rx="11" fill="none" stroke="#efce86" stroke-width="2"/>
      <g fill="#ffdb76"><use href="#star" y="-111"/><use href="#star" y="111"/></g>
      ${perfect ? `<text y="-18" fill="url(#gold)" font-size="80">満点</text>
        <text y="52" fill="#ffdb76" font-size="31">PERFECT</text>` :
        `<text y="-12" font-size="60" fill="white">RFC</text>
        <text y="61" font-size="60" fill="white">6749</text>`}
    </g>
  </svg>`;
  return new Resvg(svg, {font: {loadSystemFonts: false, fontFiles: [font]}}).render().asPng();
}

function resultPage(score: number) {
  const url = karutaUrl + 'result/' + score + '/';
  const title = `OAuth RFC かるた｜${score} / 10 問正解（正答率 ${score * 10}%）`;
  const description = 'OAuthのRFC番号とタイトルを当てる全10問。あなたは何問正解できる？';
  return `<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | Terastack</title>
<link rel="canonical" href="${url}">
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Terastack">
<meta property="og:locale" content="ja_JP">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${url}og.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${title}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${url}og.png">
<meta name="twitter:image:alt" content="${title}">
<link rel="icon" href="../../../../favicon.svg">
<link rel="stylesheet" href="../../../../style.css">
<link rel="stylesheet" href="../../../games.css">
</head><body>
<header class="wrap"><a class="brand" href="../../../../">T<span>Terastack</span></a>
<nav><a href="../../../">ミニゲーム一覧</a></nav></header>
<main class="wrap game shared-result">
<h1><img src="./og.png" width="1200" height="630" alt="${title}"></h1>
<p>あなたは何問正解できる？</p>
<a href="../../">OAuth RFC かるたに挑戦する →</a>
</main></body></html>\n`;
}

export async function buildKarutaResults(target: string) {
  for (let score = 0; score <= 10; score++) {
    const dir = join(target, 'games/oauth-karuta/result', String(score));
    await mkdir(dir, {recursive: true});
    await writeFile(join(dir, 'index.html'), resultPage(score));
    await writeFile(join(dir, 'og.png'), scoreImage(score));
  }
}
