# Terastack NFC（Android / Capacitor）

Android の NFC Reader Mode を使って、端末で認識したテストタグを1枚ずつ確認できます。画面はAPK内のWebViewで動作し、[Web NFC版](web-nfc.md)とNDEF解析コード・スタイルを共有します。GitHub Pages版の動作は変わりません。

## APKを試す

[Web NFCページのAndroid版ダウンロード](https://terara-a.github.io/Terastack/samples/web-nfc/#android)から、GitHubにログインせずにZIPを取得できます。展開後は手順3に進んでください。Pagesの公開時に同じコミットからAPKをビルドし、署名とチェックサムを検証してZIPにまとめます。

PRのビルドを試す場合は次の手順で取得できます。

1. GitHubにログインし、[Android NFC APK のワークフロー](https://github.com/terara-a/Terastack/actions/workflows/android-nfc.yml)で対象のコミットを確認します。PRの場合は「Checks」から該当する実行を開けます。
2. 成功した実行の「Artifacts」から `Terastack-NFC-debug` をダウンロードし、ZIPを展開します。APKと照合用の `SHA256SUMS` が含まれます。成果物の保管期間は14日です。
3. 信頼できるビルドの `Terastack-NFC-debug.apk` をテスト用Android端末にインストールします。組織の端末管理ポリシーに従ってください。デバッグ署名はビルド環境ごとに変わる場合があります。別の署名で作成された同名アプリへの上書きはできません。
4. AndroidのNFCをオンにして「Terastack NFC」を開きます。Android 7.0（API 24）以降、更新済みのAndroid System WebView、NFC対応端末を想定しています。
5. 「通信方式・識別情報・NDEF」で「読み取り開始」を押し、30秒以内にテストタグを端末背面に近づけます。次のタグを試す前に、最初のタグを離してください。

## 表示する情報

| 方式 | Androidが提供する項目 |
| --- | --- |
| 共通 | タグ識別子、認識した技術の一覧（MIFARE等を含む） |
| NFC-A | ATQA、SAK |
| NFC-B | Application Data、Protocol Info |
| NFC-F（FeliCa） | IDm、PMm、システムコード |
| NFC-V | DSFID、応答フラグ |
| ISO-DEP | Historical Bytes または HiLayerResponse、最大通信長、拡張APDU対応 |
| NDEF | 種類、容量、検出時のメッセージ。テキスト、URI、MIME、JSON、バイト列のプレビュー |

取得できる情報は端末とタグによって変わります。識別子にはランダムな値が使われる場合があります。識別子は認証には使えません。NDEFは先頭32レコード、各レコードの表示は先頭2048バイトまでです。Textの言語ヘッダーを除去し、URIは展開した文字列を表示します。16進表示も変換後の値です。URLを自動で開くことはありません。

## ISO-DEPの確認

自分が試験できるNFC Forum Type 4タグで「ISO-DEP / NDEF SELECT」を選択します。Androidの自動NDEF判定をスキップし、NDEFアプリケーションを選択する固定APDU `00 A4 04 00 07 D2 76 00 00 85 01 01 00` を1回だけ送信します。応答末尾のステータスワードだけを表示します。

- `9000` は選択成功です。ファイルの読み出しは行いません。
- `6A82` は対象アプリケーションが見つからなかったことを示します。
- ISO-DEP非対応時はコマンドを送信しません。通信エラー時はタグの位置を調整して再試行してください。

書き込み、任意コマンド、交通系ICの残高や履歴の取得、公的身分証の専用領域の読み出し、カードエミュレーション、ウォレット内の証明書の提示は対象外です。

## データと停止操作

アプリはインターネット権限を要求しません。スキャン結果は画面上の直近1件だけです。消去、次の読み取り開始、ページが非表示になったときに結果を破棄します。読み取り待機は中止・30秒経過・Activityの一時停止で終了し、遅れた応答は破棄します。送信済みのSELECTは取り消せません。検証時はNFCをオフにした場合、タグをかざさずタイムアウトした場合、待機中にホーム画面に戻った場合も確認してください。

## ローカルビルド

Node.js 24、JDK 21、Android SDK（platforms;android-36、build-tools;35.0.0、platform-tools）を準備し、`JAVA_HOME` と `ANDROID_HOME` を設定します。リポジトリ直下から実行します。

```sh
npm ci --ignore-scripts
npm run test:web-nfc
npm run test:android
npm run build:android
cd android
./gradlew :app:testDebugUnitTest :app:lintDebug
```

出力は `android/app/build/outputs/apk/debug/app-debug.apk` です。Windowsでは `npm run sync:android` の後に `android` ディレクトリで `gradlew.bat :app:assembleDebug` を実行します。

- `mobile/nfc/` にアプリ画面、`android/app/src/main/java/io/github/teraraa/terastack/nfc/` にネイティブ処理があります。
- `npm run sync:android` は専用のWeb資産だけを `.cache/nfc-app/` に生成してCapacitorへ同期します。Pages用の `dist/` は使用しません。
- [Android Reader Mode](https://developer.android.com/reference/android/nfc/NfcAdapter#enableReaderMode(android.app.Activity,%20android.nfc.NfcAdapter.ReaderCallback,%20int,%20android.os.Bundle)) / [Android NFC技術一覧](https://developer.android.com/reference/android/nfc/tech/package-summary) / [Capacitor Android](https://capacitorjs.com/docs/android)
