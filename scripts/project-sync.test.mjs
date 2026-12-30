// Node 24, no browser, credentials or remote service. Run: node --test scripts/project-sync.test.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { addLog, DOCS_PATH, PROJECTS_PATH } from '../cli/core.mjs';

// Resolve the app's extensionless imports using Node's built-in TypeScript support.
assert.equal(globalThis.indexedDB, undefined);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('.') && !specifier.endsWith('.ts') && context.parentURL?.endsWith('.ts')
      ? specifier + '.ts' : specifier, context);
  },
});
const { emptySnapshot, deserializeSnapshot, serializeSnapshot, mergeSnapshot } = await import('../src/lib/sync/merge.ts');
const { SyncConflictError, SyncError } = await import('../src/lib/sync/adapter.ts');
const { loadLocalSnapshot, syncWithAdapter } = await import('../src/lib/sync/engine.ts');
const { importBackupMerge, importBackupReplace, parseBackup, createBackup } = await import('../src/lib/backup.ts');
const { db } = await import('../src/lib/db.ts');
const { createProject, updateProject } = await import('../src/lib/projects.ts');
const { writeTracking, changeMilestones } = await import('../src/lib/projectState.ts');
hooks.deregister();

const legacy = {
  id: 'old-id', slug: 'demo', name: 'Demo', description: 'old', repoUrl: '', tags: [], createdAt: 1, updatedAt: 2,
};
const ms = (id, accepted = false) => ({ id, title: 'Ship ' + id, accepted });
const draft = { ...legacy, tracking: { owner: 'Alex', goal: 'Ship' }, milestones: [ms('a'), ms('b')] };
const offline = { ...legacy, description: 'offline', updatedAt: 100 };
const snap = (...projects) => ({ ...emptySnapshot(), projects });
const join = (a, b) => mergeSnapshot(snap(a), snap(b)).merged.projects[0];
const backup = data => parseBackup(JSON.stringify({ app: 'workdesk', version: 1, data })).snapshot;
const transport = s => deserializeSnapshot(serializeSnapshot(s));

// Replace Dexie's operations before any call can open a database. Clone at each boundary.
const rows = {};
function reset(snapshot) {
  for (const [key, items] of Object.entries(snapshot)) rows[key] = structuredClone(items);
}
db.transaction = async (...args) => args.at(-1)();
for (const key of Object.keys(emptySnapshot())) {
  const idOf = item => key === 'tombstones' ? item.key : item.id;
  const put = async item => {
    const i = rows[key].findIndex(x => idOf(x) === idOf(item));
    rows[key][i < 0 ? rows[key].length : i] = structuredClone(item);
    return idOf(item);
  };
  Object.assign(db[key], {
    toArray: async () => structuredClone(rows[key]),
    clear: async () => { rows[key] = []; },
    delete: async id => { rows[key] = rows[key].filter(x => idOf(x) !== id); },
    get: async id => structuredClone(rows[key].find(x => idOf(x) === id)),
    add: put, put,
    bulkPut: async items => { for (const item of items) await put(item); },
    bulkAdd: async items => { for (const item of items) await put(item); },
    where: field => ({ equals: value => {
      const find = () => rows[key].find(x => x[field] === value);
      return { first: async () => structuredClone(find()) };
    } }),
  });
}

test('old offline description does not erase board data', () => {
  const merged = join(draft, offline);
  assert.equal(merged.description, 'offline');
  assert.deepEqual(merged.tracking, draft.tracking);
  assert.deepEqual(merged.milestones, draft.milestones);
  assert.deepEqual(join(offline, draft), merged);
});

test('newer legacy backup: merge preserves board, replace restores exactly the input', async () => {
  reset(snap(draft));
  await importBackupMerge(backup(snap(offline)));
  assert.deepEqual(rows.projects[0].tracking, draft.tracking);
  assert.deepEqual(rows.projects[0].milestones, draft.milestones);
  assert.equal(rows.projects[0].description, 'offline');
  await importBackupReplace(backup(snap(offline)));
  assert.deepEqual(await loadLocalSnapshot(), snap(offline));
});

test('unclocked P1 conflicts use stable value ties independent of log times', () => {
  const a = { ...draft, tracking: { ...draft.tracking, owner: 'Zoe' }, updatedAt: 4 };
  const b = { ...draft, milestones: [ms('a', true), ms('b')], updatedAt: 5 };
  const merged = join(a, b);
  assert.deepEqual(join({ ...a, updatedAt: 800 }, b).tracking, merged.tracking);
  assert.equal(merged.tracking.owner, 'Zoe');
  assert.equal(merged.milestones[0].accepted, true);
  assert.deepEqual(join(b, a), merged);
});

test('corrupt remote milestones abort before sync', () => {
  const invalid = snap({ ...draft, milestones: 'bad' });
  assert.throws(() => backup(invalid));
  assert.throws(() => transport(invalid), SyncError);
});

function edit(source, time, patch, update) {
  const p = structuredClone(source);
  if (patch) writeTracking(p, patch, time);
  if (update) changeMilestones(p, update, time);
  return p;
}

test('v1 transport, backup and merge roundtrip: legacy, unclocked P1 and current data', async () => {
  for (const p of [legacy, draft, edit(draft, 12, { owner: 'new' }, list => list.shift())]) {
    const snapshot = snap(p);
    snapshot.projectDocs.push({
      id: 'unusual:doc', projectId: p.id, kind: 'readme', title: 'Overview',
      content: 'synthetic', tags: [], source: 'demo', createdAt: 1, updatedAt: 2,
    });
    reset(snapshot);
    const files = serializeSnapshot(snapshot);
    assert.equal(JSON.parse(files[PROJECTS_PATH]).version, 1);
    assert.deepEqual(deserializeSnapshot(files), snapshot);
    assert.deepEqual(parseBackup((await createBackup()).content).snapshot, snapshot);
    assert.deepEqual(mergeSnapshot(snapshot, snapshot), { merged: snapshot, needsPush: false });
    await importBackupMerge(snap(offline));
    assert.deepEqual(rows.projectDocs, snapshot.projectDocs);
    assert.equal(rows.projects[0].id, p.id);
  }
});

test('real form writer stamps edits, preserves concurrent changes and pre-existing document IDs', async () => {
  reset(snap());
  const p = await createProject({ ...legacy, tracking: { phase: 'active', owner: 'old', goal: 'goal' } });
  const ids = rows.projectDocs.map(d => d.id);
  assert.deepEqual(ids, ['project:demo:readme', 'project:demo:plan', 'project:demo:status']);
  assert.equal(p.trackingUpdatedAt.owner, p.createdAt);
  const time = p.createdAt + 1000;
  rows.projects[0] = edit({ ...p, description: 'remote' }, time, { goal: 'remote goal' }, list => list.push(ms('m')));
  const updated = await updateProject(p.id, { ...p, tracking: { ...p.tracking, owner: '' } }, p);
  assert.equal(updated.description, 'remote');
  assert.equal(updated.tracking.goal, 'remote goal');
  assert.equal(updated.trackingUpdatedAt.goal, time);
  assert.equal(updated.trackingUpdatedAt.phase, p.createdAt);
  assert.equal(updated.tracking.owner, '');
  assert.ok(updated.trackingUpdatedAt.owner > p.createdAt);
  assert.equal(updated.milestones[0].updatedAt, time);
  assert.deepEqual(rows.projectDocs.map(d => d.id), ids);
  const metadataOnly = await updateProject(p.id, { ...legacy, description: 'new text' });
  assert.deepEqual(metadataOnly.trackingUpdatedAt, updated.trackingUpdatedAt);
  assert.deepEqual(metadataOnly.milestones, updated.milestones);
});

test('clocked owner, goal, independent milestones and concurrent appends converge in any order', () => {
  const initial = edit(draft, 3, { owner: 'Z', goal: 'Z' });
  const a = edit(initial, 10, { owner: 'A' }, list => { list[0].accepted = true; list.push(ms('y')); });
  const b = edit(initial, 20, { goal: 'B' }, list => { list[1].title = 'Revised'; list.push(ms('x')); });
  const c = edit(initial, 30, { blocker: 'waiting' }, list => list.push(ms('z')));
  const result = join(join(a, b), c);
  assert.deepEqual(result.tracking, { owner: 'A', goal: 'B', blocker: 'waiting' });
  assert.deepEqual(result.trackingUpdatedAt, { owner: 10, goal: 20, blocker: 30 });
  assert.deepEqual(result.milestones.map(m => m.id), ['a', 'b', 'x', 'y', 'z']);
  assert.equal(result.milestones[0].accepted, true);
  assert.equal(result.milestones[1].title, 'Revised');
  for (const [x, y, z] of [[a,b,c], [a,c,b], [b,c,a], [b,a,c], [c,a,b], [c,b,a]]) {
    assert.deepEqual(join(x, join(y, z)), result);
    assert.deepEqual(join(join(x, y), z), result);
    assert.deepEqual(join(result, x), result);
  }
  assert.equal(mergeSnapshot(snap(result), transport(snap(result))).needsPush, false);
});

test('same-time conflicts are deterministic; sequential local edits survive clock rollback', () => {
  const a = edit(draft, 9, { goal: 'A' }, list => { list[0].title = 'A'; });
  const b = edit(draft, 9, { goal: 'B' }, list => { list[0].title = 'B'; });
  const result = join(a, b);
  assert.deepEqual(result, join(b, a));
  assert.equal(result.tracking.goal, 'B');
  assert.equal(result.milestones[0].title, 'B');
  const later = edit(b, 7, { goal: 'A' }, list => { list[0].title = 'A'; });
  assert.equal(later.trackingUpdatedAt.goal, 10);
  assert.equal(later.milestones[0].updatedAt, 10);
  assert.deepEqual(join(later, b), later);
});

test('explicit clearing survives missing fields, stale backup and CLI log time bumps', async () => {
  const old = edit(draft, 10, { phase: 'blocked', blocker: 'risk', owner: 'ZZ' },
    list => { list[0].accepted = true; });
  const cleared = edit(old, 11, { phase: 'unset', blocker: '', owner: '' },
    list => { list[0].accepted = false; });
  const files = { [PROJECTS_PATH]: { version: 1, items: [old] }, [DOCS_PATH]: { version: 1, items: [] } };
  const store = {
    readJson: async path => ({ data: structuredClone(files[path]) }),
    updateJson: async (path, change) => { files[path] = change(structuredClone(files[path])); },
  };
  const log = await addLog(store, 'demo', { content: 'synthetic progress' });
  const bumped = files[PROJECTS_PATH].items[0];
  assert.ok(bumped.updatedAt > cleared.updatedAt);
  assert.deepEqual(bumped, { ...old, updatedAt: log.updatedAt });
  const merged = join(bumped, cleared);
  assert.deepEqual(merged.tracking, { phase: 'unset', blocker: '', owner: '', goal: 'Ship' });
  assert.deepEqual(merged.milestones, cleared.milestones);
  assert.deepEqual(join({ ...draft, updatedAt: bumped.updatedAt + 100 }, merged).tracking, merged.tracking);
  reset(snap(cleared));
  await importBackupMerge(backup(snap(bumped)));
  assert.deepEqual(rows.projects[0], merged);
});

test('deletion is permanent per ID across stale snapshots and concurrent changes; order survives', async () => {
  const start = { ...draft, milestones: [ms('z'), ms('a'), ms('b')] };
  const removed = edit(start, 20, null, list => list.splice(1, 1));
  const other = edit(start, 30, null, list => { list[1].accepted = true; list[2].accepted = true; });
  const expected = join(removed, other);
  assert.deepEqual(expected.deletedMilestoneIds, ['a']);
  assert.deepEqual(expected.milestones.map(m => m.id), ['z', 'b']);
  assert.equal(expected.milestones[1].accepted, true);
  assert.deepEqual(join(other, removed), expected);
  assert.deepEqual(join(expected, start), expected);
  const empty = edit(expected, 40, null, list => list.splice(0));
  assert.deepEqual(empty.deletedMilestoneIds, ['a', 'b', 'z']);
  reset(transport(snap(empty)));
  await importBackupMerge(backup(snap({ ...start, updatedAt: 500 })));
  assert.deepEqual(rows.projects[0].milestones, []);
  assert.deepEqual(rows.projects[0].deletedMilestoneIds, empty.deletedMilestoneIds);
  await importBackupReplace(backup(snap(start)));
  assert.deepEqual(rows.projects, [start]);
});

test('project tombstones win at equality; a recreated ID inherits no deleted board; other collections retain LWW', () => {
  const local = snap(draft);
  local.todos = [{ id: 'task', title: 'previous', updatedAt: 4 }];
  const remote = snap();
  remote.todos = [{ id: 'task', title: 'next', updatedAt: 5 }];
  remote.tombstones.push({ key: 'projects:old-id', id: 'old-id', collection: 'projects', deletedAt: 2 });
  const result = mergeSnapshot(local, remote).merged;
  assert.deepEqual(result.projects, []);
  assert.deepEqual(result.todos, remote.todos);
  remote.projects = [offline];
  assert.deepEqual(mergeSnapshot(local, remote).merged.projects, [offline]);
});

test('a conflict reloads both snapshots, and an edit during push survives a newer remote project timestamp', async () => {
  reset(snap(edit(draft, 10, { goal: 'Local' })));
  let remote = snap({ ...draft, updatedAt: 500 });
  let pushes = 0;
  const adapter = {
    pull: async () => ({ revision: String(pushes), snapshot: transport(remote) }),
    push: async (snapshot, revision) => {
      assert.equal(revision, String(pushes));
      pushes++;
      if (pushes === 1) {
        remote = snap(edit(remote.projects[0], 12, { owner: 'Remote' }));
        rows.projects[0] = edit(rows.projects[0], 13, { phase: 'active' });
        throw new SyncConflictError();
      }
      if (pushes === 2) {
        rows.projects[0] = edit(rows.projects[0], 14, { nextStep: 'During push' }, list => list.shift());
      }
      remote = transport(snapshot);
      return { revision: String(pushes) };
    },
  };
  await syncWithAdapter(adapter);
  assert.equal(pushes, 2);
  assert.equal(remote.projects[0].tracking.phase, 'active');
  assert.equal(rows.projects[0].updatedAt, 500);
  assert.deepEqual(rows.projects[0].tracking, { goal: 'Local', owner: 'Remote', phase: 'active', nextStep: 'During push' });
  assert.deepEqual(rows.projects[0].deletedMilestoneIds, ['a']);
  assert.equal((await syncWithAdapter(adapter)).pushed, true);
  assert.deepEqual(await loadLocalSnapshot(), remote);
  assert.equal((await syncWithAdapter(adapter)).pushed, false);
  assert.equal(pushes, 3);
});

test('pull-only path keeps edits and local project tombstones created in flight', async () => {
  reset(snap(draft));
  const remote = snap(edit(draft, 30, { owner: 'Remote' }));
  remote.projectDocs.push({
    id: 'original-doc', projectId: draft.id, kind: 'readme', title: 'Overview',
    source: '', tags: [], createdAt: 1, updatedAt: 2, content: 'Synthetic',
  });
  const pullWhile = change => syncWithAdapter({
    pull: async () => {
      change();
      return { revision: 'remote', snapshot: transport(remote) };
    },
    push: async () => assert.fail('unexpected push'),
  });
  await pullWhile(() => { rows.projects[0] = edit(draft, 20, { goal: 'new local' }); });
  assert.deepEqual(rows.projects[0].tracking, { goal: 'new local', owner: 'Remote' });
  reset(remote);
  await pullWhile(() => {
    rows.projects = [];
    rows.projectDocs = [];
    rows.tombstones = [
      { key: 'projects:old-id', id: 'old-id', collection: 'projects', deletedAt: 31 },
      { key: 'projectDocs:original-doc', id: 'original-doc', collection: 'projectDocs', deletedAt: 31 },
    ];
  });
  assert.deepEqual(rows.projects, []);
  assert.deepEqual(rows.projectDocs, []);
  assert.equal(rows.tombstones.length, 2);
});

test('invalid records abort deserialization, merge, backup parse and adapter sync without overwriting local data', async () => {
  assert.throws(() => deserializeSnapshot({
    [PROJECTS_PATH]: JSON.stringify({ version: 2, items: [draft] }),
  }), SyncError);
  const corrupt = [
    { tracking: [] }, { tracking: { owner: 0 } }, { tracking: { goal: null } },
    { tracking: { phase: 'unknown' } }, { trackingUpdatedAt: { owner: '12' } },
    { trackingUpdatedAt: { blocker: 1 } }, { trackingUpdatedAt: { owner: -1 } },
    { trackingUpdatedAt: { owner: 0.1 } }, { trackingUpdatedAt: [] },
    { milestones: {} }, { milestones: [null] }, { milestones: [ms('x'), ms('x')] },
    { milestones: [ms('x', 'true')] }, { milestones: [ms(' ')] },
    { milestones: [{ ...ms('x'), title: '' }] }, { milestones: [{ ...ms('x'), updatedAt: '9' }] },
    { milestones: [{ ...ms('x'), position: -1 }] }, { deletedMilestoneIds: {} },
    { deletedMilestoneIds: ['a'] }, { deletedMilestoneIds: ['x', 'x'] }, { deletedMilestoneIds: [42] },
    { tags: null }, { slug: null }, { name: null }, { id: '' },
  ].map(patch => snap({ ...draft, ...patch, updatedAt: 9999 }));
  corrupt.push(snap(legacy, draft));
  for (const invalid of corrupt) {
    reset(snap(draft));
    assert.throws(() => transport(invalid), SyncError);
    assert.throws(() => backup(invalid));
    await assert.rejects(syncWithAdapter({
      pull: async () => ({ snapshot: invalid, revision: 'bad' }),
      push: async () => assert.fail('must not push'),
    }), SyncError);
    assert.deepEqual(await loadLocalSnapshot(), snap(draft));
  }
});
