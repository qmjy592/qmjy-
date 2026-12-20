#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

command -v wrangler >/dev/null 2>&1 || {
  echo "Wrangler 未安装。先执行：npm install --global wrangler@4"
  exit 1
}

echo "== Cloudflare 登录状态 =="
wrangler whoami

echo
echo "== 检查/创建 D1 数据库 =="
D1_LIST="$(wrangler d1 list)"
if ! printf '%s\n' "$D1_LIST" | grep -Fq "qmjy-portal"; then
  wrangler d1 create qmjy-portal
else
  echo "D1 qmjy-portal 已存在。"
fi

echo
echo "== 检查/创建 R2 bucket =="
R2_LIST="$(wrangler r2 bucket list)"
if ! printf '%s\n' "$R2_LIST" | grep -Fq "qmjy-portal-media"; then
  wrangler r2 bucket create qmjy-portal-media
else
  echo "R2 qmjy-portal-media 已存在。"
fi

echo
wrangler d1 list
read -r -p "粘贴上方 qmjy-portal 对应的 Database ID（UUID格式）: " DATABASE_ID
if [[ ! "$DATABASE_ID" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
  echo "Database ID 格式错误，必须是 UUID 格式（8-4-4-4-12 位十六进制）。"
  exit 1
fi

if grep -q 'REPLACE_WITH_D1_DATABASE_ID' wrangler.toml; then
  mkdir -p build/cloudflare-setup-backup
  cp wrangler.toml build/cloudflare-setup-backup/wrangler.toml.before
  sed -i "s/REPLACE_WITH_D1_DATABASE_ID/$DATABASE_ID/" wrangler.toml
else
  CURRENT_ID="$(sed -n 's/^[[:space:]]*database_id[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' wrangler.toml | head -n 1)"
  if [[ "$CURRENT_ID" != "$DATABASE_ID" ]]; then
    echo "wrangler.toml 已绑定其他 Database ID；为避免覆盖现有配置，脚本停止。"
    exit 1
  fi
fi

echo
echo "== 应用 D1 migrations =="
wrangler d1 migrations apply qmjy-portal --remote

echo
echo "== 设置 Worker 配置 =="
read -r -p "管理员邮箱 ADMIN_EMAIL: " ADMIN_EMAIL
read -r -p "Cloudflare Access Team domain（例如 your-team.cloudflareaccess.com）: " ACCESS_TEAM_DOMAIN
read -r -p "Cloudflare Access Application AUD tag: " ACCESS_AUD
if [[ -z "$ADMIN_EMAIL" || -z "$ACCESS_TEAM_DOMAIN" || -z "$ACCESS_AUD" ]]; then
  echo "管理员邮箱、Team domain、AUD 均不能为空。"
  exit 1
fi
printf '%s' "$ADMIN_EMAIL" | wrangler secret put ADMIN_EMAIL
printf '%s' "$ACCESS_TEAM_DOMAIN" | wrangler secret put ACCESS_TEAM_DOMAIN
printf '%s' "$ACCESS_AUD" | wrangler secret put ACCESS_AUD

read -r -s -p "设置新的管理员密码（至少 16 个字符，不会回显）: " ADMIN_PASSWORD
echo
if [[ ${#ADMIN_PASSWORD} -lt 16 ]]; then
  echo "管理员密码至少需要 16 个字符。"
  exit 1
fi
printf '%s' "$ADMIN_PASSWORD" | wrangler secret put ADMIN_PASSWORD
unset ADMIN_PASSWORD

read -r -s -p "设置新的主人模式密码（至少 16 个字符，不会回显）: " OWNER_MODE_PASSWORD
echo
if [[ ${#OWNER_MODE_PASSWORD} -lt 16 ]]; then
  echo "主人模式密码至少需要 16 个字符。"
  exit 1
fi
printf '%s' "$OWNER_MODE_PASSWORD" | wrangler secret put OWNER_MODE_PASSWORD
unset OWNER_MODE_PASSWORD

read -r -s -p "输入新的 DeepSeek API Key（不会回显）: " DEEPSEEK_API_KEY
echo
if [[ -z "$DEEPSEEK_API_KEY" ]]; then
  echo "DeepSeek Key 不能为空。"
  exit 1
fi
printf '%s' "$DEEPSEEK_API_KEY" | wrangler secret put DEEPSEEK_API_KEY
unset DEEPSEEK_API_KEY

echo
echo "== 部署 Worker + 静态资源 =="
wrangler deploy
echo
echo "部署命令已执行。请检查 /health 是否返回 status=ok、database=ok、media=ok。"
echo "注意：Cloudflare Access Application 仍需在 Zero Trust 控制台创建并限制管理员邮箱。"
