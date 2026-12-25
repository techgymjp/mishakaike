// 御射鹿 — 池に浮かぶ舟から、岸や道に現れる鹿を弓で射るゲーム
// 操作系 (WASD+Shift / ポインタロックで視点 / ホイール・↑↓で仰角微調整 / クリック・Spaceで発射 /
// タッチは左スティック・右スワイプ・FIRE) はナスカの地上絵ゲームに倣う
import * as THREE from 'three';
import { Quadruped, ANIMAL_KINDS } from './animals.js';
import { createBoat, createViewBow, makeArrow } from './boat.js';
import { createArcher } from './archer.js';
import { sfx, initAudio, toggleMute, getAudio } from './audio.js';
import { randomScenery, describe } from './scenery.js';
import { music } from './music.js';
import { t, onLang, setLang, lang, LANGS } from './i18n.js';
import { clamp, smoothstep, polylineDist } from '../util.js';
import { Ads } from './ads.js';
import { native, plugin } from './native.js';

const V3 = THREE.Vector3;
const DEG = Math.PI / 180;
const ROUND_T = 180; // 秒
const ARROWS = Infinity; // 矢は尽きない
const ARROW_V = 62; // 初速 m/s
const G = 9.8;
const RELOAD_T = 0.8; // 次の矢を番えるまで
const DRAW_T = 0.9; // SHOT を押してから引き絞って放つまで (この間も獲物は動く)
const PITCH_MIN = -15 * DEG, PITCH_MAX = 45 * DEG;
const EYE = 0.95; // 水面からの目の高さ (舟の中で膝をつく)
const SENS = 0.0022;
const NAMES = new Proxy({}, { get: (o, k) => t(`name.${String(k)}`) });
const rand = (a, b) => a + Math.random() * (b - a);
const IS_TOUCH = native || matchMedia('(pointer: coarse)').matches || /[?&]touch\b/.test(location.search);
const MAX_REVIVES = 1; // 広告を見て舟に戻れる回数 (1 ゲーム)

export function createGame({ scene, camera, renderer, T, env }) {
  const $ = (id) => document.getElementById(id);
  const ui = {
    root: $('game'), title: $('gTitle'), help: $('gHelp'), helpBtn: $('gHowBtn'), helpBack: $('gHelpBack'), scene: $('gScene'), sceneWind: $('gSceneWind'), poem: $('gPoem'),
    start: $('gStart'), best: $('gBest'),
    hud: $('gHud'), score: $('gScore'), time: $('gTime'), arrows: $('gArrows'), elev: $('gElev'), az: $('gAz'),
    dist: $('gDist'), wind: $('gWind'), windArrow: $('gWindArrow'), msg: $('gMsg'), reload: $('gReload'),
    pause: $('gPause'), resume: $('gResume'), quit: $('gQuit'), revive: $('gRevive'), reviveYes: $('gReviveYes'), reviveNo: $('gReviveNo'), reviveBar: $('gReviveBar'),
    privacy: $('gAdPrivacy'), version: $('gVersion'),
    result: $('gResult'), rScore: $('rScore'), rDetail: $('rDetail'), rBest: $('rBest'), rScene: $('rScene'),
    again: $('gAgain'), toTitle: $('gToTitle'), canvas: $('gCanvas'), pops: $('gPops'),
    flashFx: $('gFlash'), bgm: $('gBgm'), banner: $('gBanner'), joy: $('joy'), knob: $('knob'), aimJoy: $('aimJoy'), aimKnob: $('aimKnob'), fireBtn: $('fireBtn'), zoomBtn: $('zoomBtn'), viewBtn: $('viewBtn'), backToGame: $('backToGame'),
  };
  const hctx = ui.canvas.getContext('2d');
  const canvas = renderer.domElement;

  const audioOn = () => { initAudio(); music.start(); };
  addEventListener('pointerdown', audioOn, { once: true });
  addEventListener('keydown', audioOn, { once: true });

  // ------------------------------------------------------------ 状態
  let mode = 'title'; // title | play | paused | result | off
  let scenery = randomScenery();
  let elapsed = 0, timeLeft = ROUND_T, arrowsLeft = ARROWS, score = 0, shots = 0, hits = 0;
  let reload = 0, longest = 0, spawnT = 2, horseAt = -1, horseDone = false, clock = 0;
  const tally = { stag: 0, doe: 0, horse: 0 };
  const keys = {};
  const player = { pos: new V3(), vel: new V3(), yaw: 0, pitch: 3 * DEG, heading: 0, zoom: 0, zoomHeld: false };
  let best = 0;
  try { best = +localStorage.getItem('mishaka_best') || 0; } catch (e) { /* noop */ }

  // ------------------------------------------------------------ 舟と弓
  const boat = createBoat();
  scene.add(boat);
  const vmScene = new THREE.Scene();
  const vmCam = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  const vmHemi = new THREE.HemisphereLight(0xffffff, 0x554433, 1);
  const vmSun = new THREE.DirectionalLight(0xffffff, 1.5);
  vmSun.position.set(0.4, 1, 0.3);
  vmScene.add(vmHemi, vmSun, vmCam);
  const viewBow = createViewBow();
  vmCam.add(viewBow.root);
  function toggleView() {
    thirdPerson = !thirdPerson;
    localStorage.setItem('mishaka_view', thirdPerson ? 'third' : 'first');
    flash(t(thirdPerson ? 'msg.viewThird' : 'msg.viewFirst'));
  }
  // 後ろから見る射手 (ナスカと同じく肩越しのカメラ)。V で一人称と切り替え
  const archer = createArcher();
  scene.add(archer.root);
  let thirdPerson = localStorage.getItem('mishaka_view') !== 'first';
  const eyeW = new V3(), aimF = new V3();
  let aimD = 60; // 照準線が交わる距離 (カメラは肩の後ろから、矢の線上のこの点を見る)

  // ------------------------------------------------------------ 地形ユーティリティ
  const sdf = (x, yN) => T.field(T.pondSdf, x, yN);
  const ground = (x, yN) => T.heightAt(x, yN);
  const sdfGrad = (x, yN) => {
    const e = 1.5;
    const gx = sdf(x + e, yN) - sdf(x - e, yN), gy = sdf(x, yN + e) - sdf(x, yN - e);
    const l = Math.hypot(gx, gy) || 1;
    return [gx / l, gy / l]; // 池の内側へ向かう向き
  };
  const toWorld = (x, yN, h, out = new V3()) => out.set(x, h, -yN);
  const lerp = (a, b, t) => a + (b - a) * t;

  // ------------------------------------------------------------ 出現地点
  // 岸: 池の外側 3–7 m の開けた所 / 道: 県道沿い
  const shoreSpots = [];
  {
    const P = T.meta.pond;
    let acc = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = 0; s < seg; s += 3, acc += 3) {
        if (acc % 9 > 3) continue;
        const x0 = a[0] + (b[0] - a[0]) * (s / seg), y0 = a[1] + (b[1] - a[1]) * (s / seg);
        const [gx, gy] = sdfGrad(x0, y0);
        const d = rand(3, 7);
        const x = x0 - gx * d, y = y0 - gy * d;
        const fx = x0 - gx * 38, fy = y0 - gy * 38;
        if (ground(x, y) > 6 || ground(x, y) < 0.2 || T.field(T.slope, x, y) > 0.55) continue;
        if (T.field(T.slope, fx, fy) > 0.9) continue;
        shoreSpots.push({ x, y, fx, fy, out: [-gx, -gy], kind: 'shore' });
      }
    }
  }
  // 県道を 3 m 間隔に並べ直した点列 (道を歩く動物用)
  const roadPts = [];
  {
    const R = T.meta.road;
    for (let i = 0; i < R.length - 1; i++) {
      const a = R[i], b = R[i + 1];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t < seg; t += 3) roadPts.push([a[0] + (b[0] - a[0]) * (t / seg), a[1] + (b[1] - a[1]) * (t / seg)]);
    }
  }
  const nearestRoad = (x, y) => {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < roadPts.length; i++) {
      const d = Math.hypot(roadPts[i][0] - x, roadPts[i][1] - y);
      if (d < bd) { bd = d; bi = i; }
    }
    return [bi, bd];
  };
  // 道に近い岸 (道を降りてきて岸へ寄れる所)
  for (const sp of shoreSpots) { const [i, d] = nearestRoad(sp.x, sp.y); sp.road = i; sp.roadD = d; }

  // ------------------------------------------------------------ 動物の道筋
  // 岸辺の歩き道: 池の輪郭に沿って水際から off m 外側
  const PP = T.meta.pond;
  const shoreOK = (x, y) => { const h = ground(x, y); return h > 0.12 && h < 6 && T.field(T.slope, x, y) < 0.62; };
  function shoreWalk(x, y, dir, L) {
    let i0 = 0, bd = 1e9;
    PP.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; i0 = i; } });
    const off = rand(2.5, 4.5);
    const out = [];
    let len = 0, px = x, py = y;
    for (let k = 1; k < PP.length && len < L; k++) {
      const p = PP[((i0 + dir * k) % PP.length + PP.length) % PP.length];
      const [gx, gy] = sdfGrad(p[0], p[1]);
      const qx = p[0] - gx * off, qy = p[1] - gy * off;
      if (!shoreOK(qx, qy)) break;
      len += Math.hypot(qx - px, qy - py); px = qx; py = qy;
      out.push([qx, qy]);
    }
    return out;
  }
  // 山へ: (ox, oy) の向きを中心に、いちばん高く登れる所を選ぶ
  function uphill(x, y, ox, oy, dist) {
    const base = Math.atan2(oy, ox);
    let best = null, bs = -1e9;
    for (let k = -5; k <= 5; k++) {
      const a = base + k * 0.22;
      const tx = x + Math.cos(a) * dist, ty = y + Math.sin(a) * dist;
      if (sdf(tx, ty) > -8 || Math.hypot(tx, ty) > 420) continue;
      const h = ground(tx, ty) - ground(x, y);
      // 登りを好むが、崖のような所 (40m 以上) は避ける。道は横切らない
      const sc = Math.min(h, 40) - Math.max(0, h - 40) * 2 - (nearestRoad(tx, ty)[1] < 6 ? 30 : 0) - Math.abs(k) * 0.6 + rand(0, 4);
      if (sc > bs) { bs = sc; best = [tx, ty]; }
    }
    return best || [x + ox * dist, y + oy * dist];
  }
  // 途中に 1 点はさんで、斜面を斜めに降りる (登る) ような道にする
  function slopePath(from, to, n = 3) {
    const out = [];
    const dx = to[0] - from[0], dy = to[1] - from[1], l = Math.hypot(dx, dy) || 1;
    const side = rand(-0.22, 0.22) * l;
    for (let i = 1; i <= n; i++) {
      const t = i / n, w = Math.sin(t * Math.PI);
      out.push([from[0] + dx * t - (dy / l) * side * w, from[1] + dy * t + (dx / l) * side * w]);
    }
    return out;
  }
  const roadRun = (i0, i1) => {
    const out = [], st = i1 > i0 ? 1 : -1;
    for (let i = i0; i !== i1; i += st) if (roadPts[i]) out.push(roadPts[i]);
    return out;
  };
  /**
   * 道筋を作る。
   *   mountain: 山の斜面 → 岸へ降りる → 水際を歩く → 別の所から山へ登って去る
   *   road:     県道を歩いて降りてくる → 岸へ → 水際を歩く → 道へ上がり、道を歩いて去る
   * 各点 { x, y, v: 速さ, phase: enter / graze / leave, pause: 立ち止まって草を食む秒数 }
   */
  function buildRoute(kind, spot, type) {
    const horse = kind === 'horse';
    const vDown = horse ? 1.5 : 1.9, vShore = horse ? 0.95 : 1.2, vUp = horse ? 1.6 : 2.0, vRoad = horse ? 1.7 : 2.1;
    const route = [];
    const add = (pts, v, phase, pauseP = 0) => {
      for (const [x, y] of pts) route.push({ x, y, v, phase, pause: Math.random() < pauseP ? rand(1.8, 4.5) : 0 });
    };
    let start;
    if (type === 'road') {
      // 道の高い側から降りてくる
      const n = 17 + Math.floor(Math.random() * 6);
      const a0 = Math.max(0, spot.road - n), a1 = Math.min(roadPts.length - 1, spot.road + n);
      const from = ground(...roadPts[a0]) > ground(...roadPts[a1]) ? a0 : a1;
      start = roadPts[from];
      add(roadRun(from, spot.road), vRoad, 'enter');
      route.at(-1).pause = rand(1.5, 3); // 道の端で一度立ち止まって池を見る
      add(slopePath(roadPts[spot.road], [spot.x, spot.y], 3), vDown, 'enter');
    } else {
      start = uphill(spot.x, spot.y, spot.out[0], spot.out[1], horse ? rand(32, 45) : rand(30, 50));
      add(slopePath(start, [spot.x, spot.y], 4), vDown, 'enter');
    }
    // 水際を歩く (行けない向きなら反対へ)
    const L = horse ? rand(30, 50) : rand(16, 36);
    let dir = Math.random() < 0.5 ? 1 : -1;
    let walk = shoreWalk(spot.x, spot.y, dir, L);
    if (walk.length < 3) { dir = -dir; walk = shoreWalk(spot.x, spot.y, dir, L); }
    add(walk, vShore, 'graze', horse ? 0.08 : 0.3);
    if (route.at(-1).phase === 'graze') route.at(-1).pause = horse ? rand(3, 6) : rand(2, 5);
    const end = walk.length ? walk.at(-1) : [spot.x, spot.y];
    if (type === 'road') {
      const [ri] = nearestRoad(end[0], end[1]);
      add(slopePath(end, roadPts[ri], 3), vUp, 'leave');
      // 来た方とは逆へ道を歩いて去る (行き止まりなら来た方へ)
      const away = route[0] && nearestRoad(route[0].x, route[0].y)[0] > ri ? -1 : 1;
      let r1 = ri + away * 15;
      if (r1 < 0 || r1 >= roadPts.length) r1 = ri - away * 15;
      add(roadRun(ri, clamp(r1, 0, roadPts.length - 1)), vRoad, 'leave');
    } else {
      const [gx, gy] = sdfGrad(end[0], end[1]);
      const up = uphill(end[0], end[1], -gx, -gy, rand(32, 48));
      add(slopePath(end, up, 4), vUp, 'leave');
    }
    // 残りの道のり (フェードアウト用)
    for (let i = route.length - 1; i >= 0; i--) {
      const n = route[i + 1];
      route[i].rest = n ? n.rest + Math.hypot(n.x - route[i].x, n.y - route[i].y) : 0;
    }
    return { start, route };
  }

  // ------------------------------------------------------------ 動物
  const animals = [];
  class Animal {
    constructor(kind, spot, type = 'mountain') {
      this.kind = kind;
      this.q = new Quadruped(kind);
      this.q.root.rotation.order = 'YXZ'; // 向き → 斜面に合わせた前後の傾き
      this.K = ANIMAL_KINDS[kind];
      this.spot = spot;
      this.type = type;
      const R = buildRoute(kind, spot, type);
      this.route = R.route; this.ri = 0; this.pauseT = 0; this.walked = 0;
      this.x = R.start[0]; this.y = R.start[1];
      this.state = 'enter';
      this.t = 0;
      if (kind === 'horse') {
        this.beamCd = rand(3, 4.5); // 次の光線まで
        this.charge = -1; // 溜め中の経過 (秒)
        this.aim = new V3();
        this.fx = makeBeamFx();
      }
      this.alertness = 0;
      const w0 = this.route[0];
      this.heading = Math.atan2(w0.x - this.x, -(w0.y - this.y));
      this.look = 0;
      this.headDown = 0;
      this.alpha = 0;
      this.spheres = [];
      this.target = [spot.x, spot.y];
      this.speed = 0;
      this.q.setOpacity(0.01);
      scene.add(this.q.root);
      this.place();
    }
    dist() { return Math.hypot(this.x - player.pos.x, this.y + player.pos.z); }
    place() {
      const h = ground(this.x, this.y);
      this.q.root.position.set(this.x, h, -this.y);
      this.q.root.rotation.y = this.heading;
      // 斜面に合わせて体を前後に傾ける (登りは鼻先が上)
      const L = 0.7 * this.K.s, sx = Math.sin(this.heading), sy = -Math.cos(this.heading);
      const slope = (ground(this.x + sx * L, this.y + sy * L) - ground(this.x - sx * L, this.y - sy * L)) / (2 * L);
      const want = -Math.atan(clamp(slope, -0.9, 0.9)) * 0.8;
      this.tilt = (this.tilt || 0) + (want - (this.tilt || 0)) * 0.15;
      this.q.root.rotation.x = this.tilt;
    }
    /** 射られたとき: 池へ転がり落ちる道を決める */
    startFall() {
      const F = this.F = { s: 0, v: 0, roll: 0, y: 0, vy: 0, air: false, splashed: false, sinkT: 0, dir: [0, 0], to: null };
      // 体の中心の高さ (足元から)
      this.q.root.updateMatrixWorld(true);
      F.hc = Math.max(0.3, this.spheres[0].c.y - this.q.root.position.y);
      F.r = F.hc * 0.55; // 横倒しの体の厚み
      // 池の内側へ向かって進み、水に入る点を探す (30m 以内)
      let x = this.x, y = this.y;
      for (let i = 0; i < 30; i++) {
        if (sdf(x, y) > 1.5 && ground(x, y) < -0.3) { F.to = [x, y]; break; }
        const [gx, gy] = sdfGrad(x, y);
        x += gx; y += gy;
      }
      const [gx, gy] = F.to ? [F.to[0] - this.x, F.to[1] - this.y] : sdfGrad(this.x, this.y);
      const l = Math.hypot(gx, gy) || 1;
      F.dir = [gx / l, gy / l];
      // 体を斜面に横向きに倒し、その軸で転がる
      F.heading = Math.atan2(F.dir[0], -F.dir[1]) + Math.PI / 2;
      F.cx = this.x; F.cy = this.y;
      F.y = ground(this.x, this.y) + F.hc;
    }
    updateFall(dt) {
      const F = this.F;
      if (!F) return;
      const t = this.t;
      if (!F.to) {
        // 水から遠い: その場に崩れ落ちて静かに消える
        F.roll = smoothstep(0.3, 1.1, t) * 1.45;
        F.y = ground(this.x, this.y) + F.r * smoothstep(0.3, 1.1, t) + F.hc * (1 - smoothstep(0.3, 1.1, t));
        this.alpha = 1 - smoothstep(2.0, 3.2, t);
        if (t > 3.3) this.state = 'gone';
        return;
      }
      if (t < 0.3) return; // よろめき
      if (!F.splashed) {
        const g = ground(F.cx, F.cy);
        if (!F.air) {
          // 斜面を加速しながら転がり落ちる
          F.v = Math.min(9, F.v + dt * 8);
          F.cx += F.dir[0] * F.v * dt; F.cy += F.dir[1] * F.v * dt;
          F.roll += (F.v * dt) / F.r;
          const fall = smoothstep(0.3, 0.75, t); // 立った姿勢から横倒しへ
          const gy = ground(F.cx, F.cy);
          F.y = Math.max(gy, -0.2) + lerp(F.hc, F.r, fall);
          // 岸を越えて水の上に出たら宙を落ちる
          if (gy < -0.2 || sdf(F.cx, F.cy) > 0.5) { F.air = true; F.vy = 1.2; }
        } else {
          F.cx += F.dir[0] * F.v * dt; F.cy += F.dir[1] * F.v * dt;
          F.roll += (F.v * dt) / F.r * 0.7;
          F.vy -= G * dt; F.y += F.vy * dt;
          if (F.y - F.r * 0.3 <= 0) this.splash();
        }
        if (t > 6) this.splash(); // 念のため
        void g;
      } else {
        // 沈みながら流れが止まり、波紋だけが残る
        F.sinkT += dt;
        F.v *= Math.exp(-dt * 2.5);
        F.cx += F.dir[0] * F.v * dt; F.cy += F.dir[1] * F.v * dt;
        F.roll += (F.v * dt) / F.r * 0.3;
        F.y = -F.hc * 1.2 * smoothstep(0, 2.8, F.sinkT) + Math.sin(F.sinkT * 5) * 0.06 * (1 - smoothstep(0, 1.5, F.sinkT));
        this.alpha = 1 - smoothstep(1.4, 3.0, F.sinkT);
        if (F.sinkT > 1.2 && F.sinkT - dt <= 1.2) addRipple(F.cx, -F.cy, 1.4);
        if (F.sinkT > 3.1) this.state = 'gone';
      }
    }
    splash() {
      const F = this.F;
      if (F.splashed) return;
      F.splashed = true;
      const P = new V3(F.cx, 0.05, -F.cy);
      const big = this.kind === 'horse' ? 1.4 : 1;
      // 水柱と飛沫
      for (let k = 0; k < 260 * big; k++) {
        const a = Math.random() * Math.PI * 2, r = Math.random();
        emit(_ac.copy(P).add(_a.set(Math.cos(a) * r * F.hc, 0, Math.sin(a) * r * F.hc)),
          _ab.set(Math.cos(a) * rand(0.5, 3) + F.dir[0] * F.v * 0.3, rand(2.5, 8.5) * big, Math.sin(a) * rand(0.5, 3) - F.dir[1] * F.v * 0.3),
          rand(0.6, 1.4), rand(0.12, 0.38), k % 5 ? PCOLS[0] : PCOLS[1]);
      }
      addRipple(P.x, P.z, 3.2 * big);
      setTimeout(() => addRipple(P.x, P.z, 2.2 * big), 450);
      sfx.plunge(P.distanceTo(camera.position), big);
    }
    placeFall() {
      const F = this.F;
      if (!F) { this.place(); return; }
      const R = this.q.root;
      // 体の中心を道に沿わせ、横倒しにして転がす (根元は足元にあるので中心から逆算)
      const hd = this.t < 0.3 ? this.heading : F.heading;
      this.heading = hd;
      R.rotation.set(0, hd, -F.roll, 'YXZ');
      R.updateMatrix();
      const off = new V3(0, F.hc, 0).applyQuaternion(R.quaternion);
      R.position.set(F.cx - off.x, F.y - off.y, -F.cy - off.z);
      this.x = F.cx; this.y = F.cy;
    }
    /** 逃げる先: 道の上なら道を舟から遠い方へ、それ以外は山の上へ */
    escape() {
      const ax = this.x - player.pos.x, ay = this.y + player.pos.z, l = Math.hypot(ax, ay) || 1;
      const [ri, rd] = nearestRoad(this.x, this.y);
      if (rd < 5) {
        const a = roadPts[clamp(ri - 30, 0, roadPts.length - 1)], b = roadPts[clamp(ri + 30, 0, roadPts.length - 1)];
        const da = Math.hypot(a[0] - player.pos.x, a[1] + player.pos.z), db = Math.hypot(b[0] - player.pos.x, b[1] + player.pos.z);
        return da > db ? a : b;
      }
      const [gx, gy] = sdfGrad(this.x, this.y);
      return uphill(this.x, this.y, ax / l - gx, ay / l - gy, 60);
    }
    /** 道筋をたどる。戻り値: 速さ (0 なら立ち止まり中) */
    follow(dt, still) {
      const w = this.route[this.ri];
      if (!w) { this.state = 'gone'; return 0; }
      if (this.state !== 'alert') this.state = w.phase;
      // 現れるときは山 (道) の奥からすっと、去るときは道のりの終わりで薄れる
      const rest = Math.hypot(w.x - this.x, w.y - this.y) + w.rest;
      this.alpha = Math.min(1, this.walked / 7, rest / 9);
      if (still) return 0;
      if (this.pauseT > 0) {
        this.pauseT -= dt;
        if (this.pauseT <= 0) this.ri++;
        return 0;
      }
      const x0 = this.x, y0 = this.y;
      if (this.moveToward(w.x, w.y, w.v, dt) || Math.hypot(w.x - this.x, w.y - this.y) < 0.8) {
        if (w.pause > 0) this.pauseT = w.pause; else this.ri++;
      }
      this.walked += Math.hypot(this.x - x0, this.y - y0);
      return w.v;
    }
    moveToward(tx, ty, sp, dt) {
      const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
      if (d < 0.3) return true;
      const want = Math.atan2(dx, -dy);
      let dh = want - this.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.heading += clamp(dh, -dt * 3, dt * 3);
      const k = Math.max(0, Math.cos(dh));
      const step = Math.min(d, sp * dt * k);
      this.x += Math.sin(this.heading) * step;
      this.y -= Math.cos(this.heading) * step;
      return false;
    }
    flee(reason) {
      if (this.state === 'flee' || this.state === 'hit' || this.state === 'gone') return;
      this.state = 'flee';
      this.t = 0;
      // 山の上へ (道の上なら道を) 駆けて逃げる
      this.target = this.escape();
      if (this.kind === 'horse') sfx.neigh(this.dist());
      else if (reason !== 'quiet') sfx.alarm(this.dist());
      sfx.hooves(this.dist(), this.kind === 'horse' ? 10 : 6);
    }
    alarm(level, src) {
      // level: 0..1 の驚き
      if (this.state === 'hit' || this.state === 'gone' || this.state === 'flee') return;
      if (this.kind === 'horse') {
        // 白馬は逃げずに怒り、すぐ光を放つ
        this.alertness += level * 0.35;
        this.beamCd = Math.min(this.beamCd, 0.5);
        if (src) this.lookAt = src;
        if (this.alertness > 0.9) this.flee();
        return;
      }
      this.alertness += level;
      if (this.alertness > 0.9) this.flee();
      else if (this.state !== 'enter') {
        this.state = 'alert';
        this.t = 0;
        if (src) this.lookAt = src;
      }
    }
    update(dt) {
      this.t += dt;
      const K = this.K;
      let gait = 0, sp = 0, headDown = 0, look = 0;
            const runV = this.kind === 'horse' ? 11 : 9.5;
      // 舟が近いと警戒
      const d = this.dist();
      const near = this.kind === 'horse' ? 38 : 26;
      if (d < near && this.state !== 'flee' && this.state !== 'hit') this.alertness += dt * (near - d) / near * 1.5;
      this.alertness = Math.max(0, this.alertness - dt * 0.05);
      if (this.alertness > 1 && this.state !== 'hit') this.flee();

      switch (this.state) {
        case 'enter':
        case 'graze':
        case 'leave': {
          const charging = this.kind === 'horse' && this.charge >= 0;
          sp = this.follow(dt, charging);
          if (sp > 0) {
            gait = 1;
            // 白馬は首を垂れて静かに歩く
            headDown = this.kind === 'horse' ? 0.28 : 0;
          } else if (!charging) {
            headDown = this.state === 'graze' ? (Math.sin(this.t * 0.7) > -0.6 ? 1 : 0.2) : 0;
          }
          break;
        }
        case 'alert': {
          headDown = 0;
          const src = this.lookAt || [player.pos.x, -player.pos.z];
          const want = Math.atan2(src[0] - this.x, -(src[1] - this.y));
          let dh = want - this.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          look = clamp(dh, -1, 1);
          if (this.t > rand(2.5, 4.5)) { this.state = this.route[this.ri] ? this.route[this.ri].phase : 'leave'; this.t = 0; this.alertness *= 0.6; }
          break;
        }
        case 'flee': {
          gait = 2; sp = runV * Math.min(1, 0.4 + this.t * 2);
          if (this.moveToward(this.target[0], this.target[1], sp, dt)) this.state = 'gone';
          this.alpha = 1 - smoothstep(4, 6, this.t);
          if (this.t > 6) this.state = 'gone';
          break;
        }
        case 'hit': {
          // 射られてよろめき、横倒しに岸を転がり落ちて池へ「ジャボン」(流血表現なし)
          gait = 0; sp = 0; headDown = 0;
          this.updateFall(dt);
          break;
        }
      }
      if (this.kind === 'horse') {
        const r = this.updateBeam(dt);
        if (r) { headDown = 0; look = r.look; if (r.turning && sp < 0.3) { gait = 1; sp = 0.3; } }
        this.q.glow(this.charge >= 0 ? smoothstep(0, BEAM_CHARGE, this.charge) : Math.max(0, this.fx.flash));
      }
      this.speed = sp;
      this.q.animate(dt, sp, gait, headDown, look);
      if (this.state === 'hit') {
        this.q.body.rotation.x = -0.3 * Math.sin(Math.min(this.t * 5, Math.PI)); // 射られた瞬間に跳ねる
        this.placeFall();
        if (this.kind === 'horse') {
          // 白馬は光をまといながら落ち、水の中で光の粒になって消える
          this.q.glow(1);
          if (this.F.splashed) emitFrom(this, dt * 180);
        }
      } else this.place();
      // 暗いほど鹿を照らす (日中 0.3 → 夜 1.0)
      this.q.setLit(0.3 + 0.7 * darkness);
      this.q.setOpacity(Math.max(0.01, Math.round(this.alpha * 20) / 20));
      this.q.root.visible = this.alpha > 0.02;
      this.q.root.updateMatrixWorld(true);
      this.q.hitSpheres(this.spheres);
    }
    /** 白馬の光線: 溜め (舟を追う→最後は固定) → 放つ */
    updateBeam(dt) {
      const F = this.fx;
      F.flash = Math.max(0, F.flash - dt * 2.5);
      F.beamT = Math.max(0, F.beamT - dt);
      const can = mode === 'play' && (this.state === 'enter' || this.state === 'graze' || this.state === 'leave' || this.state === 'alert') && this.alpha > 0.9 && this.dist() < 175;
      if (this.charge < 0) {
        F.tele.visible = false;
        if (!can) return null;
        this.beamCd -= dt;
        if (this.beamCd > 0) return null;
        this.charge = 0;
        sfx.charge(this.dist());
        flash(t('msg.charging'), 'warn');
        return null;
      }
      if (!can && this.state !== 'alert') { this.charge = -1; F.tele.visible = false; return null; }
      this.charge += dt;
      const hs = this.spheres.find((q) => q.part === 'head'); const head = hs ? hs.c : this.q.root.position;
      F.origin.copy(head);
      // 舟を追い、放つ直前の 0.8 秒は狙いを固定
      if (this.charge < BEAM_CHARGE - BEAM_LOCK) this.aim.set(player.pos.x, 0.9, player.pos.z);
      const locked = this.charge >= BEAM_CHARGE - BEAM_LOCK;
      placeBeam(F.tele, F.origin, this.aim, 30);
      F.tele.visible = true;
      F.tele.material.opacity = locked ? 0.75 : 0.18 + 0.2 * Math.abs(Math.sin(this.charge * 12));
      F.tele.scale.x = F.tele.scale.z = locked ? 1.6 : 1;
      const want = Math.atan2(this.aim.x - this.x, -(-this.aim.z - this.y));
      let dh = want - this.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      // 溜めの間に体ごと舟へ向き直る (足踏みしながら回る)。正面を向くまでは撃たない
      this.heading += clamp(dh, -dt * 2.2, dt * 2.2);
      const turning = Math.abs(dh) > 0.12;
      if (turning && this.charge >= BEAM_CHARGE) this.charge = BEAM_CHARGE - 0.01;
      if (this.charge >= BEAM_CHARGE) {
        this.charge = -1;
        F.tele.visible = false;
        F.flash = 1;
        sfx.beam();
        this.beamCd = rand(3.8, 6) - Math.min(this.alertness, 1) * 1.5;
        // 光の玉を放つ。舟の横を通る瞬間に、そのときの舟の位置で当たり外れが決まる
        launchBolt(F.origin, this.aim);
      }
      return { look: clamp(dh, -0.4, 0.4), turning };
    }
    dispose() {
      if (this.fx) { scene.remove(this.fx.group); }
      scene.remove(this.q.root);
      this.q.root.traverse((o) => { if (o.isMesh && o.userData.ownMat) o.material.dispose(); });
    }
  }

  // ------------------------------------------------------------ 白馬の光線
  const BEAM_CHARGE = 2.0, BEAM_LOCK = 0.8, BEAM_SHOW = 0.6;
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
  beamGeo.translate(0, 0.5, 0);
  const UP = new V3(0, 1, 0);
  function makeBeamFx() {
    const group = new THREE.Group();
    const m = (color, op) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const tele = new THREE.Mesh(beamGeo, m(0x9ff5e0, 0.3));
    tele.userData.r = 0.03;
    const beam = new THREE.Mesh(beamGeo, m(0x7fffe0, 0.85));
    beam.userData.r = 0.45;
    const core = new THREE.Mesh(beamGeo, m(0xffffff, 1));
    core.userData.r = 0.1;
    for (const o of [tele, beam, core]) { o.visible = false; o.frustumCulled = false; o.renderOrder = 5; group.add(o); }
    scene.add(group);
    return { group, tele, beam, core, origin: new V3(), beamT: 0, flash: 0 };
  }
  // 光の玉: 白馬の頭から舟へ飛ぶ。尾を引き、当たれば舟ではじけ、外れれば横をかすめて水に落ちる
  const BOLT_V = 55;
  const bolts = [];
  const boltCoreMat = new THREE.MeshBasicMaterial({ color: 0xe8fffa, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const boltTailMat = new THREE.MeshBasicMaterial({ color: 0x7fffe0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const tailGeo = new THREE.ConeGeometry(1, 1, 12, 1, true);
  tailGeo.translate(0, -0.5, 0); // 先端 = 原点、後ろへ広がる
  tailGeo.rotateX(Math.PI); // 尾は -y 側 → +y 側へ (後で向きを合わせる)
  function launchBolt(from, to) {
    const dir = new V3().subVectors(to, from).normalize();
    const g = new THREE.Group();
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xbffff0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.setScalar(2.2);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), boltCoreMat);
    const tail = new THREE.Mesh(tailGeo, boltTailMat);
    tail.scale.set(0.2, 5, 0.2);
    g.add(glow, core, tail);
    g.renderOrder = 6;
    scene.add(g);
    bolts.push({ g, glow, tail, p: from.clone(), v: dir.multiplyScalar(BOLT_V), t: 0, passed: false });
  }
  function updateBolts(dt) {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.t += dt;
      const P = _ac.set(player.pos.x, 0.8, player.pos.z);
      const before = _a.subVectors(P, b.p).dot(b.v);
      b.p.addScaledVector(b.v, dt);
      const after = _a.subVectors(P, b.p).dot(b.v);
      b.g.position.copy(b.p);
      b.tail.quaternion.setFromUnitVectors(UP, _ab.copy(b.v).normalize().negate());
      b.glow.scale.setScalar(1.6 + Math.sin(b.t * 40) * 0.25 + camera.position.distanceTo(b.p) * 0.02);
      let gone = false;
      // 舟の横を通った瞬間に判定
      if (!b.passed && before > 0 && after <= 0) {
        b.passed = true;
        const dir = _ab.copy(b.v).normalize();
        const miss = _a.subVectors(P, b.p).addScaledVector(dir, -_a.dot(dir)).length();
        if (miss < 1.3) {
          // 当たり: 舟で光がはじける
          const at = P.clone();
          for (let k = 0; k < 160; k++) emit(at, _a.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(rand(2, 9)), rand(0.5, 1.2), rand(0.15, 0.4), PCOLS[k % 2]);
          addRipple(at.x, at.z, 2.5);
          beamHit();
          gone = true;
        } else {
          // 外れ: すぐ横をかすめる
          sfx.beamPass();
          flash(miss < 4 ? t('msg.dodged', { m: miss.toFixed(1) }) : t('msg.dodgedShort'), 'gold');
        }
      }
      // 水面や地面に落ちた / 遠くへ飛び去った
      const gnd = Math.max(0, ground(b.p.x, -b.p.z));
      if (!gone && (b.p.y <= gnd || b.t > 4)) {
        if (b.t <= 4) {
          for (let k = 0; k < 70; k++) emit(b.p, _a.set((Math.random() - 0.5) * 2, rand(2, 6), (Math.random() - 0.5) * 2), rand(0.6, 1.3), rand(0.12, 0.3), PCOLS[1]);
          addRipple(b.p.x, b.p.z, 2.2);
          sfx.splash(b.p.distanceTo(camera.position));
        }
        gone = true;
      }
      if (gone) {
        scene.remove(b.g); b.glow.material.dispose(); b.g.children[1].geometry.dispose();
        bolts.splice(i, 1);
      }
    }
  }
  function placeBeam(mesh, from, to, extra) {
    const dir = _ab.subVectors(to, from);
    const len = dir.length() + extra;
    dir.normalize();
    mesh.position.copy(from);
    mesh.quaternion.setFromUnitVectors(UP, dir);
    const r = mesh.userData.r;
    mesh.scale.set(r, len, r);
  }
  let shake = 0;
  // 白馬の光に打たれたら、天狗は舟から池へ転げ落ちてゲームオーバー
  let ko = null;
  function beamHit() {
    if (ko) return;
    ko = { t: 0, splashed: false };
    drawing = null;
    shake = 1;
    sfx.beamHit();
    ui.flashFx.className = '';
    void ui.flashFx.offsetWidth;
    ui.flashFx.className = 'on';
    flash(t('msg.struck'), 'warn');
    player.vel.multiplyScalar(0.3);
  }
  /** 天狗が舟べりを支点に左へ倒れ、池へ落ちる */
  const _koM = new THREE.Matrix4(), _koR = new THREE.Matrix4(), _koT = new THREE.Matrix4();
  function updateKO(dt) {
    if (ko.offer) return; // 「舟に戻る?」を待っている
    ko.t += dt;
    const kt = ko.t;
    const f = _ab.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    const left = _ac.set(-Math.cos(player.yaw), 0, Math.sin(player.yaw));
    const P = _a.copy(eyeW).addScaledVector(left, 0.42); P.y = 0.38; // 舟べり
    const ang = 1.95 * Math.pow(smoothstep(0.15, 1.0, kt), 1.4);
    const dy = -Math.min(2.6, Math.pow(Math.max(0, kt - 0.8), 2) * 5);
    _koM.makeTranslation(P.x, P.y + dy, P.z)
      .multiply(_koR.makeRotationAxis(f, ang))
      .multiply(_koT.makeTranslation(-P.x, -P.y, -P.z));
    archer.root.matrixAutoUpdate = false;
    archer.root.matrix.copy(_koM);
    archer.root.matrixWorldNeedsUpdate = true;
    if (!ko.splashed && kt > 0.95) {
      ko.splashed = true;
      const W = _b.copy(eyeW).addScaledVector(left, 1.3); W.y = 0.05;
      for (let k = 0; k < 320; k++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.8;
        emit(_ac.copy(W).add(_a.set(Math.cos(a) * r, 0, Math.sin(a) * r)), _ab.set(Math.cos(a) * rand(0.5, 2.5), rand(2.5, 7), Math.sin(a) * rand(0.5, 2.5)), rand(0.6, 1.4), rand(0.1, 0.3), k % 5 ? PCOLS[0] : PCOLS[1]);
      }
      addRipple(W.x, W.z, 2.5);
      setTimeout(() => addRipple(W.x, W.z, 1.8), 450);
      sfx.plunge(3, 1.2);
      flash(t('msg.fell'), 'warn');
      shake = 0.6;
    }
    if (kt > 3.4) { if (canRevive()) offerRevive(); else endRound(); }
  }

  // ---- 広告を見て舟に戻る (アプリのみ・1 ゲーム 1 回)。落ちる様子を見届けてから案内し、数秒で自動的に閉じる
  let revives = 0, reviveTimer = 0;
  const canRevive = () => Ads.rewardAvailable && revives < MAX_REVIVES && timeLeft > 5;
  function offerRevive() {
    ko.offer = true;
    ui.revive.classList.add('on');
    ui.reviveBar.style.transition = 'none';
    ui.reviveBar.style.width = '100%';
    void ui.reviveBar.offsetWidth;
    ui.reviveBar.style.transition = 'width 6s linear';
    ui.reviveBar.style.width = '0%';
    clearTimeout(reviveTimer);
    reviveTimer = setTimeout(() => declineRevive(), 6000);
  }
  function closeRevive() { clearTimeout(reviveTimer); ui.revive.classList.remove('on'); }
  function declineRevive() { if (!ko || !ko.offer) return; closeRevive(); endRound(); }
  async function acceptRevive() {
    if (!ko || !ko.offer) return;
    closeRevive();
    const r = await Ads.showRewarded();
    if (r !== 'rewarded' || !ko) { if (ko) endRound(); return; }
    revives++;
    ko = null;
    archer.root.matrixAutoUpdate = true; archer.root.matrix.identity();
    for (const b of bolts) scene.remove(b.g);
    bolts.length = 0;
    for (const a of animals) if (a.kind === 'horse') { a.charge = -1; a.beamCd = Math.max(a.beamCd, 6); if (a.fx) a.fx.tele.visible = false; }
    player.vel.set(0, 0, 0);
    setMode('play');
    flash(t('msg.revived'));
  }

  function spawn(kind, spotOverride, typeOverride) {
    const px = player.pos.x, py = -player.pos.z;
    // 池は本体が約 100m 四方。岸に降りてくる地点は「対岸」と言える距離に
    const minD = kind === 'horse' ? 35 : 22;
    // 山から降りてくるか、道を降りてくるか
    const type = typeOverride || (Math.random() < (kind === 'horse' ? 0.3 : 0.38) ? 'road' : 'mountain');
    let pool;
    if (spotOverride) pool = [spotOverride];
    else {
      const pick = (maxD) => shoreSpots.filter((s) => {
        const dd = Math.hypot(s.x - px, s.y - py);
        return dd > minD && dd < maxD && (type !== 'road' || s.roadD < 40) &&
          !animals.some((a) => a.state !== 'gone' && Math.hypot(a.spot.x - s.x, a.spot.y - s.y) < 12);
      });
      pool = pick(kind === 'horse' ? 65 : 90);
      if (!pool.length) pool = pick(140); // 舟が端にいて近場に場所がないとき
    }
    if (!pool.length) return null;
    if (!pool.length && type === 'road') return spawn(kind, undefined, 'mountain');
    const a = new Animal(kind, pool[Math.floor(Math.random() * pool.length)], type);
    animals.push(a);
    if (kind === 'horse') {
      flash(t('msg.horse'), 'gold');
      sfx.chime();
    }
    return a;
  }

  // ------------------------------------------------------------ 矢
  const flying = [];
  const stuck = [];
  const ripples = [];
  const rippleGeo = new THREE.RingGeometry(0.85, 1, 40);
  rippleGeo.rotateX(-Math.PI / 2);
  const windVec = new V3();

  // SHOT: 押した瞬間に照準の○が指す点を狙いと決め、弓を引き絞ってから (DRAW_T 秒後) 放つ
  let drawing = null;
  function fire() {
    if (mode !== 'play' || drawing || ko) return;
    if (reload > 0) { sfx.empty(); return; }
    rangeFind();
    const target = eyeW.clone().addScaledVector(aimF, isFinite(ray.d) && ray.d > 0 ? Math.min(ray.d, 250) : 150);
    drawing = { t: 0, target };
    sfx.draw();
  }
  function release(target) {
    shots++;
    reload = RELOAD_T;
    const obj = makeArrow();
    // 射手が見えていれば弓の矢摺から。一人称 (目線・遠見) なら目の 2m 前・少し下から:
    // 近すぎると矢と尾がカメラの横から画面を横切って見える (矢の本体は p から 0.85m 後ろまである)
    const p = archer.root.visible ? archer.restWorld() : eyeW.clone().addScaledVector(aimF, 2.0).add(new V3(0, -0.14, 0));
    // 押したときに○に重ねた所 (獲物・岸・水面。空なら 150m 先) に届くよう、落下と風を見込んで放つ角度を自動で決める
    const dir = ballistic(p, target);
    obj.position.copy(p).addScaledVector(dir, -0.85);
    obj.lookAt(_a.copy(obj.position).sub(dir));
    scene.add(obj);
    const A = { obj, p, v: dir.multiplyScalar(ARROW_V), t: 0, from: eyeW.clone() };
    flying.push(A);
    trails.push(makeTrail(A));
    sfx.release();
    viewBow.set(0, false, 0, true);
    archer.update(eyeW, player.yaw, player.pitch, 0, false, 0, true);
    drawAmt = 0;
  }

  const _a = new V3(), _b = new V3(), _ab = new V3(), _ac = new V3();
  /** p から target に初速 ARROW_V で届く向き (低い弾道)。風で流される分は狙いを風上へずらして打ち消す */
  function ballistic(p, target) {
    windVec.set(Math.cos(scenery.windDir), 0, Math.sin(scenery.windDir)).multiplyScalar(scenery.wind * 5.5);
    const T = target.clone();
    let dir = new V3();
    for (let it = 0; it < 3; it++) {
      const dx = T.x - p.x, dz = T.z - p.z, d = Math.max(0.01, Math.hypot(dx, dz)), h = T.y - p.y;
      const v2 = ARROW_V * ARROW_V;
      const disc = v2 * v2 - G * (G * d * d + 2 * h * v2);
      const th = disc >= 0 ? Math.atan((v2 - Math.sqrt(disc)) / (G * d)) : Math.PI / 4;
      dir.set((dx / d) * Math.cos(th), Math.sin(th), (dz / d) * Math.cos(th));
      // 飛ぶ時間から風の流れを見積もり、その分だけ逆へ狙う
      const tFly = d / (ARROW_V * Math.cos(th));
      T.copy(target).addScaledVector(windVec, -0.5 * tFly * tFly);
    }
    return dir;
  }
  function segSphere(a, b, c, r) {
    _ab.subVectors(b, a);
    const l2 = _ab.lengthSq();
    const t = clamp(_ac.subVectors(c, a).dot(_ab) / l2, 0, 1);
    return _a.copy(a).addScaledVector(_ab, t).distanceToSquared(c) <= r * r ? t : -1;
  }

  function impact(p, level) {
    for (const a of animals) {
      const d = Math.hypot(a.x - p.x, a.y + p.z);
      const R = a.kind === 'horse' ? 30 : 16;
      if (d < R) a.alarm(level * (1 - d / R) * 1.6, [p.x, -p.z]);
    }
  }

  function updateArrows(dt) {
    windVec.set(Math.cos(scenery.windDir), 0, Math.sin(scenery.windDir)).multiplyScalar(scenery.wind * 5.5);
    for (let i = flying.length - 1; i >= 0; i--) {
      const A = flying[i];
      const n = 3, h = dt / n;
      let done = false;
      for (let s = 0; s < n && !done; s++) {
        _b.copy(A.p);
        A.v.y -= G * h;
        A.v.addScaledVector(windVec, h);
        A.p.addScaledVector(A.v, h);
        A.t += h;
        // 動物
        for (const an of animals) {
          if (an.state === 'hit' || an.state === 'gone' || an.alpha < 0.3) continue;
          if (an.q.root.position.distanceToSquared(A.p) > 36) continue;
          let hitPart = null, bt = 2;
          for (const sp of an.spheres) {
            const t = segSphere(_b, A.p, sp.c, sp.r);
            if (t >= 0 && t < bt) { bt = t; hitPart = sp.part; }
          }
          if (hitPart) {
            const at = _b.clone().lerp(A.p, bt);
            onHit(an, hitPart, at, A);
            done = true;
            break;
          }
        }
        if (done) break;
        // 地面・水面
        const yN = -A.p.z;
        const g = ground(A.p.x, yN);
        if (A.p.y <= 0 && sdf(A.p.x, yN) > -0.5 && g < 0) {
          addRipple(A.p.x, A.p.z, 1.2);
          sfx.splash(A.p.distanceTo(camera.position));
          impact(A.p, 0.55);
          scene.remove(A.obj);
          done = true;
        } else if (A.p.y <= g) {
          A.p.y = g + 0.02;
          const vn = A.v.clone().normalize();
          A.obj.position.copy(A.p).addScaledVector(vn, -0.55);
          A.obj.lookAt(_a.copy(A.obj.position).sub(vn));
          stuck.push({ obj: A.obj, t: 0 });
          sfx.thud(A.p.distanceTo(camera.position));
          impact(A.p, 0.7);
          done = true;
        } else if (A.t > 7) {
          scene.remove(A.obj);
          done = true;
        }
      }
      if (done) { flying.splice(i, 1); continue; }
      _ab.copy(A.v).normalize();
      A.obj.position.copy(A.p).addScaledVector(_ab, -0.85);
      A.obj.lookAt(_a.copy(A.obj.position).sub(A.v));
    }
    for (let i = stuck.length - 1; i >= 0; i--) {
      if ((stuck[i].t += dt) > 12) { scene.remove(stuck[i].obj); stuck.splice(i, 1); }
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.t += dt;
      const k = r.t / 2.2;
      r.m.scale.setScalar(0.2 + k * 4 * r.s);
      r.m.material.opacity = 0.45 * (1 - k);
      if (k >= 1) { scene.remove(r.m); r.m.material.dispose(); ripples.splice(i, 1); }
    }
  }

  function addRipple(x, z, s) {
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({ color: 0xdfe8ea, transparent: true, opacity: 0.4, depthWrite: false }));
      m.position.set(x, 0.03, z);
      scene.add(m);
      ripples.push({ m, t: -k * 0.35, s });
    }
  }

  function onHit(an, part, at, A) {
    hits++;
    const dist = A.from.distanceTo(at);
    longest = Math.max(longest, dist);
    const base = an.K.score;
    const vital = part === 'head';
    const bonus = Math.round(dist * (an.kind === 'horse' ? 4 : 1.2));
    const pts = Math.round(base * (vital ? 1.5 : 1)) + bonus;
    score += pts;
    tally[an.kind]++;
    // 矢を動物に刺す
    const vn = A.v.clone().normalize();
    A.obj.position.copy(at).addScaledVector(vn, -0.7);
    A.obj.lookAt(_a.copy(A.obj.position).sub(vn));
    an.q.root.updateMatrixWorld(true);
    an.q.root.worldToLocal(A.obj.position);
    A.obj.quaternion.premultiply(an.q.root.quaternion.clone().invert());
    an.q.root.add(A.obj);
    an.state = 'hit';
    an.wasHit = true;
    an.t = 0;
    if (an.fx) { an.charge = -1; an.fx.tele.visible = false; }
    an.target = an.escape();
    an.startFall();
    if (an.kind !== 'horse') spawnT = Math.min(spawnT, rand(0.5, 1.5)); // 仕留めたらすぐ次の鹿が降りてくる
    sfx.hit(dist);
    popup(an.q.root.position.clone().add(new V3(0, 2, 0)),
      `${NAMES[an.kind]} ${vital ? t('msg.vital') + ' ' : ''}+${pts}`, an.kind === 'horse' ? 'gold' : '');
    if (an.kind === 'horse') horseFinale(an, pts, dist);
    else if (dist > 90) flash(t('msg.longShot', { m: Math.round(dist) }));
    // 周りの鹿は逃げる
    for (const o of animals) if (o !== an && Math.hypot(o.x - an.x, o.y - an.y) < 45) o.flee();
  }

  // ------------------------------------------------------------ 矢の尾 (彗星のような光の帯)
  const TRAIL_N = 40;
  const trails = [];
  // 矢の通り道: 矢と同じくらいの細い白い筋 (光らせない)。遠くでも 1px ほどは見えるよう、距離で少し太らせる
  const trailMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  function makeTrail(A) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2 * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2 * 4), 4));
    const idx = [];
    for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, trailMat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    scene.add(mesh);
    return { A, pts: [], mesh, fade: 1 };
  }
  function disposeTrail(tr) {
    scene.remove(tr.mesh);
    tr.mesh.geometry.dispose();
  }
  const _side = new V3(), _tan = new V3(), _toCam = new V3();
  function updateTrails(dt) {
    for (let k = trails.length - 1; k >= 0; k--) {
      const tr = trails[k];
      const alive = flying.includes(tr.A);
      if (alive) {
        tr.pts.unshift(tr.A.p.clone());
        if (tr.pts.length > TRAIL_N) tr.pts.pop();
      } else {
        // 止まったら尾は手早く縮んで消える
        tr.fade -= dt * 3;
        for (let j = 0; j < 3 && tr.pts.length > 2; j++) tr.pts.pop();
      }
      if (tr.fade <= 0 || (!alive && tr.pts.length < 2)) { disposeTrail(tr); trails.splice(k, 1); continue; }
      if (tr.pts.length < 2) continue;
      const P = tr.mesh.geometry.attributes.position.array, C = tr.mesh.geometry.attributes.color.array;
      const n = tr.pts.length;
      for (let i = 0; i < n; i++) {
        const p = tr.pts[i];
        _tan.subVectors(tr.pts[Math.max(0, i - 1)], tr.pts[Math.min(n - 1, i + 1)]).normalize();
        _toCam.subVectors(camera.position, p).normalize();
        _side.crossVectors(_tan, _toCam);
        if (_side.lengthSq() < 1e-4) _side.crossVectors(_tan, UP);
        _side.normalize();
        const u = i / (TRAIL_N - 1); // 0 = 先頭 (矢)
        const dCam = camera.position.distanceTo(p);
        const w = Math.max(0.007, dCam * 0.0009) * (1 - u * 0.5);
        P.set([p.x + _side.x * w, p.y + _side.y * w, p.z + _side.z * w, p.x - _side.x * w, p.y - _side.y * w, p.z - _side.z * w], i * 6);
        const a = 0.55 * Math.pow(1 - u, 1.6) * Math.max(0, tr.fade) * smoothstep(1.5, 5, dCam);
        C.set([0.93, 0.95, 0.96, a, 0.93, 0.95, 0.96, a], i * 8);
      }
      tr.mesh.geometry.setDrawRange(0, (n - 1) * 6);
      tr.mesh.geometry.attributes.position.needsUpdate = true;
      tr.mesh.geometry.attributes.color.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------ 演出
  // 光の粒 (加算合成のポイント。粒ごとに大きさ・色・透明度)
  const MAXP = 1600;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3), pA = new Float32Array(MAXP), pS = new Float32Array(MAXP);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pA, 1));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pS, 1));
  const pMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    uniforms: { scale: { value: 600 } },
    vertexShader: `attribute float aAlpha; attribute float aSize; varying float vA; varying vec3 vC; uniform float scale;
      void main(){ vA = aAlpha; vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0);
        gl_PointSize = aSize * scale / max(-mv.z, 0.1); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; varying vec3 vC;
      void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d);
        float a = smoothstep(0.5, 0.0, r); a = a * a + smoothstep(0.12, 0.0, r);
        gl_FragColor = vec4(vC * a * vA, 1.0); }`,
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  scene.add(points);
  const parts = [];
  for (let i = 0; i < MAXP; i++) parts.push({ life: 0, max: 1, p: new V3(), v: new V3(), c: new THREE.Color(), s: 1 });
  let pNext = 0;
  const PCOLS = [new THREE.Color(1, 1, 1), new THREE.Color(0.7, 1, 0.92), new THREE.Color(1, 0.86, 0.5)];
  function emit(p, v, life, size, col) {
    const q = parts[pNext];
    pNext = (pNext + 1) % MAXP;
    q.p.copy(p); q.v.copy(v); q.life = q.max = life; q.s = size; q.c.copy(col);
  }
  let emitAcc = 0;
  function emitFrom(an, n) {
    emitAcc += n;
    while (emitAcc >= 1) {
      emitAcc--;
      const sp = an.spheres[Math.floor(Math.random() * an.spheres.length)];
      const p = _ac.copy(sp.c).add(_a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(sp.r * 2.2));
      emit(p, _ab.set((Math.random() - 0.5) * 0.8, 1.2 + Math.random() * 2.5, (Math.random() - 0.5) * 0.8), rand(1.5, 3.2), rand(0.3, 0.7), PCOLS[Math.floor(Math.random() * 3)]);
    }
  }
  // 光の柱と輪
  const pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
  pillarGeo.translate(0, 0.5, 0);
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(220,255,245,0.6)'); gr.addColorStop(1, 'rgba(160,255,230,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const fxs = [];
  const addMat = (color, op) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  let slowT = 0;

  function horseFinale(an, pts, dist) {
    const c = an.q.root.position.clone();
    const g = Math.max(ground(an.x, an.y), 0);
    slowT = 1.6;
    clearTimeout(msgTimer);
    ui.msg.className = '';
    shake = 0.5;
    // 光の柱
    const pillar = new THREE.Mesh(pillarGeo, addMat(0xbffff0, 0));
    pillar.position.set(c.x, g - 1, c.z);
    pillar.frustumCulled = false;
    scene.add(pillar);
    fxs.push({ m: pillar, t: 0, kind: 'pillar' });
    // 閃光 (スプライト)
    const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    fl.position.copy(c).add(new V3(0, 1.5, 0));
    scene.add(fl);
    fxs.push({ m: fl, t: 0, kind: 'flare' });
    // 衝撃の輪 (地面・水面を走る)
    for (let k = 0; k < 3; k++) {
      const ring = new THREE.Mesh(rippleGeo, addMat(k === 1 ? 0xffe6a0 : 0xc8fff0, 0.9));
      ring.position.set(c.x, g + 0.15, c.z);
      scene.add(ring);
      fxs.push({ m: ring, t: -k * 0.25, kind: 'ring' });
    }
    // 光の粒の爆発
    for (let i = 0; i < 420; i++) {
      const dir = _ab.set(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5).normalize();
      emit(_ac.copy(c).add(_a.set(0, 1.4, 0)), dir.multiplyScalar(rand(2, 11)), rand(1.6, 3.6), rand(0.35, 1.0), PCOLS[i % 3]);
    }
    addRipple(c.x, c.z, 4);
    // 画面: 金色の閃光と大きな見出し
    ui.flashFx.className = 'gold';
    void ui.flashFx.offsetWidth;
    ui.flashFx.className = 'gold on';
    ui.banner.innerHTML = `<div class="b1">${t('msg.horseDown')}</div><div class="b2">+${pts.toLocaleString()}</div><div class="b3">${Math.round(dist)} m</div>`;
    ui.banner.className = '';
    void ui.banner.offsetWidth;
    ui.banner.className = 'on';
    sfx.fanfare();
    music.triumph();
  }

  function updateFx(dt) {
    // 粒
    let n = 0;
    for (const q of parts) {
      if (q.life <= 0) continue;
      q.life -= dt;
      q.v.y -= 1.2 * dt;
      q.v.multiplyScalar(1 - dt * 0.9);
      q.v.y += 1.6 * dt; // ふわりと昇る
      q.p.addScaledVector(q.v, dt);
      const k = Math.max(0, q.life / q.max);
      pPos[n * 3] = q.p.x; pPos[n * 3 + 1] = q.p.y; pPos[n * 3 + 2] = q.p.z;
      pCol[n * 3] = q.c.r; pCol[n * 3 + 1] = q.c.g; pCol[n * 3 + 2] = q.c.b;
      pA[n] = Math.min(1, k * 2.5) * (0.75 + 0.25 * Math.sin(clock * 20 + n));
      pS[n] = q.s * (0.6 + 0.4 * k);
      n++;
    }
    pGeo.setDrawRange(0, n);
    for (const k of ['position', 'color', 'aAlpha', 'aSize']) pGeo.attributes[k].needsUpdate = true;
    pMat.uniforms.scale.value = innerHeight * 0.5 / Math.tan((camera.fov * DEG) / 2);
    // 柱・閃光・輪
    for (let i = fxs.length - 1; i >= 0; i--) {
      const f = fxs[i];
      f.t += dt;
      let done = false;
      if (f.kind === 'pillar') {
        const r = 0.6 + smoothstep(0, 0.5, f.t) * 2.2 - smoothstep(1.2, 3.5, f.t) * 1.8;
        f.m.scale.set(r, 140 * smoothstep(0, 0.35, f.t), r);
        f.m.material.opacity = 0.55 * smoothstep(0, 0.15, f.t) * (1 - smoothstep(1.5, 3.8, f.t));
        done = f.t > 3.8;
      } else if (f.kind === 'flare') {
        const k = smoothstep(0, 0.08, f.t) * (1 - smoothstep(0.15, 1.4, f.t));
        f.m.scale.setScalar(6 + f.t * 30);
        f.m.material.opacity = k;
        done = f.t > 1.4;
      } else if (f.kind === 'ring') {
        if (f.t > 0) {
          f.m.scale.setScalar(1 + f.t * 28);
          f.m.material.opacity = 0.9 * (1 - smoothstep(0, 1.6, f.t));
        } else f.m.material.opacity = 0;
        done = f.t > 1.6;
      }
      if (done) { scene.remove(f.m); f.m.material.dispose(); fxs.splice(i, 1); }
    }
  }

  let msgTimer = 0;
  function flash(text, cls = '') {
    ui.msg.textContent = text;
    ui.msg.className = 'show ' + cls;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => (ui.msg.className = ''), 2200);
  }
  const pops = [];
  function popup(world, text, cls) {
    const el = document.createElement('div');
    el.className = 'pop ' + (cls || '');
    el.textContent = text;
    ui.pops.appendChild(el);
    pops.push({ el, world, t: 0 });
  }
  function updatePops(dt) {
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i];
      p.t += dt;
      const s = p.world.clone().add(new V3(0, p.t * 1.2, 0)).project(camera);
      p.el.style.transform = `translate(${(s.x + 1) / 2 * innerWidth}px, ${(1 - s.y) / 2 * innerHeight}px) translate(-50%, -50%)`;
      p.el.style.opacity = s.z < 1 ? String(1 - smoothstep(1.4, 2.2, p.t)) : '0';
      if (p.t > 2.2) { p.el.remove(); pops.splice(i, 1); }
    }
  }

  // ------------------------------------------------------------ 景色
  async function applyScenery(sc) {
    scenery = sc;
    const d = describe(sc);
    ui.scene.textContent = d.line;
    ui.sceneWind.textContent = d.wind;
    ui.poem.textContent = d.poem;
    music.setScenery(sc);
    await env.setScenery(sc);
  }

  // ------------------------------------------------------------ ラウンド
  function startPos() {
    for (let k = 0; k < 200; k++) {
      const x = rand(-40, 40), y = rand(-40, 40);
      if (sdf(x, y) > 18) return [x, y];
    }
    return [0, 0];
  }
  function clearRound() {
    for (const b of bolts) scene.remove(b.g);
    bolts.length = 0;
    for (const a of animals) a.dispose();
    animals.length = 0;
    for (const A of flying) scene.remove(A.obj);
    for (const tr of trails) disposeTrail(tr);
    trails.length = 0;
    for (const s of stuck) scene.remove(s.obj);
    flying.length = stuck.length = 0;
    shake = 0; slowT = 0;
    for (const q of parts) q.life = 0;
    for (const f of fxs) scene.remove(f.m);
    fxs.length = 0;
    for (const p of pops) p.el.remove();
    pops.length = 0;
  }
  function resetRound() {
    clearRound();
    elapsed = 0; timeLeft = ROUND_T; arrowsLeft = ARROWS; score = 0; shots = 0; hits = 0; reload = 0.4; longest = 0; drawing = null; ko = null; archer.root.matrixAutoUpdate = true; archer.root.matrix.identity();
    tally.stag = tally.doe = tally.horse = 0; revives = 0; closeRevive();
    spawnT = 2.5;
    horseAt = Math.random() < 0.85 ? rand(30, ROUND_T - 70) : -1;
    horseDone = false;
    const [x, y] = startPos();
    player.pos.set(x, 0, -y);
    player.vel.set(0, 0, 0);
    // 一番遠い岸の方を向いて始める
    player.yaw = Math.atan2(x, -y); // 池の中心へ向く
    player.heading = player.yaw;
    player.pitch = 3 * DEG;
  }

  function show(which) {
    ui.title.classList.toggle('on', which === 'title');
    ui.help.classList.toggle('on', which === 'help');
    ui.pause.classList.toggle('on', which === 'pause');
    ui.result.classList.toggle('on', which === 'result');
    ui.hud.classList.toggle('on', which === 'hud');
    ui.current = which;
    // バナー広告はタイトル・遊び方・一時停止・結果の画面だけ (アプリのみ)
    Ads.setBanner(which === 'title' || which === 'help' || which === 'pause' || which === 'result');
  }

  function setMode(m) {
    mode = m;
    document.body.classList.toggle('gameOn', m !== 'off');
    document.body.classList.toggle('playing', m === 'play');
    boat.visible = m !== 'off';
    env.setControls(m === 'off');
    if (m === 'play') requestAnimationFrame(fitRoundBtns);
    music.setScene(m === 'result' ? 'result' : m === 'play' || m === 'paused' ? 'play' : 'title');
    if (m === 'title') { show('title'); fitTitle(); ui.best.textContent = best ? t('title.best', { n: best.toLocaleString() }) : ''; }
    else if (m === 'play') show('hud');
    else if (m === 'paused') show('pause');
    else if (m === 'result') show('result');
    else show(null);
    if (m !== 'play') sfx.stopAmbient();
  }

  async function startRound(newScenery = false) {
    audioOn();
    if (newScenery) await applyScenery(randomScenery(Math.random, scenery));
    resetRound();
    setMode('play');
    requestLock();
    flash(describe(scenery).line);
  }

  function endRound() {
    const fell = !!ko;
    setMode('result');
    if (document.pointerLockElement) document.exitPointerLock();
    const acc = shots ? Math.round((hits / shots) * 100) : 0;
    const isBest = score > best;
    if (isBest) { best = score; try { localStorage.setItem('mishaka_best', String(best)); } catch (e) { /* noop */ } }
    closeRevive();
    lastResult = { score, fell, revives, acc, hits, shots, longest: Math.round(longest), isBest, stag: tally.stag, doe: tally.doe, horse: tally.horse };
    renderResult();
    if (isBest) sfx.chime();
  }
  function renderResult() {
    const R = lastResult;
    if (!R) return;
    ui.result.querySelector('.gs').textContent = t(R.fell ? 'result.over' : 'result.title');
    ui.rScore.textContent = R.score.toLocaleString();
    ui.rDetail.innerHTML =
      t('result.tally', { stag: R.stag, doe: R.doe, horse: R.horse }) + '<br>' +
      t('result.stats', { acc: R.acc, hits: R.hits, shots: R.shots, m: R.longest }) +
      (R.revives ? '<br>' + t('result.revives', { n: R.revives }) : '');
    ui.rBest.textContent = R.isBest ? t('result.newBest') : t('result.best', { n: best.toLocaleString() });
    ui.rScene.textContent = describe(scenery).line;
    setupShare();
  }

  // ------------------------------------------------------------ シェア
  let lastResult = null;
  const SHARE_URL = 'https://techgymjp.github.io/mishakaike/'; // Web 版 (GitHub Pages)
  const shareText = () => {
    const R = lastResult || { score: 0, stag: 0, doe: 0, horse: 0 };
    return t(R.fell ? 'share.textOver' : 'share.text', { score: R.score.toLocaleString(), stag: R.stag, doe: R.doe, horse: R.horse }) +
      (R.revives ? ' ' + t('share.revives', { n: R.revives }) : '') + ' #御射鹿池 #Mishaka #techgym';
  };
  function setupShare() {
    const text = shareText(), url = SHARE_URL;
    const e = encodeURIComponent;
    if (!$('gShareX')) return; // アプリでは OS の共有メニューだけ
    $('gShareX').href = `https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}`;
    $('gShareFb').href = `https://www.facebook.com/sharer/sharer.php?u=${e(url)}&quote=${e(text)}`;
    $('gShareLine').href = `https://social-plugins.line.me/lineit/share?url=${e(url)}&text=${e(text)}`;
  }
  async function copyLink() {
    const txt = `${shareText()} ${SHARE_URL}`;
    try { await navigator.clipboard.writeText(txt); }
    catch (err) {
      const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) { /* noop */ }
      ta.remove();
    }
    const b = $('gShareCopy');
    if (!b) return;
    b.textContent = t('result.copied');
    setTimeout(() => { b.textContent = t('result.copy'); }, 1600);
  }
  $('gShare').addEventListener('click', async () => {
    const data = { title: t('meta.title'), text: shareText(), url: SHARE_URL };
    // アプリでは Android の共有メニュー
    const nativeShare = plugin('Share');
    if (nativeShare) { try { await nativeShare.share({ ...data, dialogTitle: t('result.share') }); } catch (err) { /* キャンセル */ } return; }
    // スマホなどは OS の共有シートへ。使えなければリンクをコピー
    if (navigator.share) { try { await navigator.share(data); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
    copyLink();
  });
  if ($('gShareCopy')) $('gShareCopy').addEventListener('click', copyLink);

  // ------------------------------------------------------------ 言語
  const langSel = $('gLang');
  for (const [code, name] of LANGS) { const o = document.createElement('option'); o.value = code; o.textContent = name; langSel.appendChild(o); }
  langSel.value = lang();
  langSel.addEventListener('change', () => setLang(langSel.value));
  /** 題字が 1 行に収まるよう文字を小さくする (言語によって長さがちがう) */
  function fitTitle() {
    const el = ui.title.querySelector('.gt');
    if (!el || !ui.title.classList.contains('on')) return;
    el.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && fs > 18) { fs -= 2; el.style.fontSize = fs + 'px'; }
  }
  addEventListener('resize', fitTitle);
  // 丸いボタン (遠・視点) の文字が長い言語 (タミル語など) は、はみ出さないように小さくする
  function fitRoundBtns() {
    for (const el of [ui.zoomBtn, ui.viewBtn]) {
      if (!el) continue;
      el.style.removeProperty('font-size');
      if (!el.offsetWidth) continue;
      let fs = parseFloat(getComputedStyle(el).fontSize);
      const rg = document.createRange(); rg.selectNodeContents(el);
      while (rg.getBoundingClientRect().width > el.clientWidth * 0.84 && fs > 8) { fs -= 1; el.style.setProperty('font-size', fs + 'px', 'important'); }
    }
  }
  onLang(() => {
    langSel.value = lang();
    fitTitle();
    fitRoundBtns();
    const d = describe(scenery);
    ui.scene.textContent = d.line; ui.sceneWind.textContent = d.wind; ui.poem.textContent = d.poem;
    updateBgmBtn();
    if (mode === 'title') ui.best.textContent = best ? t('title.best', { n: best.toLocaleString() }) : '';
    if (lastResult) renderResult();
  });

  // ------------------------------------------------------------ 入力 (ナスカ準拠)
  let noLock = IS_TOUCH;
  function requestLock() {
    if (IS_TOUCH || noLock) return;
    try {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { noLock = true; });
    } catch (e) { noLock = true; }
  }
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== canvas && mode === 'play' && !noLock) setMode('paused');
  });
  document.addEventListener('pointerlockerror', () => { noLock = true; });

  let dragging = false, dragMoved = 0;
  canvas.addEventListener('mousedown', (e) => {
    if (mode !== 'play') return;
    audioOn();
    if (e.button === 2) { player.zoomHeld = true; return; }
    if (document.pointerLockElement === canvas) { if (e.button === 0) fire(); return; }
    dragging = true; dragMoved = 0;
    if (!noLock) requestLock();
  });
  canvas.addEventListener('contextmenu', (e) => { if (mode !== 'off') e.preventDefault(); });
  addEventListener('mouseup', (e) => {
    if (e.button === 2) player.zoomHeld = false;
    if (dragging && dragMoved < 6 && noLock && document.pointerLockElement !== canvas && e.button === 0) fire();
    dragging = false;
  });
  addEventListener('mousemove', (e) => {
    if (mode !== 'play') return;
    if (document.pointerLockElement === canvas || dragging) {
      const k = SENS * (1 - player.zoom * 0.6);
      player.yaw -= e.movementX * k;
      player.pitch = clamp(player.pitch - e.movementY * k, PITCH_MIN, PITCH_MAX);
      dragMoved += Math.abs(e.movementX) + Math.abs(e.movementY);
    }
  });
  canvas.addEventListener('wheel', (e) => {
    if (mode === 'play') player.pitch = clamp(player.pitch - Math.sign(e.deltaY) * 0.25 * DEG, PITCH_MIN, PITCH_MAX);
  }, { passive: true });
  addEventListener('keydown', (e) => {
    if (mode === 'off') return;
    keys[e.code] = true;
    if (mode === 'play') {
      if (e.code === 'Space') { e.preventDefault(); audioOn(); fire(); }
      if (e.code === 'KeyZ' || e.code === 'KeyE') player.zoomHeld = true;
      if (e.code.startsWith('Arrow')) e.preventDefault();
      if (e.code === 'KeyP') { setMode('paused'); if (document.pointerLockElement) document.exitPointerLock(); }
    }
    if (e.code === 'KeyV') toggleView();
    if (e.code === 'KeyM') flash(t(toggleMute() ? 'msg.mute' : 'msg.sound'));
    if (e.code === 'KeyB') { const o = music.toggle(); flash(t(o ? 'msg.bgmOn' : 'msg.bgmOff')); updateBgmBtn(); }
  });
  addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'KeyZ' || e.code === 'KeyE') player.zoomHeld = false;
  });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  // タッチ: ナスカ式ツインスティック
  //   左スティック: 上下=前進/後退, 左右=左右へ平行移動
  //   右スティック: 向き (照準) — 倒した量に応じて旋回・仰角を変える
  //   SHOT ボタン: 射る / 遠 ボタン: 遠見
  const R_STICK = 56;
  class Stick {
    constructor(base, knob) { this.base = base; this.knob = knob; this.x = 0; this.y = 0; this.mag = 0; this.id = null; this.ox = 0; this.oy = 0; }
    begin(t) {
      this.id = t.identifier;
      // 押した場所にスティックが来る (画面端ははみ出さない)
      this.ox = clamp(t.clientX, R_STICK + 8, innerWidth - R_STICK - 8);
      this.oy = clamp(t.clientY, R_STICK + 8, innerHeight - R_STICK - 8);
      this.base.style.left = `${this.ox}px`; this.base.style.top = `${this.oy}px`;
      this.base.style.right = this.base.style.bottom = 'auto';
      this.base.classList.add('on');
      this.move(t);
    }
    move(t) {
      let dx = (t.clientX - this.ox) / R_STICK, dy = (t.clientY - this.oy) / R_STICK;
      const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      this.x = dx; this.y = dy; this.mag = Math.min(1, m);
      this.knob.style.transform = `translate(${dx * R_STICK * 0.72}px,${dy * R_STICK * 0.72}px)`;
    }
    end() {
      this.id = null; this.x = this.y = this.mag = 0;
      this.knob.style.transform = '';
      this.base.classList.remove('on');
      this.base.style.left = this.base.style.top = this.base.style.right = this.base.style.bottom = '';
    }
  }
  const joy = new Stick(ui.joy, ui.knob);
  const aimStick = new Stick(ui.aimJoy, ui.aimKnob);
  const ctlTouchStart = (e) => {
    if (mode !== 'play') return;
    audioOn();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.45) { if (joy.id === null) joy.begin(t); }
      else if (aimStick.id === null) aimStick.begin(t);
    }
    e.preventDefault();
  };
  canvas.addEventListener('touchstart', ctlTouchStart, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    if (mode !== 'play') return;
    for (const t of e.changedTouches) {
      if (t.identifier === joy.id) joy.move(t);
      else if (t.identifier === aimStick.id) aimStick.move(t);
    }
    e.preventDefault();
  }, { passive: false });
  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joy.id) joy.end();
      if (t.identifier === aimStick.id) aimStick.end();
    }
  };
  canvas.addEventListener('touchend', endTouch);
  canvas.addEventListener('touchcancel', endTouch);
  ui.fireBtn.addEventListener('touchstart', (e) => {
    e.preventDefault(); audioOn(); fire();
    ui.fireBtn.classList.add('down'); setTimeout(() => ui.fireBtn.classList.remove('down'), 120);
  }, { passive: false });
  ui.fireBtn.addEventListener('click', () => fire());
  ui.viewBtn.addEventListener('touchstart', (e) => { e.preventDefault(); toggleView(); }, { passive: false });
  ui.viewBtn.addEventListener('click', () => toggleView());
  ui.zoomBtn.addEventListener('touchstart', (e) => { e.preventDefault(); player.zoomHeld = !player.zoomHeld; ui.zoomBtn.classList.toggle('on', player.zoomHeld); }, { passive: false });
  // 右スティックの効き: 小さく倒すと微調整, 大きく倒すと素早く振り向く
  function updateAimStick(dt) {
    if (aimStick.id === null) return;
    // 効きは控えめに (最大でも毎秒 約 57° / 上下 約 14°)。遠見中はさらに 1/4 まで落とす
    const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2.6);
    const k = 1 - player.zoom * 0.75;
    player.yaw -= curve(aimStick.x) * 1.0 * k * dt;
    player.pitch = clamp(player.pitch - curve(aimStick.y) * 0.25 * k * dt, PITCH_MIN, PITCH_MAX);
  }

  if (IS_TOUCH) document.body.classList.add('touch');
  addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });

  // ボタン
  const updateBgmBtn = () => { ui.bgm.textContent = t(music.on ? 'title.bgmOn' : 'title.bgmOff'); };
  updateBgmBtn();
  ui.bgm.onclick = () => { audioOn(); music.toggle(); updateBgmBtn(); };
  ui.root.addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') { audioOn(); sfx.click(); } });
  // 全画面広告 (アプリのみ): プレイ開始・タイトルへ戻る・再開・もう一度 のたびに出してから進む
  let adBusy = false;
  const afterAd = (fn) => async () => {
    if (!Ads.available) return fn(); // Web 版はそのまま (ポインタロックをクリック直後に取るため)
    if (adBusy) return;
    adBusy = true;
    Ads.setBanner(false);
    try { await Ads.showInterstitial(); } finally { adBusy = false; }
    fn();
  };
  const toTitle = () => { clearRound(); setMode('title'); };
  ui.start.onclick = afterAd(() => startRound(false));
  ui.helpBtn.onclick = () => show('help');
  ui.helpBack.onclick = afterAd(() => show('title'));
  ui.backToGame.onclick = () => setMode('title'); // @web-only 地形ビューアからゲームへ
  ui.resume.onclick = afterAd(() => { setMode('play'); requestLock(); });
  ui.quit.onclick = afterAd(toTitle);
  ui.again.onclick = afterAd(() => startRound(true));
  ui.toTitle.onclick = afterAd(toTitle);
  ui.reviveYes.onclick = acceptRevive;
  ui.reviveNo.onclick = declineRevive;

  // ---- アプリ (Android) の対応
  Ads.setAudio({
    suspend() { const au = getAudio(); if (au) au.ctx.suspend(); },
    resume() { const au = getAudio(); if (au && !document.hidden) au.ctx.resume(); },
  });
  // 別のアプリに切り替えたら一時停止し、音も止める
  document.addEventListener('visibilitychange', () => {
    const au = getAudio();
    if (document.hidden) {
      if (mode === 'play' && !ko) setMode('paused');
      if (au) au.ctx.suspend();
    } else if (au && !Ads.showing) au.ctx.resume();
  });
  // 戻るボタン: プレイ中は一時停止、遊び方はタイトルへ、一時停止は再開、タイトルと結果ではアプリを終了
  const App = plugin('App');
  if (App) {
    App.addListener('backButton', () => {
      if (Ads.showing || adBusy) return;
      if (mode === 'play') { if (ko && ko.offer) declineRevive(); else if (!ko) setMode('paused'); }
      else if (mode === 'paused') ui.resume.onclick();
      else if (mode === 'title' && ui.current === 'help') ui.helpBack.onclick();
      else App.exitApp();
    });
  }
  if (native) document.body.classList.add('native');
  // タイトル画面: バージョンと、同意が必要な地域では「広告の設定」
  if (ui.version) ui.version.textContent = window.APP_VERSION && window.APP_VERSION !== 'dev' ? window.APP_VERSION : '';
  Ads.initDone.then(() => { if (Ads.privacyOptionsRequired && ui.privacy) ui.privacy.hidden = false; });
  if (ui.privacy) ui.privacy.onclick = () => Ads.showPrivacyOptions();

  // ------------------------------------------------------------ 更新
  let drawAmt = 1, archerArrow = true, darkness = 0;
  const fwd = new V3(), right = new V3(), tgt = new V3();
  let sunT = 0, paddleT = 0;

  function updateBoat(dt) {
    const kTurn = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);
    const kPitch = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
    player.yaw += kTurn * 1.2 * dt;
    player.pitch = clamp(player.pitch + kPitch * 0.12 * dt, PITCH_MIN, PITCH_MAX);
    updateAimStick(dt);
    let mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
    let mz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - joy.y;
    if (ko) { mx = 0; mz = 0; }
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    const sprint = keys.ShiftLeft || keys.ShiftRight || joy.mag > 0.92;
    const vmax = sprint ? 4.2 : 2.3;
    fwd.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    tgt.set(0, 0, 0).addScaledVector(fwd, mz * vmax).addScaledVector(right, mx * vmax * 0.85);
    // 舟は惰性で滑る
    player.vel.lerp(tgt, Math.min(1, dt * (ml > 0 ? 1.3 : 0.45)));
    // 風に少し流される
    player.vel.x += Math.cos(scenery.windDir) * scenery.wind * 0.06 * dt;
    player.vel.z += Math.sin(scenery.windDir) * scenery.wind * 0.06 * dt;
    const nx = player.pos.x + player.vel.x * dt, nz = player.pos.z + player.vel.z * dt;
    const s = sdf(nx, -nz);
    const MARGIN = 3.2;
    if (s < MARGIN) {
      // 岸に当たったら押し戻して滑らせる
      const [gx, gy] = sdfGrad(nx, -nz);
      const gz = -gy;
      const vn = player.vel.x * gx + player.vel.z * gz;
      if (vn < 0) { player.vel.x -= vn * gx * 1.3; player.vel.z -= vn * gz * 1.3; }
      player.pos.x = nx + gx * (MARGIN - s);
      player.pos.z = nz + gz * (MARGIN - s);
    } else {
      player.pos.x = nx; player.pos.z = nz;
    }
    const sp = player.vel.length();
    if (sp > 0.3) {
      // 舳先を進行方向へ
      const want = Math.atan2(-player.vel.x, -player.vel.z);
      let dh = want - player.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      if (Math.abs(dh) > Math.PI / 2) dh = Math.atan2(Math.sin(dh + Math.PI), Math.cos(dh + Math.PI));
      player.heading += dh * Math.min(1, dt * 1.2);
      paddleT -= dt;
      if (ml > 0 && paddleT <= 0) { sfx.paddle(); paddleT = sprint ? 0.7 : 1.1; }
    }
    return sp;
  }

  function placeCamera(dt, sp) {
    const t = clock;
    const w = 0.4 + scenery.wind * 2.5;
    const bob = Math.sin(t * 1.4) * 0.025 * w + Math.sin(t * 2.3 + 1) * 0.012 * w;
    const roll = Math.sin(t * 1.1) * 0.012 * w + sp * 0.004 * Math.sin(t * 3);
    const pitchB = Math.sin(t * 0.9 + 2) * 0.008 * w;
    boat.position.set(player.pos.x, bob - 0.12, player.pos.z);
    boat.rotation.set(pitchB, player.heading, roll, 'YXZ');
    // 艫 (後部座席) に座っている
    const back = 0.9;
    const cx = player.pos.x + Math.sin(player.heading) * back;
    const cz = player.pos.z + Math.cos(player.heading) * back;
    eyeW.set(cx, EYE + bob, cz);
    const f = aimF.set(-Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), -Math.cos(player.yaw) * Math.cos(player.pitch));
    // 肩越し: 射手の斜め右後ろ上から、矢の線が aimD 先で照準の中心に来るように見る
    // 遠見のときと一人称のときは射手の目へ寄る
    const k = thirdPerson ? smoothstep(0.15, 0.85, player.zoom) : 1;
    const right = _ab.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    // 斜め後ろ (右後ろ 約 23°・少し引いて全身を入れる) から: 弓手・引き手・羽の形がよく見える
    // 横長の画面は右斜め後ろから。縦長の画面は幅が狭いので、真後ろ寄りに少し引いて天狗の全身を入れる
    const wide = clamp((camera.aspect - 0.55) / (1.3 - 0.55), 0, 1);
    camera.position.copy(eyeW).addScaledVector(f, -(5.2 - 1.8 * wide) * (1 - k)).addScaledVector(right, (0.1 + 1.35 * wide) * (1 - k));
    camera.position.y += (0.95 - 0.5 * wide) * (1 - k);
    camera.position.y = Math.max(camera.position.y, 0.45);
    camera.up.set(0, 1, 0);
    camera.lookAt(_ac.copy(eyeW).addScaledVector(f, aimD));
    if (ko) {
      // 落ちていく天狗を少し引いた後ろから見る
      const u = smoothstep(0, 0.8, ko.t);
      camera.position.copy(eyeW).addScaledVector(f, -2.8 - 2.5 * u).addScaledVector(right, 0.8 - 1.6 * u);
      camera.position.y = eyeW.y + 0.5 + 1.2 * u;
      const lf = _a.set(-Math.cos(player.yaw), 0, Math.sin(player.yaw));
      camera.lookAt(_ac.copy(eyeW).addScaledVector(lf, 0.9 * u).add(_b.set(0, -0.6 * u, 0)).addScaledVector(f, 2 * (1 - u)));
    }
    archer.root.visible = (k < 0.5 || !!ko) && mode !== 'off';
    viewBow.root.visible = !archer.root.visible;
    camera.rotateZ(roll * 0.6);
    if (shake > 0) {
      camera.rotateX((Math.random() - 0.5) * 0.03 * shake);
      camera.rotateY((Math.random() - 0.5) * 0.03 * shake);
      shake = Math.max(0, shake - dt * 1.5);
    }
    player.zoom += ((player.zoomHeld ? 1 : 0) - player.zoom) * Math.min(1, dt * 8);
    // 人の目に近い画角 (横長画面で縦 48°)。縦長画面は横が狭くなりすぎないよう広げる
    const base = camera.aspect >= 1 ? 48 : 62;
    const fov = base * (1 - player.zoom * 0.6);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  // 照準線上の距離 (地形・水面・動物)
  const ray = { d: 0, what: null };
  function rangeFind() {
    const o = eyeW, dir = aimF;
    ray.d = 0; ray.what = null;
    // 動物
    let bestT = Infinity;
    for (const a of animals) {
      if (a.state === 'gone' || a.alpha < 0.3) continue;
      for (const sp of a.spheres) {
        const oc = _ac.subVectors(sp.c, o);
        const t = oc.dot(dir);
        if (t < 0) continue;
        const r = sp.r * 1.4;
        if (oc.lengthSq() - t * t < r * r && t < bestT) { bestT = t; ray.what = a; }
      }
    }
    for (let t = 2; t < 400; t += t < 60 ? 1 : 2.5) {
      const x = o.x + dir.x * t, y = o.y + dir.y * t, z = o.z + dir.z * t;
      const g = Math.max(ground(x, -z), 0);
      if (y <= g) { if (t < bestT) { bestT = t; ray.what = null; } break; }
    }
    ray.d = bestT;
  }

  function update(dt) {
    // 白馬を射止めた瞬間はスローモーション
    if (slowT > 0) {
      slowT -= dt;
      dt *= 0.3 + 0.7 * smoothstep(0.4, 0, slowT);
    }
    clock += dt;
    if (mode === 'off') return;
    // 景色はゆっくり移ろう (日が動き、風が息をする)
    sunT += dt;
    if (mode === 'play') {
      scenery.hour = Math.min(scenery.hour + dt / 600, 17.6);
      if (sunT > 0.5) { sunT = 0; env.setTime(scenery.hour); }
    }
    { const L = env.light(); darkness = clamp(1 - (L.hemi - 0.25) / 0.75, 0, 1) * 0.6 + clamp(1 - L.sun / 2.6, 0, 1) * 0.4; }
    const gust = 1 + 0.35 * Math.sin(clock * 0.21) * Math.sin(clock * 0.53 + 1);
    env.setWind(scenery.wind * gust);

    let sp = 0;
    if (mode === 'play') {
      if (!ko) elapsed += dt; // 落ちている間は時間を止める
      timeLeft = Math.max(0, ROUND_T - elapsed);
      reload = Math.max(0, reload - dt);
      sp = updateBoat(dt);
      // 出現
      spawnT -= dt;
      const live = animals.filter((a) => a.state !== 'gone' && a.state !== 'flee' && a.state !== 'hit').length;
      // 仕留めるほど早く次が出る: 常に 2 頭以上、時間とともに最大 5 頭まで増える
      const maxLive = Math.min(2 + Math.floor(elapsed / 40), 5);
      if ((spawnT <= 0 && live < maxLive) || (live < 2 && spawnT < 4)) {
        const r = Math.random();
        const kind = r < 0.42 ? 'stag' : 'doe';
        const a = spawn(kind);
        // 雌鹿は群れで現れることも
        if (a && kind === 'doe' && Math.random() < 0.45) {
          const near = shoreSpots.filter((s) => s !== a.spot && Math.hypot(s.x - a.spot.x, s.y - a.spot.y) < 14 && (a.type !== 'road' || s.roadD < 40));
          if (near.length) spawn(Math.random() < 0.3 ? 'stag' : 'doe', near[Math.floor(Math.random() * near.length)], a.type);
        }
        spawnT = rand(4, 8);
      }
      if (!horseDone && horseAt > 0 && elapsed > horseAt) {
        horseDone = true;
        if (!spawn('horse')) { horseAt = elapsed + 5; horseDone = false; }
      }
      if (timeLeft <= 0) endRound();
    } else if (mode === 'title') {
      player.yaw += dt * 0.05;
      player.pitch += (2 * DEG - player.pitch) * dt;
    }
    for (const a of animals) a.update(dt);
    for (let i = animals.length - 1; i >= 0; i--) {
      const a = animals[i];
      if (a.state !== 'gone') continue;
      // 白馬を射止めたら、時間が残っていれば次の白馬が現れる。射止めずに去ったときも、また現れることがある
      if (a.kind === 'horse' && mode === 'play') {
        if (a.wasHit && elapsed < ROUND_T - 25) { horseAt = elapsed + rand(8, 15); horseDone = false; }
        else if (!a.wasHit && elapsed < ROUND_T - 45 && Math.random() < 0.6) { horseAt = elapsed + rand(12, 25); horseDone = false; }
      }
      a.dispose(); animals.splice(i, 1);
    }
    updateArrows(dt);
    updateFx(dt);
    updateBolts(dt);
    updateTrails(dt);
    updatePops(dt);
    placeCamera(dt, sp);
    // 弓: 矢を番えて引く
    if (mode === 'play') {
      const k = 1 - reload / RELOAD_T;
      const arrowOn = k > 0.25;
      if (reload > 0 && k > 0.25 && k - dt / RELOAD_T <= 0.25) sfx.nock();
      if (drawing) {
        drawing.t += dt;
        drawAmt = 0.3 + 0.7 * smoothstep(0, DRAW_T, drawing.t);
        if (drawing.t >= DRAW_T) { const tg = drawing.target; drawing = null; release(tg); }
      } else drawAmt = arrowOn ? 0.3 * smoothstep(0.25, 0.6, k) : 0; // 番えて軽く引いた構えで待つ
      viewBow.set(drawAmt, arrowOn && (drawAmt > 0.05 || !!drawing), dt);
      viewBow.root.position.set(0, Math.sin(clock * 1.6) * 0.004, 0);
      archerArrow = arrowOn && drawAmt > 0.05;
      // 照準線の交わる距離を、狙った先までの距離へなめらかに寄せる (近すぎると目盛りがずれるので 25m 以上)
      aimD += (clamp(ray.d > 0 && isFinite(ray.d) ? ray.d : 80, 25, 160) - aimD) * Math.min(1, dt * 3);
      sfx.ambient(scenery.wind * gust, scenery.season, scenery.hour, player.vel.length());
      const horseLive = animals.some((a) => a.kind === 'horse' && (a.state === 'graze' || a.state === 'enter' || a.state === 'leave' || a.state === 'alert'));
      music.setScene(horseLive ? 'horse' : 'play');
      rangeFind();
    }
    if (archer.root.visible) archer.update(eyeW, player.yaw, player.pitch, mode === 'play' && !ko ? drawAmt : 0.0, mode === 'play' && !ko ? archerArrow : true, dt);
    if (ko && mode === 'play') updateKO(dt);
    vmCam.fov = 60;
    vmCam.aspect = camera.aspect;
    vmCam.updateProjectionMatrix();
    drawHUD();
  }

  // ------------------------------------------------------------ HUD
  const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  function azimuth() { let a = (-player.yaw / DEG) % 360; if (a < 0) a += 360; return a; }

  function drawHUD() {
    const dpr = Math.min(devicePixelRatio, 2);
    const W = innerWidth, H = innerHeight;
    if (ui.canvas.width !== Math.round(W * dpr)) { ui.canvas.width = Math.round(W * dpr); ui.canvas.height = Math.round(H * dpr); }
    hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hctx.clearRect(0, 0, W, H);
    if (mode !== 'play') return;
    ui.score.textContent = score.toLocaleString();
    ui.time.textContent = fmt(timeLeft);
    ui.time.classList.toggle('low', timeLeft < 20);
    ui.arrows.textContent = `${tally.stag + tally.doe + tally.horse}`; // 仕留めた数
    ui.elev.textContent = `${player.pitch >= 0 ? '+' : ''}${(player.pitch / DEG).toFixed(1)}°`;
    const az = azimuth();
    ui.az.textContent = `${az.toFixed(0).padStart(3, '0')}° ${t('dir')[Math.round(az / 45) % 8]}`;
    ui.dist.textContent = ray.d < 400 ? `${Math.round(ray.d)} m${ray.what ? ' ' + NAMES[ray.what.kind] : ''}` : '— m';
    ui.dist.classList.toggle('on', !!ray.what);
    ui.reload.style.width = `${(1 - reload / RELOAD_T) * 100}%`;
    ui.reload.parentElement.classList.toggle('ready', reload <= 0 && !drawing);
    // 風: 画面上の向き
    const wx = Math.cos(scenery.windDir), wz = Math.sin(scenery.windDir);
    const lx = wx * Math.cos(player.yaw) - wz * Math.sin(player.yaw);
    const lz = wx * Math.sin(player.yaw) + wz * Math.cos(player.yaw);
    ui.windArrow.style.transform = `rotate(${Math.atan2(lx, -lz)}rad)`;
    ui.wind.textContent = scenery.wind < 0.07 ? t('wind.calm') : `${(scenery.wind * 6).toFixed(1)} m/s`;

    // 照準 (落下と風は放つときに自動で見込むので、○に獲物を重ねればよい)
    const cx = W / 2, cy = H / 2;
    const tanH = Math.tan((camera.fov * DEG) / 2);
    hctx.lineWidth = 1.5;
    hctx.strokeStyle = ray.what ? 'rgba(255,214,120,0.95)' : 'rgba(255,255,255,0.85)';
    hctx.beginPath(); hctx.arc(cx, cy, 9, 0, Math.PI * 2); hctx.stroke();
    hctx.beginPath();
    hctx.moveTo(cx - 20, cy); hctx.lineTo(cx - 12, cy);
    hctx.moveTo(cx + 12, cy); hctx.lineTo(cx + 20, cy);
    hctx.moveTo(cx, cy - 20); hctx.lineTo(cx, cy - 12);
    hctx.stroke();
    hctx.fillStyle = hctx.strokeStyle;
    hctx.fillRect(cx - 1, cy - 1, 2, 2);
    hctx.font = '11px system-ui, sans-serif';
    hctx.textBaseline = 'middle';
    // 引いている間: 押したときに狙った点に印。輪が締まりきると放つ
    if (drawing) {
      const q = drawing.target.clone().project(camera);
      if (q.z < 1) {
        const x = (q.x * 0.5 + 0.5) * W, y = (-q.y * 0.5 + 0.5) * H;
        const u = Math.min(1, drawing.t / DRAW_T);
        hctx.strokeStyle = 'rgba(255,120,90,0.95)';
        hctx.lineWidth = 2;
        hctx.beginPath(); hctx.arc(x, y, 6 + 22 * (1 - u), 0, Math.PI * 2); hctx.stroke();
        hctx.beginPath(); hctx.moveTo(x - 4, y); hctx.lineTo(x + 4, y); hctx.moveTo(x, y - 4); hctx.lineTo(x, y + 4); hctx.stroke();
        hctx.lineWidth = 1.5;
      }
    }
    // 画面外の獲物を示す印
    for (const a of animals) {
      if (a.state === 'gone' || a.state === 'hit' || a.alpha < 0.3) continue;
      const p = a.q.root.position.clone().add(new V3(0, 1.4, 0)).project(camera);
      let x = p.x, y = p.y;
      const behind = p.z > 1;
      if (behind) { x = -x; y = -y; }
      if (!behind && Math.abs(x) < 0.95 && Math.abs(y) < 0.9) continue;
      const ang = Math.atan2(y, x);
      const m = Math.max(Math.abs(Math.cos(ang)) / 0.92, Math.abs(Math.sin(ang)) / 0.82);
      const sx = (Math.cos(ang) / m + 1) / 2 * W, sy = (1 - Math.sin(ang) / m) / 2 * H;
      hctx.save();
      hctx.translate(sx, sy);
      hctx.rotate(-ang);
      hctx.fillStyle = a.kind === 'horse' ? 'rgba(255,215,110,0.95)' : 'rgba(255,255,255,0.7)';
      hctx.beginPath(); hctx.moveTo(10, 0); hctx.lineTo(-6, -7); hctx.lineTo(-6, 7); hctx.fill();
      hctx.restore();
    }
    drawRadar(W, H);
  }

  const pondPath = T.meta.pond;
  const roadPath = T.meta.road.filter((p) => Math.hypot(p[0], p[1]) < 400);
  function drawRadar(W, H) {
    const R = IS_TOUCH ? 48 : 62, range = 150;
    const rx = IS_TOUCH ? W - R - 14 : W - R - 20, ry = IS_TOUCH ? R + 70 : H - R - 20;
    hctx.save();
    hctx.fillStyle = 'rgba(10,18,16,0.5)';
    hctx.strokeStyle = 'rgba(255,255,255,0.25)';
    hctx.lineWidth = 1;
    hctx.beginPath(); hctx.arc(rx, ry, R, 0, Math.PI * 2); hctx.fill(); hctx.stroke();
    hctx.beginPath(); hctx.arc(rx, ry, R, 0, Math.PI * 2); hctx.clip();
    const c = Math.cos(player.yaw), s = Math.sin(player.yaw);
    const px = camera.position.x, pz = camera.position.z;
    const toR = (x, yN) => {
      const dx = x - px, dz = -yN - pz;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      return [rx + (lx / range) * R, ry + (lz / range) * R];
    };
    hctx.fillStyle = 'rgba(70,120,130,0.55)';
    hctx.beginPath();
    pondPath.forEach((p, i) => { const [x, y] = toR(p[0], p[1]); i ? hctx.lineTo(x, y) : hctx.moveTo(x, y); });
    hctx.closePath(); hctx.fill();
    hctx.strokeStyle = 'rgba(200,200,200,0.5)';
    hctx.lineWidth = 2;
    hctx.beginPath();
    roadPath.forEach((p, i) => { const [x, y] = toR(p[0], p[1]); i ? hctx.lineTo(x, y) : hctx.moveTo(x, y); });
    hctx.stroke();
    hctx.fillStyle = 'rgba(255,255,255,0.08)';
    hctx.beginPath(); hctx.moveTo(rx, ry); hctx.arc(rx, ry, R, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); hctx.closePath(); hctx.fill();
    for (const a of animals) {
      if (a.state === 'gone' || a.alpha < 0.2) continue;
      const [x, y] = toR(a.x, a.y);
      hctx.fillStyle = a.kind === 'horse' ? '#ffd76e' : a.state === 'flee' ? 'rgba(255,140,110,0.8)' : '#f3e6d0';
      hctx.beginPath(); hctx.arc(x, y, a.kind === 'horse' ? 3.6 : 2.6, 0, Math.PI * 2); hctx.fill();
    }
    hctx.restore();
    hctx.fillStyle = '#fff';
    hctx.beginPath(); hctx.moveTo(rx, ry - 5); hctx.lineTo(rx - 4, ry + 4); hctx.lineTo(rx + 4, ry + 4); hctx.fill();
    const nx = rx + s * (R - 9), ny = ry - c * (R - 9);
    hctx.font = 'bold 11px system-ui, sans-serif';
    hctx.textAlign = 'center';
    hctx.fillStyle = '#ff9a7a';
    hctx.fillText('N', nx, ny);
    hctx.textAlign = 'left';
  }

  function renderOverlay() {
    if (mode !== 'play' && mode !== 'paused') return;
    renderer.autoClear = false;
    renderer.clearDepth();
    vmHemi.intensity = env.light().hemi * 0.9;
    vmSun.intensity = env.light().sun * 0.5;
    vmSun.color.copy(env.light().sunColor);
    renderer.render(vmScene, vmCam);
    renderer.autoClear = true;
  }

  // ------------------------------------------------------------ 起動
  async function boot() {
    await applyScenery(scenery);
    const [x, y] = startPos();
    player.pos.set(x, 0, -y);
    player.yaw = Math.atan2(x, -y);
    player.heading = player.yaw;
    setMode('title');
  }

  // 検証用 (アプリには入れない) @web-only-start
  window.__game = {
    start: (sc) => { if (sc) scenery = Object.assign(randomScenery(), sc); resetRound(); setMode('play'); },
    scenery: async (sc) => applyScenery(Object.assign(randomScenery(), sc)),
    spawn: (kind, i, type) => spawn(kind, i != null ? shoreSpots[i % shoreSpots.length] : undefined, type),
    spots: () => ({ shore: shoreSpots.length, nearRoad: shoreSpots.filter((s) => s.roadD < 40).length, road: roadPts.length }),
    routes: () => animals.map((a) => ({ kind: a.kind, type: a.type, state: a.state, x: a.x, y: a.y, h: ground(a.x, a.y), route: a.route.map((w) => [w.x, w.y, w.phase, ground(w.x, w.y)]) })),
    pond: () => ({ pond: T.meta.pond, road: roadPts }),
    aim(yaw, pitch) { player.yaw = yaw; player.pitch = pitch; },
    aimAt(a, extraPitch = 0) {
      const dx = a.x - eyeW.x, dz = -a.y - eyeW.z;
      player.yaw = Math.atan2(-dx, -dz);
      const d = Math.hypot(dx, dz);
      const dh = a.spheres[0] ? a.spheres[0].c.y - eyeW.y : 0;
      player.pitch = Math.atan2(dh, d) + extraPitch;
    },
    fire: () => { reload = 0; fire(); if (drawing) { const tg = drawing.target; drawing = null; release(tg); } }, // テスト用: 引かずに即放つ
    press: () => { reload = 0; fire(); },
    get drawing() { return drawing; },
    get ko() { return ko; },
    step: (dt = 1 / 30, n = 1) => { for (let i = 0; i < n; i++) update(dt); },
    get animals() { return animals; },
    get flying() { return flying; },
    get trails() { return trails; },
    get bolts() { return bolts; },
    get stuck() { return stuck; },
    get player() { return player; },
    view: (third) => { thirdPerson = third; },
    get archer() { return archer; },
    get score() { return score; },
    setMode,
    endRound,
    offerRevive: () => { ko = ko || { t: 3.5, splashed: true }; offerRevive(); },
    acceptRevive,
    get revives() { return revives; },
  };
  // @web-only-end

  return { boot, update, renderOverlay, get mode() { return mode; }, setMode };
}
