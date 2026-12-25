# ACE-OAuth Playground

[sample](https://terara-a.github.io/Terastack/samples/ace-oauth/) は署名・認可・失効を分離して学ぶ実験環境です。サーバー費用や外部シグナリングサービスは不要です。家電・ペットの実機は制御しません。

## 操作

1. PC のブラウザで sample を開き、ブラウザ内 Client からトークン取得、RSへ提示、ライトON。
2. ASをオフラインにして、ライトOFF。RSは有効期限、aud、署名検証済みトークン、Scope、PoP、ローカルTRLで判断する。Introspectionは実装しない。
3. ASをオンラインに戻し、登録デバイスを失効。新規発行が失敗すること、既存トークンは同期前なら使用可能なことを確かめる。
4. RSの「TRL Full Set 同期」を押す。操作・トークン再提示が拒否される。10秒トークンで期限切れも確認できる。
5. リセットはページ再読み込み。全鍵・登録・トークン・デバイス状態を破棄する。

## 別端末 / Android

PCでOfferを生成し、同じLANの端末の client.html またはAPKにコピーしてAnswerを生成する。AnswerをPCに貼り付けて適用し、接続状態がopenになったら同じ手順を試す。外部のSTUN/TURN・シグナリングサービスは使わないため、ネットワーク構成・WebView・mDNS対応等によって接続できない場合はブラウザ内Clientで試す。ペアリング情報は信頼できる端末とのみ安全な経路で交換する。接続を再作成すると新しいデモクライアントIDが付与され、前のIDの失効は引き継がない。
Androidのビルドや配布は [android-ace.md](android-ace.md)。

## 実装・仕様境界

- RFC 8392 / RFC 9052: ES256で署名されたCOSE_Sign1（タグ61/18付きCWT）、数値クレーム、iss/sub/aud/exp/iat/cti/cnf/scope。固定のP-256 COSE_Keyと保護ヘッダーのみ受理。鍵はブラウザで生成。RSは起動時にAS公開鍵を取得する。
- RFC 9200 / RFC 8747: CWTをClientの公開鍵に結びつけ、RSでローカル検証。Client登録は信頼したデモ接続に基づく。実際のOAuthクライアント認証、ACE grant endpoint、Content-Format、プロファイル交渉は未実装。
- RFC 9770 §3–5: JSONで運ぶタグ付きCWTのbase64url表記のASCIIをSHA-256でハッシュし、RFC 6920のアルゴリズムID 1を先頭に付けたバイナリをbase64url表示。ASはデバイス失効時に当該デバイスの未期限切れトークンをリストへ追加し、期限切れ後に除去。RSは取得したハッシュに対応する認可情報とchallengeを破棄し、再提示を拒否。実験中は取得した失効ハッシュを保持する。
- TRL取得は同一ブラウザ内の信頼済み呼び出しによるFull Setのモデル。RFC 9770のCoAP endpoint / CBOR wire response、Diff Query、Observe、別RSへのフィルタリング、永続化は未実装。
- WebRTC DataChannelではJSONの独自RPCを使用。PoPは独自のRS nonce（30秒、有効なトークンのハッシュに関連付け）と操作内容へのECDSA署名。nonceは一回限り。WebRTCのDTLSはACE DTLS Profileではない。RFC 9202、9203、9431、OSCORE、真のCoAP通信には未対応。
- ASとRSは同じページの別インスタンスであり、プロセスやオリジンの隔離を意味しない。ASの切断は論理スイッチ。発行鍵はセッション限りでページ再読み込みすると以前のトークンは受理できない。実運用の鍵管理・監査・負荷対策・失効の永続化等を提供しない。

## ローカル確認

```sh
npm ci --ignore-scripts
npm run test:ace
npm run build:pages
python3 -m http.server 8000 --directory dist
```

localhost の /samples/ace-oauth/ でブラウザ内実験が可能。別端末とのペアリングはGitHub Pages等のHTTPSのセキュアコンテキストを使う。
