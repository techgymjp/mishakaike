// 舟の上で弓を構える射手 (後ろからのカメラで見せる)
// 正座して上体を起こし、左手で弓を押し、右手で弦を顎まで引く。腕は肩と手の位置から 2 関節で解く
import * as THREE from 'three';
import { createViewBow } from './boat.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
const SPH = new THREE.SphereGeometry(1, 16, 12);
const CAP = new THREE.CapsuleGeometry(0.5, 1, 4, 12); // 高さ 2 (y: -1..1)

// 天狗: 赤い面に長い鼻と金の目、額に黒い兜巾、腰まで届く白髪と白い長ひげ。
// 緋色の衣に白い襟、胸に大きな赤い梵天、垂れる広袖、赤い組紐の帯、白い手甲
const M = {
  robe: new THREE.MeshLambertMaterial({ color: 0xbf2a24 }), // 赤い衣
  robeDark: new THREE.MeshLambertMaterial({ color: 0xf1eee6, side: THREE.DoubleSide }), // 袖の裏地 (白)
  hakama: new THREE.MeshLambertMaterial({ color: 0xeeebe4 }), // 白い袴
  stole: new THREE.MeshLambertMaterial({ color: 0x1c1b1a }), // 結袈裟 (黒地)
  stoleGold: new THREE.MeshPhongMaterial({ color: 0xc9a45a, shininess: 40 }),
  purple: new THREE.MeshLambertMaterial({ color: 0x55357f }), // 紫の組紐
  feather: new THREE.MeshLambertMaterial({ color: 0x17181a, side: THREE.DoubleSide }),
  white: new THREE.MeshLambertMaterial({ color: 0xf1eee6 }), // 白衣 (襟・手甲)
  mask: new THREE.MeshPhongMaterial({ color: 0xb8231c, shininess: 60, specular: 0x553333 }), // 漆塗りの赤い面
  gold: new THREE.MeshPhongMaterial({ color: 0xd9a72c, emissive: 0x3a2400, shininess: 80 }),
  black: new THREE.MeshPhongMaterial({ color: 0x0e0d0c, shininess: 90, specular: 0x666666 }), // 兜巾
  teeth: new THREE.MeshLambertMaterial({ color: 0xe8d9a0 }),
  hair: new THREE.MeshLambertMaterial({ color: 0xf4f1ea }), // 白髪
  bonten: new THREE.MeshLambertMaterial({ color: 0xf3f0ea }), // 白い梵天
  cord: new THREE.MeshLambertMaterial({ color: 0xd2301e }),
  quiver: new THREE.MeshLambertMaterial({ color: 0x4a2e1c }),
  band: new THREE.MeshLambertMaterial({ color: 0xf6f2e8 }),
};

function mesh(geo, mat, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  parent.add(m);
  return m;
}
/** 円柱を 2 点の間に渡す */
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

export function createArcher() {
  const root = new THREE.Group();
  // 弓は目から 0.62 m 前 (腕を伸ばした所)。矢羽も見せる
  const vb = createViewBow({ fletch: true, pos: [-0.045, -0.13, -0.8] }); // 矢が口元の高さ・利き目の下に来る
  vb.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  root.add(vb.root);

  const body = new THREE.Group(); // 腰 (向きだけ)
  root.add(body);
  // 正座: 太腿は前へ、脛は後ろへ折りたたむ
  const thighL = mesh(CYL, M.hakama, body), thighR = mesh(CYL, M.hakama, body);
  const shinL = mesh(CYL, M.hakama, body), shinR = mesh(CYL, M.hakama, body);
  const hips = mesh(SPH, M.hakama, body);
  hips.scale.set(0.19, 0.12, 0.15);
  for (const [t, sh, x] of [[thighL, shinL, -0.1], [thighR, shinR, 0.1]]) {
    span(t, new V3(x, 0, 0), new V3(x * 1.25, -0.12, -0.4), 0.1);
    span(sh, new V3(x * 1.25, -0.16, -0.4), new V3(x * 1.1, -0.2, 0.06), 0.085);
  }
  // 矢筒 (背の右)
  const quiver = mesh(CYL, M.quiver, body);
  const fl = [];
  for (let i = 0; i < 5; i++) fl.push(mesh(new THREE.BoxGeometry(0.012, 0.1, 0.03), M.band, body));

  // 胸: 白い襟 (V 字) と大きな赤い梵天
  const chest = new THREE.Group();
  root.add(chest);
  for (const sd of [-1, 1]) {
    const col = mesh(new THREE.BoxGeometry(0.05, 0.3, 0.02), M.white, chest);
    col.position.set(0.045 * sd, 0.04, -0.118);
    col.rotation.set(-0.1, 0, 0.42 * sd);
  }
  const inner = mesh(SPH, M.white, chest);
  inner.scale.set(0.06, 0.1, 0.02);
  inner.position.set(0, 0.02, -0.11);
  // 結袈裟: 肩から垂れる黒地に金の帯
  for (const sd of [-1, 1]) {
    const st = mesh(new THREE.BoxGeometry(0.06, 0.42, 0.012), M.stole, chest);
    st.position.set(0.085 * sd, -0.04, -0.128);
    st.rotation.z = 0.06 * sd;
    for (const y of [-0.12, -0.2]) {
      const g = mesh(SPH, M.stoleGold, chest);
      g.scale.set(0.022, 0.022, 0.006);
      g.position.set(0.085 * sd, y, -0.136);
    }
  }
  // 白い梵天 (大きな房を 4 つ)
  for (const [x, y, r] of [[-0.085, 0.11, 0.05], [0.085, 0.11, 0.05], [-0.09, -0.02, 0.048], [0.09, -0.02, 0.048]]) {
    const b = mesh(SPH, M.bonten, chest);
    b.scale.set(r, r, r * 0.85);
    b.position.set(x, y, -0.15);
  }
  // 背の大きな黒い羽: 半ばたたんで後ろ下へ (肩越しの視界をふさがないように)
  for (const sd of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(0.08 * sd, 0.1, 0.13);
    wing.rotation.set(0.55, 0.5 * sd, -0.5 * sd);
    chest.add(wing);
    for (let i = 0; i < 9; i++) {
      const L = 0.75 - i * 0.055;
      const f = mesh(new THREE.PlaneGeometry(0.13, L), M.feather, wing);
      f.position.set(sd * (0.06 + i * 0.045), -L * 0.45 + 0.05, i * 0.006);
      f.rotation.set(0, 0.25 * sd, sd * (0.08 + i * 0.07));
    }
    // 羽の付け根 (肩羽)
    const cov = mesh(SPH, M.feather, wing);
    cov.scale.set(0.16, 0.1, 0.04);
    cov.position.set(sd * 0.14, 0.0, -0.01);
  }
  // 赤い組紐の帯
  const belt = mesh(new THREE.TorusGeometry(1, 0.08, 6, 24), M.purple, root);
  const knot = mesh(SPH, M.purple, root);
  const tassels = [mesh(CYL, M.purple, root), mesh(CYL, M.purple, root)];
  knot.scale.setScalar(0.03);
  const torso = mesh(CAP, M.robe, root);
  const neck = mesh(CYL, M.hair, root); // ひげと髪に隠れる
  const head = new THREE.Group();
  root.add(head);
  const face = mesh(SPH, M.mask, head);
  face.scale.set(0.09, 0.115, 0.1);
  // 太く長い鼻: 根元は太く、先へ細り、少し上へ反る (前 = -z)
  const nose = mesh(new THREE.CylinderGeometry(0.014, 0.034, 0.32, 14), M.mask, head);
  nose.rotation.x = -Math.PI / 2 + 0.22;
  nose.position.set(0, 0.0, -0.24);
  const tip = mesh(SPH, M.mask, head);
  tip.scale.setScalar(0.016);
  tip.position.set(0, 0.034, -0.395);
  // 金の目、吊り上がった眉、牙をむいた口
  for (const sd of [-1, 1]) {
    const eyeM = mesh(SPH, M.gold, head);
    eyeM.scale.set(0.02, 0.016, 0.012);
    eyeM.position.set(0.036 * sd, 0.025, -0.092);
    const brow = mesh(new THREE.BoxGeometry(0.055, 0.016, 0.02), M.mask, head);
    brow.position.set(0.04 * sd, 0.052, -0.095);
    brow.rotation.z = -0.4 * sd;
  }
  const mouth = mesh(new THREE.BoxGeometry(0.07, 0.02, 0.02), M.teeth, head);
  mouth.position.set(0, -0.06, -0.09);
  // 白髪: 頭を覆い、背と両肩へ腰まで流れる
  const hair = mesh(SPH, M.hair, head);
  hair.scale.set(0.112, 0.12, 0.118);
  hair.position.set(0, 0.025, 0.025);
  for (const [x, y, z, sx, sy, sz] of [[0, -0.22, 0.085, 0.1, 0.27, 0.055], [-0.09, -0.17, 0.0, 0.035, 0.2, 0.045], [0.09, -0.17, 0.0, 0.035, 0.2, 0.045]]) {
    const h = mesh(SPH, M.hair, head);
    h.scale.set(sx, sy, sz);
    h.position.set(x, y, z);
  }
  // 長い白ひげ (胸まで)
  const beard = mesh(SPH, M.hair, head);
  beard.scale.set(0.075, 0.2, 0.05);
  beard.position.set(0, -0.2, -0.07);
  beard.rotation.x = -0.15;
  // 兜巾: 額の上の黒い漆の頭巾と赤い紐
  const tokin = mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.06, 12), M.black, head);
  tokin.position.set(0, 0.115, -0.06);
  tokin.rotation.x = -0.45;
  const cord = mesh(new THREE.TorusGeometry(0.106, 0.007, 6, 24), M.cord, head);
  cord.rotation.x = Math.PI / 2 - 0.3;
  cord.position.y = 0.07;

  const arms = {};
  for (const k of ['uL', 'fL', 'uR', 'fR']) arms[k] = mesh(CAP, M.robe, root);
  // 広袖: 上腕から垂れ下がる
  const sleeveL = mesh(SPH, M.robe, root), sleeveR = mesh(SPH, M.robe, root);
  const sleeveInL = mesh(SPH, M.robeDark, root), sleeveInR = mesh(SPH, M.robeDark, root);
  const handL = mesh(SPH, M.mask, root), handR = mesh(SPH, M.mask, root);
  // 袖口の白い裏地
  const cuffL = mesh(new THREE.TorusGeometry(1, 0.25, 6, 16), M.robeDark, root), cuffR = mesh(new THREE.TorusGeometry(1, 0.25, 6, 16), M.robeDark, root);
  handL.scale.setScalar(0.045); handR.scale.setScalar(0.045);
  const capsule = (m, a, b, r) => {
    const d = new V3().subVectors(b, a);
    const l = d.length();
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(UP, d.normalize());
    m.scale.set(r * 2, Math.max(0.01, l / 2 + r * 0.4), r * 2);
  };

  const aimQ = new THREE.Quaternion(), bodyQ = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
  const W = (local, q, origin, out = new V3()) => out.copy(local).applyQuaternion(q).add(origin);
  const tmp = { sL: new V3(), sR: new V3(), hL: new V3(), hR: new V3(), eL: new V3(), eR: new V3(), neckB: new V3(), hipW: new V3() };

  return {
    root,
    bow: vb,
    /**
     * eye: 目の位置 (ワールド), yaw/pitch: 狙い, draw 0..1, arrowOn, snap: 放した瞬間
     */
    update(eye, yaw, pitch, draw, arrowOn, dt, snap = false) {
      root.position.set(0, 0, 0);
      e.set(pitch, yaw, 0); aimQ.setFromEuler(e);
      e.set(0, yaw - 1.2, 0); bodyQ.setFromEuler(e); // 体は横向き: 左肩を的へ向ける (胸は的の右を向く)
      // 弓と矢 (目の前に構える)
      vb.root.position.copy(eye);
      vb.root.quaternion.copy(aimQ);
      vb.set(draw, arrowOn, dt, snap);
      vb.root.updateMatrixWorld(true);
      // 腰
      const hip = W(new V3(0, -0.66, 0.06), bodyQ, eye, tmp.hipW);
      body.position.copy(hip);
      body.quaternion.copy(bodyQ);
      quiver.position.set(0.16, 0.32, 0.12);
      quiver.rotation.set(0.35, 0, -0.25);
      quiver.scale.set(0.045, 0.5, 0.045);
      fl.forEach((f, i) => {
        f.position.set(0.16 + Math.sin(0.25) * 0.28 + (i - 2) * 0.012, 0.6 + Math.cos(i) * 0.01, 0.21 + (i % 2) * 0.012);
        f.rotation.set(0.35, 0, -0.25);
      });
      // 胴: 腰から首の付け根へ (少し狙いの向きへ前傾)
      const nb = W(new V3(0, -0.2, 0.05), aimQ, eye, tmp.neckB);
      nb.y = Math.max(nb.y, hip.y + 0.38);
      const hipTop = hip.clone().add(new V3(0, 0.08, 0));
      capsule(torso, hipTop, nb, 0.15);
      torso.scale.x = 0.32; torso.scale.z = 0.22;
      belt.position.copy(hipTop).lerp(nb, 0.12);
      belt.quaternion.copy(bodyQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
      belt.scale.set(0.165, 0.125, 0.4);
      knot.position.copy(belt.position).add(new V3(-0.05, 0, -0.13).applyQuaternion(bodyQ));
      tassels.forEach((t, i) => {
        const top = knot.position.clone().add(new V3(i * 0.03 - 0.015, -0.02, 0).applyQuaternion(bodyQ));
        span(t, top, top.clone().add(new V3(0, -0.2 - i * 0.04, -0.02)), 0.012);
      });
      // 胸 (襟・梵天): 胴の中ほど、狙う向き
      chest.position.copy(hipTop).lerp(nb, 0.62);
      chest.quaternion.copy(bodyQ);
      span(neck, nb, W(new V3(0, -0.05, 0.03), aimQ, eye), 0.045);
      // 頭: 体は横向きのまま、顔だけ的へ向ける
      head.position.copy(W(new V3(0.0, 0.0, 0.02), aimQ, eye));
      head.quaternion.copy(aimQ);
      // 肩: 体の左右の線上 (左肩が的の側、右肩が後ろ)
      const bRight = new V3(1, 0, 0).applyQuaternion(bodyQ);
      const sL = tmp.sL.copy(nb).addScaledVector(bRight, -0.18); sL.y -= 0.03;
      const sR = tmp.sR.copy(nb).addScaledVector(bRight, 0.18); sR.y -= 0.03;
      // 左手は弓の握り、右手は筈 (弦を引く)
      const hL = W(vb.bow.position.clone().add(new V3(0.0, -0.01, 0.02)), aimQ, eye, tmp.hL);
      const hR = vb.nock.clone().applyMatrix4(vb.root.matrixWorld);
      hR.add(new V3(0.03, -0.02, 0).applyQuaternion(aimQ));
      const right = new V3(1, 0, 0).applyQuaternion(aimQ), down = new V3(0, -1, 0), back = new V3(0, 0, 1).applyQuaternion(aimQ);
      // 左腕 (弓手) は的へ伸ばす。肘はわずかに外下へ
      elbow(sL, hL, 0.34, 0.32, right.clone().multiplyScalar(-0.5).add(down), tmp.eL);
      // 右腕 (馬手): 肘は矢の延長線上の後ろへ。引くほど高く張る
      elbow(sR, hR, 0.31, 0.3, back.clone().add(right.clone().multiplyScalar(0.35)).add(down.clone().multiplyScalar(0.5 - draw * 0.7)), tmp.eR);
      capsule(arms.uL, sL, tmp.eL, 0.046);
      capsule(arms.fL, tmp.eL, hL, 0.036);
      capsule(arms.uR, sR, tmp.eR, 0.046);
      capsule(arms.fR, tmp.eR, hR, 0.036);
      // 広袖: 肘から下へ垂れる板 (腕の向きに沿わせる)
      for (const [sl, s0, e0] of [[sleeveL, sL, tmp.eL], [sleeveR, sR, tmp.eR]]) {
        const d = new V3().subVectors(e0, s0);
        const len = d.length();
        d.normalize();
        const side = new V3().crossVectors(d, UP);
        if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
        side.normalize();
        const dn = new V3().crossVectors(side, d).normalize(); // 腕に直交する「下」
        if (dn.y > 0) dn.negate();
        sl.position.copy(s0).addScaledVector(d, len * 0.62).addScaledVector(dn, 0.1);
        sl.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, dn.clone().negate(), d));
        sl.scale.set(0.03, 0.14, len * 0.5);
        const inn = sl === sleeveL ? sleeveInL : sleeveInR;
        inn.position.copy(sl.position).addScaledVector(dn, 0.03);
        inn.quaternion.copy(sl.quaternion);
        inn.scale.set(0.022, 0.12, len * 0.45);
      }
      // 袖口 (手首の白い縁)
      for (const [c, e0, h0] of [[cuffL, tmp.eL, hL], [cuffR, tmp.eR, hR]]) {
        const d = new V3().subVectors(h0, e0).normalize();
        c.position.copy(h0).addScaledVector(d, -0.07);
        c.quaternion.setFromUnitVectors(new V3(0, 0, 1), d);
        c.scale.setScalar(0.045);
      }
      handL.position.copy(hL);
      handR.position.copy(hR);
    },
    /** 矢が出る所 (矢摺) のワールド位置 */
    restWorld(out = new V3()) {
      return out.copy(vb.rest).applyMatrix4(vb.root.matrixWorld);
    },
  };
}
