// Probe through the installed stdio entry point, just like an MCP client. A
// separate, opt-in connection creates the practice book in the user's workspace.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const desktopKeys = [
  'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramW6432', 'ProgramFiles(x86)',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR',
  'DBUS_SESSION_BUS_ADDRESS', 'XAUTHORITY', 'TMPDIR', 'LANG', 'CLIPPENDENCE_EDITOR',
  'CLIPPENDENCE_FFMPEG', 'CLIPPENDENCE_X2T', 'CLIPPENDENCE_ALL_FONTS', 'CLIPPENDENCE_HOME', 'CLIPPENDENCE_WORKSPACE',
  'CLIPPENDENCE_DISCOVERY_PORT', 'CLIPPENDENCE_READ_ONLY'
];

function environment(overrides) {
  const env = { CLIPPENDENCE_SKIP_UPDATE: '1' };
  for (const key of desktopKeys) {
    const value = overrides[key] ?? process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

async function port() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return String(port);
}

async function session(launch, run) {
  const client = new Client({ name: 'clippendence-setup', version: '1' });
  const limits = { timeout: 15000 };
  try {
    const transport = new StdioClientTransport({ ...launch, stderr: 'ignore' });
    await client.connect(transport, limits);
    if (client.getServerVersion()?.name !== 'clippendence-day') {
      throw new Error('The configured command did not start Clippendence Day.');
    }
    const call = async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args }, undefined, limits);
      if (result.isError || result.content[0]?.type !== 'text') {
        throw new Error('Clippendence Day could not complete ' + name + '. Check the installed server and workspace permissions.');
      }
      return JSON.parse(result.content[0].text);
    };
    return await run(call);
  } finally {
    await client.close();
  }
}

const sheet = 'Practice';
const initial = 'Waiting';
const changed = 'Ready';
const filename = () => 'First edit ' + randomBytes(5).toString('hex') + '.xlsx';

// Verify the shipped form writer and saved checkbox without launching an
// editor or requiring the optional converter or FFmpeg.
export async function checkSampleForm(call) {
  const name = 'Check ' + randomBytes(5).toString('hex') + '.pdf';
  const checkbox = { type: 'checkbox', name: 'ready', label: 'Ready', value: true };
  const created = await call('create_file', {
    name, content: { form: { title: 'Installation check', fields: [checkbox] } }
  });
  const check = await call('verify_file', { name, includeContent: true });
  const field = check.content?.form?.fields?.[0];
  if (!created.saved || !check.verified || check.revision !== created.revision ||
      check.format !== 'pdf' || check.pages !== 1 || check.fields !== 1 ||
      field?.type !== checkbox.type || field.name !== checkbox.name || field.value !== true) {
    throw new Error('The fillable PDF check failed. Reinstall the server before creating forms.');
  }
}

async function exercise(call, workspace) {
  const { editorInstalled, converterInstalled, fontsLocated, forms, media } = await call('list_file_formats');
  const { directory, files } = await call('list_files');
  if (directory !== workspace || files.length || ![editorInstalled, converterInstalled, fontsLocated]
    .every(flag => typeof flag === 'boolean')) {
    throw new Error('Could not confirm an isolated workspace and a compatible server. Check the installation.');
  }
  const name = filename();
  const made = await call('create_file', { name, content: { sheets: [
    { name: sheet, rows: [['Check', 'Value'], ['Status', initial]] }
  ] } });
  const edit = await call('edit_file', { name, revision: made.revision,
    operations: [{ op: 'set_cells', sheet, address: 'B2', rows: [[changed]] }] });
  const book = await call('read_file', { name });
  const { snapshots } = await call('list_file_history', { name });
  if (book.revision !== edit.revision || book.content.sheets[0].rows[1][1] !== changed ||
      snapshots[0]?.snapshot !== made.revision) {
    throw new Error('The practice edit or recovery snapshot did not match. Reinstall the server.');
  }
  const restore = await call('restore_file', { name, revision: edit.revision, snapshot: snapshots[0].snapshot });
  const check = await call('verify_file', { name, includeContent: true });
  if (!check.verified || check.revision !== restore.revision || check.content.sheets[0].rows[1][1] !== initial) {
    throw new Error('The recovery check failed. Reinstall the server before editing any documents.');
  }
  // A rollback can leave a pre-0.10 server that reports neither feature.
  const formsVerified = forms?.interactive === true;
  if (formsVerified) await checkSampleForm(call);
  return { editorInstalled, converterInstalled, fontsLocated, formsVerified,
    encoderInstalled: media?.encoderInstalled ?? null };
}

export async function openPracticeFile(call) {
  const name = filename();
  const rows = [
    ['Clippendence Day', 'Your first live edit'],
    ['Connection status', initial],
    ['1   Enable the sidebar', 'Choose Plugins → Background plugins → Clippendence Day. Open the paperclip.'],
    ['2   Pair this computer', 'Ask your assistant for a Clippendence Day pairing code. Paste it in the sidebar and choose Pair and share. If already paired, choose Share this file.'],
    ['3   Try this prompt', 'In the shared workbook "' + name + '", set B2 on Practice to Ready. Keep the cell formatting.'],
    ['4   Check B2', 'Watch Waiting change to Ready. Choose Undo to reverse the edit.'],
    ['5   Finish', 'Choose Stop sharing in the sidebar. Closing the sidebar alone leaves sharing enabled.']
  ];
  const content = { sheets: [{
    name: sheet, rows, widths: [29, 76], wrap: true,
    rowStyles: rows.map((_, i) => ({
      row: i + 1, height: [36, 34, 44, 62, 46, 42, 46][i], bold: i < 2,
      fontSize: i ? 12 : 16, verticalAlign: 'center',
      color: i === 0 ? '#FFFFFF' : '#192D44', fill: i === 0 ? '#192D44' : i === 1 ? '#FCDE84' : i % 2 ? '#F1F5F9' : '#FFFFFF'
    }))
  }] };
  const book = await call('create_file', { name, content });
  const opened = await call('open_file', { name });
  if (!opened.launched) throw new Error('Open the practice file manually in ONLYOFFICE Desktop Editors.');
  return book.path;
}

export async function runDoctor({ command, args = [], demo = false, env = {} }) {
  const desktop = environment(env);
  const root = await mkdtemp(join(tmpdir(), 'clippendence-doctor-'));
  let report;
  try {
    const workspace = join(root, 'sample');
    const isolated = {
      ...desktop, CLIPPENDENCE_HOME: join(root, 'state'), CLIPPENDENCE_WORKSPACE: workspace,
      CLIPPENDENCE_DISCOVERY_PORT: await port(), CLIPPENDENCE_READ_ONLY: '0'
    };
    report = await session({ command, args, env: isolated }, call => exercise(call, workspace));
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
  if (demo === true && report.editorInstalled) {
    report.practiceFile = await session({ command, args, env: desktop }, openPracticeFile);
  }
  return report;
}
