import { ArrowRight, CircleAlert, UserRound } from 'lucide-react';
import { phases, phaseOf, progress, type Phase } from '../../lib/projectBoard';
import type { Project } from '../../lib/types';
import { formatTime } from '../../lib/utils';

const colors: Record<Phase, string> = {
  unset: 'text-zinc-500 dark:text-zinc-400',
  planned: 'text-sky-700 dark:text-sky-300',
  active: 'text-indigo-700 dark:text-indigo-300',
  blocked: 'text-rose-700 dark:text-rose-300',
  paused: 'text-amber-700 dark:text-amber-300',
  done: 'text-emerald-700 dark:text-emerald-300',
};

export default function ProjectSummary({ project, compact = false }: { project: Project; compact?: boolean }) {
  const phase = phaseOf(project);
  const { goal, nextStep, owner, blocker } = project.tracking ?? {};
  const { accepted, total, percent } = progress(project.milestones);
  const clamp = compact ? 'line-clamp-2' : 'whitespace-pre-wrap';
  return (
    <div className="flex flex-1 flex-col gap-3 text-sm [overflow-wrap:anywhere]">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-base font-semibold">
          <span className={clamp}>{compact ? project.name : '推进概况'}</span>
          {compact && <span className="block truncate font-mono text-xs font-normal text-zinc-500">{project.slug}</span>}
        </h2>
        <span className={'shrink-0 rounded-full bg-current/8 px-2.5 py-1 text-xs font-medium ' + colors[phase]}>
          ● {phases[phase]}
        </span>
      </div>
      <div>
        <div className="mb-1 text-xs text-zinc-500 dark:text-zinc-400">当前目标</div>
        <p className={clamp}>{goal?.trim() || '未设置'}</p>
        {compact && !goal?.trim() && project.description && (
          <p className="mt-1 line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">简介 · {project.description}</p>
        )}
      </div>
      <div className="flex items-start gap-2 text-indigo-700 dark:text-indigo-300">
        <ArrowRight size={16} className="mt-0.5 shrink-0" />
        <p className={clamp}>下一步 · {nextStep?.trim() || '未设置'}</p>
      </div>
      {(blocker?.trim() || phase === 'blocked') && (
        <div className="flex items-start gap-2 text-rose-700 dark:text-rose-300">
          <CircleAlert size={16} className="mt-0.5 shrink-0" />
          <p className={clamp}>阻塞 · {blocker?.trim() || '原因待补充'}</p>
        </div>
      )}
      <div className="mt-auto pt-2 text-xs tabular-nums">
        <div className="flex justify-between gap-2">
          <span>里程碑验收 {total > 0 && accepted + ' / ' + total}</span>
          <strong>{percent === null ? '未设置' : percent + '%'}</strong>
        </div>
        {percent !== null && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
            <div className="h-full rounded-full bg-indigo-500" style={{ width: percent + '%' }} />
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5 border-t border-indigo-100 pt-3 text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
        <UserRound size={14} className="shrink-0" />
        <span className={compact ? 'truncate' : ''}>{owner?.trim() || '未分配'}</span>
        <span className="ml-auto shrink-0">更新于 {formatTime(project.updatedAt)}</span>
      </div>
    </div>
  );
}
