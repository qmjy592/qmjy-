# Cloudflare 部署说明（迁移分支）

当前分支将静态前端与 Worker API 分开，并将资料/论坛放入 D1、头像/音乐放入 R2。不要在完成下面配置前点击 Deploy。

## 资源
- Worker: `worker/index.js`
- 静态资源: `public/`
- D1 schema: `migrations/0001_initial.sql`
- R2 bucket: `qmjy-portal-media`

## 必需配置
1. 在 Cloudflare 创建 D1 数据库 `qmjy-portal`，运行 migrations/0001_initial.sql。
2. 创建 R2 bucket `qmjy-portal-media`。
3. 将 wrangler.toml 的 database_id 替换为真实 D1 ID。
4. 为 Worker 设置 Secret `DEEPSEEK_API_KEY`（不要提交到 Git）。
5. 设置变量 `ADMIN_EMAIL` 为管理员登录邮箱。
6. 配置 Cloudflare Access，仅允许管理员访问写入路由：`/profile/update`、`/upload_avatar`、`/music/upload`。Worker 会校验 Cloudflare Access 注入的邮箱头。
7. 通过 Git 集成部署 Worker，或在可信本地环境运行 `npx wrangler deploy`。

## 当前迁移边界
- 已迁移：静态入口、资料读取/管理员写入、论坛读写、统计、R2 头像与音乐、DeepSeek 服务端代理。
- 尚未迁移：五子棋完整多人状态机（当前 API 明确返回 503，不会伪装成功）；扫雷仍由浏览器本地运行。
- 原始个人资料、论坛 JSON 和历史 API 密钥不得复制进 D1/R2。部署前先轮换曾提交过的 DeepSeek 密钥，并检查仓库可见性及 Git 历史。
- 旧 Python 服务保留作本地开发路径；其 DeepSeek 密钥已改为从环境变量读取。
