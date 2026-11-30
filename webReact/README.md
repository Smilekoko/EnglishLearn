# webReact · EnglishLearn 前端

EnglishLearn 的网页版前端，React + TypeScript + Vite 构建。

## 技术栈

| 用途 | 选型 |
|------|------|
| 框架 | React 19 |
| 构建 / 开发服务器 | Vite 8 |
| 语言 | TypeScript |
| 路由 | react-router-dom（HashRouter） |
| 样式 | 纯 CSS + CSS Modules |
| 代码检查 | Oxlint |

## 开发

```bash
cd webReact
npm install        # 首次
npm run dev        # 本地开发，默认 http://localhost:5173
npm run build      # 类型检查 + 生产构建，输出到 dist/
npm run preview    # 预览构建结果
npm run lint       # Oxlint 检查
```

## 数据接口

**语法详情页和词汇页**的数据都来自后端 `server`（Spring Boot）：

```
页面  ──fetch /api/...──▶  Vite 代理  ──▶  http://localhost:8080
```

- 接口层在 `src/api/`：`client.ts` 负责 baseURL、错误处理；`grammar.ts`、`vocabulary.ts` 定义各自的类型和请求函数
- 开发环境靠 `vite.config.ts` 的 `server.proxy` 把 `/api` 转发到 8080，**没有跨域问题**，也不需要在代码里写死地址
- 生产环境用环境变量指定后端地址：

  ```bash
  VITE_API_BASE=https://api.example.com npm run build
  ```

  不设置则默认同源（`''`），适合把前端和后端部署在同一域名下
- 页面处理了三种状态：加载中、加载失败（带「重试」按钮）、空数据

> 站点上没有内容数据：语法目录、语法条目、元音全部由后端从 MySQL 读出来，前端只保留页面结构与文案。

## 运行配置（WebStorm）

项目的 `.idea/runConfigurations/` 下预置了 5 个运行配置，直接在 WebStorm 右上角的下拉框里选：

| 配置 | 实际执行 | 说明 |
|------|----------|------|
| `dev` | `npm run dev` | Vite 开发服务器，http://localhost:5173 |
| `dev (debug)` | 先启动 `dev`，再以调试模式打开 http://localhost:5173 | 断点调试用 |
| `build` | `npm run build` | 类型检查 + 生产构建到 `dist/` |
| `preview` | `npm run preview` | 预览构建产物，http://localhost:4173 |
| `lint` | `npm run lint` | Oxlint 检查 |

这些配置里 Node 解释器写的是 `E:\node\node.exe`（本机 `node -v` 为 v20.19.0，满足 Vite 8 的 `^20.19.0 || >=22.12.0`）。换机器时改成自己的 Node 路径即可。

> `.idea/` 默认被 `.gitignore` 忽略，所以这些配置只存在于本地。如果希望随仓库共享，把 `.gitignore` 里的 `.idea` 改成 `.idea/*` 并加一行 `!.idea/runConfigurations/`。

## 目录结构

```
webReact/
├── index.html              # 入口 HTML
├── public/                 # 静态资源（favicon；audio/ 下是 20 个元音发音 mp3）
└── src/
    ├── main.tsx            # 挂载 React 根节点 + HashRouter
    ├── App.tsx             # 布局骨架（页头导航 / 路由出口 / 页脚）
    ├── App.module.css
    ├── index.css           # 全局变量与基础样式（含深色模式）
    ├── api/
    │   ├── client.ts       # fetch 封装、baseURL、错误处理（统一带 Cookie）
    │   ├── auth.ts         # B 站扫码登录、当前用户、退出
    │   ├── grammar.ts      # 语法接口：目录（/api/grammar/topics）与条目（/api/grammar）
    │   ├── vowels.ts       # 元音接口（/api/vowels）
    │   ├── consonants.ts   # 辅音接口（/api/consonants）
│   ├── ai.ts           # AI 例句生成、我的例句增删查（/api/ai/examples、/api/examples）
│   ├── settings.ts     # AI 设置（/api/settings/ai）
    │   └── vocabulary.ts   # 词库接口的类型与请求函数
    ├── auth/
    │   ├── context.ts      # AuthContext + useAuth
    │   └── AuthProvider.tsx # 启动时请求 /api/auth/me
    ├── components/
    │   ├── AccountMenu.tsx # 顶栏右侧：登录入口 / 头像 + 设置 + 退出
    │   └── AiExamples.tsx  # 语法详情页的「AI 探索新例句」区块（生成 / 保存 / 删除）
    └── pages/
        ├── Home.tsx        # 首页（条目数、元音数来自接口）
        ├── Grammar.tsx     # 语法首页：词法 / 句法两个入口，目录来自接口
        ├── GrammarCategory.tsx # 词法、句法共用的条目列表页
        ├── GrammarTopic.tsx # 语法详情页（词法、句法主题共用），目录与条目都来自接口
        ├── Vocabulary.tsx  # 词汇首页：词库系列卡片，数据来自 /api/vocabulary/series
        ├── VocabularySeries.tsx # 系列词库：按分类展示词条，底部「相关语法」可跳到对应语法页
        ├── Phonetics.tsx   # 音标（元音 / 辅音入口，数量来自接口）
        ├── Vowels.tsx      # 元音：卡片 + 播放按钮，数据来自 /api/vowels
        ├── Consonants.tsx  # 辅音：按六类分组展示，数据来自 /api/consonants（暂无音频）
        ├── Login.tsx       # B 站扫码登录（二维码 + 轮询状态）
        ├── Settings.tsx    # 用户设置：配置 DeepSeek API Key（只显示末 4 位）
        ├── NotFound.tsx    # 404
        └── Page.module.css # 各页面共用样式
```

## 页面路由

| 路径 | 页面 |
|------|------|
| `/#/` | 首页 |
| `/#/login` | B 站扫码登录（已登录时显示当前账号） |
| `/#/settings` | 用户设置：配置 DeepSeek API Key（需登录，未登录会跳到登录页并回跳） |
| `/#/grammar` | 语法（词法 / 句法两个入口） |
| `/#/grammar/word` | 词法 · 13 个条目（全部已上线） |
| `/#/grammar/:category/:topic` | 语法详情，`category` 为 `word` / `syntax`，`topic` 为 `noun`、`tenses`、`sentence`、`relative-clauses`、`adverbial-clauses`、`noun-clauses`、`subjunctive`、`inversion`、`cleft`、`ellipsis`、`reported-speech`、`questions-negation` 等 |
| `/#/grammar/word/noun` | 名词语法（5 个主题） |
| `/#/grammar/word/articles` | 冠词语法（5 个主题） |
| `/#/grammar/syntax` | 句法 · 10 个条目（全部已上线） |
| `/#/grammar/syntax/sentence` | 句子成分与基本句型（7 个主题：五种基本句型、主谓语、表语、宾语、宾补、定状、成分划分） |
| `/#/grammar/syntax/relative-clauses` | 定语从句（9 个主题：先行词与关系词、关系代词、关系副词、that/which、介词提前、限制性、一致性、as、易错辨析） |
| `/#/grammar/syntax/adverbial-clauses` | 状语从句（10 个主题：时间、地点、条件、原因、目的与结果、让步、比较方式、省略简化、易错辨析） |
| `/#/grammar/syntax/noun-clauses` | 名词性从句（10 个主题：入门、that、whether/if、连接代词、连接副词、主语、宾语、表语、同位语、与定语从句辨析） |
| `/#/grammar/syntax/subjunctive` | 虚拟语气（10 个主题：入门、与现在/过去/将来相反、混合与倒装、wish、as if、建议类、固定句型、易错辨析） |
| `/#/grammar/syntax/inversion` | 倒装（9 个主题：入门、完全倒装、否定词开头、only 开头、so/neither、虚拟条件倒装、让步倒装、so...that 倒装、易错辨析） |
| `/#/grammar/syntax/cleft` | 强调句（9 个主题：入门、构成、时态一致、否定疑问、not until、what 强调、与定语从句辨析、其它强调手段、易错辨析） |
| `/#/grammar/syntax/ellipsis` | 省略与替代（10 个主题：入门、谓语省略、主宾省略、不定式与 to、状语从句省略、定语从句省略、do so、so/not、one/that、易错辨析） |
| `/#/grammar/syntax/reported-speech` | 直接引语与间接引语（10 个主题：入门、时态后移、人称指示词、时间地点、陈述句、疑问句、祈使句、特殊句式、不变时态、易错辨析） |
| `/#/grammar/syntax/questions-negation` | 疑问句与否定句（10 个主题：入门、一般疑问句、特殊疑问句、反义疑问句、选择与否定疑问、否定构成、否定词、否定转移、特殊否定结构、易错辨析） |
| `/#/phonetics` | 音标 |
| `/#/phonetics/vowels` | 元音（20 个，来自 `/api/vowels`） |
| `/#/phonetics/consonants` | 辅音（28 个，来自 `/api/consonants`，按六类分组） |
| `/#/vocabulary` | 词汇 · 词库系列（6 个：日期数字单位、计算机、动物、不规则动词、短语动词、介词搭配） |
| `/#/vocabulary/:seriesId` | 系列词库，如 `irregular-verbs`（不规则动词 120）、`phrasal-verbs`（短语动词 80）、`preposition-collocations`（介词搭配 60） |

## 数据来源

- **语法**：`GET /api/grammar/topics` 返回大类（词法 / 句法）、主题、每个主题已收录的节数；`GET /api/grammar?topic=xxx` 返回该主题的条目（标题、要点、例句）。目录文案、导语、条目全部存在 MySQL，前端不写死任何一条
- **元音**：`GET /api/vowels` 返回音标、单元音/双元音分类、音频文件名、主例词、发音要点与补充例词
- **辅音**：`GET /api/consonants` 返回音标、六类分组（爆破音/摩擦音/破擦音/鼻音/边音/半元音）、主例词、发音要点与补充例词；音频字段暂为空，页面不显示播放按钮
- **词汇**：系列列表来自 `/api/vocabulary/series`，系列详情来自 `/api/vocabulary/series/{id}`，词条按 `category` 分组渲染。四个「用法型」系列的 `related` 会指向对应语法页——不规则动词 → 时态/被动/非谓语/虚拟语气，短语动词 → 动词基础/介词，介词搭配 → 介词/动词基础/形容词；语法页底部的「相关词库」由 `/api/vocabulary/related?topic=xxx` 反查得到
- **用户设置**：`/#/settings` 读写 `/api/settings/ai`。后端只返回「是否已配置 + 末 4 位 + 更新时间」，明文 Key 不下发；未登录会跳 `/#/login`，登录成功后回跳设置页
- **AI 例句**：语法/词法详情页的「例句」下面有「AI 探索新例句」区块（`src/components/AiExamples.tsx`），调 `POST /api/ai/examples` 生成 3 条，用户逐条点「保存」才写入 `POST /api/examples`；「我的例句」列表来自 `GET /api/examples?sectionId=`，可删除。未登录显示登录入口，未配置 Key 时提示并给出去设置页的链接
- 都走 `src/api/client.ts` 的 `apiGet` / `apiPut` 等封装，统一处理 baseURL、非 2xx 和网络错误，并带上会话 Cookie；页面都有加载中 / 失败重试 / 空数据三种状态
- 首页和音标页只额外取「条目数 / 元音数 / 辅音数」做展示，接口挂了会退化成不带数字的文案，不挡住入口

## 约定

- **样式**：组件级样式一律用 `*.module.css`，全局只保留 `index.css` 里的变量和基础排版。
- **路由**：用 `HashRouter`（地址形如 `/#/grammar`），刷新子页面不会 404，静态托管也不依赖服务端 rewrite；哪天服务端能统一 rewrite，再换成 `BrowserRouter`。
- **新增页面**：在 `src/pages/` 下建组件，再到 `App.tsx` 的 `<Routes>` 里注册，并在 `navItems` 中加导航项。
- **音频**：发音文件放 `public/audio/`，代码里用 `${import.meta.env.BASE_URL}audio/文件名` 拼路径，换部署子路径时不用改代码。播放共用一个 `<audio>`，同一时间只播一条，再次点击同一条即停止。
- **部署**：对外只部署这一个前端站点（`npm run build` 后把 `dist/` 交给 Nginx，见 [deploy/README.md](../deploy/README.md)），默认在站点根路径；若挂到子路径（例如 `https://example.com/englishlearn/`），在 `vite.config.ts` 里设置 `base: '/englishlearn/'`。GitHub Pages 那套静态站已下线，相关入口页和脚本都已删除。

## 音频校验

发音文件可以用 DSH 的 `audio` MCP 插件（`~/.dsh/tools/audio-mcp/`）检查：

- `analyze_vowel` —— 时长、分段、基频、首尾 F1/F2 估计
- `compare_vowels` —— 按段与语料库做 MFCC + DTW 匹配，回答"这段听起来像哪个元音"
- `render_spectrogram` —— 输出 0–3.5 kHz 频谱图便于肉眼确认滑音

判读要点：单元音应当是**单段**连续发声；双元音应当是**一条**连续的音，中间不应有 >100 ms 的静音，F1/F2 按音标方向移动（闭口双元音 `/eɪ/ /aɪ/ /ɔɪ/` 的 F2 上升；央化双元音 `/ɪə/ /eə/ /ʊə/` 的 F2 下降；`/aʊ/ /əʊ/` 的 F2 也下降）。注意后元音（/ɔ/、/o/）的 F1 与 F2 常常并成一个宽峰，`analyze_vowel` 的 `start_peaks`/`end_peaks` 会因此把 F3 当成第二个峰——这时以频谱图为准。

还要看**起始**：如果片头出现 2–4 kHz 能量占比很高的短促爆发，说明清辅音（/k/、/t/、/h/）的除阻被裁进来了，听起来会像"咔 + 元音"。`trim_encode.py` 默认按**起音（voicing onset）**裁剪而不是按能量，会自动切掉清辅音起始。

> 2026-11 校验结论：双元音文件原本都是"两段式"——把 IPA 的两个成分分开读，中间夹 130ms 静音。
>
> - `vowel_ay.mp3`：原为 "e" + "ɪ" 两段（DTW 匹配 /e/ 9.1、/ɪ/ 5.7），已用 edge-tts（en-US-GuyNeural，-10% 语速）重生成为 0.48s 单段。
> - `vowel_ai.mp3`：原为两段（0.01–0.50s + 0.63–1.20s，第二段匹配 /ɪ/ 5.26），已重生成 0.41s 单段，F1 656→426、F2 1172→2242（+1070）。
> - `vowel_oy.mp3`：原为两段（第一段匹配 /ɔː/ 12.08、第二段 /ɪ/ 4.07），已用 edge-tts 读 "oy" 重生成 0.34s 单段。
> - `vowel_au.mp3`（/aʊ/）、`vowel_ou.mp3`（/əʊ/）、`vowel_ia.mp3`（/ɪə/）、`vowel_ea.mp3`（/eə/）、`vowel_ua.mp3`（/ʊə/）：原均为两段，已用 **en-GB-RyanNeural**（英式男声）按 cow / O / ear / air / tour 重新生成。
> - 二次修正：`/aʊ/` 的 "cow" 与 `/ʊə/` 的 "tour" 首版把清辅音除阻留在了片头（起始高频 46% / 50%），改用按起音裁剪后降到 19% / 13%，时长 0.36s / 0.29s；`/eə/` 同样处理（29% → 17%）。注意 TTS 会把 "ow" 读成 /oʊ/（与 "O" 的 DTW 只有 2.8），所以 /aʊ/ 必须用 "how"/"cow" 这类词取元音。
> - `/ʊə/` 三次修正：Ryan 读的 "tour" 已并入 /ɔː/（F1 402→422，几乎没有滑动），改用 **en-GB-ThomasNeural** 以 -40% 语速重读 "tour"，F1 391→512（/ʊ/→/ə/ 的开口度变化）。其余音色（Sonia / William / Ryan）的 "tour""sure" 都测过，F1 基本不动，只有 Thomas 保留了可听的央化滑动。
> - `/ʊə/` 四次修正：原版只有 0.31s，偏短。TTS 语速被钳制在 -50%，再慢也不会更长；改用 librosa 相位声码器做**保音高时间拉伸**（1.39×），时长 0.31s → 0.55s，F1 仍为 391→531，起音干净（起始高频 6%）。拉伸脚本思路：`librosa.effects.time_stretch(y, rate=0.72)`，再走 `trim_encode.encode_mp3`。
>
> 至此 8 个双元音全部是单段连续发音。注意音源混用：`/eɪ/ /aɪ/ /ɔɪ/` 用美式（Guy），`/əʊ/ /ɪə/ /eə/` 用英式 Ryan，`/aʊ/` 用英式 Ryan、`/ʊə/` 用英式 Thomas——因为 `/ɪə/ /eə/ /ʊə/` 是英式央化双元音，美式会读成带 r 的 /ɪr/ /er/ /ʊr/。另外 `/ʊə/` 在现代英音里正并入 `/ɔː/`，这是它最难取到干净滑音的原因。
