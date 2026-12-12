# Google ウォレットのマイナンバーカードの提示要求

2026-12-12 に確認した公開資料に基づく、Chrome 向けの実装例です。公開版の GitHub Pages では無効です。実機相互運用、カードの復号、真正性の検証、利用承認の取得は未完了です。

## 利用前に確認すること

- [デジタル庁の非対面利用手続](https://www.digital.go.jp/policies/mynumber/mynumbercard-mdoc#non-face-to-face-procedure)の Android「ブラウザで利用する場合」では、Chrome の Digital Credentials API 経由の提示と、PC 等の QR コードを使うクロスデバイス提示が案内されています。いずれもカード代替電磁的記録の利用申請と Google Wallet の RP オンボーディングが必要です。デジタル庁提供の確認用プログラムと連携する方法と、自社で確認用プログラムを開発し大臣認定を取得する方法があります。
- 初回申込、情報開示申請による仕様書取得、開発、検証環境アクセス申請、試験、サービス開始申請を経て、サービス開始承諾書を受領してから利用を開始します。公開資料だけでは日本向けの doctype、名前空間、要求可能な属性を確定できませんでした。開示仕様と承認された利用目的に合わせて設定します。mDL や Google ID pass の値は流用しません。
- [Google の RP 規約](https://developers.google.com/wallet/identity/verify/relying-party-tos)の適用地域、利用資格、正当な目的、必要最小限の項目、利用規約・プライバシーポリシーの公開、通知・同意、保存・削除条件を確認してください。汎用の応答観察だけを目的に実カードを要求しないでください。
- [Google の RP 登録](https://developers.google.com/wallet/identity/verify/relying-party-onboarding)に沿って sandbox と本番の鍵、証明書、メタデータ、信頼する発行者を分離します。Google の sandbox での ID pass 試験だけでは日本向けの確認になりません。
- [Google のオンライン連携](https://developers.google.com/wallet/identity/verify/accepting-ids-from-wallet-online)と [OpenID4VP 1.0 Appendix A](https://openid.net/specs/openid-4-verifiable-presentations-1_0.html#appendix-A) に基づき、クロスデバイスにも使える署名付き要求と暗号化応答を選択しました。ウォレットの選択はブラウザと OS に委ねられます。

## RP サーバーへの組み込み

Node.js 24 の [request.js](request.js) は静的サイトのビルド対象外です。RP サーバーで次のように Web 標準の Request を受け取るハンドラーを構成します。

```js
import {createPrivateKey} from 'node:crypto';
import {createMyNumberHandler} from './request.js';

const handle = createMyNumberHandler({
  origin: registeredHttpsOrigin, // 例 https://rp.example（パス・末尾の / なし）
  signingKey: createPrivateKey(rpPrivateKeyPem),
  certificate: rpCertificatePem,
  metadata: googleRpMetadataBytes, // Google 提供の base64url 文字列
  profile: {
    doctype: disclosedDocType,
    paths: approvedAttributes.map(({namespace, element}) => [namespace, element])
  }
}, userScopedSessions, verifyWithApprovedProgram);
```

1. 認証、CSRF 対策、リクエストサイズ・頻度制限を施した同一 Origin の POST ルートに接続します。設定値をブラウザの入力から作らず、鍵や非公開仕様をリポジトリに置かないでください。例は保存しない属性のみを扱い、全項目に `intent_to_retain: false` を指定します。
2. 利用者ごとに分離した `put(id, session, ttlSeconds)` と、取得と同時に削除する `take(id)` を実装します。期限は120秒とし、中止時も期限到来で破棄します。session には Node の KeyObject が含まれます。JSON 化やログ出力を避けます。
3. `verifyWithApprovedProgram(jwe, session)` は確認用プログラムと接続し、検証に成功した場合に限り `true` を返す実装を渡します。復号鍵、nonce、Origin、公開鍵の thumbprint、要求項目との対応、発行者の信頼、署名、期限・失効、端末との結合等を検証してください。例外はサーバー側で詳細を伏せて処理します。ハンドラーは検証結果や属性を画面に返しません。
4. RP 環境でのみ [実行ページ](../../site/samples/digital-credentials/index.html) の `section#mynumber` に `data-endpoint="/api/mynumber"` を指定し、利用目的、要求属性、送信先、保存方針、利用規約等の案内を表示します。汎用エディターは実運用画面から分離してください。
5. 「準備」で署名済み要求を取得し、次のクリックで同期的に DC API を呼び出します。暗号化応答だけを同じルートに送ります。拒否・中止・期限切れ時は新しい要求を準備します。署名なしへの切り替えは行いません。

## テスト

リポジトリ直下で OpenSSL と Node.js 24 を使い、`npm run test:digital-credentials`、`npm run test:pages`、`npm run build:pages` を実行します。テストは一時証明書と架空の属性、モックのウォレット・確認処理を使用します。実際の Google 証明書の信頼性や日本向けの属性は保証しません。
