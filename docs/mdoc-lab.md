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

[デモ](../examples/mdoc-lab/demo.js)は一時的な発行者鍵、自己署名証明書、端末鍵を生成して署名し、要求に含まれる公開鍵で暗号化します。DC API の呼び出しやウォレットへの証明書追加は行いません。結果は実ウォレットと同じ[検証処理](../examples/mdoc-lab/protocol.js)を通ります。

## Android のテストウォレットを使う

1. 対応するテストウォレットで架空の mDL を用意してください。実在する身分証明書の使用は想定していません。Google Wallet の Utopia ID pass やマイナンバーカードは対象外です。
2. Android の Chrome で HTTPS 配信した `/Terastack/samples/mdoc-lab/` を直接開き、テスト証明書が持つ属性を選択します。端末から開発 PC の LAN 内 HTTP アドレスを開いてもセキュアコンテキストにはなりません。
3. 「要求を準備」で暗号鍵を生成し、「提示を求める」で DC API を呼び出します。ウォレットでテスト証明書と共有する項目を確認します。署名付き要求や事前登録が必須のウォレットには対応しません。
4. 提示後に選択した属性と検証結果を確認します。中止や再試行時には新しい要求を準備します。ページを離れるか「中止してデータを消す」を押すと表示と処理中の状態を破棄します。

## 検証範囲

- [OpenID4VP 1.0 Appendix A](https://openid.net/specs/openid-4-verifiable-presentations-1_0.html#appendix-A) の `openid4vp-v1-unsigned` と `dc_api.jwt` を使います。DCQL の ID は `mdl` です。暗号化は ECDH-ES（P-256）と A128GCM に限定し、応答の上限は 524288 文字です。
- mso_mdoc の DeviceResponse から `org.iso.18013.5.1.mDL` 1件を読みます。発行者署名は COSE_Sign1 の x5chain に含まれる先頭の証明書の鍵で確認します。MSO の SHA-256 ダイジェストと各 IssuerSignedItemBytes を照合し、発行者が署名した属性の過不足や重複を拒否します。対応する名前空間は `org.iso.18013.5.1` です。
- [Appendix B.2.6.2](https://openid.net/specs/openid-4-verifiable-presentations-1_0.html#appendix-B.2.6.2) に従い、Origin・nonce・応答暗号化公開鍵の指紋から SessionTranscript を再構成して端末署名を確認します。両署名は ES256 に限定します。DeviceMac は扱いません。
- 表示される指紋は発行者署名用の証明書の DER に対する SHA-256 の Base64url 表現です。IACA までの信頼チェーン、失効、有効期間、端末の安全性は確認しません。自己署名証明書でも署名を検証できるため、本人確認・アクセス制御には使えません。
- ビルドで依存コードを同梱し、ページは外部へのデータ送信・永続保存を行いません。ブラウザ・OS・ウォレット自身の通信は対象外です。
