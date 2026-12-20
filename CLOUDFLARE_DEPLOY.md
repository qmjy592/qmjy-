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
- 五子棋：新增纯浏览器离线双人、人机对战四档难度（一级、二级、三级、顶级），不依赖服务端；云端联机多人状态机仍未迁移，`/api/state`、`/api/join`、`/api/action` 暂时返回 503。旧 Python 本地后端保留联机路径，但尚需实机双浏览器验证。扫雷仍由浏览器本地运行。
- 原始个人资料、论坛 JSON 和 API 密钥不得复制进 D1/R2 或提交到 Git。
- 旧 Python 服务保留作本地开发路径；其 DeepSeek 密钥已改为从环境变量 `DEEPSEEK_API_KEY` 读取。
- 如果用户选择继续使用曾提交到 GitHub 的同一把 DeepSeek 密钥，技术上可以把该密钥填入本地 `.env` 或 Cloudflare Worker Secret；但该密钥曾暴露在仓库历史中，任何曾访问仓库历史的人都可能已复制，不能再视为机密。继续使用存在被盗用、额度消耗和账单风险。更安全的做法仍是撤销旧密钥并替换新密钥；本迁移不会擅自替用户撤销密钥。
- 本地运行时复制 `.env.example` 为 `.env`，仅在 `.env` 中填写密钥；`.env` 已加入 `.gitignore`。Cloudflare 部署时，在 Worker 的 Settings → Variables and Secrets 中添加 `DEEPSEEK_API_KEY`，类型选择 Secret。不要把密钥发到聊天、提交到 Git，或写进前端 HTML/JavaScript。


## 五子棋测试
- 规则引擎位于 `public/gomoku-engine.js`，离线/人机界面位于 `public/gomoku-local.js`。
- 自动测试覆盖黑白轮换、非法重复落子、五连胜、AI 即时获胜和防守堵截。
- 离线双人和人机模式仅在浏览器本地运行，断网也可使用；联机模式仍依赖后端。
