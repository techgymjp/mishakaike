#!/usr/bin/env python3
"""
御射鹿池 3D地形データ生成スクリプト

標高ソース: AWS Terrain Tiles (Terrarium 形式, s3.amazonaws.com/elevation-tiles-prod)
  - 内側(池周辺 1.2km 四方): zoom 15 タイルを 2.5m 間隔に再サンプリング
  - 外側(遠景 24km 四方):   zoom 12 タイルを 80m 間隔に再サンプリング

湖岸線・県道・放流水路・遊歩道は OpenStreetMap のデータ (tools/osm_features.json) を使い、
DEM には写らない池の形・水深・堤体とあわせて地形に彫り込む。

出力:
  data/inner.bin  Uint16 (little endian)  h = base + v * scale
  data/outer.bin  Uint16
  data/meta.json  グリッド情報・水位・湖岸線・道路など

使い方:  python3 tools/build_terrain.py
"""
import json
import math
import os
import sys
import urllib.request
from io import BytesIO

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".tilecache")
OUT = os.path.join(ROOT, "data")

# 湖岸線・道路・水路は OpenStreetMap 由来 (tools/osm_features.json, ODbL)
with open(os.path.join(ROOT, "tools", "osm_features.json"), encoding="utf-8") as _f:
    OSM = json.load(_f)

# 原点 = 池ポリゴンの重心
LAT0 = OSM["origin"]["lat"]
LON0 = OSM["origin"]["lon"]
WATER_LEVEL = 1526.5      # 水面標高 [m] (堤体天端 1,528m の資料より推定)
MAX_DEPTH = 7.5           # 最大水深 [m]
DAM_CREST = 1528.0        # 堤体天端標高 [m]

INNER_SIZE = 1200.0
INNER_STEP = 2.5
OUTER_SIZE = 24000.0
OUTER_STEP = 80.0

M_PER_DEG_LAT = 110950.0
M_PER_DEG_LON = 111320.0 * math.cos(math.radians(LAT0))


# ---------------------------------------------------------------- tiles
def fetch_tile(z, x, y):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f"{z}_{x}_{y}.png")
    if not os.path.exists(path):
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
        print("fetch", url, file=sys.stderr)
        with urllib.request.urlopen(url, timeout=30) as r:
            data = r.read()
        with open(path, "wb") as f:
            f.write(data)
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def sampler(z, half_m):
    """局所座標 (x東, y北 [m]) → 標高 を返すバイリニアサンプラ"""
    lat_a = LAT0 + half_m / M_PER_DEG_LAT
    lat_b = LAT0 - half_m / M_PER_DEG_LAT
    lon_a = LON0 - half_m / M_PER_DEG_LON
    lon_b = LON0 + half_m / M_PER_DEG_LON
    x0, y0 = tile_xy(lat_a, lon_a, z)
    x1, y1 = tile_xy(lat_b, lon_b, z)
    tx0, ty0, tx1, ty1 = int(x0) - 1, int(y0) - 1, int(x1) + 1, int(y1) + 1
    mosaic = np.vstack([
        np.hstack([fetch_tile(z, tx, ty) for tx in range(tx0, tx1 + 1)])
        for ty in range(ty0, ty1 + 1)
    ])
    n = 2 ** z

    def f(xm, ym):
        lat = LAT0 + ym / M_PER_DEG_LAT
        lon = LON0 + xm / M_PER_DEG_LON
        px = ((lon + 180) / 360 * n - tx0) * 256 - 0.5
        lr = np.radians(lat)
        py = ((1 - np.arcsinh(np.tan(lr)) / math.pi) / 2 * n - ty0) * 256 - 0.5
        ix = np.floor(px).astype(int)
        iy = np.floor(py).astype(int)
        fx = px - ix
        fy = py - iy
        a = mosaic[iy, ix]
        b = mosaic[iy, ix + 1]
        c = mosaic[iy + 1, ix]
        d = mosaic[iy + 1, ix + 1]
        return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

    return f


# ---------------------------------------------------------------- shapes
def _chaikin(pts, it=2, closed=True, keep=()):
    for _ in range(it):
        out = []
        n = len(pts)
        m = n if closed else n - 1
        if not closed:
            out.append(pts[0])
        for i in range(m):
            p, q = pts[i], pts[(i + 1) % n]
            out.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            out.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        if not closed:
            out.append(pts[-1])
        pts = out
    return [(round(x, 2), round(y, 2)) for x, y in pts]


def pond_polygon():
    """湖岸線 (局所座標, 反時計回り)。
    OpenStreetMap の御射鹿池ポリゴン (way 329612738) を Chaikin 法で滑らかにしたもの。"""
    return _chaikin([tuple(p) for p in OSM["pond"]], 2)


def dam_line():
    """堤体の中心線: OSM ポリゴン西側の直線部 (北西角→南西角) を外側へ 4m ずらしたもの"""
    P = OSM["pond"]
    a, b, c = P[0], P[1], P[2]
    tx, ty = c[0] - a[0], c[1] - a[1]
    L = math.hypot(tx, ty)
    nx, ny = ty / L, -tx / L  # 反時計回りの外向き法線
    return [(round(p[0] + nx * 4, 2), round(p[1] + ny * 4, 2)) for p in (a, b, c)]


def road_line():
    """県道 渋ノ湯堀線 (OSM)"""
    return [tuple(p) for p in OSM["road"]]


def stream_line():
    """堤体の南端から西へ流れ下る放流水路 (OSM)"""
    return [tuple(p) for p in OSM["stream"]]


def path_lines():
    """池の北岸の遊歩道 (OSM)"""
    return [[tuple(p) for p in l] for l in OSM["paths"]]


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = np.clip(t, 0, 1)
    qx, qy = ax + t * dx, ay + t * dy
    return np.hypot(px - qx, py - qy), t


def polyline_dist(px, py, pts):
    best = np.full(px.shape, 1e9)
    best_s = np.zeros(px.shape)
    acc = 0.0
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        d, t = seg_dist(px, py, ax, ay, bx, by)
        L = math.hypot(bx - ax, by - ay)
        m = d < best
        best = np.where(m, d, best)
        best_s = np.where(m, acc + t * L, best_s)
        acc += L
    return best, best_s


def polygon_sdf(px, py, pts):
    """正: 内側までの距離, 負: 外側"""
    d, _ = polyline_dist(px, py, pts + [pts[0]])
    inside = np.zeros(px.shape, bool)
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        cond = ((y1 > py) != (y2 > py)) & (px < (x2 - x1) * (py - y1) / (y2 - y1 + 1e-12) + x1)
        inside ^= cond
    return np.where(inside, d, -d)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def value_noise(px, py, scale, seed):
    rng = np.random.default_rng(seed)
    g = rng.random((512, 512))
    x = px / scale + 1000
    y = py / scale + 1000
    ix = np.floor(x).astype(int)
    iy = np.floor(y).astype(int)
    fx = x - ix
    fy = y - iy
    fx = fx * fx * (3 - 2 * fx)
    fy = fy * fy * (3 - 2 * fy)
    ix %= 511
    iy %= 511
    a, b = g[iy, ix], g[iy, ix + 1]
    c, d = g[iy + 1, ix], g[iy + 1, ix + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy - 0.5


# ---------------------------------------------------------------- build
def build_inner():
    n = int(round(INNER_SIZE / INNER_STEP)) + 1
    half = INNER_SIZE / 2
    xs = np.linspace(-half, half, n)
    ys = np.linspace(half, -half, n)          # 行0 = 北
    X, Y = np.meshgrid(xs, ys)
    h = sampler(15, half + 200)(X, Y)

    # 微地形 (DEM の平滑さを補う)
    micro = (value_noise(X, Y, 38, 1) * 1.6 + value_noise(X, Y, 14, 2) * 0.6 + value_noise(X, Y, 6, 3) * 0.2)

    pond = pond_polygon()
    sdf = polygon_sdf(X, Y, pond)
    road = road_line()
    rd, rs = polyline_dist(X, Y, road)
    dam = dam_line()
    dd, _ = polyline_dist(X, Y, dam)

    keep = smoothstep(0, 25, -sdf) * smoothstep(5, 20, rd)
    h = h + micro * keep

    # 湖岸: 写真のように水際は平らで、林へ向かってゆるやかに上がる
    out = -sdf
    apron = WATER_LEVEL + 0.22 + np.maximum(out, 0) * 0.07 + np.maximum(out - 12, 0) * 0.12
    w = smoothstep(10, 55, out)
    shaped = apron * (1 - w) + h * w
    h = np.where(sdf < 0, shaped, h)
    h = np.where((sdf < 0) & (out < 4), np.maximum(h, WATER_LEVEL + 0.22 + out * 0.07), h)

    # 堤体 (天端幅 6m, 法面勾配 1:2)
    dam_h = DAM_CREST - np.maximum(dd - 3.0, 0) / 2.0
    dam_mask = dd < 30
    h = np.where(dam_mask & (sdf < 0), np.maximum(h, dam_h), h)

    # 道路の縦断形: 道路沿いの地形を強く平滑化
    rpts = []
    for (ax, ay), (bx, by) in zip(road[:-1], road[1:]):
        L = math.hypot(bx - ax, by - ay)
        k = max(2, int(L / 5))
        for i in range(k):
            t = i / k
            rpts.append((ax + (bx - ax) * t, ay + (by - ay) * t))
    rpts.append(road[-1])
    rp = np.array(rpts)
    smp = sampler(15, half + 200)
    rh = smp(rp[:, 0], rp[:, 1])
    s_acc = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(rp, axis=0).T))])
    # 移動平均 (±60m)
    rh_s = np.array([rh[np.abs(s_acc - s) < 60].mean() for s in s_acc])
    # 池の横では水面+2.2m 以上
    pd = polygon_sdf(rp[:, 0], rp[:, 1], pond)
    rh_s = np.where(pd > -40, np.maximum(rh_s, WATER_LEVEL + 2.2), rh_s)
    rh_s = np.array([rh_s[np.abs(s_acc - s) < 25].mean() for s in s_acc])
    road_h = np.interp(rs, s_acc, rh_s)
    w_road = 1 - smoothstep(4.0, 14.0, rd)
    h = h * (1 - w_road) + road_h * w_road


    # 放流水路: 堤体の南端から西の谷へ
    st = stream_line()
    sd, ss = polyline_dist(X, Y, st)
    st_pts = np.array(st)
    st_h = smp(st_pts[:, 0], st_pts[:, 1])
    st_acc = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(st_pts, axis=0).T))])
    st_h = np.minimum.accumulate(np.minimum(st_h, WATER_LEVEL - 0.8))  # 下流へ単調に下がる
    bed = np.interp(ss, st_acc, st_h) - 1.2
    w_st = 1 - smoothstep(1.2, 6.0, sd)
    h = np.where((sdf < -2) & (w_st > 0), np.minimum(h, bed * w_st + h * (1 - w_st)), h)

    # 遊歩道: 幅 1.5m 程度をならす
    for pl in path_lines():
        pd2, _ = polyline_dist(X, Y, pl)
        w_p = (1 - smoothstep(0.8, 3.0, pd2)) * 0.6
        hs = h.copy()
        # 近傍平均でならす
        k = 2
        acc = np.zeros_like(h)
        for dy in range(-k, k + 1):
            for dx in range(-k, k + 1):
                acc += np.roll(np.roll(h, dy, 0), dx, 1)
        hs = acc / (2 * k + 1) ** 2
        h = np.where(sdf < 0, h * (1 - w_p) + hs * w_p, h)

    # 池底: 岸から急に 1m ほど下がり、その後ゆるやかに最大水深へ
    depth = 0.6 * smoothstep(0, 3, sdf) + (MAX_DEPTH - 0.6) * smoothstep(2, 34, sdf) ** 0.8
    depth = depth + value_noise(X, Y, 9, 7) * 0.5 * smoothstep(2, 8, sdf)
    bottom = WATER_LEVEL - depth
    h = np.where(sdf >= 0, bottom, h)

    return n, h, sdf


def build_outer():
    n = int(round(OUTER_SIZE / OUTER_STEP)) + 1
    half = OUTER_SIZE / 2
    xs = np.linspace(-half, half, n)
    ys = np.linspace(half, -half, n)
    X, Y = np.meshgrid(xs, ys)
    h = sampler(12, half + 2000)(X, Y)
    return n, h


def encode(h, base, scale):
    v = np.clip(np.round((h - base) / scale), 0, 65535).astype("<u2")
    return v.tobytes()


def main():
    os.makedirs(OUT, exist_ok=True)
    n_in, h_in, sdf = build_inner()
    n_out, h_out = build_outer()

    with open(os.path.join(OUT, "inner.bin"), "wb") as f:
        f.write(encode(h_in, 1300.0, 0.01))
    with open(os.path.join(OUT, "outer.bin"), "wb") as f:
        f.write(encode(h_out, 500.0, 0.05))

    area = float((sdf >= 0).sum() * INNER_STEP * INNER_STEP)
    meta = {
        "name": "御射鹿池 (Mishaka-ike)",
        "origin": {"lat": LAT0, "lon": LON0},
        "waterLevel": WATER_LEVEL,
        "maxDepth": MAX_DEPTH,
        "damCrest": DAM_CREST,
        "pondAreaM2": round(area),
        "inner": {"file": "inner.bin", "n": n_in, "size": INNER_SIZE, "base": 1300.0, "scale": 0.01,
                  "min": float(h_in.min()), "max": float(h_in.max())},
        "outer": {"file": "outer.bin", "n": n_out, "size": OUTER_SIZE, "base": 500.0, "scale": 0.05,
                  "min": float(h_out.min()), "max": float(h_out.max())},
        "pond": pond_polygon(),
        "dam": dam_line(),
        "road": road_line(),
        "stream": stream_line(),
        "paths": path_lines(),
        "shorelineSource": OSM["source"],
        "source": "AWS Terrain Tiles (Mapzen terrarium) — https://registry.opendata.aws/terrain-tiles/",
        "coords": "x: 東 [m], y: 北 [m] (池中心原点)",
    }
    with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print(f"inner {n_in}x{n_in}  {h_in.min():.1f}..{h_in.max():.1f} m")
    print(f"outer {n_out}x{n_out}  {h_out.min():.1f}..{h_out.max():.1f} m")
    print(f"pond area {area:.0f} m2")


if __name__ == "__main__":
    main()
