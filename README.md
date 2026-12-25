# Terastack

認証・認可に関係する RFC・Internet-Draft・OpenID Foundationの公開仕様を追跡し、関連仕様とサンプル実装を蓄積するリポジトリです。

**公開ページ：<https://terara-a.github.io/Terastack/>**

## [ミニゲーム一覧](https://terara-a.github.io/Terastack/games/)

- **OAuth RFC かるた** は RFC 番号とタイトルを当てる全10問です。
- **認可居酒屋「くしなま」** では10組の注文と伝票を照合し、閉店後に間違えた注文だけを復習できます。
- **RFC HIGH & LOW** はタイトルを手掛かりに番号の大小を当てる連勝ゲームです。かるたと同様、公開カタログにあるタイトルに OAuth を含む RFC が自動で出題対象になります。
- **OAuth フロー工事現場** では認可コードから FAPI 2.0 まで全5面の手順を並べ替え、完成したシーケンス図を確認できます。
- **[JWT鑑定士](https://terara-a.github.io/jwt-appraiser/)** は、架空の港で14日間、42人の通行証を調べる物語です。「通す」「差し戻す」の選択によって新聞や会話、結末が変わります。ブラウザ内で教材用の JWT を生成し、発行者と kid から公開鍵を選んで署名を検証します。

## 現在の運用

GitHub Actions で全件のメタデータを収集し、CPU 上の小型埋め込みモデルで関連候補を抽出します。収集の入口を検索語や WG で絞らないため、未知の規格名も対象になります。既定の処理にモデル API のキーや課金設定は不要です。GHA の実行時間・利用枠とモデル配布元への通信は必要です。

Pages では次を区別します。

- **確認済み**：`catalog/reviewed.json` に記録され、対象版が一致する仕様。OpenIDは本文ハッシュも照合します。
- **再確認待ち**：以前確認したOpenID仕様の版・本文ハッシュが一致しなくなったもの。
- **関連候補**：機械が意味の近さから抽出した、関連性が未確認の文書。
- **未確認**：人の確認が済んでいない文書。低スコアでも「無関係」とは断定しません。

全候補をレビューする必要はありません。実装したい仕様を選ぶ時に、原文・対象版・現在の更新／廃止関係を確認します。気になる誤検出だけ個別に除外できます。

成功した収集ジョブは生成データだけの PR を検証し、自動マージして Pages を更新します。コード・抽出ルール・評価用データ・人の確認結果は自動マージしません。

## OpenID Foundation の仕様

公式の[仕様一覧](https://openid.net/developers/specs/)も日次収集対象です。`daily` / `backfill` で一覧を確認し、仕様本文は最大20件ずつ巡回します。保存先は `catalog/openid.json`、Pagesでは「出典 → OpenID Foundation」で表示できます。公式一覧への掲載と、人による内容確認は区別します。Ephemeral Subject Identifier 1.0は、この1件だけを追加URLとして監視しています（公式一覧未掲載）。

リクエストは直列化し、起動時30〜180秒、各応答後5〜10秒の待ち時間を入れます。robots.txtの指定が長ければそちらを採用し、429 / 503のRetry-Afterは次回実行にも引き継ぎます。本文は保存せずハッシュとメタデータだけを保持します。[収集方法と初回確認の注意](docs/openid.md)を参照してください。

## GitHub Actions の実行方法

[Actions](https://github.com/terara-a/Terastack/actions) → **Daily standards discovery** → **Run workflow** を開き、通常はブランチを **main** にします。

### 初回分を進める

```text
mode: backfill
limit: 2000
```

既定の無料 CPU モデルで、未処理・更新された文書を最大2,000件処理します。未処理が2,000件以下になると、残ったIDを直接取得して補完します。処理済みのフィンガープリントをスキップするため、同じ指定で繰り返し実行できます。既存の未マージデータも引き継ぎます。

少量の動作確認なら、次の指定にします。自動マージ・公開までの確認にも使用した設定です。

```text
mode: backfill
limit: 64
```

### 引数一覧

| 引数 | 指定値 | 既定の CPU 処理での意味 |
| --- | --- | --- |
| `mode` | `evaluate` | 小規模な精度評価だけを実行。手動実行画面の既定値 |
| `mode` | `backfill` | 既存文書の候補抽出を分割して進める |
| `mode` | `daily` | メタデータ収集後、新規・更新を優先して候補抽出 |
| `limit` | 正の整数、または空欄 | `daily` / `backfill` の最大処理件数。空欄なら **2,000件** |

`evaluate` は文書の初回分を進めません。初回処理には `backfill` を選んでください。モデルや評価セットが変わると、候補抽出前に必要な評価を自動実行します。

日次の定期実行は **日本時間7:23（22:23 UTC）**、`daily` モードです。GitHub 側の都合で開始が遅れる場合があります。新規・更新文書を最大200件優先し、残りの枠で既存の未処理分を進めます。

### 結果の見方

1. Actions が成功したか確認します。
2. `reports/semantic/progress.json` の `processed`（今回）、`screened`（累計）、`total`（索引全件）、`candidates`（候補数）、`remainingCount`（索引上の未処理件数）で進捗を確認します。
3. データの自動マージ後、**GitHub Pages** の公開成功を確認します。
4. Pages で候補を検索します。全件の確認作業は不要です。

低スコア文書から最大20件の `lowScoreAuditSample` も保存します。見落としを点検する時に使えます。小規模評価の結果は `reports/semantic/evaluation.json` にあり、全件の精度を保証するものではありません。

収集・抽出・検証が失敗した場合は自動マージせず、PR や復旧用 artifact を残します。失敗したステップと保存されたレポートを確認してください。

## 自動反映と人の確認

自動マージは、同一リポジトリの GitHub Actions bot による `standards/daily` → `main` の生成データ PR が対象です。許可した JSON ファイル、形式、Pages ビルドを検証し、検査したコミット SHA を指定して通常のマージ API でマージします。PR 由来のコードは実行しません。

次の変更は人のレビューが必要です。

- コード・ワークフロー・モデルや抽出設定
- 評価用データ
- `catalog/reviewed.json` の確認済み／対象外判定
- 許可外のファイル、削除、シンボリックリンクを含む変更

ブランチ保護は回避しません。保護ルールや権限がマージを拒否した場合は PR を残します。GitHub の予約型 auto-merge 設定や追加 PAT は不要です。`GITHUB_TOKEN` によるマージでは push ワークフローが起動しないため、Pages は明示的に起動します。

### OAuth RFC かるたの別名

**Update OAuth karuta aliases** は main の **Daily standards discovery** が成功した後に起動します。Actions から main を選んで手動実行することもできます。

1. 最新の main の公開対象からゲームと同じ条件で札を抽出します。手書きの `site/games/oauth-karuta/examples.js` または自動生成の `catalog/karuta-aliases.json` に登録済みの番号は処理しません。対象がなければ PR は作りません。
2. 未登録分だけ RFC Editor の JSON を取得し、タイトルや概要にある括弧内の略称、OAuth 部分を省いた英語名、日本語の回答例を生成します。略称の推測はせず、他の札と重複する語や一般的な語を除きます。日本語は `scripts/karuta-aliases.ts` の用語辞書を使った簡易表現で、未収録の英単語が残る場合は自動登録を保留します。JWTやDPoPなどの略称とバージョン番号は原文のまま使います。
3. 回答判定テスト・Pages ビルド後、`standards/karuta-aliases` → `main` の bot PR を作成・更新します。変更が別名 JSON 1ファイルのみで、ベースと全ファイルの内容が検証時と一致するときだけ、検証した SHA で squash マージして Pages を再度起動します。権限とブランチ保護の扱いはカタログ更新と同じです。
4. 取得失敗や用語不足で英語・日本語の両方を用意できない番号は保留し、他の成功分を反映してからジョブを失敗扱いにします。ログの RFC 番号を確認してください。次回も未登録分を再試行します。用語不足や誤判定は辞書を修正するか、手書きの回答例を登録してください。手書きの例を優先します。

ローカルでは `npm ci --ignore-scripts` 後に `node scripts/karuta-aliases.ts` で生成し、`npm run test:pages`、`npm run build:pages`、`bash tests/merge-karuta-aliases.sh` で検証できます。最後のテストは bash と jq を使い、GitHub への通信やマージを行いません。

### 確認結果の登録

個別の確認結果は `catalog/reviewed.json` に版と理由を記録します。`confirmed` は確認済み、`excluded` は候補掲載の抑制です。似た文書の判定を自動学習するものではありません。ドラフトの確認結果は指定した版にだけ適用します。OpenIDは `openid:<文書名>` にURL・版・本文のSHA-256・理由・確認日時を記録します。本文や版が変わると、Pagesは確認済みを再確認待ちに戻します。[確認結果の登録手順と記入例](docs/reviews.md)を参照してください。

詳細は [ローカル候補抽出](docs/local-semantic.md) を参照してください。

## 保存データ

| 保存先 | 内容 |
| --- | --- |
| `catalog/state.json` | 全件の軽い索引。版・更新日時などを保持 |
| `catalog/reviewed.json` | 人が確認する仕様と個別の対象外判定 |
| `catalog/candidates.json` | 未確認の関連候補。タイトル・版・スコアなど |
| `catalog/semantic-index.json` | 処理済み文書のフィンガープリントとスコアなど |
| `reports/daily/` | メタデータ収集で索引に変更があった実行の集計 |
| `reports/semantic/` | CPU モデルの評価・進捗・監査サンプル |

概要・本文・埋め込みベクトルの全件複製は Git に保存しません。RFC は最大番号だけを取得境界にせず、番号順と公開順の違いによる取りこぼしを避けます。ドラフト収集は通常3日の重複期間を含む差分取得で、UTC の日曜日には全件照合します（定期実行では日本時間の月曜日）。

収集索引は compact-v2 形式を使用します。旧形式の自動移行は行いません。移行済みの索引・CPU 候補抽出の進捗は保持しており、再収集や再分類は不要です。過去の大きなデータや廃止した API 処理の記録は Git 履歴に残ります。

## 開発とローカル実行

Node.js 24 以上。CPU 候補抽出には Python 3.12 を使用します。既存チェックアウトで実行してください。

```sh
npm ci
npm test
npm run test:pkce
npm run test:ephemeral
npm run test:openid
npm run test:mdoc-lab
npm run test:pages
npm run test:merge-catalog
python3 -m unittest discover -s semantic -p 'test_*.py'
```

モデルをダウンロードして CPU 候補抽出を実行する手順は [ローカル候補抽出](docs/local-semantic.md) にあります。収集だけなら次で実行できます。

```sh
npm run collect
FULL_SCAN=true npm run collect
```

### Pages

```sh
npm run build:pages
python3 -m http.server 8000 --directory dist
```

`site/` が HTML/CSS/JavaScript、`scripts/build-pages.ts` が公開用スナップショットの生成処理です。`dist/` の静的ファイルだけを配信し、全件索引・キー・生の API 応答は配信しません。相対パスのため `/Terastack/` のプロジェクトページでも動きます。

新しいリポジトリで公開する場合は **Settings → Pages → Source = GitHub Actions** に設定します。コード PR ではビルドだけを検証し、main へのマージ後に公開します。手動で再公開する場合は **GitHub Pages** を main で実行します。

### 認可コードグラント + PKCE

サンプルはカタログと別ページです。

- [フローを体験する](https://terara-a.github.io/Terastack/samples/pkce/)
- [サンプルコード](https://terara-a.github.io/Terastack/samples/pkce/code.html)
- [実行手順と省略範囲](docs/pkce.md)

Pagesでは認可要求・コード発行・verifierによる交換・リソース取得をブラウザ内で再現します。verifier不一致、state改ざん、コード再利用の拒否も試せます。利用者は固定のデモ主体で、実際のHTTP通信・ログイン認証・永続ストレージは提供しません。

デモは上記のPagesローカル確認手順で動作します。サンプルコードのページには、デモで使用するプロトコル処理とクライアント処理を掲載しています。

### Ephemeral Subject Identifier

- [認証要求ごとのsubを比べるデモ](https://terara-a.github.io/Terastack/samples/ephemeral-subject/)
- [別ページのサンプルコード](https://terara-a.github.io/Terastack/samples/ephemeral-subject/code.html)
- [仕様との対応・実行手順・動作範囲](docs/ephemeral-subject.md)

認可コード + PKCE、署名付きID TokenとUserInfoの検証を含むブラウザ内モデルです。public/pairwise/ephemeral、固定email・Cookieによる照合、架空の属性による年齢ゲートを比較できます。実際のログインや年齢確認は提供しません。

### 記事をもとにしたEphemeralの業務デモ

[1日バイトとゲストアクセス](https://terara-a.github.io/Terastack/samples/ephemeral-workplace/)では、勤務・招待を使う作業再開、自己検品の拒否、出荷承認、招待期限をブラウザ内で試せます。[サンプルコード](https://terara-a.github.io/Terastack/samples/ephemeral-workplace/code.html)は別ページです。[操作手順・設計と動作範囲](docs/ephemeral-workplace.md)を参照してください。

### ACE-OAuth Playground

[ACE-OAuth Playground](https://terara-a.github.io/Terastack/samples/ace-oauth/) は実際の署名付きCWT、鍵の所有証明、RSのローカル認可、TRLによる失効を試す仮想IoTデモです。独立Android APKをWebRTCで接続し、CoAP Observeの水量購読・通知・失効による購読停止も試せます。UDP CoAP/OSCOREプロファイルへの適合実装ではありません。[設計と仕様の対応](docs/ace-oauth.md)・[Androidビルド](docs/android-ace.md)を参照してください。

### Android / Terastack NFC

[Capacitor版の導入手順とAPKビルド](docs/android-nfc.md)を参照してください。AndroidのNFC Reader ModeでNFC-A/B/F/V・ISO-DEPの識別情報、NDEF、Type 4タグのNDEF SELECT応答を確認できます。実機向けのテスト用アプリです。

### Web NFC / NDEFリーダー

[Android向けNDEFリーダー](https://terara-a.github.io/Terastack/samples/web-nfc/)は、Web NFC対応ブラウザからNDEFタグを読み、テキスト・URL・MIMEデータ・バイト列を表示します。読み取り専用で、データは外部送信しません。[別ページのサンプルコード](https://terara-a.github.io/Terastack/samples/web-nfc/code.html)と[対応範囲・Android実機の確認手順](docs/web-nfc.md)を用意しています。交通系ICカードの残高や独自領域の読み出しには対応しません。

### Digital Credentials API / ウォレットの提示応答

[ウォレットの提示を試す](https://terara-a.github.io/Terastack/samples/digital-credentials/)ページは、OpenID4VPで属性の提示を要求し、応答を未検証として表示します。[サンプルコード](https://terara-a.github.io/Terastack/samples/digital-credentials/code.html)と[対応範囲・実機確認手順](docs/digital-credentials.md)を用意しています。

Web NFCとは取得対象・許可・証明書検証の意味が異なるため、実行ページは分離し、[カードとウォレットの比較・共通入口](https://terara-a.github.io/Terastack/samples/cards-wallets/)から選べる構成です。対応するウォレットとテスト用証明書が必要で、このサンプル自体は証明書の署名・信頼・年齢等を検証しません。

## 設定不要になった項目

有料モデル API 分類は廃止し、CPU 候補抽出だけを使用します。`CLASSIFIER_*` の Variables／Secrets と `CLASSIFICATION_ENGINE` は削除できます。GHA の `models` モード・`max_usd` 引数は廃止しました。実行時は `mode` と `limit` だけ指定してください。

## 未実装の範囲

仕様本文の版別保存・節単位の差分、RFC の更新／廃止関係や正誤表の自動照合、確認結果からの自動学習、JWT/DPoP 等の専用サンプル、日次のサンプルコード生成は未実装です。現状は仕様の発見・候補抽出・閲覧と、デモ主体による認可コード + PKCE とEphemeral Subject Identifierのサンプルまでを提供します。

### テスト用mDLの復号と署名検証

[テスト用mDLの検証ページ](https://terara-a.github.io/Terastack/samples/mdoc-lab/)では架空のmDLを生成し、JWEの復号、属性のハッシュ照合、発行者署名と端末署名の検証をブラウザ内で試せます。対応ウォレットからテスト用mDLの提示も要求できます。テスト用IACAとの照合、有効期間・失効情報の参照先の表示、端末公開鍵とMSOの指紋比較に対応します。失効状態は照会しません。[実機の条件と検証範囲](docs/mdoc-lab.md)を確認してください。
