# Cloudflare 部署与验收

本分支使用 Cloudflare Workers + D1 + R2。代码已迁移不等于线上已经部署；在完成账号资源绑定前，不要把 PR 标记为已上线。

## 资源与绑定

- Worker 入口：`worker/index.js`
- 静态资源：`public/`
- D1 数据库：`qmjy-portal`，绑定名 `DB`
- R2 bucket：`qmjy-portal-media`，绑定名 `MEDIA`
- D1 迁移：`migrations/0001_initial.sql`、`0002_gomoku_version.sql`、`0003_rate_limits.sql`、`0004_ai_owner_sessions.sql`、`0005_admin_sessions.sql`

在 Cloudflare 控制台创建 D1 数据库和 R2 bucket。把 D1 页面显示的真实 Database ID 填入 `wrangler.toml`，不要使用占位 ID。随后在仓库目录执行：

```sh
npx wrangler d1 migrations apply qmjy-portal --remote
npx wrangler deploy
```

资源部署完成后，可运行 `bash tools/import-media-to-r2.sh`，把仓库中的头像和音乐文件导入远程 R2。若确认原个人资料/论坛内容均可公开，再分别运行 `python tools/import-public-data.py --profile` 和/或 `python tools/import-public-data.py --forum`；脚本会要求输入 `PUBLIC` 二次确认。它不会导入 `hrt` 字段或 `hrt.json`，也不会自动运行。\n\nTermux/本地也可执行 `npm install --global wrangler@4`、`wrangler login`，然后运行 `bash tools/cloudflare-setup.sh`。脚本会创建或复用 D1/R2、提示绑定真实 Database ID、执行 migrations、交互式设置 Worker Secrets（管理员密码、主人模式密码和 DeepSeek Key）并部署。脚本会先备份原 `wrangler.toml` 到 `build/cloudflare-setup-backup/`。

也可以使用仓库的 GitHub Actions 手动部署工作流；需先在 GitHub 仓库 Secrets 中配置 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`。API Token 至少需要 Workers Scripts: Edit、D1: Edit、R2 Storage: Edit 权限。

## 管理员访问安全

在 Cloudflare Zero Trust 中创建 Access Application，并保护 Worker 管理写入路由：

- `/admin/check`
- `/profile/update`
- `/upload_avatar`
- `/music/upload`

Access Policy 只允许管理员邮箱。管理界面也支持服务端密码登录：密码只存为 Worker Secret，登录令牌在 D1 中仅保存哈希，12 小时过期。Worker 还会自行验证 `Cf-Access-Jwt-Assertion`：检查 RS256 签名、issuer、audience、过期时间和管理员邮箱。不能只依赖 `Cf-Access-Authenticated-User-Email` 请求头，因为普通客户端可以伪造这个头。

在 Worker Settings → Variables and Secrets 中设置以下 Secrets（部署脚本会交互式写入）：

- `ADMIN_EMAIL`：管理员邮箱
- `ACCESS_TEAM_DOMAIN`：Access Team domain，例如 `your-team.cloudflareaccess.com`（不要带路径）
- `ACCESS_AUD`：Access Application 的 AUD tag
- `DEEPSEEK_API_KEY`：新的 DeepSeek API Key
- `OWNER_MODE_PASSWORD`：新设置的主人模式密码（至少 16 个字符）
- `ADMIN_PASSWORD`：新设置的管理员密码（至少 16 个字符）

旧 DeepSeek Key 曾出现在 Git 历史中，必须在 DeepSeek 控制台撤销并换新。旧版前端曾将管理员和主人模式口令写入公开 JavaScript，因此这两项旧口令都必须废弃；新口令不得复用，必须只设置为 Worker Secret。不要把新 Key 发到聊天、写进 HTML/JavaScript、wrangler.toml 或 GitHub 普通变量。

## 已迁移能力

- 静态网站由 Workers Assets 提供。
- 个人资料读取使用 D1；修改资料、账号、头像和音乐必须通过管理员 Access JWT 或有效的服务端管理员会话。
- 论坛内容使用 D1；公开发帖按来源 IP 哈希限流，每 10 分钟最多 5 次。五子棋加入接口每 10 分钟最多 10 次，落子/游戏操作接口每分钟最多 60 次。
- 头像与音乐使用 R2；上传必须通过管理员 Access JWT 或有效的服务端管理员会话令牌。
- AI 对话由 Worker 服务端代理 DeepSeek；每个来源 IP 每 10 分钟最多 12 次。主人模式口令和管理员密码只存为 Worker Secret，登录后分别签发 12 小时有效的随机令牌，D1 只保存令牌哈希；前端不再保存或暴露口令。
- 五子棋离线双人、人机四档难度在浏览器本地运行。
- 五子棋联机由 D1 保存状态，服务端签发随机会话令牌，仅保存令牌 SHA-256 哈希；服务端忽略客户端提交的角色字段。状态更新使用 D1 版本号 CAS，覆盖双方准备、轮流落子、五连胜、超时、悔棋/和棋请求及确认。
- 扫雷仍在浏览器本地运行。

## 公开内容隐私检查

`public/index.html` 和 D1 的公开资料接口会向访客提供页面中配置的个人资料、社交账号和记录。上线前请逐项确认这些内容确实打算公开；不要把密码、API Key、账号凭据、私人联系信息或不希望公开的记录放进静态 HTML、JSON 或公开接口。此迁移不会自动替你删改原有个人资料。

## 部署验收

部署后访问 `/health`。只有返回 `status: ok`、`database: ok`、`media: ok` 才算资源绑定正常。若返回 503/degraded，先修复 D1/R2 绑定，不要继续验收。

随后至少完成：

1. 在两个独立浏览器会话中分别加入五子棋，确认分配为玩家 1、玩家 2。
2. 双方分别点击“开始游戏”和“准备就绪”，确认进入对弈。
3. 验证轮流落子、重复落子拒绝、五连胜和 30 秒超时。
4. 验证悔棋/和棋必须由对方确认，拒绝请求后游戏仍可继续。
5. 重载其中一个浏览器，确认 sessionStorage 中的会话令牌可恢复玩家身份。
6. 测试头像、音乐上传/播放、论坛发帖、管理员资料修改和 AI 对话。
7. 确认未配置 Access JWT 或伪造邮箱请求头时，管理写入返回 403。

## 迁移边界与数据保护

- 不要把原始个人资料、论坛 JSON 或 API Key 复制进 D1/R2。
- 不要把生产数据写入测试环境。
- 本地 Python 服务仍保留作开发/回退路径，已同步管理员/主人模式会话令牌、五子棋令牌协议、静态资源服务和媒体路径校验；本分支的 Worker 部署不会自动迁移本地 JSON、头像或音乐文件。

本地 Python 若要启用管理编辑、主人模式和 AI，需要把 `.env.example` 复制为 `.env`，填入独立的 `ADMIN_PASSWORD`、`OWNER_MODE_PASSWORD` 和 `DEEPSEEK_API_KEY`，然后在启动前执行 `set -a; . ./.env; set +a`。不要提交 `.env`。
- 当前 D1/R2 资源仍需由仓库所有者在 Cloudflare 账号创建并绑定；在真实环境完成双浏览器和媒体验收之前，PR 仍保持 Draft，不合并到 main。
