import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db, toggleTodo, uid } from '../../lib/db';
import { changeMilestones } from '../../lib/projectState';
import type { Milestone, Project } from '../../lib/types';
import ProjectSummary from './ProjectSummary';

const action = 'inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-white/10';

export default function ProjectBoard({ project, onEdit }: { project: Project; onEdit: () => void }) {
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const todos = useLiveQuery(() => db.todos.where('project').anyOf(project.slug, project.id).toArray(),
    [project.slug, project.id], []);
  const items = project.milestones ?? [];

  function reset() {
    setEditing('');
    setTitle('');
  }

  async function change(update: (items: Milestone[]) => void, finish = false) {
    setError('');
    setBusy(true);
    try {
      const count = await db.projects.where('id').equals(project.id).modify((record) => {
        changeMilestones(record, update);
      });
      if (!count) throw new Error('项目已不存在');
      if (finish) reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const value = title.trim();
    if (!value || busy) return;
    void change((list) => {
      if (!editing) {
        list.push({ id: uid(), title: value, accepted: false });
        return;
      }
      const item = list.find((m) => m.id === editing);
      if (!item) throw new Error('里程碑已不存在');
      if (item.title !== value) {
        item.title = value;
        item.accepted = false;
      }
    }, true);
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-6xl items-start gap-6 p-4 md:p-8 lg:grid-cols-[2fr_3fr]">
        <section className="min-w-0 rounded-2xl border border-indigo-100 bg-white p-5 dark:border-white/10 dark:bg-[#151b31]">
          <ProjectSummary project={project} />
          <button className={action + ' mt-4'} onClick={onEdit}><Pencil size={14} />编辑推进信息</button>
        </section>
        <div className="min-w-0 space-y-8">
          <section>
            <h2 className="font-semibold">里程碑</h2>
            <p className="my-2 text-xs text-zinc-500 dark:text-zinc-400">勾选表示已验收。修改内容后需重新验收。</p>
            <ul className="divide-y divide-indigo-100 dark:divide-white/10">
              {items.map((item) => (
                <li className="flex items-center gap-2 py-2 text-sm" key={item.id}>
                  <label className="flex min-w-0 flex-1 items-center gap-3 [overflow-wrap:anywhere]">
                    <input type="checkbox" className="size-4 shrink-0 accent-indigo-600" disabled={busy}
                      checked={item.accepted} onChange={() => void change((list) => {
                        const target = list.find((m) => m.id === item.id);
                        if (!target || target.title !== item.title) throw new Error('里程碑已变化，请重新确认');
                        target.accepted = !item.accepted;
                      })} />
                    {item.title}
                  </label>
                  <button className={action} disabled={busy} onClick={() => {
                    setEditing(item.id);
                    setTitle(item.title);
                    document.getElementById('milestone-title')?.focus();
                  }}>编辑</button>
                  <button className={action} aria-label={'删除里程碑 ' + item.title} disabled={busy}
                    onClick={() => {
                      if (window.confirm('删除这项里程碑？')) void change((list) => {
                        const index = list.findIndex((m) => m.id === item.id);
                        if (index >= 0) list.splice(index, 1);
                      }, editing === item.id);
                    }}><X size={16} /></button>
                </li>
              ))}
            </ul>
            <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <input id="milestone-title" aria-label="里程碑内容" value={title} disabled={busy}
                onChange={(e) => setTitle(e.target.value)} placeholder="填写可验收的成果"
                className="h-10 min-w-0 flex-1 rounded-xl border border-indigo-200 px-3 text-sm dark:border-white/20" />
              <button disabled={busy || !title.trim()} className="flex items-center rounded-xl bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50">
                {editing ? '保存' : <><Plus size={16} />添加</>}
              </button>
              {editing && <button type="button" className={action} onClick={reset}>取消</button>}
            </form>
            {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}
          </section>
          <section className="border-t border-indigo-100 pt-5 dark:border-white/10">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">关联待办 · {todos.length}</h2>
              <Link to="/todos" className={action}>管理待办 →</Link>
            </div>
            <p className="my-2 text-xs text-zinc-500 [overflow-wrap:anywhere] dark:text-zinc-400">
              待办中使用 @{project.slug} 关联。完成待办不计入验收进度。
            </p>
            {todos.map((t) => (
              <label key={t.id} className="flex items-center gap-3 py-2 text-sm [overflow-wrap:anywhere]">
                <input type="checkbox" checked={t.done} className="size-4 shrink-0 accent-indigo-600"
                  onChange={() => void toggleTodo(t.id).catch(() => setError('待办更新失败，请重试'))} />
                <span className={t.done ? 'text-zinc-500 line-through dark:text-zinc-400' : ''}>{t.title}</span>
              </label>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
