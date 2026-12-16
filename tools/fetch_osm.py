#!/usr/bin/env python3
"""
御射鹿池周辺の OpenStreetMap 地物 (池ポリゴン・県道・放流水路・遊歩道) を
Overture Maps (AWS S3 公開バケット) の GeoParquet から取得し tools/osm_features.json に保存する。

  pip install pyarrow fsspec aiohttp requests shapely
  python3 tools/fetch_osm.py

ライセンス: © OpenStreetMap contributors (ODbL)
"""
import json, math, os, re, sys
import fsspec, pyarrow.parquet as pq, requests
from shapely import wkb
from shapely.geometry import LineString
from shapely.ops import linemerge

RELEASE = "2026-11-18.0"
BASE = "https://overturemaps-us-west-2.s3.amazonaws.com/"
BBOX = (138.280, 138.302, 36.024, 36.042)  # xmin, xmax, ymin, ymax
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "osm_features.json")


def query(theme, typ):
    xmin, xmax, ymin, ymax = BBOX
    prefix = f"release/{RELEASE}/theme={theme}/type={typ}/"
    keys, token = [], None
    while True:
        u = BASE + f"?list-type=2&prefix={prefix}" + (f"&continuation-token={requests.utils.quote(token)}" if token else "")
        t = requests.get(u, timeout=60).text
        keys += re.findall(r"<Key>([^<]+)</Key>", t)
        m = re.search(r"<NextContinuationToken>([^<]+)<", t)
        if not m:
            break
        token = m.group(1)
    fs = fsspec.filesystem("https", client_kwargs={"trust_env": True}, block_size=2**20)
    out = []
    for k in keys:
        pf = pq.ParquetFile(fs.open(BASE + k, "rb"))
        md = pf.metadata
        idx = {md.schema.column(i).path: i for i in range(md.num_columns)}
        for rg in range(md.num_row_groups):
            r = md.row_group(rg)
            st = lambda n: (r.column(idx[n]).statistics.min, r.column(idx[n]).statistics.max)
            if not (st("bbox.xmin")[0] < xmax and st("bbox.xmax")[1] > xmin and st("bbox.ymin")[0] < ymax and st("bbox.ymax")[1] > ymin):
                continue
            for row in pf.read_row_group(rg).to_pylist():
                bb = row["bbox"]
                if bb["xmin"] < xmax and bb["xmax"] > xmin and bb["ymin"] < ymax and bb["ymax"] > ymin:
                    out.append(row)
        print(theme, typ, k.split("/")[-1][:10], len(out), file=sys.stderr)
    return out


def main():
    water = query("base", "water")
    seg = query("transportation", "segment")
    pond = [wkb.loads(r["geometry"]) for r in water if r["class"] == "pond" and (r["names"] or {}).get("primary") == "御射鹿池"][0]
    lat0, lon0 = pond.centroid.y, pond.centroid.x
    kx, ky = 111320 * math.cos(math.radians(lat0)), 110950
    f = lambda x, y: (round((x - lon0) * kx, 2), round((y - lat0) * ky, 2))
    P = [f(x, y) for x, y in pond.exterior.coords][:-1]
    if not pond.exterior.is_ccw:
        P = P[::-1]
    shore = LineString(P + [P[0]])
    # 池から流れ出る無名の水路
    streams = [wkb.loads(r["geometry"]) for r in water if r["class"] == "stream" and not r["names"]]
    stream = min(streams, key=lambda s: LineString([f(x, y) for x, y in s.coords]).distance(shore))
    st = [p for p in (f(x, y) for x, y in stream.coords) if math.hypot(*p) < 620]
    # 県道 (secondary) のうち池に近い連続区間
    road = linemerge([LineString([f(x, y) for x, y in wkb.loads(r["geometry"]).coords]) for r in seg if r["class"] == "secondary"])
    lines = list(road.geoms) if road.geom_type == "MultiLineString" else [road]
    rl = min(lines, key=lambda l: l.distance(shore))
    segs, cur = [], []
    for x, y in rl.coords:
        if abs(x) < 640 and abs(y) < 640:
            cur.append((round(x, 1), round(y, 1)))
        elif cur:
            segs.append(cur); cur = []
    if cur:
        segs.append(cur)
    paths = [[f(x, y) for x, y in wkb.loads(r["geometry"]).coords] for r in seg if r["class"] == "path"]
    paths = [p for p in paths if min(math.hypot(*q) for q in p) < 120]
    out = {"origin": {"lat": lat0, "lon": lon0}, "pond": P, "stream": st, "road": max(segs, key=len), "paths": paths,
           "source": f"© OpenStreetMap contributors (ODbL), via Overture Maps {RELEASE}; pond way/329612738"}
    with open(OUT, "w", encoding="utf-8") as fp:
        json.dump(out, fp, ensure_ascii=False, indent=0)
    print("saved", OUT)


if __name__ == "__main__":
    main()
