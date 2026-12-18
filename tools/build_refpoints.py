#!/usr/bin/env python3
"""kani 2026-12-17：圖面「附近桿子參考點」資料。
從政府開放資料下載 北北基宜桃 的台電電桿（含桿號）與 臺北市、新北市 路燈，
切成 TWD97 1 公里方格的小檔（refpts/<X公里>_<Y公里>.json），程式只讀定位點附近幾格，不拖慢讀取。
每格內容：[[種類, 東距(m), 北距(m), 編號], ...]；種類 t＝台電桿、l＝路燈；距離是相對方格西南角的整數公尺。
下載改用 curl（可續傳、重試；有些政府網站傳完不送 TLS close_notify，Python 會誤判失敗）。
某個來源失敗時：台電桿或路燈這一類沿用上一次的資料，其他類照常更新；全部失敗才停止。
2026-12-18 kani 選「每月自動下載 Mapillary」：有設定 GitHub Secret MAPILLARY_TOKEN 才抓 Mapillary 街景偵測的
電桿／路燈／號誌（map_features），存成 [種類, 東距, 北距, "", "m"]（第 5 欄 m＝Mapillary，沒有編號）；
跟開放資料 4 m 內重複的不存。金鑰只從環境變數讀，不印、不寫進檔案；抓失敗就沿用上次的 Mapillary 點。
"""
import csv, io, json, os, sys, subprocess, shutil, datetime, glob, math, time, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

SRC = {
  "台電電桿": "https://service.taipower.com.tw/data/opendata/apply/file/d077006/all.csv",
  "新北市路燈": "https://data.ntpc.gov.tw/api/datasets/39149fe0-85ab-4e6c-99e5-60657d44895f/csv/file",
  "臺北市路燈": "https://tppkl.blob.core.windows.net/blobfs/TaipeiLight.csv",
}
COUNTIES = {"臺北市", "台北市", "新北市", "基隆市", "宜蘭縣", "桃園市"}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "refpts")

def fetch(url, name):
    tmp = os.path.join("/tmp", "refsrc_" + str(abs(hash(url))) + ".csv")
    cmd = ["curl", "-sS", "-L", "--fail", "--http1.1", "--retry", "5", "--retry-all-errors", "--retry-delay", "10",
           "--connect-timeout", "30", "--max-time", "1200", "-A", "intersection-gps refpoints builder", "-C", "-", "-o", tmp, url]
    if os.path.exists(tmp): os.remove(tmp)
    for i in range(2):
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode == 0 and os.path.getsize(tmp) > 1000:
            print(f"{name}：下載 {os.path.getsize(tmp)//1024} KB", flush=True)
            with open(tmp, "rb") as fp: return fp.read()
        print(f"{name}：第 {i+1} 次下載失敗（curl {r.returncode}）{(r.stderr.strip().splitlines() or [""])[-1][:200]}", flush=True)
    raise RuntimeError(f"{name} 下載失敗")

def old_points(kind, src=""):
    """上一次的資料；kind=None 表示不分種類；src="m" 只拿 Mapillary 的點，"" 只拿開放資料的點"""
    out = []
    for fn in glob.glob(os.path.join(OUT, "*_*.json")):
        tx, ty = os.path.basename(fn)[:-5].split("_")
        with open(fn, encoding="utf-8") as fp:
            for r in json.load(fp):
                k, dx, dy, no = r[:4]; m = r[4] if len(r) > 4 else ""
                if (kind is None or k == kind) and m == src: out.append((k, int(tx) * 1000 + dx, int(ty) * 1000 + dy, no, m))
    return out

# ---------- WGS84 → TWD97 TM2（121°E），跟前端 wgsToTwd97 同一套公式 ----------
def wgs_to_twd97(lat, lng):
    a = 6378137.0; b = 6356752.314245; lng0 = math.radians(121); k0 = 0.9999; dx = 250000
    lat = math.radians(lat); lng = math.radians(lng)
    e = math.sqrt(1 - b * b / (a * a)); e2 = e * e / (1 - e * e); n = (a - b) / (a + b)
    nu = a / math.sqrt(1 - e * e * math.sin(lat) ** 2); p = lng - lng0
    A = a * (1 - n + (5 / 4) * (n ** 2 - n ** 3) + (81 / 64) * (n ** 4 - n ** 5))
    B = (3 * a * n / 2) * (1 - n + (7 / 8) * (n ** 2 - n ** 3) + (55 / 64) * (n ** 4 - n ** 5))
    C = (15 * a * n ** 2 / 16) * (1 - n + (3 / 4) * (n ** 2 - n ** 3))
    D = (35 * a * n ** 3 / 48) * (1 - n + (11 / 16) * (n ** 2 - n ** 3))
    E = (315 * a * n ** 4 / 51) * (1 - n)
    S = A * lat - B * math.sin(2 * lat) + C * math.sin(4 * lat) - D * math.sin(6 * lat) + E * math.sin(8 * lat)
    K1 = S * k0; K2 = k0 * nu * math.sin(2 * lat) / 4
    K3 = (k0 * nu * math.sin(lat) * math.cos(lat) ** 3 / 24) * (5 - math.tan(lat) ** 2 + 9 * e2 * math.cos(lat) ** 2 + 4 * e2 ** 2 * math.cos(lat) ** 4)
    y = K1 + K2 * p ** 2 + K3 * p ** 4
    K4 = k0 * nu * math.cos(lat); K5 = (k0 * nu * math.cos(lat) ** 3 / 6) * (1 - math.tan(lat) ** 2 + e2 * math.cos(lat) ** 2)
    x = K4 * p + K5 * p ** 3 + dx
    return x, y

# ---------- Mapillary 街景偵測（北北基宜桃範圍，0.02° 一格查，超過上限就再切小） ----------
MLY_KIND = {"object--support--utility-pole": "p", "object--support--pole": "p", "object--street-light": "l",
            "object--traffic-light--general-upright": "s", "object--traffic-light--general-horizontal": "s",
            "object--traffic-light--pedestrians": "s", "object--traffic-light--other": "s"}
MLY_BBOX = (120.95, 24.30, 122.05, 25.35)   # 西、南、東、北
MLY_STEP = 0.02; MLY_LIMIT = 2000

def mly_cell(tok, w, s, e, n, depth=0):
    q = urllib.parse.urlencode({"fields": "id,object_value,geometry", "bbox": f"{w:.5f},{s:.5f},{e:.5f},{n:.5f}",
                                "object_values": ",".join(MLY_KIND), "limit": MLY_LIMIT})
    req = urllib.request.Request("https://graph.mapillary.com/map_features?" + q, headers={"Authorization": "OAuth " + tok, "User-Agent": "intersection-gps refpoints builder"})
    for i in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r: data = json.load(r).get("data") or []
            break
        except urllib.error.HTTPError as ex:
            if ex.code in (401, 403): raise RuntimeError(f"Mapillary 金鑰無效或沒有權限（HTTP {ex.code}）")
            if i == 3: raise RuntimeError(f"Mapillary 查詢失敗（HTTP {ex.code}）")
        except Exception as ex:
            if i == 3: raise RuntimeError(f"Mapillary 連不上（{type(ex).__name__}）")
        time.sleep(3 * (i + 1))
    if len(data) >= MLY_LIMIT and depth < 4:   # 這格點太多，切成四格再查
        mx, my = (w + e) / 2, (s + n) / 2; out = []
        for bb in ((w, s, mx, my), (mx, s, e, my), (w, my, mx, n), (mx, my, e, n)): out += mly_cell(tok, *bb, depth + 1)
        return out
    out = []
    for f in data:
        c = (f.get("geometry") or {}).get("coordinates") or []
        k = MLY_KIND.get(f.get("object_value"))
        if k and len(c) == 2 and all(isinstance(v, (int, float)) for v in c):
            x, y = wgs_to_twd97(c[1], c[0])
            if ok_xy(x, y): out.append((k, x, y, "", "m"))
    return out

def mly_points(tok):
    w0, s0, e0, n0 = MLY_BBOX; cells = []
    nx = math.ceil((e0 - w0) / MLY_STEP); ny = math.ceil((n0 - s0) / MLY_STEP)
    for i in range(nx):
        for j in range(ny): cells.append((w0 + i * MLY_STEP, s0 + j * MLY_STEP, min(e0, w0 + (i + 1) * MLY_STEP), min(n0, s0 + (j + 1) * MLY_STEP)))
    out = []; bad = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        for res in ex.map(lambda bb: _safe_cell(tok, bb), cells):
            if res is None: bad += 1
            else: out += res
    if bad > len(cells) * 0.2: raise RuntimeError(f"Mapillary 有 {bad}/{len(cells)} 格查詢失敗")
    seen = set(); uniq = []
    for p in out:   # 切格邊界可能重複
        key = (p[0], round(p[1]), round(p[2]))
        if key not in seen: seen.add(key); uniq.append(p)
    print(f"Mapillary：{len(cells)} 格，{len(uniq)} 個偵測點（失敗 {bad} 格）", flush=True)
    return uniq

_mly_fatal = []
def _safe_cell(tok, bb):
    if _mly_fatal: return None
    try: return mly_cell(tok, *bb)
    except RuntimeError as ex:
        if "金鑰" in str(ex): _mly_fatal.append(str(ex))
        return None

def rows(raw):
    for enc in ("utf-8-sig", "cp950", "big5hkscs"):
        try:
            txt = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise RuntimeError("看不懂檔案編碼")
    rd = csv.DictReader(io.StringIO(txt))
    rd.fieldnames = [(f or "").strip().strip("\ufeff") for f in rd.fieldnames]
    return rd

def col(fields, *names):
    low = {f.lower(): f for f in fields}
    for n in names:
        if n in fields: return n
        if n.lower() in low: return low[n.lower()]
    raise RuntimeError(f"找不到欄位 {names}，現有欄位：{fields}")

def ok_xy(x, y):
    return 140000 < x < 380000 and 2400000 < y < 2800000

def main():
    pts = []   # (kind, x, y, no)
    stats, failed = {}, []
    def load(name, kind, parse):
        try:
            rd = rows(fetch(SRC[name], name)); got = parse(rd)
            if len(got) < 1000: raise RuntimeError(f"筆數太少（{len(got)}），可能下載不完整")
            stats[name] = len(got); return got
        except Exception as e:
            print(f"⚠ {name}：{e}", flush=True); failed.append(name); return None
    def tpc(rd):
        f = rd.fieldnames; cC = col(f, "縣市"); cN = col(f, "桿號"); cX = col(f, "TWD_97_X", "TWD97_X"); cY = col(f, "TWD_97_Y", "TWD97_Y")
        out = []
        for r in rd:
            if (r.get(cC) or "").strip() not in COUNTIES: continue
            try: x = float(r[cX]); y = float(r[cY])
            except (TypeError, ValueError): continue
            if ok_xy(x, y): out.append(("t", x, y, (r.get(cN) or "").strip()[:20], ""))
        return out
    def lamps(nos, xs, ys):
        def p(rd):
            f = rd.fieldnames; cN = col(f, *nos); cX = col(f, *xs); cY = col(f, *ys)
            out = []
            for r in rd:
                try: x = float(r[cX]); y = float(r[cY])
                except (TypeError, ValueError): continue
                if ok_xy(x, y): out.append(("l", x, y, (r.get(cN) or "").strip()[:20], ""))
            return out
        return p
    t = load("台電電桿", "t", tpc)
    l1 = load("新北市路燈", "l", lamps(("seqno",), ("x", "twd97x"), ("y", "twd97y")))
    l2 = load("臺北市路燈", "l", lamps(("SerialNumber",), ("TWD97X",), ("TWD97Y",)))
    if t is None and l1 is None and l2 is None: raise RuntimeError("三個來源都下載失敗")
    pts += t if t is not None else old_points("t")
    if l1 is not None and l2 is not None: pts += l1 + l2
    else:
        old = old_points("l")
        pts += old if old else (l1 or []) + (l2 or [])   # 路燈有一邊失敗：有舊資料就整類沿用，沒有就先放成功的那邊
    # Mapillary（有設定金鑰才抓）：跟開放資料 4 m 內重複的不要
    tok = (os.environ.get("MAPILLARY_TOKEN") or "").strip()
    if tok:
        try:
            m = mly_points(tok)
            if _mly_fatal: raise RuntimeError(_mly_fatal[0])
            stats["Mapillary 偵測"] = len(m)
        except Exception as e:
            print(f"⚠ Mapillary：{e}", flush=True); failed.append("Mapillary"); m = old_points(None, "m")
    else:
        print("沒有設定 MAPILLARY_TOKEN，略過 Mapillary（保留上次的點）", flush=True); m = old_points(None, "m")
    if m:
        grid = {}
        for p in pts: grid.setdefault((int(p[1] // 10), int(p[2] // 10)), []).append(p)
        def near(p):
            gx, gy = int(p[1] // 10), int(p[2] // 10)
            return any(math.hypot(q[1] - p[1], q[2] - p[2]) < 4 for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid.get((gx + i, gy + j), ()))
        m = [p for p in m if not near(p)]; stats["Mapillary 存入（去重後）"] = len(m); pts += m
    if failed: stats["沿用舊資料或缺"] = failed
    tiles = {}
    for k, x, y, no, src in pts:
        tx, ty = int(x // 1000), int(y // 1000)
        tiles.setdefault((tx, ty), []).append([k, int(round(x - tx * 1000)), int(round(y - ty * 1000)), no] + ([src] if src else []))
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    for (tx, ty), lst in tiles.items():
        lst.sort()
        with open(os.path.join(tmp, f"{tx}_{ty}.json"), "w", encoding="utf-8") as fp:
            json.dump(lst, fp, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(tmp, "meta.json"), "w", encoding="utf-8") as fp:
        json.dump({"updated": datetime.date.today().isoformat(), "counts": stats, "tiles": len(tiles), "grid_m": 1000,
                   "license": "政府資料開放授權條款-第1版；Mapillary 偵測 CC BY-SA 4.0", "sources": dict(SRC, Mapillary="https://graph.mapillary.com/map_features")}, fp, ensure_ascii=False, indent=1)
    shutil.rmtree(OUT, ignore_errors=True); os.rename(tmp, OUT)
    print(json.dumps(stats, ensure_ascii=False), "tiles", len(tiles))

if __name__ == "__main__":
    try: main()
    except Exception as e:
        print("失敗：", e, file=sys.stderr); sys.exit(1)
