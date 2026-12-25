# ACE-OAuth Playground

[sample](https://terara-a.github.io/Terastack/samples/ace-oauth/) は署名・認可・失効を分離して学ぶ実験環境です。サーバー費用や外部シグナリングサービスは不要です。家電・ペットの実機は制御しません。

## デモ画面

RSの貯水タンクは実際の仮想残水量に連動し、700mL以下で警告色に変わる。500mL消費・満水補充またはスライダーで操作する。Observe購読者数、RSがWebRTCで送信した非同期通知（終了4.01を含む）の回数、最後の送信結果を表示する。初回の購読応答とAndroid側の受信確認は送信回数に含めない。ASのオンライン切替・失効・TRL同期は右側（狭い画面では下側）に配置し、Androidペアリングとログは折りたたみ式。

## 操作

1. PC のブラウザで sample を開き、Android APK とペアリングする。APKでトークン取得、RSへ提示、ライトON。
2. APKの「端末通知を許可」「水量を購読」を押す。RSから初期水量が返る。PCの残水量スライダーや「500mL 消費」で水量を減らす。0.7L以下になるとアプリ内の警告とAndroid通知が表示される。
3. ASをオフラインにして、RSの水量変化・ライトOFFが引き続き届くことを確認する。RSはローカルで認可する。Introspectionは実装しない。
4. ASをオンラインに戻し、登録デバイスを失効。同期前は購読が継続する。RSの「TRL Full Set 同期」を押すとRSは4.01で購読を終了し、それ以降の水量変化を通知しない。10秒トークンで期限切れによる終了も確認できる。
5. 購読解除（Observe=1）、切断、再ペアリングも試せる。リセットはページ再読み込み。全鍵・登録・トークン・デバイス状態を破棄する。

## 所有者とメンテナンス業者（模擬CIBA）

同じAPKの所有者Activityと業者Activityに対し、PagesからそれぞれのOffer/Answerを交換する。既存の所有者操作と水量Observeはそのまま使える。

1. 所有者モードをペアリングし、上部ボタンから業者モードへ移動。業者用の欄で別のペアリングを行う。
2. 業者モードでScope・有効期間（10秒、1分、5分）を選択し「認可要求」。確認コードが出る。要求は2分間有効。直接のトークン発行は拒否される。
3. 所有者モードに戻り「要求一覧を更新」。対象、業者、確認コード、要求scopeとASの上限を確認し、さらに狭いscope・期間を選択して承認（または拒否）。
4. 業者モードで「承認結果取得」→「RSへ提示」。水量取得・購読、承認された場合のみ給水ができる。ライトや給餌器の操作は4.03で拒否される。
5. 所有者の要求一覧から「失効」し、PCのRS側TRL同期を押す。業者の購読は4.01で終了する。有効期間でも停止する。

ASは接続時にPC側で指定した役割を固定する。業者に許すscopeは water:read または water:read water:refill のみ。全操作要求は水量関連に制限される。承認後の期限までに一度だけ業者の公開鍵に束縛したCWTを取得できる。要求の拒否・期限切れ・別業者の要求ID・業者自身による承認は拒否する。発行済みCWTはRSがローカル認可し、AS停止中も有効期限・TRLに従う。

CIBAの認証端末/利用端末の分離を模した実験であり、OIDC CIBAのエンドポイント、ID Token、実ユーザー認証、プッシュ通知、保護された登録、近接性証明は未実装。手動ペアリングを信頼する。ASとRSは同一ページであり、ページ再読み込みで全状態を破棄する。

## Android接続

PCでOfferを生成し、Android APKにコピーしてAnswerを生成する。AnswerをPCに貼り付けて適用し、接続状態がopenになったら操作する。外部のSTUN/TURN・シグナリングサービスは使わないため、ネットワーク構成・WebView・mDNS対応等によって接続できない場合がある。ペアリング情報は信頼できる端末とのみ安全な経路で交換する。接続を再作成すると新しいデモクライアントIDが付与され、前のIDの失効は引き継がない。
Androidのビルドや配布は [android-ace.md](android-ace.md)。

## 実装・仕様境界

- RFC 8392 / RFC 9052: ES256で署名されたCOSE_Sign1（タグ61/18付きCWT）、数値クレーム、iss/sub/aud/exp/iat/cti/cnf/scope。固定のP-256 COSE_Keyと保護ヘッダーのみ受理。鍵はブラウザで生成。RSは起動時にAS公開鍵を取得する。
- RFC 9200 / RFC 8747: CWTをClientの公開鍵に結びつけ、RSでローカル検証。Client登録は信頼したデモ接続に基づく。実際のOAuthクライアント認証、ACE grant endpoint、Content-Format、プロファイル交渉は未実装。
- RFC 9770 §3–5: JSONで運ぶタグ付きCWTのbase64url表記のASCIIをSHA-256でハッシュし、RFC 6920のアルゴリズムID 1を先頭に付けたバイナリをbase64url表示。ASはデバイス失効時に当該デバイスの未期限切れトークンをリストへ追加し、期限切れ後に除去。RSは取得したハッシュに対応する認可情報とchallengeを破棄し、再提示を拒否。実験中は取得した失効ハッシュを保持する。
- TRL取得は同一ブラウザ内の信頼済み呼び出しによるFull Setのモデル。RFC 9770のCoAP endpoint / CBOR wire response、Diff Query、Observe、別RSへのフィルタリング、永続化は未実装。
- RFC 7252 / RFC 7641: 水量リソース GET /water/status のObserve登録(0)・解除(1)、CoAP Tokenによる相関、2.05応答、24bitのObserveシーケンス番号、Max-Age 30秒、状態変化時および15秒ごとの通知を実装。購読ごとにローカル認可情報を再確認し、失効同期・期限切れ時はObserveなしの4.01で終了する。購読のためのGETは一度でよく、Introspectionは不要。
- WebRTC DataChannelではJSONの独自RPCとイベントを使用し、CoAP NONメッセージのバイナリをbase64urlで包む。UDP CoAPの再送・重複排除・相互接続は対象外。PoPは独自のRS nonce（30秒、有効なトークンのハッシュに関連付け）と操作内容へのECDSA署名。nonceは一回限り。WebRTCのDTLSはACE DTLS Profileではない。RFC 9202、9203、9431、OSCORE、標準のCoAPトランスポートには未対応。
- ASとRSは同じページの別インスタンスであり、プロセスやオリジンの隔離を意味しない。ASの切断は論理スイッチ。発行鍵はセッション限りでページ再読み込みすると以前のトークンは受理できない。実運用の鍵管理・監査・負荷対策・失効の永続化等を提供しない。

## ローカル確認

```sh
npm ci --ignore-scripts
npm run test:ace
npm run build:pages
python3 -m http.server 8000 --directory dist
```

localhost の /samples/ace-oauth/ でAS/RS画面を確認できる。AndroidとのペアリングはGitHub Pages等のHTTPSのセキュアコンテキストを使う。
