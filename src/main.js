import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { loadTerrain, createTerrain } from './terrain.js';
import { createWater } from './water.js';
import { createForest } from './trees.js';
import { clamp, smoothstep } from './util.js';
import { createGame } from './game/game.js';
import { preloadAudio } from './game/audio.js';
import { preloadMusic } from './game/music.js';
import { createMist } from './mist.js';
import { detectLang, setLang, t } from './game/i18n.js';

await setLang(detectLang());

const params = new URLSearchParams(location.search);
// スマホ・タブレット (とアプリ) は描画を軽くする: 解像度は端末の画素の等倍まで、影は小さく間引いて更新
const MOBILE = matchMedia('(pointer: coarse)').matches || !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const QUALITY = { low: 0.45, mid: 0.75, high: 1 }[params.get('q')] ?? (MOBILE ? 0.45 : 1);
const progress = document.getElementById('progress');
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('c');
let STILL = false;
STILL = params.has('still'); // @web-only 検証用: 1フレームずつ描画
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: STILL });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MOBILE ? 1 : QUALITY < 1 ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xb7c6d2, 0.0003);
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.3, 40000);

// ---------------------------------------------------------------- sky & light
const sky = new Sky();
sky.scale.setScalar(30000);
scene.add(sky);
const su = sky.material.uniforms;
su.turbidity.value = 2.6;
su.rayleigh.value = 1.1;
su.mieCoefficient.value = 0.004;
su.mieDirectionalG.value = 0.82;

const hemi = new THREE.HemisphereLight(0xc4d6ee, 0x5c4c3c, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
sun.castShadow = true;
const SHADOW = MOBILE ? 1024 : QUALITY < 1 ? 2048 : 4096;
sun.shadow.mapSize.set(SHADOW, SHADOW);
if (MOBILE) renderer.shadowMap.autoUpdate = false; // 影は 2 フレームに 1 回だけ描き直す
const sc = sun.shadow.camera;
sc.left = sc.bottom = -330;
sc.right = sc.top = 330;
sc.near = 10;
sc.far = 1600;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);

const SEASON_DECL = { spring: 21, autumn: -12, lateAutumn: -21, winter: -20 };
const LAT = 36.03;
const sunDir = new THREE.Vector3();
const state = { season: 'lateAutumn', hour: 14.5, wind: 0.18, fog: 0.12, walk: false };

function updateSun() {
  const d = THREE.MathUtils.degToRad(SEASON_DECL[state.season]);
  const p = THREE.MathUtils.degToRad(LAT);
  const H = THREE.MathUtils.degToRad((state.hour - 12) * 15);
  let alt = Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(d) * Math.cos(p)); // 南基準・西が正
  const altC = Math.max(alt, THREE.MathUtils.degToRad(-3));
  sunDir.set(-Math.sin(az) * Math.cos(altC), Math.sin(altC), Math.cos(az) * Math.cos(altC)).normalize();
  // x=東, z=-北 : 南(az=0) は +z
  su.sunPosition.value.copy(sunDir);
  sun.position.copy(sunDir).multiplyScalar(700);
  const day = smoothstep(-0.03, 0.12, Math.sin(alt));
  const warm = 1 - smoothstep(0.05, 0.45, Math.sin(alt));
  sun.intensity = 2.6 * smoothstep(-0.01, 0.08, Math.sin(alt));
  sun.color.setRGB(1, 0.93 - 0.25 * warm, 0.84 - 0.42 * warm);
  hemi.intensity = 0.25 + 0.75 * day;
  hemi.color.setRGB(0.62 + 0.25 * warm, 0.72 + 0.05 * warm, 0.86 - 0.1 * warm);
  // 霧 (朝は濃く)
  const morning = 1 - smoothstep(7, 10, state.hour);
  const density = 0.00004 + state.fog * 0.0006 + state.fog * state.fog * 0.006 + morning * 0.0005;
  scene.fog.density = density;
  scene.fog.color.setRGB(
    (0.58 + 0.25 * warm) * (0.25 + 0.75 * day),
    (0.66 + 0.08 * warm) * (0.25 + 0.75 * day),
    (0.76 - 0.05 * warm) * (0.28 + 0.72 * day)
  );
  renderer.toneMappingExposure = 0.75 + 0.35 * (1 - day);
  if (water) {
    water.material.uniforms.sunDir.value.copy(sunDir);
    water.material.uniforms.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity * 0.6);
  }
  // @web-only-start
  document.getElementById('timeLabel').textContent =
    `${String(Math.floor(state.hour)).padStart(2, '0')}:${String(Math.round((state.hour % 1) * 60) % 60).padStart(2, '0')}`;
  // @web-only-end
}

// ---------------------------------------------------------------- world
let T, terrain, water, forest, game, mist;
let windDir = 0.6;

async function init() {
  // 効果音と BGM を音声データに書き出す (地形の読み込みと並行。プレイ中に合成すると音がビリつくため)。
  // 効果音はゲーム開始前に必ずそろえる。BGM は時間がかかるので、できしだい流れ始める
  const sound = preloadAudio();
  preloadMusic();
  progress.textContent = t('load.terrain');
  T = await loadTerrain('data');
  await nextFrame();
  progress.textContent = t('load.genTerrain');
  await nextFrame();
  terrain = createTerrain(T, state.season);
  scene.add(terrain.group);
  progress.textContent = t('load.forest');
  await nextFrame();
  forest = createForest(T, state.season, QUALITY, Object.values(VIEWS).map(([c]) => c), renderer);
  scene.add(forest.group);
  progress.textContent = t('load.water');
  await nextFrame();
  water = createWater(T, renderer);
  scene.add(water);
  mist = createMist(T);
  scene.add(mist.group);
  updateSun();
  setView('shore', true);
  // @web-only-start
  const m = T.meta;
  document.getElementById('info').innerHTML =
    `水面標高 ${m.waterLevel} m · 堤体 ${m.damCrest} m<br>` +
    `池の面積 約 ${(m.pondAreaM2 / 10000).toFixed(2)} ha · 最大水深 約 ${m.maxDepth} m<br>` +
    `樹木 ${forest.counts.total.toLocaleString()} 本 (カラマツ ${forest.counts.larch.toLocaleString()} / シラカバ ${forest.counts.birch} / 広葉樹 ${forest.counts.oak} / スギ ${forest.counts.sugi} / アカマツ ${forest.counts.pine})<br>` +
    `中心 ${m.origin.lat.toFixed(5)}°N, ${m.origin.lon.toFixed(5)}°E`;
  // @web-only-end
  game = createGame({ scene, camera, renderer, T, env });
  await game.boot();
  progress.textContent = t('load.audio');
  await sound;
  document.getElementById('loading').classList.add('done');
  window.__ready = true;
}

// ---------------------------------------------------------------- ゲームから景色を操作する
const SEASON_BTN = (v) => document.querySelectorAll('#season button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
const env = {
  async setScenery(sc) {
    if (sc.season !== state.season) {
      state.season = sc.season;
      document.getElementById('loading').classList.remove('done');
      progress.textContent = t('load.season');
      await nextFrame();
      terrain.setSeason(state.season);
      forest.setSeason(state.season);
      document.getElementById('loading').classList.add('done');
    }
    SEASON_BTN(state.season);
    Object.assign(state, { hour: sc.hour, fog: sc.fog, wind: sc.wind });
    windDir = sc.windDir;
    // @web-only-start
    document.getElementById('time').value = sc.hour;
    document.getElementById('wind').value = sc.wind;
    document.getElementById('fog').value = sc.fog;
    // @web-only-end
    water.material.uniforms.frozen.value = 0; // 舟を浮かべるので凍結前の初冬
    updateSun();
  },
  setTime(h) { state.hour = h; updateSun(); },
  setWind(w) { state.wind = w; },
  setControls(viewer) {
    controls.enabled = viewer && !state.walk;
    water.material.uniforms.frozen.value = viewer && state.season === 'winter' ? 1 : 0;
    if (viewer) {
      camera.fov = 50;
      camera.updateProjectionMatrix();
      setView('shore');
    }
  },
  light: () => ({ hemi: hemi.intensity, sun: sun.intensity, sunColor: sun.color }),
};

// ---------------------------------------------------------------- views
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.53;
controls.minDistance = 3;
controls.maxDistance = 6000;

const VIEWS = {
  // [カメラ x, 北, 地上高], [注視点 x, 北, 高さ]
  shore: [[-62, 44, 1.6], [45, -20, 3.5]],
  dam: [[-52, -18, 2.0], [60, 5, 4]],
  east: [[82, 2, 1.7], [-60, 0, 4]],
  bird: [[-260, 230, 150], [0, 0, 0]],
  wide: [[-1400, 1500, 900], [0, 0, 60]],
};
let flight = null;

function viewPos([x, yN, hAbove]) {
  return new THREE.Vector3(x, Math.max(T.heightAt(x, yN), 0) + hAbove, -yN);
}

function setView(name, instant = false) {
  const [c, t] = VIEWS[name];
  const cp = viewPos(c);
  const tp = new THREE.Vector3(t[0], t[2], -t[1]);
  if (state.walk) toggleWalk(false); // @web-only
  if (instant) {
    camera.position.copy(cp);
    controls.target.copy(tp);
    controls.update();
    return;
  }
  flight = { t: 0, c0: camera.position.clone(), t0: controls.target.clone(), c1: cp, t1: tp };
}

// ---------------------------------------------------------------- walk mode
// @web-only-start 地形ビューアの散策と操作パネル（Web 版だけ）
const keys = {};
let yaw = 0, pitch = 0;
addEventListener('keydown', (e) => { keys[e.code] = true; });
addEventListener('keyup', (e) => { keys[e.code] = false; });

function toggleWalk(on = !state.walk) {
  state.walk = on;
  controls.enabled = !on;
  document.getElementById('walk').classList.toggle('on', on);
  document.getElementById('help').textContent = on
    ? 'WASD / 矢印: 移動 · ドラッグ: 見回す · Shift: 速く · Esc: 終了'
    : 'ドラッグ: 回転 · 右ドラッグ: 移動 · ホイール: ズーム';
  if (on) {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    yaw = Math.atan2(-dir.x, -dir.z);
    pitch = Math.asin(clamp(dir.y, -0.99, 0.99));
    const x = camera.position.x, yN = -camera.position.z;
    if (T.field(T.pondSdf, x, yN) > -0.5 || Math.hypot(x, yN) > 560) {
      camera.position.copy(viewPos(VIEWS.shore[0]));
    }
  } else {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    controls.target.copy(camera.position).addScaledVector(dir, 30);
  }
}
let dragging = false, lx = 0, ly = 0;
canvas.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; });
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointermove', (e) => {
  if (!state.walk || !dragging) return;
  yaw -= (e.clientX - lx) * 0.004;
  pitch = clamp(pitch - (e.clientY - ly) * 0.004, -1.3, 1.3);
  lx = e.clientX; ly = e.clientY;
});
addEventListener('keydown', (e) => { if (e.code === 'Escape' && state.walk) toggleWalk(false); });

function updateWalk(dt) {
  const sp = (keys.ShiftLeft || keys.ShiftRight ? 9 : 3.2) * dt;
  let f = 0, s = 0;
  if (keys.KeyW || keys.ArrowUp) f += 1;
  if (keys.KeyS || keys.ArrowDown) f -= 1;
  if (keys.KeyA || keys.ArrowLeft) s -= 1;
  if (keys.KeyD || keys.ArrowRight) s += 1;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  let nx = camera.position.x + (fx * f - fz * s) * sp;
  let nz = camera.position.z + (fz * f + fx * s) * sp;
  // 池の中には入れない・範囲外にも出ない
  if (T.field(T.pondSdf, nx, -nz) > -0.4 || Math.hypot(nx, nz) > 580) {
    nx = camera.position.x;
    nz = camera.position.z;
  }
  const gy = T.heightAt(nx, -nz) + 1.6;
  camera.position.set(nx, THREE.MathUtils.lerp(camera.position.y, gy, 0.25), nz);
  const look = new THREE.Vector3(fx * Math.cos(pitch), Math.sin(pitch), fz * Math.cos(pitch));
  camera.lookAt(camera.position.clone().add(look));
}

// ---------------------------------------------------------------- UI
document.querySelectorAll('#season button').forEach((b) =>
  b.addEventListener('click', async () => {
    document.querySelectorAll('#season button').forEach((x) => x.classList.toggle('on', x === b));
    state.season = b.dataset.v;
    await nextFrame();
    terrain.setSeason(state.season);
    forest.setSeason(state.season);
    water.material.uniforms.frozen.value = state.season === 'winter' ? 1 : 0;
    updateSun();
  })
);
document.getElementById('time').addEventListener('input', (e) => { state.hour = +e.target.value; updateSun(); });
document.getElementById('wind').addEventListener('input', (e) => { state.wind = +e.target.value; });
document.getElementById('fog').addEventListener('input', (e) => { state.fog = +e.target.value; updateSun(); });
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
document.getElementById('walk').addEventListener('click', () => toggleWalk());
// @web-only-end

addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- loop
let last = performance.now();
const elevEl = document.getElementById('elev'); // @web-only
let frame = 0;
function loop() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (window.__ready) {
    const gameOn = game.mode !== 'off';
    game.update(dt);
    if (gameOn) { /* カメラはゲームが動かす */ }
    else if (flight) {
      flight.t = Math.min(flight.t + dt / 2.2, 1);
      const k = flight.t * flight.t * (3 - 2 * flight.t);
      camera.position.lerpVectors(flight.c0, flight.c1, k);
      controls.target.lerpVectors(flight.t0, flight.t1, k);
      if (flight.t >= 1) flight = null;
    }
    if (gameOn) { /* */ }
    else if (state.walk) updateWalk(dt); // @web-only
    else {
      controls.update();
      // 地面にめり込まない
      const g = Math.max(T.heightAt(camera.position.x, -camera.position.z), 0) + 1.2;
      if (camera.position.y < g) camera.position.y = g;
    }
    forest.update(camera.position);
    // 影はカメラの周囲に追従 (池中心寄り)
    const c = camera.position;
    const fx = clamp(c.x, -300, 300) * 0.6, fz = clamp(c.z, -300, 300) * 0.6;
    sun.target.position.set(fx, 0, fz);
    sun.position.copy(sunDir).multiplyScalar(700).add(sun.target.position);
    water.material.uniforms.time.value += dt;
    mist.update(dt, state.fog + (1 - smoothstep(7, 9.5, state.hour)) * 0.15, state.wind, windDir, scene.fog.color);
    water.material.uniforms.wind.value = state.wind;
    frame++;
    if ((frame & 15) === 0) // @web-only
      elevEl.textContent = Math.round(T.heightAt(c.x, -c.z) + T.meta.waterLevel).toLocaleString(); // @web-only
    if (MOBILE && (frame & 1) === 0) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    game.renderOverlay();
  }
  requestAnimationFrame(loop);
}

// @web-only-start 検証用 API (?still): 視点を即時に設定して1フレーム描画
window.__still = (view, opts = {}) => {
  Object.assign(state, opts);
  updateSun();
  if (view) setView(view, true);
  if (opts.cam) {
    const [cx, cy, ch, tx, ty, th] = opts.cam;
    camera.position.set(cx, T.heightAt(cx, cy) + ch, -cy);
    controls.target.set(tx, th, -ty);
    controls.update();
  }
  forest.update(camera.position, true);
  if (mist) mist.update(0.016, state.fog + (1 - smoothstep(7, 9.5, state.hour)) * 0.15, state.wind, windDir, scene.fog.color);
  if (water) water.material.uniforms.wind.value = state.wind;
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  if (opts.overlay) game.renderOverlay();
  return true;
};
// @web-only-end

init().catch((e) => {
  console.error(e);
  progress.textContent = t('load.fail') + e.message;
});
if (!STILL) loop();
