#!/usr/bin/env python3
"""kani 2026-12-17：圖面「附近桿子參考點」資料。
從政府開放資料下載 北北基宜桃 的台電電桿（含桿號）與 臺北市、新北市 路燈，
切成 TWD97 1 公里方格的小檔（refpts/<X公里>_<Y公里>.json），程式只讀定位點附近幾格，不拖慢讀取。
每格內容：[[種類, 東距(m), 北距(m), 編號], ...]；種類 t＝台電桿、l＝路燈；距離是相對方格西南角的整數公尺。
任一個來源下載失敗就整個停止（保留上一次的資料），不會留下半套。
"""
import csv, io, json, os, sys, urllib.request, shutil, datetime

SRC = {
  "台電電桿": "https://service.taipower.com.tw/data/opendata/apply/file/d077006/all.csv",
  "新北市路燈": "https://data.ntpc.gov.tw/api/datasets/39149fe0-85ab-4e6c-99e5-60657d44895f/csv/file",
  "臺北市路燈": "https://tppkl.blob.core.windows.net/blobfs/TaipeiLight.csv",
}
COUNTIES = {"臺北市", "台北市", "新北市", "基隆市", "宜蘭縣", "桃園市"}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "refpts")

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "intersection-gps refpoints builder"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()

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
    stats = {}
    # 台電電桿
    rd = rows(fetch(SRC["台電電桿"]))
    f = rd.fieldnames; cC = col(f, "縣市"); cN = col(f, "桿號"); cX = col(f, "TWD_97_X", "TWD97_X"); cY = col(f, "TWD_97_Y", "TWD97_Y")
    n = 0
    for r in rd:
        if (r.get(cC) or "").strip() not in COUNTIES: continue
        try: x = float(r[cX]); y = float(r[cY])
        except (TypeError, ValueError): continue
        if not ok_xy(x, y): continue
        pts.append(("t", x, y, (r.get(cN) or "").strip()[:20])); n += 1
    stats["台電電桿"] = n
    # 新北市路燈
    rd = rows(fetch(SRC["新北市路燈"]))
    f = rd.fieldnames; cN = col(f, "seqno"); cX = col(f, "x", "twd97x"); cY = col(f, "y", "twd97y")
    n = 0
    for r in rd:
        try: x = float(r[cX]); y = float(r[cY])
        except (TypeError, ValueError): continue
        if not ok_xy(x, y): continue
        pts.append(("l", x, y, (r.get(cN) or "").strip()[:20])); n += 1
    stats["新北市路燈"] = n
    # 臺北市路燈
    rd = rows(fetch(SRC["臺北市路燈"]))
    f = rd.fieldnames; cN = col(f, "SerialNumber"); cX = col(f, "TWD97X"); cY = col(f, "TWD97Y")
    n = 0
    for r in rd:
        try: x = float(r[cX]); y = float(r[cY])
        except (TypeError, ValueError): continue
        if not ok_xy(x, y): continue
        pts.append(("l", x, y, (r.get(cN) or "").strip()[:20])); n += 1
    stats["臺北市路燈"] = n
    if stats["台電電桿"] < 1000 or stats["新北市路燈"] < 1000 or stats["臺北市路燈"] < 1000:
        raise RuntimeError(f"資料筆數太少，可能下載不完整：{stats}")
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
