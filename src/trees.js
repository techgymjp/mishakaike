import * as THREE from 'three';
import { mulberry32, vnoise, smoothstep, lerp } from './util.js';
import { SPECIES, buildTree, drawFoliage, drawBark, noBackfaceFlip } from './treegen.js';

// 樹木の配置と描画
// - カメラの近く (半径 R) は枝葉まで作り込んだ 3D モデル
// - それより遠くは 3D モデルから焼き込んだ画像を交差カードで表示 (インポスター)

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** カラマツ: まっすぐな幹から水平に短い枝が出る細い円錐形 */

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
// 森
// ---------------------------------------------------------------------------
const VARIANTS = 3;
const HEIGHT = { larch: [19, 27], birch: [12, 18], oak: [10, 15], sugi: [18, 28], pine: [13, 19] };

export function createForest(T, season, quality = 1, clearings = [], renderer) {
  const group = new THREE.Group();
  const rnd = mulberry32(20241116);

  // ---- モデル・マテリアル
  const models = {}, barkMat = {}, leafMat = {}, leafTex = {};
  for (const sp of SPECIES) {
    models[sp] = [];
    for (let v = 0; v < VARIANTS; v++) models[sp].push(buildTree(sp, 101 + v * 37 + sp.length * 1000));
    const bt = new THREE.CanvasTexture(drawBark(sp));
    bt.colorSpace = THREE.SRGBColorSpace;
    bt.wrapS = bt.wrapT = THREE.RepeatWrapping;
    bt.anisotropy = 4;
    barkMat[sp] = noBackfaceFlip(new THREE.MeshLambertMaterial({ map: bt, vertexColors: true }), 0.1);
    leafTex[sp] = new THREE.CanvasTexture(drawFoliage(sp, season, 1));
    leafTex[sp].colorSpace = THREE.SRGBColorSpace;
    leafTex[sp].anisotropy = 4;
    leafMat[sp] = noBackfaceFlip(new THREE.MeshLambertMaterial({
      map: leafTex[sp], vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true,
    }));
  }

  // ---- インポスター (遠景用カード) の焼き込み
  const impSize = quality >= 1 ? [384, 768] : [256, 512];
  const imp = {};
  const bakeScene = new THREE.Scene();
  const bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
  for (const sp of SPECIES) {
    imp[sp] = models[sp].map((m) => {
      const bb = new THREE.Box3().union(m.bark.boundingBox).union(m.leaf.boundingBox);
      const w = 2 * Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z) * 1.02;
      const h = bb.max.y * 1.01;
      const rt = new THREE.WebGLRenderTarget(impSize[0], impSize[1], { samples: 4 });
      rt.texture.colorSpace = THREE.SRGBColorSpace;
      rt.texture.generateMipmaps = true;
      rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
      const mat = new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.45 });
      const geo = crossCards(3, 0, h, w);
      return { rt, w, h, mat, geo };
    });
  }
  const bakeBark = new THREE.MeshBasicMaterial({ vertexColors: true });
  const bakeLeaf = new THREE.MeshBasicMaterial({ vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
  function bake() {
    const prevRT = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    for (const sp of SPECIES) {
      bakeBark.map = barkMat[sp].map;
      bakeLeaf.map = leafTex[sp];
      bakeBark.needsUpdate = bakeLeaf.needsUpdate = true;
      models[sp].forEach((m, v) => {
        const I = imp[sp][v];
        const a = new THREE.Mesh(m.bark, bakeBark), b = new THREE.Mesh(m.leaf, bakeLeaf);
        bakeScene.add(a, b);
        bakeCam.left = -I.w / 2; bakeCam.right = I.w / 2; bakeCam.top = I.h; bakeCam.bottom = 0;
        bakeCam.position.set(0, 0, 50);
        bakeCam.lookAt(0, 0, 0);
        bakeCam.updateProjectionMatrix();
        // 縁のにじみを抑えるため、背景色は樹冠の平均的な色 (alpha 0)
        renderer.setClearColor(sp === 'sugi' || sp === 'pine' ? 0x2c3a22 : 0x6a5a4e, 0);
        renderer.setRenderTarget(I.rt);
        renderer.clear();
        renderer.render(bakeScene, bakeCam);
        bakeScene.remove(a, b);
      });
    }
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevClear, prevAlpha);
  }
  bake();

  // ---- 配置
  const half = T.innerSize / 2 - 8;
  const cell = 4.3 / Math.sqrt(quality);
  const trees = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), tv = new THREE.Vector3();
  for (let gy = -half; gy < half; gy += cell)
    for (let gx = -half; gx < half; gx += cell) {
      const x = gx + rnd() * cell, y = gy + rnd() * cell;
      const r = Math.hypot(x, y);
      let p = lerp(0.95, 0.32, smoothstep(230, 600, r));
      const sdf = T.field(T.pondSdf, x, y);
      if (sdf > -1.2) continue; // 水中・水際
      const rd = T.field(T.roadDist, x, y);
      const dd = T.field(T.damDist, x, y);
      if (rd < 6.5 || dd < 9) continue;
      if (clearings.some(([cx, cy]) => Math.hypot(x - cx, y - cy) < 12)) continue;
      p *= lerp(0.3, 1, smoothstep(7, 26, rd)); // 道路沿いはひらける
      p *= smoothstep(0.06, 0.22, vnoise(x * 0.012, y * 0.012, 21)); // 林のギャップ
      if (rnd() > p) continue;

      const shore = 1 - smoothstep(2, 30, -sdf);
      const patch = vnoise(x * 0.008, y * 0.008, 33); // 植林の区画
      const ev = vnoise(x * 0.03, y * 0.03, 44);
      const u = rnd();
      let sp;
      if (ev > 0.72 && u < 0.55) sp = rnd() < 0.6 ? 'sugi' : 'pine';
      else if (u < 0.08 + 0.18 * shore) sp = 'birch';
      else if (u < 0.16 + 0.2 * shore + 0.22 * (1 - patch)) sp = 'oak';
      else if (u < 0.22 + 0.2 * shore + 0.22 * (1 - patch)) sp = rnd() < 0.5 ? 'sugi' : 'pine';
      else sp = 'larch';

      const v = Math.floor(rnd() * VARIANTS);
      const [h0, h1] = HEIGHT[sp];
      const s = (h0 + rnd() * (h1 - h0)) / models[sp][v].H;
      const tilt = (rnd() - 0.5) * 0.04;
      e.set(tilt, rnd() * Math.PI * 2, tilt * 0.7);
      q.setFromEuler(e);
      sv.set(s * (0.9 + rnd() * 0.2), s, s * (0.9 + rnd() * 0.2));
      tv.set(x, T.heightAt(x, y) - 0.25, -y);
      m4.compose(tv, q, sv);
      const c = rnd();
      trees.push({ sp, v, x, z: -y, m: Float32Array.from(m4.elements), col: [0.88 + 0.24 * c, 0.88 + 0.24 * c, 0.86 + 0.26 * c] });
    }

  // ---- インスタンスメッシュ
  const R = quality >= 1 ? 70 : 45;
  const NEAR_CAP = quality >= 1 ? 320 : 160;
  const groups = [];
  for (const sp of SPECIES)
    for (let v = 0; v < VARIANTS; v++) {
      const list = trees.filter((t) => t.sp === sp && t.v === v);
      const cap = Math.max(1, Math.min(list.length, NEAR_CAP));
      const mk = (geo, mat, n) => {
        const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3).fill(1), 3);
        im.castShadow = true;
        im.receiveShadow = true;
        im.count = 0;
        group.add(im);
        return im;
      };
      const g = {
        list,
        bark: mk(models[sp][v].bark, barkMat[sp], cap),
        leaf: mk(models[sp][v].leaf, leafMat[sp], cap),
        far: mk(imp[sp][v].geo, imp[sp][v].mat, list.length),
        cap,
      };
      g.far.frustumCulled = false;
      groups.push(g);
    }

  const last = new THREE.Vector3(1e9, 0, 0);
  function update(cam, force = false) {
    if (!force && Math.hypot(cam.x - last.x, cam.z - last.z) < 4) return;
    last.copy(cam);
    const R2 = R * R;
    for (const g of groups) {
      let n = 0, f = 0;
      const ba = g.bark.instanceMatrix.array, la = g.leaf.instanceMatrix.array, fa = g.far.instanceMatrix.array;
      const bc = g.bark.instanceColor.array, lc = g.leaf.instanceColor.array, fc = g.far.instanceColor.array;
      for (const t of g.list) {
        const dx = t.x - cam.x, dz = t.z - cam.z;
        if (dx * dx + dz * dz < R2 && n < g.cap) {
          ba.set(t.m, n * 16);
          la.set(t.m, n * 16);
          bc.set(t.col, n * 3);
          lc.set(t.col, n * 3);
          n++;
        } else {
          fa.set(t.m, f * 16);
          fc.set(t.col, f * 3);
          f++;
        }
      }
      g.bark.count = g.leaf.count = n;
      g.far.count = f;
      for (const im of [g.bark, g.leaf, g.far]) {
        im.instanceMatrix.needsUpdate = true;
        im.instanceColor.needsUpdate = true;
      }
      g.bark.visible = g.leaf.visible = n > 0;
      if (n > 0) {
        g.bark.computeBoundingSphere();
        g.leaf.boundingSphere = g.bark.boundingSphere.clone();
        g.leaf.boundingSphere.radius += 8;
        g.bark.boundingSphere.radius += 8;
      }
    }
  }

  // ---- 湖岸の枯れ草・水中のスゲの株
  const fillList = (mesh, list) => {
    list.forEach((d, i) => {
      e.set(d.tilt, d.rot, d.tilt * 0.7);
      q.setFromEuler(e);
      sv.set(d.W, d.H, d.W);
      tv.set(d.x, d.h0, -d.y);
      m4.compose(tv, q, sv);
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  const grassList = [];
  const rg = mulberry32(99);
  for (let i = 0; i < 14000 * quality && grassList.length < 2600 * quality; i++) {
    const x = (rg() - 0.5) * 300, y = (rg() - 0.5) * 300;
    const sdf = T.field(T.pondSdf, x, y);
    if (T.field(T.roadDist, x, y) < 4.5) continue;
    let w;
    if (sdf < 0 && sdf > -18) {
      if (rg() > 1 - smoothstep(0, 18, -sdf) * 0.9) continue;
      w = 0.6 + rg() * 0.9;
    } else if (sdf >= 0.6 && sdf < 5 && vnoise(x * 0.05, y * 0.05, 61) > 0.55) {
      w = 1.2 + rg() * 1.6; // スゲの株 (写真の水中の草むら)
    } else continue;
    const h0 = Math.max(T.heightAt(x, y), sdf > 0 ? -0.25 : -10);
    grassList.push({ x, y, h0: h0 - 0.05, W: w, H: w * (0.45 + rg() * 0.3), rot: rg() * 6.28, tilt: 0 });
  }
  const grassTex = new THREE.CanvasTexture(drawGrass(season));
  grassTex.colorSpace = THREE.SRGBColorSpace;
  const grass = new THREE.InstancedMesh(crossCards(3, 0, 1, 1), new THREE.MeshLambertMaterial({ map: grassTex, alphaTest: 0.4, alphaToCoverage: true }), grassList.length);
  fillList(grass, grassList);

  // ---- 湖岸の岩 (苔むした安山岩)
  const rockList = [];
  for (let i = 0; i < 8000 && rockList.length < 260; i++) {
    const x = (rg() - 0.5) * 300, y = (rg() - 0.5) * 300;
    const sdf = T.field(T.pondSdf, x, y);
    if (sdf > 1.5 || sdf < -14 || T.field(T.roadDist, x, y) < 5) continue;
    const w = 0.25 + Math.pow(rg(), 2.5) * 1.3;
    rockList.push({ x, y, h0: Math.max(T.heightAt(x, y), -0.6) - w * 0.15, W: w, H: w, rot: rg() * 6.28, tilt: rg() * 0.4, c: rg() });
  }
  const rocks = new THREE.InstancedMesh(rockGeometry(3), new THREE.MeshLambertMaterial({ color: 0x9a948a }), rockList.length);
  fillList(rocks, rockList);
  rocks.castShadow = true;
  const col = new THREE.Color();
  rockList.forEach((d, i) => rocks.setColorAt(i, col.setRGB(0.7 + 0.3 * d.c, 0.75 + 0.3 * d.c, 0.55 + 0.2 * d.c)));
  rocks.instanceColor.needsUpdate = true;

  const counts = Object.fromEntries(SPECIES.map((k) => [k, trees.filter((t) => t.sp === k).length]));
  counts.total = trees.length;

  return {
    group,
    counts,
    update,
    setSeason(ssn) {
      for (const sp of SPECIES) {
        leafTex[sp].image = drawFoliage(sp, ssn, 1);
        leafTex[sp].needsUpdate = true;
      }
      bake();
      grassTex.image = drawGrass(ssn);
      grassTex.needsUpdate = true;
      grass.visible = ssn !== 'winter';
    },
  };
}
