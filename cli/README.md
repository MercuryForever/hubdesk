# WorkDesk CLI / MCP

让不同 agent 用一句话读写你在 WorkDesk 里的项目记忆（概览 `readme`、计划 `plan`、进度 `status`、进展 `log`、资料 `note`）。数据与网页端共用同一个 GitHub 私有数据仓库里的 `data/projects.json` 与 `data/projectDocs.json`，网页端同步后即可看到。

- `cli/workdesk.mjs`：命令行工具，适合终端、脚本与支持 shell 的 agent。
- `cli/mcp.mjs`：零依赖 stdio MCP server，适合 Claude Code、Codex CLI 等支持 MCP 的 agent。
- `cli/core.mjs`：共用实现（GitHub Contents API、base64 编解码、乐观并发 sha 冲突自动重试）。
- 零外部依赖，只需要 Node.js 18+。

## 配置

CLI 读取数据仓库位置的顺序：环境变量 → `~/.workdesk/config.json`（可用 `WORKDESK_CONFIG` 指定其它路径）→ `gh auth token`。

```bash
# 写入本机配置（不含令牌）
node cli/workdesk.mjs config set owner MercuryForever
node cli/workdesk.mjs config set repo workbench-data
node cli/workdesk.mjs config set branch main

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

## 接入 agent

### 方式一：MCP（推荐）

在 agent 的 MCP 配置中加入（以 Claude Code / Codex CLI 等使用的 `mcpServers` 格式为例）：

```json
{
  "mcpServers": {
    "workdesk": {
      "command": "node",
      "args": ["G:/gitProject/workdesktop/cli/mcp.mjs"],
      "env": {
        "WORKDESK_OWNER": "MercuryForever",
        "WORKDESK_REPO": "workbench-data",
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

- 项目文件：`data/projects.json`（`{ version: 1, items: Project[] }`）与 `data/projectDocs.json`（`{ version: 1, items: ProjectDoc[] }`）。
- 更新 `data/projectDocs.json` 时遵循 `updatedAt` 较新者覆盖；CLI 写入后网页端下次同步自动拉取合并。
- 同一文件并发写：GitHub Contents API 返回 sha 不匹配（409 / 422）时自动重新读取、重放修改并重试，最多 4 次；`log` 只追加独立条目，不会丢别人的进展。
- 项目资料删除在后端使用 tombstone（与网页端一致）；CLI 只负责新增与更新，不提供删除命令。

## 本地测试

测试使用本地 HTTP 服务器模拟 GitHub Contents API，不会访问或写入真实仓库：

```bash
cd cli
npm test
```

覆盖：初始化项目、更新文档、追加进展、读取上下文、搜索、并发写冲突重试，以及 `mcp.mjs` 的 `initialize` / `tools/list` / `tools/call` stdio 流程。
