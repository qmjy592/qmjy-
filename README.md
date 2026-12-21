# 芊茗静语的专属空间

个人主页现以 **GitHub Pages + GitHub Actions** 作为唯一网站托管与发布平台，不再部署 Cloudflare Worker，也不需要独立服务器。

## 访问地址

目标正式地址：**https://qmjy592.github.io/**

GitHub Pages 的个人站点根地址要求仓库名称为 `qmjy592.github.io`。本次迁移 PR 合并后，需要在仓库 **Settings → General → Repository name** 将仓库改名为 `qmjy592.github.io`。之后在 **Settings → Pages** 确认发布来源为 **GitHub Actions**。GitHub 通常会为旧仓库地址保留跳转。

## 自动发布

- 发布目录：`public/`
- 推送到 `main` 后，GitHub Actions 自动构建并部署 Pages。
- Pull Request 先运行 Portal Validation；测试通过后自动合并。
- 音乐清单由 `tools/build-music-manifest.mjs` 自动扫描 `public/music/` 生成。

## 功能边界

| 功能 | 静态站点行为 |
| --- | --- |
| 个人主页、媒体账号、个人经历、原有 UI | 保留 |
| 毛玻璃、夜间模式、桌面布局与显示设置 | 保留 |
| 音乐盒 | 播放仓库中的静态音乐文件 |
| 扫雷、离线双人五子棋、人机五子棋 | 保留 |
| 论坛历史帖子 | 保留；新帖子通过 GitHub Issues 提交并读取 |
| 资料与头像编辑 | 只保存在当前浏览器，不会自动同步给其他访客 |
| 云端 AI、实时联机五子棋、在线状态 | 停用；Pages 不提供常驻后端 |
| 音乐上传 | 将文件提交到 `public/music/`，合并后自动更新曲库 |

## 更新公开内容

网页内编辑资料与头像只会写入当前设备的浏览器存储。要更新所有访客看到的公开内容，需要在 GitHub 编辑并提交：

- `public/data/profile.json`：公开个人资料与媒体账号
- `public/avatar.png`：公开头像
- `public/music/`：音乐文件

论坛新帖使用 GitHub Issues，访客需要登录 GitHub。公开仓库 Issues 会显示在论坛页面；若 GitHub API 不可访问或触及速率限制，页面会继续显示历史帖子。

## 目录

- `public/`：GitHub Pages 发布内容
- `public/data/`：公开资料、论坛历史数据和音乐清单
- `worker/`、`migrations/`、`wrangler.toml`：旧后端源码与迁移记录，仅供历史参考，不再自动部署
- `tests/`：旧后端回归与 Pages 测试

## 安全说明

旧版本 Python 服务曾在源码中硬编码第三方 AI API 密钥。当前源码会从环境变量读取密钥，但 Git 历史仍可能保留旧值。必须在相应服务商控制台撤销旧密钥并重新生成；删除当前文件中的密钥不能让历史提交中的密钥失效。

不要将 GitHub Token、管理员密码或第三方 API 密钥写入网页、仓库文件或工作流日志。
