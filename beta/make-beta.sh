#!/bin/sh
# 由開發中的 index.html 產生測試版（/beta/）：資料存放名稱全部加上 beta，跟正式版分開；Apps Script 設定共用。
# 用法：sh beta/make-beta.sh 來源index.html
set -e
SRC="$1"; DIR="$(dirname "$0")"
sed -e 's/"intersection-sites-v1"/"intersection-beta-sites-v1"/' \
    -e 's/"intersection-photos"/"intersection-beta-photos"/' \
    -e 's/"intersection-roadgeom-v1"/"intersection-beta-roadgeom-v1"/' \
    -e 's/"intersection-roads-v1"/"intersection-beta-roads-v1"/' \
    -e 's/"intersection-filter-v1"/"intersection-beta-filter-v1"/' \
    -e 's/"intersection-autoupd"/"intersection-beta-autoupd"/' \
    -e 's/"intersection-last-v1"/"intersection-beta-last-v1"/' \
    -e 's/"intersection-unitmap-v1"/"intersection-beta-unitmap-v1"/' \
    -e 's/"intersection-kits-v1"/"intersection-beta-kits-v1"/' \
    -e 's/SW_CACHE="intersection-v1"/SW_CACHE="intersection-beta-v1"/' \
    -e 's|<h1>路口繪圖程式</h1>|<h1>路口繪圖程式 <span style="font-size:12px;background:#E8A317;color:#1C1A12;border-radius:6px;padding:1px 6px;vertical-align:middle">測試版</span></h1>|' \
    -e 's|<title>\([^<]*\)</title>|<title>\1（測試版）</title>|' \
    "$SRC" > "$DIR/index.html"
sed -e "s/const CACHE = 'intersection-v1'/const CACHE = 'intersection-beta-v1'/" "$DIR/../sw.js" > "$DIR/sw.js"
for k in intersection-beta-sites-v1 intersection-beta-unitmap-v1 intersection-beta-photos intersection-beta-v1 測試版; do grep -q "$k" "$DIR/index.html" || { echo "缺少 $k"; exit 1; }; done
echo "beta 產生完成"
