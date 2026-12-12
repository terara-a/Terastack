# Digital Credentials API：提示応答の観察

- [カードとウォレットの共通入口・比較](https://terara-a.github.io/Terastack/samples/cards-wallets/)
- [Digital Credentials APIの実行ページ](https://terara-a.github.io/Terastack/samples/digital-credentials/)
- [別ページのサンプルコード](https://terara-a.github.io/Terastack/samples/digital-credentials/code.html)
- [Google ウォレットのマイナンバーカード用の署名付き要求と導入条件](../examples/google-wallet/README.md)

以下は公開ページの汎用エディターについての説明です。マイナンバーカード用の処理は別途サーバー連携を設定した環境でのみ動作します。

## NFCと同じ実行ページにしない理由

Web NFCは物理的なタグからNDEFレコードを読むAPI、Digital Credentials APIはブラウザ・OSを通じてウォレットに証明書の提示を求めるAPIです。取得対象、許可の意味、応答形式、後続の検証、ライフサイクルが異なります。

比較用の入口を共通化し、実行画面は分けています。既存の`/samples/web-nfc/`とコードページのURLは保持し、相互リンクを追加しています。NFCタグやカードをかざしてウォレットの証明書を取得する機能ではありません。

NFCは連続スキャンをページ非表示時に停止します。一方、ウォレットを呼び出すと元のページが一時的に隠れることがあるため、DC APIは`visibilitychange`では中止しません。中止ボタン・クリア・架空の応答表示・`pagehide`では中止し、古いPromiseが遅れて解決しても結果を復活させません。

## 対象と要求形式

このサンプルは**提示要求と未検証の応答表示**です。証明書の発行やウォレットへの追加は行いません。

W3C Digital Credentials APIの`navigator.credentials.get`を使います。2026-12-12に公式ソースを確認し、OpenID4VP 1.0のDC APIプロファイルに合わせています。

```js
navigator.credentials.get({
  digital: {requests: [{
    protocol: 'openid4vp-v1-unsigned',
    data: {
      response_type: 'vp_token',
      response_mode: 'dc_api',
      nonce: '呼び出しごとに新しく生成する値',
      dcql_query: {credentials: [/* 要求する属性 */]}
    }
  }]},
  mediation: 'required',
  signal: controller.signal
});
```

unsigned要求には`client_id`を付けません。`state`・`expected_origins`・`response_uri`・`redirect_uri`・`request_uri`もこのサンプルでは使いません。戻り先や送信先のURLを利用者に入力させず、ブラウザの元のコンテキストへ応答を受け取ります。

nonceはWeb Cryptoの32バイト乱数からbase64urlにし、プレビューとは別にAPI呼び出し時にも必ず新しく作ります。中止・拒否後の再試行でも使い回しません。応答の表示には、対応する要求のnonce・Originを添えて、Originに`origin:`を付けた期待audienceも示します。**これらを表示することと、実際の提示データへの結合を暗号的に検証することは別です。**

初期のDCQL queryは`mso_mdoc`形式の`org.iso.18013.5.1.mDL`から、名前空間`org.iso.18013.5.1`の`age_over_18`だけを求めます。氏名・生年月日・住所は求めません。値がtrueであることを確認したり、年齢を保証したりする実装ではありません。

DCQL queryはウォレット内のテスト用証明書に合わせて編集できます。入力サイズ、credentials配列1〜8件、idの形式・重複、formatの存在は確認しますが、DCQL全体の意味・スキーマの完全な妥当性検証は行いません。使用するformatやmeta、claimsはウォレットと証明書に合わせる必要があります。

## 対応の検出と実ウォレットでの確認

HTTPSかつトップレベルのページで実行します。`DigitalCredential`と`navigator.credentials.get`を確認し、使用できれば`DigitalCredential.userAgentAllowsProtocol`でプロトコルの許可も確認します。このメソッドがない実装では、事前照会が使えないことを表示し、要求の実行で確認します。

API存在・プロトコル許可のチェックは、OS・ウォレット・証明書の存在や要求を受け付けることの保証ではありません。

1. 対応するブラウザ・OSとOpenID4VP 1.0対応ウォレットを用意します。
2. テスト用のmDL証明書があり、unsigned要求と非暗号化応答モード`dc_api`を許可することを確認します。
3. HTTPSの実行ページを直接開き、必要ならDCQL queryをテスト証明書に合わせます。
4. 「ウォレットに提示を求める」を押し、要求元Originと要求属性を確認して提示します。
5. 応答が「ウォレット応答（未検証）」として表示されることを確認します。年齢判定・認証成功としては扱いません。
6. キャンセル・該当証明書なし・拒否・プロトコルエラーを確認します。再試行で要求nonceが変わることも確認します。
7. クリアで応答と要求プレビューが消え、遅れて届く応答も表示されないことを確認します。

署名付き要求、検証者の事前登録、暗号化応答などを必須にするウォレット・発行者・エコシステムではこのサンプルの要求は受け付けられません。`dc_api.jwt`の要求やJWE復号は未実装です。互換性のための旧draftプロトコルへの自動フォールバックもしません。

## 応答を受け取った後

DigitalCredentialのプロパティはプロトタイプ上にあるため、`protocol`・`data`を明示的に読みます。オブジェクトのspreadや`Object.keys`だけに頼りません。`type=digital`、要求したプロトコルとの一致とdataの基本形を確認しますが、これは証明書検証ではありません。

- `data.vp_token`のマップ：提示応答として、常に「未検証」を付けて表示
- `data.error`：Promiseが正常に解決しても、ウォレットのプロトコルエラーとして表示
- その他のオブジェクト：想定形式ではない応答と表示。認証成功にしない
- null・異なるプロトコル・別のCredential type：想定外の応答として拒否

署名、発行者の信頼、期限・失効、holder binding、nonce・Origin/audienceとの結合、要求との整合は未検証です。mdocやSD-JWTをデコード・検証したり、その値でログインや閲覧許可・年齢確認を行ったりしません。本番では適切な形式・信頼モデルを実装する検証サーバー等へ接続する必要があります。

## データの扱い

このページは応答を外部の検証サーバーへ送信せず、Local Storage等にも永続保存しません。直近1件の表示用応答と対応する要求情報をページ内に保持し、クリア・再読み込みで消します。表示は先頭65536文字までで、省略時は明示します。URI・HTML等は`textContent`で表示し、自動実行やリンク化はしません。

ブラウザ・OS・ウォレットの処理自体では通信が発生し得ます。このページが外部送信しないことと、ウォレット全体がオフラインで動くことは同じではありません。

架空の応答表示ではAPIを呼び出しません。`SAMPLE_ONLY_NOT_A_REAL_MDOC`は実証明書ではなく、発行・提示・検証が成功した証拠にはなりません。

## 検証と参照

```sh
npm ci
npm run test:digital-credentials
npm run test:web-nfc
npm run test:pages
npm run build:pages
python3 -m http.server 3000 --directory dist
```

`http://localhost:3000/samples/digital-credentials/`を開きます。自動テストは要求の構造とnonce、API/プロトコル検出、プロトタイプ上の応答、プロトコルエラー、要求中止と古いPromiseの競合をモックで検証します。実ウォレット・OSとの相互運用や証明書の暗号検証を保証しません。

- [Digital Credentials API仕様](https://w3c-fedid.github.io/digital-credentials/)
- [確認したW3C公式ソース](https://github.com/w3c-fedid/digital-credentials/blob/main/index.html)
- [OpenID4VP 1.0](https://openid.net/specs/openid-4-verifiable-presentations-1_0.html)
- [確認したOpenID公式ソース：DC APIプロファイル](https://github.com/openid/OpenID4VP/blob/main/1.0/openid-4-verifiable-presentations-1_0.md#openid4vp-over-the-digital-credentials-api-dc_api)
