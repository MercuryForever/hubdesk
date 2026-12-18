# Hubdesk · 个人工作中枢

面向开发者的本地优先个人工作中枢：待办、笔记、日历、项目记忆与多设备同步，人与 AI 与机器互通，部署在 GitHub Pages，所有数据默认存放在浏览器本地，可通过自己的 GitHub 私有仓库在多设备间同步。

线上地址：<https://mercuryforever.github.io/hubdesk/>

> Hubdesk 由 [Mercury](https://github.com/MercuryForever) 原创开发，基于 [Apache-2.0](./LICENSE) 开源，欢迎 fork 部署自己的实例。再发布或衍生时请保留 `LICENSE` 与 [`NOTICE`](./NOTICE) 中的署名与出处；原仓库：<https://github.com/MercuryForever/hubdesk>

## 功能

- **待办**：快速录入，支持 `@项目`、`!high / !medium / !low` 优先级、`今天 / 明天 / 后天 / 周X / YYYY-MM-DD` 日期解析；按项目与完成状态管理。
- **项目**：为每个项目维护共享记忆——概览（readme）、计划（plan）、当前进度（status）、按时间追加的进展（log）与资料（note）；支持搜索、标签、Markdown 编辑/预览、Vim 键位，以及一键复制供 agent 读取的精简上下文。
- **Agent 接入（CLI / MCP / Muse）**：独立的 `cli/` 目录提供零依赖命令行与 stdio MCP server，`integrations/muse/` 提供 Muse 专用 helper 与 Skill；不同 agent 可以“一句话”把 README/计划/进度/资料上传到工作台，或查询工作台资料继续推进项目，与网页端共用同一数据仓库，详见 [`cli/README.md`](./cli/README.md) 与 [`integrations/muse/README.md`](./integrations/muse/README.md)。
- **Agent 互通层（M6）**：跨 agent 共享记忆与任务交接。记忆按名称分层（软约束）：`public-memory` 对所有 agent 开放、`muse-shared-memory` 为两个 Muse 私有共享、`ll-memory` / `fm-memory` 为各自单独记忆（互读不可写）；统一规范《Hubdesk Agent 规范 v1》存放在 public-memory，临时 AI 用一页启动卡按需接入。设计见 [`docs/m6-agent-interop.md`](./docs/m6-agent-interop.md)。
- **Agent 收件箱**：agent 注册/心跳、定向消息与任务交接（message / question / task / handoff），支持 ack、claim 认领租约、done、reply 与广播；CLI、MCP、Muse helper 三端协议一致，异步拉取，配合定时轮询发现新消息。
- **Agents 视图**：网页端只读查看 agent 名册、在线状态推断与收件箱交接记录，可按状态/agent 过滤；不回写数据仓库。
- **工作台易读接口**：`overview` / `today` / `todos` / `notes` / `events` / `norms` 紧凑只读命令（CLI / MCP / helper 均有），agent 无需拉原始 JSON 即可了解工作台全貌，省 token。
- **快速记录**：全局快速记录弹窗（`Ctrl/⌘ + Shift + K`、移动端顶部按钮或命令面板），支持待办（可多行批量）、笔记（首行标题 + `#标签`）、书签（自动识别链接与 `@分类`）、日程（自然语言日期与时间，如 `明天 14:30`），带实时解析预览。
- **笔记**：Markdown 编辑与预览（CodeMirror 6 + marked + DOMPurify），标签与搜索，支持 Vim 键位。
- **书签导航**：收藏常用网站，按分类管理。
- **日历**：月历视图、日程增删改（颜色 / 时间段 / 描述），并联动展示当日到期待办。
- **工具箱**：9 个本地开发工具——JSON 格式化、Base64、URL 编解码、时间戳转换、JWT 解码、正则测试、哈希（SHA-1/256/512）、UUID / 密码生成、命名风格转换。
- **素材库**：管理代码片段、Prompt、模板与常用命令；支持标签、类型筛选、收藏、搜索、一键复制，以及多选本地文本/代码文件批量导入（自动识别语言并过滤二进制与超大文件）。
- **数据备份**：设置页可将全部本地数据（含项目、项目资料与删除记录，不含同步令牌与界面偏好）导出为单个 JSON 文件；导入支持按 `id + updatedAt`「合并导入」或确认后「覆盖还原」，兼容旧版备份。
- **PWA 离线**：提供 Web App Manifest、应用图标与 Service Worker；应用外壳预缓存，断网或安装为独立应用时仍可打开并使用本地数据，联网后自动继续同步。
- **效率体验**：命令面板（`Ctrl/⌘ + K`）全局搜索项目、项目资料与快捷操作、`G + 字母` 序列快捷键、深浅色主题、响应式侧栏；移动端底部保留待办 / 项目 / 笔记 / 日历四个主入口，其余功能收进“更多”。

## 技术栈

- **前端**：React 19 + TypeScript + Vite + Tailwind CSS v4
- **本地存储**：IndexedDB（Dexie）
- **状态管理**：Zustand
- **编辑器**：CodeMirror 6（含 `@replit/codemirror-vim`）
- **命令面板**：cmdk
- **Markdown**：marked + DOMPurify
- **图标**：lucide-react
- **Agent 接入**：零依赖 Node.js ESM CLI + stdio MCP server（`cli/`）、Muse helper（`integrations/muse/`，Python 标准库）
- **部署**：GitHub Actions + GitHub Pages

## 本地开发

```bash
npm install
npm run dev        # 启动开发服务器，默认 http://localhost:5173
npm run build      # 类型检查并构建单文件产物 dist/index.html
npm run preview    # 预览生产构建
```

> `npm run build` 会通过 `scripts/inline.mjs` 将 JS/CSS 全部内联进 `dist/index.html`，因此构建产物是单个自包含 HTML，可直接双击离线打开。源码根目录的 `index.html` 不能直接双击，需通过开发服务器或构建产物访问。

## 多设备同步

同步基于 **GitHub 私有数据仓库**，本地优先：本地 IndexedDB 是主存储，同步在后台增量进行。

1. 新建一个**私有**仓库（例如 `your-data-repo`），不要复用代码仓库。
2. 创建 fine-grained PAT：Repository access 仅选择该数据仓库，权限中把 **Contents** 设为 **Read and write**。
3. 在应用内「设置」页填写用户名、仓库名、分支与令牌，点击「保存并测试连接」。

安全与机制说明：

- 令牌仅保存在当前浏览器的 `localStorage`，不会写入代码、构建产物或同步仓库；可随时在设置页清除。
- 数据存放在数据仓库的 `data/` 目录，共 10 个 JSON 文件：`todos.json`、`projects.json`、`projectDocs.json`、`notes.json`、`bookmarks.json`、`events.json`、`assets.json`、`tombstones.json`，以及 agent 互通层的 `agents.json`（注册表）与 `messages.json`（收件箱）。项目与项目资料也可由 `cli/` 直接读写同一数据仓库，网页端下次同步自动合并；`agents.json` / `messages.json` 由 agent 工具写入，网页端 Agents 视图只读拉取、不参与同步合并，避免回写覆盖。
- 推送通过 GitHub Git Data API 批量提交（blob → tree → commit → ref）；空仓库首次同步会自动通过 Contents API 初始化首个提交。
- 合并按条目 `id` 与 `updatedAt` 取较新版本（同时间戳用稳定序列化结果决定），删除通过 tombstone 记录跨设备传播；远端分支更新导致冲突时自动重拉重试。
- 修改后约 2.5 秒、每分钟、启动及切回页面时自动同步，也可在侧栏或设置页手动触发。
- 本地数据按来源（协议 / 域名 / 端口）隔离：`file://`、`http://localhost:5173` 与 GitHub Pages 之间数据互不互通，正式使用请以线上站点或固定开发地址为准。

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl/⌘ + K` | 打开 / 关闭命令面板 |
| `Ctrl/⌘ + Shift + K` | 打开 / 关闭快速记录 |
| `G` 然后 `T` | 前往待办 |
| `G` 然后 `P` | 前往项目 |
| `G` 然后 `N` | 前往笔记 |
| `G` 然后 `B` | 前往书签导航 |
| `G` 然后 `C` | 前往日历 |
| `G` 然后 `K` | 前往工具箱 |
| `G` 然后 `A` | 前往素材库 |
| `G` 然后 `E` | 前往 Agents |
| `G` 然后 `S` | 前往设置 |
| `Enter` | 在待办输入框快速创建 |
| `Esc` | 关闭弹窗 / 命令面板 |

## 项目结构

```text
src/
├── components/          # 布局、命令面板、快速记录、快捷键弹窗、Markdown 编辑器与项目组件等
├── pages/               # 待办 / 项目 / 项目详情 / 笔记 / 书签 / 日历 / 工具箱 / 素材库 / Agents / 设置
├── lib/
│   ├── db.ts            # Dexie 数据库与删除（tombstone）helper
│   ├── types.ts         # 数据模型
│   ├── date.ts          # 日期工具
│   ├── quickAdd.ts      # 待办 / 笔记 / 书签 / 日程快速输入解析
│   ├── projects.ts      # 项目与项目文档的增删改、上下文生成
│   ├── agents.ts        # Agents 视图只读拉取（名册与收件箱）
│   ├── backup.ts        # 备份导出、校验与合并 / 覆盖导入
│   ├── pwa.ts           # Service Worker 注册
│   └── sync/            # 同步层：集合注册表、GitHub 适配器、合并、引擎、调度与配置
├── store/               # Zustand 状态（UI 与同步状态）
└── main.tsx / App.tsx   # 入口与路由（HashRouter）
cli/                     # 零依赖 CLI + MCP server，供 agent 读写项目记忆、收件箱与易读接口（见 cli/README.md）
integrations/muse/       # Muse 专用 helper + Skill（共享记忆 / 收件箱 / 易读接口）
docs/                    # M6 Agent 互通层设计与开发历史
public/                  # PWA 清单、Service Worker 与应用图标
scripts/inline.mjs       # 构建后内联 JS/CSS 为单文件
.github/workflows/deploy.yml  # 推送 main 自动构建并部署 GitHub Pages
```

## 部署

推送 `main` 分支即触发 GitHub Actions 自动执行 `npm ci && npm run build` 并部署到 GitHub Pages（仓库 Settings → Pages 的 Source 需设为 GitHub Actions）。Vite 使用相对路径 `base: './'`，配合 `HashRouter`，无需额外的 SPA 回退配置。

## 路线图

- [x] M0 脚手架与 GitHub Pages 自动部署
- [x] M1 本地 MVP：待办、笔记、书签、命令面板、快捷键、深色模式
- [x] M2 多设备同步：GitHub 数据仓库、合并与冲突处理
- [x] M3 日历、工具箱、素材库
- [x] M4 PWA 离线、快速记录增强、导入 / 导出备份
- [x] M5 项目记忆模块与 Agent 接入（CLI / MCP / Skill）
- [x] M6 Agent 互通层：记忆分层与规范 v1、Muse 双账号共享记忆、agent 收件箱与任务交接、工作台易读接口、cli/MCP 对齐、网页端 Agents 视图、定时轮询（设计稿见 [`docs/m6-agent-interop.md`](./docs/m6-agent-interop.md)）
- [ ] 长期：临时信息互通与阅后即焚（加密/TTL）、同步延迟优化、Windows「另存为」挂载保存会话记忆

## 许可证

Hubdesk 基于 [Apache License 2.0](./LICENSE) 开源，版权归 Mercury 所有。你可以自由使用、复制、修改与再发布，包括部署自己的实例；条件是保留版权声明、`LICENSE` 全文与 [`NOTICE`](./NOTICE) 中的署名出处（Apache-2.0 第 4 条），修改过的文件需注明已做修改。

「Hubdesk」名称与图标不在 Apache-2.0 授权范围内（第 6 条）。Fork 或镜像请勿自称原创，建议在你的仓库显著位置标注为 fork/镜像并链接回原仓库 <https://github.com/MercuryForever/hubdesk>，方便访客溯源。
