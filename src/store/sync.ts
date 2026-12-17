import { create } from 'zustand';
import { isConfigComplete, loadConfig, loadLastSyncAt, saveLastSyncAt } from '../lib/sync/config';
import { createAdapter } from '../lib/sync/adapters';
import { syncWithAdapter } from '../lib/sync/engine';

export type SyncStatus = 'unconfigured' | 'idle' | 'syncing' | 'ok' | 'error' | 'offline';

interface SyncState {
  configured: boolean;
  status: SyncStatus;
  lastSyncAt: number | null;
  lastError: string | null;
  refresh: () => void;
  syncNow: () => Promise<void>;
  probeRemote: () => Promise<void>;
}

export function syncStatusLabel(status: SyncStatus): string {
  switch (status) {
    case 'unconfigured':
      return '未配置同步';
    case 'idle':
      return '等待同步';
    case 'syncing':
      return '同步中…';
    case 'ok':
      return '已同步';
    case 'error':
      return '同步失败';
    case 'offline':
      return '离线';
  }
}

const initialConfig = loadConfig();
const initialConfigured = isConfigComplete(initialConfig);
const initialLastSyncAt = initialConfigured ? loadLastSyncAt() : null;

let activeSync: Promise<void> | null = null;
let resyncRequested = false;

async function runOneSync(): Promise<void> {
  const config = loadConfig();
  if (!isConfigComplete(config)) {
    useSyncStore.setState({ configured: false, status: 'unconfigured', lastError: null });
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    useSyncStore.setState({ status: 'offline', lastError: '当前处于离线状态，联网后会自动同步' });
    return;
  }
  useSyncStore.setState({ configured: true, status: 'syncing', lastError: null });
  try {
    const adapter = createAdapter(config);
    await syncWithAdapter(adapter);
    const now = Date.now();
    saveLastSyncAt(now);
    useSyncStore.setState({ status: 'ok', lastSyncAt: now, lastError: null });
  } catch (err) {
    useSyncStore.setState({ status: 'error', lastError: err instanceof Error ? err.message : String(err) });
  }
}

export const useSyncStore = create<SyncState>((set) => ({
  configured: initialConfigured,
  status: initialConfigured ? 'idle' : 'unconfigured',
  lastSyncAt: initialLastSyncAt,
  lastError: null,
  refresh: () => {
    const config = loadConfig();
    const configured = isConfigComplete(config);
    set({
      configured,
      status: configured ? 'idle' : 'unconfigured',
      lastSyncAt: configured ? loadLastSyncAt() : null,
      lastError: null,
    });
  },
  probeRemote: async () => {
    if (activeSync) return;
    const config = loadConfig();
    if (!isConfigComplete(config) || !config.autoSync) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
      const adapter = createAdapter(config);
      if (adapter.probe && !(await adapter.probe())) return;
    } catch {
      // 探活异常不打扰用户，等下轮或完整同步
      return;
    }
    await useSyncStore.getState().syncNow();
  },
  syncNow: () => {
    resyncRequested = true;
    if (!activeSync) {
      activeSync = (async () => {
        while (resyncRequested) {
          resyncRequested = false;
          await runOneSync();
        }
      })().finally(() => {
        activeSync = null;
      });
    }
    return activeSync;
  },
}));
