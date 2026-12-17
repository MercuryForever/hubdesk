# 在一个 Muse 账号上安装 Hubdesk 共享记忆

每个 Muse 账号安装一次。安装完成后，用户只需自然语言下达任务，读写共享记忆由 Muse 自动完成。

## 前置条件

- 已有 Hubdesk 私有数据仓库（如 `MercuryForever/workbench-data`），网页端可正常同步。
- 为**这个** Muse 账号单独创建一个 fine-grained PAT：
  - GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token
  - Repository access：Only select repositories，只选数据仓库
  - Permissions：Contents 设为 **Read and write**，其余不给
  - 名称建议 `hubdesk-<agent-id>`（如 `hubdesk-muse-main`），过期时间按需选择
  - 令牌只粘贴到 Muse 的安全录入页面，**不要发到聊天里**

## 安装步骤（由 Muse 执行）

1. 克隆或更新 hubdesk 仓库，确认 `integrations/muse/` 存在。
2. 通过安全录入把 PAT 保存为自定义连接器：
   - provider：`hubdesk-data`（注册为 `custom.hubdesk-data`）
   - api_hosts：`api.github.com`
   - auth_scheme：`api_key`，placement：`bearer_header`
3. 生成连接器文档骨架，把 `hubdesk_muse.py` 放到
   `~/workspace/custom-connectors/custom.hubdesk-data/bin/`，并在连接器文档中记录已验证命令。
4. 把本目录 `SKILL.md` 安装为自定义技能
   `~/workspace/custom-skills/hubdesk-shared-memory/SKILL.md`，
   将其中 `<helper-path>` 替换为 helper 的实际目录。
5. 写入非密钥配置（`agent_id` 每个账号必须唯一，如 `muse-main` / `muse-alt`）：

   ```bash
   python3 <helper-path>/hubdesk_muse.py config set owner <owner>
   python3 <helper-path>/hubdesk_muse.py config set repo workbench-data
   python3 <helper-path>/hubdesk_muse.py config set agent_id <agent-id>
   ```

6. 验证：`list` 能列出项目，`context muse-shared-memory` 能读到共享记忆；
   再追加一条测试 `log` 并读回确认。验证通过前不要声称已打通。
   随后 `agent register` 注册本机 agent，并用 `inbox` 检查收件箱；
   已有账号升级 P2 时只需更新 helper 与 Skill 后执行这两步，无需新令牌。
7. 若 `muse-shared-memory` 尚不存在，用 `ensure-shared-memory` 种子初始化
   （可带 `--readme-file` 导入已有的记忆摘要）；已存在则只读不覆盖。

## 安全约定

- 每个账号独立 PAT，可单独吊销；吊销后该账号立即失去读写能力，不影响其他账号。
- 令牌不进入聊天、代码、配置文件、日志与数据仓库。
- 共享记忆中不存放任何凭据。
