// Isolated GUI check. A disposable runner installs the ZIP's plugin scripts in
// its user profile. Nothing in this file is shipped with the production plugin.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { unzipSync, strFromU8 } from 'fflate';
import { WebSocketServer } from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { officePaths } from '../../authoring/formats.mjs';

const { RUNNER_TEMP, RUNNER_ENVIRONMENT, GITHUB_ACTIONS } = process.env;
if (!RUNNER_TEMP || RUNNER_ENVIRONMENT !== 'github-hosted' || GITHUB_ACTIONS !== 'true') {
  throw Error('The automated UI fixture is restricted to a fresh GitHub-hosted runner.');
}
const root = await mkdtemp(join(RUNNER_TEMP, 'desktop-'));
const home = homedir();
const data = {
  win32: join(process.env.LOCALAPPDATA || home, 'ONLYOFFICE/DesktopEditors/data'),
  darwin: join(home, 'Library/Application Support/asc.onlyoffice.ONLYOFFICE/data'),
  linux: join(home, '.local/share/onlyoffice/desktopeditors')
}[process.platform];
const pluginHome = join(data, 'sdkjs-plugins');
const zipName = 'Clippendence-Day-' + { win32:'Windows', darwin:'macOS', linux:'Linux' }[process.platform] + '.zip';
const zip = unzipSync(await readFile(join('dist', zipName)));
const entries = unzipSync(zip['Clippendence-Day.plugin']);
const config = JSON.parse(strFromU8(entries['config.json']));
assert.equal(config.variations[0].type, 'background');
const plugin = join(pluginHome, config.guid.slice(4));
await mkdir(pluginHome, {recursive:true});
await mkdir(plugin, {mode:0o700}); // Never overwrite an installed plugin.
const server = join(root, 'clippendence-day.mjs');
await writeFile(server, zip[basename(server)], { flag:'wx' });
const client = new Client({name:'desktop-ci',version:'1'});
const probe = new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:128});
await once(probe,'listening');
const fixture = randomBytes(6).toString('hex');
const sheet = 'Trial ' + fixture;
const names = [sheet + '.xlsx', 'Repeat ' + fixture + '.xlsx'];
probe.on('connection', socket => {
  socket.on('error', () => {});
  socket.on('message', bytes => {
    const value = String(bytes);
    if (/^[a-z -]{1,50}$/i.test(value)) console.log('Panel status', value);
  });
});

// This runs inside the test copy of the real panel. Use the normal controls
// only in the two generated spreadsheets. No credentials are printed or uploaded.
function controls(port, names, code) {
  const socket = new WebSocket('ws://127.0.0.1:' + port);
  const el = id => document.getElementById(id);
  socket.onopen = () => {
    if (!el('pair')) { socket.send('background loaded'); return; }
    socket.send('panel loaded');
    let clicked = false;
    const poll = setInterval(() => {
      if (el('status').classList.contains('error')) {
        socket.send('panel reported error');
        clearInterval(poll);
        return;
      }
      if (clicked) {
        if (!el('connected').hidden) {
          if (!el('allowRanges').checked) el('allowRanges').click();
          socket.send('connected and sharing ranges');
          clearInterval(poll);
        }
        return;
      }
      if (el('connect').disabled || el('editor').textContent !== 'Spreadsheet') return;
      const index = names.indexOf(el('label').value);
      if (index < 0) {
        socket.send('unexpected file label');
        clearInterval(poll);
        return;
      }
      if (index === 0 && !el('pair').hidden && el('remember').checked) {
        clicked = true;
        el('code').value = code;
        socket.send('pairing');
        el('connect').click();
      } else if (index === 1 && !el('share').hidden && !el('share').disabled) {
        clicked = true;
        socket.send('reusing pairing');
        el('share').click();
      }
    }, 250);
  };
}

async function call(name, args = {}) {
  const reply = await client.callTool({ name, arguments:args });
  if (reply.isError) throw Error(name + ' ' + reply.content[0].text);
  return JSON.parse(reply.content[0].text);
}

async function install() {
  const {code} = await call('get_pairing_code');
  // Auto-start only this ephemeral copy, in place of clicking Enable. The shipped
  // scripts are byte-identical. The two pages load an extra CI-only UI driver.
  config.variations[0].type = 'system';
  await writeFile(join(plugin,'fixture.js'), '(' + controls.toString() + ')(' +
    [probe.address().port,JSON.stringify(names),JSON.stringify(code)].join(',') + ');', { mode:0o600 });
  for (const [name, bytes] of Object.entries(entries)) {
    assert.match(name, /^[\w@-]+\.[a-z0-9]+$/);
    let out = bytes;
    if (name === 'config.json') out = JSON.stringify(config);
    if (name.endsWith('.html')) out = strFromU8(bytes).replace('</body>','<script src="fixture.js"></script></body>');
    await writeFile(join(plugin,name),out,{flag:'wx'});
  }
  console.log('Installed the test copy from', zipName, config.version);
}

async function run() {
  const env = { CLIPPENDENCE_HOME:join(root,'state'), CLIPPENDENCE_DISCOVERY_PORT:'43763' };
  for (const k of ['DISPLAY','XAUTHORITY','XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS','TMPDIR','LANG']) {
    if (process.env[k]) env[k] = process.env[k];
  }
  await client.connect(new StdioClientTransport({ command:process.execPath, args:[server], env }));
  assert.equal(client.getServerVersion().version, config.version);
  await install();
  for (const [i,name] of names.entries()) {
    const initial = 'Before ' + i, after = 'Updated ' + i;
    const created = await call('create_file',{name,content:{sheets:[{name:sheet,rows:[[fixture,initial]],widths:[25,25]}]}});
    if (process.platform === 'linux') {
      const child = spawn(officePaths().desktop, [created.path], {stdio:['ignore','inherit','inherit'],detached:true});
      child.on('exit', (code,signal)=>console.log('Desktop process exited',code,signal));
      child.unref();
    } else {
      const result = await call('open_file',{name});
      assert.ok(result.launched);
    }
    console.log('Launched workbook',i+1);
    let doc;
    for (let attempt = 0; attempt < 55; attempt++) {
      await delay(1000);
      const {documents} = await call('list_documents');
      doc = documents.find(d => d.label === name && d.editor === 'cell');
      if (doc) break;
    }
    assert.ok(doc, 'The real panel did not share the test workbook');
    await delay(1500);
    const {id} = doc;
    const selected = () => call('read_selection',{id});
    const read = () => call('read_range',{id,target:{sheet,address:'A1:B1'}});
    const before = await selected();
    assert.equal(before.sheet,sheet);
    assert.deepEqual((await read()).values, [[fixture,initial]]);
    const edit = await call('write_text',{id,target:{sheet,address:'B1'},text:after});
    assert.equal(edit.applied,true);
    assert.deepEqual((await read()).values, [[fixture,after]]);
    assert.deepEqual(await selected(), before);
    console.log('PASS  Live read, targeted B1 edit and unchanged selection',i+1);
  }
  const { devices } = await call('list_paired_devices');
  assert.equal(devices.length,1);
  assert.equal((await call('list_documents')).documents.length,2);
  await call('forget_device',{id:devices[0].id});
  assert.equal((await call('list_paired_devices')).devices.length,0);
  console.log('PASS  Remembered pairing across workbooks and revoked test device.');
}

try {
  await run();
} finally {
  for (const socket of probe.clients) socket.terminate();
  probe.close();
  await client.close();
  console.log('After launch',officePaths());
  console.log('Workbook folder', await readdir(join(root,'state/files')));
  for (const dir of [data,pluginHome,join(data,'data'),join(data,'data/sdkjs-plugins')]) {
    if (await stat(dir).catch(()=>null)) console.log(dir,(await readdir(dir)).slice(0,25));
  }
}
