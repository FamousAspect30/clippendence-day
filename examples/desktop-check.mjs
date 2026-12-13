// Test the distributed stdio bundle in a private workspace. Only --live can
// open ONLYOFFICE or issue a pairing code. See test/desktop-check.md.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { unzipSync, strFromU8 } from 'fflate';

const { values: flags } = parseArgs({
  options: { live: { type: 'boolean' }, 'require-converter': { type: 'boolean' } }
});
const server = fileURLToPath(new URL('../dist/clippendence-day.mjs', import.meta.url));
const plugin = fileURLToPath(new URL('../dist/Clippendence-Day.plugin', import.meta.url));
const id = randomBytes(6).toString('hex');
const book = 'Check ' + id + '.xlsx';
const doc = 'Note ' + id + '.docx';
const sheet = 'Check ' + id;
const marker = 'Sample ' + id;

async function environment(root) {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  // The SDK already passes basic OS variables. Forward only the additional
  // paths and desktop session values needed to locate and start ONLYOFFICE.
  const keys = ['ProgramW6432', 'ProgramFiles(x86)', 'CLIPPENDENCE_X2T', 'CLIPPENDENCE_ALL_FONTS', 'CLIPPENDENCE_EDITOR',
    'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'TMPDIR', 'LANG'];
  if (flags.live) keys.push('DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS', 'XAUTHORITY');
  return {
    ...Object.fromEntries(keys.filter(k => process.env[k]).map(k => [k, process.env[k]])),
    CLIPPENDENCE_HOME: join(root, 'state'),
    CLIPPENDENCE_WORKSPACE: join(root, 'Test files'),
    CLIPPENDENCE_DISCOVERY_PORT: String(port)
  };
}

async function fixtures(call, env) {
  const inventory = await call('list_files');
  assert.equal(inventory.directory, env.CLIPPENDENCE_WORKSPACE);
  assert.deepEqual(inventory.files, []);
  assert.deepEqual((await call('list_paired_devices')).devices, []);
  const { converterInstalled, editorInstalled, fontsLocated } = await call('list_file_formats');
  console.log('Detected', { editorInstalled, converterInstalled, fontsLocated });

  const initial = await call('create_file', { name: book, content: { sheets: [{
    name: sheet, rows: [[marker]], widths: [34, 20], rowStyles: [{ row: 1, bold: true }]
  }] } });
  const update = await call('edit_file', { name: book, revision: initial.revision,
    operations: [{ op: 'set_cells', sheet, address: 'B1', rows: [['Pending']] }] });
  assert.notEqual(update.revision, initial.revision);
  const check = await call('verify_file', { name: book, includeContent: true });
  assert.equal(check.verified, true);
  assert.equal(check.revision, update.revision);
  assert.deepEqual(check.content.sheets[0].rows, [[marker, 'Pending']]);
  const note = await call('create_file', { name: doc, content: { paragraphs: [marker] } });
  const source = await call('verify_file', { name: doc, includeContent: true });
  assert.equal(source.verified, true);
  assert.deepEqual(source.content.paragraphs, [marker]);
  console.log('PASS  Created and verified DOCX and XLSX, including a revision-checked edit.');

  if (!converterInstalled) {
    if (flags.live || flags['require-converter']) throw Error('Missing ONLYOFFICE x2t. Check CLIPPENDENCE_X2T.');
    console.log('SKIP  PDF export and preview. No ONLYOFFICE converter detected.');
    return;
  }
  const pdf = await call('export_file', { name: doc, as: 'Proof.pdf', revision: note.revision });
  const report = await call('verify_file', { name: pdf.name });
  assert.equal(report.verified, true);
  assert.equal(report.pages, 1);
  const preview = await call('preview_file', { name: pdf.name, savedPdf: true, summary: true });
  assert.ok(preview.width > 0 && preview.height > 0 && preview.bytes > 100);
  assert.match(preview.sha256, /^[a-f0-9]{64}$/);
  console.log('PASS  Exported DOCX to PDF, checked one page and rendered the saved PDF.');
  if (flags.live && !editorInstalled) throw Error('Missing ONLYOFFICE Desktop Editors. Check CLIPPENDENCE_EDITOR.');
}

async function waitFor(test, message) {
  const deadline = Date.now() + 12000;
  do {
    const result = await test();
    if (result) return result;
    await delay(300);
  } while (Date.now() < deadline);
  throw Error(message);
}

async function interactive(call, version, ask, beforeOpen) {
  const shared = async () => (await call('list_documents')).documents;
  const devices = async () => (await call('list_paired_devices')).devices;
  const find = (editor, label, count) => waitFor(async () => {
    const list = await shared();
    if (list.length === count) return list.find(d => d.editor === editor && d.label === label);
  }, 'Expected the shared test file named ' + label + '. Check its label and sharing mode.');

  console.log('Use a disposable OS account with a fresh, unpaired ONLYOFFICE profile.');
  console.log('This test remembers a temporary pairing and edits only the generated workbook.');
  console.log('Stop if you already use Clippendence Day in this profile.');
  await ask('Confirm this is a fresh profile', 'FRESH');
  beforeOpen();
  assert.equal((await call('open_file', { name: book })).launched, true);
  console.log('In the test workbook choose Plugins → Plugin Manager → Install plugin manually.');
  console.log('Open', plugin);
  console.log('Enable Clippendence Day', version, 'under Plugins → Background plugins.');
  console.log('Reopen the workbook if needed. Open the sidebar and check that it requests a pairing code.');
  await ask('Confirm the fresh sidebar is ready', 'READY');

  console.log('Name for this file must be', book);
  console.log('One-time code valid for five minutes', (await call('get_pairing_code')).code);
  console.log('Check Remember this computer and click Pair and share. Keep Manual mode.');
  console.log('Enable Share any range for this sample only. Select A1 and leave it selected.');
  await ask('Run the targeted edit of B1', 'EDIT');
  const file = await find('cell', book, 1);
  const remembered = await devices();
  assert.equal(remembered.length, 1, 'The test pairing was not remembered.');
  const selection = async () => {
    const current = await call('read_selection', { id: file.id });
    assert.ok(current.sheet === sheet && current.address.replaceAll('$', '') === 'A1',
      'Select A1 on the generated worksheet.');
  };
  const verifyRow = async expected => {
    const row = await call('read_range', { id: file.id, target: { sheet, address: 'A1:B1' } });
    assert.ok(row.sheet === sheet && row.values?.[0]?.[0] === marker && row.values[0][1] === expected,
      'The cells do not match this run. Check the generated workbook.');
  };
  await selection();
  await verifyRow('Pending');
  const result = await call('write_text', { id: file.id, target: { sheet, address: 'B1' }, text: 'Confirmed' });
  assert.equal(result.applied, true);
  await verifyRow('Confirmed');
  await selection();
  console.log('PASS  Remembered pairing, changed B1, read back both cells and kept A1 selected.');
  await ask('Confirm B1 still appears in bold and leave the workbook open', 'BOLD');

  assert.equal((await call('open_file', { name: doc })).launched, true);
  console.log('In the new document open the sidebar. Name for this file must be', doc);
  console.log('Click Share this file without another code. Highlight the complete line', marker);
  await ask('Read the highlighted line', 'READ');
  const second = await find('word', doc, 2);
  assert.ok((await shared()).some(d => d.id === file.id), 'The original workbook disconnected.');
  assert.deepEqual(await devices(), remembered);
  const selected = await call('read_selection', { id: second.id });
  assert.ok(selected.text.trim() === marker, 'The highlighted text does not match this run.');
  console.log('PASS  Read the second file with the same pairing while the workbook was still shared.');

  console.log('Open Manage devices → Forget this computer in the test sidebar.');
  await ask('Check that the test pairing was revoked', 'FORGOT');
  await waitFor(async () => !(await devices()).length && !(await shared()).length,
    'The temporary pairing or document connection is still active.');
  console.log('PASS  Revoked the pairing and disconnected both files.');
  console.log('Close both test files without saving. You can remove the plugin in Plugin Manager → Installed.');
  await ask('Confirm both files are closed and the test folder can be removed', 'CLOSED');
}

async function main() {
  if (flags.live && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw Error('--live requires an interactive terminal and a disposable ONLYOFFICE profile.');
  }
  await access(server);
  const files = unzipSync(await readFile(plugin));
  const config = JSON.parse(strFromU8(files['config.json']));
  for (const entry of ['background.html', 'background.js', 'index.html', 'panel.js', 'editor.js', 'link.js']) {
    assert.ok(files[entry]?.length, 'Missing plugin entry ' + entry);
  }
  const root = await mkdtemp(join(resolve(tmpdir()), 'clippendence-check-'));
  let cleanup = true;
  const client = new Client({ name: 'desktop-check', version: '1' });
  try {
    const env = await environment(root);
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], env }));
    assert.equal(client.getServerVersion().version, config.version, 'Rebuild the plugin and server together.');
    console.log('Clippendence Day', config.version, process.platform, process.arch, process.version);
    const call = async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const text = result.content[0].text;
      if (result.isError) throw Error(name + ' failed. ' + text);
      return JSON.parse(text);
    };
    await fixtures(call, env);
    if (!flags.live) {
      console.log('SKIP  No GUI pairing or live edits in noninteractive mode.');
      return;
    }
    const input = createInterface({ input: process.stdin, output: process.stdout });
    const controller = new AbortController();
    input.on('SIGINT', () => controller.abort());
    input.on('close', () => controller.abort());
    const ask = async (message, expected) => {
      const value = await input.question(message + ' [' + expected + '] ', { signal: controller.signal });
      if (value.trim() !== expected) throw Error('Test cancelled.');
    };
    try {
      await interactive(call, config.version, ask, () => { cleanup = false; });
      cleanup = true;
    } finally {
      input.close();
    }
  } finally {
    try { await client.close(); }
    finally {
      if (cleanup) await rm(root, { recursive: true, force: true, maxRetries: 3 });
      else {
        console.error('Test stopped. Forget the temporary pairing, close the samples and inspect', root);
        await rm(join(root, 'state'), { recursive: true, force: true, maxRetries: 3 });
      }
    }
  }
}

main().catch(error => {
  console.error('FAIL ', error.message);
  process.exitCode = 1;
});
