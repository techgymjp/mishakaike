# 御射鹿池 3D — Mishaka-ike

長野県茅野市・奥蓼科にある農業用ため池「御射鹿池（みしゃかいけ）」を、実際の標高データからブラウザ上に 3D で再現したものです。Web ゲームの舞台にするための地形ベースです。

**公開ページ:** https://techgymjp.github.io/mishakaike/

## 特徴

- **実地形**: 池周辺 1.2km 四方は AWS Terrain Tiles（zoom 15）を 2.5m 間隔に、遠景 24km 四方（八ヶ岳・蓼科山方面）は zoom 12 を 80m 間隔に再サンプリングして使っています。
- **池**: 水面標高 1,525.5m、面積 約1.3ha、最大水深 約7.5m。下流側の西端に堤体（天端 1,528m）を置いています。
- **水面**: 鏡のような映り込み、風で立つさざ波、浅瀬の透明度、太陽の反射光を描画します。冬は結氷します。
- **森**: カラマツ・シラカバ・ミズナラ・モミ・アカマツ 約3〜4万本を InstancedMesh で描画しています。湖岸には枯れ草、苔むした岩、水中のスゲの株を置いています。
- **季節**: 新緑 / 紅葉 / 晩秋（初期表示。現地写真の雰囲気に合わせています）/ 冬（積雪・結氷）。
- **時刻・霧**: 太陽の位置は緯度と季節から計算します。朝は霧が出ます。
- **視点**: 湖畔・堤体・東岸・鳥瞰・広域のプリセットと、WASD で歩く散策モードがあります。

## 操作

| 操作 | 内容 |
|---|---|
| ドラッグ | 視点の回転 |
| 右ドラッグ | 平行移動 |
| ホイール | ズーム |
| 🚶 ボタン | 散策モード（WASD/矢印で移動・Shift で走る・Esc で終了） |

`?q=low` / `?q=mid` を URL に付けると描画負荷を下げられます。スマートフォンでは自動で low になります。

## 構成

```
index.html, style.css
src/main.js       シーン・空・光・UI・カメラ
src/terrain.js    地形メッシュ（内側高解像度 + 遠景）と地面テクスチャ
src/water.js      水面シェーダ（Reflector ベース）
src/trees.js      樹木・草・岩の手続き生成
src/util.js       乱数・ノイズ
data/             生成済みの標高データ（inner.bin / outer.bin / meta.json）
tools/build_terrain.py  標高データの生成スクリプト
vendor/three/     three.js r187（MIT）
```

ビルドは不要です。静的ファイルとして配信すれば動きます（GitHub Pages: main ブランチ / ルート）。

ローカルで確認するとき:

```bash
python3 -m http.server 8000
```

## 地形データの再生成

```bash
pip install numpy pillow
python3 tools/build_terrain.py
```

湖岸線（`pond_polygon`）、堤体（`dam_line`）、道路（`road_line`）、水位などはスクリプト冒頭の定義で調整できます。

## 注意

公開 DEM の解像度では 1.3ha の池の形は読み取れないため、**湖岸線・水深・堤体・道路の位置は資料と地形からの推定**です。今後、国土地理院の地図などで形状を合わせ込む予定です。

## クレジット

- 標高: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)（Mapzen / 各国 DEM。日本域は国土地理院等のデータを含む）
- 描画: [three.js](https://threejs.org/)（MIT License）
