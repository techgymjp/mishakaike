# iOS 版をビルドして App Store に出す手順（Mac での作業）

御射鹿池（Divine Archer: Deer Pond 3D）の iOS 版は、Android 版と同じ Capacitor で作っています（`ios/` フォルダ）。
コードの準備はできているので、Mac では「ビルドして App Store Connect にアップロードする」作業だけを行います。

- Bundle ID：`jp.techgym.mishakaike`（Android と同じ）
- チーム：Team ID `GNM3VTX9YG`（Xcode の設定に入れてあります）
- 対応端末：iPhone（横画面固定）。iPad では iPhone 用の画面で動きます
- ホーム画面の名前：日本語の端末では「御射鹿」、英語では「Divine Archer」（ゲームと同じ 24 言語。`ios/App/App/*.lproj/InfoPlist.strings`）
- 広告：AdMob（iOS 用のアプリと広告ユニット）。起動時に「トラッキングの許可」の確認画面が出ます
- AdMob の iOS 用 ID：アプリ ID は `ios/App/App/Info.plist` の `GADApplicationIdentifier`、広告ユニット（バナー・インタースティシャル・リワード）は `src/game/ads.js` の `UNITS.ios.production` に入れてあります

---

## 1. Mac の準備（最初の1回だけ）

1. **Xcode** を App Store からインストールする（数十 GB あるので時間がかかります）。インストール後に一度起動し、追加コンポーネントのインストールを済ませる
2. Xcode の「Settings…」→「Accounts」→「＋」で、Apple Developer に登録している Apple ID でサインインする
3. **Node.js**（LTS 版）を https://nodejs.org/ からインストールする
4. ターミナルでリポジトリを取得する
   ```bash
   cd ~/Desktop   # 置きたい場所（どこでもよい）
   git clone https://github.com/techgymjp/mishakaike.git
   cd mishakaike
   npm ci
   ```
   `git` がないと言われたら、表示に従って「コマンドライン・デベロッパツール」をインストールしてから、もう一度実行します。

2回目以降は、`cd mishakaike` のあと `git pull` と `npm ci` で最新にします。

---

## 2. 自分の iPhone で動作確認する（テスト広告）

```bash
npm run ios:sync    # ゲームのファイルを iOS のプロジェクトにコピー（テスト広告）
npm run ios:open    # Xcode で開く
```

1. iPhone を USB ケーブルで Mac につなぎ、iPhone で「このコンピュータを信頼」を許可する
2. iPhone の「設定」→「プライバシーとセキュリティ」→「デベロッパモード」をオンにする（再起動を求められます。項目がない場合は、Xcode で一度 iPhone を選ぶと表示されます）
3. Xcode の上部で、実行先に自分の iPhone を選ぶ
4. 左の「App」→「Signing & Capabilities」で、「Automatically manage signing」がオン、Team が選ばれていることを確認する
5. ▶（Run）を押すと、iPhone にアプリが入って起動する

確認すること：

- 横画面で全画面表示になる（左右のどちらに傾けても横向き）。画面の端のボタンやスティックが、Dynamic Island やホームバーに隠れない
- トラッキングの確認画面が出る
- 天狗（頭・髪・手・翼）、鹿、白馬、池が正しく描かれる。スティックで漕ぐ・狙う、SHOT で射る
- 音と BGM が鳴る。ほかのアプリに切り替えると一時停止して音が止まる
- 白馬の光で池に落ちたとき「舟に戻る?」が出て、**テスト広告**（リワード）で舟に戻れる
- 舟を出す・タイトルに戻る・再開・もう一度 のときに**テスト広告**（全画面）、タイトル・遊び方・一時停止・結果の画面の下に**テストのバナー**が出る
- 結果画面の「シェア」で iOS の共有シートが開く
- 「Google Play で手に入れよう」のリンクや X・Facebook・LINE のボタンが**出ない**（Web 版だけのもの。アプリ用のビルドから取り除いてある）

---

## 3. App Store 用にビルドしてアップロードする（本番広告）

```bash
git pull && npm ci
npm run ios:release   # 本番の広告 ID でコピーする（ここが ios:sync と違う）
npm run ios:open
```

1. Xcode の左で「App」→「General」→「Identity」を開き、**Build の番号を前回より大きくする**（初回は 1。アップロードのたびに 2、3…と上げる。同じ番号は二度アップロードできない）。Version はストアに表示されるバージョンで、`package.json` の version と同じ（例：1.1.2）
2. 上部の実行先を「**Any iOS Device (arm64)**」にする
3. メニューの「Product」→「**Archive**」
4. 終わると Organizer が開くので、「**Distribute App**」→「**App Store Connect**」→「Upload」で進める（途中の確認は既定のまま「Next」でよい）
5. 10〜30 分ほどで、App Store Connect の「TestFlight」タブにビルドが表示される

輸出コンプライアンス（暗号化）の質問は、Info.plist で「独自の暗号化は使っていない」と設定済みなので、聞かれません。

**注意**：`ios:release` でビルドしたアプリは本番の広告が出ます。TestFlight で確認するときも、**本番の広告はタップしない**でください（AdMob のアカウント停止の対象）。Xcode から iPhone に直接入れて試すときは、`npm run ios:sync` でテスト広告に戻してから実行します。

---

## 4. TestFlight で確認する

1. App Store Connect の「TestFlight」→「内部テスト」でグループを作り、自分を追加する
2. iPhone に「TestFlight」アプリを App Store から入れ、届いた招待から Divine Archer をインストールする

---

## 5. App Store Connect で審査に出す

最初に App Store Connect の「アプリ」→「＋」→「新規 App」で、プラットフォーム iOS、名前、プライマリ言語（日本語）、Bundle ID `jp.techgym.mishakaike`、SKU（例：`mishakaike`）を入れて作ります（Bundle ID が出てこなければ、Apple Developer の「Identifiers」で先に登録する）。
そのあと「配信」タブ（iOS App のバージョン）で入力します。文章は `docs/store/ios/listing.md` にまとめてあります。

**各言語の掲載文とスクリーンショットは、GitHub Actions で登録できます**（7 章の Secrets が必要）。GitHub の「Actions」→「iOS store listing (App Store Connect)」→「Run workflow」。
`docs/store/ios/listings.json`（23 言語の名前・サブタイトル・キーワード・プロモーション用テキスト・概要・スクリーンショット）を、App 情報とバージョンのページに入れます（サポート URL・マーケティング URL・プライバシーポリシー URL・著作権も）。審査へのメモ（`docs/store/ios/review-notes.txt`）も入れます。言語を絞るときは `only` に App Store の言語コード（例：`ja,en-US`）。審査への提出はしません。
ゲームは 24 言語ですが、スワヒリ語は App Store が対応していないので、掲載は 23 言語です。
画面で入れるものは、App のプライバシー、年齢制限、コンテンツの配信権、価格、ビルドの選択、審査の連絡先、ヘッダと検索結果の画像です。

| 項目 | 入力内容 |
| --- | --- |
| スクリーンショット | 「Dynamic Island 搭載 iPhone（中型ディスプレイ）」の欄に、`docs/store/ios/6.3inch/` の 2622 × 1206（横向き、JPEG）を入れる。日本語（ja-）と英語（en-）各 4 枚（1 タイトル、2 狙う、3 白馬、4 結果）。6.9 インチ（2868 × 1320）は受け付けられない |
| ヘッダ・検索結果 | 「ヘッダと検索結果」タブに `docs/store/ios/appstore-header-3840x1646.png` と `appstore-search-3840x2560.png`（PNG。JPEG は上がらなかった。大きすぎて上がらないときは `docs/store/ios/light/` の軽量版。文字は入れていない。App Store がアプリ名を重ねる）。ヘッダを入れたら検索結果も必ず入れる |
| 名前・サブタイトル・プロモーション用テキスト・概要・キーワード | `docs/store/ios/listing.md`（日本語と英語。英語はローカリゼーションに「英語（米国）」を追加して入れる） |
| サポート URL | https://techgym.jp/ |
| マーケティング URL | https://techgym.jp/column/claude-code-game-mishakaike/ |
| プライバシーポリシー URL（App 情報） | https://techgym.jp/privacy-policy/ |
| 著作権 | 2026 TECH GYM K.K. |
| カテゴリ（App 情報） | ゲーム → アクション（サブ：シミュレーション） |
| コンテンツの配信権（App 情報） | 「第三者のコンテンツを含む」は**「はい」**、「必要な権利がある」も**「はい」**（地形はオープンデータの AWS Terrain Tiles と OpenStreetMap を使い、遊び方の画面に出典を表示している。three.js は MIT ライセンス） |
| ビルド | TestFlight で確認したビルドを選ぶ。App Store Connect のバージョン番号を、アプリの Version（`package.json` と同じ）に合わせておく |
| 年齢制限 | 質問に答える。目安：「リアルな暴力（まれ／軽度）」…弓で鹿や白馬を射る（流血の描写なし、射られた鹿は水に倒れ込む）。そのほかはすべて「なし」。広告あり |
| App のプライバシー | AdMob が収集するデータを申告する（下記） |
| App Review に関する情報 | ログイン不要。連絡先を入力。メモに下の「審査へのメモ」を貼る |

**App のプライバシー（AdMob を使うアプリの目安）**
Google の「Apple の App Store のデータ開示要件への準備」（AdMob のヘルプ）に、AdMob が収集するデータの一覧があります。必ずそちらを見て最終確認してください。目安は次のとおりです。

- 収集する：ID（デバイス ID）、使用状況データ（広告データ、製品の操作）、診断（クラッシュデータ、パフォーマンスデータ、その他の診断データ）、位置情報（おおよその場所）
- 目的：サードパーティ広告、アナリティクス
- ユーザーに関連付け：しない
- トラッキングに使用：デバイス ID と広告データは「する」

**審査へのメモ（App Review に関する情報の「メモ」に貼る。約 4,000 文字の上限に収まるようにしてある。同じ文を `docs/store/ios/review-notes.txt` にも置いている。初回に「Guideline 2.1 - Information Needed」が来たら、同じ文を返信する）**

```
1. Purpose and audience: Divine Archer: Deer Pond 3D is a free 3D archery game for ages 12+. The player is a tengu (a winged folklore spirit) in a boat on Mishaka Pond, Nagano, Japan, and shoots deer that come to the shore with a bow. A round lasts 3 minutes.

2. How to use: No login or account. Tap "Set Out" (舟を出す) on the title screen. Left stick: row. Right stick: aim. SHOT: draw and release. 24 languages; follows the device language and can be changed on the title screen.

3. External services: Google AdMob (banner, interstitial and rewarded ads) with Google's consent form (UMP) and App Tracking Transparency, and the iOS share sheet for the score. Rewarded ads are optional: one lets the player return to the boat once per game after falling into the pond. No other services, accounts or in-app purchases.

4. Regional differences: None, except that the ad consent form and the "Ad settings" link appear only where required (e.g. EEA/UK).

5. Regulated content / third-party material: Not a regulated industry. No blood: a hit deer stumbles into the water. The terrain is built from open data (AWS Terrain Tiles/Mapzen elevation, OpenStreetMap ODbL map data), credited on the "How to Play" screen. Rendering uses three.js (MIT). All 3D models, music and sounds are original (built in code, synthesized in real time).

6. Originality (Guideline 4.3): Divine Archer is an original app that we designed and built ourselves. It does not copy or imitate any other app, and it is not made from a template, purchased source code or a re-skin of another game. The 3D model of the real Mishaka Pond and its forest, the tengu archer, deer, white horse, boat, music and sounds were created specifically for this app. It is also not a template-based variation of our other apps. Each of our games has its own game system that we designed and programmed individually for that title, and we do not reuse a game template from one app to make another, even when two of our games are in the same genre. This game's system (draw-and-release archery with arrow drop, wind and leading moving targets; deer that walk down to the water, graze and flee when startled; a white horse that charges light and fires it at the boat, dodged by rowing; rowing on the pond; seasons, time of day and mist that change every round) was built only for this title, and its gameplay, content and visuals are its own. Only standard technical parts, such as the Capacitor app shell and the AdMob ad integration, are shared across our apps. We publish this game as a single app with one Bundle ID; there are no other versions of it on the App Store (no free/paid editions or regional copies).

7. App functionality (Guideline 4.2): Not a website wrapper. All content (code, terrain data, 3D models, music, sounds, texts) is bundled and playable offline; only ads and sharing need a connection. Uses native iOS features (share sheet, App Tracking Transparency).

8. Features that appear only in some situations (Guideline 5.6): No hidden, dormant or remotely enabled features. The app behaves the same during review as for all users and does not download or run code. Parts that appear only in some situations:
- "Back to the boat?" panel: after the white horse's light knocks the tengu into the pond, once per game, if more than 5 seconds remain; closes after 6 seconds. "Watch ad & return" shows a rewarded ad and returns the player to the boat; "End game" or no ad ends the round.
- White horse: appears on the shore from time to time.
- Interstitial ad: on starting a round, returning to the title, resuming from pause and playing again (only if one has loaded).
- Banner ad: title, How to Play, pause and results screens only, never during play.
- "Ad settings" link: only where the consent form is required (e.g. EEA/UK).
- Switching apps pauses the game. Hardware keyboard: P pause, V view, M mute, B music.
The app contains no debug menu, no test switches and no links to other app stores.
```

入力が終わったら「審査用に追加」→「審査へ提出」。

### ガイドライン 4.3・5.6 のために、このアプリでしていること

- **5.6（審査で見えない機能）**：Web 版だけの要素は、`npm run build:app`（`ios:sync`・`ios:release`・GitHub Actions はすべてこれを使う）でアプリ用のファイルから**取り除いて**いる。非表示にするだけでは却下の対象になる
  - `index.html`：Google Play へのリンク、X・Facebook・LINE・リンクのコピー、地形ビューア（季節・時刻・風・霧のスライダー、視点、歩いて散策、樹木図鑑へのリンク）
  - `src/main.js`：撮影・検証用の `?still` と `window.__still`、地形ビューアの散策と操作パネル
  - `src/game/game.js`：撮影・テスト用の `window.__game`、Web のシェアボタン
  - `src/game/lang/*.js`：「Google Play で手に入れよう」の文言
  - 印は、行末の `@web-only`、または `@web-only-start` 〜 `@web-only-end` の範囲。新しく Web 版だけの機能を足すときは、必ずこの印を付ける
- **5.6**：条件によって出る画面（舟に戻る?、白馬、広告、EU・英国だけの「広告の設定」、ハードウェアキーボードの操作）は、審査へのメモの 8 にすべて書いてある。画面を足したり条件を変えたりしたら、メモも直す
- **4.3（スパム・テンプレートの量産）**：このゲームだけの仕組み（実在の御射鹿池の地形、引いて待って放つ弓、白馬の光と舟でかわす動き、毎回変わる季節と時刻）をメモの 6 に書いている。共通なのは Capacitor の土台と AdMob の処理だけだと正直に書く
- ストアの文章・画像にも、ほかのストア（Google Play）やほかのアプリへの言及は入れない

---

## 6. 公開後にやること

- AdMob で iOS アプリを App Store のアプリに紐づける（「アプリ」→ iOS の Divine Archer →「アプリの設定」）
- App Store からインストールして、起動・同意画面・トラッキングの確認・広告を確認する（本番の広告はタップしない）

---

## 7. 自動化の準備（2回目以降を GitHub Actions に任せる場合）

Android 版と同じように、push するだけで GitHub Actions（GitHub の Mac 環境）がビルドし、App Store Connect（TestFlight）にアップロードできるようにするための準備です。
API キーと証明書は Apple Developer のチーム共通なので、JET STRIKE などで作ったものがあれば、それを使い回せます。

### 7-1. App Store Connect の API キーを作る（ブラウザ。作ってあれば不要）

1. App Store Connect の「ユーザとアクセス」→「統合」→「App Store Connect API」→「チームキー」を開く
2. 「＋」（API キーを生成）を押し、名前（例：`GitHub Actions`）とアクセス「**管理**」（Admin）を選んで生成する
3. 表示された **キー ID** と、ページ上部の **Issuer ID** を控える
4. 「API キーをダウンロード」で `AuthKey_XXXXXXXXXX.p8` を保存する（**ダウンロードは1回しかできない**）

### 7-2. 配布用の証明書を書き出す（Mac。書き出してあれば不要）

1. Xcode の「Settings…」→「Accounts」→ チームを選び「Manage Certificates…」
2. 「＋」→「**Apple Distribution**」で証明書を作る（3 章で Archive / Upload を済ませていれば、すでにできていることもある）
3. Mac の「キーチェーンアクセス」を開き、「ログイン」→「自分の証明書」で「Apple Distribution: …」を右クリック →「書き出す」
4. ファイル形式「個人情報交換（.p12）」で保存し、書き出し用のパスワードを決める

### 7-3. GitHub に登録する

ターミナルで、ファイルを文字列に変換してクリップボードにコピーします（1つずつ実行して、そのつど GitHub に貼り付ける）。

```bash
base64 -i 証明書.p12 | tr -d '\n' | pbcopy
base64 -i AuthKey_XXXXXXXXXX.p8 | tr -d '\n' | pbcopy
```

https://github.com/techgymjp/mishakaike/settings/secrets/actions （リポジトリの「Settings」→「Secrets and variables」→「Actions」→「New repository secret」）に、次の 5 つを登録します。Secrets はリポジトリごとなので、ほかのゲームで登録していても、このリポジトリにも登録が必要です。

| 名前 | 内容 |
| --- | --- |
| `IOS_DIST_CERT_P12_BASE64` | 証明書（.p12）を変換した文字列 |
| `IOS_DIST_CERT_PASSWORD` | .p12 を書き出したときのパスワード |
| `ASC_KEY_ID` | API キーのキー ID |
| `ASC_ISSUER_ID` | Issuer ID |
| `ASC_KEY_P8_BASE64` | API キー（.p8）を変換した文字列 |

### 7-4. そのあと

ワークフロー `.github/workflows/ios-release.yml`（と `scripts/ios_profile.py`）を入れてあります。次の 2 つがそろっていれば、`main` に push するたびに、本番広告の設定でビルドして App Store Connect（TestFlight）にアップロードします。そろっていなければ何もしません。

- Secrets が 5 つ登録されている
- iOS 用の AdMob の ID（Info.plist のアプリ ID と `src/game/ads.js` の `UNITS.ios.production` の 3 つ）が入っている（入れてあります）

あわせて `.github/workflows/ios.yml` が、push のたびに署名なし・シミュレーター向けで「Xcode でビルドできるか」を確認します（Secrets 不要）。

- 手で動かすとき：GitHub の「Actions」→「iOS release (TestFlight)」→「Run workflow」
- ビルド番号は **100 + 実行回数**（Mac から手でアップロードした 1、2 と重ならない）。Version は `package.json` の version
- 10〜30 分で TestFlight に出たら、バージョンのページの「ビルド」で新しい番号を選んで審査に出す。審査への提出は、これまでどおり App Store Connect で行う

**注意**：証明書（.p12）、そのパスワード、API キー（.p8）は、アップロード鍵と同じく、チャット・AI へのアップロード・リポジトリへのコミットで**絶対に共有しない**でください。Secret の中身やパスワードは Claude Code にも貼らず、「登録した」とだけ伝えれば十分です。誤って共有したら、App Store Connect で API キーを取り消し、証明書も取り消して作り直します。

## つまずきやすいところ

| 症状 | 対処 |
| --- | --- |
| アップロードで「同じビルド番号がすでにある」 | General の Build の番号を上げてから Archive し直す |
| Signing でエラー（チームが選べない、証明書がない） | Xcode の Accounts で Apple ID にサインインし直し、Team を選ぶ。「Automatically manage signing」をオンにする |
| 実行先に iPhone が出ない | ケーブルをつなぎ直し、iPhone で「信頼」を許可。デベロッパモードをオンにする |
| 実行先に「iOS 26.x Not Installed」と出る | 「Get」で iOS のシミュレーターと部品をダウンロードする（Archive にも必要） |
| ビルドが古いゲームのまま | `npm run ios:sync`（または `ios:release`）を実行し忘れている。`git pull` してから実行し直す |
| 広告が出ない（本番） | iOS 用の AdMob の ID が入っていない、または AdMob の審査中。入れたあと `npm run ios:release` からやり直す |
| ボタンやスティックが画面の端の切り欠きに隠れる | iPhone の機種で確認し、隠れるようなら Claude Code に「iPhone の横画面でセーフエリアに合わせて」と頼む |
| ビルドを選ぼうとしても、アップロードしたビルドが出てこない | App Store Connect のバージョン番号がアプリの Version と違う。バージョンのページで直して保存する |
| 「審査用に追加できません」（コンテンツの配信権・プライバシーポリシー URL） | 「App 情報」のコンテンツの配信権（5 章の表）と、「App のプライバシー」のプライバシーポリシー URL を入れて保存する |
| 「Guideline 5.6」で却下 | アプリの中に Web 版だけの要素が残っていないか確認する（5 章の「ガイドライン 4.3・5.6」）。直したら新しいビルドで再提出し、メモの 8 も合わせる |
| 「Guideline 4.3(a) - Spam」で却下 | App Review への返信で、メモの 6 の内容（このゲームだけの仕組み、共通なのは技術的な土台だけ）を説明する。変わらなければ App Review Board に異議申し立てをする。同じ内容のまま何度も再提出しない |
| App Store の審査で「Xcode が古い」と言われる | Xcode を最新版に更新してから Archive し直す |
