#!/usr/bin/env node
import { basename } from 'node:path';
import {
  UserError,
  addLog,
  buildContextText,
  createStore,
  describeConfig,
  formatProjectList,
  formatSearchResults,
  getContext,
  inferKindFromFilename,
  initProject,
  listProjects,
  parseTags,
  readTextFile,
  saveConfigValues,
  searchWorkbench,
  updateDoc,
} from './core.mjs';

const VERSION = '0.1.0';
const BOOLEAN_FLAGS = new Set(['json', 'help', 'version']);

const HELP = `WorkDesk CLI ${VERSION} — 让 agent 读写工作台里的项目记忆

用法：
  workdesk config show
  workdesk config set <owner|repo|branch> <value>
  workdesk list [--json]
  workdesk init <slug> --name <名称> [--description ...] [--repo-url ...] [--tags a,b]
  workdesk context <slug> [--json] [--logs 8]
  workdesk search <关键词> [--project <slug>] [--limit 20] [--json]
  workdesk update <slug> --kind <readme|plan|status|note> (--file <路径> | --content <文本>) [--title ...] [--tags a,b] [--source ...] [--note-id ...]
  workdesk upload <slug> <文件> [--kind <类型>] [--title ...] [--tags a,b] [--source ...]
  workdesk log <slug> <进展内容> [--source ...] 或 workdesk log <slug> --file <路径> [--source ...]

常用环境变量：
  WORKDESK_OWNER / WORKDESK_REPO / WORKDESK_BRANCH  数据仓库（也可写入 ~/.workdesk/config.json）
  WORKDESK_TOKEN                                    fine-grained PAT（也可使用 GITHUB_TOKEN 或 gh auth token）
  WORKDESK_API_BASE                                 GitHub API 地址（默认 https://api.github.com）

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
          `token:  ${info.tokenSource}`,
        ].join('\n'),
      );
      return;
    }
    if (action === 'set') {
      const key = requirePositional(positional, 1, '配置项（owner / repo / branch）');
      const value = requirePositional(positional, 2, '配置值');
      if (!['owner', 'repo', 'branch'].includes(key)) {
        throw new UserError('只支持设置 owner / repo / branch；令牌请使用 WORKDESK_TOKEN 或 gh auth token');
      }
      if (key !== 'branch' && /[\s/]/.test(value)) {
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

  throw new UserError(`未知命令：${command}。运行 workdesk --help 查看用法`);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`错误：${message}`);
  process.exitCode = 1;
});
