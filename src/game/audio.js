// WebAudio による合成効果音 (外部音源なし)
let ctx = null, master = null, ambient = null, muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch (e) { return; }
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.8;
  return muted;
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
  o.start(t); o.stop(t + a + dur + 0.05);
  return o;
}
// 距離による減衰
const att = (d) => Math.max(0.08, Math.min(1, 25 / Math.max(d, 1)));

export const sfx = {
  release() { // 弦音
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 0.18, 'triangle', 190, 120, 0.35);
    tone(t, 0.09, 'sine', 900, 400, 0.08);
    noise(t, 0.08, 'bandpass', 1800, 1.2, 0.25);
    noise(t + 0.02, 0.35, 'bandpass', 2600, 2.5, 0.06, 0.05); // 風切り
  },
  nock() {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.04, 'highpass', 3000, 0.7, 0.05);
    tone(t + 0.25, 0.5, 'sine', 70, 90, 0.05, 0.3); // 弓を引く軋み
    noise(t + 0.25, 0.5, 'bandpass', 600, 8, 0.03, 0.3);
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
  chime() {
    if (!ctx) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.09, 0.8, 'sine', f, f, 0.06, 0.01));
  },
  empty() {
    if (!ctx) return;
    tone(ctx.currentTime, 0.05, 'square', 220, 200, 0.03);
  },
  /** 風と森の環境音 (風の強さ 0..1) */
  ambient(wind) {
    if (!ctx) return;
    if (!ambient) {
      const s = ctx.createBufferSource();
      s.buffer = nb(); s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
      const g = ctx.createGain(); g.gain.value = 0;
      s.connect(f).connect(g).connect(master);
      s.start();
      ambient = { f, g, birdT: 0 };
    }
    const t = ctx.currentTime;
    ambient.g.gain.setTargetAtTime(0.015 + wind * 0.07, t, 0.5);
    ambient.f.frequency.setTargetAtTime(300 + wind * 900, t, 0.5);
    // ときどき小鳥 (カラ類) のさえずり
    if (t > ambient.birdT) {
      ambient.birdT = t + 4 + Math.random() * 9;
      const base = 3200 + Math.random() * 1500;
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) tone(t + i * 0.16, 0.09, 'sine', base, base * 0.8, 0.012, 0.01);
    }
  },
  stopAmbient() { if (ambient) ambient.g.gain.setTargetAtTime(0, ctx.currentTime, 0.3); },
};
