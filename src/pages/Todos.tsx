import { useLiveQuery } from 'dexie-react-hooks';
import { Calendar as CalendarIcon, Check, ListTodo, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db, deleteTodo, uid } from '../lib/db';
import { formatDue, isOverdue, todayStr } from '../lib/date';
import { parseQuickAdd } from '../lib/quickAdd';
import type { Priority, Todo } from '../lib/types';
import { cn } from '../lib/utils';

type Tab = 'inbox' | 'today' | 'done';

const priorityMeta: Record<Exclude<Priority, 'none'>, { label: string; dot: string; text: string }> = {
  high: { label: '高优先级', dot: 'bg-red-500', text: 'text-red-600 dark:text-red-400' },
  medium: { label: '中优先级', dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400' },
  low: { label: '低优先级', dot: 'bg-sky-500', text: 'text-sky-600 dark:text-sky-400' },
};

const chipCls = (active: boolean) =>
  cn(
    'rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
    active
      ? 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white shadow-sm shadow-indigo-500/25'
      : 'bg-indigo-50 text-zinc-600 hover:bg-indigo-100 dark:bg-white/5 dark:text-zinc-400 dark:hover:bg-white/10',
  );

export default function TodosPage() {
  const todos = useLiveQuery(() => db.todos.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const [tab, setTab] = useState<Tab>('inbox');
  const [project, setProject] = useState('');
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const newParam = params.get('new');
  const focusId = params.get('id');

  useEffect(() => {
    if (!newParam) return;
    inputRef.current?.focus();
    navigate('/todos', { replace: true });
  }, [newParam, navigate]);

  const parsed = useMemo(() => parseQuickAdd(draft), [draft]);
  const projects = useMemo(
    () => Array.from(new Set(todos.map((t) => t.project).filter(Boolean))).sort(),
    [todos],
  );

  const visible = useMemo(() => {
    const today = todayStr();
    let list = todos;
    if (tab === 'inbox') list = list.filter((t) => !t.done);
    else if (tab === 'today') list = list.filter((t) => !t.done && t.dueDate && t.dueDate <= today);
    else list = [...list.filter((t) => t.done)].sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    if (project) list = list.filter((t) => t.project === project);
    return list;
  }, [todos, tab, project]);

  const counts = useMemo(() => {
    const today = todayStr();
    return {
      inbox: todos.filter((t) => !t.done).length,
      today: todos.filter((t) => !t.done && t.dueDate && t.dueDate <= today).length,
      done: todos.filter((t) => t.done).length,
    };
  }, [todos]);

  useEffect(() => {
    if (!focusId || tab === 'done') return;
    document.getElementById(`todo-${focusId}`)?.scrollIntoView({ block: 'center' });
  }, [focusId, visible, tab]);

  const addTodo = async () => {
    const p = parseQuickAdd(draft);
    if (!p.title) return;
    const now = Date.now();
    const todo: Todo = {
      id: uid(),
      title: p.title,
      done: false,
      priority: p.priority,
      project: p.project,
      createdAt: now,
      updatedAt: now,
    };
    if (p.dueDate) todo.dueDate = p.dueDate;
    await db.todos.add(todo);
    setDraft('');
  };

  const toggleTodo = async (t: Todo) => {
    await db.todos.where('id').equals(t.id).modify((item) => {
      item.done = !item.done;
      if (item.done) item.completedAt = Date.now();
      else delete item.completedAt;
      item.updatedAt = Date.now();
    });
  };

  const showPreview = draft.trim() !== '' && (parsed.priority !== 'none' || parsed.project || parsed.dueDate);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-4xl flex-col px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight">待办</h1>
          <p className="mt-1 text-sm text-zinc-500">{counts.inbox} 项未完成</p>
        </header>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void addTodo();
          }}
          className="mb-4"
        >
          <div className="flex items-center gap-2 rounded-2xl border border-indigo-100 bg-white px-3 shadow-sm shadow-indigo-500/5 transition focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/20 dark:border-indigo-400/15 dark:bg-[#151b31] dark:focus-within:border-indigo-400">
            <Plus size={16} className="shrink-0 text-zinc-400" />
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="添加待办，支持 !high @项目 明天 语法"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400"
            />
            {draft && (
              <button
                type="button"
                onClick={() => setDraft('')}
                className="rounded p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                aria-label="清空"
              >
                <X size={15} />
              </button>
            )}
          </div>
          {showPreview && (
            <div className="mt-2 flex flex-wrap items-center gap-2 pl-1 text-xs text-zinc-500">
              <span>将解析为：</span>
              <span className="text-zinc-700 dark:text-zinc-200">{parsed.title}</span>
              {parsed.priority !== 'none' && (
                <span className={priorityMeta[parsed.priority].text}>!{parsed.priority}</span>
              )}
              {parsed.project && <span className="text-indigo-600 dark:text-indigo-400">@{parsed.project}</span>}
              {parsed.dueDate && <span className="text-sky-600 dark:text-sky-400">{formatDue(parsed.dueDate)}</span>}
            </div>
          )}
        </form>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-indigo-50/80 p-1 dark:bg-[#11162a]">
            {(
              [
                ['inbox', '收件箱'],
                ['today', '今日'],
                ['done', '已完成'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={cn(
                  'rounded-xl px-3 py-1.5 text-sm font-medium transition-colors',
                  tab === key
                    ? 'bg-white text-indigo-700 shadow-sm shadow-indigo-500/10 dark:bg-indigo-500/20 dark:text-indigo-200'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200',
                )}
              >
                {label} <span className="ml-1 text-xs text-zinc-400">{counts[key]}</span>
              </button>
            ))}
          </div>

          {projects.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button onClick={() => setProject('')} className={chipCls(!project)}>
                全部项目
              </button>
              {projects.map((p) => (
                <button key={p} onClick={() => setProject(project === p ? '' : p)} className={chipCls(project === p)}>
                  @{p}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-indigo-200 py-16 text-sm text-zinc-500 dark:border-indigo-400/20">
              <ListTodo size={26} strokeWidth={1.5} className="text-zinc-400" />
              <p>
                {tab === 'done'
                  ? '还没有已完成的待办'
                  : tab === 'today'
                    ? '今天没有到期的待办'
                    : '暂无待办，在上方输入框快速添加'}
              </p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {visible.map((t) =>
                editingId === t.id ? (
                  <TodoEditRow key={t.id} todo={t} onCancel={() => setEditingId(null)} />
                ) : (
                  <TodoRow
                    key={t.id}
                    todo={t}
                    highlighted={t.id === focusId}
                    onToggle={() => void toggleTodo(t)}
                    onEdit={() => setEditingId(t.id)}
                    onDelete={() => void deleteTodo(t.id)}
                  />
                ),
              )}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function TodoRow({
  todo,
  highlighted,
  onToggle,
  onEdit,
  onDelete,
}: {
  todo: Todo;
  highlighted: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const meta = todo.priority !== 'none' ? priorityMeta[todo.priority] : null;
  const overdue = todo.dueDate && !todo.done && isOverdue(todo.dueDate);

  return (
    <li
      id={`todo-${todo.id}`}
      className={cn(
        'group flex items-center gap-3 rounded-2xl border border-indigo-100/80 bg-white px-3.5 py-2.5 shadow-sm shadow-indigo-500/5 transition-colors hover:border-indigo-200 dark:border-indigo-400/15 dark:bg-[#151b31] dark:shadow-none dark:hover:border-indigo-400/30',
        highlighted && 'border-indigo-400 ring-2 ring-indigo-500/20 dark:border-indigo-500',
      )}
    >
      <button
        onClick={onToggle}
        aria-label={todo.done ? '标记为未完成' : '标记为已完成'}
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
          todo.done
            ? 'border-transparent bg-gradient-to-br from-indigo-600 to-violet-500 text-white shadow-sm shadow-indigo-500/30'
            : 'border-zinc-300 hover:border-indigo-500 dark:border-zinc-600',
        )}
      >
        {todo.done && <Check size={13} strokeWidth={3} />}
      </button>

      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cn('text-sm break-all', todo.done ? 'text-zinc-400 line-through' : 'text-zinc-800 dark:text-zinc-100')}>
          {todo.title}
        </span>
        {todo.project && (
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
            @{todo.project}
          </span>
        )}
        {meta && (
          <span className={cn('flex items-center gap-1 text-[11px]', meta.text)} title={meta.label}>
            <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} />
            {meta.label}
          </span>
        )}
        {todo.dueDate && (
          <span className={cn('flex items-center gap-1 text-[11px]', overdue ? 'text-red-500' : 'text-zinc-500')}>
            <CalendarIcon size={11} />
            {formatDue(todo.dueDate)}
            {overdue ? ' · 已逾期' : ''}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 max-md:opacity-100">
        <button
          onClick={onEdit}
          title="编辑"
          className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-indigo-50 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
        >
          <Pencil size={14} />
        </button>
        <button
          onClick={onDelete}
          title="删除"
          className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </li>
  );
}

function TodoEditRow({ todo, onCancel }: { todo: Todo; onCancel: () => void }) {
  const [title, setTitle] = useState(todo.title);
  const [priority, setPriority] = useState<Priority>(todo.priority);
  const [project, setProject] = useState(todo.project);
  const [dueDate, setDueDate] = useState(todo.dueDate ?? '');

  const save = async () => {
    if (!title.trim()) return;
    await db.todos.where('id').equals(todo.id).modify((t) => {
      t.title = title.trim();
      t.priority = priority;
      t.project = project.trim().replace(/^@/, '');
      if (dueDate) t.dueDate = dueDate;
      else delete t.dueDate;
      t.updatedAt = Date.now();
    });
    onCancel();
  };

  return (
    <li className="rounded-2xl border border-indigo-300 bg-white p-3.5 shadow-sm shadow-indigo-500/10 dark:border-indigo-400/50 dark:bg-[#151b31]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-3"
      >
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onCancel();
          }}
          placeholder="待办内容"
          className="w-full rounded-xl border border-indigo-100 bg-transparent px-3 py-2 text-sm outline-none focus:border-indigo-400 dark:border-indigo-400/25"
        />
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
            优先级
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              className="h-8 rounded-xl border border-indigo-100 bg-white px-2 text-xs text-zinc-700 outline-none dark:border-indigo-400/25 dark:bg-white/10 dark:text-zinc-200"
            >
              <option value="none">无</option>
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
            项目
            <input
              value={project}
              onChange={(e) => setProject(e.target.value)}
              placeholder="可选"
              className="h-8 w-28 rounded-xl border border-indigo-100 bg-transparent px-2 text-xs outline-none focus:border-indigo-400 dark:border-indigo-400/25"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
            截止日期
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="h-8 rounded-xl border border-indigo-100 bg-transparent px-2 text-xs outline-none focus:border-indigo-400 dark:border-indigo-400/25"
            />
          </label>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-indigo-50 dark:hover:bg-white/5"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-500/25 transition-opacity hover:opacity-90"
            >
              保存
            </button>
          </div>
        </div>
      </form>
    </li>
  );
}
