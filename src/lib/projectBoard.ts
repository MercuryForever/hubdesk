import type { Project, Milestone } from './types';

const memorySlugs = new Set(['public-memory', 'muse-shared-memory', 'll-memory', 'fm-memory']);

export function isMemory(slug: string) {
  return memorySlugs.has(slug.trim().toLowerCase());
}

export const phases = {
  unset: '未设置',
  planned: '待推进',
  active: '进行中',
  blocked: '受阻',
  paused: '暂停',
  done: '已完成',
};

export type Phase = keyof typeof phases;

export function phaseOf(p: Project): Phase {
  const value = p.tracking?.phase;
  return value && Object.hasOwn(phases, value) ? value : 'unset';
}

export function progress(items: Milestone[] = []) {
  const total = items.length;
  const accepted = items.filter((item) => item.accepted === true).length;
  // Reserve 100% for complete acceptance, even with hundreds of items.
  const percent = !total ? null : accepted === total ? 100 : Math.min(99, Math.round(100 * accepted / total));
  return { total, accepted, percent };
}
