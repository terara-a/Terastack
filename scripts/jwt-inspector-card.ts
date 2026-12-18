import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Resvg} from '@resvg/resvg-js';

const font = fileURLToPath(import.meta.resolve('@expo-google-fonts/noto-sans-jp/700Bold/NotoSansJP_700Bold.ttf'));

export async function buildInspectorCard(target: string) {
  const dir = join(target, 'games/jwt-inspector');
  const harbor = await readFile(join(dir, 'harbor.svg'));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="Noto Sans JP" font-weight="700" fill="#fff6de">
    <image href="data:image/svg+xml;base64,${harbor.toString('base64')}" x="-549" width="1934" height="630"/>
    <linearGradient id="shade">
      <stop stop-color="#0b1c34"/>
      <stop offset=".40" stop-color="#10203e" stop-opacity=".9"/>
      <stop offset=".69" stop-color="#132341" stop-opacity="0"/>
    </linearGradient>
    <rect width="1200" height="630" fill="url(#shade)"/>
    <text x="70" y="100" font-size="30" fill="#ffca74" letter-spacing="2">Terastack</text>
    <text x="62" y="253" font-size="110">JWT鑑定士</text>
    <path d="M72 318h62" stroke="#ffca74" stroke-width="5"/>
    <text x="158" y="334" font-size="44" letter-spacing="6">灯ノ浦の十四日間</text>
    <text x="68" y="472" font-size="38">その通行証は偽物だ。</text>
    <text x="68" y="532" font-size="38">それでも、あなたは通しますか？</text>
  </svg>`;
  const image = new Resvg(svg, {font:{loadSystemFonts:false, fontFiles:[font]}}).render();
  await writeFile(join(dir, 'og.png'), image.asPng());
}
