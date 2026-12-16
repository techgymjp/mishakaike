// WebAudio による合成効果音 (外部音源なし)
//
// 効果音は下の「レシピ」(発振器・フィルタ・残響の組み合わせ) で作るが、プレイ中にその場で合成すると
// 3D 描画と重なってスマホでは音声処理が追いつかず音がビリつく。そこでゲーム開始前の読み込み中に
// OfflineAudioContext で全部を音声データ (AudioBuffer) に書き出しておき、プレイ中はそれを鳴らすだけにする。
let ctx = null, master = null, ambient = null, muted = false, reverbIn = null;
let live = null; // 実際に音を出す AudioContext とその出力 (ctx / master はオフライン書き出し中だけ差し替わる)

export function initAudio() {
  if (live) { if (live.ctx.state === 'suspended') live.ctx.resume(); return; }
  let c;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    try { c = new AC({ latencyHint: 'playback' }); } catch (e) { c = new AC(); }
  } catch (e) { return; }
  const m = c.createGain();
  m.gain.value = muted ? 0 : 0.8;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  m.connect(comp).connect(c.destination);
  live = { ctx: c, master: m };
  ctx = c; master = m; reverbIn = null; // その場で鳴らす音 (環境音など) には重い残響をかけない
  NB = null;
}

/** 音楽モジュール用: AudioContext と出力先 */
export function getAudio() { return live ? { ctx: live.ctx, master: live.master } : null; }

export function toggleMute() {
  muted = !muted;
  if (live) live.master.gain.value = muted ? 0 : 0.8;
  return muted;
}

// ---------------------------------------------------------------- 書き出し (読み込み中に 1 回だけ)
const SR = 44100; // 効果音のサンプリング周波数 (モノラル)
let IR = null;    // 山の池の響き (残響) — 合成したインパルス応答
function makeIR(rate, sec, curve, ch = 2) {
  const len = Math.floor(rate * sec);
  const ir = new AudioBuffer({ length: len, sampleRate: rate, numberOfChannels: ch });
  for (let c = 0; c < ch; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, curve) * (i < 400 ? i / 400 : 1);
  }
  return ir;
}
/** 末尾を短くフェードアウトして、切れ目のプツッという音を防ぐ */
function fadeTail(buf, sec = 0.08) {
  const n = Math.min(buf.length, Math.floor(buf.sampleRate * sec));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[buf.length - 1 - i] *= i / n;
  }
  return buf;
}
/** レシピ fn を、残響込みで dur 秒の音声データに書き出す */
async function bake(fn, dur, reverbAmt = 0.5) {
  const oc = new OfflineAudioContext(1, Math.ceil(SR * dur), SR);
  const m = oc.createGain();
  m.connect(oc.destination);
  const saved = [ctx, master, reverbIn, NB];
  ctx = oc; master = m; NB = NOISE;
  if (reverbAmt > 0) {
    const conv = oc.createConvolver();
    conv.buffer = IR;
    reverbIn = oc.createGain();
    reverbIn.gain.value = reverbAmt;
    reverbIn.connect(conv).connect(m);
  } else reverbIn = null;
  try { fn(); } finally { [ctx, master, reverbIn, NB] = saved; }
  return fadeTail(await oc.startRendering());
}

const BUF = {};   // 名前 → 書き出した音声データ (ばらつきのある音は複数)
let NOISE = null;
let ready = null;
/** ゲーム開始前に呼ぶ。全部の効果音を音声データにする */
export function preloadAudio() {
  if (ready) return ready;
  ready = (async () => {
    if (typeof OfflineAudioContext === 'undefined') return;
    NOISE = new AudioBuffer({ length: SR * 2, sampleRate: SR, numberOfChannels: 1 });
    { const d = NOISE.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    IR = makeIR(SR, 3.2, 3.2);
    const jobs = [];
    const add = (name, dur, fn, variants = 1, rv = 0.5) => {
      BUF[name] = [];
      for (let v = 0; v < variants; v++) jobs.push(bake(fn, dur, rv).then((b) => BUF[name].push(b)));
    };
    for (const [name, [dur, variants]] of Object.entries(SFX_LEN)) add(name, dur, () => gen[name](1), variants);
    add('click', 0.5, () => gen.click(), 1, 0);
    add('empty', 0.2, () => gen.empty(), 1, 0);
    for (const [name, dur, variants] of [['tit', 2.4, 3], ['uguisu', 3.2, 2], ['shrike', 1.6, 2], ['crow', 2.2, 3], ['cricket', 0.8, 3]]) {
      add('bird_' + name, dur, () => birds[name](0, 1), variants, 0.35);
    }
    await Promise.all(jobs);
  })().catch((e) => { console.warn('audio preload failed', e); });
  return ready;
}
// 書き出す効果音: 名前 → [長さ (残響の余韻込み) 秒, ばらつきの数]
const SFX_LEN = {
  release: [2.6, 2], draw: [2.2, 2], nock: [1.4, 2], thud: [1.6, 2], hit: [2.4, 2], splash: [1.8, 2],
  plunge: [3.0, 2], alarm: [1.8, 2], hooves: [2.4, 3], neigh: [3.0, 1], charge: [3.6, 1], beam: [2.4, 1],
  beamPass: [2.2, 1], beamHit: [3.2, 1], paddle: [1.8, 3], fanfare: [5.6, 1], chime: [2.6, 1],
};
/** 書き出した音を鳴らす (なければ false) */
function play(name, gain = 1, rate = 1) {
  const list = BUF[name];
  if (!live || !list || !list.length) return false;
  const c = live.ctx;
  const s = c.createBufferSource();
  s.buffer = list[Math.floor(Math.random() * list.length)];
  s.playbackRate.value = rate;
  if (gain !== 1) {
    const g = c.createGain(); g.gain.value = gain;
    s.connect(g).connect(live.master);
  } else s.connect(live.master);
  s.start();
  return true;
}

function noiseBuf(sec = 1) {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
let NB = null;
const nb = () => (NB ??= noiseBuf(2));

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function noise(t, dur, type, freq, q, peak, a = 0.005, out = master) {
  const s = ctx.createBufferSource();
  s.buffer = nb();
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, a, peak, dur);
  s.connect(f).connect(g).connect(out);
  if (reverbIn && out === master) g.connect(reverbIn);
  s.start(t, Math.random()); s.stop(t + a + dur + 0.05);
  return { s, f, g };
}
function tone(t, dur, type, f0, f1, peak, a = 0.005, out = master) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  env(g, t, a, peak, dur);
  o.connect(g).connect(out);
  if (reverbIn && out === master) g.connect(reverbIn);
  o.start(t); o.stop(t + a + dur + 0.05);
  return o;
}
// 距離による減衰
const att = (d) => Math.max(0.08, Math.min(1, 25 / Math.max(d, 1)));

const gen = {
  release() { // 弦音: 弦が鳴る「ビィン」+ 弓の反動 + 矢の風切り
    if (!ctx) return;
    const t = ctx.currentTime;
    string(t, 98, 0.9, 0.5); // 弦の振動 (撥弦)
    string(t, 147, 0.5, 0.18);
    tone(t, 0.16, 'sine', 140, 55, 0.45, 0.002); // 弓の反動 (低い衝撃)
    noise(t, 0.05, 'bandpass', 1200, 0.8, 0.35, 0.001); // 弦が籠手を打つ音
    noise(t, 0.012, 'highpass', 4000, 0.7, 0.25, 0.001); // 「パン」という破裂
    // 矢の風切り: 高い音から遠ざかって低く
    const w = noise(t + 0.02, 0.7, 'bandpass', 3400, 3, 0.14, 0.02);
    w.f.frequency.setValueAtTime(3400, t + 0.02);
    w.f.frequency.exponentialRampToValueAtTime(700, t + 0.7);
  },
  draw() { // 弓を引き絞る: 木と弦の軋み
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noise(t, 0.55, 'bandpass', 420, 9, 0.05, 0.25);
    n.f.frequency.setValueAtTime(380, t);
    n.f.frequency.linearRampToValueAtTime(620, t + 0.7);
    for (let i = 0; i < 7; i++) noise(t + 0.08 + i * 0.07 + Math.random() * 0.03, 0.03, 'bandpass', 900 + Math.random() * 500, 6, 0.025, 0.004); // 軋み
    tone(t + 0.05, 0.6, 'sawtooth', 62, 75, 0.012, 0.25);
  },
  nock() { // 矢を番える「カチッ」
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.03, 'highpass', 2500, 0.7, 0.08, 0.001);
    noise(t + 0.03, 0.05, 'bandpass', 1800, 2, 0.04, 0.002); // 矢羽が擦れる
  },
  thud(d) { // 地面に刺さる
    if (!ctx) return;
    const t = ctx.currentTime, k = att(d);
    tone(t, 0.12, 'sine', 140, 60, 0.25 * k);
    noise(t, 0.06, 'lowpass', 900, 0.8, 0.12 * k);
  },
  hit(d) {
    if (!ctx) return;
    const t = ctx.currentTime, k = att(d) * 1.4;
    tone(t, 0.16, 'sine', 110, 55, 0.35 * k);
    noise(t, 0.08, 'lowpass', 600, 1, 0.2 * k);
    tone(t + 0.05, 0.5, 'sine', 660, 990, 0.06, 0.02); // 命中の合図
    tone(t + 0.12, 0.6, 'sine', 990, 1320, 0.05, 0.02);
  },
  splash(d) {
    if (!ctx) return;
    const t = ctx.currentTime, k = att(d);
    noise(t, 0.3, 'bandpass', 1400, 0.9, 0.22 * k, 0.003);
    tone(t + 0.02, 0.08, 'sine', 900, 1600, 0.05 * k);
  },
  plunge(d, big = 1) { // 獣が池に落ちる「ジャボン」
    if (!ctx) return;
    const t = ctx.currentTime, k = att(d) * 1.6 * big;
    tone(t, 0.25, 'sine', 160, 50, 0.4 * k, 0.004); // 重い着水
    noise(t, 0.55, 'lowpass', 900, 0.7, 0.5 * k, 0.004); // ザブン
    noise(t + 0.03, 0.9, 'bandpass', 2200, 0.8, 0.2 * k, 0.02); // しぶき
    for (let i = 0; i < 5; i++) tone(t + 0.25 + i * 0.09 + Math.random() * 0.05, 0.08, 'sine', 380 + Math.random() * 300, 900 + Math.random() * 500, 0.06 * k, 0.01); // 泡
  },
  alarm(d) { // ニホンジカの警戒声「ピャッ」
    if (!ctx) return;
    const t = ctx.currentTime, k = att(d) * 2;
    tone(t, 0.22, 'sine', 2100, 1500, 0.12 * k, 0.01);
    tone(t, 0.22, 'sine', 4200, 3000, 0.03 * k, 0.01);
  },
  hooves(d, n = 6) {
    if (!ctx) return;
    const t = ctx.currentTime, k = att(d);
    for (let i = 0; i < n; i++) noise(t + i * 0.13 + Math.random() * 0.03, 0.05, 'lowpass', 300, 1, 0.12 * k);
  },
  neigh(d) { // 白馬のいななき (簡易)
    if (!ctx) return;
    const t = ctx.currentTime, k = att(d) * 2;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(700, t);
    o.frequency.linearRampToValueAtTime(1100, t + 0.25);
    o.frequency.linearRampToValueAtTime(500, t + 1.1);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 22;
    const lg = ctx.createGain(); lg.gain.value = 60;
    lfo.connect(lg).connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 2;
    const g = ctx.createGain(); env(g, t, 0.05, 0.08 * k, 1.1);
    o.connect(f).connect(g).connect(master);
    o.start(t); lfo.start(t); o.stop(t + 1.3); lfo.stop(t + 1.3);
  },
  charge(d) { // 白馬が光を溜める
    if (!ctx) return;
    const t = ctx.currentTime, k = Math.max(0.35, att(d) * 2);
    tone(t, 1.7, 'sine', 220, 880, 0.06 * k, 1.2);
    tone(t, 1.7, 'sine', 331, 1320, 0.03 * k, 1.2);
    noise(t, 1.7, 'bandpass', 3000, 6, 0.02 * k, 1.2);
  },
  beam() {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 0.5, 'sawtooth', 1400, 180, 0.07, 0.005);
    tone(t, 0.7, 'sine', 600, 90, 0.12, 0.005);
    noise(t, 0.6, 'bandpass', 2400, 1.5, 0.12, 0.005);
  },
  /** 光の玉が舟の横をかすめて飛び去る (高い音から低い音へ: ドップラー) */
  beamPass() {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 0.55, 'sine', 1900, 520, 0.08, 0.04);
    noise(t, 0.5, 'bandpass', 3200, 2, 0.1, 0.06);
  },
  beamHit() {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 0.9, 'sine', 90, 40, 0.4, 0.005);
    noise(t, 0.8, 'lowpass', 500, 0.7, 0.35, 0.005);
    tone(t + 0.05, 1.2, 'triangle', 1800, 600, 0.04, 0.01);
  },
  paddle() {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.35, 'bandpass', 700, 1.5, 0.04, 0.08);
  },
  fanfare() { // 白馬を射止めたとき
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 1.6, 'sine', 70, 35, 0.35, 0.005); // 低い響き
    noise(t, 2.5, 'highpass', 5000, 0.7, 0.05, 0.3); // きらめき
    const notes = [523, 659, 784, 1046, 1318, 1568];
    notes.forEach((f, i) => {
      tone(t + 0.15 + i * 0.08, 1.6, 'sine', f, f, 0.07, 0.01);
      tone(t + 0.15 + i * 0.08, 1.6, 'triangle', f * 2, f * 2, 0.015, 0.01);
    });
    // 最後に和音
    [1046, 1318, 1568, 2093].forEach((f) => tone(t + 0.8, 2.6, 'sine', f, f, 0.045, 0.05));
    for (let i = 0; i < 14; i++) tone(t + 0.6 + Math.random() * 1.8, 0.25, 'sine', 2500 + Math.random() * 2500, 2400, 0.012, 0.005);
  },
  chime() {
    if (!ctx) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.09, 0.8, 'sine', f, f, 0.06, 0.01));
  },
  empty() {
    if (!ctx) return;
    tone(ctx.currentTime, 0.05, 'square', 220, 200, 0.03);
  },
  /** 環境音: 風・舟べりの水音・季節と時刻の生き物 (風 0..1, 季節, 時刻, 舟の速さ) */
  ambient(wind, season = 'lateAutumn', hour = 12, boatSpeed = 0) {
    if (!ctx) return;
    if (!ambient) {
      const mk = (type, freq) => {
        const s = ctx.createBufferSource();
        s.buffer = nb(); s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
        const g = ctx.createGain(); g.gain.value = 0;
        s.connect(f).connect(g).connect(master);
        s.start();
        return { f, g };
      };
      const w = mk('lowpass', 500); // 風
      const lap = mk('lowpass', 260); // 舟べりを打つ水
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.55;
      const lg = ctx.createGain(); lg.gain.value = 0;
      lfo.connect(lg).connect(lap.g.gain); lfo.start();
      ambient = { w, lap, lg, birdT: ctx.currentTime + 2, bugT: 0, on: true };
    }
    const t = ctx.currentTime;
    const A = ambient;
    A.w.g.gain.setTargetAtTime(0.012 + wind * 0.07, t, 0.5);
    A.w.f.frequency.setTargetAtTime(300 + wind * 900, t, 0.5);
    const lapAmt = 0.008 + wind * 0.03 + Math.min(boatSpeed, 4) * 0.008;
    A.lap.g.gain.setTargetAtTime(lapAmt, t, 0.4);
    A.lg.gain.setTargetAtTime(lapAmt * 0.8, t, 0.4);
    // 生き物の声
    const morning = hour < 9.5, evening = hour > 15.3;
    if (t > A.birdT) {
      A.birdT = t + (morning ? 3 : 6) + Math.random() * (season === 'winter' ? 16 : 9);
      const r = Math.random();
      if (season === 'spring' && r < 0.45) bird('uguisu', t);
      else if (season === 'winter') { if (r < 0.5) bird('crow', t); else bird('tit', t, 0.6); }
      else if ((season === 'autumn' || season === 'lateAutumn') && r < 0.25) bird('shrike', t);
      else if (evening && r < 0.35) bird('crow', t);
      else bird('tit', t, 1);
    }
    // 秋の夕暮れは虫の声
    if ((season === 'autumn' || season === 'lateAutumn') && evening && t > A.bugT) {
      A.bugT = t + 0.6 + Math.random() * 1.2;
      bird('cricket', t);
    }
  },
  stopAmbient() {
    if (!ambient || !live) return;
    const t = ctx.currentTime;
    for (const g of [ambient.w.g, ambient.lap.g, ambient.lg]) g.gain.setTargetAtTime(0, t, 0.3);
  },
  click() {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 0.25, 'sine', 1320, 1320, 0.03, 0.003);
    tone(t + 0.04, 0.3, 'sine', 1980, 1980, 0.015, 0.003);
  },
};

// 鳴らす側。書き出し済みならそれを鳴らし、まだなら (読み込み直後など) その場で合成する
const fallback = (name, ...a) => { if (live) { ctx = live.ctx; master = live.master; gen[name](...a); } };
export const sfx = {
  release: () => play('release') || fallback('release'),
  draw: () => play('draw') || fallback('draw'),
  nock: () => play('nock') || fallback('nock'),
  thud: (d) => play('thud', att(d)) || fallback('thud', d),
  hit: (d) => play('hit', att(d)) || fallback('hit', d),
  splash: (d) => play('splash', att(d)) || fallback('splash', d),
  plunge: (d, big = 1) => play('plunge', att(d) * big) || fallback('plunge', d, big),
  alarm: (d) => play('alarm', att(d), 0.96 + Math.random() * 0.08) || fallback('alarm', d),
  hooves: (d) => play('hooves', att(d)) || fallback('hooves', d),
  neigh: (d) => play('neigh', att(d)) || fallback('neigh', d),
  charge: (d) => play('charge', Math.max(0.35, att(d) * 2) / 2) || fallback('charge', d),
  beam: () => play('beam') || fallback('beam'),
  beamPass: () => play('beamPass') || fallback('beamPass'),
  beamHit: () => play('beamHit') || fallback('beamHit'),
  paddle: () => play('paddle', 1, 0.92 + Math.random() * 0.16) || fallback('paddle'),
  fanfare: () => play('fanfare') || fallback('fanfare'),
  chime: () => play('chime') || fallback('chime'),
  empty: () => play('empty') || fallback('empty'),
  click: () => play('click') || fallback('click'),
  ambient: (...a) => { if (live) { ctx = live.ctx; master = live.master; gen.ambient(...a); } },
  stopAmbient: () => gen.stopAmbient(),
};

// ---------------------------------------------------------------- 森の生き物
function bird(name, t, k = 1) { if (!play('bird_' + name, k)) birds[name](t, k); }
const birds = {
  tit(t, k) { // カラ類「ツツピー」
    const base = 3200 + Math.random() * 1200, n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      tone(t + i * 0.32, 0.07, 'sine', base * 1.15, base * 1.1, 0.012 * k, 0.005);
      tone(t + i * 0.32 + 0.1, 0.16, 'sine', base * 0.8, base * 0.78, 0.014 * k, 0.01);
    }
  },
  uguisu(t) { // ウグイス「ホーー ホケキョ」
    tone(t, 1.0, 'sine', 820, 900, 0.02, 0.15);
    tone(t + 1.25, 0.12, 'sine', 1500, 1700, 0.02, 0.01);
    tone(t + 1.42, 0.1, 'sine', 2100, 2300, 0.02, 0.01);
    tone(t + 1.58, 0.28, 'sine', 2700, 1900, 0.022, 0.01);
  },
  shrike(t) { // モズの高鳴き「キィキィキチキチ」
    for (let i = 0; i < 5; i++) tone(t + i * 0.13, 0.06, 'sawtooth', 2600 - i * 80, 2200, 0.006, 0.003);
  },
  crow(t) { // カラス「カァ」
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
      const o = tone(t + i * 0.45, 0.32, 'sawtooth', 620, 520, 0.012, 0.02);
      void o;
    }
  },
  cricket(t) { // 虫の声 (リーンリーン)
    const f = 3800 + Math.random() * 1200;
    for (let i = 0; i < 6; i++) tone(t + i * 0.045, 0.03, 'sine', f, f, 0.006, 0.003);
  },
};

/** 撥弦 (Karplus-Strong 風): 短いノイズを帰還ディレイで共鳴させる */
function string(t, f, dur, peak) {
  const src = ctx.createBufferSource();
  src.buffer = nb();
  const burst = ctx.createGain();
  burst.gain.setValueAtTime(1, t);
  burst.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
  const d = ctx.createDelay(0.1);
  d.delayTime.value = 1 / f;
  const fb = ctx.createGain();
  fb.gain.setValueAtTime(0.985, t);
  fb.gain.exponentialRampToValueAtTime(0.6, t + dur);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
  const out = ctx.createGain();
  out.gain.setValueAtTime(peak, t);
  out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(burst).connect(d);
  d.connect(lp).connect(fb).connect(d);
  lp.connect(out).connect(master);
  if (reverbIn) out.connect(reverbIn);
  src.start(t, Math.random()); src.stop(t + 0.05);
  setTimeout(() => { out.disconnect(); fb.disconnect(); }, (dur + 0.5) * 1000);
}
