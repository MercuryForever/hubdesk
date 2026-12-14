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
