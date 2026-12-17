// Web 版とアプリ（Android）に使うファイルを www/ にまとめる。アプリ用は --app を付ける
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
// ゲームに必要なものだけ（tools/ や docs/、地形の元データ作成用のファイルは入れない）
for (const item of ['index.html', 'style.css', 'favicon.png', 'src', 'vendor', 'data']) {
  const src = path.join(root, item);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(out, item), { recursive: true });
}
// Google Play 用のビルドでは本番の広告を使う
const mode = process.env.ADMOB_MODE === 'production' ? 'production' : 'test';
fs.writeFileSync(path.join(out, 'src', 'ads-config.js'), `// ビルド時に生成\nwindow.AD_MODE = '${mode}';\n`);
// タイトル画面に出すバージョン（CI では VERSION_NAME / VERSION_CODE を使う）
const version = process.env.VERSION_CODE
  ? `v${process.env.VERSION_NAME || require('../package.json').version} (build ${process.env.VERSION_CODE})`
  : 'dev';
fs.writeFileSync(path.join(out, 'src', 'build-info.js'), `// ビルド時に生成\nwindow.APP_VERSION = '${version}';\n`);
// アプリに入れるときは、Web 版だけの要素（撮影・テスト用の window.__game など）をファイルから取り除く
const app = process.argv.includes('--app');
if (app) {
  const strip = (file) => {
    const f = path.join(out, file);
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    const kept = [];
    let skip = false;
    for (const l of lines) {
      if (l.includes('@web-only-start')) { skip = true; continue; }
      if (l.includes('@web-only-end')) { skip = false; continue; }
      if (!skip && !l.includes('@web-only')) kept.push(l);
    }
    if (kept.length === lines.length) throw new Error(`@web-only not found in ${file}`);
    fs.writeFileSync(f, kept.join('\n'));
  };
  strip('src/game/game.js');
  strip('src/main.js');
  strip('index.html');
  // アプリ版には「Google Play で手に入れよう」の文言を入れない（iOS 審査で他ストアに触れないため）
  const langDir = path.join(out, 'src', 'game', 'lang');
  for (const f of fs.readdirSync(langDir)) {
    const fp = path.join(langDir, f);
    fs.writeFileSync(fp, fs.readFileSync(fp, 'utf8').split('\n').filter((l) => !l.includes("'store.play'")).join('\n'));
  }
}
console.log(`built web assets into www/ (${app ? 'app' : 'web'}, ads: ${mode}, version: ${version})`);
