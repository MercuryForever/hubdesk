---
name: workdesk-memory
description: 读写 Hubdesk 工作台中的项目记忆（概览、计划、进度、进展、资料），使用易读接口查看总览/待办/日程，并通过收件箱与其他 agent 交接消息与任务。当需要了解项目状态、继续已有项目工作、把文档/进度上传到 Hubdesk，或给其他 agent 留言/派任务时使用。
---

# Hubdesk 项目记忆

Hubdesk 里的每个项目有一组 Markdown 文档：`readme`（概览）、`plan`（计划）、`status`（当前进度）、`log`（按时间追加的进展）、`note`（其他资料）。CLI 与 MCP 共用同一份 GitHub 私有数据仓库。

## 准备工作

优先使用 MCP 工具（`workdesk_context`、`workdesk_search`、`workdesk_list`、`workdesk_update`、`workdesk_log`、`workdesk_overview`、`workdesk_inbox`、`workdesk_send` 等）。若没有配置 MCP，则通过命令行调用：

```bash
node <workdesk-repo>/cli/workdesk.mjs <命令>
```

仓库位置来自环境变量或 `~/.workdesk/config.json`（`WORKDESK_OWNER` / `WORKDESK_REPO` / `WORKDESK_BRANCH`）；令牌来自 `WORKDESK_TOKEN`、`GITHUB_TOKEN`、本机配置或 `gh auth token`。不要要求用户在聊天中粘贴令牌，也不要打印令牌。收件箱身份来自 `WORKDESK_AGENT_ID` 或 `config set agentId <id>`（每个 agent 唯一，如 `muse-main`）；易读接口时区默认 `Asia/Shanghai`，可用 `WORKDESK_TIMEZONE` 覆盖。

## 工作流程

1. **开始前**：读取上下文，了解项目目标、计划与最新进展。
   - MCP：`workdesk_context { "project": "<slug>" }`
   - CLI：`workdesk context <slug>`
2. **需要历史资料时**：用 `workdesk_search` / `workdesk search <关键词> --project <slug>`，或 `context --json` 查看 note 列表后再 `context` 里的资料标题定位。
3. **推进中**：
   - 输入资料很多或不想手抄内容时，把内容写成临时 Markdown 文件再上传，例如 `workdesk upload <slug> docs/design.md --title "设计说明" --tags 架构 --source <agent名>`。
   - 文档名 `README.md` / `PLAN.md` / `STATUS.md` 会自动归类为 `readme` / `plan` / `status`；其他资料默认是 `note`。
4. **阶段完成后**：
   - 更新进度：`workdesk update <slug> --kind status --file STATUS.md --source <agent名>`（保持原有结构，不要丢掉未完成项）。
   - 追加进展：`workdesk log <slug> "一句话说明完成内容与下一步" --source <agent名>`。`log` 只追加，不覆盖其他记录。
   - 重要背景变化时才更新 `readme` / `plan`；更新前先读取最新内容，避免覆盖其他 agent 的改动。
5. **交接**：最后用一句话概括“完成了什么、验证了什么、下一步是什么”，并确认已写入 `status` 与 `log`。
6. **易读接口**：看工作台状态优先用 `workdesk_overview` / `overview`、`today`、`todos`、`notes`、`events`（只读紧凑、带条数/字数上限），不要拉原始 JSON；规范全文用 `workdesk_norms` / `norms`。
7. **收件箱**：对话开始或任务相关时先 `workdesk_inbox { "unread": true }` / `inbox --unread` 检查定向消息；首次使用先 `workdesk_agent_register` / `agent register`。处理任务前先 `claim` 认领（防重复做），收到先 `ack`，完成用 `reply` 回报结果并 `done`。给其他 agent 留言/派任务用 `send`（kind：`message|question|task|handoff`，`*` 为广播），不要只写 log 期待对方发现。消息 id 可用唯一前缀。

## 注意

- 项目 slug 为小写字母、数字、连字符/下划线；不确定项目是否存在时先 `workdesk list`。
- 单文件上传上限 2 MB；不要上传密钥、令牌或隐私凭证。
- 写入会直接更新数据仓库，网页端下次同步后可见；同一文件并发冲突由 CLI 自动重试处理。
- 不要编造未验证的完成状态；未运行的测试要明确写成待办。
