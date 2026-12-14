function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(): string {
  return toDateStr(new Date());
}

export function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}

export function formatDue(due: string): string {
  const today = todayStr();
  if (due === today) return '今天';
  if (due === toDateStr(addDays(new Date(), 1))) return '明天';
  if (due === toDateStr(addDays(new Date(), -1))) return '昨天';
  const [y, m, d] = due.split('-').map(Number);
  const now = new Date();
  return y === now.getFullYear() ? `${m}月${d}日` : `${y}-${pad(m)}-${pad(d)}`;
}

export function isOverdue(due: string): boolean {
  return due < todayStr();
}

export function parseDateStr(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDateLabel(date: string): string {
  const d = parseDateStr(date);
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const today = todayStr();
  if (date === today) return `今天 · ${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;
  if (date === toDateStr(addDays(new Date(), 1))) {
    return `明天 · ${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;
  }
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;
}
