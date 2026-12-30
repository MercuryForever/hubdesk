import { phases } from './projectBoard';
import type { Milestone, Project, ProjectTracking } from './types';

export const trackingKeys = ['phase', 'goal', 'nextStep', 'owner', 'blocker'] as const;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function clock(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function trackingKey(key: string): key is keyof ProjectTracking {
  return trackingKeys.some((field) => field === key);
}

// Shared by v1 backup import and remote sync. Legacy projects need no board metadata.
export function isProject(value: unknown): value is Project {
  if (!record(value) || !nonempty(value.id) || !nonempty(value.slug) ||
    typeof value.name !== 'string' || typeof value.description !== 'string' ||
    typeof value.repoUrl !== 'string' || !Array.isArray(value.tags) ||
    !value.tags.every((tag) => typeof tag === 'string') ||
    !Number.isFinite(value.createdAt) || !Number.isFinite(value.updatedAt)) return false;

  const { tracking, trackingUpdatedAt, milestones, deletedMilestoneIds } = value;
  if (tracking !== undefined) {
    if (!record(tracking)) return false;
    for (const [key, field] of Object.entries(tracking)) {
      if (!trackingKey(key) || typeof field !== 'string') return false;
      if (key === 'phase' && !Object.hasOwn(phases, field)) return false;
    }
  }
  if (trackingUpdatedAt !== undefined) {
    if (!record(trackingUpdatedAt) || !record(tracking)) return false;
    for (const [key, time] of Object.entries(trackingUpdatedAt)) {
      if (!trackingKey(key) || !Object.hasOwn(tracking, key) || !clock(time)) return false;
    }
  }

  const ids = new Set<string>();
  if (deletedMilestoneIds !== undefined) {
    if (!Array.isArray(deletedMilestoneIds)) return false;
    for (const id of deletedMilestoneIds) {
      if (!nonempty(id) || ids.has(id)) return false;
      ids.add(id);
    }
  }
  if (milestones !== undefined) {
    if (!Array.isArray(milestones)) return false;
    for (const item of milestones) {
      if (!record(item) || !nonempty(item.id) || ids.has(item.id) ||
        !nonempty(item.title) || typeof item.accepted !== 'boolean' ||
        (item.updatedAt !== undefined && !clock(item.updatedAt)) ||
        (item.position !== undefined && (typeof item.position !== 'number' ||
          !Number.isSafeInteger(item.position) || item.position < 0))) return false;
      ids.add(item.id);
    }
  }
  return true;
}

function tick(previous: number | undefined, now: number) {
  const next = Math.max(now, (previous ?? 0) + 1);
  if (!clock(next)) throw new Error('项目修改时间无效');
  return next;
}

// Only changes relative to the opened form are edits. Missing keys mean "no opinion".
export function writeTracking(
  project: Project, patch: ProjectTracking, now: number, original?: Project,
) {
  for (const key of trackingKeys) {
    const value = patch[key];
    if (value === undefined || value === project.tracking?.[key] ||
      (original && value === original.tracking?.[key])) continue;
    const time = tick(project.trackingUpdatedAt?.[key], now);
    project.tracking = { ...project.tracking, [key]: value };
    project.trackingUpdatedAt = { ...project.trackingUpdatedAt, [key]: time };
    project.updatedAt = Math.max(project.updatedAt, time);
  }
}

// A position defaults to the item's array index. Persist it only if a deletion or
// concurrent insert moves the item. This preserves pre-clock P1 ordering.
export function positioned(item: Milestone, position: number, index: number): Milestone {
  if (!Number.isSafeInteger(position)) throw new Error('里程碑位置无效');
  const copy = { ...item };
  if (position === index) delete copy.position;
  else copy.position = position;
  return copy;
}

export function changeMilestones(project: Project, edit: (items: Milestone[]) => void, now = Date.now()) {
  const items = project.milestones ?? [];
  const before = new Map(items.map((item, i) => [item.id, { ...item, position: item.position ?? i }]));
  const deleted = new Set(project.deletedMilestoneIds);
  let nextPosition = 0;
  for (const item of before.values()) nextPosition = Math.max(nextPosition, item.position + 1);

  const next = items.map((item) => ({ ...item }));
  edit(next);
  project.milestones = next.map((item, index) => {
    if (deleted.has(item.id)) throw new Error('里程碑已删除');
    const old = before.get(item.id);
    before.delete(item.id);
    if (!old || old.title !== item.title || old.accepted !== item.accepted) {
      item.updatedAt = tick(old?.updatedAt, now);
      project.updatedAt = Math.max(project.updatedAt, item.updatedAt);
    }
    return positioned(item, old?.position ?? nextPosition++, index);
  });
  // IDs are never reused. Deletion permanently wins against stale or concurrent edits.
  if (before.size) {
    project.deletedMilestoneIds = [...deleted, ...before.keys()].sort();
    project.updatedAt = Math.max(project.updatedAt, now);
  }
}
