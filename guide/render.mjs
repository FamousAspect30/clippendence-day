// Only static, trusted installation copy enters the template. The browser writes
// the local extraction path with textContent, never into HTML or a shell command.
const posix = {
  IS_WINDOWS: false,
  NODE_LOCATION: 'command -v node',
  STATE: '~/.clippendence-day',
  WORKSPACE: '~/Documents/Clippendence Day',
  COMMANDS: 'codex mcp add clippendence-day -- node "$PWD/clippendence-day.mjs"',
  JSON_HINT: 'Use an absolute path beginning with <code>/</code>. Most clients pass <code>~</code> literally.',
  COPY_KEYS: 'Ctrl+C'
};
const copy = {
  Windows: {
    IS_WINDOWS: true,
    SHELL: 'PowerShell',
    NODE_LOCATION: '(Get-Command node.exe).Source',
    STATE: '%LOCALAPPDATA%\\Clippendence Day\\state',
    WORKSPACE: '%USERPROFILE%\\Documents\\Clippendence Day',
    COMMANDS: '$server = (Resolve-Path -LiteralPath .\\clippendence-day.mjs).Path\ncodex mcp add clippendence-day -- node "$server"',
    JSON_HINT: 'Keep the double backslashes that JSON requires.',
    COPY_KEYS: 'Ctrl+C',
    EXAMPLE: 'C:\\Tools\\Clippendence Day\\clippendence-day.mjs',
    SETUP: 'Install <a href="https://helpcenter.onlyoffice.com/desktop/installation">ONLYOFFICE Desktop Editors for Windows</a> using the setup wizard.',
    EXTRACT: 'Right-click the ZIP and select <strong>Extract All</strong>.',
    DISCOVERY: 'Check for ONLYOFFICE Desktop Editors under Program Files or your local application data folder.'
  },
  macOS: {
    ...posix,
    SHELL: 'Terminal',
    COPY_KEYS: 'Command+C',
    EXAMPLE: '/Users/alex/Tools/Clippendence Day/clippendence-day.mjs',
    SETUP: 'Get the <a href="https://helpcenter.onlyoffice.com/desktop/installation/mac-os-version/desktop-install-macos">ONLYOFFICE disk image</a> for Apple silicon or Intel. Open the disk image, drag ONLYOFFICE into <strong>Applications</strong> and eject the image.',
    EXTRACT: 'Double-click the ZIP in Finder to expand it.',
    DISCOVERY: 'Launch ONLYOFFICE from Applications. If macOS asks about access to Documents, review the request for the app you are using.'
  },
  Linux: {
    ...posix,
    SHELL: 'a terminal',
    EXAMPLE: '/home/alex/Tools/Clippendence Day/clippendence-day.mjs',
    SETUP: 'Install <a href="https://helpcenter.onlyoffice.com/desktop/installation">ONLYOFFICE Desktop Editors</a> using a native package for your distribution, such as DEB or RPM.',
    EXTRACT: 'Extract the ZIP with your archive manager.',
    DISCOVERY: 'Check the native installation under <code>/opt/onlyoffice/desktopeditors</code>. Snap, Flatpak and AppImage installations may limit access to executables or files. Try the native package if discovery fails.'
  }
};

export const platforms = Object.keys(copy);

export function renderGuide(template, platform, version, icon) {
  if (!Object.hasOwn(copy, platform)) throw new Error('Unknown guide platform.');
  const fields = { ...copy[platform], OS: platform, VERSION: version, ICON: icon };
  fields.EXAMPLE = JSON.stringify(fields.EXAMPLE);
  return template.replace(/{{(\w+)}}/g, (_, field) => {
    if (!Object.hasOwn(fields, field)) throw new Error('Missing guide field ' + field);
    return String(fields[field]);
  });
}
