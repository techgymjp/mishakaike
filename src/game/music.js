// BGM: その場で生成する和の音楽 (箏のつま弾き・尺八風の笛・持続音・太鼓)
// 景色 (季節・時間帯・靄) と場面 (タイトル・狩り・白馬・結果) で表情が変わる
import { getAudio } from './audio.js';

const YO = [0, 2, 5, 7, 9]; // 陽音階 (明るい・のどか)
const MIYAKO = [0, 1, 5, 7, 8]; // 都節 (陰音階・幽玄)
const ROOT = 146.83; // D3
const hz = (scale, deg, oct = 0) => {
  const n = scale.length;
  const o = Math.floor(deg / n) + oct;
  const i = ((deg % n) + n) % n;
  return ROOT * Math.pow(2, o + scale[i] / 12);
};

let A = null; // { ctx, bus, rev }
let on = true;
let timer = null;
let nextT = 0, step = 0;
const st = {
  scene: 'title', // title | play | horse | result
  scale: YO, tempo: 66, bright: 0.6, mist: 0.2,
  deg: 4, phraseLeft: 0, fluteT: 0, drone: null, vol: 0.55,
};

function voice(t, f, dur, peak, type = 'triangle', cutoff = 2400, dest) {
  const { ctx } = A;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  const fl = ctx.createBiquadFilter();
  fl.type = 'lowpass';
  fl.frequency.setValueAtTime(cutoff, t);
  fl.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * 0.25), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl).connect(g);
  g.connect(dest || A.bus);
  g.connect(A.rev);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** 箏のつま弾き: 基音 + 倍音、撥の当たりのノイズ */
function koto(t, f, peak = 0.06) {
  const dur = 1.6 + Math.random() * 0.8;
  voice(t, f, dur, peak, 'triangle', 1800 + st.bright * 2200);
  voice(t, f * 2, dur * 0.5, peak * 0.25, 'sine', 4000);
  voice(t, f * 3.01, dur * 0.25, peak * 0.1, 'sine', 5000);
}

/** 尺八風の笛: 下からすくい上げ、ビブラートと息の音 */
function flute(t, f, dur) {
  const { ctx } = A;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f * 0.94, t);
  o.frequency.linearRampToValueAtTime(f, t + 0.35);
  const vib = ctx.createOscillator();
  vib.frequency.value = 5;
  const vg = ctx.createGain();
  vg.gain.setValueAtTime(0, t);
  vg.gain.linearRampToValueAtTime(f * 0.012, t + dur * 0.6);
  vib.connect(vg).connect(o.frequency);
  const o2 = ctx.createOscillator(); // わずかな倍音
  o2.type = 'triangle';
  o2.frequency.setValueAtTime(f * 0.94, t);
  o2.frequency.linearRampToValueAtTime(f, t + 0.35);
  const g2 = ctx.createGain(); g2.gain.value = 0.18;
  const g = ctx.createGain();
  const pk = 0.045;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(pk, t + 0.4);
  g.gain.setValueAtTime(pk, t + dur * 0.7);
  g.gain.linearRampToValueAtTime(pk * 1.25, t + dur * 0.8); // 吹き込み
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); o2.connect(g2).connect(g);
  // 息
  const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = nb.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
  const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = f * 2; nf.Q.value = 3;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(0.02, t + 0.15);
  ng.gain.exponentialRampToValueAtTime(0.004, t + 0.6);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  ns.connect(nf).connect(ng).connect(g);
  g.connect(A.bus); g.connect(A.rev);
  for (const x of [o, o2, vib, ns]) { x.start(t); x.stop(t + dur + 0.1); }
}

/** 太鼓 (白馬の場面) */
function taiko(t, k = 1) {
  const { ctx } = A;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(95, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.35);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22 * k, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  o.connect(g); g.connect(A.bus); g.connect(A.rev);
  o.start(t); o.stop(t + 0.8);
}

/** 持続音 (根音と五度、ゆっくり呼吸するフィルタ) */
function startDrone() {
  const { ctx } = A;
  const g = ctx.createGain(); g.gain.value = 0;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 2;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
  const lg = ctx.createGain(); lg.gain.value = 220;
  lfo.connect(lg).connect(f.frequency);
  const oscs = [];
  for (const [mul, type, det] of [[0.5, 'sawtooth', -4], [0.5, 'sawtooth', 5], [0.75, 'triangle', 0], [1, 'sine', 2]]) {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = ROOT * mul; o.detune.value = det;
    const og = ctx.createGain(); og.gain.value = type === 'sawtooth' ? 0.25 : 0.5;
    o.connect(og).connect(f);
    o.start();
    oscs.push(o);
  }
  // 白馬の場面の高い緊張音
  const hi = ctx.createOscillator(); hi.type = 'sine'; hi.frequency.value = ROOT * 4 * Math.pow(2, 1 / 12);
  const trem = ctx.createOscillator(); trem.frequency.value = 6;
  const tg = ctx.createGain(); tg.gain.value = 0.5;
  const hg = ctx.createGain(); hg.gain.value = 0;
  trem.connect(tg).connect(hg.gain);
  hi.connect(hg).connect(A.bus);
  hi.start(); trem.start();
  f.connect(g); g.connect(A.bus); g.connect(A.rev);
  lfo.start();
  st.drone = { g, f, oscs, hg };
}

function setDroneMood(t) {
  if (!st.drone) return;
  const D = st.drone;
  const minor = st.scale === MIYAKO;
  D.oscs[2].frequency.setTargetAtTime(ROOT * (minor ? 0.75 : 0.75), t, 1);
  D.oscs[3].frequency.setTargetAtTime(ROOT * (minor ? Math.pow(2, 1 / 12) : 1), t, 2);
  const lvl = st.scene === 'horse' ? 0.045 : st.scene === 'play' ? 0.028 : 0.035;
  D.g.gain.setTargetAtTime(on ? lvl : 0, t, 1.5);
  D.f.frequency.setTargetAtTime(300 + st.bright * 500, t, 2);
  D.hg.gain.setTargetAtTime(on && st.scene === 'horse' ? 0.012 : 0, t, 1.2);
}

// 拍ごとに少し先まで音を予約する
function tick() {
  if (!A) return;
  const { ctx } = A;
  const beat = 60 / st.tempo;
  while (nextT < ctx.currentTime + 0.35) {
    if (on) schedule(nextT, beat);
    nextT += beat / 2; // 8分音符刻み
    step++;
  }
}

function schedule(t, beat) {
  const scene = st.scene;
  const swing = (step % 2 ? 0.06 : 0) * beat;
  t += swing;
  // 白馬: 太鼓の脈動
  if (scene === 'horse') {
    const s = step % 16;
    if (s === 0 || s === 6 || s === 10) taiko(t, s === 0 ? 1 : 0.6);
    if (s === 12 || s === 14) taiko(t, 0.35);
  }
  // 箏: 句 (フレーズ) と間 (休符)
  const density = scene === 'title' || scene === 'result' ? 0.32 : scene === 'horse' ? 0.5 : 0.4;
  if (st.phraseLeft <= 0) {
    if (Math.random() < 0.12 + density * 0.2) st.phraseLeft = 3 + Math.floor(Math.random() * 5);
  } else if (Math.random() < density + 0.35) {
    st.phraseLeft--;
    // 音階上を近い音へ歩く
    const r = Math.random();
    st.deg += r < 0.35 ? -1 : r < 0.7 ? 1 : r < 0.82 ? -2 : r < 0.94 ? 2 : 0;
    st.deg = Math.max(0, Math.min(11, st.deg));
    const f = hz(st.scale, st.deg, 0);
    koto(t, f, 0.05 + Math.random() * 0.02);
    // ときどき五度の重ね (合せ爪)
    if (Math.random() < 0.18) koto(t + 0.01, hz(st.scale, st.deg - 3, 0), 0.035);
    // 句の終わりは低い音で余韻
    if (st.phraseLeft === 0 && Math.random() < 0.6) koto(t + beat, hz(st.scale, 0, -1), 0.05);
  }
  // 笛: 間をおいて長い音
  if (t > st.fluteT && scene !== 'result') {
    st.fluteT = t + (scene === 'horse' ? 7 : 11) + Math.random() * 10;
    if (Math.random() < 0.75) {
      const d0 = [4, 5, 6, 7, 3][Math.floor(Math.random() * 5)];
      flute(t, hz(st.scale, d0, 1), 2.8 + Math.random() * 2);
      if (Math.random() < 0.5) flute(t + 3.4, hz(st.scale, d0 - 1, 1), 2.4);
    }
  }
}

export const music = {
  /** 最初のユーザー操作の後に呼ぶ */
  start() {
    const au = getAudio();
    if (!au || A) return;
    const bus = au.ctx.createGain();
    bus.gain.value = st.vol;
    bus.connect(au.master);
    const rev = au.ctx.createGain();
    rev.gain.value = 0.9;
    rev.connect(au.reverb);
    A = { ctx: au.ctx, bus, rev };
    nextT = au.ctx.currentTime + 0.2;
    startDrone();
    setDroneMood(au.ctx.currentTime);
    timer = setInterval(tick, 90);
  },
  /** 場面: title / play / horse / result */
  setScene(scene) {
    if (st.scene === scene) return;
    st.scene = scene;
    if (scene === 'horse') { st.scale = MIYAKO; st.tempo = 76; }
    else this.setScenery(st.sc || {});
    if (A) setDroneMood(A.ctx.currentTime);
  },
  /** 景色に合わせて音階・速さ・明るさを変える */
  setScenery(sc) {
    st.sc = sc;
    const misty = (sc.fog ?? 0) > 0.38;
    const dusk = (sc.hour ?? 12) > 15.8 || (sc.hour ?? 12) < 7;
    // 靄・夕暮れ・初冬は都節 (幽玄)、それ以外は陽音階 (のどか)
    if (st.scene !== 'horse') st.scale = misty || dusk || sc.season === 'winter' ? MIYAKO : YO;
    st.tempo = st.scene === 'horse' ? 76 : sc.season === 'spring' ? 72 : sc.season === 'winter' ? 54 : 62;
    st.bright = sc.season === 'spring' ? 0.8 : sc.season === 'autumn' ? 0.65 : sc.season === 'winter' ? 0.3 : 0.45;
    if (A) setDroneMood(A.ctx.currentTime);
  },
  /** 白馬を射止めた: 明るい和音で結ぶ */
  triumph() {
    if (!A || !on) return;
    const t = A.ctx.currentTime + 0.05;
    [0, 2, 4, 5, 7, 9].forEach((d, i) => koto(t + i * 0.09, hz(YO, d, 0), 0.06));
    flute(t + 0.6, hz(YO, 7, 1), 3.5);
  },
  toggle() {
    on = !on;
    if (A) {
      A.bus.gain.setTargetAtTime(on ? st.vol : 0, A.ctx.currentTime, 0.3);
      setDroneMood(A.ctx.currentTime);
    }
    try { localStorage.setItem('mishaka_bgm', on ? '1' : '0'); } catch (e) { /* noop */ }
    return on;
  },
  get on() { return on; },
};
try { if (localStorage.getItem('mishaka_bgm') === '0') on = false; } catch (e) { /* noop */ }
void timer;
