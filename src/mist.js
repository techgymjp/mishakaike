// 水面に漂う靄 (朝靄・霧の日に濃くなる)
import * as THREE from 'three';
import { mulberry32, smoothstep } from './util.js';

function mistTexture() {
  const W = 256, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const r = mulberry32(5);
  for (let i = 0; i < 40; i++) {
    const x = W * (0.15 + r() * 0.7), y = H * (0.35 + r() * 0.3), rad = 20 + r() * 40;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.22)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  }
  // 端を柔らかく消す
  const d = g.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = x / W * 2 - 1, v = y / H * 2 - 1;
      const k = Math.max(0, 1 - u * u) * Math.max(0, 1 - v * v * 1.2);
      d.data[(y * W + x) * 4 + 3] *= k;
    }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createMist(T) {
  const group = new THREE.Group();
  const tex = mistTexture();
  const r = mulberry32(17);
  const puffs = [];
  for (let i = 0; i < 400 && puffs.length < 46; i++) {
    const x = (r() - 0.5) * 240, y = (r() - 0.5) * 240;
    const s = T.field(T.pondSdf, x, y);
    if (s < -25) continue;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true, opacity: 0 });
    const sp = new THREE.Sprite(mat);
    const w = 22 + r() * 40, h = w * (0.16 + r() * 0.12);
    const base = Math.max(T.heightAt(x, y), 0);
    sp.scale.set(w, h, 1);
    sp.position.set(x, base + h * 0.25 + r() * 2.5, -y);
    sp.renderOrder = 2;
    group.add(sp);
    puffs.push({ sp, x, y, base, a: 0.35 + r() * 0.45, ph: r() * 6.28 });
  }
  const col = new THREE.Color();
  let t = 0;
  return {
    group,
    /** fog: 0..1, wind: 0..1, windDir: rad, light: 霧の色 */
    update(dt, fog, wind, windDir, light) {
      t += dt;
      const k = smoothstep(0.12, 0.7, fog);
      group.visible = k > 0.01;
      if (!group.visible) return;
      col.copy(light).multiplyScalar(1.35);
      const vx = Math.cos(windDir) * (0.15 + wind * 1.5), vz = Math.sin(windDir) * (0.15 + wind * 1.5);
      for (const p of puffs) {
        p.x += vx * dt; p.y -= vz * dt;
        if (p.x > 120) p.x -= 240; if (p.x < -120) p.x += 240;
        if (p.y > 120) p.y -= 240; if (p.y < -120) p.y += 240;
        const inPond = smoothstep(-25, 0, T.field(T.pondSdf, p.x, p.y));
        p.sp.position.x = p.x;
        p.sp.position.z = -p.y;
        p.sp.material.opacity = p.a * k * inPond * (0.8 + 0.2 * Math.sin(t * 0.2 + p.ph)) * (1 - wind * 0.5);
        p.sp.material.color.copy(col);
      }
    },
  };
}
