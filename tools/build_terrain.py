#!/usr/bin/env python3
"""
御射鹿池 3D地形データ生成スクリプト

標高ソース: AWS Terrain Tiles (Terrarium 形式, s3.amazonaws.com/elevation-tiles-prod)
  - 内側(池周辺 1.2km 四方): zoom 15 タイルを 2.5m 間隔に再サンプリング
  - 外側(遠景 24km 四方):   zoom 12 タイルを 80m 間隔に再サンプリング

DEM の解像度では 1.3ha の小さな池は表現しきれないため、
池の湖岸線・水深・堤体・道路は下の定義に従って地形に彫り込む。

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

# 池の中心 (DEM 上の窪地から推定)
LAT0 = 36.03322
LON0 = 138.29122
WATER_LEVEL = 1525.5      # 水面標高 [m] (堤体標高 1,528m の資料より)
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
def pond_polygon():
    """湖岸線 (局所座標, 反時計回り)。楕円に不規則な揺らぎを加えたもの。
    長軸 約190m × 短軸 約90m, 面積 約1.3ha。"""
    pts = []
    rot = math.radians(14)
    N = 96
    for i in range(N):
        t = 2 * math.pi * i / N
        r = 1.0 + 0.06 * math.sin(3 * t + 0.7) + 0.04 * math.sin(5 * t + 2.1) + 0.025 * math.sin(9 * t + 0.3)
        # 東側 (上流の流れ込み) にくびれと入り江
        r += 0.10 * math.exp(-((t - 0.25) ** 2) / 0.02)
        r -= 0.07 * math.exp(-((t - 5.6) ** 2) / 0.05)
        x = 96 * r * math.cos(t)
        y = 44 * r * math.sin(t)
        # 西端(堤体側)は直線的に
        if x < -78:
            x = -78 + (x + 78) * 0.25
        xr = x * math.cos(rot) - y * math.sin(rot)
        yr = x * math.sin(rot) + y * math.cos(rot)
        pts.append((round(xr, 2), round(yr, 2)))
    return pts


def _rot(x, y, deg=14):
    r = math.radians(deg)
    return (round(x * math.cos(r) - y * math.sin(r), 2), round(x * math.sin(r) + y * math.cos(r), 2))


def dam_line():
    """堤体の中心線 (西端。谷が西へ落ち込む下流側)"""
    return [_rot(-88, -52), _rot(-90, 0), _rot(-88, 52)]


def road_line():
    """県道 (池の北岸沿い)。北西の谷から上り、池の北側を通って東へ抜ける。"""
    return [
        (-600, 120), (-480, 110), (-360, 95), (-250, 80), (-170, 62),
        (-110, 55), (-40, 60), (30, 72), (100, 92), (180, 130),
        (270, 185), (370, 235), (480, 270), (600, 290),
    ]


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
