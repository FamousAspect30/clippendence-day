// Exercise the actual release ZIP, including its Node runtime, in an empty
// disposable desktop profile. No desktop is launched and no update is polled.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';
import { unzipSync } from 'fflate';
import { clientLocations } from '../setup/clients.mjs';
import { locations } from '../setup/install.mjs';
import { layout, nativeTarget, sha256, verifyDistribution } from '../setup/update.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const target = layout(nativeTarget);
const read = path => readFile(path, 'utf8');
const json = async path => JSON.parse(await read(path));
const absent = path => assert.rejects(lstat(path), { code: 'ENOENT' });

async function extract(base) {
  const path = join(dist, target.zip);
  const bytes = await readFile(path);
  assert.equal((await read(path + '.sha256')).trim(), sha256(bytes) + '  ' + target.zip);
  const files = unzipSync(bytes);
  assert.deepEqual(Object.keys(files).sort(), [...target.files, 'release.json'].sort());
  await mkdir(join(base, 'runtime'), { recursive: true });
  for (const [name, data] of Object.entries(files)) {
    const executable = name === target.runtime || name === target.launcher;
    await writeFile(join(base, name), data, { flag: 'wx', mode: executable ? 0o700 : 0o600 });
  }
  return verifyDistribution(base);
}

function isolatedEnvironment(home) {
  const temp = join(home, 'temp');
  const env = {
    HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData/Local'),
    APPDATA: join(home, 'AppData/Roaming'), CODEX_HOME: join(home, 'codex'),
    XDG_DATA_HOME: join(home, '.local/share'), XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local/state'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'), COPILOT_HOME: join(home, '.copilot'),
    CLIPPENDENCE_HOME: join(home, 'state'), CLIPPENDENCE_WORKSPACE: join(home, 'documents'),
    CLIPPENDENCE_SKIP_UPDATE: '1', TEMP: temp, TMP: temp, TMPDIR: temp,
    PATH: join(home, 'empty-path')
  };
  if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot;
  return env;
}

async function exercise(root) {
  const base = join(root, 'Setup package');
  const home = join(root, 'Test account');
  const env = isolatedEnvironment(home);
  const paths = locations({ home, env });
  const clients = clientLocations({ home, env });
  const codex = clients.find(c => c.id === 'codex').path;
  const cursor = clients.find(c => c.id === 'cursor').path;
  const metadata = await extract(base);
  const runtime = join(base, target.runtime);
  const spawn = args => execFileSync(runtime, args, {
    env, cwd: home, encoding: 'utf8', timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
  const setup = (...args) => spawn([join(base, 'setup.mjs'), ...args]);

  // Confirm the actual native process and every possible installation path
  // before running any setup subcommand, including read-only discovery.
  assert.notEqual(resolve(home), resolve(homedir()));
  for (const path of [...Object.values(paths), ...clients.map(row => row.path), env.TEMP, env.PATH]) {
    assert.ok(resolve(path).startsWith(home + sep), 'Unexpected profile path');
  }
  await mkdir(home);
  assert.equal(spawn(['-p', 'require("node:os").homedir()']), home);
  assert.equal(spawn(['-p', 'process.versions.node']), metadata.node);
  for (const folder of [env.TEMP, env.PATH, dirname(codex), dirname(cursor)]) {
    await mkdir(folder, { recursive: true });
  }
  const comment = '# Retain my profile';
  const keep = { command: 'unchanged', args: ['original'] };
  await writeFile(codex, comment + '\n[mcp_servers.other]\ncommand = "unchanged"\nargs = ["original"]\n');
  await writeFile(cursor, JSON.stringify({ mcpServers: { other: keep } }));

  async function registrations(slot) {
    const original = await read(codex);
    assert.ok(original.includes(comment));
    for (const servers of [parse(original).mcp_servers, (await json(cursor)).mcpServers]) {
      // The TOML parser uses prototype-free dictionaries.
      assert.deepEqual({ ...servers.other }, keep);
      const entry = servers['clippendence-day'];
      if (slot) {
        const installed = join(paths.root, slot);
        assert.equal(entry.command, join(installed, target.runtime));
        assert.deepEqual(entry.args, [join(installed, 'server-launch.mjs')]);
      } else assert.equal(entry, undefined);
    }
  }

  setup('install', '--clients', 'codex,cursor');
  const first = await json(paths.state);
  assert.equal(first.version, metadata.version);
  assert.equal(first.automatic, false);
  assert.equal((await json(join(paths.plugin, 'config.json'))).version, first.version);
  await registrations(first.current);
  const listed = setup('list');
  for (const id of ['codex','cursor']) assert.match(listed, new RegExp('^' + id + ' .*managed', 'm'));
  setup('doctor');
  setup('install');
  const second = await json(paths.state);
  assert.notEqual(second.current, first.current);
  assert.equal(second.previous, first.current);
  await registrations(second.current);
  setup('rollback');
  assert.equal((await json(paths.state)).current, first.current);
  await registrations(first.current);
  setup('doctor');
  setup('uninstall');
  await registrations();
  for (const path of [paths.state, paths.plugin, join(paths.root, first.current), join(paths.root, second.current)]) {
    await absent(path);
  }
  console.log(target.label, metadata.version, 'passed install, list, doctor, reinstall, rollback and uninstall on bundled Node', metadata.node);
}

const root = await mkdtemp(join(await realpath(tmpdir()), 'clippendence-setup-check-'));
try {
  await exercise(root);
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
