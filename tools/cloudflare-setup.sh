#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
command -v wrangler >/dev/null 2>&1 || { echo "请在 Linux/macOS/CI 环境安装 Wrangler；Termux Android 不支持 Wrangler。"; exit 1; }
wrangler whoami
echo "== 检查 D1 数据库 =="
wrangler d1 list
grep -Eq 'database_id = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"' wrangler.toml || { echo "D1 Database ID 未配置"; exit 1; }
echo "== 应用 D1 migrations =="
wrangler d1 migrations apply qmjy-portal --remote
echo "== 首次部署 Worker 和静态资源 =="
wrangler deploy
echo "基础 Worker 已部署。现在配置运行时 Secrets；未配置前，管理员/主人模式和 AI 功能不可用。"
read -r -p "管理员邮箱 ADMIN_EMAIL: " ADMIN_EMAIL
read -r -p "Cloudflare Access Team domain: " ACCESS_TEAM_DOMAIN
read -r -p "Cloudflare Access Application AUD tag: " ACCESS_AUD
for name in ADMIN_EMAIL ACCESS_TEAM_DOMAIN ACCESS_AUD; do
  value="${!name}"
  [[ -n "$value" ]] || { echo "$name 不能为空"; exit 1; }
  printf '%s' "$value" | wrangler secret put "$name"
done
read -r -s -p "设置管理员密码（至少16字符）: " ADMIN_PASSWORD; echo
[[ ${#ADMIN_PASSWORD} -ge 16 ]] || { echo "密码太短"; exit 1; }
printf '%s' "$ADMIN_PASSWORD" | wrangler secret put ADMIN_PASSWORD
unset ADMIN_PASSWORD
read -r -s -p "设置主人模式密码（至少16字符）: " OWNER_MODE_PASSWORD; echo
[[ ${#OWNER_MODE_PASSWORD} -ge 16 ]] || { echo "密码太短"; exit 1; }
printf '%s' "$OWNER_MODE_PASSWORD" | wrangler secret put OWNER_MODE_PASSWORD
unset OWNER_MODE_PASSWORD
read -r -s -p "输入新的 DeepSeek API Key: " DEEPSEEK_API_KEY; echo
[[ -n "$DEEPSEEK_API_KEY" ]] || { echo "Key 不能为空"; exit 1; }
printf '%s' "$DEEPSEEK_API_KEY" | wrangler secret put DEEPSEEK_API_KEY
unset DEEPSEEK_API_KEY
echo "Secrets 已提交到 Worker。wrangler secret put 会逐项发布新版本。"
