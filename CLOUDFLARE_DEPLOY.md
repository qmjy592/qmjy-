# Cloudflare 部署说明（迁移分支）

当前分支将静态前端与 Worker API 分开，并将资料/论坛放入 D1、头像/音乐放入 R2。不要在完成下面配置前点击 Deploy。

## 资源
- Worker: `worker/index.js`
- 静态资源: `public/`
- D1 schema: `migrations/0001_initial.sql`
- R2 bucket: `qmjy-portal-media`

## 必需配置
1. 在 Cloudflare 创建 D1 数据库 `qmjy-portal`，将真实 database_id 写入 `wrangler.toml`，然后在项目目录执行 `npx wrangler d1 migrations apply qmjy-portal --remote`（按顺序执行 0001、0002）。
2. 创建 R2 bucket `qmjy-portal-media`。
3. 将 wrangler.toml 的 database_id 替换为真实 D1 ID。
4. 为 Worker 设置 Secret `DEEPSEEK_API_KEY`（不要提交到 Git）。
5. 设置变量 `ADMIN_EMAIL` 为管理员登录邮箱，并设置 `ACCESS_TEAM_DOMAIN`（例如 `your-team.cloudflareaccess.com`）与 `ACCESS_AUD`（对应 Access Application 的 AUD tag）。Worker 会校验 `Cf-Access-Jwt-Assertion` 的 RS256 签名、issuer、audience、有效期和管理员邮箱；仅伪造邮箱请求头不能获得管理权限。
6. 配置 Cloudflare Access Application 保护整个 Worker 域名或至少所有管理写入路由：`/profile/update`、`/upload_avatar`、`/music/upload`。设置允许的管理员邮箱，并把 Team domain 与 AUD tag 填入 Worker 变量。Worker 会独立验证 Access JWT，不能只依赖可伪造的邮箱请求头。
7. 确认 D1 迁移和 R2 bucket 均已创建，再通过 Git 集成部署 Worker，或在可信本地环境运行 `npx wrangler deploy`。部署后访问 `/health`，必须返回 `status: ok`、`database: ok`、`media: ok`。

## 当前迁移边界
- 已迁移：静态入口、资料读取/管理员写入、论坛读写、统计、R2 头像与音乐、DeepSeek 服务端代理。
- 五子棋：离线双人、人机四档难度仍在浏览器本地运行；云端多人接口已迁移至 D1，使用服务端随机会话令牌和 SHA-256 哈希，忽略客户端提交的角色字段，并通过版本号 CAS 防止并发覆盖；支持双方准备、轮流落子、五连胜、30 秒超时、悔棋/和棋请求与确认。仍需在真实 D1 环境进行双浏览器端到端验证。扫雷仍由浏览器本地运行。
- 原始个人资料、论坛 JSON 和 API 密钥不得复制进 D1/R2 或提交到 Git。
- 旧 Python 服务保留作本地开发路径；其 DeepSeek 密钥已改为从环境变量 `DEEPSEEK_API_KEY` 读取。
- 如果用户选择继续使用曾提交到 GitHub 的同一把 DeepSeek 密钥，技术上可以把该密钥填入本地 `.env` 或 Cloudflare Worker Secret；但该密钥曾暴露在仓库历史中，任何曾访问仓库历史的人都可能已复制，不能再视为机密。继续使用存在被盗用、额度消耗和账单风险。更安全的做法仍是撤销旧密钥并替换新密钥；本迁移不会擅自替用户撤销密钥。
- 本地运行时复制 `.env.example` 为 `.env`，仅在 `.env` 中填写密钥；`.env` 已加入 `.gitignore`。Cloudflare 部署时，在 Worker 的 Settings → Variables and Secrets 中添加 `DEEPSEEK_API_KEY`，类型选择 Secret。不要把密钥发到聊天、提交到 Git，或写进前端 HTML/JavaScript。


## 五子棋测试
- 规则引擎位于 `public/gomoku-engine.js`，离线/人机界面位于 `public/gomoku-local.js`。
- 自动测试覆盖黑白轮换、非法重复落子、五连胜、AI 即时获胜和防守堵截。
- 离线双人和人机模式仅在浏览器本地运行，断网也可使用；联机模式仍依赖后端。
