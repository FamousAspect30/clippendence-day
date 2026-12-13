// Only for disposable hosted runners. Verify each official download before extraction.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, mkdtemp, mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { officePaths } from '../../authoring/formats.mjs';

const { RUNNER_TEMP, RUNNER_ENVIRONMENT, GITHUB_ACTIONS } = process.env;
if (!RUNNER_TEMP || RUNNER_ENVIRONMENT !== 'github-hosted' || GITHUB_ACTIONS !== 'true') {
  throw Error('This installer only runs on a disposable GitHub-hosted machine.');
}
const installers = {
  'linux-x64': ['onlyoffice-desktopeditors_amd64.deb', '2190edb4022a2ac2f6eee0f78815520f0e4ece1e8a1097c645a6f9b225c8b59c'],
  'darwin-arm64': ['ONLYOFFICE-arm.dmg', '9095cc8c46f1206237d690c7e146fada0d72dbf7f40c035cd5fd218b680c2deb'],
  'win32-x64': ['DesktopEditors_x64.zip', '54979d04f1cdca56deb0c62e0356355a45f392cdb54f04f6b7e436b1f44c3605']
};
const [name, expected] = installers[process.platform + '-' + process.arch];
const work = await mkdtemp(join(RUNNER_TEMP, 'office-'));
const archive = join(work, name);
const run = (exe, ...args) => execFileSync(exe, args, { stdio: 'inherit', cwd: work });
run('curl', '-fsSL', '--retry', '3', '--max-time', '200', '-o', archive,
  'https://github.com/ONLYOFFICE/DesktopEditors/releases/download/v10.0.0/' + name);
const hash = createHash('sha256');
for await (const chunk of createReadStream(archive)) hash.update(chunk);
if (hash.digest('hex') !== expected) throw Error('Unexpected download digest for ' + name);
console.log('Verified ONLYOFFICE 10.0.0', name);
if (process.platform === 'darwin') {
  const volume = join(work, 'mounted');
  run('hdiutil', 'attach', archive, '-readonly', '-nobrowse', '-mountpoint', volume);
  try {
    run('ditto', join(volume, 'ONLYOFFICE.app'), '/Applications/ONLYOFFICE.app');
  } finally {
    run('hdiutil', 'detach', volume);
  }
} else if (process.platform === 'linux') {
  run('sudo', 'apt-get', 'update', '-qq');
  run('sudo', 'env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y',
    '--no-install-recommends', archive, 'xvfb', 'xauth', 'fonts-liberation');
} else {
  const root = join(work, 'extracted');
  run('7z', 'x', '-bb0', '-o' + root, archive);
  const dest = join(process.env.LOCALAPPDATA, 'ONLYOFFICE');
  await mkdir(dest, { recursive:true });
  const candidates = [root, ...(await readdir(root, { withFileTypes:true }))
    .filter(p => p.isDirectory()).map(p => join(root, p.name))];
  for (const dir of candidates) {
    if (!(await stat(join(dir, 'DesktopEditors.exe')).catch(() => null))?.isFile()) continue;
    await rename(dir, join(dest, 'DesktopEditors'));
    break;
  }
}
const {desktop,converter} = officePaths();
console.log('Detected', {desktop,converter});
if (!desktop || !converter) throw Error('Expected automatic editor and converter discovery.');
