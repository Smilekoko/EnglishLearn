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

## 二、首次部署后配置运行时密钥（Google OAuth / AI / 管理员）

进入 `englishlearn` Worker → **设置 → 运行时变量和密钥** 添加以下 Secret：

| 变量名 | 必填 | 说明 |
|---|---|---|
| `GOOGLE_CLIENT_ID` | **登录必填** | Google Cloud Console OAuth 2.0 客户端 ID |
| `GOOGLE_CLIENT_SECRET` | **登录必填** | Google Cloud Console OAuth 2.0 客户端密钥 |
| `AI_SECRET_KEY` | AI 功能需要 | 加密用户 DeepSeek API Key 的主密钥（任意 32 位以上随机字符串） |
| `BILI_CLIENT_ID` | 可选 | B 站开放平台 OAuth 2.0 应用 ID（需企业/开放平台审核并开通 `USER_INFO`） |
| `BILI_CLIENT_SECRET` | 可选 | B 站开放平台 OAuth 2.0 应用密钥 |
| `ADMIN_EMAILS` | 可选 | 额外管理员 Google 邮箱（逗号分隔）；**默认已内置 `qq179621228@gmail.com`，不填即可直接进后台** |
| `ADMIN_MIDS` | 可选 | 额外管理员 B 站 `openid` / `mid`（逗号分隔） |

### Google OAuth 2.0 回调地址配置

在 [Google Cloud Console → API 和服务 → 凭据](https://console.cloud.google.com/apis/credentials) 创建「Web 应用」OAuth 客户端 ID，并在 **已获授权的重定向 URI** 中添加：
- 线上 Worker：`https://englishlearn.qq179621228.workers.dev/api/auth/oauth/google/callback`
- 本地开发（可选）：`http://localhost:5173/api/auth/oauth/google/callback`、`http://localhost:5174/api/auth/oauth/google/callback`

### B 站开放平台 OAuth 2.0（可选）

原 B 站网页扫码接口在 Cloudflare 海外节点会被风控拦截，已改为标准 OAuth 2.0 授权登录。若已通过 B 站开放平台审核并获得 `USER_INFO` 权限，在开放平台回调地址填入：
- `https://englishlearn.qq179621228.workers.dev/api/auth/oauth/bilibili/callback`

并在 Worker Secrets 填入 `BILI_CLIENT_ID` 和 `BILI_CLIENT_SECRET` 后，登录页的「使用 B 站账号授权登录」按钮会自动启用。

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
