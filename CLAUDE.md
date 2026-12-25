## アイコン（2026-12-23 に刷新済み）
- アプリとストアのアイコンは、小さくても見やすい新しい絵に変えた。前の絵に戻さない。
- 作業を始める前に、既定ブランチの最新の状態を取り込む。古いブランチのアイコン画像で上書きしない。
- アイコンの元画像：このリポジトリでは `docs/store/play/icon-512.png`、`assets/icon-only.png`、`assets/icon-background.png`、`android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_background.png`、iOS の `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`（1024×1024・透過なし。`assets/icon-only.png` から作る）（ストア用 512×512 と、アダプティブアイコンの背景用の1枚絵。前景 ic_launcher_foreground は透明、monochrome は使わない）。原本は techgymjp/play-publisher の `store/icons-20261223/store/mishakaike.png`（512×512）と `store/icons-20261223/app/mishakaike.png`（432×432、背景用）。アイコンやストア用の画像を作り直すときは、必ずこの元画像を使う。
- 前のアイコンの控えは、techgymjp/play-publisher の `store/icons-backup/`（ブランチ `claude/magical-albattani-2b4u6f`。main には未反映）にある。

## Google Play へのストア登録・申請のやり方（techgymjp/play-publisher 経由）
鍵は play-publisher の Secrets にある。セッションは鍵に触れず、gh api で workflow_dispatch するだけ。手順の詳細は play-publisher の README「Claude Code のセッションから実行する（gh api）」。
- 掲載文と画像：`gh api -X POST repos/techgymjp/play-publisher/actions/workflows/upload.yml/dispatches -f ref=main -f 'inputs[app]=mishakaike' -F 'inputs[upload_text]=true' -F 'inputs[images]=true'`
- 製品版への申請（main の内容から署名付き AAB を作る。更新メモは `docs/store/release-notes.json`、versionName は `package.json` の version）：`gh api -X POST repos/techgymjp/play-publisher/actions/workflows/release.yml/dispatches -f ref=main -f 'inputs[app]=mishakaike' -f 'inputs[track]=production' -f 'inputs[status]=completed' -f 'inputs[rollout]=100'`
- 製品版への申請は、ユーザーの許可を得てから実行する。同じアプリのワークフローは 1 本ずつ順に動かす

## App Store（iOS）
手順は `docs/IOS_BUILD.md`。掲載文・スクリーンショット・審査へのメモは GitHub Actions の「iOS store listing」（`scripts/asc_metadata.py`）で登録する。審査中のバージョンがあるときは何も変えずに止まる。
