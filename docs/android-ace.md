# Terastack ACE (Android)

PCの [ACE Playground](https://terara-a.github.io/Terastack/samples/ace-oauth/) とWebRTCで接続する実験用APKです。Pages版のAPK ZIPには検証用SHA256SUMSを含みます。PRでは Android ACE APK workflow の成果物を利用できます。

NFCアプリと別applicationId (io.github.teraraa.terastack.ace)。NFC側を変更しないため、AndroidのWebViewAssetLoaderで同梱HTML/JSをHTTPSオリジンからロードする独立した小型Javaアプリにした。Capacitorのプラグインは不要。INTERNETとPOST_NOTIFICATIONS（Android 13以降は実行時許可）を使用します。外部ページ遷移・HTTPリソースを禁止し、同梱HTTPSオリジンのメインフレームだけが固定された通知コマンドを送れるWebMessageListenerを使います。

Android 7以降と更新済みSystem WebView、同一LANが必要。WebRTCの利用可否は端末・WebView・ネットワーク環境による。接続・ペアリング手順は [ace-oauth.md](ace-oauth.md)。デバッグAPKは信頼できる実験用端末にインストールする。

## アイコン

ランチャー、アプリ情報画面ではWeb版Terastackの緑色のTロゴを使用します。Android 8以降のランチャーはアダプティブアイコンに対応し、通知にはステータスバー用の白単色Tロゴ（背景透過）を使用します。NFCアプリの既存アイコンは変更しません。

## 所有者・業者モード

起動時は所有者モード。上部の切替ボタンで業者Activityを別タスクとして開く。各Activityが独立したWebView、WebRTC接続、PoP鍵を生成する。同一APK・同一プロセスで、プロセス隔離はない。PCの所有者・業者欄とそれぞれペアリングし、タスク切替で要求・承認・結果取得を試す。操作手順は [ACE Playground](ace-oauth.md#所有者とメンテナンス業者模擬ciba) を参照。

バックグラウンド中もOSがActivityを保持していれば接続を維持するが、Androidによる停止・WebViewの制限・画面回転等で接続が失われる場合は該当モードで再ペアリングし、新たな認可要求を行う。これは実ユーザー認証を備えたCIBA実装ではない。

## 水量通知

APKで水量を購読した状態でRSの残水量を減らすと、0.7L以下への変化時にアプリ内警告と端末通知を出します。Android通知は対応WebView・通知許可が必要です。接続中の実験用であり、アプリ終了・バックグラウンド中の受信継続は保証しません。FCMやフォアグラウンドサービスは未実装です。

## ビルド

Node.js 24、JDK 21、Android SDK platform 36 / build-tools 35.0.0 を準備する。

```sh
npm ci --ignore-scripts
npm run test:ace
npm run build:ace-android
./android/gradlew -p mobile/ace/android :app:lintDebug
```

出力: `mobile/ace/android/app/build/outputs/apk/debug/app-debug.apk`。実機でOffer/Answer、CWT提示、AS切断中の操作、水量購読・端末通知・TRL同期後の購読停止まで確認する。デバッグ署名が異なる場合は既存APKに上書きできない。
