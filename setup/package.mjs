// Build with npm run build first. Only the development machine needs Node.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { unzipSync, zipSync } from 'fflate';
import { layout, nativeTarget, product, releaseKey, sha256, targets } from './update.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist');
// Pin the official archives and their matching licenses together. To refresh,
// compare all three digests with https://nodejs.org/dist/v24.24.0/SHASUMS256.txt.
const nodeVersion = '24.24.0';
const runtimeDigests = {
  'win32-x64': '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc',
  'darwin-arm64': 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
  'linux-x64': 'dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937'
};

async function runtimeFiles(target) {
  const windows = target === 'win32-x64';
  const folder = 'node-v' + nodeVersion + '-' + target.replace('win32-', 'win-');
  const name = folder + (windows ? '.zip' : '.tar.gz');
  const cache = join(out, 'runtime-cache');
  const path = join(cache, name);
  let data;
  try {
    data = await readFile(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const url = 'https://nodejs.org/dist/v' + nodeVersion + '/' + name;
    const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw Error('Could not download ' + url + ' (' + response.status + ')');
    data = Buffer.from(await response.arrayBuffer());
    if (sha256(data) !== runtimeDigests[target]) throw Error('Node archive checksum mismatch.');
    await mkdir(cache, { recursive: true });
    await writeFile(path, data, { flag: 'wx' });
  }
  if (sha256(data) !== runtimeDigests[target]) throw Error('Node cache checksum mismatch for ' + name);
  if (windows) {
    const exe = folder + '/node.exe', license = folder + '/LICENSE';
    const files = unzipSync(data, { filter: file => file.name === exe || file.name === license });
    return [files[exe], files[license]];
  }
  // Extract only these two members, directly from the verified bytes.
  const member = name => execFileSync('tar', ['-xOzf', '-', folder + '/' + name], {
    input: data, maxBuffer: 200 * 1024 * 1024, windowsHide: true
  });
  return [member('bin/node'), member('LICENSE')];
}

export function launcherText(target) {
  if (target === 'win32-x64') {
    return [
      '@echo off', 'setlocal DisableDelayedExpansion', 'set "NODE_OPTIONS="', 'set "NODE_PATH="',
      '"%~dp0runtime\\node.exe" "%~dp0setup.mjs"', 'if errorlevel 1 (pause & exit /b 1)', ''
    ].join('\r\n');
  }
  const lines = ['#!/bin/sh', 'set -eu', 'unset NODE_OPTIONS NODE_PATH',
    'base=$(CDPATH= cd -P "$(dirname "$0")" && pwd)'];
  if (target === 'linux-x64') {
    lines.push(
      'if [ ! -t 0 ] && [ "$#" -eq 0 ]; then',
      '  for terminal in x-terminal-emulator konsole xterm; do',
      '    if command -v "$terminal" >/dev/null; then exec "$terminal" -e "$base/Setup.sh" terminal; fi',
      '  done',
      '  if command -v gnome-terminal >/dev/null; then exec gnome-terminal -- "$base/Setup.sh" terminal; fi',
      '  echo "Run Setup.sh from a terminal." >&2', '  exit 1', 'fi'
    );
  }
  lines.push('exec "$base/runtime/node" "$base/setup.mjs"', '');
  return lines.join('\n');
}

async function bundle(entry, publicKey, packages) {
  const result = await build({
    absWorkingDir: root, entryPoints: ['setup/' + entry + '.mjs'], platform: 'node',
    target: 'node22', bundle: true, format: 'esm', write: false, metafile: true,
    // The default UMD wrapper hides relative require() calls from bundlers.
    alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
    external: ['./clippendence-day.mjs'],
    banner: { js: "import { createRequire as setupRequire } from 'node:module';const require = setupRequire(import.meta.url);" },
    define: { __RELEASE_KEY__: JSON.stringify(publicKey),
      'process.env.WS_NO_BUFFER_UTIL': 'true', 'process.env.WS_NO_UTF_8_VALIDATE': 'true' }
  });
  for (const input of Object.keys(result.metafile.inputs)) {
    const module = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+\//);
    if (module) packages.add(module[0]);
  }
  return result.outputFiles[0].contents;
}

async function commonFiles(publicKey) {
  const assets = {};
  for (const name of ['Clippendence-Day.plugin', 'clippendence-day.mjs', 'LICENSE.txt']) {
    assets[name] = await readFile(join(out, name));
  }
  const packages = new Set();
  assets['setup.mjs'] = await bundle('cli', publicKey, packages);
  assets['server-launch.mjs'] = await bundle('server-launch', publicKey, packages);
  const notices = [await readFile(join(out, 'THIRD_PARTY_NOTICES.txt'), 'utf8')];
  for (const directory of [...packages].sort()) {
    const folder = join(root, directory);
    const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
    const heading = pkg.name + ' ' + pkg.version + ' ' + pkg.license;
    if (notices[0].includes('\n' + heading + '\n')) continue;
    const license = (await readdir(folder)).find(file => /^licen[sc]e(\.(md|txt))?$/i.test(file));
    if (!license) throw Error('Review missing license for ' + heading);
    notices.push(heading + '\n' + await readFile(join(folder, license), 'utf8'));
  }
  assets['THIRD_PARTY_NOTICES.txt'] = Buffer.from(notices.join('\n\n'));
  return assets;
}

export function packageArchive(target, version, content) {
  const { files, runtime, launcher } = layout(target);
  const [platform, arch] = target.split('-');
  const metadata = { name: product, version, tag: 'v' + version, platform, arch,
    node: nodeVersion, runtime, files: {} };
  const entries = {};
  for (const name of files) {
    const bytes = content[name];
    if (!bytes?.length) throw Error('Missing installer input ' + name);
    metadata.files[name] = sha256(bytes);
    const executable = name === runtime || name === launcher;
    entries[name] = [bytes, { os: 3, attrs: (executable ? 0o100755 : 0o100644) << 16 }];
  }
  entries['release.json'] = Buffer.from(JSON.stringify(metadata, null, 2) + '\n');
  return zipSync(entries, { level: 1 });
}

async function main() {
  const publicKey = process.env.CLIPPENDENCE_RELEASE_PUBLIC_KEY?.trim() || '';
  if (publicKey) releaseKey(publicKey);
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const assets = await commonFiles(publicKey);
  const plugin = unzipSync(assets['Clippendence-Day.plugin'], { filter: item => item.name === 'config.json' });
  if (JSON.parse(Buffer.from(plugin['config.json']).toString()).version !== version) {
    throw Error('Plugin version differs from package version. Rebuild before packaging.');
  }
  const list = process.argv.includes('--all') ? Object.keys(targets) : [nativeTarget];
  for (const target of list) {
    const { launcher, runtime, zip, label } = layout(target);
    const [node, license] = await runtimeFiles(target);
    const guide = label === 'Windows' ? 'INSTALL.html' : 'INSTALL-' + label + '.html';
    const archive = packageArchive(target, version, {
      ...assets, [runtime]: node, 'runtime/LICENSE': license, [launcher]: Buffer.from(launcherText(target)),
      'INSTALL.html': await readFile(join(out, guide))
    });
    await writeFile(join(out, zip), archive);
    const sum = sha256(archive) + '  ' + zip;
    await writeFile(join(out, zip + '.sha256'), sum + '\n');
    console.log(sum);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
