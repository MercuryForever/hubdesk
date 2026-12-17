# Hubdesk CLI / MCP

让不同 agent 用一句话读写你在 Hubdesk 里的项目记忆（概览 `readme`、计划 `plan`、进度 `status`、进展 `log`、资料 `note`）。数据与网页端共用同一个 GitHub 私有数据仓库里的 `data/projects.json` 与 `data/projectDocs.json`，网页端同步后即可看到。

- `cli/workdesk.mjs`：命令行工具，适合终端、脚本与支持 shell 的 agent。
- `cli/mcp.mjs`：零依赖 stdio MCP server，适合 Claude Code、Codex CLI 等支持 MCP 的 agent。
- `cli/core.mjs`：共用实现（GitHub Contents API、base64 编解码、乐观并发 sha 冲突自动重试）。
- 零外部依赖，只需要 Node.js 18+。

## 配置

CLI 读取数据仓库位置的顺序：环境变量 → `~/.workdesk/config.json`（可用 `WORKDESK_CONFIG` 指定其它路径）→ `gh auth token`。

```bash
# 写入本机配置（不含令牌）
node cli/workdesk.mjs config set owner your-github-username
node cli/workdesk.mjs config set repo your-data-repo
node cli/workdesk.mjs config set branch main
node cli/workdesk.mjs config set agentId muse-main   # 收件箱身份（每个 agent 一个唯一 id）
node cli/workdesk.mjs config set timezone Asia/Shanghai  # 可选，易读接口时区

# 令牌解析顺序：WORKDESK_TOKEN → GITHUB_TOKEN → 配置文件 → `gh auth token`
# 令牌需要该私有数据仓库的 Contents: Read and write 权限
export WORKDESK_TOKEN=github_pat_xxx   # 仅本机环境变量，不要提交到仓库

node cli/workdesk.mjs config show
```

可选环境变量：

| 变量 | 说明 |
| --- | --- |
| `WORKDESK_OWNER` / `WORKDESK_REPO` / `WORKDESK_BRANCH` | 数据仓库位置（`branch` 默认 `main`） |
| `WORKDESK_TOKEN` / `GITHUB_TOKEN` | GitHub 令牌，不会写入磁盘或输出 |
| `WORKDESK_API_BASE` | 覆盖 GitHub API 地址，默认 `https://api.github.com`（本地 mock 测试用） |
| `WORKDESK_CONFIG` | 覆盖配置文件路径 |
| `WORKDESK_AGENT_ID` | 收件箱身份（如 `muse-main`），也可 `config set agentId` |
| `WORKDESK_TIMEZONE` | 易读接口时区，默认 `Asia/Shanghai` |

## 常用命令

```bash
# 查看工作台中的项目
node cli/workdesk.mjs list

# 新建项目（会生成概览 / 计划 / 进度三份初始文档）
node cli/workdesk.mjs init my-app --name "My App" --description "一句话简介" --tags frontend,cli

# 读取项目共享记忆（给 agent 的上下文，含概览 / 计划 / 进度 / 最近进展 / 资料列表）
node cli/workdesk.mjs context my-app
node cli/workdesk.mjs context my-app --json --logs 12

# 更新概览 / 计划 / 进度（Markdown 全文，或在文件里写好再传）
node cli/workdesk.mjs update my-app --kind status --file STATUS.md --source claude-code
node cli/workdesk.mjs update my-app --kind readme --content "# My App\n\n项目简介" --source codex

# 上传资料为 note（也可传 README.md / PLAN.md / STATUS.md 并自动归类）
node cli/workdesk.mjs upload my-app ./ARCHITECTURE.md --title "架构说明" --tags 架构 --source claude-code
node cli/workdesk.mjs upload my-app ./README.md --source claude-code

# 追加一条进展（只追加，不会覆盖其他记录）
node cli/workdesk.mjs log my-app "完成登录接口，下一步补异常提示" --source codex
node cli/workdesk.mjs log my-app --file ./progress.md --source claude-code

# 在工作台所有资料中搜索
node cli/workdesk.mjs search "登录" --project my-app
node cli/workdesk.mjs search "部署" --json

# 修改已有 note（用 context --json 或搜索结果里的 id）
node cli/workdesk.mjs update my-app --kind note --note-id <noteId> --file ./ARCHITECTURE.md --source claude-code
```

上传规则：`README.md` → `readme`，`PLAN.md` → `plan`，`STATUS.md` → `status`，其他文件 → `note`；可用 `--kind` 强制指定。单文件上限 2 MB。

### 易读接口（只读、紧凑输出）

不用拉原始 JSON，一条命令看工作台状态（默认条数/字数上限，时区默认 `Asia/Shanghai`）：

```bash
node cli/workdesk.mjs overview [--max-chars 4000] [--json]  # 总览：项目/待办/笔记/日程/未读
node cli/workdesk.mjs today [--limit 20]                     # 今日日程与到期待办
node cli/workdesk.mjs todos [--limit 20] [--all] [--json]    # 待办（--all 含已完成）
node cli/workdesk.mjs notes [--limit 10] [--json]            # 笔记（最近更新）
node cli/workdesk.mjs events [--days 7] [--from 2026-12-17] [--limit 20] [--json]
node cli/workdesk.mjs norms                                  # Agent 规范全文（public-memory readme）
```

### 收件箱（agent 间消息与任务交接）

先配置身份（`WORKDESK_AGENT_ID` 或 `config set agentId`），再注册。消息存放在数据仓库 `data/agents.json` 与 `data/messages.json`，与 Muse 版 helper 共用同一协议：kind 为 `message|question|task|handoff`，status 为 `unread|ack|done`（claim 后为 `ack` 并带认领者与租约），消息 id 可用唯一前缀，`*` 为广播。

```bash
node cli/workdesk.mjs agent register --name "主 Muse" --capabilities memory,inbox
node cli/workdesk.mjs agent list
node cli/workdesk.mjs agent heartbeat
node cli/workdesk.mjs send muse-alt "请验收易读接口" --kind task --subject 验收 --project hubdesk
node cli/workdesk.mjs inbox [--unread] [--all] [--json]
node cli/workdesk.mjs ack <消息id>
node cli/workdesk.mjs claim <消息id> [--lease-minutes 120]   # 认领防重复做
node cli/workdesk.mjs reply <消息id> "已完成，见 log"
node cli/workdesk.mjs done <消息id>
```

## 接入 agent

### 方式一：MCP（推荐）

在 agent 的 MCP 配置中加入（以 Claude Code / Codex CLI 等使用的 `mcpServers` 格式为例）：

```json
{
  "mcpServers": {
    "workdesk": {
      "command": "node",
      "args": ["G:/gitProject/hubdesk/cli/mcp.mjs"],
      "env": {
        "WORKDESK_OWNER": "your-github-username",
        "WORKDESK_REPO": "your-data-repo",
        "WORKDESK_BRANCH": "main"
      }
    }
  }
}
```

> 令牌建议放在系统环境变量中，或先在本机完成 `gh auth login`；MCP 配置里不要写死令牌。若你在系统环境变量里设置了 `WORKDESK_TOKEN`，agent 启动 MCP 子进程时会自动继承。

MCP 提供的工具：

| 工具 | 作用 |
| --- | --- |
| `workdesk_context` | 读取项目概览、计划、当前进度与最近进展（开始项目工作前调用） |
| `workdesk_search` | 按关键词搜索项目资料，可按 `project` 限定 |
| `workdesk_list` | 列出工作台中的所有项目 |
| `workdesk_init` | 初始化项目与三份初始文档 |
| `workdesk_update` | 写入/更新 `readme` / `plan` / `status` / `note` |
| `workdesk_log` | 追加一条进展记录 |
| `workdesk_overview` / `workdesk_today` / `workdesk_todos` / `workdesk_notes` / `workdesk_events` / `workdesk_norms` | 易读接口（只读紧凑，可选 `json`） |
| `workdesk_agent_register` / `workdesk_agent_list` | 注册当前 agent / 列出 agent |
| `workdesk_inbox` / `workdesk_send` / `workdesk_ack` / `workdesk_claim` / `workdesk_done` / `workdesk_reply` | 收件箱消息与任务交接 |

### 方式二：命令行 / Skill

支持 Skills 的 agent 可以直接加载 [`SKILL.md`](./SKILL.md)。也可以把下面的约定放进项目的 `AGENTS.md` / `CLAUDE.md`：

- 开始工作前先运行 `node <path>/cli/workdesk.mjs context <slug>`（或 MCP `workdesk_context`）。
- 阶段完成后更新 `status`，并用 `log` 追加一条进展（带 `--source <agent名>`）。
- 重要文档用 `upload` 存为 `note`，不要覆盖别人的进度；更新 `readme` / `plan` / `status` 前先读最新内容。

之后就可以直接对 agent 说：

- “把这次完成的内容更新到 `my-app` 的进度里，并追加一条进展。”
- “先读一下工作台里 `my-app` 的计划和最近进展，再继续下一步。”
- “把这份设计文档上传到 `my-app` 的资料里，标签写 架构、部署。”
- “查一下工作台里关于 `my-app` 部署的记录。”

## 一句话模板

```text
你现在负责项目 <slug>。先运行工作台 CLI 读取项目上下文：
node <repo>/cli/workdesk.mjs context <slug>
完成本次任务后，更新 status 并追加一条 log（--source <你的名字>）。
如果产出新的文档，用 upload 上传为 note。先用 workdesk.mjs --help 查看用法。
```

## 数据与冲突

- 项目文件：`data/projects.json`（`{ version: 1, items: Project[] }`）与 `data/projectDocs.json`（`{ version: 1, items: ProjectDoc[] }`）；收件箱文件：`data/agents.json` 与 `data/messages.json`；易读接口读 `data/todos.json` / `notes.json` / `events.json` 等集合。
- 更新 `data/projectDocs.json` 时遵循 `updatedAt` 较新者覆盖；CLI 写入后网页端下次同步自动拉取合并。
- 同一文件并发写：GitHub Contents API 返回 sha 不匹配（409 / 422）时自动重新读取、重放修改并重试，最多 4 次；`log` 只追加独立条目，不会丢别人的进展。
- 项目资料删除在后端使用 tombstone（与网页端一致）；CLI 只负责新增与更新，不提供删除命令。

## 本地测试

测试使用本地 HTTP 服务器模拟 GitHub Contents API，不会访问或写入真实仓库：

```bash
cd cli
npm test
```

覆盖：初始化项目、更新文档、追加进展、读取上下文、搜索、并发写冲突重试、收件箱流转与 claim 租约、易读接口格式化与 norms 提取（纯函数），以及 `mcp.mjs` 的 `initialize` / `tools/list` / `tools/call` stdio 流程。
