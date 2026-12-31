import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { MESSAGE_KINDS, MAX_MESSAGE_BYTES } from './core.mjs';
import { exclusivePoll, openOutbox } from './dot-outbox.mjs';
import { matchesReceipt, receiptTarget } from './dot-receipt.mjs';
import { codexHandoff, validThread, validTicket } from './dot-handoff.mjs';

const URL = 'https://api.github.com/repos/MercuryForever/misc-backup/contents/data/messages.json?ref=main';
const MAX_BYTES = 16 * 1024 * 1024;
const validTag = tag => typeof tag === 'string' && /^(?:W\/)?"[a-zA-Z0-9_.:+/=-]{1,160}"$/.test(tag);

function unreadIds(file) {
  if (file?.version !== 1 || !Array.isArray(file.items)) throw new Error();
  const found = new Set();
  const seen = new Set();
  let filtered = 0;
  for (const msg of file.items) {
    if (!validTicket(msg?.id)) continue;
    if (seen.has(msg.id)) {
      found.delete(msg.id);
      continue;
    }
    seen.add(msg.id);
    if (typeof msg.to !== 'string' || !msg.to.trim() ||
        !['unread', 'ack', 'done'].includes(msg.status) || typeof msg.claimedBy !== 'string' ||
        !Number.isFinite(msg.leaseExpiresAt) || msg.leaseExpiresAt < 0) continue;
    if (msg.to !== 'dot' || msg.status !== 'unread' || msg.claimedBy || msg.leaseExpiresAt > 0) {
      filtered++;
      continue;
    }
    // CLI and Muse accept any nonblank sender. Never persist or forward it.
    if (typeof msg.from !== 'string' || !msg.from.trim() || !MESSAGE_KINDS.includes(msg.kind)) continue;
    if (typeof msg.body !== 'string' || !msg.body.trim() || Buffer.byteLength(msg.body) > MAX_MESSAGE_BYTES) continue;
    if (!Number.isSafeInteger(msg.createdAt) || msg.createdAt <= 0 ||
        !Number.isSafeInteger(msg.updatedAt) || msg.updatedAt < msg.createdAt) continue;
    if (!['subject', 'replyTo', 'projectSlug'].every(k => typeof msg[k] === 'string')) continue;
    found.add(msg.id);
  }
  return { ids: found, filtered, invalid: file.items.length - found.size - filtered };
}

async function readRaw(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Error();
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

function backoff(response, failures, now) {
  let wait = Math.min(900, 30 * 2 ** Math.min(failures, 5)) * 1000;
  if (response && [403, 429, 503].includes(response.status)) {
    const retry = response.headers.get('retry-after');
    const exhausted = response.headers.get('x-ratelimit-remaining') === '0';
    const reset = exhausted ? Number(response.headers.get('x-ratelimit-reset')) * 1000 : 0;
    const after = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now;
    wait = Math.max(wait, 60000, after || 0, reset - now || 0);
  }
  return now + Math.min(wait, 86400000);
}

async function check({ request, token, timeoutMs, clock }, cursor) {
  let response;
  let error = 'network';
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    if (cursor.etag !== null && !validTag(cursor.etag)) throw new Error();
    response = await request(URL, {
      method: 'GET', redirect: 'error', signal,
      headers: {
        Accept: 'application/vnd.github.raw+json',
        'X-GitHub-Api-Version': '2022-11-28',
        Authorization: 'Bearer ' + token,
        ...(cursor.etag && { 'If-None-Match': cursor.etag }),
      },
    });
    const etag = response.headers.get('etag');
    error = 'invalid_response';
    if (response.status === 304 && cursor.etag && (!etag || etag === cursor.etag)) {
      return { http: 304, etag: cursor.etag, ids: null };
    }
    if (response.status !== 200) {
      if (response.status !== 304) error = 'http';
      throw new Error();
    }
    if (!validTag(etag) || etag.includes(token)) throw new Error();
    return { http: 200, etag, ...unreadIds(await readRaw(response)) };
  } catch {
    // Never pass remote error bodies, exception strings, headers or credentials to logs.
    if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
    return {
      error: signal.aborted ? 'timeout' : error,
      http: response?.status ?? null,
      retryAt: backoff(response, cursor.failures, clock()),
    };
  }
}

function probeDirectory(dir) {
  return join(dir, '..', 'dot-probe-v1');
}

// Never enumerate the workspace. Even an exhausted ticket can still arrive.
function collect(box, target, binding, clock) {
  if (!target) return;
  for (const { ticket } of box.pendingTickets(binding)) {
    if (matchesReceipt(target, ticket)) box.started(ticket, clock(), binding);
  }
}

function withVerifiedBinding(dir, thread, use, target) {
  if (!validThread(thread)) return null;
  const probes = openOutbox(probeDirectory(dir));
  try {
    const receiver = target?.binding ?? thread;
    collect(probes, target, receiver, Date.now);
    return probes.withVerifiedBinding(receiver, use);
  } finally { probes.close(); }
}

// Explicit local-only import. Use the same lock order as pollOnce.
async function fileStatus(dir, probe, target) {
  const run = () => {
    const box = openOutbox(dir);
    try {
      let verified;
      if (probe) {
        collect(box, target, target.binding, Date.now);
        verified = box.withVerifiedBinding(target.binding, () => true);
      } else {
        verified = withVerifiedBinding(dir, target.thread, binding => {
          collect(box, target, binding, Date.now);
          return true;
        }, target);
      }
      return { event: 'status', verified: Boolean(verified), ...box.summary(), retryAt: box.cursor().retryAt };
    } finally { box.close(); }
  };
  return exclusivePoll(dir, () => probe ? run() : exclusivePoll(probeDirectory(dir), run));
}

// Injection is a JS test/adapter boundary. The command line never accepts a URL,
// shell command, message contents, plugin path or recipient override.
export async function pollOnce({
  dir, token, handoff, thread, receiptDir, request = fetch, timeoutMs = 10000, clock = Date.now,
}) {
  if (!token || /\s/.test(token)) return { event: 'error', error: 'missing_guard_token' };
  // Serialize a new probe against production dispatch so the generation cannot
  // change between verification and launching. Receipts use separate DB transactions.
  const run = async () => {
    const target = receiptDir === undefined ? undefined : receiptTarget(receiptDir, thread);
    if (target && !handoff) throw new Error();
    const binding = handoff && withVerifiedBinding(dir, thread, value => value, target);
    if (handoff && !binding) return { event: 'error', error: 'probe_required' };
    const box = openOutbox(dir);
    try {
      collect(box, target, binding, clock);
      const cursor = box.cursor();
      if (cursor.retryAt > clock()) return { event: 'backoff', retryAt: cursor.retryAt, ...box.summary() };
      const change = await check({ request, token, timeoutMs, clock }, cursor);
      // A workspace can be replaced while the GET is in flight. Don't issue a
      // ticket or advance the cursor for a different directory at the same path.
      if (target && receiptTarget(receiptDir, thread).binding !== target.binding) {
        return { event: 'error', error: 'probe_required' };
      }
      // A delayed receipt may have arrived during the GET. Import before any retry.
      collect(box, target, binding, clock);
      if (change.error) {
        box.failure(change.retryAt);
        return { event: 'error', ...change, ...box.summary() };
      }
      const observed = change.ids === null && !cursor.failures
        ? 0 : box.observe(change.etag, change.ids, clock());
      const dispatch = await dispatchOne(box, handoff, clock, binding);
      if (dispatch === 'command_returned' || dispatch === 'failed') collect(box, target, binding, clock);
      return {
        event: 'poll', http: change.http, observed, dispatch,
        invalid: change.invalid ?? 0, filtered: change.filtered ?? 0, ...box.summary(),
      };
    } finally {
      box.close();
    }
  };
  return exclusivePoll(dir, () => handoff ? exclusivePoll(probeDirectory(dir), run) : run());
}

async function dispatchOne(box, handoff, clock, binding) {
  if (handoff && box.cursor().paused) return 'paused';
  let dispatch = handoff ? 'idle' : 'dry_run';
  // At most one due event per tick, including retries.
  const attempt = handoff && box.take(clock(), binding);
  if (attempt) {
    dispatch = 'failed';
    try {
      if (await handoff(attempt.ticket) === true) dispatch = 'command_returned';
    } catch { /* no stderr, argv or child exception in logs */ }
    const delay = Math.min(900, 60 * 2 ** Math.min(4, attempt.attempts - 1));
    box.finish(attempt.ticket, dispatch, clock() + delay * 1000);
  }
  return dispatch;
}

// One explicitly requested local test event, never a fetch or a production receipt.
async function probeReceiver(dir, handoff, thread, receiptDir) {
  return exclusivePoll(dir, async () => {
    const box = openOutbox(dir);
    try {
      const target = receiptDir === undefined ? undefined : receiptTarget(receiptDir, thread);
      const binding = target?.binding ?? thread;
      box.observe('"probe"', [randomUUID()], Date.now());
      const dispatch = await dispatchOne(box, handoff, Date.now, binding);
      collect(box, target, binding, Date.now);
      return { event: 'probe', dispatch, ...box.summary() };
    } finally { box.close(); }
  });
}

export async function runGuard(args) {
  try {
    const { values, tokens } = parseArgs({
      args, tokens: true, options: {
        'etag-check': { type: 'boolean' }, 'guard-status': { type: 'boolean' },
        'guard-pause': { type: 'boolean' }, 'guard-resume': { type: 'boolean' },
        'guard-probe': { type: 'boolean' }, 'guard-started': { type: 'string' }, 'dry-run': { type: 'boolean' },
        loop: { type: 'boolean' }, interval: { type: 'string' }, handoff: { type: 'boolean' },
        thread: { type: 'string' }, 'codex-exe': { type: 'string' }, 'receipt-dir': { type: 'string' },
      },
    });
    if (new Set(tokens.map(token => token.name)).size !== tokens.length) throw new Error();
    const probe = Boolean(values['guard-probe']);
    const receiptDir = values['receipt-dir'];
    if (receiptDir !== undefined && (!validThread(values.thread) || !receiptDir ||
        (!values.handoff && !values['guard-status']) || values['guard-started'] !== undefined)) throw new Error();
    const dir = join(process.env.LOCALAPPDATA || homedir(), 'Hubdesk', probe ? 'dot-probe-v1' : 'dot-guard-v1');
    if (values['guard-pause'] || values['guard-resume']) {
      if (Object.keys(values).length !== 1) throw new Error();
      const result = await exclusivePoll(dir, () => {
        const box = openOutbox(dir);
        try {
          const rearmed = box.setPaused(Boolean(values['guard-pause']));
          return { event: 'control', rearmed, ...box.summary() };
        } finally { box.close(); }
      });
      if (result.event === 'busy') process.exitCode = 1;
      console.log(JSON.stringify(result));
      return;
    }
    if (values['guard-status'] && receiptDir !== undefined) {
      if (Object.keys(values).length !== (probe ? 4 : 3)) throw new Error();
      const result = await fileStatus(dir, probe, receiptTarget(receiptDir, values.thread));
      if (result.event === 'busy') process.exitCode = 1;
      console.log(JSON.stringify(result));
      return;
    }
    if (values['guard-status'] || values['guard-started'] !== undefined) {
      if (Object.keys(values).length !== (probe ? 2 : 1) ||
          (!values['guard-status'] && !validTicket(values['guard-started']))) throw new Error();
      const box = openOutbox(dir);
      try {
        if (values['guard-status']) {
          console.log(JSON.stringify({ event: 'status', ...box.summary(), retryAt: box.cursor().retryAt }));
        } else {
          // Read the receiver's own runtime identity, never a thread supplied by the prompt.
          const thread = process.env.CODEX_THREAD_ID;
          const confirm = binding => box.started(values['guard-started'], Date.now(), binding);
          const receipt = probe
            ? validThread(thread) && confirm(thread)
            : withVerifiedBinding(dir, thread, confirm);
          console.log(JSON.stringify(receipt ? { event: 'receiver_started', id: receipt.id } : { event: 'ignored' }));
        }
      } finally { box.close(); }
      return;
    }
    const interval = Number(values.interval ?? 45);
    if (probe === Boolean(values['etag-check']) || (probe && (values.loop || values.interval !== undefined)) ||
        !Number.isInteger(interval) || interval < 30 || interval > 60 ||
        (values.handoff && values['dry-run']) ||
        (!values.handoff && (values.thread !== undefined || values['codex-exe'] !== undefined))) throw new Error();
    const handoff = values.handoff ? codexHandoff(values['codex-exe'], values.thread, probe, receiptDir) : undefined;
    if (probe) {
      const result = await probeReceiver(dir, handoff, values.thread, receiptDir);
      console.log(JSON.stringify(result));
      if (result.dispatch === 'failed') process.exitCode = 1;
      return;
    }
    const token = process.env.WORKDESK_GUARD_TOKEN;
    if (!token) {
      console.log(JSON.stringify({ event: 'error', error: 'missing_guard_token' }));
      process.exitCode = 1;
      return;
    }
    do {
      const start = Date.now();
      const result = await pollOnce({ dir, token, handoff, thread: values.thread, receiptDir });
      console.log(JSON.stringify({ at: start, ...result }));
      if (!values.loop || result.error === 'probe_required') {
        if (result.error || result.dispatch === 'failed') process.exitCode = 1;
        break;
      }
      await sleep(Math.max(0, start + interval * 1000 - Date.now()));
    } while (true);
  } catch {
    console.error('{"event":"error","error":"guard_arguments_or_local_state"}');
    process.exitCode = 1;
  }
}
