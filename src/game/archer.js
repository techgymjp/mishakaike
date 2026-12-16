// 舟の上で弓を構える天狗 (後ろからのカメラで見せる)
// 右膝をついて踵に座り、左膝を立てる (跪射)。体は横向きで左肩を的へ。
// 弓手 (左腕) はまっすぐ的へ伸ばし、馬手 (右手) は顎の下まで引いて、肘を肩の高さで後ろへ張る。
import * as THREE from 'three';
import { createViewBow } from './boat.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const MOBILE = matchMedia('(pointer: coarse)').matches || !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const SPH = new THREE.SphereGeometry(1, 20, 14);

// ---------------------------------------------------------------- 形を作る道具
/** 太さが変わる管: pts に沿い、r(t) で半径を決める。flat で断面を平たく */
function taper(pts, r, { seg = 16, rad = 7, flat = 1, closed = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const fr = curve.computeFrenetFrames(seg, false);
  const pos = [], idx = [];
  const p = new V3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, p);
    const rr = r(t);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      const n = fr.normals[i].clone().multiplyScalar(Math.cos(a) * rr).addScaledVector(fr.binormals[i], Math.sin(a) * rr * flat);
      pos.push(p.x + n.x, p.y + n.y, p.z + n.z);
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rad; j++) {
      const a = i * (rad + 1) + j, b = a + rad + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  if (closed) { // 根元にふた
    const c = pos.length / 3;
    curve.getPointAt(0, p);
    pos.push(p.x, p.y, p.z);
    for (let j = 0; j < rad; j++) idx.push(c, j + 1, j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** 形を 1 つにまとめる (位置・法線) */
function merge(list) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
  let o = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    P.set(g.attributes.position.array, o * 3);
    N.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  return out;
}
const lerp = (a, b, t) => a + (b - a) * t;
/** 区分的に滑らかにつないだ表を引く: tab = [[t, v...], ...] */
function prof(tab, t, k) {
  if (t <= tab[0][0]) return tab[0][k];
  for (let i = 1; i < tab.length; i++) {
    if (t <= tab[i][0]) {
      const u = (t - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0]);
      return lerp(tab[i - 1][k], tab[i][k], u * u * (3 - 2 * u));
    }
  }
  return tab[tab.length - 1][k];
}
/** 球を変形して彫る: f(v: 単位球上の点) で v を書き換える */
function sculpt(wSeg, hSeg, f) {
  const g = new THREE.SphereGeometry(1, wSeg, hSeg);
  const p = g.attributes.position, v = new V3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    f(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
// 決まった乱数 (形が毎回同じになるように)
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- 質感
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let M = null;
function materials() {
  if (M) return M;
  // 羽根の絵: 下 = 根元 (羽柄)、上 = 先。外弁は細く内弁は広い。羽枝のすじ、ところどころの割れ、
  // 縁はわずかに褐色がかり、羽枝に青紫の艶。kind: 'primary' (先に切れ込み) / 'flight' / 'covert' (丸い小羽)
  const featherImg = (kind) => {
    const W = 64, H = kind === 'covert' ? 128 : 512;
    return canvasTex(W, H, (g) => {
      const img = g.createImageData(W, H), d = img.data;
      const cx = W * (kind === 'covert' ? 0.5 : 0.42);
      const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
      for (let y = 0; y < H; y++) {
        const v = 1 - y / H; // 0 = 根元, 1 = 先
        let sh;
        if (kind === 'covert') sh = Math.sqrt(Math.max(0, 1 - Math.pow((v - 0.55) / 0.45, 2))) * Math.min(1, v * 4);
        else {
          sh = Math.min(1, Math.max(0, (v - 0.04) / 0.14));
          if (v > 0.7) sh *= Math.sqrt(Math.max(0, 1 - Math.pow((v - 0.7) / 0.3, 2)));
        }
        let wl = (kind === 'covert' ? 0.46 : 0.3) * W * sh, wr = (kind === 'covert' ? 0.46 : 0.5) * W * sh;
        if (kind === 'primary') { // 先の方で羽弁が細くなる (切れ込み)
          wr *= 1 - 0.42 * Math.exp(-Math.pow((v - 0.6) / 0.06, 2)) - 0.25 * (v > 0.6 ? 1 : 0);
          wl *= 1 - 0.3 * Math.exp(-Math.pow((v - 0.7) / 0.05, 2));
        }
        for (let x = 0; x < W; x++) {
          const dx = x - cx, ad = Math.abs(dx);
          const lim = dx < 0 ? wl : wr;
          const k = (y * W + x) * 4;
          const rachis = ad < (kind === 'covert' ? 0.8 : 1.3 - v * 0.6) && v < 0.97;
          if (!rachis && (ad > lim || lim < 1)) { d[k + 3] = 0; continue; }
          // 羽枝: 先の方へ斜めに走るすじ
          const band = v * H * 0.45 - ad * 0.35;
          const stripe = 0.5 + 0.5 * Math.sin(band * 2.2);
          const split = !rachis && ad > 2.5 && hash(Math.floor(band / 2.5), dx < 0 ? 1 : 2) < 0.05;
          if (split) { d[k + 3] = 0; continue; }
          const edge = Math.min(1, ad / Math.max(1, lim));
          let r = 16 + 10 * stripe + 22 * Math.pow(edge, 3), gg = 17 + 11 * stripe + 18 * Math.pow(edge, 3), b = 22 + 22 * stripe + 10 * Math.pow(edge, 3);
          if (rachis) { const f = 1 - v; r = 40 + 80 * f; gg = 38 + 70 * f; b = 36 + 55 * f; }
          d[k] = r; d[k + 1] = gg; d[k + 2] = b;
          d[k + 3] = ad > lim - 1.2 && !rachis ? 150 : 255;
        }
      }
      g.putImageData(img, 0, 0);
    });
  };
  const fPrimary = featherImg('primary'), fFlight = featherImg('flight'), fCovert = featherImg('covert');
  // 布の織り目 (凹凸)
  const weaveTex = canvasTex(64, 64, (g, w, h) => {
    const d = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 128 + 50 * Math.sin(x * 1.6) * Math.sin(y * 1.6) + (rnd() - 0.5) * 40;
      const i = (y * w + x) * 4;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
  });
  weaveTex.colorSpace = THREE.NoColorSpace;
  weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping;
  weaveTex.repeat.set(5, 5);
  // スマホでは舟や鹿と同じ Lambert にする (一部の端末で Standard の一部が描かれないため。軽くもなる)
  const std = (o) => {
    if (!MOBILE) return new THREE.MeshStandardMaterial(o);
    const { roughness, metalness, ...rest } = o;
    return new THREE.MeshLambertMaterial(rest);
  };
  const cloth = (color, extra = {}) => std({ color, roughness: 0.9, bumpMap: weaveTex, bumpScale: 0.5, ...extra });
  M = {
    robe: cloth(0xa8241e), // 緋の鈴懸
    robeIn: cloth(0xe9e4d8, { side: THREE.DoubleSide }), // 袖の白い裏
    hakama: cloth(0xe6e1d6), // 白い袴
    white: cloth(0xf2eee5),
    stole: cloth(0x1d1c1b), // 結袈裟
    gold: std({ color: 0xd2a441, metalness: 0.7, roughness: 0.35 }),
    purple: cloth(0x4e2f78),
    mask: std({ color: 0xb02118, roughness: 0.32 }), // 漆のように艶のある赤い肌
    maskDark: std({ color: 0x5a0e0a, roughness: 0.5 }),
    eyeW: std({ color: 0xf3ead2, roughness: 0.3 }),
    iris: std({ color: 0xe0a91c, roughness: 0.2, metalness: 0.3, emissive: 0x2a1800 }),
    pupil: std({ color: 0x050505, roughness: 0.1 }),
    teeth: std({ color: 0xeee4c4, roughness: 0.4 }),
    hair: std({ color: 0xf1ede4, roughness: 0.75 }),
    black: std({ color: 0x111010, roughness: 0.25, metalness: 0.1 }), // 兜巾 (漆)
    cord: cloth(0xc8301f),
    bonten: std({ color: 0xf6f3ec, roughness: 1 }),
    primary: std({ map: fPrimary, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.38, metalness: 0.3 }),
    flight: std({ map: fFlight, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.38, metalness: 0.3 }),
    covert: std({ map: fCovert, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.42, metalness: 0.25 }),
    featherBase: std({ color: 0x15161a, roughness: 0.6 }),
    leather: std({ color: 0x6a4428, roughness: 0.7 }), // 弓懸 (革の手袋)、矢筒
    leatherDark: std({ color: 0x3a2516, roughness: 0.7 }),
    wood: std({ color: 0x2a1a10, roughness: 0.4 }), // 一本歯下駄
    shaft: std({ color: 0xc7a874, roughness: 0.6 }),
    fletch: std({ color: 0xf2efe6, roughness: 0.9, side: THREE.DoubleSide }),
    fletchBand: std({ color: 0x2a2624, roughness: 0.9, side: THREE.DoubleSide }),
  };
  return M;
}

function mesh(geo, mat, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  parent.add(m);
  return m;
}
/** 円筒 (下 = b 側が太い) を a → b に渡す */
function span(m, a, b, r) {
  const d = new V3().subVectors(b, a);
  const l = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
  m.scale.set(r, l, r);
}
/** 2 関節: 肩 s, 手 h, 上腕 a, 前腕 b, 肘が出る向き pole */
function elbow(s, h, a, b, pole, out) {
  const d = new V3().subVectors(h, s);
  const L = Math.min(d.length(), a + b - 1e-3);
  d.normalize();
  const x = (a * a - b * b + L * L) / (2 * L);
  const y = Math.sqrt(Math.max(0, a * a - x * x));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return out.copy(s).addScaledVector(d, x).addScaledVector(p, y);
}
// 上 (y=+0.5) が細い円筒。span(m, 細い端, 太い端) で使う
const taperCyl = (k) => new THREE.CylinderGeometry(k, 1, 1, 14, 1, true);

// ---------------------------------------------------------------- 部品
const CL = 0.47; // 腰から首の付け根までの長さ (飾りの配置用)
/** 胴: 腰 (y=0) から首の付け根 (y=1)。幅と厚みは m。-z が胸 */
function torsoGeo() {
  // t, 幅 (半分), 厚み (半分), 前後のずれ
  const T = [[0, 0.165, 0.13, 0], [0.12, 0.17, 0.135, 0], [0.38, 0.145, 0.115, 0], [0.62, 0.17, 0.125, -0.01], [0.82, 0.19, 0.12, 0], [0.93, 0.15, 0.1, 0.01], [1, 0.07, 0.065, 0.01]];
  return sculpt(28, 22, (v) => {
    const t = (v.y + 1) / 2;
    const r = Math.hypot(v.x, v.z) || 1e-6;
    const end = Math.pow(Math.max(0, 1 - v.y * v.y), 0.15);
    const w = prof(T, t, 1) * end, d = prof(T, t, 2) * end;
    v.set((v.x / r) * w, t, (v.z / r) * d + prof(T, t, 3));
  });
}
/** 天狗の頭。原点 = 頭の中心, -z = 顔 */
function buildHead(M) {
  const head = new THREE.Group();
  // 顔: 額が張り、目がくぼみ、頬骨が出る
  const face = mesh(sculpt(32, 24, (v) => {
    const { x, y, z } = v;
    let sx = 0.088;
    if (y < -0.2) sx *= 1 - (-0.2 - y) * 0.25; // 顎へ細る
    v.set(x * sx, y * 0.118, z * 0.1);
    if (z < 0) {
      const fz = -z;
      v.z -= 0.02 * Math.exp(-Math.pow((y - 0.32) / 0.12, 2)) * fz; // 眉の張り出し
      for (const s of [-1, 1]) {
        v.z += 0.014 * Math.exp(-(Math.pow((x - 0.38 * s) / 0.18, 2) + Math.pow((y - 0.14) / 0.12, 2))) * fz; // 目のくぼみ
        v.z -= 0.012 * Math.exp(-(Math.pow((x - 0.6 * s) / 0.2, 2) + Math.pow((y + 0.05) / 0.15, 2))) * fz; // 頬骨
      }
      v.z -= 0.012 * Math.exp(-(Math.pow(x / 0.35, 2) + Math.pow((y + 0.45) / 0.15, 2))) * fz; // 口元
    }
  }), M.mask, head);
  face.receiveShadow = true;
  // 鼻: 眉間から太く出て、先へ細りながらわずかに反り上がる
  const nosePts = [new V3(0, 0.035, -0.07), new V3(0, 0.02, -0.14), new V3(0, 0.022, -0.24), new V3(0, 0.035, -0.33), new V3(0, 0.055, -0.39)];
  mesh(taper(nosePts, (t) => 0.033 * (1 - t) + 0.011 * t + 0.01 * Math.exp(-Math.pow(t / 0.12, 2)), { seg: 22, rad: 12, flat: 0.85 }), M.mask, head);
  const tip = mesh(SPH, M.mask, head);
  tip.scale.set(0.013, 0.012, 0.016);
  tip.position.set(0, 0.056, -0.392);
  for (const s of [-1, 1]) {
    const wing = mesh(SPH, M.mask, head); // 小鼻
    wing.scale.set(0.017, 0.015, 0.022);
    wing.position.set(0.026 * s, -0.005, -0.1);
    // 目: 白目・金の虹彩・瞳。重い上まぶたで怒った目
    const eye = new THREE.Group();
    eye.position.set(0.034 * s, 0.017, -0.083);
    head.add(eye);
    const ball = mesh(SPH, M.eyeW, eye); ball.scale.set(0.016, 0.011, 0.008);
    const iris = mesh(SPH, M.iris, eye); iris.scale.set(0.0085, 0.0085, 0.004); iris.position.set(-0.002 * s, 0, -0.006);
    const pup = mesh(SPH, M.pupil, eye); pup.scale.set(0.004, 0.004, 0.002); pup.position.set(-0.002 * s, 0, -0.0095);
    const lid = mesh(SPH, M.maskDark, eye); lid.scale.set(0.019, 0.008, 0.011); lid.position.set(0, 0.008, -0.001); lid.rotation.z = -0.35 * s;
    // 太い白眉: 外へ跳ね上がる毛束
    const brows = [];
    for (let i = 0; i < 7; i++) {
      const u = i / 6;
      const b0 = new V3(0.012 * s + 0.035 * s * u, 0.04 + 0.012 * u, -0.095 + 0.02 * u);
      const b1 = b0.clone().add(new V3(0.03 * s, 0.024 + 0.01 * u, 0.012 + 0.005 * rnd()));
      brows.push(taper([b0, b0.clone().lerp(b1, 0.5).add(new V3(0, 0.006, -0.004)), b1], (t) => 0.007 * (1 - t) + 0.001, { seg: 6, rad: 5, flat: 0.5 }));
    }
    mesh(merge(brows), M.hair, head);
  }
  // 口: 牙をむいて開く。上に垂れる白い口ひげ
  const mouth = mesh(SPH, M.maskDark, head);
  mouth.scale.set(0.03, 0.012, 0.01);
  mouth.position.set(0, -0.058, -0.094);
  for (const [x, y] of [[-0.013, -0.052], [0.013, -0.052], [-0.022, -0.064], [0.022, -0.064]]) {
    const tooth = mesh(new THREE.ConeGeometry(0.004, 0.012, 6), M.teeth, head);
    tooth.position.set(x, y, -0.1);
    if (y > -0.06) tooth.rotation.z = Math.PI;
  }
  const must = [];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const a = new V3(0.006 * s, -0.025 - i * 0.002, -0.1);
      const b = new V3(0.05 * s + 0.008 * s * i, -0.075 - i * 0.012, -0.08 + i * 0.004);
      must.push(taper([a, new V3(0.03 * s, -0.035 - i * 0.004, -0.102), b], (t) => 0.006 * (1 - t) + 0.001, { seg: 8, rad: 5, flat: 0.5 }));
    }
  }
  mesh(merge(must), M.hair, head);
  // 長い白ひげ: 顎から胸へ流れる毛束
  const beard = [];
  for (let i = 0; i < 26; i++) {
    const a = (rnd() - 0.5) * 1.9;
    const x0 = Math.sin(a) * 0.07, z0 = -0.05 - Math.cos(a) * 0.035, y0 = -0.075 - Math.cos(a) * 0.03;
    const L = 0.2 + rnd() * 0.16 - Math.abs(a) * 0.05;
    const p0 = new V3(x0, y0, z0);
    const p1 = new V3(x0 * 1.1, y0 - L * 0.35, z0 - 0.025);
    const p2 = new V3(x0 * 0.8 + (rnd() - 0.5) * 0.02, y0 - L * 0.75, z0 - 0.01);
    const p3 = new V3(x0 * 0.5 + (rnd() - 0.5) * 0.03, y0 - L, z0 + 0.02);
    beard.push(taper([p0, p1, p2, p3], (t) => 0.011 * Math.pow(1 - t, 0.8) + 0.0015, { seg: 10, rad: 6, flat: 0.55 }));
  }
  mesh(merge(beard), M.hair, head);
  // 白髪: 頭頂を覆い、後ろと左右へ肩まで流れる
  const cap = mesh(sculpt(24, 16, (v) => {
    v.set(v.x * 0.096, v.y * 0.11, v.z * 0.107);
    if (v.z < -0.02 && v.y < 0.07) v.z = Math.max(v.z, -0.02 - (0.07 - v.y) * 0.1); // 顔の前は空ける
  }), M.hair, head);
  cap.position.set(0, 0.03, 0.02);
  const hair = [];
  for (let i = 0; i < 46; i++) {
    const a = Math.PI * (-0.15 + rnd() * 1.3); // 横〜後ろ (+z)
    const lat = 0.25 + rnd() * 0.55;
    const p0 = new V3(Math.cos(a) * 0.1 * Math.cos(lat), 0.03 + Math.sin(lat) * 0.1, 0.02 + Math.sin(a) * 0.1 * Math.cos(lat));
    const out = new V3(Math.cos(a), 0, Math.sin(a));
    const L = 0.3 + rnd() * 0.25;
    const p1 = p0.clone().addScaledVector(out, 0.04).add(new V3(0, -0.06, 0.02));
    const p2 = p0.clone().addScaledVector(out, 0.06 + rnd() * 0.03).add(new V3(0, -L * 0.55, 0.05));
    const p3 = p0.clone().addScaledVector(out, 0.05 + rnd() * 0.05).add(new V3((rnd() - 0.5) * 0.04, -L, 0.07 + rnd() * 0.04));
    hair.push(taper([p0, p1, p2, p3], (t) => 0.016 * Math.pow(1 - t, 0.7) + 0.002, { seg: 12, rad: 6, flat: 0.45 }));
  }
  mesh(merge(hair), M.hair, head);
  // 兜巾: 額の上の黒い小さな頭巾と、顎へ回る紐
  const tokin = mesh(new THREE.CylinderGeometry(0.026, 0.046, 0.05, 12), M.black, head);
  tokin.position.set(0, 0.118, -0.05);
  tokin.rotation.x = -0.45;
  const tk2 = mesh(new THREE.ConeGeometry(0.028, 0.03, 12), M.black, head);
  tk2.position.set(0, 0.148, -0.064);
  tk2.rotation.x = -0.45;
  for (const s of [-1, 1]) {
    mesh(taper([new V3(0.03 * s, 0.1, -0.04), new V3(0.09 * s, 0.03, -0.02), new V3(0.085 * s, -0.06, -0.02), new V3(0.03 * s, -0.11, -0.05)], () => 0.0035, { seg: 12, rad: 5 }), M.cord, head);
  }
  return head;
}
/** 手。原点 = 手首, -z = 指先, -y = 掌。curl: 指ごとの曲げ (0..1) */
function buildHand(mat, { curl = [0.9, 0.9, 0.9, 0.9], thumb = [0.03, -0.01, -0.03], thumbCurl = 0.5 } = {}) {
  const g = new THREE.Group();
  const palm = mesh(sculpt(14, 10, (v) => v.set(v.x * 0.034, v.y * 0.016, v.z * 0.042)), mat, g);
  palm.position.set(0, 0, -0.042);
  const parts = [];
  const lens = [0.062, 0.07, 0.066, 0.052];
  for (let i = 0; i < 4; i++) {
    const pts = [];
    let p = new V3((i - 1.5) * 0.017, 0, -0.078), ang = 0;
    pts.push(p.clone());
    for (let k = 0; k < 3; k++) {
      ang += curl[i] * 1.45;
      const seg = lens[i] / 3;
      p = p.clone().add(new V3(0, -Math.sin(ang) * seg, -Math.cos(ang) * seg));
      pts.push(p);
    }
    parts.push(taper(pts, (t) => 0.0092 * (1 - t * 0.3), { seg: 10, rad: 7 }));
  }
  const t0 = new V3(thumb[0] * 0.5, -0.006, -0.025);
  const t1 = new V3(thumb[0], thumb[1], thumb[2]);
  const t2 = t1.clone().add(new V3(-thumb[0] * 0.5 * thumbCurl, -0.012 * thumbCurl, -0.022));
  parts.push(taper([t0, t1, t2], (t) => 0.0105 * (1 - t * 0.3), { seg: 8, rad: 7 }));
  mesh(merge(parts), mat, g);
  return g;
}
/**
 * 羽 (カラスのような黒い翼): 肩甲骨から生え、半ば開いて後ろ下へ流す。
 * 胴の座標 (x = 右肩, y = 上, +z = 背中側) で、原点 = 付け根。sd = 左 -1 / 右 +1
 * 骨 (上腕→肘→手首→手先) に沿って、初列風切・次列風切・三列風切・雨覆を鱗のように重ねる
 */
function buildWing(M, sd) {
  const w = new THREE.Group();
  const R = new V3(0, 0, 0), E = new V3(0.2 * sd, 0.12, 0.1), Wr = new V3(0.28 * sd, 0.15, 0.33), Hd = new V3(0.34 * sd, 0.1, 0.46);
  const lead = new THREE.CatmullRomCurve3([R, E, Wr, Hd]);
  const out = new V3(sd, 0.35, 0.55).normalize(); // 翼の表 (外側) の向き
  const geo = { primary: [], flight: [], covert: [] };
  /** 羽根 1 枚: base から dir へ len、幅 wid。表側へ lift だけ浮かせ、curl で先が下へ反る */
  const feather = (kind, base, dir, len, wid, lift, curl = 0.08, twist = 0) => {
    const g = new THREE.PlaneGeometry(1, 1, 2, 8);
    const d = dir.clone().normalize();
    let side = new V3().crossVectors(out, d).normalize();
    const n = new V3().crossVectors(d, side).normalize();
    if (n.dot(out) < 0) { n.negate(); side.negate(); }
    side.applyAxisAngle(d, twist);
    const p = g.attributes.position, q = new V3();
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getY(i) + 0.5; // u: -0.5..0.5 (幅), v: 0 (根元)..1 (先)
      q.copy(base).addScaledVector(d, v * len).addScaledVector(side, u * wid)
        .addScaledVector(n, lift + wid * 0.12 * (1 - 4 * u * u) - curl * v * v * len); // 羽弁のふくらみと先の反り
      p.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    geo[kind].push(g);
  };
  const dirLerp = (a, b, t) => a.clone().lerp(b, t).normalize();
  const dPrim = new V3(0.2 * sd, -0.55, 0.8), dSec = new V3(0.12 * sd, -0.78, 0.6), dTer = new V3(0.02 * sd, -0.9, 0.42);
  // 初列風切 10 枚: 手から後ろ下へ扇状に。外側ほど長く、先が分かれる
  for (let i = 0; i < 10; i++) {
    const u = i / 9; // 0 = 内側, 1 = 外側
    const base = Wr.clone().lerp(Hd, u);
    feather('primary', base, dirLerp(dSec, dPrim, 0.35 + 0.65 * u).add(new V3(0.06 * sd * u, 0, 0)), 0.58 + 0.27 * u, 0.105, 0.004 * (10 - i), 0.06, 0.25 * sd * u);
  }
  // 次列風切 12 枚: 前腕 (肘〜手首) から下へ
  for (let i = 0; i < 12; i++) {
    const u = i / 11;
    const base = E.clone().lerp(Wr, u);
    feather('flight', base, dirLerp(dTer, dSec, 0.4 + 0.6 * u), 0.5 + 0.06 * u, 0.115, 0.045 + 0.002 * i, 0.05);
  }
  // 三列風切 5 枚: 付け根寄り、背に沿って垂れる
  for (let i = 0; i < 5; i++) {
    const u = i / 4;
    feather('flight', R.clone().lerp(E, 0.3 + 0.7 * u), dTer, 0.4 - 0.04 * u, 0.12, 0.07, 0.04);
  }
  // 雨覆: 前縁から重なる小羽 (大雨覆・中雨覆・小雨覆を 4 段)
  const rows = [[16, 0.26, 0.095, 0.075, 0.0], [18, 0.16, 0.075, 0.088, 0.02], [18, 0.1, 0.06, 0.098, 0.04], [16, 0.07, 0.05, 0.105, 0.055]];
  for (const [cnt, len, wid, lift, up] of rows) {
    for (let i = 0; i < cnt; i++) {
      const u = (i + 0.5 * (len < 0.12 ? 1 : 0)) / cnt;
      const t = u * 0.98;
      const base = lead.getPointAt(t).add(new V3(0, up - 0.02, -0.01));
      const dd = t < 0.66 ? dirLerp(dTer, dSec, t / 0.66) : dirLerp(dSec, dPrim, (t - 0.66) / 0.34);
      feather('covert', base, dd, len * (t > 0.66 ? 0.85 : 1), wid, lift + 0.0005 * i, 0.03);
    }
  }
  // 小翼羽 (手首の前の小さな羽)
  for (let i = 0; i < 3; i++) feather('covert', Wr.clone().add(new V3(0.02 * sd, 0.02, -0.03 + i * 0.02)), new V3(0.4 * sd, -0.2, 0.9), 0.12, 0.04, 0.11 + i * 0.002, 0.02);
  // 前縁の肉 (羽に覆われた骨)
  mesh(taper([R.clone().add(new V3(0, -0.02, -0.02)), E, Wr, Hd], (t) => 0.05 * (1 - t) + 0.018, { seg: 20, rad: 8, flat: 0.6 }), M.featherBase, w);
  for (const k of ['primary', 'flight', 'covert']) {
    const m = mesh(merge(geo[k]), M[k], w);
    m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: M[k].map, alphaTest: 0.45 });
  }
  return w;
}
/** 毛羽立った梵天 */
function bontenGeo() {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position, v = new V3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + 0.13 * Math.sin(v.x * 13 + v.y * 7) * Math.sin(v.z * 11 - v.y * 5) + 0.06 * Math.sin(v.x * 31 + v.z * 23));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- 本体
export function createArcher() {
  seed = 7;
  const M = materials();
  const root = new THREE.Group();
  // 弓は目から 0.8 m 前 (腕を伸ばした所)。矢羽も見せる
  const vb = createViewBow({ fletch: true, pos: [-0.045, -0.13, -0.8] });
  vb.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  // 一人称用の拳は隠し、天狗の手で握る
  vb.bow.children.forEach((o) => { if (o.geometry && o.geometry.type === 'CapsuleGeometry') o.visible = false; });
  root.add(vb.root);

  // ---- 脚: 右膝をついて踵に座り、左膝を立てる。的の向き (-z) が前
  const legs = new THREE.Group();
  root.add(legs);
  const thick = taperCyl(0.82);
  const leg = (a, b, r) => span(mesh(thick, M.hakama, legs), a, b, r);
  const joint = (p, r) => { const m = mesh(SPH, M.hakama, legs); m.position.copy(p); m.scale.setScalar(r); };
  {
    const hipL = new V3(-0.09, 0.02, -0.02), kneeL = new V3(-0.13, 0.17, -0.36), footL = new V3(-0.14, -0.17, -0.36);
    const hipR = new V3(0.09, 0.02, 0.02), kneeR = new V3(0.3, -0.15, -0.04), footR = new V3(0.06, -0.17, 0.16);
    // 袴はゆったり太く、裾へ広がる
    leg(kneeL, hipL, 0.125); joint(kneeL, 0.1);
    leg(kneeL, footL, 0.12);
    leg(kneeR, hipR, 0.125); joint(kneeR, 0.1);
    leg(kneeR, footR, 0.115);
    const seat = mesh(SPH, M.hakama, legs); seat.scale.set(0.2, 0.14, 0.18); seat.position.set(0, 0, 0.03);
    // 前の襞
    for (let i = 0; i < 5; i++) {
      const pl = mesh(new THREE.BoxGeometry(0.008, 0.2, 0.025), M.white, legs);
      const a = (i / 4 - 0.5) * 1.2;
      pl.position.set(Math.sin(a) * 0.17, -0.02, -0.03 - Math.cos(a) * 0.14);
      pl.rotation.set(0.3, a, 0);
    }
    // 左足: 白い足袋に一本歯の下駄
    const tabi = mesh(SPH, M.white, legs); tabi.scale.set(0.045, 0.04, 0.11); tabi.position.set(-0.14, -0.2, -0.4);
    const geta = mesh(new THREE.BoxGeometry(0.1, 0.02, 0.24), M.wood, legs); geta.position.set(-0.14, -0.245, -0.4);
    const tooth = mesh(new THREE.BoxGeometry(0.1, 0.06, 0.025), M.wood, legs); tooth.position.set(-0.14, -0.28, -0.4);
    const hanao = mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 12, Math.PI), M.cord, legs); hanao.position.set(-0.14, -0.225, -0.45); hanao.rotation.x = -0.4;
    // 右足: 踵の上に座る
    const tabiR = mesh(SPH, M.white, legs); tabiR.scale.set(0.045, 0.04, 0.11); tabiR.position.set(0.04, -0.2, 0.22); tabiR.rotation.x = 0.3;
  }

  // ---- 胴と胸飾り (胴の座標系: y = 腰→首, x = 左肩→右肩, -z = 胸)
  const torso = mesh(torsoGeo(), M.robe, root);
  torso.matrixAutoUpdate = false;
  const chest = new THREE.Group();
  root.add(chest);
  const Y = (t) => t * CL;
  // 白い襟: 首から胸の前で重なる
  for (const s of [-1, 1]) {
    const pts = [new V3(0.055 * s, Y(0.98), 0.0), new V3(0.07 * s, Y(0.9), -0.09), new V3(0.03 * s, Y(0.72), -0.132), new V3(-0.04 * s, Y(0.5), -0.135)];
    mesh(taper(pts, () => 0.022, { seg: 14, rad: 6, flat: 0.35 }), M.white, chest);
  }
  // 結袈裟: 肩から胸へ黒い帯と金具、白い梵天 (前に 4 つ、背に 2 つ)
  const bg = bontenGeo();
  for (const s of [-1, 1]) {
    const pts = [new V3(0.12 * s, Y(0.98), 0.06), new V3(0.14 * s, Y(0.92), -0.08), new V3(0.11 * s, Y(0.7), -0.138), new V3(0.1 * s, Y(0.45), -0.13)];
    mesh(taper(pts, () => 0.03, { seg: 14, rad: 6, flat: 0.28 }), M.stole, chest);
    const g = mesh(SPH, M.gold, chest); g.scale.set(0.016, 0.016, 0.006); g.position.set(0.108 * s, Y(0.64), -0.145);
    for (const [t, r] of [[0.8, 0.05], [0.5, 0.047]]) {
      const b = mesh(bg, M.bonten, chest); b.scale.setScalar(r); b.position.set(0.105 * s, Y(t), -0.175);
      b.rotation.set(rnd() * 3, rnd() * 3, 0);
    }
    const bb = mesh(bg, M.bonten, chest); bb.scale.setScalar(0.04); bb.position.set(0.1 * s, Y(0.62), 0.155);
  }
  // 帯: 紫の組紐を腰に巻き、前で結んで房を垂らす
  const belt = mesh(new THREE.TorusGeometry(1, 0.12, 8, 32), M.purple, chest);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(0.168, 0.135, 0.22);
  belt.position.set(0, Y(0.17), 0);
  const knot = mesh(SPH, M.purple, chest); knot.scale.set(0.03, 0.026, 0.02); knot.position.set(-0.05, Y(0.17), -0.14);
  for (const dx of [-0.015, 0.015]) {
    const tp = new V3(-0.05 + dx, Y(0.15), -0.15);
    mesh(taper([tp, tp.clone().add(new V3(dx, -0.12, -0.01)), tp.clone().add(new V3(dx * 1.5, -0.28, 0))], (t) => 0.007 + 0.007 * Math.pow(t, 3), { seg: 10, rad: 6 }), M.purple, chest);
  }
  // 襷: 白い紐を背で X 字に掛ける
  for (const s of [-1, 1]) {
    const pts = [new V3(0.17 * s, Y(0.93), -0.02), new V3(0.12 * s, Y(0.9), 0.11), new V3(-0.05 * s, Y(0.55), 0.135), new V3(-0.15 * s, Y(0.3), 0.11), new V3(-0.17 * s, Y(0.25), 0.0)];
    mesh(taper(pts, () => 0.009, { seg: 20, rad: 6 }), M.white, chest);
  }
  // 背の黒い大羽: 肩甲骨から生え、半ば開いて後ろ下へ流す
  const wings = [];
  for (const s of [-1, 1]) {
    const w = buildWing(M, s);
    w.position.set(0.06 * s, Y(0.8), 0.12);
    chest.add(w);
    wings.push(w);
  }
  // 矢筒: 右腰の後ろ。革の筒に矢羽の白黒
  const quiver = new THREE.Group();
  quiver.position.set(0.17, Y(0.25), 0.15);
  quiver.rotation.set(0.45, 0, -0.35);
  chest.add(quiver);
  const qb = mesh(new THREE.CylinderGeometry(0.045, 0.038, 0.5, 14), M.leather, quiver); qb.position.y = 0.25;
  for (const y of [0.05, 0.45]) { const r = mesh(new THREE.TorusGeometry(0.046, 0.006, 6, 16), M.leatherDark, quiver); r.rotation.x = Math.PI / 2; r.position.y = y; }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3, x = Math.cos(a) * 0.022, z = Math.sin(a) * 0.022;
    const sh = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.25, 5), M.shaft, quiver); sh.position.set(x, 0.55, z);
    for (let k = 0; k < 3; k++) {
      const f = mesh(new THREE.PlaneGeometry(0.022, 0.09), k === 1 ? M.fletchBand : M.fletch, quiver);
      f.position.set(x + Math.cos(k * 2.1) * 0.008, 0.62, z + Math.sin(k * 2.1) * 0.008);
      f.rotation.y = k * 2.1;
    }
  }

  // ---- 首と頭
  const neck = mesh(taperCyl(0.85), M.mask, root);
  const headPivot = buildHead(M);
  root.add(headPivot);

  // ---- 腕: 赤い衣の上腕、白い手甲の前腕。弓を引くので袖は襷 (たすき) で絞り上げる
  const A = {
    uL: mesh(taperCyl(0.8), M.robe, root), fL: mesh(taperCyl(0.72), M.white, root),
    uR: mesh(taperCyl(0.8), M.robe, root), fR: mesh(taperCyl(0.72), M.white, root),
  };
  const J = {};
  for (const k of ['sL', 'sR', 'eL', 'eR']) J[k] = mesh(SPH, k[0] === 's' ? M.robe : M.white, root);
  const sleeveGeo = sculpt(18, 14, (v) => { const t = (1 - v.y) / 2; v.set(v.x, v.y, v.z * (0.55 + 0.45 * t)); }); // 下ほど膨らむ
  const sleeveL = mesh(sleeveGeo, M.robe, root), sleeveR = mesh(sleeveGeo, M.robe, root);
  const sleeveInL = mesh(SPH, M.robeIn, root), sleeveInR = mesh(SPH, M.robeIn, root);
  const cuffL = mesh(new THREE.TorusGeometry(1, 0.2, 6, 16), M.cord, root), cuffR = mesh(new THREE.TorusGeometry(1, 0.2, 6, 16), M.cord, root);
  // 左手: 弓の握りを包む (弓の座標系に付ける)
  const handL = buildHand(M.mask, { curl: [0.95, 1, 1, 1], thumb: [-0.028, 0.012, -0.05], thumbCurl: 0.2 });
  vb.bow.add(handL);
  // 右手: 革の弓懸。指先を左へ向けて弦にかけ、親指は顎の下へ
  const handR = buildHand(M.leather, { curl: [0.85, 0.85, 0.8, 1.15], thumb: [-0.02, -0.03, -0.035], thumbCurl: 0.9 });
  vb.root.add(handR);

  const aimQ = new THREE.Quaternion(), yawQ = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
  const W = (local, q, origin, out = new V3()) => out.copy(local).applyQuaternion(q).add(origin);
  const tmp = { sL: new V3(), sR: new V3(), hL: new V3(), hR: new V3(), eL: new V3(), eR: new V3(), nb: new V3(), hip: new V3(), head: new V3() };
  const bx = new V3(), by = new V3(), bz = new V3(), mtx = new THREE.Matrix4();
  const fullNock = new V3(0, 0, 0), _rel = new V3();
  let relT = 0;
  const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const handPose = { L: { p: new V3(-0.012, -0.005, 0.072), r: [0, 0.35, Math.PI / 2 - 0.1] }, R: { p: new V3(0.075, -0.012, 0.03), r: [0, -Math.PI / 2 + 0.25, Math.PI / 2 - 0.2] } };

  function placeSleeve(sl, inn, s0, e0) {
    const d = new V3().subVectors(e0, s0);
    const len = d.length();
    d.normalize();
    const side = new V3().crossVectors(d, UP);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const dn = new V3().crossVectors(side, d).normalize();
    if (dn.y > 0) dn.negate();
    sl.position.copy(s0).addScaledVector(d, len * 0.55).addScaledVector(dn, 0.035);
    sl.quaternion.setFromRotationMatrix(mtx.makeBasis(d, dn.clone().negate(), side));
    sl.scale.set(len * 0.5, 0.07, 0.062);
    inn.position.copy(sl.position).addScaledVector(dn, 0.03).addScaledVector(d, len * 0.12);
    inn.quaternion.copy(sl.quaternion);
    inn.scale.set(len * 0.36, 0.045, 0.05);
  }

  return {
    root,
    bow: vb,
    /** eye: 目の位置 (ワールド), yaw/pitch: 狙い, draw 0..1, arrowOn, snap: 放した瞬間 */
    update(eye, yaw, pitch, draw, arrowOn, dt, snap = false) {
      e.set(pitch, yaw, 0); aimQ.setFromEuler(e);
      e.set(0, yaw, 0); yawQ.setFromEuler(e);
      vb.root.position.copy(eye);
      vb.root.quaternion.copy(aimQ);
      vb.set(draw, arrowOn, dt, snap);
      handL.position.copy(handPose.L.p); handL.rotation.set(...handPose.L.r);
      handR.position.copy(vb.nock).add(handPose.R.p); handR.rotation.set(...handPose.R.r, 'YXZ');
      // 離れ: 放った瞬間、馬手は弦を離れて矢の線に沿って後ろへ流れる (残身)
      if (draw > 0.9) fullNock.copy(vb.nock);
      if (snap) relT = 0.8;
      if (relT > 0) {
        relT = Math.max(0, relT - (dt || 0));
        const e = smoothstep(0, 0.12, 0.8 - relT), w = smoothstep(0, 0.3, relT);
        _rel.copy(fullNock).add(handPose.R.p).add(new V3(0.07 * e, -0.015 * e, 0.16 * e));
        handR.position.lerp(_rel, w);
        handR.rotation.z += 0.5 * e * w; // 指がほどける
      }
      vb.root.updateMatrixWorld(true);
      // 腰と脚
      const hip = W(new V3(0, -0.68, 0.06), yawQ, eye, tmp.hip);
      legs.position.copy(hip);
      legs.quaternion.copy(yawQ);
      // 肩: 左肩は的の側・前、右肩は後ろ。上体は狙いに合わせて前後に傾く
      const sL = W(new V3(-0.06, -0.17, -0.1), aimQ, eye, tmp.sL);
      const sR = W(new V3(0.12, -0.16, 0.16), aimQ, eye, tmp.sR);
      const nb = tmp.nb.copy(sL).add(sR).multiplyScalar(0.5);
      nb.y += 0.04;
      const hipTop = hip.clone().add(new V3(0, 0.05, 0));
      by.subVectors(nb, hipTop);
      const L = by.length();
      by.normalize();
      bx.subVectors(sR, sL); bx.addScaledVector(by, -bx.dot(by)).normalize();
      bz.crossVectors(bx, by).normalize();
      mtx.makeBasis(bx, by, bz);
      chest.position.copy(hipTop);
      chest.quaternion.setFromRotationMatrix(mtx);
      chest.scale.set(1, L / CL, 1);
      torso.matrix.copy(mtx).scale(new V3(1, L, 1)).setPosition(hipTop);
      // 羽: 息づかいでかすかに上下し、放った瞬間にふわりと開く
      const tt = performance.now() / 1000, flare = relT > 0 ? Math.sin(Math.min(1, (0.8 - relT) / 0.6) * Math.PI) : 0;
      wings.forEach((w, i) => {
        const sd = i ? 1 : -1;
        w.rotation.set(0.03 * Math.sin(tt * 1.4), sd * (0.02 * Math.sin(tt * 1.4 + 0.5) + 0.18 * flare), -sd * 0.1 * flare);
      });
      // 頭: 頬を矢のすぐ左に寄せ、顔は的へ。少し首をかしげて矢に頬づけ
      const head = W(new V3(-0.07, 0.03, 0.06), aimQ, eye, tmp.head);
      headPivot.position.copy(head);
      e.set(pitch - 0.05, yaw + 0.12, -0.12); headPivot.quaternion.setFromEuler(e);
      span(neck, nb, W(new V3(0, -0.07, 0.02), headPivot.quaternion, head), 0.052);
      // 手首の位置 (ワールド)
      const hL = tmp.hL.setFromMatrixPosition(handL.matrixWorld);
      const hR = tmp.hR.setFromMatrixPosition(handR.matrixWorld);
      const right = new V3(1, 0, 0).applyQuaternion(aimQ), back = new V3(0, 0, 1).applyQuaternion(aimQ);
      // 弓手は的へまっすぐ。肘はわずかに外下へ
      elbow(sL, hL, 0.32, 0.3, right.clone().negate().add(new V3(0, -0.4, 0)), tmp.eL);
      // 馬手: 肘は矢の延長線の後ろ、肩の高さへ張る (引くほど高く)
      elbow(sR, hR, 0.29, 0.27, back.clone().addScaledVector(right, 0.5).add(new V3(0, -0.05 + 0.1 * draw, 0)), tmp.eR);
      span(A.uL, sL, tmp.eL, 0.052); span(A.fL, tmp.eL, hL, 0.043);
      span(A.uR, sR, tmp.eR, 0.052); span(A.fR, tmp.eR, hR, 0.043);
      J.sL.position.copy(sL); J.sL.scale.setScalar(0.064);
      J.sR.position.copy(sR); J.sR.scale.setScalar(0.064);
      J.eL.position.copy(tmp.eL); J.eL.scale.setScalar(0.043);
      J.eR.position.copy(tmp.eR); J.eR.scale.setScalar(0.043);
      placeSleeve(sleeveL, sleeveInL, sL, tmp.eL);
      placeSleeve(sleeveR, sleeveInR, sR, tmp.eR);
      for (const [c, e0, h0] of [[cuffL, tmp.eL, hL], [cuffR, tmp.eR, hR]]) {
        const d = new V3().subVectors(h0, e0).normalize();
        c.position.copy(h0).addScaledVector(d, -0.03);
        c.quaternion.setFromUnitVectors(new V3(0, 0, 1), d);
        c.scale.setScalar(0.034);
      }
    },
    /** 矢が出る所 (矢摺) のワールド位置 */
    restWorld(out = new V3()) {
      return out.copy(vb.rest).applyMatrix4(vb.root.matrixWorld);
    },
  };
}
