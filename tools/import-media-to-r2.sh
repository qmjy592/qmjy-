#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
BUCKET="qmjy-portal-media"

command -v wrangler >/dev/null 2>&1 || { echo "请先安装 Wrangler：npm install --global wrangler@4"; exit 1; }
wrangler whoami >/dev/null

echo "== 检查 R2 bucket =="
R2_LIST="$(wrangler r2 bucket list)"
printf '%s\n' "$R2_LIST" | grep -Fq "$BUCKET" || {
  echo "未找到 R2 bucket $BUCKET，请先运行 tools/cloudflare-setup.sh"
  exit 1
}

upload_file() {
  local file="$1" key="$2" mime="$3"
  echo "上传：$key"
  wrangler r2 object put "$BUCKET/$key" --file "$file" --content-type "$mime"
}

if [[ -f avatar.png ]]; then
  upload_file "avatar.png" "avatar.png" "image/png"
fi

if [[ -d music ]]; then
  while IFS= read -r -d '' file; do
    relative="${file#music/}"
    case "$relative" in
      */*) key="music/$relative" ;;
      *) key="music/未分类/$relative" ;;
    esac
    case "${file##*.}" in
      mp3|MP3) mime="audio/mpeg" ;;
      wav|WAV) mime="audio/wav" ;;
      ogg|OGG) mime="audio/ogg" ;;
      m4a|M4A) mime="audio/mp4" ;;
      *) continue ;;
    esac
    upload_file "$file" "$key" "$mime"
  done < <(find music -type f -print0)
fi

echo
echo "媒体导入完成。请访问 /music/list 和 /avatar 验收。"
echo "此脚本不会上传 profile.json、forum.json 或 hrt.json。";
