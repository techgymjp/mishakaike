// 木の小舟と、一人称視点の弓・矢
import * as THREE from 'three';

function plankTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#6a4a30';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    const y = i * 32;
    g.fillStyle = `hsl(28, ${30 + Math.random() * 12}%, ${22 + Math.random() * 8}%)`;
    g.fillRect(0, y + 1, 256, 30);
    g.strokeStyle = 'rgba(30,18,10,0.35)';
    for (let k = 0; k < 14; k++) {
      g.beginPath();
      const yy = y + 3 + Math.random() * 26;
      g.moveTo(0, yy);
      g.bezierCurveTo(80, yy + Math.random() * 4 - 2, 170, yy + Math.random() * 4 - 2, 256, yy);
      g.lineWidth = 0.5 + Math.random();
      g.stroke();
    }
    g.fillStyle = 'rgba(15,8,4,0.7)';
    g.fillRect(0, y, 256, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 長さ L の和舟風の小舟 (前方 = -z) */
export function createBoat() {
  const L = 3.8, W = 0.62, D = 0.42;
  const nu = 28, nv = 12;
  const pos = [], uv = [], idx = [];
  const half = (u) => {
    // u: -1 (艫) .. 1 (舳先)
    const bow = u > 0 ? 1 - Math.pow(u, 2.2) : 1 - Math.pow(-u, 6) * 0.35;
    return W * Math.max(bow, 0.02);
  };
  for (let i = 0; i <= nu; i++) {
    const u = -1 + (2 * i) / nu;
    const w = half(u);
    const sheer = 0.06 * u * u + (u > 0 ? 0.12 * Math.pow(u, 3) : 0);
    const d = D * (u > 0 ? 1 - 0.55 * Math.pow(u, 2) : 1 - 0.25 * Math.pow(u, 4));
    for (let j = 0; j <= nv; j++) {
      const a = (Math.PI * j) / nv;
      const x = w * Math.cos(a);
      const s = Math.pow(Math.sin(a), 0.6);
      pos.push(x, sheer - d * s + D * 0.55, -u * L * 0.5);
      uv.push(j / nv * 1.5, i / nu * 3);
    }
  }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = a + nv + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const wood = new THREE.MeshLambertMaterial({ map: plankTexture(), side: THREE.DoubleSide });
  const g = new THREE.Group();
  const hull = new THREE.Mesh(geo, wood);
  hull.castShadow = true;
  hull.receiveShadow = true;
  g.add(hull);
  // 艫 (とも) の板: 船体は艫で切れたままなので、断面をふさぐ (ないと後ろから見て池が透ける)
  {
    const tp = [], ti = [];
    const yTop = 0.06 + D * 0.55; // u = −1 での舷の高さ
    tp.push(0, yTop, L * 0.5);
    for (let j = 0; j <= nv; j++) tp.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]);
    for (let j = 0; j < nv; j++) ti.push(0, j + 1, j + 2);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(tp.flatMap((v, i) => (i % 3 === 2 ? [] : [v * 1.5])), 2));
    tg.setIndex(ti);
    tg.computeVertexNormals();
    const transom = new THREE.Mesh(tg, wood);
    transom.castShadow = true;
    g.add(transom);
  }
  // 船べり
  const rimPts = [];
  for (const side of [1, -1])
    for (let i = 0; i <= nu; i++) {
      const k = side > 0 ? i : nu - i;
      const u = -1 + (2 * k) / nu;
      const sheer = 0.06 * u * u + (u > 0 ? 0.12 * Math.pow(u, 3) : 0);
      rimPts.push(new THREE.Vector3(half(u) * side, sheer + D * 0.55, -u * L * 0.5));
    }
  const rim = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 120, 0.03, 6, true),
    new THREE.MeshLambertMaterial({ color: 0x4a3220 })
  );
  rim.castShadow = true;
  g.add(rim);
  // 座板と底板
  const seatMat = new THREE.MeshLambertMaterial({ map: wood.map, color: 0xb59272 });
  for (const z of [-0.9, 0.55]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(W * 1.75, 0.035, 0.26), seatMat);
    s.position.set(0, D * 0.38, z);
    s.receiveShadow = true;
    g.add(s);
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W * 1.1, 0.02, L * 0.62), seatMat);
  floor.position.set(0, D * 0.55 - D * 0.92, 0.1);
  g.add(floor);
  // 櫂 (舷側に置いてある)
  const oar = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.1, 6), new THREE.MeshLambertMaterial({ color: 0x8a6a48 }));
  shaft.rotation.x = Math.PI / 2;
  oar.add(shaft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.015, 0.45), shaft.material);
  blade.position.z = -1.15;
  oar.add(blade);
  oar.position.set(0.42, D * 0.62, -0.1);
  oar.rotation.y = 0.05;
  g.add(oar);
  // 水面のふた: 舟の内側の水面の高さに、色を描かず深度だけを書く板を置く。
  // 舟の底は水面より下にあるので、これがないと上から見たとき水面が舟の中にかぶさる
  {
    const yw = 0.17; // 舟の局所座標での水面より少し上 (舟は −0.12 沈み、上下に揺れる)
    const out = [];
    for (let i = 0; i <= nu; i++) {
      const u = -1 + (2 * i) / nu;
      const w = half(u);
      const sheer = 0.06 * u * u + (u > 0 ? 0.12 * Math.pow(u, 3) : 0);
      const d = D * (u > 0 ? 1 - 0.55 * Math.pow(u, 2) : 1 - 0.25 * Math.pow(u, 4));
      // 断面 x = w cos a, y = sheer - d sin(a)^0.6 + 0.55D が yw になる a を探す
      const k = (sheer + D * 0.55 - yw) / d;
      if (k <= 0 || k >= 1) continue;
      const sa = Math.pow(k, 1 / 0.6);
      const x = w * Math.sqrt(1 - sa * sa) * 0.97;
      out.push([x, -u * L * 0.5]);
    }
    const shape = new THREE.Shape();
    out.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
    for (let i = out.length - 1; i >= 0; i--) shape.lineTo(-out[i][0], out[i][1]);
    const capGeo = new THREE.ShapeGeometry(shape);
    capGeo.rotateX(Math.PI / 2); // (x, z) の平面へ
    capGeo.translate(0, yw, 0);
    const cap = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
    cap.renderOrder = 0.5; // 舟や射手を描いたあと、水 (半透明・renderOrder 1) より前
    g.add(cap);
  }
  g.userData.length = L;
  return g;
}

// ---------------------------------------------------------------- 矢
const arrowMats = {
  shaft: new THREE.MeshLambertMaterial({ color: 0xc8a878 }),
  head: new THREE.MeshLambertMaterial({ color: 0x3a3a3c }),
  fletch: new THREE.MeshLambertMaterial({ color: 0xf2efe6, side: THREE.DoubleSide }),
  fletchDark: new THREE.MeshLambertMaterial({ color: 0x2a2a2a, side: THREE.DoubleSide }),
};
const ARROW_L = 0.85;
/** 矢 (先端 = -z, 原点 = 矢筈) */
export function makeArrow() {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, ARROW_L, 6), arrowMats.shaft);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -ARROW_L / 2;
  g.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.05, 6), arrowMats.head);
  head.rotation.x = -Math.PI / 2;
  head.position.z = -ARROW_L - 0.02;
  g.add(head);
  const fg = new THREE.PlaneGeometry(0.022, 0.12);
  fg.translate(0.011, 0, 0);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(fg, i === 0 ? arrowMats.fletchDark : arrowMats.fletch);
    f.rotation.set(Math.PI / 2, 0, 0);
    const holder = new THREE.Group();
    holder.rotation.z = (i * Math.PI * 2) / 3;
    holder.position.z = -0.1;
    holder.add(f);
    g.add(holder);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---------------------------------------------------------------- 一人称の弓
/**
 * カメラ空間に置く弓 (右利き: 左手で弓を握り、右手で弦を顎まで引く)
 * 弓のローカル座標: 握り = 原点, +y = 上, +z = 射手側
 */
const NEG_Z = new THREE.Vector3(0, 0, -1);
export function createViewBow({ fletch = false, pos = [-0.17, -0.085, -0.78] } = {}) {
  const root = new THREE.Group();
  const bow = new THREE.Group();
  root.add(bow);
  bow.position.set(...pos);
  // 弓は少し傾けるだけ (ヨーなし) にして、矢が視線と平行 = 照準の中心へ向かうようにする
  bow.rotation.set(0, 0, 0.2);
  const H = 0.72;
  const tipZ = (draw) => 0.17 + draw * 0.06; // 引くほど弓が撓る
  const limbCurve = (draw) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = (i / 24) * 2 - 1;
      const a = Math.abs(t);
      // 弓幹: 握りから射手側へ反り、末弭 (先端) で少し返る
      const z = tipZ(draw) * Math.pow(a, 1.8) - 0.03 * Math.pow(a, 8);
      pts.push(new THREE.Vector3(0, t * H * (1 - draw * 0.03 * a), z));
    }
    return new THREE.CatmullRomCurve3(pts);
  };
  const limbMat = new THREE.MeshLambertMaterial({ color: 0x6a4428 });
  let limb = new THREE.Mesh(new THREE.TubeGeometry(limbCurve(0), 48, 0.012, 8), limbMat);
  bow.add(limb);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.13, 10), new THREE.MeshLambertMaterial({ color: 0x2c1e14 }));
  bow.add(grip);
  // 左手 (握った拳と親指)
  const glove = new THREE.MeshLambertMaterial({ color: 0x4a3a2e });
  const fist = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.06, 4, 10), glove);
  fist.position.set(0.006, -0.012, 0.012);
  bow.add(fist);
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.035, 4, 8), glove);
  thumb.position.set(-0.022, 0.03, 0.008);
  thumb.rotation.z = 0.9;
  bow.add(thumb);
  // 弦
  const strGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, H, 0.15), new THREE.Vector3(), new THREE.Vector3(0, -H, 0.15)]);
  const string = new THREE.Line(strGeo, new THREE.LineBasicMaterial({ color: 0xe8e4da }));
  bow.add(string);
  // 番えた矢
  const arrow = makeArrow();
  arrow.traverse((o) => { o.castShadow = false; if (!fletch && (o.material === arrowMats.fletch || o.material === arrowMats.fletchDark)) o.visible = false; });
  root.add(arrow);

  const nockL = new THREE.Vector3(), nockW = new THREE.Vector3(), restW = new THREE.Vector3(), tmp = new THREE.Vector3();
  let vib = 0, lastDraw = -1;
  return {
    root, bow,
    /** 筈 (右手の位置) と 矢摺 (矢の出る所)。root 空間 */
    nock: nockW, rest: restW,
    /** draw: 0..1 (引き分け), arrowOn: 矢を番えているか, snap: 放した瞬間 */
    set(draw, arrowOn, dt, snap = false) {
      if (snap) vib = 1;
      vib = Math.max(0, vib - dt * 2.5);
      const dq = Math.round(draw * 40) / 40;
      if (dq !== lastDraw) {
        lastDraw = dq;
        limb.geometry.dispose();
        limb.geometry = new THREE.TubeGeometry(limbCurve(dq), 48, 0.012, 8);
      }
      const tz = tipZ(dq) - 0.03;
      const top = new THREE.Vector3(0, H * (1 - dq * 0.03), tz), bot = new THREE.Vector3(0, -H * (1 - dq * 0.03), tz);
      // 筈 (矢をつがえる点) は矢摺と同じ高さ・左右位置の真後ろ。引くと顎 (≈0.72) まで下がる
      // → 矢は常に視線と平行になり、画面の中心 (照準) へ向かって見える
      nockL.set(0.018 + Math.sin(performance.now() * 0.08) * 0.012 * vib, 0.05, tz + draw * 0.56);
      const p = string.geometry.attributes.position;
      p.setXYZ(0, top.x, top.y, top.z);
      p.setXYZ(1, nockL.x, nockL.y, nockL.z);
      p.setXYZ(2, bot.x, bot.y, bot.z);
      p.needsUpdate = true;
      bow.updateMatrix();
      nockW.copy(nockL).applyMatrix4(bow.matrix);
      restW.set(0.018, 0.05, 0).applyMatrix4(bow.matrix); // 矢摺籐 (握りの上、左側)
      arrow.visible = arrowOn;
      arrow.position.copy(nockW);
      // 矢の先 (-z) を矢摺へ向ける (= 照準の方向)。root 空間で向きを決める (root が回っていても正しく)
      arrow.quaternion.setFromUnitVectors(NEG_Z, tmp.subVectors(restW, nockW).normalize());
    },
  };
}
