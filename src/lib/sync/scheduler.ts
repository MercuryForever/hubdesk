import { useSyncStore } from '../../store/sync';
import { db } from '../db';
import { isConfigComplete, loadConfig } from './config';
import { isNotifySuppressed, notifyLocalChange, onLocalChange } from './events';

const CHANGE_DEBOUNCE_MS = 1000;
const PROBE_INTERVAL_MS = 15_000;
const FULL_SYNC_INTERVAL_MS = 5 * 60_000;
const STARTUP_SYNC_DELAY_MS = 600;

let hooksRegistered = false;

function registerChangeHooks(): void {
  const mark = () => {
    if (!isNotifySuppressed()) notifyLocalChange();
  };
  db.todos.hook('creating', mark);
  db.todos.hook('updating', mark);
  db.todos.hook('deleting', mark);
  db.notes.hook('creating', mark);
  db.notes.hook('updating', mark);
  db.notes.hook('deleting', mark);
  db.bookmarks.hook('creating', mark);
  db.bookmarks.hook('updating', mark);
  db.bookmarks.hook('deleting', mark);
  db.events.hook('creating', mark);
  db.events.hook('updating', mark);
  db.events.hook('deleting', mark);
  db.assets.hook('creating', mark);
  db.assets.hook('updating', mark);
  db.assets.hook('deleting', mark);
  db.projects.hook('creating', mark);
  db.projects.hook('updating', mark);
  db.projects.hook('deleting', mark);
  db.projectDocs.hook('creating', mark);
  db.projectDocs.hook('updating', mark);
  db.projectDocs.hook('deleting', mark);
  db.tombstones.hook('creating', mark);
  db.tombstones.hook('updating', mark);
  db.tombstones.hook('deleting', mark);
}

function markOfflineIfConfigured(): void {
  if (useSyncStore.getState().configured) {
    useSyncStore.setState({ status: 'offline', lastError: '当前处于离线状态，联网后会自动同步' });
  }
}

export function startAutoSync(): () => void {
  if (!hooksRegistered) {
    hooksRegistered = true;
    registerChangeHooks();
  }
  useSyncStore.getState().refresh();

  const triggerAutoSync = () => {
    const config = loadConfig();
    if (!isConfigComplete(config)) {
      useSyncStore.setState({ configured: false, status: 'unconfigured' });
      return;
    }
    if (!config.autoSync) return;
    void useSyncStore.getState().syncNow();
  };

  let changeTimer: number | undefined;
  const unsubscribeChange = onLocalChange(() => {
    const config = loadConfig();
    if (!isConfigComplete(config) || !config.autoSync) return;
    window.clearTimeout(changeTimer);
    changeTimer = window.setTimeout(triggerAutoSync, CHANGE_DEBOUNCE_MS);
  });

  const onOnline = () => triggerAutoSync();
  const onOffline = () => markOfflineIfConfigured();
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') triggerAutoSync();
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // 跨设备感知：每 15 秒 ETag 探活，远端有新版本才完整同步；每 5 分钟兜底全量同步
  const probeInterval = window.setInterval(() => {
    if (document.visibilityState === 'visible') void useSyncStore.getState().probeRemote();
  }, PROBE_INTERVAL_MS);
  const interval = window.setInterval(() => {
    if (document.visibilityState === 'visible') triggerAutoSync();
  }, FULL_SYNC_INTERVAL_MS);

  let startupTimer: number | undefined;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    markOfflineIfConfigured();
  } else {
    startupTimer = window.setTimeout(triggerAutoSync, STARTUP_SYNC_DELAY_MS);
  }

  return () => {
    window.clearTimeout(changeTimer);
    window.clearTimeout(startupTimer);
    window.clearInterval(interval);
    window.clearInterval(probeInterval);
    unsubscribeChange();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
