import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, readdir, rename, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { digest, prepareSnapshot, recoverInterrupted, startSave } from '../authoring/recovery.mjs';
import { startServer, testProfile } from './support.mjs';

const name = 'History.docx';
const create = c => c.value('create_file', {name, content:{paragraphs:['Original document']}});
const edit = (c, revision, paragraph) => c.value('edit_file', {
  name, revision, operations:[{op:'update_paragraph', index:1, paragraph}]
});
const history = c => c.value('list_file_history', {name});
async function denied(c, args, reason) {
  const result = await c.call('restore_file', args);
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, reason);
}
const records = home => join(home, 'authored', digest(join(home, 'files')));

// Fault injection at the two rename boundaries avoids depending on OS-specific
// lock semantics. Every other step, including recovery, uses real temporary files.
async function pendingSave(editing) {
  const { home } = await testProfile();
  const file = 'Draft.txt';
  const target = join(home, file);
  const manifest = join(home, 'record.json');
  const token = randomUUID();
  const old = Buffer.from('Earlier version');
  const previous = editing ? digest('old revision') : undefined;
  const initial = { name: file, hash: digest(old), bytes: old.length, revision: previous,
    model: { paragraphs: [old.toString()] } };
  if (editing) {
    await writeFile(target, old);
    await writeFile(manifest, JSON.stringify(initial));
  }
  const tx = await startSave(target, manifest, file, token, previous);
  const backup = editing ? prepareSnapshot({ ...initial, raw: old }) : undefined;
  if (backup) await tx.archive(backup);
  const bytes = Buffer.from('New version');
  const hash = digest(bytes);
  const next = { name: file, hash, revision: digest(token + hash), bytes: bytes.length,
    model: { paragraphs: [bytes.toString()] }, history: backup?.keep };
  await writeFile(tx.temp, bytes);
  await writeFile(tx.meta, JSON.stringify(next));
  const publish = async move => {
    try { await tx.publish(hash, move); }
    finally { await tx.finish(false, []); }
  };
  const restart = async () => {
    const { pid, status } = spawnSync(process.execPath, ['--version'], { windowsHide: true });
    assert.equal(status, 0);
    const lock = manifest + '.lock';
    assert.equal(JSON.parse(await readFile(lock)).token, token);
    await writeFile(lock, JSON.stringify({ pid, token, previous }));
    await recoverInterrupted(target, manifest, file);
  };
  return { home, target, manifest, tx, bytes, old, next, publish, restart };
}

test('a manifest failure rolls back only its own publication and cleans the completed transaction', async () => {
  for (const editing of [false, true]) {
    const { home, target, manifest, old, publish } = await pendingSave(editing);
    await assert.rejects(publish(async (from, to) => {
      if (to === manifest) throw new Error('Manifest failed');
      await rename(from, to);
    }), /Manifest failed/);
    if (editing) assert.deepEqual(await readFile(target), old);
    assert.deepEqual((await readdir(home)).sort(), editing ? ['Draft.txt', 'record.json'] : []);
  }
});

test('a failed edit and failed rollback retain the old bytes and a recoverable journal', async () => {
  const { home, target, tx, bytes, old, manifest, next, publish, restart } = await pendingSave(true);
  await assert.rejects(publish(async (from, to) => {
    if (from === tx.temp) return rename(from, to);
    throw new Error('Storage unavailable');
  }), /Recovery files retained/);
  assert.deepEqual(await readFile(target), bytes);
  assert.deepEqual(await readFile(tx.rollback), old);
  assert.deepEqual(JSON.parse(await readFile(tx.meta)), next);
  await restart();
  assert.deepEqual(JSON.parse(await readFile(manifest)), next);
  assert.equal((await readdir(home)).filter(f => f.endsWith('.snapshot')).length, 1);
  assert.deepEqual((await readdir(home)).filter(f => !f.endsWith('.snapshot')).sort(), ['Draft.txt', 'record.json']);
});

test('rollback protects an external replacement even with identical bytes, or an in-place change', async () => {
  for (const editing of [false, true]) {
    for (const replace of [false, true]) {
      const { home, target, tx, old, bytes, manifest, publish } = await pendingSave(editing);
      const userBytes = replace ? bytes : Buffer.from('Saved elsewhere');
      await assert.rejects(publish(async (from, to) => {
        if (to !== manifest) return rename(from, to);
        if (replace) {
          const separate = join(home, 'separate.txt');
          await writeFile(separate, userBytes);
          await rename(separate, target);
        } else await writeFile(target, userBytes);
        throw new Error('Manifest failed during external save');
      }), /Recovery files retained/);
      assert.deepEqual(await readFile(target), userBytes);
      if (editing) assert.deepEqual(await readFile(tx.rollback), old);
    }
  }
});

test('the profile refuses to follow a linked authoring index into another directory', async t => {
  const profile = await testProfile();
  const outside = join(profile.home, 'outside');
  await mkdir(outside, {mode:0o700});
  await symlink(outside, join(profile.home,'authored'), process.platform === 'win32' ? 'junction' : 'dir');
  const c = await startServer(t, [], profile);
  assert.equal((await c.call('create_file',{name})).isError,true);
  assert.deepEqual(await readdir(outside),[]);
});

test('managed snapshots survive restart, restore exact bytes and support redo with a fresh revision', async t => {
  const profile = await testProfile();
  const c = await startServer(t, [], profile);
  const original = await create(c);
  const raw = await readFile(original.path);
  assert.deepEqual((await history(c)).snapshots, []);
  const changed = await edit(c, original.revision, 'Second draft');
  const changedBytes = await readFile(original.path);
  await c.client.close();
  const reader = await startServer(t, [], profile);
  const result = await history(reader);
  assert.equal(result.revision, changed.revision);
  assert.equal(result.snapshots.length, 1);
  assert.equal(result.snapshots[0].snapshot, original.revision);
  assert.doesNotMatch(JSON.stringify(result), /Original document|Second draft/);
  const restored = await reader.value('restore_file', {name, revision:changed.revision, snapshot:original.revision});
  assert.notEqual(restored.revision, original.revision);
  assert.notEqual(restored.revision, changed.revision);
  assert.deepEqual(await readFile(original.path), raw);
  assert.deepEqual((await reader.value('read_file', {name})).content.paragraphs, ['Original document']);
  const redo = await reader.value('restore_file', {name, revision:restored.revision, snapshot:changed.revision});
  assert.deepEqual(await readFile(redo.path), changedBytes);
  assert.equal((await reader.value('verify_file', {name})).verified, true);
});

test('expired snapshots are removed and history is confined to the private state directory', async t => {
  const {home, port} = await testProfile();
  const c = await startServer(t, [], {home, port});
  let current = await create(c);
  const original = current;
  for (let i = 1; i <= 12; i++) current = await edit(c, current.revision, 'Draft ' + i);
  const {snapshots} = await history(c);
  assert.equal(snapshots.length, 10);
  assert.deepEqual(await readdir(join(home,'files')), [name]);
  const files = (await readdir(records(home))).filter(file => file.endsWith('.snapshot'));
  assert.equal(files.length, 10);
  if (process.platform !== 'win32') {
    assert.equal((await lstat(records(home))).mode & 0o077, 0);
    assert.equal((await lstat(join(records(home),files[0]))).mode & 0o077, 0);
  }
  await denied(c, {name, revision:current.revision, snapshot:original.revision}, /expired/);
  assert.deepEqual((await history(c)).snapshots, snapshots);
  assert.equal(prepareSnapshot({name, revision:current.revision, raw:Buffer.from('x'),
    history:snapshots.slice(0,2).map(s => ({...s,checksum:digest('large'),size:32*1024*1024}))}).keep.length, 2);
});

test('restore rejects stale, unknown, open, corrupted and externally changed files without overwriting them', async t => {
  const profile = await testProfile();
  const c = await startServer(t, [], profile);
  const first = await create(c);
  const second = await edit(c, first.revision, 'Another draft');
  const args = {name, revision:second.revision, snapshot:first.revision};
  await denied(c, {...args,revision:first.revision}, /stale/i);
  await denied(c, {...args,snapshot:second.revision}, /unknown/i);
  const lock = join(profile.home, 'files', '~$'+name);
  await writeFile(lock,'');
  await denied(c, args, /open/i);
  await unlink(lock);
  const index = records(profile.home);
  const archive = (await readdir(index)).find(file => file.endsWith('.snapshot'));
  await writeFile(join(index,archive), 'invalid');
  await denied(c, args, /integrity/i);
  assert.equal((await history(c)).revision, second.revision);
  await writeFile(second.path, 'Independent change');
  await denied(c, args, /changed/i);
  assert.equal(await readFile(second.path,'utf8'), 'Independent change');
});

test('a new process completes an interrupted edit only after matching the installed bytes to the journal', async t => {
  const profile = await testProfile();
  const c = await startServer(t, [], profile);
  const first = await create(c);
  const second = await c.value('create_file', {name:'Draft.docx', content:{paragraphs:['After crash']}});
  const index = records(profile.home);
  const manifest = join(index,digest(name.toLowerCase())+'.json');
  const previous = JSON.parse(await readFile(manifest));
  const token = randomUUID();
  const tx = await startSave(first.path, manifest, name, token, first.revision);
  const backup = prepareSnapshot({...previous, raw:await readFile(first.path)});
  await tx.archive(backup);
  const bytes = await readFile(second.path);
  const hash = digest(bytes);
  const next = {name, hash, revision:digest(token + hash), bytes:bytes.length,
    model:{paragraphs:['After crash']}, history:backup.keep};
  await writeFile(tx.temp, bytes);
  await writeFile(tx.meta, JSON.stringify(next));
  await link(first.path, tx.rollback);
  await rename(tx.temp,first.path);
  assert.equal((await c.call('read_file',{name})).isError,true, 'a live owner still holds the lease');
  const {pid,status} = spawnSync(process.execPath,['-e',''],{windowsHide:true});
  assert.equal(status,0);
  await writeFile(manifest + '.lock', JSON.stringify({pid,token,previous:first.revision}));
  assert.equal((await history(c)).revision,next.revision);
  const result = await c.value('restore_file',{name, revision:next.revision, snapshot:first.revision});
  assert.deepEqual((await c.value('read_file',{name})).content,previous.model);
  assert.equal(result.saved,true);
  assert.deepEqual((await readdir(join(profile.home,'files'))).sort(),['Draft.docx',name]);
});
