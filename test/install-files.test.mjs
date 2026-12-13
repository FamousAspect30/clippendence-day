import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { unzipSync, zipSync } from 'fflate';
import { changeInstallation, installed, locations } from '../setup/install.mjs';
import { pluginId } from '../setup/install-files.mjs';
import { packageArchive } from '../setup/package.mjs';
import { layout, nativeTarget, targets } from '../setup/update.mjs';

const native = (name, fn) => test(name, { skip: !Object.hasOwn(targets, nativeTarget) }, fn);

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'setup-lifecycle-'));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const options = { home, env: {} };
  const paths = locations(options);
  async function build(version, pluginVersion = version) {
    const source = join(home, version);
    const files = Object.fromEntries(layout(nativeTarget).files.map(key => [key, Buffer.from(key)]));
    files['Clippendence-Day.plugin'] = zipSync({
      'config.json': Buffer.from(JSON.stringify({ version: pluginVersion, guid: 'asc.' + pluginId })),
      'index.html': Buffer.from('panel'),
      'background.html': Buffer.from('background'),
      'resources/store/light/icon.png': Buffer.from('icon')
    });
    await mkdir(join(source, 'runtime'), { recursive: true });
    const archive = packageArchive(nativeTarget, version, files);
    for (const [key, bytes] of Object.entries(unzipSync(archive))) await writeFile(join(source, key), bytes);
    return source;
  }
  const install = source => changeInstallation(source, 'install', options);
  return { options, paths, build, install };
}

native('a rejected plugin version leaves the active release and nested plugin resources intact', async t => {
  const { options, paths, build, install } = await fixture(t);
  const first = await install(await build('0.8.0'));
  const original = await readdir(paths.root);
  await assert.rejects(install(await build('0.9.0', '0.8.1')), /mismatch/);
  assert.deepEqual(await readdir(paths.root), original);
  assert.equal((await installed(options)).current, first.installed.current);
  assert.equal(await readFile(join(paths.plugin, 'resources/store/light/icon.png'), 'utf8'), 'icon');
});

native('an obsolete runtime with extra directories or modified files survives cleanup as a warning', async t => {
  const { options, paths, build, install } = await fixture(t);
  const first = await install(await build('0.8.0'));
  const firstSlot = join(paths.root, first.installed.current);
  await mkdir(join(firstSlot, 'runtime', 'personal'));
  const second = await install(await build('0.9.0'));
  assert.deepEqual(second.warnings, []);
  const secondSlot = join(paths.root, second.installed.current);
  const third = await install(await build('1.0.0'));
  assert.deepEqual(third.warnings, [firstSlot]);
  assert.deepEqual(await readdir(join(firstSlot, 'runtime', 'personal')), []);
  assert.equal((await installed(options)).current, third.installed.current);

  const file = join(secondSlot, layout(nativeTarget).runtime);
  await writeFile(file, 'modified');
  const removed = await changeInstallation(undefined, 'uninstall', options);
  assert.deepEqual(removed.warnings, [secondSlot]);
  assert.equal(await readFile(file, 'utf8'), 'modified');
  assert.equal(await installed(options), null);
});
