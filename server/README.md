# server · EnglishLearn 后台服务

`webReact` 与 `webAdmin` 共用的后端 API：Spring Boot 4.1 + Java 21 + MySQL 8。

## 技术栈

| 用途 | 选型 |
|------|------|
| 框架 | Spring Boot 4.1.2（Spring Framework 7） |
| 语言 | Java 21（LTS） |
| 构建 | Gradle 9.4.1（Wrapper，随仓库提供） |
| 数据库 | MySQL 8（库名 `englishlearn`，驱动 `com.mysql:mysql-connector-j`） |
| JSON | Jackson 3（Spring Boot 4 起的包名是 `tools.jackson.*`） |

> 依赖优先从阿里云镜像拉取（`settings.gradle.kts` 里配置），因为 Maven Central 在国内经常超时。

## 数据库

先建库（只需一次）：

```powershell
# PowerShell（不支持 < 重定向，用 source）
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p -e "source F:/AndroidProject/EnglishLearn/server/db/init.sql"

# cmd / Git Bash
"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p < db/init.sql
```

连接信息通过环境变量覆盖，默认值见 `application.yml`：

| 变量 | 默认值 |
|------|--------|
| `DB_URL` | `jdbc:mysql://localhost:3306/englishlearn?...` |
| `DB_USERNAME` | `root` |
| `DB_PASSWORD` | `123456`（本机开发默认值，写死在 `application.yml`） |

> 密码目前直接放在 `application.yml` 的默认值里，方便本机点开就跑。**部署到任何共享环境前**，删掉这个默认值，改成只从环境变量 `DB_PASSWORD` 读取。

表结构由 Hibernate 的 `ddl-auto: update` 自动创建。

## 运行

需要 JDK 21。用户级 `JAVA_HOME` 已指向 `C:\Program Files\Java\jdk-21`（21.0.8），`gradle.properties` 里也固定了 `org.gradle.java.installations.paths=C:\\Program Files\\Java\\jdk-21`，所以直接跑即可：

```bash
cd server
# Windows（新开的终端才读得到新的 JAVA_HOME）
.\gradlew.bat bootRun

# Git Bash / macOS / Linux
JAVA_HOME=/path/to/jdk-21 ./gradlew bootRun
```

> 换机器时把这两个地方一起改：用户环境变量 `JAVA_HOME` 与 `gradle.properties` 里的 JDK 路径。

启动后 <http://localhost:8080>。

启动时会把 `src/main/resources/seed/*.json` 灌进数据库（20 个元音 + 28 个辅音，含发音要点与例词；2 个语法大类、23 个语法主题（词法 13 + 句法 10，全部有内容）、189 条语法；6 个词库共 511 个词，其中不规则动词 120、短语动词 80、介词搭配 60）。灌数据的策略分两种：

- **语法目录**（`grammar-categories.json` / `grammar-topics.json`）按 id、**元音与辅音**按符号 upsert：每次启动都会用种子文件覆盖成最新值
- **语法条目**（`grammar.json`）和**词库**按 id 增量插入：库里没有的补进去，已有的不覆盖，所以新增主题不用清库；词库的「相关语法」（`related`）例外，每次启动会按种子刷新，方便随时调整跳转

## 接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | 健康检查，返回 `{"status":"ok"}` |
| GET | `/api/vowels` | 20 个元音，含单元音/双元音分类、音频文件名、主例词、发音要点与补充例词 |
| GET | `/api/consonants` | 28 个辅音，含爆破音/摩擦音/破擦音/鼻音/边音/半元音分组、主例词、发音要点与补充例词（暂未配音频，音频字段为空） |
| GET | `/api/grammar` | 全部语法条目（共 189 条：词法 91 节 + 句法 98 节） |
| GET | `/api/grammar/topics` | 语法目录：大类、主题、每个主题已收录的节数（前端目录页只读这个接口） |
| GET | `/api/grammar?topic=articles` | 按主题过滤，主题见下表 |
| GET | `/api/grammar/{id}` | 单条语法，如 `/api/grammar/plural`，不存在返回 404 |
| GET | `/api/vocabulary/series` | 词库系列列表，含每个系列的词数 |
| GET | `/api/vocabulary/series/{id}` | 某系列的词条，按分类分组，并带上关联的语法主题（`related`，供详情页跳转） |
| GET | `/api/vocabulary/related?topic=tenses` | 反查：关联了某个语法主题的词库系列（语法详情页的「相关词库」用） |

### 登录与用户（B 站扫码）

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/auth/bili/qr` | 生成扫码登录二维码，返回 `key` + 已渲染好的 `svg` |
| GET | `/api/auth/bili/qr/{key}` | 轮询扫码状态：`pending` / `scanned` / `ok` / `expired`；`ok` 时下发会话 Cookie 并返回用户 |
| GET | `/api/auth/me` | 当前登录用户，未登录返回 401 |
| PATCH | `/api/auth/me` | 改昵称（请求体 `{"nickname":"..."}`） |
| POST | `/api/auth/logout` | 退出登录，清 Cookie |
| GET | `/api/admin/users` | 用户列表，支持 `?q=` 搜索昵称、`?page=&size=` 分页（**需要管理员**） |
| PATCH | `/api/admin/users/{id}` | 封禁 / 解封，请求体 `{"status":"BANNED"}` 或 `{"status":"ACTIVE"}`（**需要管理员**） |

### 用户设置（AI 凭据）

用户自己的 DeepSeek API Key，**只有本人能读写自己的记录**（需要登录）：

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/settings/ai` | 返回 `{provider, configured, keyHint, baseUrl, updatedAt}`，**不含明文 Key** |
| PUT | `/api/settings/ai` | 保存 / 替换，请求体 `{"apiKey":"sk-...","baseUrl":"可选"}` |
| DELETE | `/api/settings/ai` | 删除已保存的 Key |

存储与安全：

- 表 `user_ai_credentials`，`(user_id, provider)` 唯一；只存密文 `encrypted_key` 与末 4 位 `key_hint`。
- 加密算法 AES-256-GCM（12 字节随机 IV + 128 位 tag），库里是 `Base64(iv ‖ 密文 ‖ tag)`。
- 主密钥来自 `app.ai.secret` / 环境变量 `AI_SECRET_KEY`：支持 Base64（32 字节）、十六进制或任意字符串（取 SHA-256）。未配置时退回**本次启动随机密钥**并打警告——重启后旧密文解不开，只适合临时调试。
- 明文 Key 只在服务端内部由 `AiSettingsService.plainKey(userId)` 解密，供后续 AI 功能调用供应商，不经过任何接口。
- 换主密钥等于让所有已存 Key 失效，需要用户重新填写。

### AI 例句（语法详情页）

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/ai/examples` | 按语法点生成新例句，请求体 `{"sectionId":"plural","count":3}`；**不落库** |
| GET | `/api/examples?sectionId=plural` | 我保存的例句（只有本人可见） |
| POST | `/api/examples` | 保存一句，请求体 `{"sectionId","en","zh","note"}` |
| DELETE | `/api/examples/{id}` | 删除自己保存的例句 |

生成流程：取当前用户解密后的 Key → 从 `grammar_sections` 读标题 / 讲解 / 要点 / 已有例句组装提示词 → 调 DeepSeek `chat/completions`（`deepseek-chat`，要求返回 JSON）→ 校验并去重（英文去重、长度截断）→ 返回最多 5 条。

- 用户自定义的「接口地址」优先于默认的 `https://api.deepseek.com`。
- 错误映射：401 → 「API Key 无效」、402 → 「余额不足」、429 → 「请求过于频繁」、其他非 200 → 502 并附上游 message。
- 保存写在独立表 `user_examples`（`user_id + section_id + en` 唯一），**不动种子里的 `grammar_sections.examples`**，所以「我的例句」只对本人可见，重新灌种子也不会被覆盖。

登录走 B 站网页版扫码接口（非官方 OpenAPI，B 站改版可能失效）：后端调 `generate` 拿 `qrcode_key`，前端轮询 `poll`，成功后用同一份 cookie 调 `nav` 取 `mid / uname / face`，再建立本系统会话。每个二维码用独立的 HttpClient 与 CookieManager，避免不同用户串号。

会话是服务端 `auth_sessions` 表 + HttpOnly Cookie（`EL_SESSION`，SameSite=Lax），Cookie 里只放随机 token，库里只存它的 SHA-256。**不保存 B 站密码与 SESSDATA**。

管理员由环境变量决定（不落库）：

| 变量 | 默认 | 说明 |
|------|------|------|
| `ADMIN_MIDS` | 空 | B 站 mid，逗号分隔；为空时没人能进后台 |
| `AUTH_SESSION_DAYS` | 30 | 会话有效期（天） |
| `AUTH_COOKIE_SECURE` | false | 线上 https 时设为 true |
| `AI_SECRET_KEY` | 空 | 加密用户 API Key 的主密钥（Base64 32 字节）；不配则每次启动随机生成，重启后旧数据无法解密 |

本地开发设置管理员（改完要**重启后端**才生效）：

**方式一（推荐）：`server/local.yml`**

```yaml
app:
  auth:
    admin-mids: "8343799"
```

`application.yml` 里有 `spring.config.import: optional:file:./local.yml`，这个文件会被自动加载，且已加入 `server/.gitignore`。

**方式二：环境变量**

```powershell
$env:ADMIN_MIDS = "8343799"     # 多个用逗号分隔
.\gradlew.bat bootRun
```

> 注意：`gradlew bootRun` 是由 **Gradle Daemon** 拉起应用 JVM 的，而 Daemon 的环境变量在它自己启动时就固定了。新开的终端里设置的变量，**旧 Daemon 读不到**。用环境变量时必须先 `.\gradlew.bat --stop` 再启动，或者干脆用方式一。

启动日志会打印实际读到的白名单，一眼就能确认：

```
管理员白名单已加载 1 个：[8343799]
```

线上写 `/etc/englishlearn/env`（模板见 `deploy/env.example`），systemd 启动时读取。角色是每次请求实时算出来的，所以改完重启后端后，已登录的管理员刷新页面就有权限，不用重新扫码。

`topic` 可选值（词法 `tenses` 14 节、`nonfinite` 10 节、`verbs` / `passive` / `prepositions` 各 9 节，其余各 5 节；句法 `sentence` 11 节、`relative-clauses` 9 节、`adverbial-clauses` 10 节、`noun-clauses` 10 节、`subjunctive` 10 节、`inversion` 9 节、`cleft` 9 节、`ellipsis` 10 节、`reported-speech` 10 节、`questions-negation` 10 节）：

| topic | 主题 | topic | 主题 |
|-------|------|-------|------|
| `noun` | 名词 | `passive` | 被动语态 |
| `articles` | 冠词 | `nonfinite` | 非谓语动词 |
| `pronouns` | 代词 | `agreement` | 主谓一致 |
| `adjectives` | 形容词 | `prepositions` | 介词 |
| `adverbs` | 副词 | `conjunctions` | 连词 |
| `tenses` | 时态 | `numerals` | 数词 |
| `verbs` | 动词基础 | `sentence` | 句子成分与基本句型（句法） |
| | | `relative-clauses` | 定语从句（句法） |
| | | `adverbial-clauses` | 状语从句（句法） |
| | | `noun-clauses` | 名词性从句（句法） |
| | | `subjunctive` | 虚拟语气（句法） |
| | | `inversion` | 倒装（句法） |
| | | `cleft` | 强调句（句法） |
| | | `ellipsis` | 省略与替代（句法） |
| | | `reported-speech` | 直接引语与间接引语（句法） |
| | | `questions-negation` | 疑问句与否定句（句法） |

示例：

```json
GET /api/grammar?topic=articles
[{
  "id": "a-an",
  "topic": "articles",
  "title": "a 与 an 的选用",
  "level": "入门",
  "points": ["以辅音音素开头用 a：a book、a university…"],
  "examples": [
    { "en": "She is an honest girl.", "zh": "她是个诚实的女孩。", "note": "honest 的 h 不发音，用 an。" }
  ]
}]
```

新增一个语法主题时，在 `seed/grammar.json` 里加对应 `topic` 的条目、在 `seed/grammar-topics.json` 里加一条目录（标题、卡片摘要、导语、排序），重启服务即可写入数据库，接口传 `?topic=xxx` 就能读到，不需要改后端代码；前端的目录和详情页都直接读接口，不用再改前端。

## 目录结构

```
server/
├── build.gradle.kts            # 依赖与工具链（Java 21）
├── settings.gradle.kts         # 阿里云镜像 + 项目名
├── gradle.properties           # 指定 JDK 21 安装路径
├── src/main/java/com/englishlearn/server/
│   ├── ServerApplication.java
│   ├── config/                 # CORS、健康检查、种子数据
│   ├── grammar/                # 语法大类 / 主题目录 / 条目（实体 / 仓库 / 控制器 / DTO）
│   ├── vocabulary/             # 词库系列与词条（实体 / 仓库 / 控制器 / DTO）
│   ├── vowel/                  # 元音与补充例词（实体 / 仓库 / 控制器 / DTO）
│   └── consonant/              # 辅音与补充例词（实体 / 仓库 / 控制器 / DTO）
├── src/main/resources/
│   ├── application.yml         # 端口、数据源、JPA
│   └── seed/                   # 启动时灌入的 JSON：语法大纲、主题目录、语法条目、元音、辅音、词库
└── db/init.sql                 # 建库脚本（只需执行一次）
```

## 跨域

`config/CorsConfig` 只放行两个本地开发来源：

- `http://localhost:5173`（webReact 开发）
- `http://localhost:5174`（webAdmin 开发）

线上是同域部署（见 `deploy/`：Nginx 把 `/api` 反代到本机 8080），前端与接口同一个域名，不需要额外跨域；GitHub Pages 那套静态站已经下线，对应的白名单也一并去掉了。以后如果前端独立到别的域名，再往 `allowedOrigins` 里加。

## 还没做

- 写接口（新增 / 编辑 / 删除）与参数校验
- 登录鉴权（Spring Security + 会话或 JWT）
- OpenAPI 文档（springdoc）
- 生产打包（Docker）与数据库迁移（Flyway）

## 踩过的坑

1. **Jackson 3**：Spring Boot 4 用 `tools.jackson.databind.ObjectMapper`，不是 `com.fasterxml.jackson`；注解包名仍是 `com.fasterxml.jackson.annotation`。
2. **MySQL 驱动**：`com.mysql:mysql-connector-j`，版本由 Spring Boot BOM 管理；连接串要带 `serverTimezone`，否则时区会报警。
3. **Gradle 工具链**：`gradle.properties` 里固定了 JDK 21 的路径，避免误用 JAVA_HOME 里的 JDK 25。
4. **给已有表加非空字段**：`ddl-auto: update` 只会加列，不会给旧数据回填。给 `grammar_sections` 加 `topic` 时，旧库里 5 行没有 topic，启动会失败——本地直接 `DROP DATABASE` 重建，让 seeder 重新灌数据。
5. **增量种子只补不更新**：`seedGrammar` 按 id 判重，`grammar_sections` 里已有的条目不会因为 JSON 改了而更新。改已有条目的文案要手动 `UPDATE`（或先删该行再重启），新增条目则直接重启即可。
6. **MySQL 保留字**：`grammar_topics` 的导语字段原本叫 `lead`，MySQL 8 里 `LEAD` 是窗口函数保留字，`create table` 直接报语法错误。改列名 `lead_text` 才建表成功；写新实体时避开 `lead`、`rank`、`groups`、`system` 这类词。
