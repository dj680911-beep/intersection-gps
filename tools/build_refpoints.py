#!/usr/bin/env python3
"""kani 2026-12-17：圖面「附近桿子參考點」資料。
從政府開放資料下載 北北基宜桃 的台電電桿（含桿號）與 臺北市、新北市 路燈，
切成 TWD97 1 公里方格的小檔（refpts/<X公里>_<Y公里>.json），程式只讀定位點附近幾格，不拖慢讀取。
每格內容：[[種類, 東距(m), 北距(m), 編號], ...]；種類 t＝台電桿、l＝路燈；距離是相對方格西南角的整數公尺。
下載改用 curl（可續傳、重試；有些政府網站傳完不送 TLS close_notify，Python 會誤判失敗）。
某個來源失敗時：台電桿或路燈這一類沿用上一次的資料，其他類照常更新；全部失敗才停止。
"""
import csv, io, json, os, sys, subprocess, shutil, datetime, glob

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

def old_points(kind):
    out = []
    for fn in glob.glob(os.path.join(OUT, "*_*.json")):
        tx, ty = os.path.basename(fn)[:-5].split("_")
        with open(fn, encoding="utf-8") as fp:
            for k, dx, dy, no in json.load(fp):
                if k == kind: out.append((k, int(tx) * 1000 + dx, int(ty) * 1000 + dy, no))
    return out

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
            if ok_xy(x, y): out.append(("t", x, y, (r.get(cN) or "").strip()[:20]))
        return out
    def lamps(nos, xs, ys):
        def p(rd):
            f = rd.fieldnames; cN = col(f, *nos); cX = col(f, *xs); cY = col(f, *ys)
            out = []
            for r in rd:
                try: x = float(r[cX]); y = float(r[cY])
                except (TypeError, ValueError): continue
                if ok_xy(x, y): out.append(("l", x, y, (r.get(cN) or "").strip()[:20]))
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
    if failed: stats["沿用舊資料或缺"] = failed
    tiles = {}
    for k, x, y, no in pts:
        tx, ty = int(x // 1000), int(y // 1000)
        tiles.setdefault((tx, ty), []).append([k, int(round(x - tx * 1000)), int(round(y - ty * 1000)), no])
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    for (tx, ty), lst in tiles.items():
        lst.sort()
        with open(os.path.join(tmp, f"{tx}_{ty}.json"), "w", encoding="utf-8") as fp:
            json.dump(lst, fp, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(tmp, "meta.json"), "w", encoding="utf-8") as fp:
        json.dump({"updated": datetime.date.today().isoformat(), "counts": stats, "tiles": len(tiles), "grid_m": 1000,
                   "license": "政府資料開放授權條款-第1版", "sources": SRC}, fp, ensure_ascii=False, indent=1)
    shutil.rmtree(OUT, ignore_errors=True); os.rename(tmp, OUT)
    print(json.dumps(stats, ensure_ascii=False), "tiles", len(tiles))

if __name__ == "__main__":
    try: main()
    except Exception as e:
        print("失敗：", e, file=sys.stderr); sys.exit(1)
