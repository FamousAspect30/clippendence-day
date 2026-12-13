// File operations for setup. Stage the runtime in a private version directory
// and the plugin alongside its final location so activation uses local renames.
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, posix } from 'node:path';
import { unzipSync } from 'fflate';
import { layout, nativeTarget, sha256, verifyDistribution } from './update.mjs';

export const pluginId = '{AC02867D-C632-43A8-B256-290E422212B3}';
export const slotName = /^v\d+\.\d+\.\d+-[A-Za-z0-9]{6}$/;
export const privateWrite = { flag: 'wx', mode: 0o600, flush: true };

export async function statIfPresent(path) {
  try { return await lstat(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export async function checkParents(path, base) {
  for (let dir = path; ; dir = dirname(dir)) {
    const stat = await statIfPresent(dir);
    if (stat && !stat.isDirectory()) throw Error('Refusing to install through a link at ' + dir);
    if (dir === base || dir === dirname(dir)) return;
  }
}

export async function ensureFolder(path) {
  const stat = await statIfPresent(path);
  if (stat) {
    if (!stat.isDirectory()) throw Error('Expected an ordinary directory at ' + path);
    return;
  }
  const parent = dirname(path);
  if (parent === path) throw Error('Missing installation root ' + path);
  await ensureFolder(parent);
  try { await mkdir(path, { mode: 0o700 }); }
  catch (error) {
    if (error.code !== 'EEXIST' || !(await lstat(path)).isDirectory()) throw error;
  }
}

async function unpackPlugin(directory) {
  const entries = unzipSync(await readFile(join(directory, 'Clippendence-Day.plugin')), {
    filter({ name, originalSize }) {
      if (!/^[\w@.-]+(?:\/[\w@.-]+)*$/.test(name) ||
          name.split('/').some(part => part.startsWith('.')) || originalSize > 8 * 1024 * 1024) {
        throw Error('Invalid plugin archive member.');
      }
      return true;
    }
  });
  const config = JSON.parse(Buffer.from(entries['config.json']));
  if (config.guid !== 'asc.' + pluginId || !entries['index.html'] || !entries['background.html']) {
    throw Error('Invalid plugin identity.');
  }
  return { entries, version: config.version };
}

// Archive names use forward slashes on every platform. Check the complete tree,
// including empty directories, so cleanup preserves user additions and links.
async function matchesTree(folder, names, checkFile) {
  if (!(await statIfPresent(folder))?.isDirectory()) return false;
  const expected = new Set(names);
  const directories = new Set();
  for (const name of expected) {
    for (let dir = posix.dirname(name); dir !== '.' && !directories.has(dir); dir = posix.dirname(dir)) {
      directories.add(dir);
    }
  }
  async function visit(prefix) {
    for (const item of await readdir(join(folder, prefix), { withFileTypes: true })) {
      const key = prefix + item.name;
      if (item.isDirectory()) {
        if (!directories.has(key) || !await visit(key + '/')) return false;
      } else {
        if (!item.isFile() || !expected.delete(key)) return false;
        if (checkFile && !await checkFile(key)) return false;
      }
    }
    return true;
  }
  return await visit('') && expected.size === 0;
}

export async function checkPlugin({ root, plugin }, current, action) {
  if (!await statIfPresent(plugin)) {
    if (action === 'update') throw Error('Plugin has been removed. Automatic updates paused.');
    return false;
  }
  if (!current) throw Error('An existing plugin is present. Remove the manual copy in Plugin Manager before installing.');
  const directory = join(root, current);
  await verifyDistribution(directory);
  const { entries } = await unpackPlugin(directory);
  const unchanged = await matchesTree(plugin, Object.keys(entries), async key =>
    sha256(await readFile(join(plugin, key))) === sha256(entries[key]));
  if (!unchanged) throw Error('Plugin files changed. Preserved the installed copy.');
  return true;
}

export async function stagePlugin(directory, version, staging) {
  const plugin = await unpackPlugin(directory);
  if (plugin.version !== version) throw Error('Plugin/server version mismatch.');
  await ensureFolder(dirname(staging));
  await mkdir(staging, { mode: 0o700 });
  try {
    for (const [name, bytes] of Object.entries(plugin.entries)) {
      const file = join(staging, name);
      await ensureFolder(dirname(file));
      await writeFile(file, bytes, privateWrite);
    }
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

export async function stageRelease(source, root, release) {
  const directory = await mkdtemp(join(root, 'v' + release.version + '-'));
  try {
    await mkdir(join(directory, 'runtime'), { mode: 0o700 });
    const { runtime, launcher } = layout(nativeTarget);
    for (const name of [...Object.keys(release.files), 'release.json']) {
      const mode = name === runtime || name === launcher ? 0o700 : 0o600;
      const bytes = await readFile(join(source, name));
      await writeFile(join(directory, name), bytes, { ...privateWrite, mode });
    }
    await verifyDistribution(directory);
    return basename(directory);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function retireRelease(root, name) {
  if (!name || !slotName.test(name)) return;
  const directory = join(root, name);
  const expected = [...layout(nativeTarget).files, 'release.json'];
  if (!await matchesTree(directory, expected)) throw Error('Preserved modified installation ' + directory);
  // verifyDistribution checks each digest. Avoid reading the whole runtime twice.
  await verifyDistribution(directory);
  await rm(directory, { recursive: true, maxRetries: 2 });
}
