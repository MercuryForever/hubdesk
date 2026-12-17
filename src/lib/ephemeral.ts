import type { SyncConfig } from './sync/adapter';

// 临时信息 / 阅后即焚：data/ephemeral.json，独立于同步引擎读写（同 agents/messages）。
// note 明文、secret 为 AES-256-GCM 密文（payload = base64(密文+tag)，iv 单独存）。
// 密钥只存浏览器 localStorage，不进数据仓库；条目过期或读后删除。

export interface EphemeralItem {
  id: string;
  from: string;
  to: string;
  kind: 'note' | 'secret';
  payload: string;
  iv?: string;
  createdAt: number;
  expiresAt: number;
}

const KEY_STORAGE = 'hubdesk-ephemeral-key';
const DEVICE_STORAGE = 'hubdesk-device-name';
const PATH = 'data/ephemeral.json';

export function loadEphemeralKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveEphemeralKey(key: string): void {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    // ignore
  }
}

function b64encode(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function b64decode(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function loadDeviceName(): string {
  try {
    return localStorage.getItem(DEVICE_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveDeviceName(name: string): void {
  try {
    if (name) localStorage.setItem(DEVICE_STORAGE, name);
    else localStorage.removeItem(DEVICE_STORAGE);
  } catch {
    // ignore
  }
}

export function generateKey(): string {
  return b64encode(crypto.getRandomValues(new Uint8Array(32)));
}

async function importKey(): Promise<CryptoKey> {
  const raw = loadEphemeralKey();
  if (!raw) throw new Error('未配置临时信息密钥，请先在下方生成或导入');
  const bytes = b64decode(raw);
  if (bytes.length !== 32) throw new Error('临时信息密钥须为 32 字节（base64 编码）');
  return crypto.subtle.importKey('raw', bytes as BufferSource, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptText(text: string): Promise<{ iv: string; payload: string }> {
  const key = await importKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(text),
  );
  return { iv: b64encode(iv), payload: b64encode(new Uint8Array(cipher)) };
}

export async function decryptItem(item: EphemeralItem): Promise<string> {
  if (item.kind === 'note') return item.payload;
  const key = await importKey();
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64decode(item.iv ?? '') as BufferSource },
      key,
      b64decode(item.payload) as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('解密失败：密钥不正确或密文已损坏');
  }
}

interface FileState {
  items: EphemeralItem[];
  sha: string | null;
}

async function readFile(config: SyncConfig): Promise<FileState> {
  const url =
    `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}` +
    `/contents/${PATH}?ref=${encodeURIComponent(config.branch)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 404) return { items: [], sha: null };
  if (!res.ok) throw new Error(`读取临时信息失败（${res.status}）`);
  const data = (await res.json()) as { content?: string; sha?: string };
  const text = new TextDecoder().decode(b64decode((data.content ?? '').replace(/\s/g, '')));
  const parsed = JSON.parse(text) as { items?: EphemeralItem[] };
  return { items: Array.isArray(parsed.items) ? parsed.items : [], sha: data.sha ?? null };
}

async function writeFile(config: SyncConfig, items: EphemeralItem[], sha: string | null): Promise<void> {
  const url =
    `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}` +
    `/contents/${PATH}`;
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  const content = b64encode(
    new TextEncoder().encode(JSON.stringify({ version: 1, items: sorted }, null, 2) + '\n'),
  );
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: 'ephemeral: update',
      content,
      branch: config.branch,
      ...(sha ? { sha } : {}),
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`写入临时信息失败（${res.status}），请稍后重试`);
}

function purgeExpired(items: EphemeralItem[]): EphemeralItem[] {
  const now = Date.now();
  return items.filter((i) => i.expiresAt > now);
}

export async function listEphemeral(config: SyncConfig): Promise<EphemeralItem[]> {
  const { items } = await readFile(config);
  return purgeExpired(items).sort((a, b) => b.createdAt - a.createdAt);
}

export async function sendEphemeral(
  config: SyncConfig,
  to: string,
  text: string,
  ttlMinutes: number,
  plain: boolean,
): Promise<void> {
  const now = Date.now();
  const item: EphemeralItem = {
    id: crypto.randomUUID(),
    from: loadDeviceName() ? `web:${loadDeviceName()}` : 'web',
    to,
    kind: plain ? 'note' : 'secret',
    payload: text,
    createdAt: now,
    expiresAt: now + Math.max(1, ttlMinutes) * 60_000,
  };
  if (!plain) {
    const enc = await encryptText(text);
    item.iv = enc.iv;
    item.payload = enc.payload;
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const { items, sha } = await readFile(config);
    try {
      await writeFile(config, [...purgeExpired(items), item], sha);
      return;
    } catch (err) {
      if (attempt === 2) throw err;
    }
  }
}

export async function burnEphemeral(config: SyncConfig, id: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { items, sha } = await readFile(config);
    try {
      await writeFile(config, purgeExpired(items).filter((i) => i.id !== id), sha);
      return;
    } catch (err) {
      if (attempt === 2) throw err;
    }
  }
}
