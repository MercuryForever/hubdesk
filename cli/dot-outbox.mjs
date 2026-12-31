import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MAX_ATTEMPTS = 3;

// Separate from the outbox DB: commit discoveries before starting an external
// process and allow its callback while the poller still owns the OS lock.
export async function exclusivePoll(dir, run) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = new DatabaseSync(join(dir, 'poll-lock.sqlite'));
  try {
    try {
      lock.exec('BEGIN IMMEDIATE');
    } catch (err) {
      if (err.errcode === 5) return { event: 'busy' }; // SQLITE_BUSY
      throw err;
    }
    return await run();
  } finally {
    lock.close(); // also released on process death, no stale PID file
  }
}

export function openOutbox(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'dot.sqlite'), { timeout: 3000 });
  try {
    db.exec('PRAGMA synchronous = FULL');
    atomic(() => {
      const { user_version: version } = db.prepare('PRAGMA user_version').get();
      if (version === 1) return;
      if (version !== 0) throw new Error('Unsupported outbox version');
      db.exec(`
        CREATE TABLE IF NOT EXISTS poll (
          singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
          etag TEXT, failures INTEGER NOT NULL DEFAULT 0, retryAt INTEGER NOT NULL DEFAULT 0
        ) STRICT;
        INSERT OR IGNORE INTO poll(singleton) VALUES (1);
        CREATE TABLE IF NOT EXISTS events (
          id TEXT PRIMARY KEY, ticket TEXT UNIQUE NOT NULL, observedAt INTEGER NOT NULL,
          active INTEGER NOT NULL DEFAULT 1, attempts INTEGER NOT NULL DEFAULT 0,
          attemptedAt INTEGER, result TEXT, retryAt INTEGER NOT NULL DEFAULT 0, startedAt INTEGER
        ) STRICT;
        ALTER TABLE poll ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE events ADD COLUMN binding TEXT;
        -- Rescan after the sender filter change. Preserve IDs, attempts, receipts and rate limits.
        UPDATE poll SET etag=NULL;
        PRAGMA user_version=1;
      `);
    });
  } catch (err) {
    db.close();
    throw err;
  }

  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return {
    close: () => db.close(),
    cursor: () => db.prepare('SELECT etag, failures, retryAt, paused FROM poll').get(),
    failure: retryAt => db.prepare('UPDATE poll SET failures=failures+1, retryAt=?').run(retryAt),
    observe(etag, ids, now) {
      return atomic(() => {
        let observed = 0;
        if (ids !== null) {
          // Reconcile with the *current* unread set on a complete 200, never on a 304.
          db.exec('UPDATE events SET active=0 WHERE active=1 AND startedAt IS NULL');
          const insert = db.prepare('INSERT OR IGNORE INTO events(id,ticket,observedAt) VALUES (?,?,?)');
          const activate = db.prepare('UPDATE events SET active=1 WHERE id=? AND startedAt IS NULL');
          for (const id of ids) {
            if (insert.run(id, randomUUID(), now).changes) observed++;
            else activate.run(id);
          }
          db.exec('UPDATE events SET binding=NULL WHERE active=0 AND startedAt IS NULL AND binding IS NOT NULL');
        }
        db.prepare('UPDATE poll SET etag=?, failures=0, retryAt=0').run(etag);
        return observed;
      });
    },
    // Charge the attempt before launch. A crash can retry only within the remaining budget.
    take(now, binding) {
      if (!binding) throw new Error('Missing receiver binding');
      return atomic(() => {
        // Switching receivers invalidates outstanding tickets without resetting the budget.
        db.prepare(`UPDATE events SET binding=NULL, retryAt=0
          WHERE startedAt IS NULL AND binding<>?`).run(binding);
        return db.prepare(`
          UPDATE events SET attempts=attempts+1, attemptedAt=?, result='attempting',
            ticket=CASE WHEN binding IS NULL THEN ? ELSE ticket END, binding=?
          WHERE id=(
            SELECT id FROM events WHERE active=1 AND startedAt IS NULL AND attempts<? AND retryAt<=?
              AND (SELECT paused FROM poll)=0
            ORDER BY CASE WHEN retryAt=0 THEN observedAt ELSE retryAt END, observedAt, id LIMIT 1
          ) RETURNING ticket, attempts
        `).get(now, randomUUID(), binding, MAX_ATTEMPTS, now);
      });
    },
    setPaused(paused) {
      return atomic(() => {
        db.prepare('UPDATE poll SET paused=?').run(Number(paused));
        if (paused) return 0;
        return db.prepare(`UPDATE events SET attempts=0, retryAt=0, binding=NULL
          WHERE active=1 AND startedAt IS NULL AND attempts>=?`).run(MAX_ATTEMPTS).changes;
      });
    },
    // Only the latest dispatched probe authorizes a receiver. Unbound legacy receipts cannot.
    withVerifiedBinding(receiver, use) {
      // Keep probe rotation serialized with the synchronous production receipt.
      return atomic(() => {
        const probe = db.prepare(`SELECT binding,ticket,startedAt,active FROM events
          WHERE attempts>0 ORDER BY rowid DESC LIMIT 1`).get();
        if (!probe?.active || probe.startedAt === null || probe.binding !== receiver) return null;
        return use(receiver + '/' + probe.ticket);
      });
    },
    finish(ticket, result, retryAt) {
      db.prepare('UPDATE events SET result=?, retryAt=? WHERE ticket=?').run(result, retryAt, ticket);
    },
    pendingTickets(binding) {
      return db.prepare(`SELECT ticket FROM events WHERE active=1 AND binding=?
        AND attempts>0 AND startedAt IS NULL`).all(binding);
    },
    // Both receiver paths share this compare-and-set, including late or duplicate receipts.
    started(ticket, now, binding) {
      if (!binding) return undefined;
      return atomic(() => db.prepare(`
        UPDATE events SET startedAt=? WHERE ticket=? AND binding=? AND attempts>0 AND active=1
          AND startedAt IS NULL RETURNING id
      `).get(now, ticket, binding));
    },
    summary() {
      const counts = db.prepare(`
        SELECT count(*) AS observedTotal,
          count(*) FILTER(WHERE active=1 AND startedAt IS NULL AND attempts>=?) AS exhausted,
          count(*) FILTER(WHERE active=1 AND startedAt IS NULL) AS pending,
          count(*) FILTER(WHERE active=0 AND startedAt IS NULL) AS withdrawn,
          count(startedAt) AS receiverStarted, max(observedAt) AS lastObservedAt,
          max(attemptedAt) AS lastAttemptAt, max(startedAt) AS lastStartedAt
        FROM events
      `).get(MAX_ATTEMPTS);
      return { ...counts, paused: Boolean(db.prepare('SELECT paused FROM poll').get().paused) };
    },
  };
}
