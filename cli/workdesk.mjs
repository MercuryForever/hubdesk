#!/usr/bin/env node
import { basename } from 'node:path';
import {
  UserError,
  ackMessage,
  addLog,
  buildContextText,
  claimMessage,
  createStore,
  describeConfig,
  doneMessage,
  formatAgentList,
  formatMessage,
  formatProjectList,
  formatSearchResults,
  getContext,
  getEvents,
  getInbox,
  getNorms,
  getNotes,
  getOverview,
  getToday,
  getTodos,
  heartbeatAgent,
  inferKindFromFilename,
  initProject,
  listAgents,
  listEphemeral,
  readEphemeral,
  sendEphemeral,
  listProjects,
  parseTags,
  readTextFile,
  registerAgent,
  replyMessage,
  resolveConfig,
  saveConfigValues,
  searchWorkbench,
  sendMessage,
  updateDoc,
} from './core.mjs';

const VERSION = '0.1.0';
const BOOLEAN_FLAGS = new Set(['json', 'help', 'version', 'all', 'unread', 'plain']);

const HELP = `Hubdesk CLI ${VERSION} — 让 agent 读写工作台里的项目记忆

用法：
  workdesk config show
  workdesk config set <owner|repo|branch|agentId|timezone> <value>
  workdesk list [--json]
  workdesk init <slug> --name <名称> [--description ...] [--repo-url ...] [--tags a,b]
  workdesk context <slug> [--json] [--logs 8]
  workdesk search <关键词> [--project <slug>] [--limit 20] [--json]
  workdesk update <slug> --kind <readme|plan|status|note> (--file <路径> | --content <文本>) [--title ...] [--tags a,b] [--source ...] [--note-id ...]
  workdesk upload <slug> <文件> [--kind <类型>] [--title ...] [--tags a,b] [--source ...]
  workdesk log <slug> <进展内容> [--source ...] 或 workdesk log <slug> --file <路径> [--source ...]
  workdesk overview [--max-chars 4000] [--json]
  workdesk today [--limit 20]
  workdesk todos [--limit 20] [--all] [--json]
  workdesk notes [--limit 10] [--json]
  workdesk events [--days 7] [--from YYYY-MM-DD] [--limit 20] [--json]
  workdesk norms
  workdesk secret keygen | set-key <base64密钥> | send <接收方> <内容> [--ttl 分钟] [--plain] | list [--all] | read <id>
  workdesk agent register [--name ...] [--kind muse] [--capabilities a,b]
  workdesk agent list
  workdesk agent heartbeat
  workdesk send <agent-id|*> <正文> [--kind message|question|task|handoff] [--subject ...] [--project <slug>] [--file <路径>]
  workdesk inbox [--unread] [--all] [--json]
  workdesk inbox --etag-check [--loop] [--interval 45] [--dry-run | --handoff --thread <专用UUID> --codex-exe <官方路径> [--receipt-dir <专用outputs绝对路径>]]
  workdesk inbox --guard-probe [--handoff --thread <专用UUID> --codex-exe <官方路径> [--receipt-dir <专用outputs绝对路径>]]
  workdesk inbox [--guard-probe] --guard-status [--thread <专用UUID> --receipt-dir <专用outputs绝对路径>]
  workdesk inbox --guard-pause | --guard-resume
  workdesk inbox --guard-started <交接编号>  （仅供专用本地接收端回执）
  workdesk ack <消息id>
  workdesk claim <消息id> [--lease-minutes 120]
  workdesk done <消息id>
  workdesk reply <消息id> <回复> [--kind ...] [--subject ...] [--file <路径>]

常用环境变量：
  WORKDESK_OWNER / WORKDESK_REPO / WORKDESK_BRANCH  数据仓库（也可写入 ~/.workdesk/config.json）
  WORKDESK_TOKEN                                    fine-grained PAT（也可使用 GITHUB_TOKEN 或 gh auth token）
  WORKDESK_API_BASE                                 GitHub API 地址（默认 https://api.github.com）
  WORKDESK_AGENT_ID                                 收件箱身份（如 muse-main，也可 config set agentId）
  WORKDESK_TIMEZONE                                 易读接口时区（默认 Asia/Shanghai）

示例：
  workdesk context workdesk
  workdesk upload workdesk README.md --source claude-code
  workdesk log workdesk "完成登录模块，下一步补充异常提示" --source codex
  workdesk update workdesk --kind status --file STATUS.md --source claude-code
`;

function parseArgs(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
        continue;
      }
      const key = arg.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function requirePositional(positional, index, label) {
  const value = positional[index];
  if (!value) throw new UserError(`缺少参数：${label}`);
  return value;
}

function flagString(value) {
  return typeof value === 'string' ? value : undefined;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === 'help') {
    console.log(HELP);
    return;
  }
  if (argv[0] === '--version' || argv[0] === 'version') {
    console.log(`workdesk-cli ${VERSION}`);
    return;
  }

  const command = argv[0];
  const { positional, flags } = parseArgs(argv.slice(1));
  if (flags.help) {
    console.log(HELP);
    return;
  }

  // Keep guard and receipt paths independent of the normal config/token/gh lookup.
  if (command === 'inbox' && argv.slice(1).some(arg =>
    /^--(etag-check|guard-|loop|interval|dry-run|handoff|thread|codex-exe|receipt-dir)/.test(arg))) {
    const { runGuard } = await import('./dot-guard.mjs');
    return runGuard(argv.slice(1));
  }

  if (command === 'config') {
    const action = positional[0] || 'show';
    if (action === 'show') {
      const info = describeConfig();
      console.log(
        [
          `config: ${info.configPath}`,
          `owner:  ${info.owner || '（未设置）'}`,
          `repo:   ${info.repo || '（未设置）'}`,
          `branch: ${info.branch}`,
          `agentId: ${info.agentId || '（未设置）'}`,
          `timezone: ${info.timezone}`,
          `token:  ${info.tokenSource}`,
        ].join('\n'),
      );
      return;
    }
    if (action === 'set') {
      const key = requirePositional(positional, 1, '配置项（owner / repo / branch / agentId / timezone）');
      const value = requirePositional(positional, 2, '配置值');
      if (!['owner', 'repo', 'branch', 'agentId', 'timezone'].includes(key)) {
        throw new UserError('只支持设置 owner / repo / branch / agentId / timezone；令牌请使用 WORKDESK_TOKEN 或 gh auth token');
      }
      if (['owner', 'repo'].includes(key) && /[\s/]/.test(value)) {
        throw new UserError('用户名和仓库名分别填写，不要包含空格或斜杠');
      }
      saveConfigValues({ [key]: value.trim() });
      console.log(`已保存 ${key} 到 ${describeConfig().configPath}`);
      return;
    }
    throw new UserError('未知 config 子命令，请使用 config show 或 config set');
  }

  const store = createStore();

  if (command === 'list') {
    const projects = await listProjects(store);
    if (flags.json) console.log(JSON.stringify(projects, null, 2));
    else console.log(formatProjectList(projects));
    return;
  }

  if (command === 'init') {
    const slug = requirePositional(positional, 0, '项目标识 slug');
    const name = flagString(flags.name) || slug;
    const project = await initProject(store, {
      slug,
      name,
      description: flagString(flags.description) || '',
      repoUrl: flagString(flags['repo-url']) || flagString(flags.repoUrl) || '',
      tags: parseTags(flagString(flags.tags)),
    });
    console.log(`已创建项目「${project.name}」(${project.slug})`);
    return;
  }

  if (command === 'context') {
    const slug = requirePositional(positional, 0, '项目标识 slug');
    const recentLogs = Number(flags.logs) > 0 ? Number(flags.logs) : 8;
    const { project, docs } = await getContext(store, slug, { recentLogs });
    if (flags.json) {
      const byKind = (kind) => docs.filter((d) => d.kind === kind).sort((a, b) => b.updatedAt - a.updatedAt);
      const payload = {
        project,
        readme: byKind('readme')[0] ?? null,
        plan: byKind('plan')[0] ?? null,
        status: byKind('status')[0] ?? null,
        logs: byKind('log').slice(0, recentLogs),
        notes: byKind('note').map((d) => ({ id: d.id, title: d.title, updatedAt: d.updatedAt })),
      };
      console.log(JSON.stringify(payload, null, 2));
    } else {
      process.stdout.write(buildContextText(project, docs, recentLogs));
    }
    return;
  }

  if (command === 'search') {
    const query = positional.join(' ').trim();
    if (!query) throw new UserError('请提供搜索关键词');
    const results = await searchWorkbench(store, {
      query,
      project: flagString(flags.project),
      limit: Number(flags.limit) > 0 ? Number(flags.limit) : 20,
    });
    if (flags.json) console.log(JSON.stringify(results, null, 2));
    else console.log(formatSearchResults(results, query));
    return;
  }

  if (command === 'update') {
    const slug = requirePositional(positional, 0, '项目标识 slug');
    const kind = flagString(flags.kind);
    if (!kind) throw new UserError('请通过 --kind 指定文档类型：readme / plan / status / note');
    const filePath = flagString(flags.file);
    const content = filePath ? readTextFile(filePath) : flagString(flags.content);
    if (content === undefined) throw new UserError('请通过 --file <路径> 或 --content <文本> 提供文档内容');
    const result = await updateDoc(store, slug, {
      kind,
      content,
      title: flagString(flags.title) ?? (filePath && kind === 'note' ? basename(filePath).replace(/\.[^.]+$/, '') : undefined),
      tags: flags.tags !== undefined ? parseTags(flagString(flags.tags)) : undefined,
      source: flags.source !== undefined ? flagString(flags.source) : undefined,
      noteId: flagString(flags['note-id']) || flagString(flags.id),
    });
    console.log(`已更新项目「${slug}」的文档：${result.id}`);
    return;
  }

  if (command === 'upload') {
    const slug = requirePositional(positional, 0, '项目标识 slug');
    const filePath = requirePositional(positional, 1, '要上传的文件路径');
    const kind = flagString(flags.kind) || inferKindFromFilename(filePath);
    if (!['readme', 'plan', 'status', 'note'].includes(kind)) {
      throw new UserError('--kind 必须是 readme / plan / status / note');
    }
    const content = readTextFile(filePath);
    const title =
      flagString(flags.title) ?? (kind === 'note' ? basename(filePath).replace(/\.[^.]+$/, '') : undefined);
    const result = await updateDoc(store, slug, {
      kind,
      content,
      title,
      tags: flags.tags !== undefined ? parseTags(flagString(flags.tags)) : undefined,
      source: flags.source !== undefined ? flagString(flags.source) : undefined,
      noteId: flagString(flags['note-id']) || flagString(flags.id),
    });
    console.log(`已上传 ${filePath} 到项目「${slug}」的${kind === 'note' ? '资料' : kind}：${result.id}`);
    return;
  }

  if (command === 'log') {
    const slug = requirePositional(positional, 0, '项目标识 slug');
    const filePath = flagString(flags.file);
    const content = filePath ? readTextFile(filePath) : positional.slice(1).join(' ').trim();
    if (!content) throw new UserError('请提供进展内容，例如：workdesk log workdesk "完成登录模块"');
    const doc = await addLog(store, slug, {
      content,
      source: flagString(flags.source) || '',
      title: flagString(flags.title) || '',
    });
    console.log(`已为项目「${slug}」添加进展：${doc.id}`);
    return;
  }

  const config = store.config ?? resolveConfig();
  const numFlag = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);

  if (command === 'overview') {
    const result = await getOverview(store, config, { maxChars: numFlag(flags['max-chars'], 4000) });
    if (flags.json) {
      const { text, ...data } = result;
      console.log(JSON.stringify(data, null, 2));
    } else process.stdout.write(result.text);
    return;
  }

  if (command === 'today') {
    const result = await getToday(store, config, { limit: numFlag(flags.limit, 20) });
    process.stdout.write(result.text);
    return;
  }

  if (command === 'todos') {
    const result = await getTodos(store, { limit: numFlag(flags.limit, 20), includeDone: Boolean(flags.all) });
    if (flags.json) console.log(JSON.stringify(result.sorted, null, 2));
    else process.stdout.write(result.text);
    return;
  }

  if (command === 'notes') {
    const result = await getNotes(store, { limit: numFlag(flags.limit, 10) });
    if (flags.json) console.log(JSON.stringify(result.notes, null, 2));
    else process.stdout.write(result.text);
    return;
  }

  if (command === 'events') {
    const result = await getEvents(store, config, {
      days: numFlag(flags.days, 7),
      from: flagString(flags.from),
      limit: numFlag(flags.limit, 20),
    });
    if (flags.json) console.log(JSON.stringify(result.upcoming, null, 2));
    else process.stdout.write(result.text);
    return;
  }

  if (command === 'norms') {
    process.stdout.write(await getNorms(store));
    return;
  }

  if (command === 'agent') {
    const action = requirePositional(positional, 0, 'agent 子命令（register / list / heartbeat）');
    if (action === 'register') {
      const agent = await registerAgent(store, config, {
        name: flagString(flags.name) || '',
        kind: flagString(flags.kind) || 'muse',
        capabilities: flagString(flags.capabilities),
      });
      console.log(`已注册 agent ${agent.id}`);
      return;
    }
    if (action === 'heartbeat') {
      const agent = await heartbeatAgent(store, config);
      console.log(`${agent.id} 心跳已更新`);
      return;
    }
    if (action === 'list') {
      console.log(formatAgentList(await listAgents(store), config.timezone));
      return;
    }
    throw new UserError('未知 agent 子命令，请使用 agent register / list / heartbeat');
  }

  if (command === 'send') {
    const to = requirePositional(positional, 0, '收件人 agent_id 或 *');
    const filePath = flagString(flags.file);
    const body = filePath ? readTextFile(filePath) : positional.slice(1).join(' ').trim();
    const msg = await sendMessage(store, config, {
      to,
      kind: flagString(flags.kind) || 'message',
      subject: flagString(flags.subject) || '',
      body,
      projectSlug: flagString(flags.project) || '',
    });
    console.log(`已发送给 ${to}，消息 id ${msg.id}`);
    return;
  }

  if (command === 'inbox') {
    const mine = await getInbox(store, config, {
      unreadOnly: Boolean(flags.unread),
      includeDone: Boolean(flags.all),
    });
    if (flags.json) {
      console.log(JSON.stringify(mine, null, 2));
    } else if (mine.length === 0) {
      console.log('收件箱是空的');
    } else {
      for (const msg of mine) console.log(`${formatMessage(msg, config.timezone)}\n`);
    }
    return;
  }

  if (command === 'ack' || command === 'claim' || command === 'done') {
    const id = requirePositional(positional, 0, '消息 id');
    const verbs = { ack: '确认', claim: '认领', done: '完成' };
    const msg = command === 'ack'
      ? await ackMessage(store, config, id)
      : command === 'claim'
        ? await claimMessage(store, config, id, { leaseMinutes: numFlag(flags['lease-minutes'], 120) })
        : await doneMessage(store, config, id);
    console.log(`已${verbs[command]}消息 ${String(msg.id).slice(0, 8)}（状态 ${msg.status}）`);
    return;
  }

  if (command === 'reply') {
    const id = requirePositional(positional, 0, '消息 id');
    const filePath = flagString(flags.file);
    const body = filePath ? readTextFile(filePath) : positional.slice(1).join(' ').trim();
    const msg = await replyMessage(store, config, id, {
      body,
      kind: flagString(flags.kind) || 'message',
      subject: flagString(flags.subject),
    });
    console.log(`已回复 ${msg.to}，消息 id ${msg.id}`);
    return;
  }

  if (command === 'secret') {
    const action = requirePositional(positional, 0, 'secret 子命令（keygen / set-key / send / list / read）');
    if (action === 'keygen') {
      const { randomBytes } = await import('node:crypto');
      const key = randomBytes(32).toString('base64');
      saveConfigValues({ ephemeralKey: key });
      console.log('已生成并保存临时信息密钥。请把下面这串分发到其他设备/agent（只此一次显示）：');
      console.log(key);
      return;
    }
    if (action === 'set-key') {
      const key = requirePositional(positional, 1, 'base64 密钥');
      saveConfigValues({ ephemeralKey: key });
      console.log('已保存临时信息密钥');
      return;
    }
    if (action === 'send') {
      const to = requirePositional(positional, 1, '接收方');
      const text = positional.slice(2).join(' ').trim();
      const item = await sendEphemeral(store, config, {
        to, text, ttlMinutes: numFlag(flags.ttl, 10), plain: Boolean(flags.plain),
      });
      console.log(`已发送给 ${to}，id ${item.id}`);
      return;
    }
    if (action === 'list') {
      const items = await listEphemeral(store, config, { all: Boolean(flags.all) });
      if (items.length === 0) console.log('没有待读的临时信息');
      for (const i of items) {
        const mins = Math.max(0, Math.floor((i.expiresAt - Date.now()) / 60_000));
        console.log(`- ${i.id} [${i.kind}] ${i.from} → ${i.to}，约 ${mins} 分钟后过期`);
      }
      return;
    }
    if (action === 'read') {
      const id = requirePositional(positional, 1, '临时信息 id');
      console.log(await readEphemeral(store, config, id));
      return;
    }
    throw new UserError('未知 secret 子命令，请使用 keygen / set-key / send / list / read');
  }

  throw new UserError(`未知命令：${command}。运行 workdesk --help 查看用法`);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`错误：${message}`);
  process.exitCode = 1;
});
