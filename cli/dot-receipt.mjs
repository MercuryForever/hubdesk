// Standalone receiver. No workdesk configuration, network, SQLite or message access.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fstatSync, fsyncSync, lstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const validTicket = id =>
  typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
export const validThread = id =>
  typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);

// Only literal local paths suitable for a single-quoted PowerShell argument.
export function literalPath(path) {
  if (process.platform !== 'win32' || typeof path !== 'string' || !/^[a-z]:\\/i.test(path) ||
      path.length > 259 || path.slice(3).split('\\').some(s =>
        !/^[\p{L}\p{M}\p{Nd}._ -]+$/u.test(s) || /^ |[. ]$/.test(s) ||
        /^(?:con|prn|aux|nul|com\d|lpt\d)(?: *\.|$)/i.test(s))) throw new Error();
  return path;
}

// Node's lstat doesn't expose all Windows reparse tags. Inspect every component
// from the drive down, without following a junction to inspect its children.
// The program is constant; paths are data, never PowerShell source.
function checkLocal(path, publishTo) {
  const result = spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', [
      "$ErrorActionPreference='Stop'",
      '$p=$env:RECEIPT_PATH.Substring(0,3)',
      'if ([IO.DriveInfo]::new($p).DriveType -ne [IO.DriveType]::Fixed) { exit 1 }',
      'foreach ($part in $env:RECEIPT_PATH.Substring(3).Split([char]92)) {',
      '  $p=[IO.Path]::Combine($p,$part)',
      '  if ([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint) { exit 1 }',
      '}',
      // Move within the directory, with no overwrite even on a concurrent publish.
      'if ($env:RECEIPT_DEST) { [IO.File]::Move($p,$env:RECEIPT_DEST) }',
    ].join('\n')], {
      env: { SystemRoot: 'C:\\Windows', RECEIPT_PATH: path, RECEIPT_DEST: publishTo || '' },
      stdio: 'ignore', shell: false, windowsHide: true, timeout: 5000,
    });
  if (result.status !== 0) throw new Error();
}

function identity(stat) {
  return [stat.dev, stat.ino, stat.birthtimeNs].join('/');
}

export function receiptTarget(dir, thread) {
  if (!validThread(thread) || !/\\.+\\outputs$/i.test(literalPath(dir)) || dir.length > 205) throw new Error();
  checkLocal(dir);
  return { dir, thread, binding: receiptTargetIdentity({ dir, thread }) };
}

function receiptTargetIdentity({ dir, thread }) {
  const root = lstatSync(dir, { bigint: true });
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error();
  const key = createHash('sha256').update(dir + '|' + identity(root)).digest('hex');
  return thread + '|file-v1|' + key;
}

function receipt(target, ticket) {
  if (!validTicket(ticket)) throw new Error();
  const path = join(target.dir, 'hubdesk-' + ticket + '.json');
  const bytes = Buffer.from(JSON.stringify({ version: 1, ticket, thread: target.thread }));
  return { path, bytes };
}

export function matchesReceipt(target, ticket) {
  try {
    const { path, bytes } = receipt(target, ticket);
    const before = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (!before?.isFile() || before.isSymbolicLink() || before.nlink !== 1n ||
        before.size !== BigInt(bytes.length)) return false;
    checkLocal(path);
    const fd = openSync(path, 'r');
    try {
      const stat = fstatSync(fd, { bigint: true });
      if (identity(before) !== identity(stat) || stat.nlink !== 1n || !stat.isFile() ||
          receiptTargetIdentity(target) !== target.binding) return false;
      // Exact bytes also reject duplicate keys, extra fields, bad encodings and trailing data.
      const buf = Buffer.alloc(bytes.length + 1);
      return readSync(fd, buf) === bytes.length && buf.subarray(0, bytes.length).equals(bytes);
    } finally { closeSync(fd); }
  } catch { return false; }
}

function publish(ticket, dir) {
  if (!validTicket(ticket)) throw new Error();
  const target = receiptTarget(dir, process.env.CODEX_THREAD_ID);
  const { path, bytes } = receipt(target, ticket);
  if (!lstatSync(path, { throwIfNoEntry: false })) {
    const temp = join(dir, 'hubdesk-' + randomUUID() + '.tmp');
    const fd = openSync(temp, 'wx', 0o600);
    try {
      writeFileSync(fd, bytes);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    try { checkLocal(temp, path); }
    catch {
      if (!matchesReceipt(target, ticket)) throw new Error();
    }
  } else if (!matchesReceipt(target, ticket)) throw new Error();
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 4) throw new Error();
    publish(process.argv[2], process.argv[3]);
    console.log('{"event":"receipt_published"}');
  } catch {
    console.error('{"event":"receipt_rejected"}');
    process.exitCode = 1;
  }
}
