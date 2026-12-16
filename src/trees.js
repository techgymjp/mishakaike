import * as THREE from 'three';
import { mulberry32, vnoise, smoothstep, lerp } from './util.js';

// ---------------------------------------------------------------------------
// 樹冠テクスチャ (Canvas で手続き生成)
// ---------------------------------------------------------------------------
const CROWN_STYLE = {
  // [枝の色, 葉の色, 葉の量 0..1]
  larch: {
    spring: ['#6d625a', '#8fbf4a', 0.85],
    autumn: ['#6d625a', '#e09a32', 0.8],
    lateAutumn: ['#a48a7e', '#e2b49c', 0.22], // 写真: 葉を落としかけた桃褐色の梢
    winter: ['#7a6e68', '#cfc8c2', 0.0],
  },
  birch: {
    spring: ['#5a4f4d', '#9cc85a', 0.7],
    autumn: ['#5a4f4d', '#e8c24a', 0.6],
    lateAutumn: ['#6e6266', '#a08a78', 0.0],
    winter: ['#6e6266', '#ffffff', 0.0],
  },
  oak: {
    spring: ['#5b4d42', '#7eb04a', 0.8],
    autumn: ['#5b4d42', '#c0662e', 0.7],
    lateAutumn: ['#7a6a62', '#9a7550', 0.06],
    winter: ['#6e625c', '#ffffff', 0.0],
  },
};

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** カラマツ: まっすぐな幹から水平に短い枝が出る細い円錐形 */
function drawLarch(season, seed) {
  const [twig, leaf, amount] = CROWN_STYLE.larch[season];
  const W = 128, H = 512, cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const t = rnd(); // 0=頂部 1=下端
    const y = 8 + t * (H - 12);
    const len = (0.12 + 0.88 * Math.pow(t, 0.8)) * (W * 0.5) * (0.6 + 0.4 * rnd());
    const dir = rnd() < 0.5 ? -1 : 1;
    const droop = (6 + 14 * t) * rnd();
    ctx.strokeStyle = twig;
    ctx.lineWidth = 1.6 - t * 0.4;
    ctx.beginPath();
    ctx.moveTo(W / 2, y);
    ctx.quadraticCurveTo(W / 2 + dir * len * 0.5, y + 2, W / 2 + dir * len, y + droop);
    ctx.stroke();
    // 細かい小枝
    ctx.lineWidth = 0.7;
    for (let k = 0; k < 5; k++) {
      const s = 0.25 + 0.7 * rnd();
      const sx = W / 2 + dir * len * s, sy = y + droop * s * s;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + dir * (3 + 6 * rnd()), sy + (rnd() - 0.6) * 8);
      ctx.stroke();
    }
    // 葉 (針葉の房)
    ctx.fillStyle = leaf;
    const nLeaf = Math.round(len * 0.55 * amount);
    for (let k = 0; k < nLeaf; k++) {
      const s = rnd();
      const lx = W / 2 + dir * len * s + (rnd() - 0.5) * 6;
      const ly = y + droop * s * s + (rnd() - 0.5) * 7;
      ctx.globalAlpha = 0.6 + 0.4 * rnd();
      ctx.beginPath();
      ctx.arc(lx, ly, 1.3 + rnd() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // 細い幹 (梢)
  ctx.strokeStyle = twig;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.stroke();
  return cv;
}

/** 落葉広葉樹 (シラカバ / ミズナラ): 枝分かれする扇形の樹冠 */
function drawBroadleaf(kind, season, seed) {
  const [twig, leaf, amount] = CROWN_STYLE[kind][season];
  const W = 256, H = 256, cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.lineCap = 'round';
  ctx.strokeStyle = twig;
  const leaves = [];
  const spread = kind === 'birch' ? 0.42 : 0.62;
  function branch(x, y, ang, len, w, depth) {
    const x2 = x + Math.sin(ang) * len, y2 = y - Math.cos(ang) * len;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (depth === 0 || len < 4) {
      leaves.push([x2, y2]);
      return;
    }
    const k = depth > 3 ? 2 : 2 + (rnd() < 0.4 ? 1 : 0);
    for (let i = 0; i < k; i++) {
      const a = ang + (rnd() - 0.5) * 2 * spread + (i - (k - 1) / 2) * 0.35;
      branch(x2, y2, a * 0.92, len * (0.68 + rnd() * 0.15), w * 0.68, depth - 1);
    }
  }
  const trunks = kind === 'birch' ? 1 : 2;
  for (let t = 0; t < trunks; t++) branch(W / 2, H, (rnd() - 0.5) * 0.3, H * 0.3, 5, 7);
  ctx.fillStyle = leaf;
  if (amount > 0)
    for (const [x, y] of leaves)
      for (let k = 0; k < 6 * amount; k++) {
        ctx.globalAlpha = 0.7 + 0.3 * rnd();
        ctx.beginPath();
        ctx.arc(x + (rnd() - 0.5) * 14, y + (rnd() - 0.5) * 12, 2 + rnd() * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
  ctx.globalAlpha = 1;
  return cv;
}

function drawGrass(season) {
  const W = 128, H = 128, cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  const rnd = mulberry32(77);
  const cols = {
    spring: ['#6f9a3a', '#93b84e', '#577a2c'],
    autumn: ['#a89048', '#c2a65a', '#8c7a3a'],
    lateAutumn: ['#cfb27a', '#e3c891', '#b09060'],
    winter: ['#d8d0c0', '#e8e2d8', '#c0b8a8'],
  }[season];
  for (let i = 0; i < 160; i++) {
    const x0 = W / 2 + (rnd() - 0.5) * W * 0.35;
    const h = H * (0.45 + 0.5 * rnd());
    const bend = (rnd() - 0.5) * W * 0.7;
    ctx.strokeStyle = cols[i % 3];
    ctx.lineWidth = 1 + rnd() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, H);
    ctx.quadraticCurveTo(x0 + bend * 0.2, H - h * 0.6, x0 + bend, H - h);
    ctx.stroke();
  }
  return cv;
}

function barkTexture(kind) {
  const W = 32, H = 512, cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  const rnd = mulberry32(kind === 'birch' ? 5 : 9);
  if (kind === 'birch') {
    ctx.fillStyle = '#ece9e2';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = rnd() < 0.7 ? '#2a2624' : '#8d857c';
      ctx.fillRect(rnd() * W, rnd() * H, 3 + rnd() * 12, 1 + rnd() * 2.5);
    }
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 300; i++) {
      const g = 150 + rnd() * 90;
      ctx.fillStyle = `rgb(${g},${g * 0.95},${g * 0.9})`;
      ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 6 + rnd() * 20);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// ジオメトリ
// ---------------------------------------------------------------------------
/**
 * 交差カード (表裏を別面にし、法線は上向き寄りにして柔らかい陰影にする)
 * 単位: 幅 1, 高さ 1。y0..y1 の範囲に配置。
 */
function crossCards(planes, y0, y1, width = 1) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let p = 0; p < planes; p++) {
    const a = (p / planes) * Math.PI;
    const dx = Math.cos(a) * 0.5 * width, dz = Math.sin(a) * 0.5 * width;
    const nx = -Math.sin(a), nz = Math.cos(a);
    for (const side of [1, -1]) {
      const b = pos.length / 3;
      const n = new THREE.Vector3(nx * side * 0.45, 0.9, nz * side * 0.45).normalize();
      pos.push(-dx, y0, -dz, dx, y0, dz, dx, y1, dz, -dx, y1, -dz);
      for (let k = 0; k < 4; k++) nor.push(n.x, n.y, n.z);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      if (side === 1) idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function trunkGeometry(radius, top = 0.95, taper = 0.25) {
  const g = new THREE.CylinderGeometry(radius * taper, radius, top, 6, 1, true);
  g.translate(0, top / 2 - 0.02, 0);
  return g;
}

/** モミ・アカマツなど常緑針葉樹 (円錐を重ねた立体) */
function firGeometry(seed) {
  const rnd = mulberry32(seed);
  const parts = [];
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 0.22 + t * 0.62;
    const r = 0.5 * (1 - t * 0.85);
    const c = new THREE.ConeGeometry(r, 0.26 - t * 0.06, 8, 1, true);
    c.translate(0, y + 0.1, 0);
    parts.push(c);
  }
  const g = mergeGeos(parts);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (0.85 + rnd() * 0.3));
    p.setZ(i, p.getZ(i) * (0.85 + rnd() * 0.3));
    const v = 0.55 + 0.45 * y;
    col[i * 3] = v;
    col[i * 3 + 1] = v;
    col[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** アカマツ: 上部に平たい葉の塊 */
function pineGeometry(seed) {
  const rnd = mulberry32(seed);
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.IcosahedronGeometry(0.22 + rnd() * 0.1, 0);
    s.scale(1.3, 0.45, 1.3);
    s.translate((rnd() - 0.5) * 0.55, 0.62 + rnd() * 0.32, (rnd() - 0.5) * 0.55);
    parts.push(s);
  }
  const g = mergeGeos(parts);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = 0.6 + 0.4 * (p.getY(i) - 0.55) / 0.45;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function mergeGeos(list) {
  let vc = 0, ic = 0;
  const geos = list.map((g) => (g.index ? g : g));
  for (const g of geos) {
    vc += g.attributes.position.count;
    ic += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(vc * 3);
  const idx = [];
  let vo = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vo * 3);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.array[i] + vo);
    else for (let i = 0; i < g.attributes.position.count; i++) idx.push(i + vo);
    vo += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setIndex(idx);
  void ic;
  return out;
}

function rockGeometry(seed) {
  const rnd = mulberry32(seed);
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.75 + rnd() * 0.4;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.6, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// 森の生成
// ---------------------------------------------------------------------------
const TYPES = ['larch', 'birch', 'oak', 'fir', 'pine'];

export function createForest(T, season, quality = 1, clearings = []) {
  const group = new THREE.Group();
  const rnd = mulberry32(20241116);
  const half = T.innerSize / 2 - 8;
  const cell = 4.3 / Math.sqrt(quality);
  const inst = { larch: [], birch: [], oak: [], fir: [], pine: [] };

  for (let gy = -half; gy < half; gy += cell)
    for (let gx = -half; gx < half; gx += cell) {
      const x = gx + rnd() * cell, y = gy + rnd() * cell;
      const r = Math.hypot(x, y);
      let p = lerp(0.95, 0.3, smoothstep(230, 600, r));
      const sdf = T.field(T.pondSdf, x, y);
      if (sdf > -0.8) continue; // 水中
      const rd = T.field(T.roadDist, x, y);
      const dd = T.field(T.damDist, x, y);
      if (rd < 7 || dd < 11) continue;
      if (clearings.some(([cx, cy]) => Math.hypot(x - cx, y - cy) < 15)) continue;
      // 道路と池の間はひらけた草地 (撮影ポイント付近)
      p *= lerp(0.25, 1, smoothstep(8, 28, rd));
      // 林のギャップ
      p *= smoothstep(0.06, 0.22, vnoise(x * 0.012, y * 0.012, 21));
      if (rnd() > p) continue;

      const shore = 1 - smoothstep(2, 30, -sdf);
      const patch = vnoise(x * 0.008, y * 0.008, 33); // 植林の区画
      const ev = vnoise(x * 0.03, y * 0.03, 44);
      let type;
      const u = rnd();
      if (ev > 0.72 && u < 0.55) type = rnd() < 0.6 ? 'fir' : 'pine';
      else if (u < 0.08 + 0.18 * shore) type = 'birch';
      else if (u < 0.16 + 0.22 * shore + 0.25 * (1 - patch)) type = 'oak';
      else if (u < 0.2 + 0.22 * shore + 0.25 * (1 - patch) + 0.06) type = rnd() < 0.5 ? 'fir' : 'pine';
      else type = 'larch';

      const h0 = T.heightAt(x, y);
      let H, W;
      switch (type) {
        case 'larch': H = 19 + rnd() * 8; W = 4.5 + rnd() * 2.2; break;
        case 'birch': H = 13 + rnd() * 6; W = 6 + rnd() * 3; break;
        case 'oak': H = 11 + rnd() * 6; W = 9 + rnd() * 4; break;
        case 'fir': H = 13 + rnd() * 9; W = 5 + rnd() * 2.5; break;
        case 'pine': H = 14 + rnd() * 6; W = 6.5 + rnd() * 3; break;
      }
      inst[type].push({ x, y, h0: h0 - 0.3, H, W, rot: rnd() * Math.PI * 2, tilt: (rnd() - 0.5) * 0.05, c: rnd() });
    }

  // 共通の行列生成
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), t = new THREE.Vector3();
  function fill(mesh, list, sx = (d) => d.W, sy = (d) => d.H) {
    list.forEach((d, i) => {
      e.set(d.tilt, d.rot, d.tilt * 0.7);
      q.setFromEuler(e);
      s.set(sx(d), sy(d), sx(d));
      t.set(d.x, d.h0, -d.y);
      m4.compose(t, q, s);
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  }

  const crownMats = {};
  const crownTex = {};
  function crownTexture(kind, ssn) {
    const cv = kind === 'larch' ? drawLarch(ssn, 1) : drawBroadleaf(kind, ssn, kind === 'birch' ? 2 : 3);
    const tx = new THREE.CanvasTexture(cv);
    tx.colorSpace = THREE.SRGBColorSpace;
    tx.anisotropy = 4;
    return tx;
  }
  function crownMaterial(kind) {
    crownTex[kind] = crownTexture(kind, season);
    const m = new THREE.MeshLambertMaterial({ map: crownTex[kind], alphaTest: 0.35, side: THREE.FrontSide });
    crownMats[kind] = m;
    return m;
  }

  // --- カラマツ
  const larchTrunk = new THREE.InstancedMesh(trunkGeometry(0.045, 0.97, 0.15), new THREE.MeshLambertMaterial({ map: barkTexture('larch'), color: 0xc4b8b0 }), inst.larch.length);
  fill(larchTrunk, inst.larch);
  const larchCrown = new THREE.InstancedMesh(crossCards(3, 0.38, 1.0, 1.0), crownMaterial('larch'), inst.larch.length);
  fill(larchCrown, inst.larch);

  // --- シラカバ (白い幹)
  const birchTrunk = new THREE.InstancedMesh(trunkGeometry(0.025, 0.8, 0.3), new THREE.MeshLambertMaterial({ map: barkTexture('birch') }), inst.birch.length);
  fill(birchTrunk, inst.birch);
  const birchCrown = new THREE.InstancedMesh(crossCards(3, 0.3, 1.0, 1.0), crownMaterial('birch'), inst.birch.length);
  fill(birchCrown, inst.birch);

  // --- ミズナラ等の落葉樹
  const oakTrunk = new THREE.InstancedMesh(trunkGeometry(0.03, 0.45, 0.5), new THREE.MeshLambertMaterial({ map: barkTexture('oak'), color: 0x6e645e }), inst.oak.length);
  fill(oakTrunk, inst.oak);
  const oakCrown = new THREE.InstancedMesh(crossCards(3, 0.0, 1.0, 1.0), crownMaterial('oak'), inst.oak.length);
  fill(oakCrown, inst.oak);

  // --- モミ
  const firTrunk = new THREE.InstancedMesh(trunkGeometry(0.04, 0.6, 0.5), new THREE.MeshLambertMaterial({ color: 0x4a3c33 }), inst.fir.length);
  fill(firTrunk, inst.fir);
  const fir = new THREE.InstancedMesh(firGeometry(7), new THREE.MeshLambertMaterial({ color: 0x3b5a37, vertexColors: true }), inst.fir.length);
  fill(fir, inst.fir);

  // --- アカマツ
  const pineTrunk = new THREE.InstancedMesh(trunkGeometry(0.035, 0.85, 0.5), new THREE.MeshLambertMaterial({ map: barkTexture('pine'), color: 0x9a5a3e }), inst.pine.length);
  fill(pineTrunk, inst.pine);
  const pine = new THREE.InstancedMesh(pineGeometry(8), new THREE.MeshLambertMaterial({ color: 0x3e5a2e, vertexColors: true }), inst.pine.length);
  fill(pine, inst.pine);

  // 個体ごとの色ゆらぎ
  const col = new THREE.Color();
  for (const [mesh, list, base] of [
    [larchCrown, inst.larch, 0.12], [birchCrown, inst.birch, 0.1], [oakCrown, inst.oak, 0.12],
    [fir, inst.fir, 0.18], [pine, inst.pine, 0.15], [larchTrunk, inst.larch, 0.15],
  ]) {
    list.forEach((d, i) => {
      const v = 1 - base + base * 2 * d.c;
      mesh.setColorAt(i, col.setRGB(v, v, v * (0.97 + 0.06 * d.c)));
    });
    mesh.instanceColor.needsUpdate = true;
  }

  // --- 湖岸の枯れ草・水中のスゲの株
  const grassList = [];
  const rg = mulberry32(99);
  for (let i = 0; i < 6000 * quality && grassList.length < 2600 * quality; i++) {
    const a = rg() * Math.PI * 2, r = 60 + rg() * 110;
    const x = Math.cos(a) * r * 1.2, y = Math.sin(a) * r * 0.7;
    const sdf = T.field(T.pondSdf, x, y);
    const rd = T.field(T.roadDist, x, y);
    if (rd < 4.5) continue;
    let w;
    if (sdf < 0 && sdf > -18) {
      if (rg() > 1 - smoothstep(0, 18, -sdf) * 0.9) continue;
      w = 0.6 + rg() * 0.9;
    } else if (sdf >= 0.6 && sdf < 5 && vnoise(x * 0.05, y * 0.05, 61) > 0.55) {
      w = 1.2 + rg() * 1.6; // スゲの株 (写真の水中の草むら)
    } else continue;
    const h0 = Math.max(T.heightAt(x, y), sdf > 0 ? -0.25 : -10);
    grassList.push({ x, y, h0: h0 - 0.05, W: w, H: w * (0.45 + rg() * 0.3), rot: rg() * 6.28, tilt: 0, c: rg() });
  }
  const grassTex = new THREE.CanvasTexture(drawGrass(season));
  grassTex.colorSpace = THREE.SRGBColorSpace;
  const grassMat = new THREE.MeshLambertMaterial({ map: grassTex, alphaTest: 0.4 });
  const grass = new THREE.InstancedMesh(crossCards(3, 0, 1, 1), grassMat, grassList.length);
  fill(grass, grassList);
  grass.castShadow = false;

  // --- 湖岸の岩 (苔むした安山岩)
  const rockList = [];
  for (let i = 0; i < 4000 && rockList.length < 260; i++) {
    const a = rg() * Math.PI * 2, r = 70 + rg() * 90;
    const x = Math.cos(a) * r * 1.2, y = Math.sin(a) * r * 0.7;
    const sdf = T.field(T.pondSdf, x, y);
    if (sdf > 1.5 || sdf < -14 || T.field(T.roadDist, x, y) < 5) continue;
    const w = 0.25 + Math.pow(rg(), 2.5) * 1.3;
    rockList.push({ x, y, h0: Math.max(T.heightAt(x, y), -0.6) - w * 0.15, W: w, H: w, rot: rg() * 6.28, tilt: rg() * 0.4, c: rg() });
  }
  const rocks = new THREE.InstancedMesh(rockGeometry(3), new THREE.MeshStandardMaterial({ color: 0x6b6760, roughness: 0.9, flatShading: true }), rockList.length);
  fill(rocks, rockList);
  rockList.forEach((d, i) => {
    rocks.setColorAt(i, col.setRGB(0.7 + 0.3 * d.c, 0.75 + 0.3 * d.c, 0.55 + 0.2 * d.c));
  });
  rocks.instanceColor.needsUpdate = true;

  const counts = Object.fromEntries(TYPES.map((k) => [k, inst[k].length]));
  counts.total = TYPES.reduce((a, k) => a + inst[k].length, 0);

  return {
    group,
    counts,
    setSeason(ssn) {
      for (const kind of ['larch', 'birch', 'oak']) {
        crownTex[kind].dispose();
        crownTex[kind] = crownTexture(kind, ssn);
        crownMats[kind].map = crownTex[kind];
        crownMats[kind].needsUpdate = true;
      }
      grassTex.image = drawGrass(ssn);
      grassTex.needsUpdate = true;
      grass.visible = ssn !== 'winter';
      const snow = ssn === 'winter';
      fir.material.color.set(snow ? 0x5d6e5c : 0x3b5a37);
      pine.material.color.set(snow ? 0x66745c : 0x3e5a2e);
    },
  };
}
