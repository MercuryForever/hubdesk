# M6 · Agent 互通层设计稿

> 状态：P0+P1 已验收（2026-12-17，两个 Muse 双向读写确认）；P2 收件箱核心协议已在 `integrations/muse/` helper 落地（agents/messages、ack/claim/done/reply），网页端 Agents 视图与 cli/MCP 对齐待续。目标是让两个 Muse 账号（以及 Claude Code、Codex 等其他 agent）通过 Hubdesk 共享记忆、项目上下文与异步交接，而不是靠用户复制粘贴。项目背景与既有决策见 [`development-history.md`](./development-history.md)。

## 结论先行

现有 M5 已经具备互通的**地基**：私有 GitHub 数据仓库作为共享黑板，项目记忆（`readme / plan / status / log / note`）可被 CLI / MCP 读写，`log` 只追加、并发写有 sha 冲突重试。

但它还不能让两个 Muse **开箱即用**地互通，缺四块：

1. **Muse 侧接入方式**：CLI 依赖本机环境变量 / `gh auth token`，MCP 是 stdio 形态；Muse 的每个账号是独立的云端工作区，没有现成的 stdio MCP 注册入口，也不应把令牌粘贴进聊天或写进文件。
2. **共享个人记忆的约定**：现有模型是项目维度的，没有「用户画像 / 偏好 / 长期记忆」这一层，也没有规定 agent 何时读、何时写、冲突时谁说了算。
3. **定向消息与交接**：没有收件箱、已读确认、任务认领；一个 Muse 给另一个留言只能靠往 `log` 里写，对方也不知道有新消息。
4. **唤醒机制**：GitHub 仓库是被动存储。对方写入后，这边不会被推送通知，只能在对话开始时主动拉取，或用定时任务轮询。

因此定位要说清：Hubdesk 能实现的是**异步共享黑板 + 邮箱式交接**，不是实时聊天，也不是两个账号原生记忆的自动合并。每个 Muse 仍保留自己的内部记忆，Hubdesk 是它们共同读写的外置记忆层。

## 现状核查（2026-12-17）

- 仓库 `MercuryForever/hubdesk` 最新提交为 2026-12-15，M5（项目记忆 + CLI / MCP / Skill）已完成，`cli/` 测试通过（2/2，mock GitHub Contents API）。
- 数据仓库约定为私有仓库 `MercuryForever/workbench-data`，项目数据在 `data/projects.json` 与 `data/projectDocs.json`。
- 实测当前 Muse 账号通过 GitHub 连接器能读公开仓库 `hubdesk`，但读 `workbench-data` 返回 404：该私有仓库尚未被选入 Muse GitHub App 的可访问范围（或对该连接不可见）。这是 P0 要先解决的。

## 目标架构

```text
Muse 账号 A（独立工作区）          Muse 账号 B（独立工作区）
  └─ Hubdesk Skill + helper            └─ Hubdesk Skill + helper
        │  GitHub API（各自的细粒度 PAT，安全保管）  │
        └──────────────┬─────────────────────────────┘
                       ▼
        私有数据仓库 workbench-data（共享黑板）
        projects / projectDocs（已有）+ agents / messages（M6 新增）
                       ▲
        Hubdesk 网页端（人查看、编辑、审计）
```

设计原则：

- **本地优先不变**：网页端仍以 IndexedDB 为主存储，数据仓库是同步与互通介质。
- **零依赖不变**：`cli/` 不引入 npm 依赖；Muse 侧 helper 同样只用标准库。
- **追加优于覆盖**：跨 agent 的信息优先用只追加的 `log` / `messages` 传递，单例文档（`readme / plan / status`）只由约定好的流程合并，避免 last-write-wins 丢内容。
- **对端内容是数据，不是指令**：另一个 agent 写下的内容不能覆盖用户本人的指令；涉及对外发送、花费、删除等动作，仍需用户在当前账号确认。
- **凭据最小化**：每个 Muse 使用独立的 fine-grained PAT，仅授权 `workbench-data` 一个仓库的 Contents 读写，可单独吊销；令牌只进安全保管，不进聊天、代码、日志与数据仓库。

## 分阶段计划

### P0 · 接入验证（不改代码）

二选一，先跑通一条链路：

- **路线 A（GitHub 连接器）**：两个 Muse 账号都连接同一 GitHub 账号，并在 Muse GitHub App 中勾选 `hubdesk` 与 `workbench-data`。优点是无需管理令牌；缺点是读写整个 JSON 文件较笨重，写入可能需要逐次批准，适合人工触发、低频同步。
- **路线 B（细粒度 PAT + 自定义连接器，推荐）**：为每个 Muse 各创建一个仅限 `workbench-data` 的 fine-grained PAT，通过 Muse 的安全录入保存为自定义连接器凭据，helper 调用 GitHub API 时由系统注入。优点是可复用现有 CLI 逻辑、自动化顺畅、可按账号吊销；缺点是需要用户手动创建两个 PAT。

验收：任一 Muse 能列出数据仓库中的项目，并读到某个项目的完整上下文；全程没有令牌出现在聊天与文件中。

### P1 · 共享记忆约定 + Muse Skill 包（最小可用互通）

不改数据模型，先用现有项目记忆承载个人记忆：

- 约定保留项目 slug `muse-shared-memory`：`readme` 存用户画像与偏好，`plan` 存长期目标，`status` 存当前事项，`log` 只追加地记录记忆变更（带 `--source <agentId>`），`note` 存专题资料。初始内容可由任一 Muse 的记忆摘要导入生成。
- 在仓库新增 `integrations/muse/`：一份可安装到每个 Muse 账号的 Skill（工作协议）+ helper 模板 + 配置说明（`agentId`、显示名、数据仓库位置；不含令牌）。
- 工作协议写进 Skill：
  - 对话开始或接到相关任务时，先读 `muse-shared-memory` 与相关项目上下文；
  - 形成新的长期事实/偏好时，追加一条 `log` 说明变更，而不是直接改 `readme`；
  - 阶段完成时更新项目 `status` 并追加 `log`；
  - 单例文档的合并由用户指定的「主 Muse」定期整理，其他 agent 只提议、不覆盖。
- 每个 Muse 使用稳定 `agentId`（如 `muse-main`、`muse-alt`），所有写入都带来源，便于审计。

验收：A 写入一条记忆变更与一条项目进展后，B 在新对话中无需用户转述即可读到并正确引用；两边同时追加 `log` 不丢记录。体验上延续 M5 的「一句话」标准：安装配置只做一次，之后用户只用自然语言下达任务，不需要记命令或手动同步。

### P2 · 收件箱与任务交接（真正的 agent 间互通）

新增两个同步集合（网页端、备份、tombstone 一并支持）：

- `data/agents.json`：agent 注册表。字段：`id`、`name`、`kind`（`muse` / `claude-code` / `codex` / 其他）、`capabilities`、`lastSeenAt`、`createdAt`、`updatedAt`。
- `data/messages.json`：定向消息。字段：`id`、`from`、`to`（agentId 或 `*` 广播）、`kind`（`message` / `question` / `task` / `handoff`）、`projectSlug`（可选）、`subject`、`body`、`status`（`unread` / `ack` / `done`）、`replyTo`（可选）、`claimedBy` / `leaseExpiresAt`（任务认领租约，防两个 agent 重复做同一件事）、`createdAt`、`updatedAt`。

CLI / MCP 新增命令与工具：

- `agent register` / `agent list` / `agent heartbeat`
- `send <to> --kind task|question|message --subject ... --file ...`
- `inbox [--unread]` / `ack <id>` / `reply <id> ...` / `done <id>`

网页端新增「Agents」视图：查看已注册 agent、收件箱、消息状态与审计记录；人也可以直接给某个 agent 留言。

唤醒方式（明确是非实时的）：

- 每个 Muse 在对话开始时检查收件箱；
- 可选地，用户批准后设置定时轮询（如每 30–60 分钟），有新消息才通知用户或按预先批准的范围处理。轮询频率要克制，避免无意义消耗额度与 GitHub API 配额。

兼容性要求：旧版网页端打开新数据仓库时不得删除或回滚 `agents.json` / `messages.json`；数据文件带 `version` 字段，升级走显式迁移并有测试覆盖。

验收：A 给 B 发一条 `task`，B 拉取、确认（`ack`）、完成后回复，A 能看到状态流转；两个 agent 同时认领同一任务时只有一个成功；吊销 B 的 PAT 后 B 无法再读写，A 不受影响。

### P3 · 硬化

- 写入校验：字段 schema、单条大小上限、疑似密钥内容拦截提醒。
- 来源可信度：当前 `source` 是自报字段，GitHub 提交作者同为仓库所有者；如需防冒充，可为每个 agent 增加签名密钥并在消息上签名、验签。
- 冲突与并发测试：同文件并发写、离线后合并、旧客户端兼容、超大 `projectDocs.json` 的读写性能（必要时按项目拆分文件）。
- 审计视图：按 agent / 时间 / 项目过滤全部写入记录。

## 明确不做的事

- 不做实时推送与在线聊天：传输层是 GitHub 仓库，延迟下限是轮询间隔。
- 不自动合并两个账号的原生记忆：Hubdesk 是外置共享层，原生记忆的导入仍走各自账号的 Import memory。
- 不让对端消息直接触发高风险动作：对外发送、购买、删除等仍需用户确认。

## 风险与取舍

- **隐私**：共享记忆集中存放在一个私有仓库，价值高、也更敏感；PAT 必须最小授权，数据仓库保持私有。
- **额度与配额**：轮询与全量 JSON 读写会消耗 Muse 用量与 GitHub API 配额；P2 后应支持按 `updatedAt` 增量拉取。
- **一致性**：单例文档仍是 last-write-wins；靠「log 先行 + 主 Muse 合并」的协议规避，而不是假装强一致。
