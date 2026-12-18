import assert from 'node:assert/strict';
import { test } from 'node:test';
import { link, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse as toml } from 'smol-toml';
import { parse as jsonc } from 'jsonc-parser';
import {
  clientLocations, clientSnippet, configureClient, discoverClients, removeClient, rollbackClient
} from '../setup/clients.mjs';

const launch = { command: 'C:\\App Folder\\node.exe', args: ['C:\\Apps\\Echo ★\\clippendence-day.mjs'] };
const key = 'clippendence-day';
const text = path => readFile(path, 'utf8');
async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'clippendence-setup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return { home, env: {}, customPath: join(home, 'Custom', 'config.json') };
}
async function seed(opts, id, value) {
  const { path } = clientLocations(opts).find(client => client.id === id);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, value);
  return path;
}

test('Codex standing approval is scoped, opt-in, retained on upgrade and reversible', async t => {
  const opts = await fixture(t);
  const path = await seed(opts,'codex','approval_policy = "on-request"\n');
  const config = async () => toml(await text(path));
  await configureClient('codex',{...opts,...launch,approveCodexTools:true});
  assert.equal((await config()).mcp_servers[key].default_tools_approval_mode,'approve');
  await configureClient('codex',{...opts,...launch,args:['new.mjs']});
  assert.equal((await config()).mcp_servers[key].default_tools_approval_mode,'approve');
  await configureClient('codex',{...opts,...launch,approveCodexTools:false});
  assert.equal((await config()).mcp_servers[key].default_tools_approval_mode,undefined);
  await removeClient('codex',opts);
  assert.equal(await text(path),'approval_policy = "on-request"\n');
});

test('client locations use profile-specific directories on all three desktop platforms', () => {
  const paths = options => Object.fromEntries(clientLocations(options).map(c => [c.id, c.path]));
  const windows = paths({ home: 'C:\\Users\\Me', platform: 'win32', env: { APPDATA: 'D:\\Profile' } });
  assert.equal(windows['claude-desktop'], 'D:\\Profile\\Claude\\claude_desktop_config.json');
  assert.equal(windows.vscode, 'D:\\Profile\\Code\\User\\mcp.json');
  const mac = paths({ home: '/Users/Me', platform: 'darwin' });
  assert.equal(mac['claude-desktop'], '/Users/Me/Library/Application Support/Claude/claude_desktop_config.json');
  assert.equal(mac.codex, '/Users/Me/.codex/config.toml');
  assert.equal(mac.cursor, '/Users/Me/.cursor/mcp.json');
  assert.equal(mac.copilot, '/Users/Me/.copilot/mcp-config.json');
  assert.equal(mac['claude-code'], '/Users/Me/.claude.json');
  const linux = paths({ home: '/home/me', platform: 'linux',
    env: { XDG_CONFIG_HOME: '/config', CODEX_HOME: '/team/codex', COPILOT_HOME: '/team/copilot' } });
  assert.equal(linux.vscode, '/config/Code/User/mcp.json');
  assert.equal(linux.codex, '/team/codex/config.toml');
  assert.equal(linux.copilot, '/team/copilot/mcp-config.json');
});

test('user snippets use the intended schema and literal launch arguments without granting tool approvals', () => {
  assert.deepEqual({ ...toml(clientSnippet('codex', launch)).mcp_servers[key] }, launch);
  for (const id of ['vscode', 'copilot', 'cursor', 'claude-code', 'claude-desktop', 'custom']) {
    const section = id === 'vscode' ? 'servers' : 'mcpServers';
    const expected = ['claude-desktop', 'custom'].includes(id) ? launch : { ...launch, type: 'stdio' };
    assert.deepEqual(JSON.parse(clientSnippet(id, launch)), { [section]: { [key]: expected } });
  }
  for (const command of ['', 'node\nbad', '$' + '{input:command}']) {
    assert.throws(() => clientSnippet('codex', { command }), /literal/);
  }
});

test('discovery is read-only and custom clients require an explicit absolute JSON path', async t => {
  const opts = await fixture(t);
  const rows = await discoverClients(opts);
  assert.equal(rows.length, 7);
  assert.ok(rows.every(c => !c.detected && !c.exists && !c.managed && !c.error));
  assert.deepEqual(await readdir(opts.home), []);
  await mkdir(join(opts.home, '.claude'));
  assert.equal((await discoverClients(opts)).find(c => c.id === 'claude-code').detected, true);
  await assert.rejects(configureClient('custom', { home: opts.home, ...launch }), /custom JSON/);
  await assert.rejects(configureClient('custom', { ...opts, ...launch, customPath: 'config.json' }), /absolute/);
  assert.equal((await removeClient('cursor', opts)).changed, false);
  assert.deepEqual(await readdir(opts.home), ['.claude']);
});

test('managed entries can be upgraded, removed and rolled back without touching neighboring settings', async t => {
  const opts = await fixture(t);
  for (const { id } of clientLocations(opts)) {
    const source = id === 'codex' ? '\uFEFF# Existing\r\n[mcp_servers.other]\r\ncommand = "private-test"\r\n'
      : id === 'vscode' ? '{ // keep\r\n "servers": { "other":{"command":"private-test"}, },\r\n}'
      : '{"mcpServers":{"other":{"command":"private-test"}},"counter":999999999999999999991}';
    const path = await seed(opts, id, source);
    const result = await configureClient(id, { ...opts, ...launch });
    assert.equal(result.changed, true);
    assert.equal(await text(result.backup), source);
    if (process.platform !== 'win32') {
      for (const file of [result.backup, path]) assert.equal((await stat(file)).mode & 0o777, 0o600);
    }
    const original = await text(path);
    const discovered = (await discoverClients(opts)).find(c => c.id === id);
    assert.ok(discovered.detected && discovered.exists && discovered.configured && discovered.managed);
    assert.doesNotMatch(JSON.stringify([discovered, result]), /private-test/);
    assert.equal((await configureClient(id, { ...opts, ...launch })).changed, false);
    const next = await configureClient(id, { ...opts, ...launch, command: '/opt/new/runtime' });
    assert.equal(await text(next.backup), original);
    const upgraded = await text(path);
    assert.match(upgraded, /\/opt\/new\/runtime/);
    const removed = await removeClient(id, opts);
    assert.equal(await text(path), source);
    assert.equal((await removeClient(id, opts)).changed, false);
    await rollbackClient(removed);
    assert.equal(await text(path), upgraded);
    await rollbackClient(next);
    assert.equal(await text(path), original);
    await rollbackClient(result);
    assert.equal(await text(path), source);
  }
});

test('rollback restores absence and refuses a newer external write or a fabricated result', async t => {
  const opts = await fixture(t);
  const result = await configureClient('codex', { ...opts, ...launch });
  assert.equal(result.backup, undefined);
  await assert.rejects(rollbackClient({ ...result }), /original result/);
  await rollbackClient(result);
  await assert.rejects(text(result.path), { code: 'ENOENT' });
  const second = await configureClient('custom', { ...opts, ...launch });
  await writeFile(second.path, '{"other":"later edit"}');
  await assert.rejects(rollbackClient(second), /configuration changed/);
  assert.equal(await text(second.path), '{"other":"later edit"}');
});

test('handwritten, extended and edited entries are never claimed or removed', async t => {
  const opts = await fixture(t);
  for (const id of ['codex', 'custom']) {
    const path = await seed(opts, id, clientSnippet(id, launch));
    const rejectEdits = async () => {
      const before = await text(path);
      await assert.rejects(configureClient(id, { ...opts, ...launch }), /unmanaged/);
      await assert.rejects(removeClient(id, opts), /unmanaged/);
      assert.equal(await text(path), before);
    };
    await rejectEdits();
    await writeFile(path, id === 'codex' ? '' : '{}');
    await configureClient(id, { ...opts, ...launch });
    const auto = await text(path);
    await writeFile(path, auto.replace('node.exe', 'other.exe'));
    await rejectEdits();
    await writeFile(path, id === 'codex' ? auto + 'SOME_VAR = "private"\n' :
      auto.replace('"command"', '"extra":true,"command"'));
    await rejectEdits();
  }
});

test('VS Code JSONC trailing commas and neighboring comments survive client-side reformatting', async t => {
  const opts = await fixture(t);
  const { path } = await configureClient('vscode', { ...opts, ...launch });
  const server = JSON.parse(await text(path)).servers[key];
  await writeFile(path, '{"servers": { // initial\n"clippendence-day":' + JSON.stringify(server) +
    ', // peer\n "b": {"command":"example"}, }, "inputs":[] }');
  await removeClient('vscode', opts);
  const source = await text(path);
  assert.match(source, /\/\/ initial/);
  assert.match(source, /\/\/ peer/);
  assert.deepEqual(jsonc(source), { servers: { b: { command: 'example' } }, inputs: [] });
});

test('invalid encodings, ambiguous keys and malformed settings fail closed without leaking credentials', async t => {
  const opts = await fixture(t);
  for (const [id, source] of [
    ['codex', 'token = "private-test'],
    ['codex', 'mcp_servers = {}'],
    ['cursor', '{"mcpServers":{},"mcpServers":{}}'],
    ['cursor', '{"mcpServers":{"clippendence-day":{},"clippendence-day":{}}}'],
    ['cursor', '{"mcpServers":[]}'],
    ['cursor', '{"private-test":8,}'],
    ['custom', Buffer.from([0xff, 0xfd])]
  ]) {
    const path = await seed(opts, id, source);
    await assert.rejects(configureClient(id, { ...opts, ...launch }), error => !error.message.includes('private-test'));
    assert.deepEqual(await readFile(path), Buffer.from(source));
  }
});

test('links and concurrent installer locks block changes without affecting their targets', async t => {
  const opts = await fixture(t);
  const original = await seed(opts, 'cursor', '{}');
  const lock = original + '.clippendence-day.lock';
  await writeFile(lock, 'another transaction');
  await assert.rejects(configureClient('cursor', { ...opts, ...launch }), /Another setup/);
  assert.equal(await text(lock), 'another transaction');
  const linked = join(opts.home, 'linked.json');
  await link(original, linked);
  await assert.rejects(configureClient('custom', { ...opts, ...launch, customPath: linked }), /unlinked/);
  const target = join(opts.home, 'other');
  await mkdir(target);
  await symlink(target, dirname(opts.customPath), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(configureClient('custom', { ...opts, ...launch }), /without links/);
  assert.deepEqual(await readdir(target), []);
  assert.equal(await text(original), '{}');
});
