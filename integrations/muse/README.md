# Hubdesk × Muse 集成

让 Muse 账号接入 Hubdesk 共享记忆：与网页端、CLI/MCP、其他 Muse 共用同一个私有数据仓库，实现跨账号的异步共享记忆与项目交接。背景与总体设计见 [`docs/m6-agent-interop.md`](../../docs/m6-agent-interop.md)。

## 文件

- `hubdesk_muse.py` — 零依赖 Python helper，命令与数据格式与 `cli/` 对齐
  （`list / context / search / init / update / log / ensure-personal-memory`），
  并实现 P2 收件箱协议（`data/agents.json` + `data/messages.json`：
  `agent register|list|heartbeat`、`send`、`inbox`、`ack`、`claim`、`done`、`reply`）。
- `SKILL.md` — 安装到每个 Muse 账号的自定义技能模板（工作协议）。
- `SETUP.md` — 每个账号的一次性安装步骤（含 PAT 最小授权要求）。
- `test_hubdesk_muse.py` — 纯逻辑单元测试（mock-free，不访问网络）：
  `python3 -m unittest test_hubdesk_muse`

## 与 cli/ 的关系

`cli/` 面向本机 agent（环境变量 / `gh auth` 取令牌，另有 stdio MCP）。
Muse 账号运行在独立云端工作区、没有本机环境，因此本集成改用
Muse 安全保管的细粒度 PAT：helper 只附加凭据代理占位符，
真实令牌由系统在批准的请求上注入，helper 与聊天都接触不到令牌原文。
