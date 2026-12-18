// Isolated GUI check. A disposable runner installs the ZIP's plugin scripts in
// its user profile. Nothing in this file is shipped with the production plugin.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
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
  linux: join(home, '.local/share/onlyoffice/desktopeditors/data')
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

// This runs inside the test copy of the real panel. Pair only the first
// generated workbook. The second must connect without any UI interaction.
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
      if (!el('connected').hidden) {
        socket.send(clicked ? 'paired first workbook' : 'connected automatically');
        clearInterval(poll);
        return;
      }
      if (clicked || el('connect').disabled || el('editor').textContent !== 'Spreadsheet') return;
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
    assert.match(name, /^(?:[\w-]+\/)*[\w@-][\w@.-]*\.[a-z0-9]+$/);
    if (name.includes('/')) await mkdir(join(plugin,name,'..'),{recursive:true});
    let out = bytes;
    if (name === 'config.json') out = JSON.stringify(config);
    if (name.endsWith('.html')) out = strFromU8(bytes).replace('</body>','<script src="fixture.js"></script></body>');
    await writeFile(join(plugin,name),out,{flag:'wx'});
  }
  console.log('Installed the test copy from', zipName, config.version);
}

// A permutation of 1² through 50² distinguishes a numeric sort from a text sort.
const scores = Array.from({length:50}, (_,i) => (i * 17 % 50 + 1) ** 2);
const row = (score,i) => ['Game ' + score, 'Club ' + score, score, 'Fixed ' + i];

async function checkSort(id, before, after) {
  for (const [direction,address,hasHeader] of [['descending','A2:C51',false], ['ascending','A1:C51',true]]) {
    const sorted = await call('sort_range',{id, column:'C', direction, hasHeader, target:{sheet,address}});
    assert.equal(sorted.applied,true);
    const {values} = await call('read_range',{id,target:{sheet,address:'A1:D51'}});
    const ordered = [...scores].sort((a,b) => direction === 'ascending' ? a-b : b-a);
    assert.deepEqual(values, [[fixture,after,'Members','Marker'], ...ordered.map((n,i) => row(n,i).map(String))]);
    assert.deepEqual(await call('read_selection',{id}),before);
  }
  console.log('PASS  Numeric row sorts with linked labels, unchanged header, adjacent column and selection');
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
    const tab = {name:sheet,rows:[[fixture,initial]],widths:[25,25]};
    if (i === 0) {
      tab.rows[0].push('Members','Marker');
      tab.rows.push(...scores.map(row));
      tab.links = scores.map((score,j) => ({address:'B' + (j+2), url:'https://example.org/club/' + score}));
    }
    const sheets = [tab];
    if (i === 1) {
      tab.rows.push(['a'],['b']);
      sheets.push({name:'Upgrade Costs',rows:[['ID','Cost'],['a',3],['b',21],['a',5]]});
    }
    await call('create_file',{name,content:{sheets}});
    const result = await call('open_file',{name});
    assert.ok(result.launched);
    console.log('Launched workbook',i+1);
    let doc;
    for (let attempt = 0; attempt < 60; attempt++) {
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
    if (i === 0) await checkSort(id,before,after);
    if (i === 1) {
      const target = {sheet,address:'Q2:Q3'};
      const formula = "=SUMIFS('Upgrade Costs'!$B:$B,'Upgrade Costs'!$A:$A,$A2)";
      const totals = () => call('read_range',{id,target,includeFormulas:true});
      assert.equal((await call('write_formula',{id,target,formula})).applied,true);
      const filled = await totals();
      assert.deepEqual(filled.values,[['8'],['21']]);
      assert.match(filled.formulas[1][0],/\$A3/);
      await call('write_text',{id,target:{sheet:'Upgrade Costs',address:'B2'},text:'10'});
      assert.deepEqual((await totals()).values,[['15'],['21']]);
      assert.deepEqual(await selected(),before);
      console.log('PASS  Native formula fill and cross-sheet recalculation');
    }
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
  console.log('Found editor font cache', Boolean(officePaths().allFonts));
}
