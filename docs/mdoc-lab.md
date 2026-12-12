# テスト用mDLをブラウザで検証する

## ウォレットなしで試す

Node.js 24 でリポジトリ直下から実行します。

```sh
npm ci
npm run test:mdoc-lab
npm run test:pages
npm run build:pages
python3 -m http.server 3000 --directory dist
```

[ローカルの検証ページ](http://localhost:3000/samples/mdoc-lab/)を開き、「架空のmDLで試す」を押します。初期状態では `age_over_18` のみを要求します。「発行国」と「姓」を選択すると、架空の値 `JP` と `サンプル` も表示されます。「公開鍵と要求内容を見る」で、再実行のたびに nonce と公開鍵が変わることを確認できます。

[デモ](../examples/mdoc-lab/demo.js)は毎回一時的なIACAを作成し、そのIACAが直接発行した署名用証明書と端末鍵で署名して、要求に含まれる公開鍵で暗号化します。DC API の呼び出しやウォレットへの証明書追加は行いません。結果は実ウォレットと同じ[検証処理](../examples/mdoc-lab/protocol.js)を通ります。

## Android のテストウォレットを使う

1. 対応するテストウォレットで架空の mDL を用意してください。実在する身分証明書の使用は想定していません。Google Wallet の Utopia ID pass やマイナンバーカードは対象外です。
2. Android の Chrome で HTTPS 配信した `/Terastack/samples/mdoc-lab/` を直接開き、テスト証明書が持つ属性を選択します。端末から開発 PC の LAN 内 HTTP アドレスを開いてもセキュアコンテキストにはなりません。
3. 「要求を準備」で暗号鍵を生成し、「提示を求める」で DC API を呼び出します。ウォレットでテスト証明書と共有する項目を確認します。署名付き要求や事前登録が必須のウォレットには対応しません。
4. 提示後に選択した属性と検証結果を確認します。「発行者と有効期間」までスクロールすると証明書・MSO・端末公開鍵の詳細を確認できます。中止や再試行時には新しい要求を準備します。ページを離れるか「中止してデータを消す」を押すと表示と処理中の状態を破棄します。

## 発行者と有効期間の確認

### IACA の選択

既定は [Multipaz Test App の公開テスト証明書](https://github.com/openwallet-foundation/multipaz/blob/c3fe8a26bbbff435ee81fd81e29cae4ea0f1808f/samples/testapp/src/commonMain/kotlin/org/multipaz/testapp/TestAppBundledIacas.kt) の EC 版（`IACA_CERT_PEM`）です。DER の SHA-256 は `3a7c05a9a461057c6d9227b507d3edf4048561650d96b1063d33b09aced2d83d` です。**対応する署名用秘密鍵が公開されています。** 一致はテスト用の検証結果であり、発行主体の実在やアプリの真正性を保証しません。アプリの版や端末に保存されたIACAが違う場合は一致しません。

別のテスト環境では、要求準備前に「照合するIACA」を開き、信頼できる経路で取得した自己署名CAの公開証明書を1枚選択します。PEMまたはDER形式で64 KiBまでです。秘密鍵は不要です。発行者名が同じでも鍵が違えば直接署名検証は失敗します。応答に含まれるCAを自動で信頼する処理はありません。架空のmDLデモは常にデモ専用の一時IACAを使います。

### 結果の読み方

- **直接発行**は発行者名、IACAの自己署名とCA属性・鍵用途、IACAによる署名用証明書の署名、署名用証明書の鍵用途とmDL用拡張鍵用途（`1.0.18013.5.1.2`）、MSO署名時・確認時の両証明書の期間を照合します。中間CAの探索や汎用のRFC 5280パス検証は行いません。
- **有効期間**は検証時の端末時計を使います。MSOの `signed`、`validFrom`、`validUntil`、任意の `expectedUpdate` と確認時点の残り時間を表示します。更新予定を過ぎても失効とは判断しません。日時の欠落や不整合を区別します。免許そのものの有効期限は要求しません。
- **端末との結び付き**はMSO内の公開鍵で端末署名を確認した結果です。鍵の保管場所や端末の安全性、ウォレットアプリの正当性、生体認証の実施までは判断できません。
- **失効**は未確認です。証明書のCRL配布点・OCSPと、MSOの `status` の有無および `status.status_list.uri` を表示します。リンク化・外部照会は行いません。参照先がなくても失効の可能性は残ります。
- **属性表示**は発行者署名、属性ダイジェスト、端末署名などの検証後に行います。選択したIACAと一致しない場合や期間外でも調査用に表示し、注意を出します。本人確認・アクセス制御には使えません。

### 前回の提示との比較

「前回の提示と指紋を比較する」をオンにして同じ方法で2回提示します。直近の署名検証済み応答の端末公開鍵（RFC 7638 SHA-256）とMSO（IssuerAuthのペイロード全体のSHA-256）の指紋をメモリーに保持し、次の提示と比較します。デモでは毎回両方が変わります。同一の端末でも複数の鍵やMSOを使うことがあります。一致や変化だけで本人・端末の同一性や失効を判断できません。比較をオフにする、IACAを変更する、クリアする、ページを離れると比較情報は消えます。

## 検証範囲

- [OpenID4VP 1.0 Appendix A](https://openid.net/specs/openid-4-verifiable-presentations-1_0.html#appendix-A) の `openid4vp-v1-unsigned` と `dc_api.jwt` を使います。DCQL の ID は `mdl` です。暗号化は ECDH-ES（P-256）と A128GCM に限定し、応答の上限は 524288 文字です。
- mso_mdoc の DeviceResponse から `org.iso.18013.5.1.mDL` 1件を読みます。発行者署名は COSE_Sign1 の x5chain に含まれる先頭の証明書の鍵で確認します。MSO の SHA-256 ダイジェストと各 IssuerSignedItemBytes を照合し、発行者が署名した属性の過不足や重複を拒否します。対応する名前空間は `org.iso.18013.5.1` です。
- [Appendix B.2.6.2](https://openid.net/specs/openid-4-verifiable-presentations-1_0.html#appendix-B.2.6.2) に従い、Origin・nonce・応答暗号化公開鍵の指紋から SessionTranscript を再構成して端末署名を確認します。両署名は ES256 に限定します。DeviceMac は扱いません。
- 表示される指紋は発行者署名用の証明書の DER に対する SHA-256 の Base64url 表現です。同じ表現で選択したIACAの指紋も確認できます。
- ビルドで依存コードを同梱し、ページは外部へのデータ送信・永続保存を行いません。ブラウザ・OS・ウォレット自身の通信は対象外です。
