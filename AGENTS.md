# AGENTS.md — WorkDesk 工作台约定

本仓库是个人工作台 WorkDesk（线上地址 <https://mercuryforever.github.io/workdesktop/>）。它自带一套「项目记忆」系统：每个项目的概览 / 计划 / 进度 / 进展 / 资料以 Markdown 存放在私有数据仓库 `MercuryForever/workbench-data` 中，网页端与本仓库的 CLI 共用同一份数据。

## 在此仓库工作时，agent 请遵循

1. **开始前先读项目记忆**。先 `workdesk list` 找到项目 slug，再读取上下文：
   - CLI：`node cli/workdesk.mjs context <slug>`
   - MCP：`workdesk_context { "project": "<slug>" }`
2. **阶段完成后回写**。更新进度文档并追加一条进展（`log` 只追加、不覆盖他人记录）：
   - `node cli/workdesk.mjs update <slug> --kind status --file <文件> --source <agent名>`
   - `node cli/workdesk.mjs log <slug> "完成了什么、下一步是什么" --source <agent名>`
3. **产出文档用上传**。README / PLAN / STATUS 命名的文件自动归类，其他文件存为 note 资料：
   - `node cli/workdesk.mjs upload <slug> <文件> --title <标题> --tags a,b --source <agent名>`
4. **更新 readme / plan 前先读最新内容**，避免覆盖其他 agent 的改动；更新 status 时保留原有结构，不要丢掉未完成项。
5. 不要在输出中打印令牌；凭据从 `WORKDESK_TOKEN` / `GITHUB_TOKEN` / `gh auth token` 自动解析。完整命令与 MCP 配置见 [cli/README.md](./cli/README.md)，工作流细节见 [cli/SKILL.md](./cli/SKILL.md)。

## 对本仓库代码做修改时

- 零依赖约定：`cli/` 不允许引入任何 npm 依赖；前端遵循 React 19 + TypeScript + Vite + Tailwind v4 现有风格。
- 前端构建检查：`npm run build`（含 tsc 类型检查）；CLI 测试：`cd cli && npm test`（本地 mock，不写真实数据仓库）。
- 数据模型与同步机制的约定见根 [README.md](./README.md) 的「多设备同步」一节。
