import type { SyncConfig } from './adapter';

const CONFIG_KEY = 'workdesk-sync-config';
const META_KEY = 'workdesk-sync-meta';

const DEFAULT_CONFIG: SyncConfig = {
  owner: '',
  repo: 'workbench-data',
  branch: 'main',
  token: '',
  autoSync: true,
};

export function loadConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_CONFIG };
    const p = parsed as Partial<SyncConfig>;
    return {
      owner: typeof p.owner === 'string' ? p.owner.trim() : DEFAULT_CONFIG.owner,
      repo: typeof p.repo === 'string' && p.repo.trim() ? p.repo.trim() : DEFAULT_CONFIG.repo,
      branch: typeof p.branch === 'string' && p.branch.trim() ? p.branch.trim() : DEFAULT_CONFIG.branch,
      token: typeof p.token === 'string' ? p.token : '',
      autoSync: p.autoSync !== false,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: SyncConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}

export function clearConfig(): void {
  localStorage.removeItem(CONFIG_KEY);
  localStorage.removeItem(META_KEY);
}

export function isConfigComplete(config: SyncConfig): boolean {
  return Boolean(config.owner && config.repo && config.branch && config.token);
}

export function loadLastSyncAt(): number | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      const ts = (parsed as { lastSyncAt?: unknown }).lastSyncAt;
      if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastSyncAt(ts: number): void {
  localStorage.setItem(META_KEY, JSON.stringify({ lastSyncAt: ts }));
}
