import * as THREE from 'three';
import { vnoise, fbm, smoothstep, clamp, lerp, sampleGrid, polylineDist, pointInPolygon } from './util.js';

// ---------------------------------------------------------------------------
// データ読み込み
// ---------------------------------------------------------------------------
async function loadU16(url, n, base, scale, offset) {
  const buf = await (await fetch(url)).arrayBuffer();
  const u = new Uint16Array(buf);
  const f = new Float32Array(n * n);
  for (let i = 0; i < f.length; i++) f[i] = base + u[i] * scale - offset;
  return f;
}

/**
 * 地形データを読み込む。高さは「水面 = 0」の相対値 [m] で保持する。
 * 座標は x = 東, yN = 北 (Three.js では z = -yN)。
 */
export async function loadTerrain(dir) {
  const meta = await (await fetch(`${dir}/meta.json`)).json();
  const wl = meta.waterLevel;
  const I = meta.inner, O = meta.outer;
  const [inner, outer] = await Promise.all([
    loadU16(`${dir}/${I.file}`, I.n, I.base, I.scale, wl),
    loadU16(`${dir}/${O.file}`, O.n, O.base, O.scale, wl),
  ]);

  // 池・道路・堤体までの距離場 (内側グリッド解像度)
  const n = I.n, step = I.size / (n - 1), half = I.size / 2;
  const pondSdf = new Float32Array(n * n);
  const roadDist = new Float32Array(n * n);
  const damDist = new Float32Array(n * n);
  const pathDist = new Float32Array(n * n).fill(1e4);
  const paths = meta.paths || [];
  const slope = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    const y = half - r * step;
    for (let c = 0; c < n; c++) {
      const x = -half + c * step;
      const i = r * n + c;
      // 池から遠い所は粗い近似で十分
      const far = Math.hypot(x, y) > 320;
      const dp = far ? Math.hypot(x, y) - 100 : polylineDist(x, y, meta.pond, true);
      pondSdf[i] = !far && pointInPolygon(x, y, meta.pond) ? dp : -dp;
      roadDist[i] = polylineDist(x, y, meta.road);
      damDist[i] = polylineDist(x, y, meta.dam);
      if (!far) for (const pl of paths) pathDist[i] = Math.min(pathDist[i], polylineDist(x, y, pl));
      const cl = inner[r * n + Math.max(c - 1, 0)], cr = inner[r * n + Math.min(c + 1, n - 1)];
      const cu = inner[Math.max(r - 1, 0) * n + c], cd = inner[Math.min(r + 1, n - 1) * n + c];
      slope[i] = Math.hypot(cr - cl, cd - cu) / (2 * step);
    }
  }

  const T = {
    meta, inner, outer, pondSdf, roadDist, damDist, pathDist, slope,
    innerN: n, innerSize: I.size, outerN: O.n, outerSize: O.size,
    /** 地表の高さ (水面=0) */
    heightAt(x, yN) {
      if (Math.abs(x) < half && Math.abs(yN) < half) return sampleGrid(inner, n, I.size, x, yN);
      return sampleGrid(outer, O.n, O.size, x, yN);
    },
    field(arr, x, yN) {
      return sampleGrid(arr, n, I.size, x, yN);
    },
  };
  return T;
}

// ---------------------------------------------------------------------------
// 季節ごとの地面パレット (sRGB 0..1)
// ---------------------------------------------------------------------------
export const GROUND_PALETTES = {
  spring: {
    floor: [0.30, 0.34, 0.17], litter: [0.40, 0.36, 0.22], grass: [0.42, 0.56, 0.22],
    moss: [0.36, 0.52, 0.16], soil: [0.30, 0.25, 0.18], road: [0.33, 0.33, 0.34],
    bottom: [0.20, 0.24, 0.14], far: [[0.17, 0.24, 0.11], [0.10, 0.15, 0.09]], snow: 0,
  },
  autumn: {
    floor: [0.46, 0.33, 0.19], litter: [0.62, 0.40, 0.16], grass: [0.62, 0.54, 0.30],
    moss: [0.48, 0.52, 0.18], soil: [0.30, 0.23, 0.16], road: [0.33, 0.33, 0.34],
    bottom: [0.22, 0.22, 0.13], far: [[0.38, 0.25, 0.13], [0.13, 0.17, 0.11]], snow: 0,
  },
  lateAutumn: {
    floor: [0.40, 0.31, 0.22], litter: [0.55, 0.40, 0.27], grass: [0.76, 0.64, 0.42],
    moss: [0.58, 0.60, 0.22], soil: [0.28, 0.23, 0.18], road: [0.33, 0.33, 0.34],
    bottom: [0.21, 0.21, 0.14], far: [[0.33, 0.27, 0.23], [0.16, 0.19, 0.14]], snow: 0,
  },
  winter: {
    floor: [0.90, 0.92, 0.96], litter: [0.82, 0.84, 0.90], grass: [0.93, 0.94, 0.97],
    moss: [0.86, 0.88, 0.92], soil: [0.55, 0.52, 0.50], road: [0.72, 0.73, 0.76],
    bottom: [0.21, 0.21, 0.14], far: [[0.62, 0.64, 0.68], [0.30, 0.34, 0.33]], snow: 1,
  },
};

function mix3(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** 内側地形の色テクスチャを生成 */
function paintGround(T, palette, size = 2048) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const S = T.innerSize, half = S / 2, P = palette;
  const n = T.innerN, gstep = S / (n - 1);
  const g = (arr, x, y) => {
    const gx = clamp((x + half) / gstep, 0, n - 1.0001), gy = clamp((half - y) / gstep, 0, n - 1.0001);
    const ix = gx | 0, iy = gy | 0, fx = gx - ix, fy = gy - iy, i = iy * n + ix;
    return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + n] * (1 - fx) + arr[i + n + 1] * fx) * fy;
  };
  for (let py = 0; py < size; py++) {
    const y = half - (py + 0.5) / size * S;
    for (let px = 0; px < size; px++) {
      const x = -half + (px + 0.5) / size * S;
      const sdf = g(T.pondSdf, x, y);
      const rd = g(T.roadDist, x, y);
      const dd = g(T.damDist, x, y);
      const sl = g(T.slope, x, y);
      const h = g(T.inner, x, y);
      const n1 = vnoise(x * 0.08, y * 0.08, 3);
      const n2 = vnoise(x * 0.5, y * 0.5, 5);
      let col;
      if (sdf > 0) {
        // 池底: 岸近くは明るい泥と苔、深い所は暗く
        const t = smoothstep(0, 12, sdf);
        col = mix3(mix3(P.moss, P.soil, 0.55), P.bottom, t);
        col = col.map((v) => v * (1 - 0.45 * smoothstep(1, 25, sdf)) * (0.85 + 0.3 * n2));
      } else {
        const out = -sdf;
        // 森の林床 (落葉・落ち葉)
        col = mix3(P.floor, P.litter, smoothstep(0.35, 0.7, n1 * 0.7 + n2 * 0.3));
        // 湖岸の草地と苔 (写真の金色の枯れ草とモス)
        const shore = 1 - smoothstep(3, 16 + 10 * n1, out);
        const grassMix = smoothstep(0.3, 0.6, vnoise(x * 0.15, y * 0.15, 9));
        const shoreCol = mix3(P.moss, P.grass, grassMix * 0.8 + 0.2);
        col = mix3(col, shoreCol, shore);
        // 堤体・道路脇の草地
        col = mix3(col, P.grass, (1 - smoothstep(6, 20, dd)) * 0.9);
        col = mix3(col, mix3(P.grass, P.floor, 0.4), (1 - smoothstep(4, 9, rd)) * 0.8);
        // 急斜面は土が露出
        col = mix3(col, P.soil, smoothstep(0.6, 1.1, sl) * 0.6);
        // 水際の湿った帯
        col = mix3(col, mix3(P.soil, P.moss, 0.4), (1 - smoothstep(0, 1.2, out)) * 0.7 * (1 - P.snow));
        // 遊歩道 (踏み固められた土)
        const pd = g(T.pathDist, x, y);
        col = mix3(mix3(P.soil, P.litter, 0.5), col, smoothstep(0.5, 1.4 + 0.5 * n2, pd));
        // 道路
        if (rd < 3.2) col = mix3(P.road, col, smoothstep(2.6, 3.2, rd));
        else if (rd < 3.6) col = [0.85, 0.85, 0.82];
        const v = 0.82 + 0.3 * n2;
        col = col.map((c) => c * v);
        // 外周へ向かって遠景の色 (樹冠に覆われた山肌) に寄せ、境目を目立たなくする
        const edge = smoothstep(300, 590, Math.max(Math.abs(x), Math.abs(y)));
        if (edge > 0 && rd > 4) {
          const ft = smoothstep(0.35, 0.65, fbm(x * 0.0015, y * 0.0015, 3, 11));
          const far = mix3(P.far[0], P.far[1], ft).map((c) => c * (0.85 + 0.3 * vnoise(x * 0.01, y * 0.01, 4)));
          col = mix3(col, far, edge);
        }
      }
      void h;
      const k = (py * size + px) * 4;
      d[k] = clamp(col[0], 0, 1) * 255;
      d[k + 1] = clamp(col[1], 0, 1) * 255;
      d[k + 2] = clamp(col[2], 0, 1) * 255;
      d[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

function detailTexture() {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      // タイル可能なノイズ (周期 s)
      const f = (fx, fy, p, seed) => {
        const a = vnoise(fx, fy, seed), b = vnoise(fx - p, fy, seed), c = vnoise(fx, fy - p, seed), d = vnoise(fx - p, fy - p, seed);
        const u = fx / p, v = fy / p;
        return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
      };
      const v = 0.5 * f(x / 8, y / 8, 32, 1) + 0.3 * f(x / 3, y / 3, s / 3, 2) + 0.2 * f(x / 1.5, y / 1.5, s / 1.5, 3);
      const k = (y * s + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v * 255;
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// ---------------------------------------------------------------------------
// メッシュ
// ---------------------------------------------------------------------------
function gridGeometry(heights, n, size, skirt = 0) {
  const half = size / 2, step = size / (n - 1);
  const ring = skirt > 0 ? 4 * (n - 1) : 0;
  const vcount = n * n + ring;
  const pos = new Float32Array(vcount * 3);
  const uv = new Float32Array(vcount * 2);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      pos[i * 3] = -half + c * step;
      pos[i * 3 + 1] = heights[i];
      pos[i * 3 + 2] = -(half - r * step);
      uv[i * 2] = c / (n - 1);
      uv[i * 2 + 1] = 1 - r / (n - 1);
    }
  const idx = [];
  for (let r = 0; r < n - 1; r++)
    for (let c = 0; c < n - 1; c++) {
      const a = r * n + c, b = a + 1, d = a + n, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  if (skirt > 0) {
    // 外周を下へ垂らすスカート (遠景メッシュとの隙間を隠す)
    const border = [];
    for (let c = 0; c < n - 1; c++) border.push(c);
    for (let r = 0; r < n - 1; r++) border.push(r * n + n - 1);
    for (let c = n - 1; c > 0; c--) border.push((n - 1) * n + c);
    for (let r = n - 1; r > 0; r--) border.push(r * n);
    border.forEach((bi, k) => {
      const vi = n * n + k;
      pos[vi * 3] = pos[bi * 3];
      pos[vi * 3 + 1] = pos[bi * 3 + 1] - skirt;
      pos[vi * 3 + 2] = pos[bi * 3 + 2];
      uv[vi * 2] = uv[bi * 2];
      uv[vi * 2 + 1] = uv[bi * 2 + 1];
    });
    for (let k = 0; k < border.length; k++) {
      const a = border[k], b = border[(k + 1) % border.length];
      const a2 = n * n + k, b2 = n * n + ((k + 1) % border.length);
      idx.push(a, b, a2, b, b2, a2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createTerrain(T, season) {
  const group = new THREE.Group();
  const detail = detailTexture();

  // 内側 (池周辺 1.2km)
  const innerGeo = gridGeometry(T.inner, T.innerN, T.innerSize, 40);
  const groundTex = new THREE.CanvasTexture(paintGround(T, GROUND_PALETTES[season]));
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = 8;
  const innerMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, metalness: 0 });
  innerMat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: detail };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D detailMap;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float dt = texture2D(detailMap, vMapUv * 380.0).r * 0.6 + texture2D(detailMap, vMapUv * 61.0).r * 0.4;
        diffuseColor.rgb *= 0.62 + 0.76 * dt;`
      );
  };
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.receiveShadow = true;
  innerMesh.castShadow = true;
  group.add(innerMesh);

  // 外側 (遠景 24km)
  const outerGeo = gridGeometry(T.outer, T.outerN, T.outerSize, 0);
  const colors = new Float32Array(T.outerN * T.outerN * 3);
  outerGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const outerMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const innerHalf = T.innerSize / 2 - 6;
  outerMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvXZ = (modelMatrix * vec4(position,1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vXZ;')
      .replace('void main() {', `void main() {\n if (abs(vXZ.x) < ${innerHalf.toFixed(1)} && abs(vXZ.y) < ${innerHalf.toFixed(1)}) discard;`);
  };
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.receiveShadow = true;
  group.add(outerMesh);

  function paintOuter(P) {
    const n = T.outerN, S = T.outerSize, half = S / 2, step = S / (n - 1);
    const lin = (c) => Math.pow(c, 2.2);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        const x = -half + c * step, y = half - r * step;
        const h = T.outer[i] + T.meta.waterLevel;
        const t = smoothstep(0.35, 0.65, fbm(x * 0.0015, y * 0.0015, 3, 11));
        let col = mix3(P.far[0], P.far[1], t);
        // 高標高は針葉樹 (シラビソ) で暗緑、森林限界より上は岩
        col = mix3(col, [0.15, 0.2, 0.15], smoothstep(1900, 2200, h) * (1 - P.snow));
        col = mix3(col, [0.45, 0.43, 0.42], smoothstep(2450, 2600, h));
        // 冬以外でも高所は冠雪 (晩秋)
        if (P === GROUND_PALETTES.lateAutumn) col = mix3(col, [0.9, 0.92, 0.95], smoothstep(2350, 2550, h) * 0.8);
        const v = 0.85 + 0.3 * vnoise(x * 0.01, y * 0.01, 4);
        colors[i * 3] = lin(col[0] * v);
        colors[i * 3 + 1] = lin(col[1] * v);
        colors[i * 3 + 2] = lin(col[2] * v);
      }
    outerGeo.attributes.color.needsUpdate = true;
  }
  paintOuter(GROUND_PALETTES[season]);

  return {
    group,
    innerMesh,
    setSeason(s) {
      const P = GROUND_PALETTES[s];
      groundTex.image = paintGround(T, P);
      groundTex.needsUpdate = true;
      paintOuter(P);
    },
  };
}
