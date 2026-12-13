import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { layout, nativeTarget, runUpdate, targets, verifyDistribution } from '../setup/update.mjs';
import { launcherText, packageArchive } from '../setup/package.mjs';
import { signFeed } from '../setup/update-sign.mjs';

const keys = () => generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const signing = keys();
const supported = Object.hasOwn(targets, nativeTarget);
const nativeTest = (name, fn) => test(name, { skip: !supported }, fn);

function example(target, version = '0.10.0') {
  const { files, launcher } = layout(target);
  const content = Object.fromEntries(files.map(name => [name, Buffer.from(name)]));
  content[launcher] = Buffer.from(launcherText(target));
  return packageArchive(target, version, content);
}

function downloadFixture(archive, { target = nativeTarget, version = '0.10.0', body = archive } = {}) {
  const envelope = signFeed({ ...signing, target, version, archive });
  const requests = [];
  return { envelope, requests, options: {
    enabled: true, version: '0.9.0', publicKey: signing.publicKey,
    fetcher: async (url, options) => {
      requests.push(url);
      assert.equal(options.credentials, 'omit');
      return new Response(url.endsWith('.json') ? JSON.stringify(envelope) : body);
    },
    apply: () => assert.fail('Unexpected activation')
  } };
}

async function scratch(t) {
  const folder = await mkdtemp(join(tmpdir(), 'clippendence-update-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('three distributions carry the bundled runtime, license and executable launcher', () => {
  const labels = [];
  for (const target of Object.keys(targets)) {
    const { files, launcher, runtime, label } = layout(target);
    labels.push(label);
    const modes = {};
    const entries = unzipSync(example(target), { filter: ({ name, attrs }) => {
      modes[name] = (attrs >>> 16) & 0o777;
      return true;
    } });
    assert.deepEqual(Object.keys(entries).sort(), [...files, 'release.json'].sort());
    const release = JSON.parse(Buffer.from(entries['release.json']));
    assert.equal(release.runtime, runtime);
    assert.equal(release.tag, 'v0.10.0');
    assert.equal(modes[runtime], 0o755);
    assert.equal(modes[launcher], 0o755);
    assert.equal(modes['runtime/LICENSE'], 0o644);
    const command = Buffer.from(entries[launcher]).toString().replaceAll('\\', '/');
    assert.ok(command.includes(runtime) && command.includes('setup.mjs'));
  }
  assert.deepEqual(labels.sort(), ['Linux', 'Windows', 'macOS']);
});

test('updates are offline by default and a distribution without a release key cannot activate downloads', async () => {
  const fetcher = () => assert.fail('Unexpected network request');
  assert.equal((await runUpdate({ fetcher })).status, 'disabled');
  assert.equal((await runUpdate({ enabled: true, fetcher })).status, 'unconfigured');
  await assert.rejects(runUpdate({ enabled: true, fetcher, publicKey: signing.privateKey }), /public key/);
  assert.throws(() => signFeed({ ...signing, publicKey: keys().publicKey, target: 'linux-x64',
    version: '1.0.0', archive: example('linux-x64') }), /do not match/);
});

nativeTest('upgrades numerically, verifies each file, stages privately, and retires staging after activation', async t => {
  const stagingDir = await scratch(t);
  const { options, requests } = downloadFixture(example(nativeTarget));
  const state = await runUpdate({ ...options, stagingDir, apply: async ({ directory, version }) => {
    assert.equal(version, '0.10.0');
    const metadata = await verifyDistribution(directory);
    assert.equal(metadata.version, version);
    const runtime = join(directory, metadata.runtime);
    assert.equal(await readFile(runtime, 'utf8'), metadata.runtime);
    await writeFile(runtime, 'damaged');
    await assert.rejects(verifyDistribution(directory), /checksum mismatch/);
  } });
  assert.deepEqual(state, { status: 'updated', version: '0.10.0' });
  const root = 'https://github.com/FamousAspect30/clippendence-day/releases/';
  assert.deepEqual(requests, [root + 'latest/download/' + layout(nativeTarget).feed,
    root + 'download/v0.10.0/' + layout(nativeTarget).zip]);
  assert.deepEqual(await readdir(stagingDir), []);
});

nativeTest('equal and older signed builds never download their ZIP', async () => {
  for (const version of ['0.9.0','0.8.1']) {
    const { options, requests } = downloadFixture(example(nativeTarget, version), { version });
    assert.equal((await runUpdate(options)).status, 'current');
    assert.equal(requests.length, 1);
  }
});

nativeTest('modified signatures, assets, wrong targets and invalid versions fail closed', async () => {
  const archive = example(nativeTarget);
  const changed = downloadFixture(archive);
  changed.envelope.payload += ' ';
  await assert.rejects(runUpdate(changed.options), /signature/);
  assert.equal(changed.requests.length, 1);
  const other = Object.keys(targets).find(name => name !== nativeTarget);
  await assert.rejects(runUpdate(downloadFixture(archive, { target: other }).options), /platform/);
  await assert.rejects(runUpdate(downloadFixture(archive, { version: '1.0.0-beta' }).options), /stable/);
  const body = archive.slice();
  body[10] ^= 1;
  await assert.rejects(runUpdate(downloadFixture(archive, { body }).options), /checksum mismatch/);
  await assert.rejects(runUpdate(downloadFixture(archive, { body: Buffer.alloc(archive.length + 1) }).options),
    /size limit/);
});

nativeTest('invalid layouts and failed installs leave no staged update or changes to existing files', async t => {
  const stagingDir = await scratch(t);
  await writeFile(join(stagingDir, 'keep.txt'), 'existing');
  const files = unzipSync(example(nativeTarget));
  for (const [zip, pattern] of [
    [zipSync({ ...files, '../keep.txt': Buffer.from('new') }), /Unexpected entry/],
    [zipSync({ 'setup.mjs': Buffer.from('setup') }), /Incomplete/],
    [zipSync({ ...files, 'setup.mjs': Buffer.from('damaged') }), /checksum mismatch/],
    [example(nativeTarget, '0.8.0'), /Signed version/],
    [example(nativeTarget), /Activation failed/]
  ]) {
    const { options } = downloadFixture(zip);
    await assert.rejects(runUpdate({ ...options, stagingDir, apply: () => { throw Error('Activation failed'); } }), pattern);
    assert.deepEqual(await readdir(stagingDir), ['keep.txt']);
    assert.equal(await readFile(join(stagingDir, 'keep.txt'), 'utf8'), 'existing');
  }
});
