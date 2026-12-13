// Only activate archives authenticated by the key embedded in the installed
// build. Neither a URL nor a public key supplied by the feed is trusted.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unzipSync } from 'fflate';

export const product = 'clippendence-day';
export const targets = {
  'win32-x64': { label: 'Windows', launcher: 'Setup.cmd', runtime: 'runtime/node.exe' },
  'darwin-arm64': { label: 'macOS', launcher: 'Setup.command', runtime: 'runtime/node' },
  'linux-x64': { label: 'Linux', launcher: 'Setup.sh', runtime: 'runtime/node' }
};
export const nativeTarget = process.platform + '-' + process.arch;
export const sha256 = data => createHash('sha256').update(data).digest('hex');
const releases = 'https://github.com/FamousAspect30/clippendence-day/releases';
const maxArchive = 160 * 1024 * 1024;
const maxExpanded = 250 * 1024 * 1024;
const hex = /^[a-f0-9]{64}$/;
const stable = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

export function layout(target) {
  if (!Object.hasOwn(targets, target)) throw Error('Unsupported desktop build ' + target);
  const { launcher, runtime, label } = targets[target];
  const files = ['setup.mjs', 'server-launch.mjs', 'clippendence-day.mjs', 'Clippendence-Day.plugin',
    'INSTALL.html', 'LICENSE.txt', 'THIRD_PARTY_NOTICES.txt', 'runtime/LICENSE', runtime, launcher];
  const base = 'Clippendence-Day-Setup-' + label;
  return { launcher, runtime, label, files, zip: base + '.zip', feed: base + '.json' };
}

function compareVersions(a, b) {
  if (![a,b].every(v => typeof v === 'string' && stable.test(v))) throw Error('Expected a stable release version.');
  const [left, right] = [a,b].map(v => v.split('.').map(Number));
  return left[0]-right[0] || left[1]-right[1] || left[2]-right[2];
}

async function readRegular(path, limit) {
  const stat = await lstat(path);
  if (!stat.isFile() || !stat.size || stat.size > limit) throw Error('Invalid setup file ' + path);
  return readFile(path);
}

// This detects incomplete extraction. Only the signature over the complete
// archive digest authenticates a network download.
export async function verifyDistribution(directory, target = nativeTarget) {
  const { files, runtime } = layout(target);
  if (!(await lstat(directory)).isDirectory() || !(await lstat(join(directory, 'runtime'))).isDirectory()) {
    throw Error('Setup directories must be ordinary directories.');
  }
  const manifest = JSON.parse(await readRegular(join(directory, 'release.json'), 16384));
  if (manifest.name !== product || typeof manifest.version !== 'string' || !stable.test(manifest.version) ||
      manifest.tag !== 'v' + manifest.version || manifest.platform + '-' + manifest.arch !== target ||
      manifest.runtime !== runtime || !manifest.files || Object.keys(manifest.files).length !== files.length) {
    throw Error('Setup release is invalid or for a different computer.');
  }
  for (const file of files) {
    const content = await readRegular(join(directory, file), maxExpanded);
    if (sha256(content) !== manifest.files[file]) throw Error('Setup checksum mismatch for ' + file);
  }
  return manifest;
}

function authenticate(envelope, key, target) {
  if (typeof envelope?.payload !== 'string' || typeof envelope.signature !== 'string' ||
      !verify(null, Buffer.from(envelope.payload), key, Buffer.from(envelope.signature, 'base64'))) {
    throw Error('Untrusted update signature.');
  }
  const info = JSON.parse(envelope.payload);
  if (info.name !== product || info.target !== target || info.asset !== layout(target).zip ||
      !Number.isSafeInteger(info.bytes) || info.bytes <= 0 || info.bytes > maxArchive ||
      typeof info.sha256 !== 'string' || !hex.test(info.sha256)) {
    throw Error('Invalid update manifest or platform.');
  }
  return info;
}

async function download(fetcher, url, limit) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(120000), credentials: 'omit' });
  if (!response.ok || !response.body) throw Error('Release server returned HTTP ' + response.status);
  if (response.url && !response.url.startsWith('https://')) throw Error('Insecure release redirect.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw Error('Release download exceeds its size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function unpack(archive, directory, target) {
  const { files, launcher, runtime } = layout(target);
  const pending = new Set([...files, 'release.json']);
  let expanded = 0;
  const entries = unzipSync(archive, { filter({ name, originalSize }) {
    expanded += originalSize;
    if (!pending.delete(name) || !Number.isSafeInteger(originalSize) || originalSize <= 0 ||
        expanded > maxExpanded) throw Error('Unexpected entry in update archive.');
    return true;
  } });
  if (pending.size) throw Error('Incomplete update archive.');
  await mkdir(join(directory, 'runtime'), { mode: 0o700 });
  for (const [name, data] of Object.entries(entries)) {
    const mode = name === launcher || name === runtime ? 0o700 : 0o600;
    await writeFile(join(directory, name), data, { mode, flag: 'wx' });
  }
}

export function releaseKey(pem) {
  if (typeof pem !== 'string' || !pem.trim().startsWith('-----BEGIN PUBLIC KEY-----')) {
    throw Error('Expected a PEM release public key.');
  }
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected an Ed25519 release public key.');
  return key;
}

// The installer owns activation and rollback. Await it before retiring the
// private staging folder so the child process can safely read all files.
export async function runUpdate({ enabled, version, publicKey, stagingDir, apply, fetcher = fetch }) {
  if (enabled !== true) return { status: 'disabled' };
  if (!publicKey) return { status: 'unconfigured' };
  const key = releaseKey(publicKey);
  const { feed, zip } = layout(nativeTarget);
  const manifest = await download(fetcher, releases + '/latest/download/' + feed, 16384);
  const info = authenticate(JSON.parse(manifest), key, nativeTarget);
  if (compareVersions(info.version, version) <= 0) return { status: 'current', version };
  const archive = await download(fetcher, releases + '/download/v' + info.version + '/' + zip, info.bytes);
  if (archive.length !== info.bytes || sha256(archive) !== info.sha256) throw Error('Update checksum mismatch.');

  await mkdir(stagingDir, { recursive: true, mode: 0o700 });
  if (!(await lstat(stagingDir)).isDirectory()) throw Error('Invalid staging directory.');
  const directory = await mkdtemp(join(stagingDir, 'release-'));
  try {
    await unpack(archive, directory, nativeTarget);
    const metadata = await verifyDistribution(directory);
    if (metadata.version !== info.version) throw Error('Signed version differs from packaged version.');
    await apply({ directory, version: metadata.version });
    return { status: 'updated', version: info.version };
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 });
  }
}
