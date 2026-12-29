# Cloudflare 部署指南（Workers 一体化 + D1）

本仓库已配置为 **Git 推送自动部署** 到 Cloudflare：

- **统一应用**：`englishlearn` Worker（`https://englishlearn.qq179621228.workers.dev`）
  - **前端**：`webReact/` 构建产物直接作为 Worker Static Assets 托管（边缘免费分发，不消耗 Worker 请求额度）
  - **后端 API**：`worker/`（TypeScript + Hono），`/api/*` 路由直达 Worker，与前端 100% 同源，HttpOnly Cookie 无需跨域配置
  - **数据库**：Cloudflare D1 `english-learn-d1`（UUID：`dfd4fb72-7ff4-4d65-ab37-2d3aa0ec457d`）
- 原有 Java `server/` 完整保留，本地开发与传统服务器部署不受影响。

---

## 一、Git 推送自动执行的流程

在 Cloudflare Worker `englishlearn` → **Settings → Build** 中已配置：

| 配置项 | 值 |
|---|---|
| **根目录** | `/worker` |
| **构建命令** | `npm --prefix ../webReact ci && npm --prefix ../webReact run build` |
| **部署命令** | `npm run deploy:ci` |
| **构建变量** | `NODE_VERSION` = `22` |

每次推送到 `master` 分支时，Cloudflare 会自动依次完成：
1. 安装依赖并构建 `webReact` 前端产物到 `webReact/dist`；
2. 执行 `wrangler d1 migrations apply english-learn-d1 --remote`（幂等建表/迁移）；
3. 读取 `server/src/main/resources/seed/*.json` 生成 `.wrangler/seed.sql`，执行 `wrangler d1 execute english-learn-d1 --remote --file=.wrangler/seed.sql`（幂等同步最新元音、辅音、语法、词库数据）；
4. 执行 `wrangler deploy` 部署前后端一体化 Worker。

> **权限提示**：如果首次构建日志提示构建令牌（`englishlearn build token`）缺少 D1 写入权限，在 Cloudflare 控制台 **我的个人资料 → API 令牌** 中给该令牌加上 **账户 → D1 → 编辑** 权限，然后重新触发部署即可。

---

## 二、首次部署后补充运行时密钥（仅 AI 与管理员功能需要）

首次 `git push` 部署完成后，`englishlearn` 会从「纯静态资产 Worker」自动切换为「完整 Worker」，此时进入 **设置 → 运行时变量和密钥** 添加以下 2 个 Secret：

| 变量名 | 说明 |
|---|---|
| `AI_SECRET_KEY` | 加密用户 DeepSeek API Key 的主密钥（任意 32 位以上随机字符串） |
| `ADMIN_MIDS` | 管理员 B 站 `mid` 白名单，多个用英文逗号分隔 |

> 公开内容（首页、语法、音标、词库）和 B 站扫码登录在配置 Secrets 之前即可正常工作；仅保存 DeepSeek Key 需要 `AI_SECRET_KEY`，管理后台需要 `ADMIN_MIDS`。

---

## 三、提交并推送

```powershell
git add .
git commit -m "feat: add Cloudflare Workers + D1 deployment with auto-seed"
git push
```

部署完成后可打开：
- 站点首页：`https://englishlearn.qq179621228.workers.dev/`
- 健康检查：`https://englishlearn.qq179621228.workers.dev/api/health`
- 语法目录：`https://englishlearn.qq179621228.workers.dev/api/grammar/topics`

---

## 可选：单独部署管理端 `webAdmin`

如需同步部署管理端，可在 Cloudflare 新建一个 Pages 项目：
- **Root directory**：`webAdmin`
- **Build command**：`npm run build`
- **Build output directory**：`dist`
- **Settings → Bindings** 添加 Service Binding `API` 指向 `englishlearn` Worker（`webAdmin/functions/api/[[path]].ts` 已就绪）。
