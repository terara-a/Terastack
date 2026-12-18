import {shuffled} from '../shared.js';

export const actors = ['クライアント', 'ブラウザ', '認可サーバー', 'API'];
const [client, browser, server, api] = actors;

// Each puzzle describes a single successful exchange, including local checks.
const authorize = [browser,server,'ブラウザが認可リクエストを送る'];
const consent = [server,server,'利用者のログインと同意を確認する'];
const redirect = [server,browser,'認可コード付きのリダイレクトを返す'];
const callback = [browser,client,'リダイレクト先に認可コードを届ける'];
const exchange = [client,server,'認可コードをトークンエンドポイントに送る'];
const issue = [server,client,'アクセストークンを返す'];
const access = [client,api,'受け取ったアクセストークンで API を呼ぶ'];
const verifier = [client,client,'ランダムな code_verifier を作る'];
const challenge = [client,client,'code_verifier から code_challenge を計算する'];
const verify = [server,server,'受信した code_verifier と保存したチャレンジを照合する'];
const exchangePKCE = [client,server,'認可コードと code_verifier を送る'];
const uri = [server,client,'登録した認可要求の request_uri を返す'];
const byRef = [browser,server,'ブラウザが client_id と request_uri で認可を要求する'];
const proof = [client,client,'届いたコードの交換に使う DPoP 証明を作る'];
const bound = [server,client,'公開鍵に紐づいたアクセストークンを返す'];
const apiProof = [client,client,'受け取ったトークンのハッシュを含む API 用 DPoP 証明を作る'];
const useProof = [client,api,'トークンと API 用 DPoP 証明を送る'];

export const levels = [
  {
    title:'認可コード', grade:'初級', ref:'https://www.rfc-editor.org/rfc/rfc6749#section-4.1',
    task:'ブラウザで認可を始め、コードをトークンに交換して API を呼ぼう。基本の流れを抜き出した問題です。',
    steps:[authorize, consent, redirect, callback, exchange, issue, access]
  },
  {
    title:'PKCE', grade:'中級', ref:'https://www.rfc-editor.org/rfc/rfc7636#section-4',
    task:'S256 でコード横取り対策。チャレンジを先に送り、元の値はコード交換まで手元に残そう。',
    steps:[verifier, challenge, [browser,server,'code_challenge と方式 S256 を付けて認可を要求する'],
      consent, redirect, callback, exchangePKCE, verify, issue]
  },
  {
    title:'PAR + JAR', grade:'上級', ref:'https://www.rfc-editor.org/rfc/rfc9126#section-3',
    task:'署名付きの認可要求を先に登録し、ブラウザはその引換券で認可を始めます。',
    steps:[[client,client,'認可パラメータを JWT にまとめて署名する（JAR）'],
      [client,server,'署名済み JWT を PAR エンドポイントに送る'], uri, byRef,
      [server,server,'request_uri から登録済みの認可要求を取り出す'],
      consent, redirect, callback, exchange, issue]
  },
  {
    title:'DPoP + PKCE + PAR', grade:'超上級', ref:'https://www.rfc-editor.org/rfc/rfc9449#section-4',
    task:'鍵ペアは準備済み。トークン取得と API 呼び出しで、それぞれ異なる DPoP 証明を使おう。',
    steps:[verifier, challenge, [client,server,'code_challenge を含む認可要求を PAR で送る'],
      uri, byRef, [server,client,'同意を確認し、ブラウザ経由で認可コードを届ける'],
      proof, [client,server,'コード・code_verifier・DPoP 証明を送る'],
      [server,server,'PKCE とトークン取得用の DPoP 証明を検証する'], bound, apiProof, useProof]
  },
  {
    title:'FAPI 2.0', grade:'地獄級', ref:'https://openid.net/specs/fapi-security-profile-2_0-final.html',
    task:'FAPI 2.0 Security Profile の一例。private_key_jwt と DPoP を使い、認可応答の発行者も検証します。',
    steps:[verifier, challenge,
      [client,server,'private_key_jwt でクライアントを認証し、S256 のチャレンジ付きで PAR を行う'],
      uri, byRef, consent, [server,browser,'認可コードと iss を含むリダイレクトを返す'],
      [browser,client,'認可コードと iss をリダイレクト先に届ける'],
      [client,client,'応答の iss と期待する認可サーバーの識別子を照合する'],
      [client,client,'発行者の確認後、コード交換用の DPoP 証明を作る'],
      [client,server,'private_key_jwt で再度クライアントを認証し、コード・code_verifier・DPoP 証明を送る'],
      [server,server,'コード交換の条件と PKCE・DPoP 証明を検証する'],
      bound, apiProof, useProof, [api,api,'アクセストークンと DPoP 証明、鍵の紐づきを検証する']]
  }
];

export function scramble(steps, random = Math.random) {
  const order = shuffled(steps, random);
  if (firstError(steps, order) === -1) order.push(order.shift());
  return order;
}

export function firstError(steps, order) {
  return steps.findIndex((step, i) => step !== order[i]);
}

export function move(order, from, to) {
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return;
  order.splice(to, 0, order.splice(from, 1)[0]);
}
