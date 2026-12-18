import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  createBackup,
  downloadBackup,
  importBackupMerge,
  importBackupReplace,
  MAX_BACKUP_BYTES,
  parseBackup,
} from '../lib/backup';
import { createAdapter } from '../lib/sync/adapters';
import type { DataSnapshot, RepoInfo, SyncConfig } from '../lib/sync/adapter';
import { clearConfig, loadConfig, saveConfig } from '../lib/sync/config';
import { formatTime } from '../lib/utils';
import { syncStatusLabel, useSyncStore, type SyncStatus } from '../store/sync';

const inputCls =
  'h-10 w-full rounded-xl border border-indigo-100 bg-white px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:bg-[#151b31] dark:focus:border-indigo-500';

const primaryBtnCls =
  'inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50';

const secondaryBtnCls =
  'inline-flex items-center gap-1.5 rounded-xl border border-indigo-100 px-3.5 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-indigo-400/25 dark:text-zinc-200 dark:hover:bg-white/5';

const statusTone: Record<SyncStatus, string> = {
  unconfigured: 'text-zinc-500',
  idle: 'text-zinc-500',
  syncing: 'text-indigo-600 dark:text-indigo-400',
  ok: 'text-sky-600 dark:text-sky-400',
  error: 'text-red-600 dark:text-red-400',
  offline: 'text-amber-600 dark:text-amber-400',
};

interface PendingImport {
  fileName: string;
  exportedAt: string;
  snapshot: DataSnapshot;
}

function formatExportedAt(value: string): string {
  if (!value) return '未知';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('zh-CN');
}

export default function SettingsPage() {
  const configured = useSyncStore((s) => s.configured);
  const status = useSyncStore((s) => s.status);
  const lastSyncAt = useSyncStore((s) => s.lastSyncAt);
  const lastError = useSyncStore((s) => s.lastError);
  const syncNow = useSyncStore((s) => s.syncNow);
  const refresh = useSyncStore((s) => s.refresh);

  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [token, setToken] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [showToken, setShowToken] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [repoInfo, setRepoInfo] = useState<RepoInfo | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [backupMsg, setBackupMsg] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const config = loadConfig();
    setOwner(config.owner);
    setRepo(config.repo);
    setBranch(config.branch);
    setToken(config.token);
    setAutoSync(config.autoSync);
  }, []);

  const persist = (): SyncConfig | null => {
    const config: SyncConfig = {
      owner: owner.trim(),
      repo: repo.trim(),
      branch: branch.trim() || 'main',
      token: token.trim(),
      autoSync,
    };
    if (!config.owner) {
      setFormMsg({ type: 'error', text: '请填写 GitHub 用户名或组织名' });
      return null;
    }
    if (!config.repo) {
      setFormMsg({ type: 'error', text: '请填写私有数据仓库名' });
      return null;
    }
    if (/[\s/]/.test(config.owner) || /[\s/]/.test(config.repo)) {
      setFormMsg({ type: 'error', text: '用户名和仓库名分别填写，不要包含空格或斜杠' });
      return null;
    }
    if (!config.token) {
      setFormMsg({ type: 'error', text: '请填写 GitHub 令牌（fine-grained PAT）' });
      return null;
    }
    saveConfig(config);
    refresh();
    setRepoInfo(null);
    return config;
  };

  const handleSave = () => {
    const config = persist();
    if (config) setFormMsg({ type: 'ok', text: '配置已保存到本机浏览器' });
  };

  const handleSaveAndTest = async () => {
    const config = persist();
    if (!config) return;
    setTesting(true);
    setFormMsg(null);
    try {
      const info = await createAdapter(config).verify();
      setRepoInfo(info);
      setFormMsg({ type: 'ok', text: `连接成功：${info.fullName}（${info.private ? '私有仓库' : '公开仓库'}）` });
      setTesting(false);
      void useSyncStore.getState().syncNow();
    } catch (err) {
      setFormMsg({ type: 'error', text: err instanceof Error ? err.message : String(err) });
      setTesting(false);
    }
  };

  const handleClear = () => {
    clearConfig();
    const def = loadConfig();
    setOwner(def.owner);
    setRepo(def.repo);
    setBranch(def.branch);
    setToken(def.token);
    setAutoSync(def.autoSync);
    setRepoInfo(null);
    setConfirmClear(false);
    setFormMsg({ type: 'ok', text: '已清除本机保存的同步配置和令牌（本地数据不受影响）' });
    refresh();
  };

  const handleExportBackup = async () => {
    setBackupMsg(null);
    try {
      const { filename, content } = await createBackup();
      downloadBackup(filename, content);
      setBackupMsg({ type: 'ok', text: `已导出备份：${filename}` });
    } catch (err) {
      setBackupMsg({ type: 'error', text: `导出失败：${err instanceof Error ? err.message : String(err)}` });
    }
  };

  const handlePickBackup = async (file: File | undefined) => {
    if (!file) return;
    setBackupMsg(null);
    setPendingImport(null);
    setConfirmReplace(false);
    if (file.size > MAX_BACKUP_BYTES) {
      setBackupMsg({ type: 'error', text: '备份文件过大（超过 20 MB）' });
      return;
    }
    try {
      const text = await file.text();
      const { snapshot, exportedAt } = parseBackup(text);
      setPendingImport({ fileName: file.name, exportedAt, snapshot });
    } catch (err) {
      setBackupMsg({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleImportBackup = async (mode: 'merge' | 'replace') => {
    if (!pendingImport) return;
    setImporting(true);
    try {
      if (mode === 'merge') await importBackupMerge(pendingImport.snapshot);
      else await importBackupReplace(pendingImport.snapshot);
      const s = pendingImport.snapshot;
      const counts = `待办 ${s.todos.length} · 项目 ${s.projects.length} · 项目资料 ${s.projectDocs.length} · 笔记 ${s.notes.length} · 书签 ${s.bookmarks.length} · 日程 ${s.events.length} · 素材 ${s.assets.length}`;
      setPendingImport(null);
      setConfirmReplace(false);
      setBackupMsg({
        type: 'ok',
        text: `${mode === 'merge' ? '已合并导入' : '已覆盖还原'}（${counts}），本地数据已更新`,
      });
    } catch (err) {
      setBackupMsg({ type: 'error', text: `导入失败：${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setImporting(false);
    }
  };

  const StatusIcon =
    status === 'syncing' ? Loader2 : status === 'ok' ? Cloud : status === 'error' ? AlertTriangle : status === 'offline' ? CloudOff : CloudOff;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight">设置</h1>
          <p className="mt-1 text-sm text-zinc-500">数据同步与工作台配置</p>
        </header>

        <section className="mb-5 rounded-2xl border border-indigo-100 bg-white p-4 sm:p-5 dark:border-indigo-400/15 dark:bg-[#151b31]/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <StatusIcon
                size={18}
                className={`${statusTone[status]} ${status === 'syncing' ? 'animate-spin' : ''}`}
              />
              <div>
                <div className="text-sm font-semibold">同步状态</div>
                <div className={`mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500 ${statusTone[status]}`}>
                  <span>{syncStatusLabel(status)}</span>
                  {configured && lastSyncAt && (
                    <span className="text-zinc-400">上次同步：{formatTime(lastSyncAt)}</span>
                  )}
                </div>
              </div>
            </div>
            <button
              onClick={() => void syncNow()}
              disabled={!configured || status === 'syncing'}
              className={secondaryBtnCls}
            >
              <RefreshCw size={15} className={status === 'syncing' ? 'animate-spin' : ''} />
              {status === 'syncing' ? '同步中…' : '立即同步'}
            </button>
          </div>
          {lastError && (
            <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">
              {lastError}
            </p>
          )}
        </section>

        <section className="mb-5 rounded-2xl border border-indigo-100 bg-white p-4 sm:p-5 dark:border-indigo-400/15 dark:bg-[#151b31]/60">
          <div className="mb-4 flex items-center gap-2">
            <KeyRound size={17} className="text-zinc-400" />
            <h2 className="text-sm font-semibold">GitHub 数据仓库</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSave();
            }}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-zinc-500">用户名 / 组织</span>
                <input
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  placeholder="例如：your-github-username"
                  autoComplete="off"
                  spellCheck={false}
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-zinc-500">数据仓库名（私有）</span>
                <input
                  value={repo}
                  onChange={(e) => setRepo(e.target.value)}
                  placeholder="例如：your-data-repo"
                  autoComplete="off"
                  spellCheck={false}
                  className={inputCls}
                />
              </label>
            </div>
            <label className="block sm:max-w-[220px]">
              <span className="mb-1.5 block text-xs font-medium text-zinc-500">分支</span>
              <input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                autoComplete="off"
                spellCheck={false}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-zinc-500">Fine-grained PAT</span>
              <div className="relative">
                <input
                  type={showToken ? 'text' : 'password'}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="github_pat_…（仅保存到当前浏览器 localStorage）"
                  autoComplete="off"
                  spellCheck={false}
                  className={`${inputCls} pr-10 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  title={showToken ? '隐藏令牌' : '显示令牌'}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-indigo-50 hover:text-zinc-600 dark:hover:bg-white/5 dark:hover:text-zinc-200"
                >
                  {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(e) => setAutoSync(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 accent-indigo-600"
              />
              自动同步（修改后 1 秒推送、每 15 秒探活远端变化、启动及切回页面时自动同步）
            </label>

            {formMsg && (
              <div
                className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
                  formMsg.type === 'ok'
                    ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400'
                    : 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400'
                }`}
              >
                {formMsg.type === 'ok' ? (
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                )}
                <span className="break-all">{formMsg.text}</span>
              </div>
            )}
            {repoInfo && !repoInfo.private && (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-400">
                当前数据仓库是公开的，同步数据文件将对所有人可见，建议改用私有仓库。
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button type="button" onClick={handleSave} className={primaryBtnCls}>
                <Save size={15} /> 保存配置
              </button>
              <button type="button" onClick={() => void handleSaveAndTest()} disabled={testing} className={secondaryBtnCls}>
                {testing ? <Loader2 size={15} className="animate-spin" /> : <Cloud size={15} />}
                {testing ? '测试中…' : '保存并测试连接'}
              </button>
              <span className="flex-1" />
              {confirmClear ? (
                <span className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleClear}
                    className="rounded-xl bg-red-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-red-500"
                  >
                    确认清除
                  </button>
                  <button type="button" onClick={() => setConfirmClear(false)} className={secondaryBtnCls}>
                    取消
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  disabled={!configured && !token}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/5 dark:hover:text-red-400"
                >
                  <Trash2 size={15} /> 清除配置
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="mb-5 rounded-2xl border border-indigo-100 bg-white p-4 sm:p-5 dark:border-indigo-400/15 dark:bg-[#151b31]/60">
          <div className="mb-1 flex items-center gap-2">
            <Database size={17} className="text-zinc-400" />
            <h2 className="text-sm font-semibold">数据备份</h2>
          </div>
          <p className="mb-4 text-xs leading-relaxed text-zinc-500">
            将全部本地数据（待办、项目与项目资料、笔记、书签、日程、素材及删除记录）导出为单个 JSON 文件，不包含同步令牌与界面偏好；导入时可选择与现有数据合并，或完全覆盖还原。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void handleExportBackup()} className={primaryBtnCls}>
              <Download size={15} /> 导出备份
            </button>
            <button type="button" onClick={() => fileInputRef.current?.click()} className={secondaryBtnCls}>
              <Upload size={15} /> 导入备份
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handlePickBackup(file);
              }}
            />
          </div>

          {pendingImport && (
            <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 text-xs dark:border-indigo-400/15 dark:bg-[#151b31]/60">
              <div className="truncate font-medium text-zinc-700 dark:text-zinc-200">{pendingImport.fileName}</div>
              <div className="mt-1 text-zinc-500">
                导出时间：{formatExportedAt(pendingImport.exportedAt)} · 待办 {pendingImport.snapshot.todos.length} · 项目{' '}
                {pendingImport.snapshot.projects.length} · 项目资料 {pendingImport.snapshot.projectDocs.length} · 笔记{' '}
                {pendingImport.snapshot.notes.length} · 书签 {pendingImport.snapshot.bookmarks.length} · 日程{' '}
                {pendingImport.snapshot.events.length} · 素材 {pendingImport.snapshot.assets.length}
              </div>
              <p className="mt-2 leading-relaxed text-zinc-500">
                「合并导入」按 id 与更新时间合并，保留两侧较新数据；「覆盖还原」会用备份完全替换当前本地数据，当前数据将被删除。
              </p>
              {confirmReplace ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-red-600 dark:text-red-400">确定覆盖当前本地数据且无法撤销？</span>
                  <button
                    type="button"
                    onClick={() => void handleImportBackup('replace')}
                    disabled={importing}
                    className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {importing ? '导入中…' : '确认覆盖'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReplace(false)}
                    disabled={importing}
                    className="rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-200 dark:hover:bg-white/5"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleImportBackup('merge')}
                    disabled={importing}
                    className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {importing ? '导入中…' : '合并导入'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReplace(true)}
                    disabled={importing}
                    className="rounded-xl border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-500/10"
                  >
                    覆盖还原
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingImport(null)}
                    disabled={importing}
                    className="rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-200 dark:hover:bg-white/5"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>
          )}

          {backupMsg && (
            <div
              className={`mt-4 flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
                backupMsg.type === 'ok'
                  ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400'
                  : 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400'
              }`}
            >
              {backupMsg.type === 'ok' ? (
                <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              ) : (
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              )}
              <span className="break-all">{backupMsg.text}</span>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 text-sm leading-relaxed text-zinc-600 sm:p-5 dark:border-indigo-400/15 dark:bg-[#151b31]/40 dark:text-zinc-400">
          <h2 className="mb-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100">如何配置同步</h2>
          <ol className="list-decimal space-y-1.5 pl-5 text-xs md:text-sm">
            <li>
              新建一个<strong className="font-medium text-zinc-800 dark:text-zinc-200">私有</strong>仓库，例如{' '}
              <code className="rounded bg-zinc-200/60 px-1 font-mono text-[11px] dark:bg-white/10">your-data-repo</code>
              （不要用代码仓库，避免数据进入公开仓库）。
            </li>
            <li>
              创建一个 fine-grained PAT：
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
                className="mx-1 inline-flex items-center gap-0.5 text-indigo-600 hover:underline dark:text-indigo-400"
              >
                github.com/settings/personal-access-tokens/new <ExternalLink size={11} />
              </a>
              ，Repository access 只选该数据仓库，Repository permissions 中把{' '}
              <code className="rounded bg-zinc-200/60 px-1 font-mono text-[11px] dark:bg-white/10">Contents</code> 设为{' '}
              Read and write（Metadata 会自动带上只读）。
            </li>
            <li>把仓库名和令牌填入上方并测试连接；其他设备用同一仓库与令牌配置后即可自动同步。</li>
          </ol>
          <p className="mt-3 border-t border-indigo-100 pt-3 text-xs dark:border-indigo-400/15">
            数据存放在私有仓库的 <code className="font-mono">data/</code> 目录（todos / projects / projectDocs / notes /
            bookmarks / events / assets / tombstones 八个 JSON 文件），通过 GitHub Git Data API 批量提交，按条目
            updatedAt 合并，删除用 tombstone 记录并在设备间传播。项目记忆也可以通过仓库内的 CLI 读写（见{' '}
            <code className="font-mono">cli/README.md</code>）。
            令牌仅保存在当前浏览器的 localStorage，不会写入代码或同步仓库；建议定期在 GitHub 轮换。
          </p>
        </section>
      </div>
    </div>
  );
}
