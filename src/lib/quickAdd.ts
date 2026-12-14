import { addDays, toDateStr } from './date';
import type { Priority } from './types';

export interface ParsedTodo {
  title: string;
  project: string;
  priority: Priority;
  dueDate?: string;
}

const WEEKDAYS: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

export function parseQuickAdd(raw: string): ParsedTodo {
  let text = ` ${raw} `;
  let project = '';
  let priority: Priority = 'none';
  let dueDate: string | undefined;

  const projectMatch = text.match(/\s@([^\s@]+)/);
  if (projectMatch) {
    project = projectMatch[1];
    text = text.replace(projectMatch[0], ' ');
  }

  const prioMatch = text.match(/\s!(high|medium|low|h|m|l|1|2|3)(\s)/i);
  if (prioMatch) {
    const v = prioMatch[1].toLowerCase();
    if (v === 'high' || v === 'h' || v === '1') priority = 'high';
    else if (v === 'medium' || v === 'm' || v === '2') priority = 'medium';
    else priority = 'low';
    text = text.replace(prioMatch[0], ' ');
  }

  const now = new Date();
  const relative: [RegExp, number][] = [
    [/大后天/, 3],
    [/后天/, 2],
    [/明天|tomorrow/i, 1],
    [/今天|today/i, 0],
  ];
  for (const [re, offset] of relative) {
    if (re.test(text)) {
      dueDate = toDateStr(addDays(now, offset));
      text = text.replace(re, ' ');
      break;
    }
  }

  if (!dueDate) {
    const week = text.match(/周([一二三四五六日天])/);
    if (week) {
      const target = WEEKDAYS[week[1]];
      let diff = (target - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      dueDate = toDateStr(addDays(now, diff));
      text = text.replace(week[0], ' ');
    }
  }

  if (!dueDate) {
    const iso = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) {
      dueDate = `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
      text = text.replace(iso[0], ' ');
    }
  }

  return { title: text.replace(/\s+/g, ' ').trim(), project, priority, dueDate };
}
