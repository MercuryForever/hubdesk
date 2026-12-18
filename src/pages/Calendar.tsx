import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, ListTodo, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Modal from '../components/Modal';
import { db, deleteEvent, uid } from '../lib/db';
import { formatDateLabel, parseDateStr, toDateStr, todayStr } from '../lib/date';
import type { CalendarEvent, EventColor, Todo } from '../lib/types';
import { cn } from '../lib/utils';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

const colorMeta: Record<EventColor, { label: string; dot: string; chip: string; text: string; ring: string }> = {
  indigo: {
    label: '靛蓝',
    dot: 'bg-indigo-500',
    chip: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
    text: 'text-indigo-600 dark:text-indigo-400',
    ring: 'ring-indigo-500',
  },
  emerald: {
    label: '绿色',
    dot: 'bg-emerald-500',
    chip: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    text: 'text-emerald-600 dark:text-emerald-400',
    ring: 'ring-emerald-500',
  },
  amber: {
    label: '琥珀',
    dot: 'bg-amber-500',
    chip: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    text: 'text-amber-600 dark:text-amber-400',
    ring: 'ring-amber-500',
  },
  rose: {
    label: '玫红',
    dot: 'bg-rose-500',
    chip: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
    text: 'text-rose-600 dark:text-rose-400',
    ring: 'ring-rose-500',
  },
  sky: {
    label: '天蓝',
    dot: 'bg-sky-500',
    chip: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
    text: 'text-sky-600 dark:text-sky-400',
    ring: 'ring-sky-500',
  },
  violet: {
    label: '紫罗兰',
    dot: 'bg-violet-500',
    chip: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
    text: 'text-violet-600 dark:text-violet-400',
    ring: 'ring-violet-500',
  },
};

const COLOR_KEYS = Object.keys(colorMeta) as EventColor[];

function timeRange(e: CalendarEvent): string {
  if (!e.startTime) return '全天';
  return e.endTime ? `${e.startTime}–${e.endTime}` : e.startTime;
}

function sortEvents(list: CalendarEvent[]): CalendarEvent[] {
  return [...list].sort((a, b) => {
    const ta = a.startTime ?? '';
    const tb = b.startTime ?? '';
    if (ta !== tb) return ta.localeCompare(tb);
    return a.title.localeCompare(b.title);
  });
}

export default function CalendarPage() {
  const events = useLiveQuery(() => db.events.toArray(), []) ?? [];
  const todos = useLiveQuery(() => db.todos.toArray(), []) ?? [];
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const today = todayStr();
  const initialDate = params.get('date') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('date')!) ? params.get('date')! : today;

  const [cursor, setCursor] = useState(() => {
    const d = parseDateStr(initialDate);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const newParam = params.get('new');
  const dateParam = params.get('date');

  useEffect(() => {
    if (!newParam) return;
    setEditing(null);
    setDialogOpen(true);
    navigate('/calendar', { replace: true });
  }, [newParam, navigate]);

  useEffect(() => {
    if (!dateParam || !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) return;
    const d = parseDateStr(dateParam);
    setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelectedDate(dateParam);
    navigate('/calendar', { replace: true });
  }, [dateParam, navigate]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      const list = map.get(e.date) ?? [];
      list.push(e);
      map.set(e.date, list);
    }
    for (const [k, list] of map) map.set(k, sortEvents(list));
    return map;
  }, [events]);

  const todosByDate = useMemo(() => {
    const map = new Map<string, Todo[]>();
    for (const t of todos) {
      if (!t.dueDate) continue;
      const list = map.get(t.dueDate) ?? [];
      list.push(t);
      map.set(t.dueDate, list);
    }
    return map;
  }, [todos]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const cells = Array.from({ length: cellCount }, (_, i) => new Date(year, month, 1 - firstWeekday + i));

  const moveMonth = (delta: number) => setCursor(new Date(year, month + delta, 1));
  const goToday = () => {
    const now = new Date();
    setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(todayStr());
  };

  const selectedEvents = eventsByDate.get(selectedDate) ?? [];
  const selectedTodos = todosByDate.get(selectedDate) ?? [];
  const monthEventCount = events.filter((e) => e.date.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`)).length;

  const openAdd = (date: string) => {
    setSelectedDate(date);
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (event: CalendarEvent) => {
    setSelectedDate(event.date);
    setEditing(event);
    setDialogOpen(true);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3 sm:mb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">日历</h1>
            <p className="mt-1 text-sm text-zinc-500">
              {year}年{month + 1}月 · {monthEventCount} 个日程
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-indigo-100 bg-white dark:border-indigo-400/15 dark:bg-[#151b31]">
              <button
                onClick={() => moveMonth(-1)}
                title="上个月"
                className="rounded-l-lg p-2 text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-zinc-800 dark:hover:bg-white/5 dark:hover:text-zinc-100"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                onClick={goToday}
                className="border-x border-indigo-100 px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-indigo-50 dark:border-indigo-400/15 dark:text-zinc-200 dark:hover:bg-white/5"
              >
                今天
              </button>
              <button
                onClick={() => moveMonth(1)}
                title="下个月"
                className="rounded-r-lg p-2 text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-zinc-800 dark:hover:bg-white/5 dark:hover:text-zinc-100"
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <button
              onClick={() => openAdd(selectedDate)}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
            >
              <Plus size={15} /> 添加日程
            </button>
          </div>
        </header>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="overflow-hidden rounded-2xl border border-indigo-100 bg-white dark:border-indigo-400/15 dark:bg-[#151b31]/50">
            <div className="grid grid-cols-7 border-b border-indigo-100 bg-indigo-50/70 text-center text-xs font-medium text-zinc-500 dark:border-indigo-400/15 dark:bg-[#151b31]/70">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-2">
                  {w}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((d, idx) => {
                const ds = toDateStr(d);
                const inMonth = d.getMonth() === month;
                const isToday = ds === today;
                const isSelected = ds === selectedDate;
                const dayEvents = eventsByDate.get(ds) ?? [];
                const dayTodos = todosByDate.get(ds) ?? [];
                const entries = [
                  ...dayEvents.map((e) => ({ kind: 'event' as const, event: e })),
                  ...dayTodos.map((t) => ({ kind: 'todo' as const, todo: t })),
                ];
                const visible = entries.slice(0, 3);
                const extra = entries.length - visible.length;
                const lastCol = idx % 7 === 6;

                return (
                  <div
                    key={ds}
                    onClick={() => setSelectedDate(ds)}
                    onDoubleClick={() => openAdd(ds)}
                    className={cn(
                      'group relative min-h-[68px] cursor-pointer border-b border-zinc-100 p-1 transition-colors sm:min-h-[104px] sm:p-1.5 dark:border-indigo-400/15/70',
                      !lastCol && 'border-r',
                      !inMonth && 'bg-indigo-50/60 dark:bg-[#0b0e1a]/40',
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-500/10'
                        : 'hover:bg-indigo-50/60 dark:hover:bg-white/5/40',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          'flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-medium sm:h-6 sm:w-6 sm:text-xs',
                          isToday
                            ? 'bg-indigo-600 text-white'
                            : inMonth
                              ? 'text-zinc-700 dark:text-zinc-200'
                              : 'text-zinc-400 dark:text-zinc-600',
                        )}
                      >
                        {d.getDate()}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openAdd(ds);
                        }}
                        title="添加日程"
                        className="rounded p-0.5 text-zinc-400 opacity-0 transition-opacity hover:bg-indigo-100 hover:text-indigo-600 group-hover:opacity-100 max-md:opacity-100 dark:hover:bg-indigo-500/20"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    <div className="mt-1 hidden space-y-0.5 sm:block">
                      {visible.map((entry) =>
                        entry.kind === 'event' ? (
                          <button
                            key={`e-${entry.event.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openEdit(entry.event);
                            }}
                            className={cn(
                              'flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[11px]',
                              colorMeta[entry.event.color].chip,
                            )}
                            title={`${timeRange(entry.event)} ${entry.event.title}`}
                          >
                            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', colorMeta[entry.event.color].dot)} />
                            {entry.event.startTime && <span className="shrink-0 tabular-nums">{entry.event.startTime}</span>}
                            <span className="truncate">{entry.event.title}</span>
                          </button>
                        ) : (
                          <div
                            key={`t-${entry.todo.id}`}
                            className={cn(
                              'flex items-center gap-1 truncate px-1 py-0.5 text-[11px]',
                              entry.todo.done
                                ? 'text-zinc-400 line-through'
                                : entry.todo.dueDate && entry.todo.dueDate < today
                                  ? 'text-red-500'
                                  : 'text-zinc-600 dark:text-zinc-300',
                            )}
                            title={`待办：${entry.todo.title}`}
                          >
                            <span
                              className={cn(
                                'h-1.5 w-1.5 shrink-0 rounded-full border',
                                entry.todo.done
                                  ? 'border-zinc-300 bg-zinc-300 dark:border-zinc-600 dark:bg-zinc-600'
                                  : 'border-zinc-400',
                              )}
                            />
                            <span className="truncate">{entry.todo.title}</span>
                          </div>
                        ),
                      )}
                      {extra > 0 && <div className="px-1 text-[10px] text-zinc-400">+{extra} 更多</div>}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1 sm:hidden">
                      {entries.slice(0, 5).map((entry) =>
                        entry.kind === 'event' ? (
                          <span
                            key={`me-${entry.event.id}`}
                            className={cn('h-1.5 w-1.5 rounded-full', colorMeta[entry.event.color].dot)}
                            title={`${timeRange(entry.event)} ${entry.event.title}`}
                          />
                        ) : (
                          <span
                            key={`mt-${entry.todo.id}`}
                            className={cn(
                              'h-1.5 w-1.5 rounded-full border',
                              entry.todo.done
                                ? 'border-zinc-300 bg-zinc-300 dark:border-zinc-600 dark:bg-zinc-600'
                                : 'border-zinc-400',
                            )}
                            title={`待办：${entry.todo.title}`}
                          />
                        ),
                      )}
                      {entries.length > 5 && (
                        <span className="text-[9px] leading-none text-zinc-400">+{entries.length - 5}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <aside className="rounded-2xl border border-indigo-100 bg-white p-4 dark:border-indigo-400/15 dark:bg-[#151b31]/50">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">{formatDateLabel(selectedDate)}</div>
                <div className="mt-0.5 text-xs text-zinc-400">
                  {selectedEvents.length} 个日程 · {selectedTodos.length} 个待办
                </div>
              </div>
              <button
                onClick={() => openAdd(selectedDate)}
                title="添加日程"
                className="rounded-xl bg-indigo-600 p-1.5 text-white transition-colors hover:bg-indigo-500"
              >
                <Plus size={15} />
              </button>
            </div>

            {selectedEvents.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-indigo-100 py-6 text-xs text-zinc-400 dark:border-indigo-400/15">
                <CalendarDays size={20} strokeWidth={1.5} />
                当日暂无日程
              </div>
            ) : (
              <ul className="space-y-2">
                {selectedEvents.map((e) => {
                  const meta = colorMeta[e.color];
                  return (
                    <li
                      key={e.id}
                      className="group relative rounded-xl border border-indigo-100 p-3 transition-colors hover:border-zinc-300 dark:border-indigo-400/15 dark:hover:border-zinc-700"
                    >
                      <div className="flex items-start gap-2 pr-12">
                        <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', meta.dot)} />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium break-words text-zinc-800 dark:text-zinc-100">{e.title}</div>
                          <div className={cn('mt-0.5 flex items-center gap-1 text-xs', meta.text)}>
                            <Clock size={11} />
                            {timeRange(e)}
                          </div>
                          {e.description && (
                            <p className="mt-1.5 text-xs leading-relaxed break-words whitespace-pre-wrap text-zinc-500">
                              {e.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="absolute top-2 right-2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 max-md:opacity-100">
                        <button
                          onClick={() => openEdit(e)}
                          title="编辑"
                          className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-indigo-50 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          onClick={() => void deleteEvent(e.id)}
                          title="删除"
                          className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {selectedTodos.length > 0 && (
              <div className="mt-5 border-t border-indigo-100 pt-4 dark:border-indigo-400/15">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
                  <ListTodo size={13} /> 当日待办
                </h3>
                <ul className="space-y-1">
                  {selectedTodos.map((t) => (
                    <li key={t.id}>
                      <button
                        onClick={() => navigate(`/todos?id=${t.id}`)}
                        className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition-colors hover:bg-indigo-50 dark:hover:bg-white/5"
                      >
                        <span
                          className={cn(
                            'h-3.5 w-3.5 shrink-0 rounded border',
                            t.done
                              ? 'border-indigo-500 bg-indigo-500'
                              : t.dueDate && t.dueDate < today
                                ? 'border-red-400'
                                : 'border-zinc-300 dark:border-zinc-600',
                          )}
                        />
                        <span
                          className={cn(
                            'truncate',
                            t.done ? 'text-zinc-400 line-through' : 'text-zinc-700 dark:text-zinc-200',
                          )}
                        >
                          {t.title}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </div>

      <EventDialog
        open={dialogOpen}
        event={editing}
        defaultDate={selectedDate}
        onClose={() => setDialogOpen(false)}
      />
    </div>
  );
}

const inputCls =
  'h-9 w-full rounded-xl border border-indigo-100 bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500';

function EventDialog({
  open,
  event,
  defaultDate,
  onClose,
}: {
  open: boolean;
  event: CalendarEvent | null;
  defaultDate: string;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [color, setColor] = useState<EventColor>('indigo');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(event?.title ?? '');
    setDate(event?.date ?? defaultDate);
    setStartTime(event?.startTime ?? '');
    setEndTime(event?.endTime ?? '');
    setColor(event?.color ?? 'indigo');
    setDescription(event?.description ?? '');
    setError('');
  }, [open, event, defaultDate]);

  const save = async () => {
    if (!title.trim()) {
      setError('请填写日程标题');
      return;
    }
    if (!date) {
      setError('请选择日期');
      return;
    }
    if (startTime && endTime && endTime < startTime) {
      setError('结束时间不能早于开始时间');
      return;
    }
    const now = Date.now();
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const start = startTime || undefined;
    const end = start && endTime ? endTime : undefined;
    if (event) {
      await db.events.where('id').equals(event.id).modify((item) => {
        item.title = cleanTitle;
        item.date = date;
        item.description = cleanDesc;
        item.color = color;
        if (start) item.startTime = start;
        else delete item.startTime;
        if (end) item.endTime = end;
        else delete item.endTime;
        item.updatedAt = now;
      });
    } else {
      await db.events.add({
        id: uid(),
        title: cleanTitle,
        date,
        description: cleanDesc,
        color,
        ...(start ? { startTime: start } : {}),
        ...(end ? { endTime: end } : {}),
        createdAt: now,
        updatedAt: now,
      });
    }
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={event ? '编辑日程' : '添加日程'}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-3.5"
      >
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-zinc-500">标题</span>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：项目周会" className={inputCls} />
        </label>
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
          <label className="col-span-2 block sm:col-span-1">
            <span className="mb-1 block text-xs font-medium text-zinc-500">日期</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-500">开始时间</span>
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-500">结束时间</span>
            <input
              type="time"
              value={endTime}
              disabled={!startTime}
              onChange={(e) => setEndTime(e.target.value)}
              className={cn(inputCls, 'disabled:cursor-not-allowed disabled:opacity-50')}
            />
          </label>
        </div>
        <p className="-mt-1.5 text-[11px] text-zinc-400">开始时间留空表示全天日程</p>
        <div>
          <span className="mb-1.5 block text-xs font-medium text-zinc-500">颜色</span>
          <div className="flex flex-wrap items-center gap-2">
            {COLOR_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                title={colorMeta[key].label}
                onClick={() => setColor(key)}
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full transition-transform sm:h-7 sm:w-7',
                  color === key ? 'scale-110 ring-2 ring-offset-2 ring-offset-white dark:ring-offset-zinc-900' : 'opacity-70 hover:opacity-100',
                  colorMeta[key].ring,
                )}
              >
                <span className={cn('h-4 w-4 rounded-full', colorMeta[key].dot)} />
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-zinc-500">备注</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="可选"
            className={cn(inputCls, 'h-auto resize-none py-2')}
          />
        </label>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-3.5 py-2 text-sm font-medium text-zinc-500 transition-colors hover:bg-indigo-50 dark:hover:bg-white/5"
          >
            取消
          </button>
          <button
            type="submit"
            className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
          >
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}
