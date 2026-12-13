import { createHash } from 'node:crypto';
import { link, lstat, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import { maxBytes } from './converter.mjs';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const manifestLimit = 1024 * 1024 + 4096;
export const privateWrite = { flag: 'wx', mode: 0o600 };
export const opt = async path => lstat(path).catch(e => {
  if (e.code !== 'ENOENT') throw e;
  return null;
});
export async function readRegular(file, limit = maxBytes, missing) {
  const info = await opt(file);
  if (!info && missing) throw new Error(missing);
  if (!info?.isFile() || info.nlink !== 1 || info.size > limit) {
    throw new Error('Expected a regular, unlinked local file within the size limit.');
  }
  return readFile(file);
}

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const limit = 10;
const budget = 64 * 1024 * 1024;
const history = z.array(z.strictObject({
  snapshot: hash, checksum: hash, savedAt: z.iso.datetime(), size: z.int().min(1).max(maxBytes + manifestLimit)
})).max(limit);
const snapshotPath = (manifest, id) => join(dirname(manifest), digest(basename(manifest) + ':' + hash.parse(id)) + '.snapshot');
export const snapshots = row => history.parse(row.history ?? []);

// Keep exact output bytes alongside the editable model, including for
// converter-generated formats. Never put the previous history inside a snapshot.
export function prepareSnapshot(current) {
  const {name, hash, revision, bytes, model, raw} = current;
  const header = Buffer.from(JSON.stringify({name, hash, revision, bytes, model}) + '\n');
  const payload = Buffer.concat([header, raw]);
  const entry = {snapshot:revision, checksum:digest(payload), savedAt:new Date().toISOString(), size:payload.length};
  const keep = [entry], evict = [];
  let total = entry.size;
  for (const old of snapshots(current)) {
    total += old.size;
    (keep.length < limit && total <= budget ? keep : evict).push(old);
  }
  return {payload, keep, evict};
}

export async function readSnapshot(manifest, row, id) {
  const entry = snapshots(row).find(s => s.snapshot === id);
  if (!entry) throw new Error('Unknown or expired snapshot. Use list_file_history.');
  const payload = await readRegular(snapshotPath(manifest, id), entry.size, 'Snapshot missing.');
  const end = payload.indexOf(10);
  if (payload.length !== entry.size || digest(payload) !== entry.checksum || end < 1 || end >= manifestLimit) {
    throw new Error('Snapshot integrity check failed. No changes made.');
  }
  const saved = JSON.parse(payload.subarray(0, end));
  const raw = payload.subarray(end + 1);
  if (saved.name !== row.name || saved.revision !== id || saved.hash !== digest(raw) || saved.bytes !== raw.length) {
    throw new Error('Snapshot does not match the managed file.');
  }
  return { model:saved.model, raw };
}

const lease = z.strictObject({pid:z.int().positive(), token:z.uuidv4(), previous:hash.optional()});
const busy = () => new Error('Another save is in progress for this file.');
const discard = path => unlink(path).catch(e => { if (e.code !== 'ENOENT') throw e; });
function paths(target, manifest, token) {
  const temp = join(dirname(target), '.' + token + '.tmp');
  return { temp, meta:join(dirname(manifest),token + '.tmp'), rollback:temp + '.old' };
}

// On a failed manifest commit, roll back only the exact file we published.
// Another program can replace the pathname or modify the same inode in place.
async function checkRollback(target, staged, expectedHash, links) {
  const current = await lstat(target, { bigint: true });
  if (!current.isFile() || current.dev !== staged.dev || current.ino !== staged.ino ||
      current.nlink !== links || current.size > maxBytes || digest(await readFile(target)) !== expectedHash) {
    throw new Error('The destination changed during the save.');
  }
}

// A dead writer may have installed the bytes but not their manifest. Reconcile
// only a provable swap. Never overwrite or delete the user's destination here.
export async function recoverInterrupted(target, manifest, name) {
  const lock = manifest + '.lock';
  if (!await opt(lock)) return;
  const readOwner = async () => lease.parse(JSON.parse(await readRegular(lock, 512)));
  const owner = await readOwner();
  let exited = false;
  try { process.kill(owner.pid, 0); }
  catch (e) { exited = e.code === 'ESRCH'; }
  if (!exited) throw busy();
  const claim = lock + '.' + owner.token;
  await writeFile(claim, '', privateWrite).catch(e => { if (e.code === 'EEXIST') throw busy(); throw e; });
  try {
    if ((await readOwner()).token !== owner.token) throw busy();
    const {temp, meta, rollback} = paths(target, manifest, owner.token);
    const [pending, output, staged, old] = await Promise.all([opt(meta), opt(target), opt(temp), opt(rollback)]);
    // A new file is installed by a no-clobber link. In an edit, rename
    // consumes the staged file and leaves a link to the previous version.
    const installed = owner.previous ? old && !staged :
      staged?.isFile() && output?.isFile() && staged.dev === output.dev && staged.ino === output.ino;
    if (installed && pending) {
      const next = JSON.parse(await readRegular(meta, manifestLimit));
      const current = await opt(manifest) && JSON.parse(await readRegular(manifest, manifestLimit));
      const raw = owner.previous ? await readRegular(target) :
        output.nlink === 2 && output.size <= maxBytes ? await readFile(target) : null;
      if (next.name !== name || next.revision !== digest(owner.token + next.hash) ||
          current?.revision !== owner.previous || !raw || digest(raw) !== next.hash) {
        throw new Error('Interrupted save conflicts with external changes. Inspect the file before retrying.');
      }
      await rename(meta, manifest);
    }
    if (owner.previous && await opt(manifest)) {
      const row = JSON.parse(await readRegular(manifest, manifestLimit));
      if (row.name !== name) throw new Error('Use the exact managed filename.');
      if (row.revision === owner.previous) await discard(snapshotPath(manifest, owner.previous));
    }
    await Promise.all([temp, meta, rollback].map(discard));
    await discard(lock);
  } finally {
    await discard(claim);
  }
}

export async function startSave(target, manifest, name, token, previous) {
  const lock = manifest + '.lock';
  const owner = JSON.stringify({pid:process.pid, token, previous});
  const handle = await open(lock, 'wx', 0o600).catch(async error => {
    if (error.code !== 'EEXIST') throw error;
    await recoverInterrupted(target, manifest, name);
    return open(lock, 'wx', 0o600);
  });
  try { await handle.writeFile(owner); }
  catch (error) { await discard(lock); throw error; }
  finally { await handle.close(); }
  const {temp, meta, rollback} = paths(target, manifest, token);
  let archive, interrupted = false;
  return {
    temp, meta, rollback,
    async archive(snapshot) {
      const path = snapshotPath(manifest, previous);
      const handle = await open(path, 'wx', 0o600);
      archive = path;
      try { await handle.writeFile(snapshot.payload); }
      finally { await handle.close(); }
    },
    async publish(expectedHash, move = rename) {
      // A new file keeps its staging link until the manifest commits. An edit
      // consumes the staged file, so remember its identity before replacing.
      const staged = previous && await lstat(temp, { bigint: true });
      if (previous) {
        await link(target, rollback);
        await move(temp, target);
      } else {
        await link(temp, target);
      }
      try { await move(meta, manifest); }
      catch (commitError) {
        try {
          await checkRollback(target, staged || await lstat(temp, { bigint: true }), expectedHash, previous ? 1n : 2n);
          if (previous) await move(rollback, target);
          else await unlink(target);
        } catch (rollbackError) {
          interrupted = true;
          throw new AggregateError([commitError, rollbackError],
            'Save and rollback failed. Recovery files retained. Restart the server and inspect the document before retrying.');
        }
        throw commitError;
      }
    },
    async finish(committed, evict) {
      if (interrupted) return; // The next server needs the full journal, including the old bytes.
      const obsolete = committed ? evict.map(s => snapshotPath(manifest,s.snapshot)) : archive ? [archive] : [];
      try { await Promise.all([temp, meta, rollback, ...obsolete].map(discard)); }
      finally { await discard(lock); }
    }
  };
}
