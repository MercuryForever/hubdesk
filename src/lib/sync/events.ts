let suppressed = 0;
const listeners = new Set<() => void>();

export function notifyLocalChange(): void {
  for (const fn of listeners) fn();
}

export function onLocalChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function isNotifySuppressed(): boolean {
  return suppressed > 0;
}

export async function suppressNotify<T>(fn: () => Promise<T>): Promise<T> {
  suppressed += 1;
  try {
    return await fn();
  } finally {
    suppressed -= 1;
  }
}
