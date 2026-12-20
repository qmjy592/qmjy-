# Cloudflare 免费部署与验收

本方案使用 **Cloudflare Workers + D1 + Workers Static Assets**，不使用 R2，不要求为对象存储绑定银行卡。代码迁移不等于线上已经部署；PR 在真实环境验收前保持 Draft。

## 资源

- Worker 入口：`worker/index.js`
- 静态资源：`public/`
- D1：`qmjy-portal`，绑定名 `DB`
- 不创建、不绑定 R2。
- D1 migrations：`migrations/`

在 Cloudflare 控制台创建 D1 数据库 `qmjy-portal`，将真实 Database ID 写入 `wrangler.toml`。GitHub Actions 需要仓库 Secrets：`CLOUDFLARE_API_TOKEN`（Workers Scripts: Edit、D1: Edit）和 `CLOUDFLARE_ACCOUNT_ID`。

## 媒体策略（无 R2）

- 背景、头像默认图等静态资源由 Workers Assets 从 `public/` 提供。
- 头像在线上传关闭；替换头像请更新 `public/avatar.svg` 后提交。
- 音乐目录保留在仓库 `music/`，当前 Worker 的音乐列表/播放使用仓库静态文件，不通过 R2。
- 在线音乐上传关闭；新增/删除音乐通过 GitHub 更新 `music/` 目录及 Worker 音乐清单。
- 音乐文件属于仓库内容，提交前必须确认拥有发布和公开传播的权利；GitHub 仓库和 Raw 文件是公开可访问的。
- 不要把私人文件、账号凭据、API Key 或不打算公开的内容放进静态资源。

## Secrets 与访问安全

部署后在 Worker Settings → Variables and Secrets 配置：
- `ADMIN_EMAIL`
- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD`
- `ADMIN_PASSWORD`（至少16字符）
- `OWNER_MODE_PASSWORD`（至少16字符）
- `DEEPSEEK_API_KEY`

旧 DeepSeek Key 和旧管理员/主人模式口令必须撤销/废弃，不得复用。新密钥只作为 Worker Secret，不要发到聊天或提交到仓库。Cloudflare Access Application 仍需在 Zero Trust 控制台创建并限制管理员邮箱。

## 部署

Termux Android 原生环境不支持 Wrangler；建议使用 GitHub Actions 的手动工作流部署。该工作流会应用 D1 migrations 并部署 Worker/静态资源。也可在受支持的 Linux/macOS 环境执行：

```sh
bash tools/cloudflare-setup.sh
```

## 验收

访问 `/health`，应返回 `status: ok`、`database: ok`。之后测试论坛发帖、资料读取/修改、AI 服务、双浏览器五子棋。头像和音乐当前是仓库静态资源，不支持在线上传。

## 数据保护

公开资料/论坛数据迁移是选择性操作，先检查隐私；不迁移 `hrt` 数据。不要把生产数据写入测试环境。Worker 部署不会自动迁移本地 JSON、头像或音乐。
