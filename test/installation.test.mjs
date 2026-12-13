import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { converterEnvironment, discoverOffice } from '../authoring/installation.mjs';

const missing = { desktop: undefined, converter: undefined, allFonts: undefined };
function installed(...paths) {
  return (file, executable) => {
    assert.equal(executable, !file.endsWith('AllFonts.js'));
    return paths.includes(file);
  };
}

test('Windows prefers native Program Files and checks per-user program and cache folders', () => {
  const home = 'C:\\Users\\Test User';
  const app = 'D:\\Local Data\\ONLYOFFICE\\DesktopEditors';
  const data = app + '\\data\\fonts\\AllFonts.js';
  const desktop = 'D:\\Local Data\\Programs\\ONLYOFFICE\\DesktopEditors\\DesktopEditors.exe';
  const converter = app + '\\converter\\x2t.exe';
  const native = 'C:\\Program Files\\ONLYOFFICE\\DesktopEditors\\DesktopEditors.exe';
  const env = { LOCALAPPDATA: 'D:\\Local Data', ProgramFiles: 'C:\\Program Files (x86)' };
  const files = installed(native, desktop, converter, data);
  assert.deepEqual(discoverOffice('win32', home, env, files), { desktop, converter, allFonts: data });
  assert.equal(discoverOffice('win32', home, { ...env, ProgramW6432: 'C:\\Program Files' }, files).desktop, native);
});

test('macOS finds system and per-user applications, resources and the user font cache', () => {
  const home = '/Users/Test User';
  const allFonts = home + '/Library/Application Support/asc.onlyoffice.ONLYOFFICE/data/fonts/AllFonts.js';
  for (const path of ['/Applications', home + '/Applications']) {
    const bundle = path + '/ONLYOFFICE.app/Contents';
    const desktop = bundle + '/MacOS/ONLYOFFICE';
    const converter = bundle + '/Resources/converter/x2t';
    const other = bundle + '/MacOS/converter/x2t';
    assert.deepEqual(discoverOffice('darwin', home, {}, installed(desktop, converter, other, allFonts)),
      { desktop, converter, allFonts });
    assert.equal(discoverOffice('darwin', home, {}, installed(other)).converter, other);
  }
});

test('Linux prefers the native package launcher and locates XDG or default font caches', () => {
  const desktop = '/usr/bin/onlyoffice-desktopeditors';
  const native = '/opt/onlyoffice/desktopeditors/DesktopEditors';
  const converter = '/opt/onlyoffice/desktopeditors/converter/x2t';
  const suffix = '/onlyoffice/desktopeditors/data/fonts/AllFonts.js';
  const fallback = '/home/demo/.local/share' + suffix;
  const allFonts = '/home/demo/Local Data' + suffix;
  const files = installed(desktop, native, converter, fallback, allFonts);
  assert.deepEqual(discoverOffice('linux', '/home/demo', { XDG_DATA_HOME: '/home/demo/Local Data' }, files),
    { desktop, converter, allFonts });
  assert.deepEqual(discoverOffice('linux', '/home/demo', { XDG_DATA_HOME: 'relative' }, files),
    { desktop, converter, allFonts: fallback });
  const shipped = '/opt/onlyoffice/desktopeditors/editors/sdkjs/common/AllFonts.js';
  assert.deepEqual(discoverOffice('linux', '/home/demo', {}, installed(native, converter, shipped)),
    { desktop: native, converter, allFonts: shipped });
});

test('Snap and Flatpak exported launchers do not imply a usable native converter', () => {
  for (const desktop of ['/snap/bin/onlyoffice-desktopeditors',
    '/var/lib/flatpak/exports/bin/org.onlyoffice.desktopeditors',
    '/home/demo/.local/share/flatpak/exports/bin/org.onlyoffice.desktopeditors']) {
    assert.deepEqual(discoverOffice('linux', '/home/demo', {}, installed(desktop)),
      { ...missing, desktop });
  }
});

test('explicit executable and font overrides take priority and a missing override fails closed', () => {
  const desktop = '/Editors/Custom Edition';
  const converter = '/Editors/Custom Edition Tools/converter/x2t';
  const allFonts = '/Editors/Fonts/AllFonts.js';
  const env = { CLIPPENDENCE_EDITOR: desktop, CLIPPENDENCE_X2T: converter, CLIPPENDENCE_ALL_FONTS: allFonts };
  const files = installed(desktop, converter, allFonts, '/usr/bin/onlyoffice-desktopeditors',
    '/opt/onlyoffice/desktopeditors/converter/x2t', '/home/demo/.local/share/onlyoffice/desktopeditors/data/fonts/AllFonts.js');
  assert.deepEqual(discoverOffice('linux', '/home/demo', env, files), { desktop, converter, allFonts });
  assert.deepEqual(discoverOffice('linux', '/home/demo',
    { CLIPPENDENCE_EDITOR: 'desktop', CLIPPENDENCE_X2T: '/missing/x2t', CLIPPENDENCE_ALL_FONTS: '/missing/AllFonts.js' },
    files), missing);
  assert.deepEqual(discoverOffice('win32', 'C:\\Test',
    { CLIPPENDENCE_EDITOR: '\\desktop.exe', CLIPPENDENCE_X2T: 'C:\\Temp\\x2t.cmd', CLIPPENDENCE_ALL_FONTS: 'AllFonts.js' },
    () => assert.fail('Rejected path reached the filesystem')), missing);
});

test('discovery requires regular files and checks executable permissions on POSIX', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'clippendence-discovery-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const file = join(dir, 'AllFonts.js');
  const binary = join(dir, 'x2t.exe');
  await writeFile(file, 'fixture');
  await writeFile(binary, 'fixture', { mode: 0o600 });
  const env = { CLIPPENDENCE_EDITOR: process.execPath, CLIPPENDENCE_X2T: dir, CLIPPENDENCE_ALL_FONTS: file };
  assert.deepEqual(discoverOffice(process.platform, dir, env),
    { ...missing, desktop: process.execPath, allFonts: file });
  if (process.platform !== 'win32') {
    assert.equal(discoverOffice(process.platform, dir, { ...env, CLIPPENDENCE_X2T: binary }).converter, undefined);
  }
});

test('Linux passes the x2t library directory only to the converter process', () => {
  const converter = '/opt/onlyoffice/desktopeditors/converter/x2t';
  const env = Object.freeze({ LANG: 'en_US', LD_LIBRARY_PATH: '/custom/lib' });
  assert.deepEqual(converterEnvironment(converter, 'linux', env),
    { LANG: 'en_US', LD_LIBRARY_PATH: '/opt/onlyoffice/desktopeditors/converter:/custom/lib' });
  assert.deepEqual(converterEnvironment(converter, 'linux', {}),
    { LD_LIBRARY_PATH: '/opt/onlyoffice/desktopeditors/converter' });
  assert.equal(converterEnvironment(converter, 'darwin', env), env);
  for (const other of ['/bin/custom', '/unsafe:path/converter/x2t', '/unsafe;path/converter/x2t', '/$ORIGIN/converter/x2t']) {
    assert.equal(converterEnvironment(other, 'linux', env), env);
  }
});
