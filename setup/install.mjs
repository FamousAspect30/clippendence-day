import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, posix, win32 } from 'node:path';
import { clientLocations, discoverClients, configureClient, removeClient, rollbackClient } from './clients.mjs';
import {
  checkParents, checkPlugin, ensureFolder, pluginId, privateWrite, retireRelease,
  slotName, stagePlugin, stageRelease, statIfPresent
} from './install-files.mjs';
import { layout, nativeTarget, verifyDistribution } from './update.mjs';

export function locations(options = {}) {
  const { home = homedir(), platform = process.platform } = options;
  const env = options.env ?? (options.home ? {} : process.env);
  const { join, isAbsolute } = platform === 'win32' ? win32 : posix;
  let base, vendor;
  if (platform === 'win32') {
    base = isAbsolute(env.LOCALAPPDATA || '') ? env.LOCALAPPDATA : join(home, 'AppData/Local');
    vendor = 'ONLYOFFICE/DesktopEditors';
  } else if (platform === 'darwin') {
    base = join(home, 'Library/Application Support');
    vendor = 'asc.onlyoffice.ONLYOFFICE';
  } else {
    base = isAbsolute(env.XDG_DATA_HOME || '') ? env.XDG_DATA_HOME : join(home, '.local/share');
    vendor = 'onlyoffice/desktopeditors';
  }
  const root = join(base, 'Clippendence Day', 'app');
  return {
    root, base, state: join(root, 'active.json'),
    plugin: join(base, vendor, 'data/sdkjs-plugins', pluginId)
  };
}

export async function installed(options = {}) {
  const { root, base, state } = locations(options);
  await checkParents(root, base);
  const meta = await statIfPresent(state);
  if (!meta) return null;
  if (!meta.isFile() || meta.nlink !== 1 || meta.size > 16384) throw Error('Invalid setup record.');
  const row = JSON.parse(await readFile(state, 'utf8'));
  if (!slotName.test(row.current) || (row.previous && !slotName.test(row.previous)) ||
      !Array.isArray(row.clients) || row.clients.some(id => typeof id !== 'string') ||
      (row.customPath && !isAbsolute(row.customPath))) throw Error('Invalid installation state.');
  return row;
}

export function launch(root, name) {
  if (!slotName.test(name)) throw Error('Invalid installation folder.');
  const directory = join(root, name);
  return {
    command: join(directory, layout(nativeTarget).runtime),
    args: [join(directory, 'server-launch.mjs')]
  };
}

function checkTransition(action, before, options) {
  if (!before && action !== 'install') throw Error('No managed installation found.');
  if (action === 'rollback' && !before.previous) throw Error('No earlier installation to restore.');
  if (action === 'update' && ((!options.manual && !before.automatic) || before.current !== options.expected)) {
    throw Error('Update settings changed.');
  }
}

async function planClients(action, before, options) {
  const customPath = options.customPath || before?.customPath;
  if (before?.customPath && before.customPath !== customPath) throw Error('Remove the previous custom client first.');
  const config = { ...options, customPath };
  const clients = [...new Set([...(before?.clients || []), ...(options.clients || [])])];
  const profiles = new Map(clientLocations(config).map(({ id, path }) => [id, path]));
  const clientPaths = {};
  for (const id of clients) {
    const previousPath = before?.clientPaths[id];
    if (!profiles.has(id) || (previousPath && previousPath !== profiles.get(id))) {
      throw Error('Check the client profile path for ' + id);
    }
    clientPaths[id] = profiles.get(id);
  }
  // Only an explicit selection in setup can reconnect a removed client.
  if (before && action !== 'uninstall') {
    const required = clients.filter(id => action === 'update' || !options.clients?.includes(id));
    if (required.length) {
      const detected = await discoverClients(config);
      const managed = new Set(detected.filter(row => row.managed).map(row => row.id));
      if (required.some(id => !managed.has(id))) throw Error('Client was disconnected or modified. Review setup.');
    }
  }
  return { clients, clientPaths, config };
}

async function undoChanges(error, undo, root, newSlot) {
  const problems = [error];
  for (const revert of undo.reverse()) {
    try { await revert(); }
    catch (failure) { problems.push(failure); }
  }
  // A partially reverted client might still reference the staged runtime.
  if (newSlot && problems.length === 1) {
    try { await retireRelease(root, newSlot); }
    catch (failure) { problems.push(failure); }
  }
  if (problems.length === 1) throw error;
  throw new AggregateError(problems, 'Setup stopped. Review backups and preserved files under ' +
    root + ' before retrying. ' + error.message);
}

// Once active.json is committed, cleanup problems are warnings. Never roll a
// usable installation back because an old runtime is still in use.
async function cleanPrevious(root, before, after, parkedPlugin) {
  const warnings = [];
  if (parkedPlugin) {
    await rm(parkedPlugin, { recursive: true, force: true }).catch(() => warnings.push(parkedPlugin));
  }
  for (const old of [before?.current, before?.previous]) {
    if (old && old !== after?.current && old !== after?.previous) {
      await retireRelease(root, old).catch(() => warnings.push(join(root, old)));
    }
  }
  return warnings;
}

async function apply(source, action, options, paths) {
  const { root, plugin, state } = paths;
  const before = await installed(options);
  checkTransition(action, before, options);
  const { clients, clientPaths, config } = await planClients(action, before, options);
  const present = await checkPlugin(paths, before?.current, action);

  const transaction = randomUUID();
  const stagedPlugin = plugin + '.new-' + transaction;
  const parkedPlugin = plugin + '.old-' + transaction;
  const stagedState = state + '.' + transaction;
  const undo = [], backups = [];
  let after, newSlot;

  try {
    // Stage both halves before changing registrations. A rollback reuses the
    // previous verified directory rather than cloning the runtime again.
    if (action !== 'uninstall') {
      const rollback = action === 'rollback';
      const incoming = rollback ? join(root, before.previous) : source;
      const release = await verifyDistribution(incoming);
      if (!rollback) newSlot = await stageRelease(incoming, root, release);
      const current = newSlot ?? before.previous;
      await stagePlugin(join(root, current), release.version, stagedPlugin);
      undo.push(() => rm(stagedPlugin, { recursive: true, force: true }));

      after = {
        current, previous: before?.current, version: release.version, clients, clientPaths,
        automatic: !rollback && (options.automatic ?? before?.automatic ?? false), customPath: config.customPath
      };
      undo.push(() => rm(stagedState, { force: true }));
      await writeFile(stagedState, JSON.stringify(after), privateWrite);
    }

    for (const id of clients) {
      const change = after
        ? await configureClient(id, { ...config, ...launch(root, after.current) })
        : await removeClient(id, config);
      undo.push(() => rollbackClient(change));
      if (change.backup) backups.push(change.backup);
    }
    if (present) {
      await rename(plugin, parkedPlugin);
      undo.push(() => rename(parkedPlugin, plugin));
    }
    if (after) {
      await rename(stagedPlugin, plugin);
      undo.push(() => rename(plugin, stagedPlugin));
      await rename(stagedState, state);
    } else {
      await unlink(state);
    }
  } catch (error) {
    return undoChanges(error, undo, root, newSlot);
  }
  const warnings = await cleanPrevious(root, before, after, present && parkedPlugin);
  return { installed: after, backups, warnings };
}

export async function changeInstallation(source, action, options = {}) {
  if (!['install', 'update', 'rollback', 'uninstall'].includes(action)) throw Error('Unknown setup action.');
  const paths = locations(options);
  await checkParents(paths.root, paths.base);
  await checkParents(paths.plugin, paths.base);
  await ensureFolder(paths.root);
  const lock = join(paths.root, 'setup.lock');
  await writeFile(lock, String(process.pid), privateWrite);
  try { return await apply(source, action, options, paths); }
  finally { await unlink(lock); }
}
