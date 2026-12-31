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

## Windows 上的 dot 收件箱守门员

用于由同一台电脑上的专用接收端登记新事件。仅支持 Node 24 或更新的兼容版本，使用内置 `node:sqlite`，无额外 npm 包。普通 `inbox` 和 MCP 仍走原协议。

### 观察与交接

从 Hubdesk 根目录运行。由部署方在启动时向守门员进程单独注入短期、最小只读权限的 `WORKDESK_GUARD_TOKEN`。不复用普通工作台配置、`gh` 或其他令牌，缺少专用凭据就退出。不要把凭据放进命令行、脚本、计划任务定义或日志。

```powershell
# 单轮，只观察。会持久记录当前所有有效未读 ID，后续启用交接时也会处理这批积压。
node cli/workdesk.mjs inbox --etag-check

# 前台循环，每 45 秒检查。可选 30–60 整秒，Ctrl+C 停止。
node cli/workdesk.mjs inbox --etag-check --loop --interval 45 --dry-run

# 只看本地计数及时间，无需网络或凭据
node cli/workdesk.mjs inbox --guard-status

# 本地持久暂停正式派发，轮询仍继续观察。已提交的启动不能撤回。
node cli/workdesk.mjs inbox --guard-pause
# 人工排障后恢复，同时给所有仍有效且已耗尽次数的事件重新分配 3 次机会
node cli/workdesk.mjs inbox --guard-resume
```

固定读取 `MercuryForever/misc-backup` 的 `main` 分支 `data/messages.json`，仅对 GitHub Contents API 做 raw GET，拒绝重定向。首轮 200 需要有效 ETag、v1 JSON 和 items 数组，响应上限 16 MiB。后续携带 If-None-Match。只收 CLI/Muse 标准小写 UUIDv4、明确发给 dot、未认领、状态 unread、类型与字段合法的消息。广播、其他收件人、重复或歧义 ID、非规范记录不交接。发送者沿用 CLI 和 Muse 的非空字符串规则，支持大小写、空格与中文，不把发送者名称视为命令或身份凭证。新快照中消失、已读或已转派的事件退出待办。304 沿用已提交的待办。守门员从不 claim、ack、reply、done 或读取数据仓的其他文件。

GET 超时 10 秒。异常时保留之前的 ETag 和事件，暂停本轮派发。轮询退避从 30 秒起至 15 分钟，403/429/503 至少等 60 秒并遵守 Retry-After，仅在 X-RateLimit-Remaining 明确为 0 时才额外等待配额重置，最长 24 小时。单轮检查失败或命令启动失败退出 1，正常、退避或已有实例在处理时退出 0。退出码只描述检查过程。

### 专用接收端

先以同一 Windows 账户准备独立的本地 Codex 接收线程。不要使用日常聊天、最近会话或云端 Dot 的 ID。接收进程必须由运行环境提供与目标 UUID 一致的 `CODEX_THREAD_ID`，请勿手工设置或代签。只有专用线程通过合成探针后才启用实际交接。

```powershell
$exe = Join-Path (Get-AppxPackage -Name OpenAI.Codex).InstallLocation 'app\resources\codex.exe'
& $exe --version
& $exe queue --help
```

#### 默认沙箱内的文件回执（显式选用）

用 Node 24.2+，接收线程应能读取本仓库的 `cli/dot-receipt.mjs`，并能写自己的专用工作区。将 `$receiverUuid` 设为该线程 UUID，`$outputs` 设为已经批准且已存在的专用 `outputs` 目录的绝对路径。只在守门员侧运行以下命令。探针与状态查询无需凭据或数据仓连接。

```powershell
# 发一次合成探针。会触发本地排队，可能产生模型用量
node cli/workdesk.mjs inbox --guard-probe --handoff --thread $receiverUuid --codex-exe $exe --receipt-dir $outputs

# 等接收线程执行后，重复这一条导入迟到回执。不要重复发探针
node cli/workdesk.mjs inbox --guard-probe --guard-status --thread $receiverUuid --receipt-dir $outputs

# 仅在当前探针 verified=true、pending=0 且核对专用线程后，才考虑正式运行
node cli/workdesk.mjs inbox --etag-check --loop --interval 45 --handoff --thread $receiverUuid --codex-exe $exe --receipt-dir $outputs

# 在守门员侧离线导入正式回执并查状态。人工恢复前也可用这一条
node cli/workdesk.mjs inbox --guard-status --thread $receiverUuid --receipt-dir $outputs
```

- 只接受本机固定盘上的专用目录，路径以 `\outputs` 结尾，不带末尾斜杠，最多 205 个 UTF-16 代码单元。路径各段限文字、组合标记、十进制数字、空格、点、短横线和下划线。拒绝相对路径、保留设备名、重解析点和链接。固定脚本和 Node 路径也要符合字符限制。Windows PowerShell 以固定代码检查路径属性和同目录无覆盖移动。若脚本、路径或权限不满足要求，停止交接并排查，不放宽沙箱。
- 队列只携带固定提示、已验证的 Node、脚本和目录绝对路径及随机票据。由接收线程运行 `node <脚本绝对路径> <票据> <outputs绝对路径>`，无需工作台配置、网络或 SQLite。先独占写入随机临时文件并刷盘，再原子发布 `hubdesk-<票据>.json`。内容严格为 109 字节的版本、票据和运行时线程 UUID，不含消息 ID、正文或凭据。`receipt_published` 只表示文件已发布或已存在相同内容。
- 守门员仅按已派发、有效且尚未确认的票据读取精确文件名。格式错误、线程不符、过大或被链接的文件均不能确认，且不会被覆盖。守门员不遍历或清理目录。回执与异常中断遗留的临时文件由本地维护者管理。仅用独占可信目录，禁止共享写入。这套机制无法抵御同一账户伪造环境、篡改文件或在检查与操作间恶意置换路径。
- 带目录和线程的 `--guard-status` 会导入回执，`verified` 代表当前目标的探针是否有效。只用 `--guard-status` 时查看已有计数。实际交接会在重启、退避、304 和派发前检查迟到回执，SQLite 原子去重。历史累计的 `receiverStarted` 不能单独证明新探针已通过。

#### 直接 SQLite 回执（兼容原有入口）

仅限已能在本仓库运行并写入守门员状态库的专用线程。省略 `--receipt-dir`，先执行 `node cli/workdesk.mjs inbox --guard-probe --handoff --thread $receiverUuid --codex-exe $exe`，用 `node cli/workdesk.mjs inbox --guard-probe --guard-status` 查看累计启动数是否增加、待交接是否归零。此模式由接收线程按提示运行 `node cli/workdesk.mjs inbox [--guard-probe] --guard-started <交接编号>`。首次登记返回 `receiver_started` 和本地交接用消息 ID，重复或失效返回 `ignored`。文件模式的票据不能通过此入口登记。

#### 派发、失败与恢复

仅接受本机官方 x64 WindowsApps 包绝对路径和专用线程 UUID。通过参数数组启动 `queue --resume`，无 shell，不继承守门员凭据，12 秒超时。消息正文不会进入启动提示。回执仅证明本地接收步骤已经运行，不能认证模型身份、证明业务完成或证明云端 Dot 已被唤醒。

探针使用独立的 `dot-probe-v1` 状态库，`--guard-probe` 单独使用只演练观察。每次新探针会撤回上次未完成的探针。正式派发要求最近一次实际派发的探针与线程、回执模式和目录身份一致。更换线程、目录、模式时需重新探针。每次派发新探针都会使旧正式票据失效，即使又切回原线程和目录。出现 `probe_required` 时停止并重新核对绑定。

- 每轮最多派发一条。没有待交接事件时完全不启动 Codex。回执前即使命令返回 0 仍属待交接。每条消息最多自动派发 3 次（含首次），后两次分别至少等待 60、120 秒。新消息按发现时间、重试按到期时间一起排序。次数在启动前持久化，重启及切换线程都不重置。耗尽后保留待办并停止自动派发，同一有效票据的迟到回执仍可登记。人工恢复后旧票据失效。暂停或恢复遇到 `busy` 时操作未生效，请在轮询间隙重试。若反复出现 `command_returned` 却无回执，应停用交接，核查专用线程、权限、应用版本和本机守护进程。
- 同一账户、本地状态目录下 SQLite 独占轮询锁，进程死亡自动释放。ETag 和待交接 ID 同事务提交后才启动命令。中断后下轮即使收到 304 也会重试到期事件。命令投递可能重复，回执按交接编号原子去重。进程可能在登记后、实际处理前中断，不保证端到端 exactly-once。
- 状态位于 `%LOCALAPPDATA%\Hubdesk\dot-guard-v1`，缺少 LOCALAPPDATA 时使用用户主目录。仅保留 ETag、退避及暂停状态、dot 事件 ID、随机交接编号、线程 UUID 和探针绑定、尝试结果与时间。旧版首次升级会清除 ETag 以重扫此前可能漏掉的消息，保留历史 ID、回执、派发次数及退避期限。旧版未绑定的探针不能授权正式派发。保护此目录的账户访问权限，勿放在共享盘，不要在运行时清空。重建状态会重新发现仍未读的旧事件。
- 轮询输出每行一个 JSON，查看 `http`、`observed`（本轮新发现）、`invalid`（异常及歧义记录数）、`filtered`（正常过滤数）、`pending`（含已耗尽）、`exhausted`、`paused`、`dispatch`、`receiverStarted`（累计）、`lastStartedAt`（毫秒）和 `retryAt`。不记录正文、原始异常、响应头、令牌或子进程输出。接收端返回的 ID 只供本地交接，勿转存到公共日志。

### 后续部署与复验

Windows 任务计划程序建议用普通用户“登录时”触发一次，选择“仅当用户登录时运行”和“已有实例时不启动新实例”。操作采用固定受信启动器，按需从受保护凭据源仅向 Node 进程注入专用凭据。工作目录设为本仓库，使用 node.exe 绝对路径和上面的前台循环参数，由进程负责秒级间隔。先观察再切换显式交接，应用更新后重新检查 CLI 路径和帮助。故障退出可设置延迟重启，停用时先禁用任务再停止循环。此仓库不会注册任务、配置凭据或启动常驻服务。

离线复验运行 `node --test cli/dot-guard.test.mjs`。测试用临时目录、合成 fetch、模拟队列和独立 Node 回执进程，未连接实际 GitHub 或真实会话。若使用其他接收端，只在受信代码中替换 `pollOnce` 的 handoff 回调，回调参数仅为随机编号，返回 true 仅表示命令返回，仍需独立回执。调用 `pollOnce` 时显式提供已验证的 `thread`，文件模式另传 `receiptDir`，同样受探针、暂停和次数限制。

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
