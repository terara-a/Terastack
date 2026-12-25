# Terastack ACE (Android)

PCの [ACE Playground](https://terara-a.github.io/Terastack/samples/ace-oauth/) とWebRTCで接続する実験用APKです。Pages版のAPK ZIPには検証用SHA256SUMSを含みます。PRでは Android ACE APK workflow の成果物を利用できます。

NFCアプリと別applicationId (io.github.teraraa.terastack.ace)。NFC側を変更しないため、AndroidのWebViewAssetLoaderで同梱HTML/JSをHTTPSオリジンからロードする独立した小型Javaアプリにした。Capacitorのプラグインは不要。INTERNET権限のみ使用し、外部ページ遷移・HTTPリソース・JavaScriptネイティブブリッジは提供しません。

Android 7以降と更新済みSystem WebView、同一LANが必要。WebRTCの利用可否は端末・WebView・ネットワーク環境による。接続・ペアリング手順は [ace-oauth.md](ace-oauth.md)。デバッグAPKは信頼できる実験用端末にインストールする。

## ビルド

Node.js 24、JDK 21、Android SDK platform 36 / build-tools 35.0.0 を準備する。

```sh
npm ci --ignore-scripts
npm run test:ace
npm run build:ace-android
./android/gradlew -p mobile/ace/android :app:lintDebug
```

出力: `mobile/ace/android/app/build/outputs/apk/debug/app-debug.apk`。実機でOffer/Answer、CWT提示、AS切断中の操作、TRL同期後の拒否まで確認する。デバッグ署名が異なる場合は既存APKに上書きできない。
