import { accessSync, constants, statSync } from 'node:fs';
import { posix, win32 } from 'node:path';

function usable(file, executable) {
  try {
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
    accessSync(file, executable ? constants.X_OK : constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

// Only probe fixed locations or explicit host configuration. Never search PATH,
// scan the current directory or pass a file name through a command shell.
export function discoverOffice(platform, home, env, probe = usable) {
  const windows = platform === 'win32';
  const { join, dirname, isAbsolute } = windows ? win32 : posix;
  const editors = [], converters = [], fonts = [];
  if (windows) {
    const local = env.LOCALAPPDATA || join(home, 'AppData/Local');
    const bases = [env.ProgramW6432, env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)'],
      join(local, 'Programs'), local].filter(Boolean);
    for (const base of new Set(bases)) {
      const root = join(base, 'ONLYOFFICE/DesktopEditors');
      editors.push(join(root, 'DesktopEditors.exe'));
      converters.push(join(root, 'converter/x2t.exe'));
    }
    fonts.push(join(local, 'ONLYOFFICE/DesktopEditors/data/fonts/AllFonts.js'));
  } else if (platform === 'darwin') {
    for (const base of ['/Applications', join(home, 'Applications')]) {
      const bundle = join(base, 'ONLYOFFICE.app/Contents');
      editors.push(join(bundle, 'MacOS/ONLYOFFICE'));
      converters.push(join(bundle, 'Resources/converter/x2t'), join(bundle, 'MacOS/converter/x2t'));
    }
    fonts.push(join(home, 'Library/Application Support/asc.onlyoffice.ONLYOFFICE/data/fonts/AllFonts.js'));
  } else if (platform === 'linux') {
    const root = '/opt/onlyoffice/desktopeditors';
    const data = env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME)
      ? env.XDG_DATA_HOME : join(home, '.local/share');
    // The packaged launcher sets the editor's library path. Use exported launchers
    // for Snap and Flatpak, never their internal, sandbox-dependent binaries.
    editors.push('/usr/bin/onlyoffice-desktopeditors', '/usr/bin/desktopeditors', join(root, 'DesktopEditors'),
      '/snap/bin/onlyoffice-desktopeditors', '/var/lib/snapd/snap/bin/onlyoffice-desktopeditors',
      '/var/lib/flatpak/exports/bin/org.onlyoffice.desktopeditors',
      join(data, 'flatpak/exports/bin/org.onlyoffice.desktopeditors'));
    converters.push(join(root, 'converter/x2t'));
    fonts.push(join(data, 'onlyoffice/desktopeditors/data/fonts/AllFonts.js'));
  }

  function select(override, candidates, executable = true) {
    // A configured path that no longer exists must not silently select a different installation.
    return (override ? [override] : candidates).find(file => isAbsolute(file) &&
      (!windows || (/^(?:[a-z]:[\\/]|\\\\)/i.test(file) && (!executable || /\.exe$/i.test(file)))) &&
      probe(file, executable));
  }
  const desktop = select(env.CLIPPENDENCE_EDITOR, editors);
  const converter = select(env.CLIPPENDENCE_X2T, converters);
  if (converter) fonts.push(join(dirname(converter), '../editors/sdkjs/common/AllFonts.js'));
  const allFonts = select(env.CLIPPENDENCE_ALL_FONTS, fonts, false);
  return { desktop, converter, allFonts };
}

// Desktop Editors bundles Linux shared libraries beside x2t. Match its loader
// setup for this process only. Never interpret a host path as a list of paths.
export function converterEnvironment(converter, platform = process.platform, env = process.env) {
  if (platform !== 'linux' || !converter.endsWith('/converter/x2t')) return env;
  const dir = posix.dirname(converter);
  if (!posix.isAbsolute(dir) || /[:;$]/.test(dir)) return env;
  return { ...env, LD_LIBRARY_PATH: env.LD_LIBRARY_PATH ? dir + ':' + env.LD_LIBRARY_PATH : dir };
}

// Never look up a command in a document directory or take a path from an MCP
// request. An invalid override deliberately disables automatic discovery.
export function discoverEncoder(platform = process.platform, env = process.env, probe = usable) {
  const windows = platform === 'win32';
  const paths = windows ? win32 : posix;
  const candidates = windows
    ? [win32.join(env.ProgramFiles || 'C:\\Program Files', 'FFmpeg/bin/ffmpeg.exe'),
      'C:\\ffmpeg\\bin\\ffmpeg.exe']
    : ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'];
  const override = env.CLIPPENDENCE_FFMPEG;
  return (override ? [override] : candidates).find(file =>
    paths.isAbsolute(file) && (!windows || (/^[a-z]:[\\/]/i.test(file) && /\.exe$/i.test(file))) &&
    probe(file, true));
}
