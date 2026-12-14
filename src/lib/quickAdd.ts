import { addDays, toDateStr } from './date';
import type { Priority } from './types';

export interface ParsedTodo {
  title: string;
  project: string;
  priority: Priority;
  dueDate?: string;
}

const WEEKDAYS: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function extractQuickDate(raw: string, now = new Date()): { text: string; dueDate?: string } {
  let text = ` ${raw} `;
  let dueDate: string | undefined;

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
    const week = text.match(/(下)?(?:周|星期|礼拜)([一二三四五六日天])/);
    if (week) {
      const target = WEEKDAYS[week[2]];
      const nowIdx = (now.getDay() + 6) % 7;
      const targetIdx = (target + 6) % 7;
      let diff: number;
      if (week[1]) {
        diff = 7 - nowIdx + targetIdx;
      } else {
        diff = (targetIdx - nowIdx + 7) % 7;
        if (diff === 0) diff = 7;
      }
      dueDate = toDateStr(addDays(now, diff));
      text = text.replace(week[0], ' ');
    }
  }

  if (!dueDate) {
    const iso = text.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (iso) {
      const m = Number(iso[2]);
      const d = Number(iso[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        dueDate = `${iso[1]}-${pad2(m)}-${pad2(d)}`;
        text = text.replace(iso[0], ' ');
      }
    }
  }

  return { text, dueDate };
}

export function parseQuickAdd(raw: string): ParsedTodo {
  let text = ` ${raw} `;
  let project = '';
  let priority: Priority = 'none';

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

  const extracted = extractQuickDate(text);
  text = extracted.text;

  return {
    title: text.replace(/\s+/g, ' ').trim(),
    project,
    priority,
    dueDate: extracted.dueDate,
  };
}

export interface ParsedNoteCapture {
  title: string;
  content: string;
  tags: string[];
}

export function parseNoteCapture(raw: string): ParsedNoteCapture {
  const tags: string[] = [];
  const withoutTags = raw.replace(/(^|\s)#([^\s#]+)/g, (_, lead: string, tag: string) => {
    const cleaned = tag.replace(/[，,。.;；]+$/, '');
    if (cleaned) tags.push(cleaned);
    return lead;
  });
  const lines = withoutTags.replace(/\r\n?/g, '\n').split('\n');
  const titleIndex = lines.findIndex((l) => l.trim() !== '');
  if (titleIndex === -1) return { title: '', content: '', tags: Array.from(new Set(tags)) };
  const title = lines[titleIndex].trim();
  const content = lines
    .slice(titleIndex + 1)
    .join('\n')
    .trim();
  return {
    title,
    content,
    tags: Array.from(new Set(tags)),
  };
}

export interface ParsedBookmarkCapture {
  title: string;
  url: string;
  category: string;
  description: string;
}

const URL_TOKEN_RE =
  /(https?:\/\/[^\s]+|localhost(?::\d+)?(?:\/[^\s]*)?|(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s]*)?)/i;

export function normalizeUrl(input: string): string {
  const v = input.trim();
  if (!v) return '';
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

export function hostnameOf(url: string): string {
  try {
    return new URL(normalizeUrl(url)).hostname;
  } catch {
    return url;
  }
}

export function parseBookmarkCapture(raw: string): ParsedBookmarkCapture {
  let text = ` ${raw.trim()} `;
  let url = '';
  const urlMatch = text.match(URL_TOKEN_RE);
  if (urlMatch) {
    url = normalizeUrl(urlMatch[1].replace(/[，,。.;；)）\]]+$/, ''));
    text = text.replace(urlMatch[0], ' ');
  }

  let category = '';
  const catMatch = text.match(/\s@([^\s@]+)/);
  if (catMatch) {
    category = catMatch[1].replace(/[，,。.;；]+$/, '');
    text = text.replace(catMatch[0], ' ');
  }

  const title = text.replace(/\s+/g, ' ').trim() || (url ? hostnameOf(url) : '');
  return { title, url, category, description: '' };
}

export interface ParsedEventCapture {
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
}

function extractQuickTime(raw: string): { text: string; startTime?: string; endTime?: string } {
  let text = raw;
  let startTime: string | undefined;
  let endTime: string | undefined;

  const range = text.match(
    /(?:^|\s)([01]?\d|2[0-3])[:：]([0-5]\d)\s*[-~—–至到]\s*([01]?\d|2[0-3])[:：]([0-5]\d)(?=\s|$)/,
  );
  if (range) {
    startTime = `${pad2(Number(range[1]))}:${range[2]}`;
    endTime = `${pad2(Number(range[3]))}:${range[4]}`;
    text = text.replace(range[0], ' ');
  }

  if (!startTime) {
    const single = text.match(/(?:^|\s)([01]?\d|2[0-3])[:：]([0-5]\d)(?=\s|$)/);
    if (single) {
      startTime = `${pad2(Number(single[1]))}:${single[2]}`;
      text = text.replace(single[0], ' ');
    }
  }

  if (!startTime) {
    const cn = text.match(/(?:^|\s)([01]?\d|2[0-3])点(半|([0-5]?\d)分?)?(?=\s|$)/);
    if (cn) {
      const h = pad2(Number(cn[1]));
      const m = cn[2] === '半' ? '30' : pad2(Number(cn[3] ?? 0));
      startTime = `${h}:${m}`;
      text = text.replace(cn[0], ' ');
    }
  }

  return { text, startTime, endTime };
}

export function parseEventCapture(raw: string): ParsedEventCapture {
  const dated = extractQuickDate(raw);
  const timed = extractQuickTime(dated.text);
  const now = new Date();
  return {
    title: timed.text.replace(/\s+/g, ' ').trim(),
    date: dated.dueDate ?? toDateStr(now),
    startTime: timed.startTime,
    endTime: timed.endTime,
  };
}
