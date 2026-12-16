import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// 御射鹿池の水面: 鏡のような映り込み + 浅瀬の透明感 + 微かなさざ波
const WaterShader = {
  name: 'MishakaWater',
  uniforms: THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      time: { value: 0 },
      wind: { value: 0.25 },
      depthMap: { value: null },
      depthRect: { value: new THREE.Vector4() }, // xmin, zmin, width, height
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color(1, 1, 1) },
      shallowColor: { value: new THREE.Color(0.10, 0.20, 0.15) },
      deepColor: { value: new THREE.Color(0.012, 0.035, 0.035) },
      frozen: { value: 0 },
    },
  ]),
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <fog_pars_vertex>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <logdepthbuf_vertex>
      #include <fog_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D depthMap;
    uniform vec4 depthRect;
    uniform float time;
    uniform float wind;
    uniform vec3 sunDir;
    uniform vec3 sunColor;
    uniform vec3 shallowColor;
    uniform vec3 deepColor;
    uniform float frozen;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <fog_pars_fragment>
    #include <logdepthbuf_pars_fragment>

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float waves(vec2 p) {
      float t = time;
      float h = 0.0;
      h += noise(p * 0.35 + vec2(t * 0.20, t * 0.05)) * 1.0;
      h += noise(p * 0.90 - vec2(t * 0.10, t * 0.33)) * 0.5;
      h += noise(p * 2.30 + vec2(t * 0.50, -t * 0.20)) * 0.25;
      h += noise(p * 5.10 + vec2(-t * 0.70, t * 0.60)) * 0.12;
      return h;
    }

    void main() {
      #include <logdepthbuf_fragment>
      vec2 p = vWorld.xz;
      // 風の当たる場所だけさざ波 (猫足のような風紋)
      float gust = smoothstep(0.45, 0.85, noise(p * 0.02 + vec2(time * 0.03, time * 0.01)));
      float amp = wind * (0.25 + 1.6 * gust);
      float e = 0.15;
      float h0 = waves(p);
      vec3 n = normalize(vec3(-(waves(p + vec2(e, 0.0)) - h0) / e * amp * 0.06, 1.0,
                              -(waves(p + vec2(0.0, e)) - h0) / e * amp * 0.06));

      vec3 V = normalize(cameraPosition - vWorld);
      float cosT = max(dot(V, n), 0.0);
      float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);

      vec2 d = vec2(depthRect.z > 0.0 ? (vWorld.x - depthRect.x) / depthRect.z : 0.5,
                    (vWorld.z - depthRect.y) / depthRect.w);
      float depth = texture2D(depthMap, d).r * 10.0;

      // 反射 (揺らぎで歪ませる)
      vec4 ruv = vUv;
      ruv.xy += n.xz * 0.9 * ruv.w * 0.04;
      vec3 refl = texture2DProj(tDiffuse, ruv).rgb;

      // 水中: 浅いほど底が透け、深いほど暗いエメラルド
      float clarity = exp(-depth * 0.55);
      vec3 body = mix(deepColor, shallowColor, clarity);
      float alpha = mix(0.97, 0.25, clarity);

      // 映り込みが強いほど不透明に
      vec3 col = mix(body, refl, clamp(fres * 1.15 + 0.12, 0.0, 1.0));
      alpha = max(alpha, fres);

      // 太陽の反射光
      vec3 H = normalize(V + sunDir);
      float spec = pow(max(dot(n, H), 0.0), 900.0) * 6.0;
      col += sunColor * spec;

      // 冬: 結氷
      if (frozen > 0.5) {
        float snow = smoothstep(0.35, 0.75, noise(p * 0.08) * 0.7 + noise(p * 0.6) * 0.3);
        vec3 ice = mix(vec3(0.42, 0.50, 0.55), vec3(0.88, 0.91, 0.95), snow);
        col = mix(ice, refl, 0.12 * (1.0 - snow));
        alpha = 1.0;
      }

      gl_FragColor = vec4(col, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
};

function offsetPolygon(pts, dist) {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const L = Math.hypot(tx, ty) || 1;
    // 反時計回り → 外向き法線は (ty, -tx)
    return [p[0] + (ty / L) * dist, p[1] + (-tx / L) * dist];
  });
}

export function createWater(T, renderer) {
  const outline = offsetPolygon(T.meta.pond, 3.0);
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ShapeGeometry(shape, 1);

  // 水深テクスチャ
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const xmin = Math.min(...xs) - 4, xmax = Math.max(...xs) + 4;
  const ymin = Math.min(...ys) - 4, ymax = Math.max(...ys) + 4;
  const W = 256, H = 128;
  const data = new Uint8Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const x = xmin + ((i + 0.5) / W) * (xmax - xmin);
      const z = -ymax + ((j + 0.5) / H) * (ymax - ymin); // z = -北
      const h = T.heightAt(x, -z);
      data[j * W + i] = Math.max(0, Math.min(255, (-h / 10) * 255));
    }
  const depthMap = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  depthMap.magFilter = depthMap.minFilter = THREE.LinearFilter;
  depthMap.needsUpdate = true;

  // 映り込みは景色をもう一度描くので重い。スマホでは解像度を半分にし、マルチサンプルもしない
  const mobile = matchMedia('(pointer: coarse)').matches || !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const pr = mobile ? 0.5 : Math.min(window.devicePixelRatio, 2) * 0.75;
  const water = new Reflector(geo, {
    shader: WaterShader,
    textureWidth: Math.round(window.innerWidth * pr),
    textureHeight: Math.round(window.innerHeight * pr),
    clipBias: 0.002,
    color: new THREE.Color(0xffffff),
    multisample: mobile ? 0 : 4,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.0;
  const m = water.material;
  m.fog = true;
  m.transparent = true;
  m.depthWrite = false;
  m.uniforms.depthMap.value = depthMap;
  m.uniforms.depthRect.value.set(xmin, -ymax, xmax - xmin, ymax - ymin);
  water.renderOrder = 1;
  void renderer;
  return water;
}
