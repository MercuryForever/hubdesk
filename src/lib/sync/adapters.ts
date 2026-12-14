import type { SyncAdapter, SyncConfig } from './adapter';
import { GitHubAdapter } from './github';

export function createAdapter(config: SyncConfig): SyncAdapter {
  return new GitHubAdapter(config);
}
