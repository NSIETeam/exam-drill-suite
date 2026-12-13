# exam-drill-suite

三套刷题站共用一个代码库的 monorepo。纯静态前端，零构建依赖：ES Module + 原生 CSS，浏览器直接跑。

| app | 目录 | 内容 | 账号与数据 |
|---|---|---|---|
| 济题 · 济南期末真题 | `apps/jinan-exam` | 济南小初高期末真题，按学段 / 年级 / 学科 / 区县 / 学年 / 学期筛 | 微信登录，云端数据库 |
| 小升初密考刷题班 | `apps/jinan-mikao` | 稼轩 / 海川 / 济南外国语 / 振声四大名校密考真题与模拟卷，限时模考 | 微信登录，云端数据库 |
| 导引刷题班（高思） | `apps/gaosi-daoyin` | 《高思竞赛数学导引》三～六年级 96 讲，按讲按篇刷题 | 免登录，数据在本机 IndexedDB |

线上地址：
- 济题 https://jinan-exam-drill.app.workbuddy.host/?sharecode=TFPBWC444H
- 密考 https://jinan-mikao-drill.app.workbuddy.host/?sharecode=YERY5QUJPO
- 导引 https://gaosi-daoyin-drill.app.workbuddy.host/?sharecode=VF77WDGQ3A

## 目录结构

```
shared/                  共享基座（三个 app 共用，改一处全部生效）
  css/base.css           基础样式（三个 app 的公共部分）
  js/core/util.js        通用工具：转义、提示、判分、选项渲染等
  js/core/imageViewer.js 看原卷某一页的弹层
  js/core/pdf.js         PDF 取文字 / 整页转图 / 分段 / 抠 JSON
  js/cloud/client.js     云服务客户端工厂
  js/cloud/auth.js       微信 / WorkBuddy 登录与会话恢复
  js/cloud/demoStore.js  试玩模式的本机存储
  js/cloud/demoBanner.js 试玩模式提示条
  js/cloud/parse.js      AI 拆题引擎（调用大模型、归一化、去重、错误翻译）
  vendor/                pdf.js、pdf worker、云 SDK、二维码库（本地副本，不依赖 CDN）
apps/
  jinan-exam/            济题：config / api / 各页面
  jinan-mikao/           密考：同上 + 名校维度、限时模考
  gaosi-daoyin/          导引：本机存储（idb + store）、讲次目录、身份与备份
scripts/
  build.mjs              组装 dist/<app>/，自包含、可直接发布
  verify.mjs             静态校验：HTML 资源、ES Module import 路径是否都存在
  smoke.py               无头浏览器冒烟：逐路由收集控制台错误与失败请求
docs/                    原始交付包里的说明文档
```

每个 app 里指向共享层的文件（`js/util.js`、`js/cloud.js`、`js/auth.js`、`js/demoStore.js`、`js/parse.js` 等）都是**几行转发代码**：真正的实现在 `shared/`，app 文件只负责注入本 app 的配置（云端 endpoint、登录发布地址、本机存储 key 前缀、拆题提示词）。这样页面里的 `import` 路径一行都不用改。

## 开发

必须走 http 服务，不能双击 index.html（ES Module 的限制）：

```bash
python3 -m http.server 8000 --directory apps/jinan-exam   # 源码直跑，改共享层立即生效
```

## 构建与校验

```bash
node scripts/build.mjs            # 全部 app → dist/<app>/
node scripts/build.mjs jinan-exam # 只构建一个
node scripts/verify.mjs           # 断链检查（源码 + dist）
python3 scripts/smoke.py --routes "#/,#/papers,#/wrongbook" dist/jinan-exam
python3 scripts/shots.py /tmp/shots dist/jinan-exam --routes "#/,#/papers" --sizes desktop,mobile
```

`dist/<app>/` 是自包含目录：共享层被拷进该目录，源码里的 `../../shared/` 会按文件深度改写成正确的相对路径。发布时把 `dist/<app>` 当作站点根目录即可（微信登录只认发布域名，分享链接是根路径，所以不能直接发布仓库根目录）。

## 发布：必须覆盖原应用，不能新建

云服务对 Origin 做**精确匹配校验**。实测把请求的 Origin 换成任意新域名，`paper_grade_counts` / `papers` 直接返回
`403 access_denied: the request origin is not allowed for this client`——题库、练习记录、排行榜、登录全部不可用。

所以：

- **不能**从一个新的目录发布（会新建应用、拿到新域名，新站是废的）。
- 必须从**原来发布这三个站的那个工程目录**覆盖发布，域名和 sharecode 才会保留。
- 覆盖后 `apps/*/js/config.js` 里的 `PUBLISHED_URL` 不用改（域名没变）；只有拿到新 sharecode 时才需要同步。

## 布局

- 顶部横向导航（纯 CSS 实现，`index.html` 的 DOM 与 `app.js` 的路由逻辑都没动），内容区居中限宽 1200px。
- 移动端（≤760px）：品牌 + 用户一行，导航横向滑动一行；筛选、列表、按钮全部单列铺满。
- 视觉统一：颜色全部走 `:root` 变量（`--brand*` / `--chip-bg` / `--row-hover` / `--notice-bg` 等），业务样式里不要写死色值。
- 首页统一结构：紧凑引导条 → 我的数据 → 入口区（`.entry-grid` / `.entry-card`）→ 列表。


## 还没共享的部分

视图层（`js/views/*`）、`api.js`、`app.js` 目前各 app 独立。原因是它们的差异是业务字段级的：济题按「学段 / 年级 / 区县 / 学期」，密考按「名校 / 年份 / 类型」，导引按「讲次 / 篇」。要合并得先把试卷元数据抽象成配置项，属于下一步的活，合并后必须完整回归（刷题、错题本、排行榜都要过一遍）。

## 注意事项

- `apps/*/js/config.js` 里的 `endpoint` / `publishableKey` 是前端公开配置（服务端按 Origin 校验），可以进仓库；真正的密钥在云端，不在这里。
- 微信登录只接受 `PUBLISHED_URL` 里的发布域名，本地预览地址点登录会被送回发布地址。
- 导引的云 SDK 走 CDN，断网时「AI 一键拆题」会自动退回「复制提示词 → 粘贴到任意 AI → 贴回 JSON」的手动流程。
- 导引不带题库，需要在「题库管理」里逐讲上传 PDF 或扫描图。
