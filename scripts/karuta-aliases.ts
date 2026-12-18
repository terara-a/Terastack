import {appendFile, writeFile} from 'node:fs/promises';
import {catalog, normalize} from '../site/games/oauth-karuta/game.js';
import {examples} from '../site/games/oauth-karuta/examples.js';
import {publicData} from './build-pages.ts';
import state from '../catalog/state.json' with {type:'json'};
import reviewed from '../catalog/reviewed.json' with {type:'json'};
import candidates from '../catalog/candidates.json' with {type:'json'};
import saved from '../catalog/karuta-aliases.json' with {type:'json'};

type Card = {number: string; title: string};
type Aliases = Record<string, string[]>;
const manual: Aliases = examples;

// Short answer vocabulary, not official Japanese RFC titles.
const terms: Record<string, string> = {
  app:'アプリ', bearer:'ベアラー', constrained:'制約付き', environment:'環境', mutual:'相互',
  encrypted:'暗号化された', encryption:'暗号化', exchangeable:'交換可能', issuance:'発行',
  attestation:'アテステーション', attested:'証明付き', confidential:'機密', continuous:'継続的',
  agent:'エージェント', transaction:'トランザクション', wallet:'ウォレット', status:'状態',
  federation:'フェデレーション', cross:'クロス', domain:'ドメイン',
  integration:'統合', policy:'ポリシー', policies:'ポリシー', requestor:'要求者', trust:'信頼',
  constraint:'制約', sender:'送信者', parameterized:'パラメータ化された', secured:'保護された',
  access:'アクセス', account:'アカウント', additional:'追加', application:'アプリ',
  assertion:'アサーション', authentication:'認証', authorization:'認可', based:'ベース',
  binding:'バインディング', bound:'拘束', browser:'ブラウザ', certificate:'証明書',
  challenge:'チャレンジ', client:'クライアント', code:'コード', configuration:'設定',
  consent:'同意', credential:'資格情報', delegation:'委任', device:'デバイス',
  discovery:'ディスカバリ', dynamic:'動的', endpoint:'エンドポイント', error:'エラー',
  event:'イベント', exchange:'交換', extension:'拡張', flow:'フロー', framework:'フレームワーク',
  grant:'グラント', guidance:'ガイダンス', identity:'アイデンティティ', identifier:'識別子',
  indicator:'インジケータ', information:'情報', interaction:'対話', introspection:'イントロスペクション',
  issuer:'発行者', key:'鍵', link:'リンク', management:'管理', mechanism:'方式',
  message:'メッセージ', metadata:'メタデータ', mode:'モード', native:'ネイティブ',
  notification:'通知', parameter:'パラメータ', permission:'権限', possession:'所持',
  practice:'プラクティス', profile:'プロファイル', proof:'証明', protected:'保護',
  protection:'保護', protocol:'プロトコル', public:'公開', pushed:'プッシュ型',
  redirect:'リダイレクト', refresh:'リフレッシュ', registration:'登録', request:'リクエスト',
  resource:'リソース', response:'レスポンス', revocation:'失効', rich:'リッチ',
  rotation:'ローテーション', scope:'スコープ', secure:'セキュア', security:'セキュリティ',
  server:'サーバー', session:'セッション', signed:'署名付き', signing:'署名',
  token:'トークン', update:'更新', usage:'利用', user:'ユーザー', validation:'検証', verification:'検証',
};

function japanese(text: string) {
  // Move scope to the front before translating the remaining noun phrase.
  const scope = /\s+across domains$/i;
  const prefix = scope.test(text) ? 'ドメイン間の' : '';
  const translated = text.replace(scope, '')
    .replace(/\bchaining$/i, ' の連鎖')
    .replace(/\bbest current practice\b/gi, 'ベストプラクティス')
    .replace(/demonstrating proof of possession/gi, '所持証明')
    .replace(/step[- ]up/gi, 'ステップアップ')
    .replace(/json web token/gi, 'JWT')
    .replace(/security assertion markup language/gi, 'SAML')
    .replace(/(?:a set of )?simple authentication and security layer/gi, 'SASL')
    .replace(/jwt-secured/gi, 'JWT で保護された')
    .replace(/assertion-based/gi, 'アサーションに基づく')
    .split(/[\s:-]+/).map(word => {
      const key = word.toLowerCase();
      if (/^(the|an?|of|for|to|by|with|using|in)$/.test(key)) return '';
      if (key === 'and') return 'と';
      const singular = key.replace(/s$/, '');
      if (Object.hasOwn(terms, key)) return terms[key];
      if (Object.hasOwn(terms, singular)) return terms[singular];
      // Keep acronyms and version numbers. Unknown words need vocabulary review.
      if (/^(?:[A-Z][A-Z0-9]+|DPoP|mTLS|\d+(?:\.\d+)*|[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー]+)$/u.test(word)) return word;
      return null;
    });
  return translated.includes(null) ? null : prefix + translated.join('');
}

const generic = /^(?:oauth[\d]*|jwt|jws|jwe|json|http|https|tls|uri|url|api|rfc\d*|ietf|bcp|token|accessToken|authorization|authentication|client|security|protocol|トークン|アクセストークン|認可|認証|認可リクエスト|クライアント認証|セキュリティ|プロトコル)$/i;

export function suggestions(title: string, abstract: string) {
  const acronyms = new Set<string>();
  const plain = title.replace(/\([\w-]+\)/g, '').replace(/\s+/g, ' ').trim();
  // An abstract can also mention other protocols. Require the expansion in the title.
  for (const text of [title, abstract]) {
    for (const match of text.matchAll(/\(([A-Za-z][A-Za-z0-9-]{1,15})(?=[,)])/g)) {
      const abbr = match[1];
      if (!/[A-Z].*[A-Z]/.test(abbr) || generic.test(normalize(abbr))) continue;
      const before = text.slice(0, match.index).trim().split(/\s+/);
      const words = before.slice(-abbr.replace(/-/g, '').length);
      const expansion = words.join(' ').toLowerCase();
      if (text === title || (words.length >= 2 && plain.toLowerCase().includes(expansion))) acronyms.add(abbr);
    }
  }
  const short = plain.replace(/\bOAuth\b(?:\s+\d+(?:\.\d+)*)?/gi, '')
    .replace(/\s+/g, ' ').trim().replace(/^(?:the |for |: )| (?:for|of|with|using|by)$/gi, '')
    .replace(/^Authorization Framework: /i, '').trim();
  const update = /^updates? to /i;
  const [subject, ...context] = short.replace(update, '').split(/\s+for\s+/i);
  const parts = [...context.reverse(), subject].map(japanese);
  if (parts.includes(null)) return [...acronyms, short];
  const ja = parts.join('向け') + (update.test(short) ? 'の更新' : '');
  const version = title.match(/\bOAuth\s+\d+(?:\.\d+)*/i)?.[0];
  if (version && /^(authorization framework|protocol)?$/i.test(short)) {
    return [...acronyms, version, version + (ja || '仕様')];
  }
  return [...acronyms, short, ja];
}

export async function generate(cards: Card[], existing: Aliases, readAbstract: (id: string) => Promise<string>) {
  const result = {...existing};
  const used = new Set([...Object.values(manual).flat(), ...Object.values(existing).flat(),
    ...cards.map(card => card.title)].map(normalize));
  const pending: string[] = [];
  for (const {number, title} of cards) {
    if (manual[number] || existing[number]) continue;
    if (!/^\d+$/.test(number) || title.length > 300) throw new Error('Invalid RFC');
    let abstract: string;
    try {
      abstract = await readAbstract(number);
    } catch {
      pending.push(number);
      continue;
    }
    const aliases: string[] = [];
    for (const phrase of suggestions(title, abstract)) {
      const key = normalize(phrase);
      if (key.length < 2 || generic.test(key) || used.has(key) || phrase.length > 140 ||
          !/^[\p{L}\p{N} .:/+_-]+$/u.test(phrase)) continue;
      if (!aliases.some(a => normalize(a) === key)) aliases.push(phrase);
    }
    if (!aliases.some(a => /[一-龯ァ-ヺ]/.test(a)) || !aliases.some(a => /^[a-zA-Z]/.test(a))) {
      pending.push(number);
      continue;
    }
    aliases.forEach(a => used.add(normalize(a)));
    result[number] = aliases;
  }
  return {result, pending};
}

async function readAbstract(number: string) {
  const response = await fetch(`https://www.rfc-editor.org/rfc/rfc${number}.json`, {
    redirect:'error', signal:AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`RFC ${number} metadata HTTP ${response.status}`);
  const doc = await response.json();
  if (doc.doc_id !== 'RFC' + number || typeof doc.abstract !== 'string') throw new Error('Unexpected RFC metadata');
  return doc.abstract;
}

if (import.meta.main) {
  const cards = catalog(publicData(state, [], reviewed, candidates).documents);
  const {result, pending} = await generate(cards, saved, readAbstract);
  if (pending.length) {
    console.warn('::warning::Check RFC metadata or alias vocabulary for RFC ' + pending.join(', '));
    if (process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, 'pending=true\n');
    }
  }
  const added = Object.keys(result).filter(id => !Object.hasOwn(saved, id));
  if (added.length) await writeFile('catalog/karuta-aliases.json', JSON.stringify(result, null, 2) + '\n');
  console.log(`OAuth RFCs: ${cards.length}. New alias sets: ${added.join(', ') || 'none'}`);
}
