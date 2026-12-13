// Only for disposable hosted runners. Verify each official download before extraction.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, mkdir } from 'node:fs/promises';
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
    '--no-install-recommends', archive, 'xvfb', 'xauth', 'fonts-liberation',
    'libasound2t64', 'libgbm1', 'libgtk-3-0t64', 'libnss3', 'libxss1', 'libxdamage1', 'libxrandr2',
    'libxcomposite1', 'libxkbcommon0', 'libxshmfence1', 'libdrm2', 'dbus-x11', 'xdg-utils',
    'libxcb-shape0', 'libxcb-xinerama0', 'libxcb-render-util0', 'libxcb-keysyms1', 'libxcb-image0',
    'libxcb-icccm4', 'libxcb-randr0', 'libxcb-xkb1', 'libxcb-cursor0', 'libxcb-xfixes0', 'libxcb-sync1',
    'libxcb-util1', 'libxtst6', 'libxmu6', 'libglu1-mesa', 'libgl1', 'libpulse0', 'libcups2t64');
  const app = '/opt/onlyoffice/desktopeditors';
  const env = 'LD_LIBRARY_PATH=' + app + ':' + app + '/converter';
  run('env', env, 'ldd', app + '/DesktopEditors');
} else {
  // The hosted workspace and LOCALAPPDATA can be on different volumes.
  const parent = join(process.env.LOCALAPPDATA, 'ONLYOFFICE');
  await mkdir(parent, { recursive:true });
  const dest = join(parent, 'DesktopEditors');
  await mkdir(dest);
  run('7z', 'x', '-bb0', '-o' + dest, archive);
}
const {desktop,converter} = officePaths();
console.log('Detected', {desktop,converter});
if (!desktop || !converter) throw Error('Expected automatic editor and converter discovery.');
