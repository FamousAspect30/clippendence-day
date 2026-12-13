import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, posix, relative, resolve, sep, win32 } from 'node:path';
import { clientConfig } from './clients-config.mjs';

export { clientSnippet } from './clients-config.mjs';

// Only look at known user profiles. Detection is a hint, never consent to write.
// An explicit home isolates portable installs and tests from host environment paths.
export function clientLocations(options = {}) {
  const { home = homedir(), platform = process.platform, customPath } = options;
  const env = options.env ?? (options.home ? {} : process.env);
  const paths = platform === 'win32' ? win32 : posix;
  const { join } = paths;
  const location = (path, fallback) => path && paths.isAbsolute(path) ? path : fallback;
  if (!paths.isAbsolute(home)) throw new Error('Client home must be absolute.');
  const app = platform === 'win32' ? location(env.APPDATA, join(home, 'AppData/Roaming'))
    : platform === 'darwin' ? join(home, 'Library/Application Support')
    : location(env.XDG_CONFIG_HOME, join(home, '.config'));
  const claude = location(env.CLAUDE_CONFIG_DIR, home);
  const cursor = join(home, '.cursor');
  const targets = [
    ['codex', 'Codex', join(location(env.CODEX_HOME, join(home, '.codex')), 'config.toml')],
    ['claude-desktop', 'Claude Desktop', join(app, 'Claude/claude_desktop_config.json')],
    ['claude-code', 'Claude Code', join(claude, '.claude.json'), claude === home ? join(home, '.claude') : claude],
    ['cursor', 'Cursor', join(cursor, 'mcp.json'), cursor, join(app, 'Cursor')],
    ['copilot', 'Copilot Global', join(location(env.COPILOT_HOME, join(home, '.copilot')), 'mcp-config.json')],
    ['vscode', 'VS Code (local profile)', join(app, 'Code/User/mcp.json')]
  ];
  if (customPath) {
    if (!paths.isAbsolute(customPath) || !/\.json$/i.test(customPath)) {
      throw new Error('Choose an absolute path to a JSON client configuration.');
    }
    targets.push(['custom', 'Custom stdio client', paths.normalize(customPath)]);
  }
  return targets.map(([id, name, path, ...profiles]) => ({
    id, name, path, profiles: profiles.length ? profiles : [paths.dirname(path)]
  }));
}

const maxSize = 8 * 1024 * 1024;
const privateWrite = { flag: 'wx', mode: 0o600, flush: true };
const rollbacks = new WeakMap();

async function info(path) {
  try { return await lstat(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

// Avoid writing through links in the configuration path. macOS home and
// temporary directories may themselves live below system aliases such as /var.
async function checkPath(path, home) {
  if (!isAbsolute(path)) throw new Error('Client config must be an absolute native path.');
  const rel = relative(home, path);
  const inside = rel && !rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel);
  const start = inside ? home : resolve(path, '..', '..');
  for (let folder = dirname(path); ; folder = dirname(folder)) {
    const dir = await info(folder);
    if (dir && !dir.isDirectory()) throw new Error('Client profile must be a regular directory without links.');
    if (folder === start || dirname(folder) === folder) break;
  }
}

async function readConfig(path) {
  const file = await info(path);
  if (!file) return;
  if (!file.isFile() || file.nlink !== 1 || file.size > maxSize) {
    throw new Error('Expected one regular, unlinked client configuration up to 8 MiB.');
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(path));
}

export async function discoverClients(options = {}) {
  return Promise.all(clientLocations(options).map(async ({ id, name, path, profiles }) => {
    const row = { id, name, path, detected: false, exists: false, configured: false, managed: false };
    try {
      await checkPath(path, options.home ?? homedir());
      row.exists = Boolean(await info(path));
      row.detected = row.exists || (await Promise.all(profiles.map(info))).some(dir => dir?.isDirectory());
      if (row.exists) {
        const { configured, managed } = clientConfig(id, await readConfig(path));
        Object.assign(row, { configured, managed });
      }
    } catch {
      row.error = 'Cannot safely read the client configuration. Review it manually.';
    }
    return row;
  }));
}

async function withLock(path, fn) {
  const lock = path + '.clippendence-day.lock';
  try { await writeFile(lock, '', privateWrite); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Another setup may be editing this configuration. Check ' + lock);
    throw error;
  }
  try { return await fn(); }
  finally { await unlink(lock); }
}

async function commit(path, original, next) {
  // Reread just before replacement to detect another app saving its settings.
  const verify = async () => {
    if (await readConfig(path) !== original) throw new Error('Client configuration changed. Close the app and retry.');
  };
  if (next === undefined) {
    await verify();
    await unlink(path);
    return;
  }
  if (Buffer.byteLength(next) > maxSize) throw new Error('Client configuration would exceed 8 MiB.');
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, next, privateWrite);
  try {
    await verify();
    if (original === undefined) await link(temp, path); // Exclusive first publication.
    else await rename(temp, path);
  } finally {
    await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

async function change(id, options, remove) {
  const client = clientLocations(options).find(item => item.id === id);
  if (!client) throw new Error('Choose a supported MCP client or supply a custom JSON path.');
  const { path } = client;
  const home = options.home ?? homedir();
  const unchanged = { id, path, changed: false };
  await checkPath(path, home);
  if (remove && !await info(path)) return unchanged;
  if (id === 'claude-desktop' && (options.platform ?? process.platform) === 'linux' && !await info(path)) {
    throw new Error('No Claude Desktop profile found on Linux. Use a custom JSON client for a third-party build.');
  }
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  return withLock(path, async () => {
    const before = await readConfig(path);
    const after = clientConfig(id, before).edit(remove ? undefined : options);
    if (after === before) return unchanged;
    const result = { id, path, changed: true };
    if (before !== undefined) {
      result.backup = path + '.clippendence-day.' + randomUUID() + '.bak';
      await writeFile(result.backup, before, privateWrite);
    }
    await commit(path, before, after);
    // Never serialize client settings, even when logging an installer result.
    rollbacks.set(result, { path, home, before, after });
    return result;
  });
}

export const configureClient = (id, options = {}) => change(id, options, false);
export const removeClient = (id, options = {}) => change(id, options, true);

export async function rollbackClient(result) {
  if (result?.changed === false) return;
  const entry = rollbacks.get(result);
  if (!entry) throw new Error('Rollback requires the original result from this setup session.');
  const { path, home, before, after } = entry;
  await checkPath(path, home);
  await withLock(path, () => commit(path, after, before));
  rollbacks.delete(result);
}
