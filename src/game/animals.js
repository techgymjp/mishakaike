// 四足獣 (ニホンジカ・白馬) の手続きモデルとアニメーション
// 胴・首・頭は楕円断面をつないだロフト形状、毛色は背が濃く腹が淡い頂点カラー
import * as THREE from 'three';

const lin = (hex) => new THREE.Color(hex);

/**
 * 断面列からロフト形状を作る
 * secs: [{ t: 軸方向位置, w: 半幅, h: 半高, o: 背側へのずれ }]
 * axis: 'z' (胴: 軸 +z, 背 = +y) / 'y' (首・頭: 軸 +y, 背 = -z)
 */
function loft(secs, axis, back, belly, seg = 14) {
  const pos = [], col = [], idx = [];
  const cb = lin(back), cl = lin(belly), c = new THREE.Color();
  secs.forEach((s) => {
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const up = ca * s.h * (ca > 0 ? 0.92 : 1); // 背はやや平ら
      const side = sa * s.w;
      const k = THREE.MathUtils.smoothstep(-ca, -0.4, 0.6); // 0=背, 1=腹
      c.copy(cb).lerp(cl, k);
      if (axis === 'z') pos.push(side, up + (s.o || 0), s.t);
      else pos.push(side, s.t, -(up + (s.o || 0)));
      col.push(c.r, c.g, c.b);
    }
  });
  const ring = seg + 1;
  for (let i = 0; i < secs.length - 1; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * ring + j, b = a + ring;
      if (axis === 'z') idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const cc = lin(back).lerp(cl, 0.3);
  for (const [i, flip] of [[0, axis === 'z'], [secs.length - 1, axis !== 'z']]) {
    const s = secs[i];
    const ci = pos.length / 3;
    if (axis === 'z') pos.push(0, s.o || 0, s.t); else pos.push(0, s.t, -(s.o || 0));
    col.push(cc.r, cc.g, cc.b);
    for (let j = 0; j < seg; j++) {
      const a = i * ring + j;
      if (flip) idx.push(ci, a + 1, a); else idx.push(ci, a, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const VC = new THREE.MeshLambertMaterial({ vertexColors: true });
const mats = new Map();
function mat(color) {
  if (!mats.has(color)) mats.set(color, new THREE.MeshLambertMaterial({ color }));
  return mats.get(color);
}
function add(parent, geo, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scale.set(...scale);
  m.castShadow = true;
  parent.add(m);
  return m;
}
const SPHERE = new THREE.SphereGeometry(1, 14, 10);

/** 種類ごとの寸法 (m)。前方 = +z, 原点 = 地面 */
const KINDS = {
  stag: { // ニホンジカのオス (夏毛: 明るい赤褐色に白い鹿の子斑。森の中でも見つけやすく)
    back: 0xa45f30, belly: 0xe6cca4, leg: 0x95603a, legLow: 0x6e4a30, spots: true, hoof: 0x1e1a18, rump: 0xf1ede6,
    s: 2.42, legUp: 0.31, legLo: 0.38, bodyL: 0.55, bodyW: 0.16, bodyH: 0.22,
    neckL: 0.5, neckW: 0.062, neckRest: 0.38, headL: 0.27, antler: true, score: 150,
  },
  doe: { // メス (やや小さく、明るい黄褐色)
    back: 0xbb7440, belly: 0xeed6b0, leg: 0xa87048, legLow: 0x7a5236, spots: true, hoof: 0x1e1a18, rump: 0xf1ede6,
    s: 2.09, legUp: 0.3, legLo: 0.37, bodyL: 0.52, bodyW: 0.145, bodyH: 0.2,
    neckL: 0.45, neckW: 0.05, neckRest: 0.4, headL: 0.25, antler: false, score: 100,
  },
  horse: { // 白馬
    // 細身で脚の長い、静かに歩く白馬。影の側はわずかに青緑を帯びる
    back: 0xf6f8f4, belly: 0xc9dcd6, leg: 0xe6eeea, legLow: 0xd2e0dc, hoof: 0x8a9a96, rump: null, mane: 0xf4f8f6,
    s: 2.6, legUp: 0.52, legLo: 0.58, bodyL: 0.74, bodyW: 0.23, bodyH: 0.3,
    neckL: 0.76, neckW: 0.09, neckRest: 0.72, headL: 0.5, antler: false, score: 1000, lw: 0.042,
  },
};

function bodySecs(K, horse) {
  const L = K.bodyL, W = K.bodyW, H = K.bodyH;
  // [前後, 半幅, 半高, 背側へのずれ] (L, W, H 比)
  const P = [
    [-1.04, 0.25, 0.3, 0.12], [-0.98, 0.62, 0.72, 0.08], [-0.86, 0.9, 0.95, 0.04], [-0.66, 1.0, 1.0, 0.0],
    [-0.4, 0.96, 0.95, -0.02], [-0.1, 0.92, horse ? 0.95 : 0.88, horse ? -0.04 : 0.04], [0.2, 0.96, 0.98, -0.03],
    [0.48, 1.0, 1.08, -0.04], [0.72, 0.9, 1.04, 0.0], [0.9, 0.66, 0.82, 0.1], [1.02, 0.3, 0.45, 0.18],
  ];
  return P.map(([t, w, h, o]) => ({ t: t * L, w: w * W, h: h * H, o: o * H }));
}

function antler(head, side) {
  // ニホンジカの角: 頭頂から後上方へ伸び、前へ眉枝、先は二叉 (片側 3〜4 尖)
  const g = new THREE.Group();
  g.position.set(0.035 * side, 0.03, -0.055);
  g.rotation.set(-2.0, 0, -0.3 * side);
  head.add(g);
  const m = mat(0xcbbba2);
  const beam = (len, r, pos, rot) => {
    const geo = new THREE.CylinderGeometry(r * 0.5, r, len, 6);
    geo.translate(0, len / 2, 0);
    return add(g, geo, m, pos, rot);
  };
  beam(0.44, 0.017, [0, 0, 0], [0, 0, 0]);
  beam(0.15, 0.011, [0, 0.06, 0], [1.2, 0, 0]); // 眉枝
  beam(0.14, 0.01, [0, 0.24, 0], [0.8, 0, -0.1 * side]); // 第二枝
  beam(0.12, 0.008, [0, 0.4, 0], [-0.6, 0, 0.1 * side]); // 先の二叉
  add(g, SPHERE, mat(0x6a5a48), [0, 0.01, 0], [0, 0, 0], [0.024, 0.02, 0.024]); // 角座
}

export class Quadruped {
  constructor(kind) {
    const K = (this.K = KINDS[kind]);
    const horse = kind === 'horse';
    this.kind = kind;
    this.root = new THREE.Group();
    this.root.scale.setScalar(K.s);
    const body = (this.body = new THREE.Group());
    this.restY = K.legUp + K.legLo + K.bodyH * 0.38;
    body.position.y = this.restY;
    this.root.add(body);

    add(body, loft(bodySecs(K, horse), 'z', K.back, K.belly), VC);
    if (K.rump) add(body, SPHERE, mat(K.rump), [0, K.bodyH * 0.12, -K.bodyL * 0.97], [0.25, 0, 0], [K.bodyW * 0.8, K.bodyH * 0.78, 0.045]);
    if (K.spots) {
      // 鹿の子斑: 背の両側に白い点を並べる
      const secs = bodySecs(K, false);
      const sm = mat(0xf6efe2);
      let n = 0;
      for (let i = 2; i < secs.length - 2; i++) {
        const a0 = secs[i], a1 = secs[i + 1];
        for (const f of [0, 0.5]) {
          const t = a0.t + (a1.t - a0.t) * f, w = a0.w + (a1.w - a0.w) * f, h = a0.h + (a1.h - a0.h) * f, o = a0.o + (a1.o - a0.o) * f;
          for (const ang of [0.55, 0.95]) for (const sd of [-1, 1]) {
            const a = ang + ((n++ * 0.37) % 0.18) - 0.09;
            add(body, SPHERE, sm, [Math.sin(a) * w * sd * 1.01, Math.cos(a) * h * 0.92 * 1.01 + o, t + (f ? 0.01 : -0.01) * sd], [0, 0, 0], [0.016, 0.016, 0.016]);
          }
        }
      }
    }

    // 尾
    const tail = (this.tail = new THREE.Group());
    tail.position.set(0, K.bodyH * 0.55, -K.bodyL * 1.0);
    body.add(tail);
    if (horse) {
      const pts = [];
      // 長く流れる尾
      for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(Math.sin(i * 0.6) * 0.025, 0.02 - i * 0.09, -0.05 - Math.sin((i / 8) * 1.9) * 0.2));
      const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.04, 8);
      // 先へ行くほど房が広がる
      const tp = tg.attributes.position;
      for (let i = 0; i < tp.count; i++) {
        const k = THREE.MathUtils.clamp(-tp.getY(i) / 0.68, 0, 1);
        const c = pts[Math.round(k * 8)];
        tp.setX(i, c.x + (tp.getX(i) - c.x) * (1 + k * 1.2));
        tp.setZ(i, c.z + (tp.getZ(i) - c.z) * (1 + k * 0.6));
      }
      tg.computeVertexNormals();
      add(tail, tg, mat(K.mane));
    } else {
      add(tail, new THREE.CapsuleGeometry(0.035, 0.08, 4, 8), mat(0xefebe4), [0, -0.05, -0.02], [0.35, 0, 0]);
      add(tail, new THREE.BoxGeometry(0.012, 0.1, 0.012), mat(0x2a2420), [0, -0.04, -0.055], [0.35, 0, 0]);
    }

    // 首 (+y へ伸び、rotation.x で前へ倒す)
    const neck = (this.neck = new THREE.Group());
    neck.position.set(0, K.bodyH * 0.45, K.bodyL * 0.8);
    body.add(neck);
    const nW = K.neckW, nL = K.neckL;
    const neckSecs = [
      { t: -0.12, w: nW * 1.9, h: nW * 2.7, o: -nW * 0.5 },
      { t: nL * 0.12, w: nW * 1.45, h: nW * 2.0, o: -nW * 0.35 },
      { t: nL * 0.32, w: nW * 1.12, h: nW * 1.5, o: -nW * 0.2 },
      { t: nL * 0.6, w: nW * 0.95, h: nW * 1.2, o: -nW * 0.1 },
      { t: nL * 0.95, w: nW * 0.9, h: nW * 1.1, o: 0 },
      { t: nL * 1.08, w: nW * 0.6, h: nW * 0.7, o: 0 },
    ];
    add(neck, loft(neckSecs, 'y', K.back, K.belly), VC);
    if (horse) {
      // たてがみ (首の背側)
      const mg = new THREE.BoxGeometry(0.035, nL * 1.02, 0.09);
      add(neck, mg, mat(K.mane), [0.015, nL * 0.5, -nW * 1.35], [Math.atan2(nW * 0.6, nL), 0, 0.12]);
      const fl = new THREE.BoxGeometry(0.03, 0.16, 0.08); // 前髪
      add(neck, fl, mat(K.mane), [0, nL * 1.08, -nW * 0.6], [-0.9, 0, 0]);
    }
    // 頭 (+y = 鼻先)
    const head = (this.head = new THREE.Group());
    head.position.set(0, nL * 1.02, 0);
    neck.add(head);
    const hL = K.headL, hw = nW * (horse ? 0.72 : 0.78);
    const headSecs = [
      { t: -0.03, w: hw * 0.7, h: hw * 0.8, o: -hw * 0.1 },
      { t: hL * 0.08, w: hw * 1.05, h: hw * 1.1, o: 0 },
      { t: hL * 0.32, w: hw * 0.95, h: hw * 1.0, o: hw * 0.05 },
      { t: hL * 0.62, w: hw * (horse ? 0.72 : 0.62), h: hw * (horse ? 0.85 : 0.66), o: hw * 0.05 },
      { t: hL * 0.88, w: hw * (horse ? 0.62 : 0.46), h: hw * (horse ? 0.7 : 0.48), o: 0 },
      { t: hL * 1.0, w: hw * 0.3, h: hw * 0.35, o: -hw * 0.05 },
    ];
    add(head, loft(headSecs, 'y', K.back, K.belly), VC);
    add(head, SPHERE, mat(horse ? 0x8a8480 : 0x15110f), [0, hL * 0.97, -hw * 0.02], [0, 0, 0], [hw * 0.38, hw * 0.12, hw * 0.4]); // 鼻
    const earGeo = new THREE.ConeGeometry(horse ? 0.035 : 0.05, horse ? 0.13 : 0.15, 8);
    earGeo.translate(0, horse ? 0.065 : 0.075, 0);
    for (const s of [-1, 1]) {
      add(head, SPHERE, mat(0x0e0b0a), [hw * 0.9 * s, hL * 0.3, -hw * 0.35], [0, 0, 0], [0.014, 0.018, 0.016]); // 目
      const ear = add(head, earGeo, mat(K.back), [hw * 0.6 * s, hL * 0.03, -hw * 0.75], [0, 0, 0], [1, 1, 0.4]);
      ear.rotation.order = 'ZXY';
      ear.rotation.set(-2.2, 0, (horse ? 0.35 : 1.0) * s);
      if (K.antler) antler(head, s);
    }

    // 脚: 腰 → 膝 → 蹄。後脚は飛節が後ろへ曲がる
    this.legs = [];
    const legPos = [
      [K.bodyW * 0.55, K.bodyL * 0.62, true], [-K.bodyW * 0.55, K.bodyL * 0.62, true],
      [K.bodyW * 0.6, -K.bodyL * 0.62, false], [-K.bodyW * 0.6, -K.bodyL * 0.62, false],
    ];
    const lw = K.lw ?? 0.034;
    legPos.forEach(([x, z, front], i) => {
      const hip = new THREE.Group();
      hip.position.set(x * 0.85, -K.bodyH * 0.05, z);
      body.add(hip);
      const up = K.legUp + K.bodyH * 0.35;
      // 上腕・大腿: 付け根が太く胴に溶け込み、下へ細くなる
      add(hip, SPHERE, mat(K.leg), [0, -up * 0.36, front ? 0 : -lw * 0.4], [0, 0, 0],
        [lw * (front ? 1.25 : 1.5), up * (front ? 0.5 : 0.56), lw * (front ? 1.7 : 2.4)]);
      const ug = new THREE.CylinderGeometry(lw * 0.75, lw * 0.6, up * 0.55, 7, 1, true);
      ug.translate(0, -up * 0.725, 0);
      add(hip, ug, mat(K.leg));
      const knee = new THREE.Group();
      knee.position.set(0, -up, 0);
      hip.add(knee);
      const lo = K.legLo;
      const lg = new THREE.CylinderGeometry(lw * 0.42, lw * 0.62, lo, 7);
      lg.translate(0, -lo / 2, 0);
      add(knee, lg, mat(K.legLow));
      add(knee, SPHERE, mat(K.legLow), [0, 0, 0], [0, 0, 0], [lw * 0.6, lw * 0.7, lw * 0.65]); // 関節
      const hg = new THREE.CylinderGeometry(lw * 0.45, lw * (horse ? 0.85 : 0.6), horse ? 0.08 : 0.06, 8);
      add(knee, hg, mat(K.hoof), [0, -lo + 0.02, 0.008]);
      // 立ち姿: 前脚はまっすぐ、後脚は大腿が後ろへ・下腿が前へ (飛節が後ろに突き出る)
      const baseHip = front ? 0.04 : 0.28, baseKnee = front ? -0.02 : -0.5;
      this.legs.push({ hip, knee, front, side: i % 2, baseHip, baseKnee });
    });

    this.phase = Math.random() * 6.28;
    this.alpha = 1;
    this.animate(0, 0, 0, 0, 0);
    if (!horse) {
      // 鹿は日陰でも沈まないよう、毛色をほんのり自発光させる
      const back = lin(K.back);
      this.root.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        o.userData.ownMat = true;
        o.userData.emBase = (o.material.vertexColors ? back : o.material.color).clone();
        o.material.emissive = o.userData.emBase.clone().multiplyScalar(0.3);
      });
    }
    if (horse) {
      // 白馬は自前の材質を持ち、ほのかに発光する (光を溜めると強く光る)
      this.root.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        o.userData.ownMat = true;
      });
      this.glow(0);
    }
    this.root.traverse((o) => { if (o.isMesh) o.userData.animal = this; });
  }

  /** 当たり判定用の球 (ワールド座標) */
  hitSpheres(out = []) {
    const K = this.K, s = K.s;
    const p = new THREE.Vector3();
    out.length = 0;
    this.body.localToWorld(p.set(0, 0, K.bodyL * 0.45));
    out.push({ c: p.clone(), r: K.bodyH * 1.05 * s, part: 'body' });
    this.body.localToWorld(p.set(0, 0, -K.bodyL * 0.5));
    out.push({ c: p.clone(), r: K.bodyH * 1.05 * s, part: 'body' });
    // 胴の中央 (前後の球の間に隙間ができないように)
    this.body.localToWorld(p.set(0, 0, 0));
    out.push({ c: p.clone(), r: K.bodyH * 1.05 * s, part: 'body' });
    this.neck.localToWorld(p.set(0, K.neckL * 0.5, 0));
    out.push({ c: p.clone(), r: K.neckW * 1.7 * s, part: 'body' });
    this.head.localToWorld(p.set(0, K.headL * 0.4, 0));
    out.push({ c: p.clone(), r: K.headL * 0.4 * s, part: 'head' });
    return out;
  }

  /**
   * ポーズ更新
   * gait: 0=停止, 1=歩き, 2=駆け足 / headDown: 0..1 (草を食む) / look: 頭の左右回転
   */
  animate(dt, speed, gait, headDown = 0, look = 0) {
    const K = this.K;
    const legLen = K.legUp + K.legLo;
    this.phase += (dt * speed * (gait === 2 ? 2.6 : 4.2)) / Math.max(legLen * K.s, 0.5);
    const ph = this.phase;
    const amp = gait === 0 ? 0 : gait === 1 ? 0.34 : 0.8;
    this.legs.forEach((L, i) => {
      // 歩き: 四拍子 / 駆け足: 前脚・後脚が組になって跳ぶ
      const off = gait === 2 ? (L.front ? 0 : Math.PI * 0.9) + L.side * 0.4 : [1.0, 4.14, 0, 3.14][i];
      const s = Math.sin(ph + off);
      const lift = Math.max(0, Math.cos(ph + off));
      L.hip.rotation.x = L.baseHip + s * amp * (L.front ? 0.85 : 0.75);
      L.knee.rotation.x = L.baseKnee + (L.front ? 1 : -1) * lift * amp * 1.2;
    });
    const bob = gait === 2 ? Math.abs(Math.sin(ph)) * 0.14 : gait === 1 ? Math.abs(Math.sin(ph * 2)) * 0.015 : 0;
    this.body.position.y = this.restY + bob;
    this.body.rotation.x = gait === 2 ? Math.sin(ph) * 0.1 : 0;
    // 首: 立つと前上方、草を食むと前下方
    const nk = K.neckRest + headDown * (2.55 - K.neckRest) + (gait === 2 ? 0.35 : 0);
    const k = dt ? Math.min(1, dt * 4) : 1;
    this.neck.rotation.x += (nk - this.neck.rotation.x) * k;
    this.neck.rotation.y += (look - this.neck.rotation.y) * k;
    const hd = (this.kind === 'horse' ? 1.65 : 1.62) - headDown * 0.95;
    this.head.rotation.x += (hd - this.head.rotation.x) * k;
    this.tail.rotation.x = (this.kind === 'horse' ? 0.15 : -0.2) + Math.sin(ph * 2) * (gait === 2 ? 0.3 : 0.06) + (gait === 2 && this.kind !== 'horse' ? -0.8 : 0);
  }

  /** 鹿を照らす強さ (日中 0.3、暗くなるほど強く: 夕暮れや夜でも姿が見えるように) */
  setLit(k) {
    if (this.kind === 'horse' || Math.abs(k - (this.lit || 0)) < 0.01) return;
    this.lit = k;
    this.root.traverse((o) => { if (o.isMesh && o.userData.emBase) o.material.emissive.copy(o.userData.emBase).multiplyScalar(k); });
  }

  /** 発光 0..1 (白馬) */
  glow(k) {
    const r = 0.16 + 0.5 * k, g = 0.2 + 0.85 * k, b = 0.19 + 0.75 * k;
    this.root.traverse((o) => { if (o.isMesh && o.material.emissive) o.material.emissive.setRGB(r, g, b); });
  }

  setOpacity(a) {
    if (a === this.alpha) return;
    this.alpha = a;
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.userData.ownMat) {
        o.material = o.material.clone();
        o.userData.ownMat = true;
      }
      o.material.transparent = a < 1;
      o.material.opacity = a;
      o.castShadow = a > 0.5;
    });
  }
}

export const ANIMAL_KINDS = KINDS;
