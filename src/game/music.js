// BGM: 幻想的な曲をその場で演奏する
// ゆっくりした和音の流れ (柔らかなパッド) の上に、鈴のようなアルペジオと笛の旋律。
// 長い残響とこだま (ディレイ) で、靄のかかった水面のような響きにする。
// 穏やかな景色では長調、靄・夕暮れ・初冬・白馬の場面では短調の進行になる。
import { getAudio } from './audio.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// 和音進行 (1 和音 = 8 拍)。MIDI ノート番号
const PROG = {
  calm: [ // Dmaj9 → Bm11 → Gmaj9 → Asus4→A
    { pad: [50, 57, 61, 64, 66], bass: 38, arp: [62, 66, 69, 73, 76] },
    { pad: [47, 54, 57, 62, 64], bass: 35, arp: [59, 62, 66, 69, 74] },
    { pad: [43, 50, 54, 57, 59], bass: 31, arp: [55, 59, 62, 66, 71] },
    { pad: [45, 52, 57, 62, 64], bass: 33, arp: [57, 62, 64, 69, 74], resolve: [45, 52, 57, 61, 64] },
  ],
  mist: [ // Dm9 → B♭maj7 → Gm9 → Asus4→A
    { pad: [50, 57, 60, 64, 65], bass: 38, arp: [62, 65, 69, 72, 76] },
    { pad: [46, 53, 57, 62, 65], bass: 34, arp: [58, 62, 65, 69, 74] },
    { pad: [43, 50, 53, 57, 58], bass: 31, arp: [55, 58, 62, 65, 70] },
    { pad: [45, 52, 57, 62, 64], bass: 33, arp: [57, 62, 64, 69, 76], resolve: [45, 52, 57, 61, 64] },
  ],
};

// 旋律 (各 32 拍 = 和音 4 つ分)。[ノート or null(休符), 拍数]
const MEL = {
  calm: [
    [[78, 2], [76, 1], [74, 1], [69, 3], [null, 1],
     [71, 2], [74, 2], [76, 3], [null, 1],
     [78, 1.5], [81, 0.5], [78, 1], [76, 1], [74, 3], [null, 1],
     [76, 2], [69, 2], [71, 1], [74, 1], [76, 2]],
    [[81, 3], [78, 1], [76, 2], [74, 2],
     [76, 1], [78, 1], [74, 2], [71, 4],
     [74, 2], [76, 1], [78, 1], [81, 2], [83, 2],
     [81, 4], [null, 4]],
  ],
  mist: [
    [[69, 2], [72, 1], [74, 1], [76, 3], [null, 1],
     [77, 2], [76, 1], [74, 1], [69, 3], [null, 1],
     [70, 2], [69, 1], [67, 1], [65, 2], [67, 2],
     [69, 4], [76, 2], [74, 2]],
    [[74, 2], [77, 2], [76, 1], [74, 1], [72, 2],
     [74, 4], [69, 2], [null, 2],
     [67, 1], [69, 1], [70, 2], [74, 2], [72, 2],
     [73, 4], [null, 4]],
  ],
};

let A = null;
let on = true;
let nextBeat = 0, beatT = 0;
const st = { scene: 'title', mood: 'calm', tempo: 58, sc: {}, vol: 0.5, cycle: 0, voice: 0 };

// ---------------------------------------------------------------- 楽器
function env(g, t, a, peak, hold, rel) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.setValueAtTime(peak, t + a + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
}
function pan(x, ctx = A.ctx) {
  const p = ctx.createStereoPanner();
  p.pan.value = x;
  return p;
}

/** 柔らかなパッド: わずかにずらした三角波を重ね、ゆっくり立ち上がる */
function pad(t, notes, dur, level) {
  const { ctx } = A;
  notes.forEach((m, i) => {
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = mtof(m);
      o.detune.value = det + (Math.random() - 0.5) * 3;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(500, t);
      f.frequency.linearRampToValueAtTime(1100 + st.bright * 700, t + dur * 0.5);
      f.frequency.linearRampToValueAtTime(600, t + dur + 2.5);
      const g = ctx.createGain();
      env(g, t, 2.2, level / notes.length, dur - 1.8, 3.2);
      const p = pan((i / (notes.length - 1) - 0.5) * 0.8 + det * 0.02);
      o.connect(f).connect(g).connect(p);
      p.connect(A.bus);
      p.connect(A.verb);
      o.start(t); o.stop(t + dur + 4);
    }
  });
}

/** 低い支え */
function bass(t, m, dur) {
  const { ctx } = A;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.value = mtof(m);
  const g = ctx.createGain();
  env(g, t, 1.5, 0.07, dur - 1.2, 2.5);
  o.connect(g).connect(A.bus);
  o.start(t); o.stop(t + dur + 3);
}

/** 鈴・オルゴールのような音 (正弦波 + 非整数倍音、長い余韻) */
function bell(t, m, level, x = 0) {
  const { ctx } = A;
  const f = mtof(m);
  const p = pan(x);
  for (const [mul, k, d] of [[1, 1, 3.2], [2.0, 0.25, 1.6], [2.76, 0.12, 0.9], [5.4, 0.05, 0.4]]) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * mul;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level * k, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(p);
    o.start(t); o.stop(t + d + 0.05);
  }
  p.connect(A.bus);
  p.connect(A.echo);
  p.connect(A.verb);
}

/** 笛: なめらかに音をつなぎ、伸ばすと揺れが深くなる */
function flute(t, m, dur, level) {
  const { ctx } = A;
  const f = mtof(m);
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f * 0.985, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.12);
  const o2 = ctx.createOscillator();
  o2.type = 'triangle';
  o2.frequency.setValueAtTime(f * 0.985, t);
  o2.frequency.exponentialRampToValueAtTime(f, t + 0.12);
  const vib = ctx.createOscillator();
  vib.frequency.value = 4.6;
  const vg = ctx.createGain();
  vg.gain.setValueAtTime(0, t);
  vg.gain.linearRampToValueAtTime(0, t + Math.min(0.5, dur * 0.4));
  vg.gain.linearRampToValueAtTime(f * 0.007, t + dur);
  vib.connect(vg);
  vg.connect(o.frequency); vg.connect(o2.frequency);
  const g2 = ctx.createGain(); g2.gain.value = 0.12;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
  const g = ctx.createGain();
  const rel = Math.min(1.2, dur * 0.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(level, t + 0.18);
  g.gain.setValueAtTime(level, t + Math.max(0.2, dur - 0.15));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
  o.connect(g); o2.connect(g2).connect(g);
  g.connect(lp);
  lp.connect(A.bus); lp.connect(A.echo); lp.connect(A.verb);
  for (const x of [o, o2, vib]) { x.start(t); x.stop(t + dur + rel + 0.1); }
}

/** 白馬の場面: 遠い鼓動のような低い太鼓 */
function heartbeat(t, k) {
  const { ctx } = A;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(70, t);
  o.frequency.exponentialRampToValueAtTime(38, t + 0.4);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16 * k, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
  o.connect(g).connect(A.bus);
  g.connect(A.verb);
  o.start(t); o.stop(t + 1);
}

/** 高いきらめき (白馬・射止めた時) */
function shimmer(t, dur, level) {
  const { ctx } = A;
  for (const m of [86, 93, 98]) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = mtof(m);
    const tr = ctx.createOscillator(); tr.frequency.value = 5 + Math.random() * 3;
    const tg = ctx.createGain(); tg.gain.value = level * 0.5;
    const g = ctx.createGain();
    env(g, t, dur * 0.4, level, dur * 0.2, dur * 0.4);
    tr.connect(tg).connect(g.gain);
    o.connect(g); g.connect(A.verb); g.connect(A.echo);
    o.start(t); tr.start(t); o.stop(t + dur + 0.1); tr.stop(t + dur + 0.1);
  }
}

// ---------------------------------------------------------------- 演奏
// 拍の位置を進めながら、少し先まで音を予約する
function tick() {
  if (!A) return;
  const now = A.ctx.currentTime;
  const spb = 60 / st.tempo;
  while (beatT < now + 0.4) {
    if (on) playBeat(nextBeat, beatT, spb);
    nextBeat += 0.5;
    beatT += spb / 2;
  }
}

function playBeat(b, t, spb) {
  const inCycle = b % 32; // 1 周期 = 32 拍 (和音 4 つ)
  const ci = Math.floor(inCycle / 8);
  if (inCycle === 0) {
    st.cycle++;
    // 場面に応じて長調/短調を周期の頭で切り替える
    st.mood = st.scene === 'horse' || st.misty ? 'mist' : 'calm';
  }
  const prog = PROG[st.mood];
  const ch = prog[ci];
  const quiet = st.scene === 'title' || st.scene === 'result';
  // 和音
  if (inCycle % 8 === 0) {
    const dur = spb * 8;
    if (ch.resolve) {
      pad(t, ch.pad, dur * 0.5, 0.11);
      pad(t + dur * 0.5, ch.resolve, dur * 0.5, 0.11);
    } else pad(t, ch.pad, dur, 0.11);
    bass(t, ch.bass, dur);
  }
  // アルペジオ: 8 分音符で和音の音を上下に (ときどき休む)
  const pattern = [0, 2, 4, 3, 1, 3, 2, 4, 0, 3, 4, 2, 1, 2, 3, 4];
  const ai = Math.round(inCycle * 2) % 16;
  const arpOn = st.scene === 'horse' ? Math.random() < 0.85 : Math.random() < (quiet ? 0.55 : 0.7);
  if (arpOn && !(ai % 8 === 7 && Math.random() < 0.5)) {
    const tones = ch.resolve && inCycle % 8 >= 4 ? ch.resolve.map((m) => m + 12) : ch.arp;
    const m = tones[pattern[ai] % tones.length] + (ai >= 12 && Math.random() < 0.3 ? 12 : 0);
    bell(t, m, (ai % 4 === 0 ? 0.05 : 0.032) * (quiet ? 0.8 : 1), Math.sin(b * 1.3) * 0.6);
  }
  // 旋律: 2 周期に 1 度、休む周期を挟む (A → B → 休み …)
  const phraseIdx = st.cycle % 3;
  if (phraseIdx < 2) {
    const mel = MEL[st.mood][phraseIdx];
    let pos = 0;
    for (const [m, len] of mel) {
      if (Math.abs(pos - inCycle) < 0.01 && m !== null) {
        const level = quiet ? 0.045 : 0.06;
        flute(t, m, len * spb * 0.96, level);
        // 高い声部を鈴でそっと重ねる
        if (len >= 2 && Math.random() < 0.35) bell(t, m + 12, 0.02, -0.3);
      }
      pos += len;
    }
  }
  // 白馬: 遠い鼓動ときらめき
  if (st.scene === 'horse') {
    if (inCycle % 4 === 0) heartbeat(t, 1);
    if (inCycle % 4 === 0.5) heartbeat(t, 0.55);
    if (inCycle % 16 === 8) shimmer(t, spb * 6, 0.012);
  }
}

// ---------------------------------------------------------------- 公開
export const music = {
  /** 最初のユーザー操作の後に呼ぶ */
  start() {
    const au = getAudio();
    if (!au || A) return;
    const ctx = au.ctx;
    const bus = ctx.createGain();
    bus.gain.value = on ? st.vol : 0;
    bus.connect(au.master);
    // 長い残響 (5.5 秒、ステレオ)
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 5.5);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6) * Math.min(1, i / 1200);
    }
    conv.buffer = ir;
    const verb = ctx.createGain();
    verb.gain.value = 0.55;
    const verbLp = ctx.createBiquadFilter(); verbLp.type = 'lowpass'; verbLp.frequency.value = 4200;
    verb.connect(verbLp).connect(conv).connect(bus);
    // こだま (左右に跳ねるディレイ)
    const echo = ctx.createGain();
    echo.gain.value = 0.35;
    const dl = ctx.createDelay(2), dr = ctx.createDelay(2);
    const spb = 60 / st.tempo;
    dl.delayTime.value = spb * 0.75; dr.delayTime.value = spb * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.42;
    const elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 2400;
    const pl = pan(-0.7, ctx), pr = pan(0.7, ctx);
    echo.connect(dl);
    dl.connect(elp).connect(pl); pl.connect(bus); pl.connect(verb);
    elp.connect(dr); dr.connect(pr); pr.connect(bus);
    dr.connect(fb).connect(dl);
    A = { ctx, bus, verb, echo };
    beatT = ctx.currentTime + 0.3;
    nextBeat = 0;
    setInterval(tick, 80);
  },
  /** 場面: title / play / horse / result */
  setScene(scene) {
    if (st.scene === scene) return;
    st.scene = scene;
    if (scene === 'horse' && A) shimmer(A.ctx.currentTime + 0.05, 4, 0.015);
  },
  /** 景色に合わせて調と明るさを変える */
  setScenery(sc) {
    st.sc = sc;
    const hour = sc.hour ?? 12;
    st.misty = (sc.fog ?? 0) > 0.38 || hour > 15.8 || hour < 7 || sc.season === 'winter';
    st.bright = sc.season === 'spring' ? 0.9 : sc.season === 'autumn' ? 0.7 : sc.season === 'winter' ? 0.3 : 0.5;
  },
  /** 白馬を射止めた: 光が昇るような上行アルペジオ */
  triumph() {
    if (!A || !on) return;
    const t = A.ctx.currentTime + 0.05;
    [62, 66, 69, 73, 74, 78, 81, 85, 86].forEach((m, i) => bell(t + i * 0.11, m, 0.05, (i / 8 - 0.5) * 1.2));
    shimmer(t + 0.3, 4, 0.02);
    pad(t, [50, 57, 61, 64, 66, 69], 5, 0.12);
  },
  toggle() {
    on = !on;
    if (A) A.bus.gain.setTargetAtTime(on ? st.vol : 0, A.ctx.currentTime, 0.3);
    try { localStorage.setItem('mishaka_bgm', on ? '1' : '0'); } catch (e) { /* noop */ }
    return on;
  },
  get on() { return on; },
};
st.bright = 0.5;
try { if (localStorage.getItem('mishaka_bgm') === '0') on = false; } catch (e) { /* noop */ }
