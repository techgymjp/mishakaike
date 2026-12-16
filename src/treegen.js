// 樹木の手続き生成: 幹・枝はチューブ、葉は細密に描いた「小枝スプレー」カードで構成する。
// 樹種: カラマツ / シラカバ / ミズナラ / スギ / アカマツ
import * as THREE from 'three';
import { mulberry32, lerp, clamp } from './util.js';

export const SPECIES = ['larch', 'birch', 'oak', 'sugi', 'pine'];
export const SPECIES_JA = { larch: 'カラマツ', birch: 'シラカバ', oak: 'ミズナラ', sugi: 'スギ', pine: 'アカマツ' };

// ===========================================================================
// テクスチャ
// ===========================================================================
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const SEASON_LEAF = {
  // [色の候補], 残っている葉の割合
  larch: {
    spring: [['#93c24c', '#a9d25e', '#7fb03e'], 1.0],
    autumn: [['#e8a22e', '#f0b440', '#d48a22'], 0.95],
    lateAutumn: [['#dcae90', '#ebc2a6', '#c99a7c'], 0.6],
    winter: [['#c9b09a'], 0.0],
  },
  birch: {
    spring: [['#9ccc5a', '#b2da6c', '#86b84a'], 1.0],
    autumn: [['#f0cc48', '#e6b838', '#f6dc68'], 0.85],
    lateAutumn: [['#b89466'], 0.0],
    winter: [['#ffffff'], 0.0],
  },
  oak: {
    spring: [['#7fb04a', '#94c45a', '#6c9c3c'], 1.0],
    autumn: [['#c8702e', '#b85a26', '#d88a3c'], 0.9],
    lateAutumn: [['#a8845c', '#987450', '#b89470'], 0.16], // 枯れ葉が少し残る
    winter: [['#8a6a4a'], 0.08],
  },
  sugi: {
    spring: [['#4a6c34', '#5c803e', '#3c5a2c'], 1.0],
    autumn: [['#4a6232', '#5a743a', '#3c5228'], 1.0],
    lateAutumn: [['#55663a', '#687c44', '#47592f'], 1.0],
    winter: [['#6a5a30', '#7a6636', '#58502a'], 1.0], // 冬は赤褐色がかる
  },
  pine: {
    spring: [['#3f6c30', '#56843e', '#335a28'], 1.0],
    autumn: [['#3c6630', '#52803c', '#305224'], 1.0],
    lateAutumn: [['#446c36', '#5a8a44', '#38602c'], 1.0],
    winter: [['#3e5a32', '#4e6a3a'], 1.0],
  },
};

const TWIG = { larch: '#957a6c', birch: '#7a5e62', oak: '#6a584c', sugi: '#5a3e2c', pine: '#6e5040' };

/** 小枝を再帰的に描く。leafFn(x, y, ang, depth) で葉を付ける */
function twigTree(ctx, rnd, x, y, ang, len, w, depth, opt, leafFn) {
  const bend = (rnd() - 0.5) * opt.wiggle;
  const x2 = x + Math.sin(ang + bend) * len, y2 = y - Math.cos(ang + bend) * len;
  ctx.lineWidth = Math.max(w, opt.minW || 1.5);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + Math.sin(ang) * len * 0.5, y - Math.cos(ang) * len * 0.5, x2, y2);
  ctx.stroke();
  leafFn(x, y, x2, y2, ang, depth);
  if (depth <= 0) return;
  const n = opt.split(depth, rnd);
  for (let i = 0; i < n; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const f = opt.at ? opt.at(i, n, rnd) : 0.4 + 0.6 * rnd();
    const bx = lerp(x, x2, f), by = lerp(y, y2, f);
    const a = ang + side * (opt.angle[0] + rnd() * opt.angle[1]);
    twigTree(ctx, rnd, bx, by, a, len * (opt.shrink[0] + rnd() * opt.shrink[1]), w * 0.62, depth - 1, opt, leafFn);
  }
  // 先端の延長
  if (opt.extend && depth > 0)
    twigTree(ctx, rnd, x2, y2, ang + (rnd() - 0.5) * 0.25, len * 0.6, w * 0.7, depth - 1, opt, leafFn);
}

function pick(rnd, arr) {
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

/** 種ごとの葉 (小枝スプレー) テクスチャ。基部は下端中央。 */
export function drawFoliage(species, season, seed = 1) {
  const S = 512, cv = canvas(S, S), ctx = cv.getContext('2d');
  const rnd = mulberry32(seed * 7919 + species.length);
  const [cols, amount] = SEASON_LEAF[species][season];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = TWIG[species];

  if (species === 'larch') {
    // 長枝から短枝が並び、短枝の先に針葉が放射状に束生する
    const rosettes = [];
    twigTree(ctx, rnd, S / 2, S, (rnd() - 0.5) * 0.2, S * 0.36, 5, 3,
      { wiggle: 0.15, split: (d) => (d >= 2 ? 7 : 4), angle: [0.7, 0.5], shrink: [0.45, 0.2], extend: true, minW: 1.8 },
      (x, y, x2, y2, ang, d) => {
        const n = d >= 2 ? 8 : 5;
        for (let i = 0; i < n; i++) {
          const f = (i + 0.5) / n;
          rosettes.push([lerp(x, x2, f) + (rnd() - 0.5) * 6, lerp(y, y2, f) + (rnd() - 0.5) * 6]);
        }
      });
    // 短枝の突起 (落葉後も見える)
    ctx.fillStyle = TWIG.larch;
    for (const [x, y] of rosettes) { ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 6.283); ctx.fill(); }
    for (const [x, y] of rosettes) {
      if (rnd() > amount) continue;
      const k = 14 + Math.floor(rnd() * 12);
      for (let i = 0; i < k; i++) {
        const a = -Math.PI / 2 + (rnd() - 0.5) * 2.6;
        const l = 9 + rnd() * 9;
        ctx.strokeStyle = pick(rnd, cols);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        ctx.stroke();
      }
    }
  } else if (species === 'birch' || species === 'oak') {
    const leaves = [];
    const birch = species === 'birch';
    twigTree(ctx, rnd, S / 2, S, (rnd() - 0.5) * 0.3, S * (birch ? 0.3 : 0.28), birch ? 5 : 6, birch ? 6 : 4,
      birch
        ? { wiggle: 0.35, split: (d) => (d > 3 ? 3 : 2), angle: [0.25, 0.4], shrink: [0.6, 0.15], extend: false, minW: 2.6 }
        : { wiggle: 0.6, split: () => 3, angle: [0.4, 0.5], shrink: [0.55, 0.15], extend: false, minW: 1.8 },
      (x, y, x2, y2, ang, d) => {
        if (d <= 1) leaves.push([x2, y2, ang]);
        if (d <= 2) leaves.push([lerp(x, x2, 0.5), lerp(y, y2, 0.5), ang]);
      });
    for (const [x, y, ang] of leaves) {
      const k = birch ? 3 : 4;
      for (let i = 0; i < k; i++) {
        if (rnd() > amount) continue;
        ctx.fillStyle = pick(rnd, cols);
        ctx.save();
        ctx.translate(x + (rnd() - 0.5) * 16, y + (rnd() - 0.5) * 16);
        ctx.rotate(ang + (rnd() - 0.5) * 2.2);
        ctx.beginPath();
        if (birch) {
          // 三角状卵形の葉
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(-8, -6, 0, -17);
          ctx.quadraticCurveTo(8, -6, 0, 0);
        } else {
          // 波状の切れ込みのある葉
          ctx.moveTo(0, 0);
          for (let j = 0; j <= 6; j++) {
            const t = j / 6;
            ctx.lineTo(-(6 + (j % 2) * 3) * Math.sin(t * Math.PI), -t * 26);
          }
          for (let j = 6; j >= 0; j--) {
            const t = j / 6;
            ctx.lineTo((6 + (j % 2) * 3) * Math.sin(t * Math.PI), -t * 26);
          }
        }
        ctx.fill();
        ctx.restore();
      }
    }
  } else if (species === 'sugi') {
    // 中軸から互生する小枝に、鎌状の短い針葉が密生した縄状の葉
    const strands = [];
    twigTree(ctx, rnd, S / 2, S, (rnd() - 0.5) * 0.15, S * 0.42, 5, 3,
      { wiggle: 0.2, split: (d) => (d >= 3 ? 8 : d === 2 ? 5 : 3), angle: [0.5, 0.4], shrink: [0.42, 0.18], extend: true },
      (x, y, x2, y2) => strands.push([x, y, x2, y2]));
    for (const [x, y, x2, y2] of strands) {
      const L = Math.hypot(x2 - x, y2 - y);
      const n = Math.max(3, Math.round(L / 2.2));
      const r0 = 7;
      for (let i = 0; i < n; i++) {
        const f = i / n;
        const px = lerp(x, x2, f), py = lerp(y, y2, f);
        const r = r0 * (1 - f * 0.55);
        for (let k = 0; k < 3; k++) {
          ctx.fillStyle = pick(rnd, cols);
          ctx.beginPath();
          ctx.ellipse(px + (rnd() - 0.5) * r, py + (rnd() - 0.5) * r, r * 0.45, r * 0.8, rnd() * 3, 0, 6.283);
          ctx.fill();
        }
      }
    }
    // ハイライト
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#9ab070';
    for (const [x, y, x2, y2] of strands)
      for (let i = 0; i < 6; i++) {
        const f = rnd();
        ctx.fillRect(lerp(x, x2, f) - 2, lerp(y, y2, f) - 3, 2, 2);
      }
    ctx.globalAlpha = 1;
  } else if (species === 'pine') {
    // 2本ずつ束生する長い針葉が枝先に房になる
    const tips = [];
    twigTree(ctx, rnd, S / 2, S, (rnd() - 0.5) * 0.3, S * 0.3, 6, 2,
      { wiggle: 0.3, split: () => 3, angle: [0.35, 0.45], shrink: [0.6, 0.2], extend: false },
      (x, y, x2, y2, ang, d) => { tips.push([x, y, x2, y2, ang, d]); });
    for (const [x, y, x2, y2, ang] of tips) {
      const n = 26;
      for (let i = 0; i < n; i++) {
        const f = 0.35 + 0.65 * (i / n);
        const px = lerp(x, x2, f), py = lerp(y, y2, f);
        for (const sgn of [-1, 1]) {
          const a = ang + sgn * (0.35 + rnd() * 0.6) * (1.2 - f * 0.5);
          const l = 26 + rnd() * 22;
          ctx.strokeStyle = pick(rnd, cols);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px + Math.sin(a) * l * 0.6, py - Math.cos(a) * l * 0.6, px + Math.sin(a) * l, py - Math.cos(a) * l + 4);
          ctx.stroke();
        }
      }
    }
  }
  return cv;
}

/** 樹皮テクスチャ (u: 周方向, v: 長さ方向 2m で一周) */
export function drawBark(species) {
  const W = 128, H = 256, cv = canvas(W, H), ctx = cv.getContext('2d');
  const rnd = mulberry32(species.length * 31 + 7);
  const strip = (col, n, wmin, wmax, hmin, hmax, a = 1) => {
    ctx.globalAlpha = a;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = Array.isArray(col) ? pick(rnd, col) : col;
      const x = rnd() * W, y = rnd() * H, w = wmin + rnd() * (wmax - wmin), h = hmin + rnd() * (hmax - hmin);
      ctx.fillRect(x, y, w, h);
      if (x + w > W) ctx.fillRect(x - W, y, w, h);
      if (y + h > H) ctx.fillRect(x, y - H, w, h);
    }
    ctx.globalAlpha = 1;
  };
  switch (species) {
    case 'larch':
      ctx.fillStyle = '#b4aaa2'; ctx.fillRect(0, 0, W, H);
      strip(['#8a7a70', '#b4a89e', '#7e6a60'], 260, 6, 18, 10, 40, 0.7);
      strip(['#5a4a42', '#4a3c36'], 90, 1, 2.5, 20, 70, 0.8); // 縦の割れ目
      strip(['#9a6a56'], 40, 4, 10, 6, 14, 0.35); // 赤みのある内樹皮
      break;
    case 'birch':
      ctx.fillStyle = '#ebe8e2'; ctx.fillRect(0, 0, W, H);
      strip(['#f6f4f0', '#d8d4cc'], 120, 10, 40, 3, 10, 0.6);
      strip(['#3a3230', '#2a2422', '#5a504a'], 70, 6, 26, 1, 3.5, 0.9); // 皮目
      strip(['#2a2220'], 10, 10, 30, 6, 16, 0.85); // 黒い斑
      break;
    case 'oak':
      ctx.fillStyle = '#6e665e'; ctx.fillRect(0, 0, W, H);
      strip(['#857c72', '#5c544c', '#7a7066'], 260, 5, 12, 20, 60, 0.8);
      strip(['#3a342e'], 110, 1.5, 3, 20, 80, 0.85);
      strip(['#8a9a6a'], 30, 6, 14, 6, 20, 0.25); // 地衣類
      break;
    case 'sugi':
      ctx.fillStyle = '#7a4c36'; ctx.fillRect(0, 0, W, H);
      strip(['#8c5a40', '#6a3e2c', '#9a6a4e', '#5c3626'], 300, 2, 6, 60, 200, 0.75); // 縦に長い繊維
      strip(['#3e2418'], 60, 1, 2, 80, 220, 0.6);
      break;
    case 'pine':
      ctx.fillStyle = '#86705e'; ctx.fillRect(0, 0, W, H);
      strip(['#7c6252', '#5a463a', '#86705e'], 160, 10, 24, 8, 22, 0.85); // 亀甲状の鱗片
      strip(['#2e2420'], 140, 10, 26, 1, 2, 0.9);
      strip(['#2e2420'], 90, 1, 2, 6, 20, 0.9);
      break;
  }
  return cv;
}

// ===========================================================================
// ジオメトリ ビルダー
// ===========================================================================
class Builder {
  constructor() {
    this.bark = { pos: [], nor: [], uv: [], col: [], idx: [] };
    this.leaf = { pos: [], nor: [], uv: [], col: [], idx: [] };
  }

  /** 折れ線に沿ったテーパー付きチューブ */
  tube(pts, radii, sides, tint = () => 1) {
    const B = this.bark;
    const base = B.pos.length / 3;
    const n = pts.length;
    const T = [], N = [], Bn = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
      T.push(new THREE.Vector3().subVectors(b, a).normalize());
    }
    let nrm = Math.abs(T[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    nrm = new THREE.Vector3().crossVectors(T[0], nrm).normalize();
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        // 平行移動フレーム
        const axis = new THREE.Vector3().crossVectors(T[i - 1], T[i]);
        const s = axis.length();
        if (s > 1e-6) nrm.applyAxisAngle(axis.normalize(), Math.asin(clamp(s, -1, 1)));
      }
      N.push(nrm.clone());
      Bn.push(new THREE.Vector3().crossVectors(T[i], nrm).normalize());
    }
    let vlen = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) vlen += pts[i].distanceTo(pts[i - 1]);
      const tv = tint(pts[i], i / (n - 1));
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const dx = Math.cos(a), dy = Math.sin(a);
        const nx = N[i].x * dx + Bn[i].x * dy, ny = N[i].y * dx + Bn[i].y * dy, nz = N[i].z * dx + Bn[i].z * dy;
        B.pos.push(pts[i].x + nx * radii[i], pts[i].y + ny * radii[i], pts[i].z + nz * radii[i]);
        B.nor.push(nx, ny, nz);
        B.uv.push(j / sides, vlen / 2);
        if (Array.isArray(tv)) B.col.push(tv[0], tv[1], tv[2]);
        else B.col.push(tv, tv, tv);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < sides; j++) {
        const a = base + i * (sides + 1) + j, b = a + sides + 1;
        B.idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }

  /** 葉カード: base から dir 方向へ伸びる w×h の四角形 */
  card(base, dir, side, w, h, normal, ao) {
    const L = this.leaf;
    const b = L.pos.length / 3;
    const hw = w / 2;
    const c = [
      [base.x - side.x * hw, base.y - side.y * hw, base.z - side.z * hw, 0, 0],
      [base.x + side.x * hw, base.y + side.y * hw, base.z + side.z * hw, 1, 0],
      [base.x + side.x * hw + dir.x * h, base.y + side.y * hw + dir.y * h, base.z + side.z * hw + dir.z * h, 1, 1],
      [base.x - side.x * hw + dir.x * h, base.y - side.y * hw + dir.y * h, base.z - side.z * hw + dir.z * h, 0, 1],
    ];
    for (const [x, y, z, u, v] of c) {
      L.pos.push(x, y, z);
      L.nor.push(normal.x, normal.y, normal.z);
      L.uv.push(u, v);
      L.col.push(ao, ao, ao);
    }
    L.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }

  geometry(part) {
    const P = this[part];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(P.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(P.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(P.col, 3));
    g.setIndex(P.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** 枝の経路: 方向 dir に長さ L、先端を lift だけ持ち上げる/垂らす */
function branchPath(start, dir, L, lift, segs = 4, wob = 0, rnd = Math.random) {
  const pts = [start.clone()];
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const p = start.clone().addScaledVector(dir, L * t);
    p.y += lift * t * t;
    if (wob) p.add(V((rnd() - 0.5) * wob, (rnd() - 0.5) * wob, (rnd() - 0.5) * wob));
    pts.push(p);
  }
  return pts;
}

function dirFrom(az, elev) {
  return V(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
}

function randomSide(dir, rnd) {
  const r = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5);
  const s = new THREE.Vector3().crossVectors(dir, r);
  if (s.lengthSq() < 1e-4) s.set(1, 0, 0);
  return s.normalize();
}

/** カードの法線: 幹軸から外向き + 上向き (樹冠を立体的に見せる) */
function crownNormal(p, cy, up = 0.6) {
  const n = V(p.x, (p.y - cy) * 0.6, p.z);
  if (n.lengthSq() < 1e-4) n.set(0, 1, 0);
  n.normalize().addScaledVector(UP, up).normalize();
  return n;
}

function taper(n, r0, r1, pow = 1) {
  return Array.from({ length: n }, (_, i) => lerp(r0, r1, Math.pow(i / (n - 1), pow)));
}

function trunkPts(H, segs, lean, rnd, curve = 0) {
  const pts = [];
  const ph = rnd() * 6.28;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    pts.push(V(lean.x * t * t + Math.sin(t * 3 + ph) * curve * t, t * H, lean.z * t * t + Math.cos(t * 2.3 + ph) * curve * t));
  }
  return pts;
}

function onTrunk(pts, y) {
  const H = pts[pts.length - 1].y;
  const f = clamp(y / H, 0, 1) * (pts.length - 1);
  const i = Math.min(Math.floor(f), pts.length - 2);
  return pts[i].clone().lerp(pts[i + 1], f - i);
}

// ---------------------------------------------------------------------------
// 樹種ごとの形
// ---------------------------------------------------------------------------
function buildLarch(B, rnd) {
  const H = 22 + rnd() * 2;
  const tp = trunkPts(H, 10, V((rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.4), rnd, 0.08);
  B.tube(tp, taper(tp.length, 0.26, 0.02, 0.9).map((r, i) => (i === 0 ? r * 1.25 : r)), 8);
  const crown0 = H * 0.42;
  // 下枝の枯れ枝
  for (let y = 2.5; y < crown0; y += 0.9 + rnd()) {
    const s = onTrunk(tp, y);
    const d = dirFrom(rnd() * 6.28, -0.2 + rnd() * 0.3);
    B.tube(branchPath(s, d, 0.4 + rnd() * 0.9, -0.05, 1), [0.025, 0.005], 3);
  }
  let az = rnd() * 6.28;
  for (let y = crown0; y < H - 0.3; y += 0.5 + rnd() * 0.35) {
    const t = (y - crown0) / (H - crown0);
    const k = 2 + Math.floor(rnd() * 3);
    for (let b = 0; b < k; b++) {
      az += 2.39996 + (rnd() - 0.5) * 0.6;
      const L = (0.35 + 3.4 * Math.pow(1 - t, 1.05)) * (0.75 + rnd() * 0.45);
      const elev = lerp(-0.28, 0.4, t) + (rnd() - 0.5) * 0.2;
      const d = dirFrom(az, elev);
      const s = onTrunk(tp, y);
      const path = branchPath(s, d, L, L * 0.12, 3, 0.05, rnd);
      B.tube(path, taper(path.length, 0.018 + 0.03 * (L / 3.8), 0.004), L > 1.5 ? 4 : 3);
      // 葉カード
      const n = Math.max(1, Math.round(L / 0.42));
      for (let c = 0; c < n; c++) {
        const f = 0.15 + 0.85 * ((c + rnd() * 0.6) / n);
        const p = path[0].clone().lerp(path[path.length - 1], f);
        p.y += L * 0.12 * f * f;
        const cd = d.clone().addScaledVector(V(rnd() - 0.5, rnd() * 0.6, rnd() - 0.5), 0.6).normalize();
        const sz = (1.05 + rnd() * 0.55) * lerp(1.15, 0.7, t);
        B.card(p, cd, randomSide(cd, rnd), sz, sz, crownNormal(p, H * 0.7), lerp(0.7, 1, Math.min(1, f + t * 0.5)));
      }
    }
  }
  // 梢
  const top = tp[tp.length - 1];
  for (let i = 0; i < 3; i++) {
    const cd = V((rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3).normalize();
    B.card(top.clone().addScaledVector(UP, -1.0), cd, randomSide(cd, rnd), 0.7, 1.1, UP, 1);
  }
  return H;
}

function buildBirch(B, rnd) {
  const H = 15 + rnd() * 3;
  const lean = V((rnd() - 0.5) * 1.6, 0, (rnd() - 0.5) * 1.6);
  const tp = trunkPts(H, 10, lean, rnd, 0.25);
  const whiteTint = (p, t) => (t < 0.06 ? 0.55 : 1); // 根元は黒ずむ
  B.tube(tp, taper(tp.length, 0.17, 0.015, 0.8), 8, whiteTint);
  const c0 = H * 0.38;
  let az = rnd() * 6.28;
  for (let y = c0; y < H - 0.5; y += 0.7 + rnd() * 0.6) {
    const t = (y - c0) / (H - c0);
    az += 2.39996 + (rnd() - 0.5) * 0.8;
    const L = (1.2 + 3.6 * Math.pow(1 - t, 0.8)) * (0.7 + rnd() * 0.5);
    const d = dirFrom(az, 0.75 + rnd() * 0.35 - t * 0.2);
    const s = onTrunk(tp, y);
    const path = branchPath(s, d, L, -L * 0.15, 4, 0.12, rnd);
    B.tube(path, taper(path.length, 0.06 * (L / 4.8) + 0.015, 0.006), 4, () => 0.9);
    // 二次枝と垂れる小枝
    const k = 4 + Math.floor(rnd() * 3);
    for (let j = 0; j < k; j++) {
      const f = 0.3 + 0.65 * rnd();
      const p = path[0].clone().lerp(path[path.length - 1], f);
      const d2 = dirFrom(az + (rnd() - 0.5) * 2, 0.4 + rnd() * 0.5);
      const L2 = L * (0.35 + rnd() * 0.3);
      const p2 = branchPath(p, d2, L2, -L2 * 0.2, 2, 0.05, rnd);
      B.tube(p2, [0.018, 0.012, 0.004], 3, () => 0.85);
      for (const q of [p2[1], p2[2]]) {
        const cd = d2.clone().addScaledVector(UP, -1.3 - rnd()).normalize(); // 垂れ下がる
        const sz = 1.6 + rnd() * 0.8;
        B.card(q.clone().addScaledVector(UP, 0.25), cd, randomSide(cd, rnd), sz, sz * 1.1, crownNormal(q, H * 0.72), 0.65 + 0.35 * rnd());
        const cu = d2.clone().addScaledVector(UP, 0.5).normalize();
        B.card(q, cu, randomSide(cu, rnd), sz * 0.8, sz * 0.8, crownNormal(q, H * 0.72), 0.75 + 0.25 * rnd());
      }
    }
  }
  return H;
}

function buildOak(B, rnd) {
  const H = 13 + rnd() * 3;
  const fork = 3.5 + rnd() * 1.5;
  const tp = trunkPts(fork, 4, V((rnd() - 0.5) * 0.6, 0, (rnd() - 0.5) * 0.6), rnd, 0.15);
  B.tube(tp, taper(tp.length, 0.34, 0.24).map((r, i) => (i === 0 ? r * 1.3 : r)), 9);
  const top = tp[tp.length - 1];
  const leaders = 2 + Math.floor(rnd() * 2);
  let az0 = rnd() * 6.28;
  for (let l = 0; l < leaders; l++) {
    const az = az0 + (l / leaders) * 6.28 + (rnd() - 0.5) * 0.6;
    const d = dirFrom(az, 1.05 + rnd() * 0.25);
    const Ll = H - fork - 1 + rnd() * 1.5;
    const lp = branchPath(top, d, Ll, 0, 6, 0.4, rnd);
    B.tube(lp, taper(lp.length, 0.19, 0.03), 6);
    for (let i = 1; i < lp.length; i++) {
      const t = i / (lp.length - 1);
      const n = 2;
      for (let b = 0; b < n; b++) {
        const baz = az + (rnd() - 0.5) * 3.2;
        const L = (2.2 + 2.6 * (1 - t)) * (0.7 + rnd() * 0.5);
        const bd = dirFrom(baz, 0.2 + rnd() * 0.5);
        const bp = branchPath(lp[i], bd, L, L * 0.1, 4, 0.25, rnd);
        B.tube(bp, taper(bp.length, 0.07 * (1 - t * 0.5), 0.008), 4);
        for (let c = 2; c < bp.length; c++) {
          const q = bp[c];
          for (let k = 0; k < 2; k++) {
            const cd = bd.clone().addScaledVector(V(rnd() - 0.5, rnd() * 1.2, rnd() - 0.5), 0.8).normalize();
            const sz = 1.3 + rnd() * 0.7;
            B.card(q, cd, randomSide(cd, rnd), sz, sz, crownNormal(q, H * 0.65), 0.6 + 0.4 * (c / bp.length));
          }
        }
      }
    }
  }
  return H;
}

function buildSugi(B, rnd) {
  const H = 23 + rnd() * 4;
  const tp = trunkPts(H, 10, V((rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3), rnd, 0.04);
  B.tube(tp, taper(tp.length, 0.36, 0.02, 0.9).map((r, i) => (i === 0 ? r * 1.35 : r)), 8);
  const c0 = H * 0.32;
  // 下枝の枯れ枝
  for (let y = 2; y < c0; y += 0.8 + rnd()) {
    const d = dirFrom(rnd() * 6.28, -0.3 + rnd() * 0.3);
    B.tube(branchPath(onTrunk(tp, y), d, 0.3 + rnd() * 0.8, -0.05, 1), [0.03, 0.006], 3);
  }
  let az = rnd() * 6.28;
  for (let y = c0; y < H - 0.4; y += 0.42 + rnd() * 0.3) {
    const t = (y - c0) / (H - c0);
    const k = 3;
    for (let b = 0; b < k; b++) {
      az += 2.39996 + (rnd() - 0.5) * 0.5;
      const L = (0.3 + 2.5 * Math.pow(1 - t, 0.95)) * (0.8 + rnd() * 0.35);
      const d = dirFrom(az, lerp(-0.15, 0.55, t) + (rnd() - 0.5) * 0.2);
      const s = onTrunk(tp, y);
      const path = branchPath(s, d, L, L * 0.2, 2, 0.04, rnd);
      B.tube(path, [0.035 * (L / 2.8) + 0.01, 0.02, 0.006], 3);
      const n = Math.max(2, Math.round(L / 0.38) + 1);
      for (let c = 0; c < n; c++) {
        const f = 0.15 + 0.85 * (c / n) + rnd() * 0.1;
        const p = path[0].clone().lerp(path[path.length - 1], Math.min(f, 1));
        p.y += L * 0.2 * f * f;
        const cd = d.clone().addScaledVector(V(rnd() - 0.5, 0.5 + rnd() * 0.6, rnd() - 0.5), 0.7).normalize();
        const sz = (1.25 + rnd() * 0.5) * lerp(1.1, 0.6, t);
        B.card(p, cd, randomSide(cd, rnd), sz, sz * 1.1, crownNormal(p, H * 0.6, 0.45), lerp(0.6, 1, Math.min(1, f * 0.7 + t * 0.5)));
      }
    }
  }
  const top = tp[tp.length - 1];
  for (let i = 0; i < 4; i++) {
    const cd = V((rnd() - 0.5) * 0.4, 1, (rnd() - 0.5) * 0.4).normalize();
    B.card(top.clone().addScaledVector(UP, -1.3), cd, randomSide(cd, rnd), 0.7, 1.4, UP, 1);
  }
  return H;
}

function buildPine(B, rnd) {
  const H = 16 + rnd() * 3;
  const tp = trunkPts(H, 10, V((rnd() - 0.5) * 2.4, 0, (rnd() - 0.5) * 2.4), rnd, 0.6);
  // アカマツ: 上部の幹は赤褐色
  const tint = (p, t) => {
    const k = clamp((t - 0.4) / 0.3, 0, 1);
    return [lerp(0.9, 1.45, k), lerp(0.9, 0.85, k), lerp(0.9, 0.62, k)];
  };
  B.tube(tp, taper(tp.length, 0.27, 0.03, 0.9).map((r, i) => (i === 0 ? r * 1.25 : r)), 8, tint);
  const c0 = H * 0.55;
  for (let y = 3; y < c0; y += 1.2 + rnd() * 1.2) {
    const d = dirFrom(rnd() * 6.28, -0.2 + rnd() * 0.4);
    B.tube(branchPath(onTrunk(tp, y), d, 0.4 + rnd() * 1.2, 0, 1), [0.035, 0.008], 3, tint);
  }
  let az = rnd() * 6.28;
  for (let y = c0; y < H - 0.3; y += 0.6 + rnd() * 0.5) {
    const t = (y - c0) / (H - c0);
    const k = 2 + Math.floor(rnd() * 2);
    for (let b = 0; b < k; b++) {
      az += 2.39996 + (rnd() - 0.5) * 0.8;
      const L = (0.8 + 4.2 * Math.pow(1 - t, 0.7)) * (0.7 + rnd() * 0.45);
      const d = dirFrom(az, lerp(0.05, 0.5, t) + (rnd() - 0.5) * 0.25);
      const s = onTrunk(tp, y);
      const path = branchPath(s, d, L, L * 0.25, 4, 0.2, rnd);
      B.tube(path, taper(path.length, 0.06 * (L / 5) + 0.02, 0.01), 4, () => [1.25, 0.88, 0.7]);
      // 枝先の葉の塊 (平たい層状)
      const tips = [path[path.length - 1], path[path.length - 2]];
      if (L > 2.5) {
        const d2 = dirFrom(az + (rnd() - 0.5) * 1.6, 0.25);
        const p2 = branchPath(path[2], d2, L * 0.45, L * 0.1, 2, 0.1, rnd);
        B.tube(p2, [0.025, 0.015, 0.006], 3, () => [1.25, 0.88, 0.7]);
        tips.push(p2[2]);
      }
      for (const q of tips) {
        const m = 8 + Math.floor(rnd() * 3);
        for (let c = 0; c < m; c++) {
          const a = (c / m) * 6.28 + rnd();
          const cd = V(Math.cos(a), 0.55 + rnd() * 0.5, Math.sin(a)).normalize();
          const sz = 1.5 + rnd() * 0.6;
          const base = q.clone().addScaledVector(V(Math.cos(a), 0, Math.sin(a)), -0.15);
          B.card(base, cd, randomSide(cd, rnd), sz, sz, crownNormal(q, H * 0.8, 0.9), 0.7 + 0.3 * rnd());
        }
      }
    }
  }
  return H;
}

const BUILDERS = { larch: buildLarch, birch: buildBirch, oak: buildOak, sugi: buildSugi, pine: buildPine };

/** 1本の樹木モデル (幹ジオメトリ・葉ジオメトリ・基準高さ) */
export function buildTree(species, seed) {
  const B = new Builder();
  const H = BUILDERS[species](B, mulberry32(seed));
  return { bark: B.geometry('bark'), leaf: B.geometry('leaf'), H };
}

/**
 * Lambert マテリアルの両面描画で、裏面の法線反転を止める
 * (カードの法線は樹冠の外向きに揃えてあるため)
 */
export function noBackfaceFlip(mat, glow = 0.22) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', `
      #include <normal_fragment_begin>
      #ifdef DOUBLE_SIDED
        normal *= faceDirection;
      #endif
    `)
      // 葉を透過する光 (陰側が真っ黒にならないように)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(3)};`);
  };
  return mat;
}
