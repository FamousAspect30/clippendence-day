import pkg from '../package.json' with {type:'json'};
import assert from 'node:assert/strict';
import { randomUUID, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import vm from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import { strFromU8, unzipSync } from 'fflate';
import WebSocket from 'ws';
import { startServer, testProfile } from './support.mjs';
import '../build-plugin.mjs';

const archive = unzipSync(readFileSync(new URL('../dist/Clippendence-Day.plugin', import.meta.url)));
const config = JSON.parse(strFromU8(archive['config.json']));
const [background] = config.variations;
const html = strFromU8(archive['index.html']);
function loadScripts(page) {
  assert.match(page, /src="\.\.\/v1\/plugins\.js"/);
  return [...page.matchAll(/<script src="([^"]+)"/g)]
    .map(match => match[1])
    .filter(file => file !== '../v1/plugins.js')
    .map(file => new vm.Script(strFromU8(archive[file]), { filename: file }));
}
const scripts = loadScripts(html);

test('the packaged background plugin opens a single sidebar for each supported editor', () => {
  assert.equal(config.version, pkg.version);
  assert.equal(config.offered, 'FamousAspect, LLC');
  assert.match(background.description, /FamousAspect, LLC/);
  assert.match(html, /FamousAspect, LLC/);
  assert.doesNotMatch(html, /\bCodex\b|\bid="sessions"|choose a session/i);
  assert.doesNotMatch(html, /allowRanges|allowFields|Share any range|Share form field names/i);
  assert.doesNotMatch(html, /<textarea\b|\bid="(?:suggestion|draft|paste|dismiss)"|Paste at current selection/i);
  assert.equal(background.type, 'background');
  assert.deepEqual(background.EditorsSupport.toSorted(), ['cell', 'pdf', 'slide', 'word']);
  assert.equal(background.isViewer, true);
  assert.equal(background.isDisplayedInViewer, true);
  for (const name of ['resources/light/icon.png', 'resources/dark/icon@2x.png', 'panel.css', 'editor.js', 'panel.js', 'link.js', 'i18n.js', 'privacy.html', 'CHANGELOG.md']) {
    assert.ok(archive[name]?.length, 'Missing ' + name);
  }
  const panels = [];
  const plugin = {};
  class PluginWindow {
    show(options) { panels.push(options); }
  }
  const context = vm.createContext({ window: { Asc: { plugin } } });
  for (const script of loadScripts(strFromU8(archive[background.url]))) script.runInContext(context);
  context.window.Asc.PluginWindow = PluginWindow;
  plugin.init();
  plugin.init();
  assert.equal(panels.length, 1);
  assert.equal(panels[0].url, 'index.html');
  assert.equal(panels[0].type, 'panelRight');
  assert.deepEqual([...panels[0].EditorsSupport], background.EditorsSupport);
});

// Same-origin panels share IndexedDB and receive storage events from the other windows.
function browserProfile() {
  const indexedDB = new IDBFactory();
  const values = new Map();
  const windows = new Set();
  function attach(window) {
    windows.add(window);
    function update(key, newValue) {
      const oldValue = values.get(key) ?? null;
      if (oldValue === newValue) return;
      if (newValue === null) values.delete(key);
      else values.set(key, newValue);
      for (const peer of windows) {
        if (peer === window) continue;
        setImmediate(() => {
          if (windows.has(peer)) peer.dispatch('storage', { key, oldValue, newValue, storageArea: peer.localStorage });
        });
      }
    }
    window.indexedDB = indexedDB;
    window.localStorage = {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => update(key, String(value)),
      removeItem: key => update(key, null)
    };
    return () => windows.delete(window);
  }
  async function savedKey(id) {
    const result = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await result(indexedDB.open('clippendence-day-v2'));
    try {
      return await result(db.transaction('devices').objectStore('devices').get(id));
    } finally {
      db.close();
    }
  }
  return { attach, values, savedKey };
}

function element(tag = '') {
  return {
    hidden: tag.includes(' hidden'), checked: tag.includes(' checked'), disabled: tag.includes(' disabled'),
    value: tag.match(/\bvalue="([^"]*)"/)?.[1] ?? '', textContent: '', options: [],
    classList: { toggle() {} },
    replaceChildren(...options) {
      this.options = options;
      this.value = options[0]?.value ?? '';
    },
    append(...items) { this.options.push(...items); }
  };
}

async function waitFor(check, message, timeout = 4000) {
  const deadline = Date.now() + timeout;
  while (!await check()) {
    if (Date.now() > deadline) assert.fail(message);
    await delay(20);
  }
}

async function openPanel(t, editorType, {
  browser = browserProfile(), editorSubType, isViewMode = false, path = 'C:\\Documents\\' + editorType + '.test'
} = {}) {
  const controls = {};
  for (const [tag, id] of html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    controls[id] = element(tag);
  }
  const selection = { text: 'Initial', rows: 1, columns: 1, areas: 1 };
  const edits = [];
  const range = {
    GetAreas: () => ({ GetCount: () => selection.areas }),
    GetRowsCount: () => selection.rows, GetColumnsCount: () => selection.columns,
    GetAddress: () => '$B$2', GetText: () => selection.text
  };
  const sheet = {
    GetName: () => 'Data',
    GetSelection: () => range,
    GetRange(address) {
      const key = address.replaceAll('$', '');
      assert.ok(['B2', 'C3:D4'].includes(key), 'Unexpected write address ' + address);
      const size = key === 'B2' ? 1 : 2;
      return {
        GetAddress: () => address,
        GetText: () => key === 'B2' ? selection.text : [['A', 'B'], ['C', 'D']],
        GetRowsCount: () => size, GetColumnsCount: () => size,
        GetNumberFormat: () => 'General',
        SetValue(value) {
          const data = structuredClone(value);
          if (key === 'B2') selection.text = Array.isArray(data) ? data[0][0] : data;
          edits.push({ address: key, value: key === 'B2' ? selection.text : data });
          return true;
        }
      };
    }
  };
  const field = { GetClassType: () => 'text', GetValue: () => 'private' };
  const Api = {
    GetFullName: () => path,
    GetActiveSheet: () => sheet,
    GetSheet: name => name === sheet.GetName() ? sheet : null,
    GetDocument: () => editorType === 'pdf'
      ? { GetAllFields: () => [{ ...field, GetFullName: () => 'Name' }] }
      : { GetAllForms: () => [{ ...field, GetFormKey: () => 'Name' }] }
  };
  const plugin = {
    info: { editorType, editorSubType, isViewMode },
    executeMethod(name, args, done) {
      if (name === 'GetSelectionType') return done(selection.text ? 'text' : 'none');
      if (name === 'GetSelectedText') return done(selection.text);
      assert.ok(['ReplaceTextSmart', 'PasteText'].includes(name), 'Unexpected method ' + name);
      edits.push({ name, args: structuredClone(args) });
      done(true);
    },
    callCommand(command, close, recalc, done) {
      // ONLYOFFICE executes serialized commands outside the sidebar's scope.
      const result = vm.runInNewContext('(' + command.toString() + ')()', {
        Api, Asc: { scope: structuredClone(window.Asc.scope) }
      });
      if (selection.holdCommand) selection.finish = () => done(result);
      else done(result);
    }
  };
  const events = new Map();
  const timers = new Set();
  let id;
  let opened = false;
  const window = {
    Asc: { plugin, scope: {} }, document: { getElementById: id => controls[id], createElement: element },
    crypto: webcrypto, TextEncoder, setTimeout, clearTimeout, clearInterval,
    setInterval(...args) {
      const timer = setInterval(...args);
      timers.add(timer);
      return timer;
    },
    addEventListener(name, callback) {
      if (!events.has(name)) events.set(name, new Set());
      events.get(name).add(callback);
    },
    dispatch(name, event) {
      for (const callback of events.get(name) ?? []) callback(event);
    },
    WebSocket: class extends WebSocket {
      constructor(url) {
        super(url);
        opened = true;
        this.on('message', data => {
          const response = JSON.parse(data);
          if (response.type === 'paired') id = response.id;
        });
      }
    }
  };
  window.window = window;
  const detach = browser?.attach(window);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    detach?.();
    window.dispatch('pagehide', {});
    for (const timer of timers) clearInterval(timer);
  }
  t.after(close);
  const context = vm.createContext(window);
  for (const script of scripts) script.runInContext(context);
  await plugin.init();
  async function connect(code) {
    controls.code.value = code;
    await controls.pair.onsubmit({ preventDefault() {} });
    assert.equal(controls.connected.hidden, false, controls.status.textContent);
    assert.ok(id);
    return { id, controls, selection, edits };
  }
  return { controls, selection, edits, connect, close, hasSocket: () => opened, get id() { return id; } };
}

async function pairPanel(t, editorType, code) {
  return (await openPanel(t, editorType)).connect(code);
}

async function change(control, value) {
  if (typeof value === 'boolean') control.checked = value;
  else control.value = value;
  await control.onchange();
}

async function share(panel) {
  const { controls } = panel;
  assert.equal(controls.share.hidden, false);
  assert.equal(controls.share.disabled, false, controls.status.textContent);
  await controls.share.onclick();
  assert.equal(controls.connected.hidden, false, controls.status.textContent);
  assert.ok(panel.id);
}

async function documentNames(server) {
  return (await server.value('list_documents')).documents.map(doc => doc.label).sort();
}

test('offline preview displays a range, refuses oversized selections and clears before pairing', async t => {
  const panel = await openPanel(t, 'cell');
  const { controls, selection } = panel;
  selection.text = [['Name', 'Total'], ['Travel', '100']];
  selection.columns = selection.rows = 2;
  await controls.preview.onclick();
  assert.equal(controls.where.textContent, 'Data · $B$2');
  assert.equal(controls.sample.textContent, 'Name\tTotal\nTravel\t100');
  assert.equal(controls.snapshot.hidden, false);
  selection.rows = 501;
  await controls.preview.onclick();
  assert.equal(controls.snapshot.hidden, true);
  assert.match(controls.status.textContent, /1,000/);
  selection.rows = 2;
  await controls.preview.onclick();
  assert.equal(panel.hasSocket(), false);
  const { value } = await startServer(t);
  await panel.connect((await value('get_pairing_code')).code);
  assert.equal(controls.snapshot.hidden, true);
  assert.equal(controls.sample.textContent, '');
});

test('any range is readable on connection and disconnect cancels an outstanding read', async t => {
  const { value, call } = await startServer(t);
  const { id, controls, selection } = await pairPanel(t, 'cell', (await value('get_pairing_code')).code);
  const target = { sheet: 'Data', address: 'C3:D4' };
  const read = () => call('read_range', { id, target });
  assert.match(controls.access.textContent, /any range, including hidden cells/);
  assert.deepEqual(await value('read_range', { id, target }), { ...target, values: [['A', 'B'], ['C', 'D']] });
  selection.holdCommand = true;
  const pending = read();
  await waitFor(() => selection.finish, 'No range read was issued');
  controls.disconnect.onclick();
  selection.finish();
  assert.ok((await pending).isError);
  assert.ok((await read()).isError);
});

test('a PDF reported as a document subtype stays read-only in viewer mode', async t => {
  const panel = await openPanel(t, 'word', { editorSubType: 'pdf', isViewMode: true });
  const { value, call } = await startServer(t);
  const { controls, id, edits } = await panel.connect((await value('get_pairing_code')).code);
  assert.equal((await value('list_documents')).documents[0].editor, 'pdf');
  assert.match(controls.access.textContent, /read-only/);
  assert.equal((await value('list_form_fields', { id })).total, 1);
  assert.equal((await value('read_selection', { id })).text, 'Initial');
  const blocked = await call('write_text', { id, text: 'Blocked' });
  assert.ok(blocked.isError);
  assert.match(blocked.content[0].text, /read-only/);
  assert.deepEqual(edits, []);
});

test('packaged sidebar through MCP with simulated ONLYOFFICE hosts', { timeout: 15_000 }, async t => {
  const { call, value } = await startServer(t);
  for (const editor of ['word', 'cell', 'slide', 'pdf']) {
    await t.test(editor, async t => {
      const { code } = await value('get_pairing_code');
      const { id, controls, selection, edits } = await pairPanel(t, editor, code);
      const read = () => value('read_selection', { id });
      const key = editor === 'cell' ? 'values' : 'text';
      assert.equal((await read())[key], 'Initial');
      selection.text = 'Updated';
      assert.equal((await read())[key], 'Updated');
      selection.text = 'x'.repeat(32_001);
      if (editor === 'cell') {
        assert.ok((await call('read_selection', { id })).isError);
        selection.text = 'Updated';
        selection.rows = 1_048_576;
        const response = await call('read_selection', { id });
        assert.ok(response.isError);
        assert.match(response.content[0].text, /1,000/);
        selection.rows = 1000;
        assert.equal((await read()).values, 'Updated');
        selection.areas = 2;
        assert.ok((await call('read_selection', { id })).isError);
      } else {
        const clipped = await read();
        assert.equal(clipped.text.length, 32_000);
        assert.equal(clipped.truncated, true);
        selection.text = '';
        assert.ok((await call('read_selection', { id })).isError);
      }

      if (editor === 'word' || editor === 'pdf') {
        assert.match(controls.access.textContent, /form field names and types/);
        assert.deepEqual(await value('list_form_fields', { id }), {
          fields: [{ name: 'Name', type: 'text' }], total: 1
        });
      } else {
        assert.ok((await call('list_form_fields', { id })).isError);
      }

      assert.match(controls.access.textContent, /immediately/);
      assert.match(controls.access.textContent, /existing formatting/);
      selection.text = 'Selected';
      selection.rows = selection.areas = 1;
      const written = await value('write_text', { id, text: 'Replacement' });
      assert.equal(written.applied, true);
      if (editor === 'cell') {
        assert.deepEqual(written, { applied: true, sheet: 'Data', address: 'B2', rows: 1, columns: 1 });
        assert.deepEqual(edits, [{ address: 'B2', value: 'Replacement' }]);
        assert.equal((await read()).values, 'Replacement');
        const target = { sheet: 'Data', address: 'C3:D4' };
        const grid = await value('write_text', { id, text: 'A\tB\nC\tD', target });
        assert.deepEqual(grid, { applied: true, ...target, rows: 2, columns: 2 });
        assert.deepEqual(edits[1], { address: 'C3:D4', value: [['A', 'B'], ['C', 'D']] });
        assert.deepEqual(await read(), { sheet: 'Data', address: '$B$2', values: 'Replacement' });
      } else if (editor === 'pdf') {
        assert.deepEqual(edits, [{ name: 'PasteText', args: ['Replacement'] }]);
      } else {
        assert.deepEqual(edits, [{ name: 'ReplaceTextSmart', args: [['Replacement'], '\t', '\n'] }]);
        selection.text = '';
        assert.equal((await value('write_text', { id, text: 'At caret' })).applied, true);
        assert.deepEqual(edits[1], { name: 'PasteText', args: ['At caret'] });
      }
    });
  }
});

test('one pairing lets an agent read a shared sheet and immediately update a shared slide', async t => {
  const server = await startServer(t);
  const { value } = server;
  const browser = browserProfile();
  const sheet = await openPanel(t, 'cell', { browser, path: 'C:\\Work\\Budget.xlsx' });
  assert.equal(sheet.controls.label.value, 'Budget.xlsx');
  assert.equal(sheet.controls.remember.checked, true);
  const { code } = await value('get_pairing_code');
  await sheet.connect(code);
  assert.equal(sheet.controls.mode.value, 'automatic');
  assert.ok(!JSON.stringify([...browser.values]).includes(code));
  const { devices: [device] } = await value('list_paired_devices');
  const key = await browser.savedKey(device.id);
  assert.equal(key.extractable, false);
  await assert.rejects(webcrypto.subtle.exportKey('raw', key), /not extractable/i);
  const slide = await openPanel(t, 'slide', { browser, path: '/Work/Briefing.pptx' });
  assert.equal(slide.controls.pair.hidden, true);
  assert.equal(slide.controls.connected.hidden, false);
  assert.deepEqual(await documentNames(server), ['Briefing.pptx', 'Budget.xlsx']);
  assert.equal((await value('list_paired_devices')).devices.length, 1);
  sheet.selection.text = '$12,000';
  const data = await value('read_selection', { id: sheet.id });
  assert.deepEqual(data, { sheet: 'Data', address: '$B$2', values: '$12,000' });
  const result = await value('write_text', { id: slide.id, text: 'Budget: ' + data.values });
  assert.equal(result.applied, true);
  assert.deepEqual(slide.edits, [{ name: 'ReplaceTextSmart', args: [['Budget: $12,000'], '\t', '\n'] }]);
  assert.deepEqual(sheet.edits, []);
});

test('a saved pairing works in another editor after restarting both ONLYOFFICE and the server', async t => {
  const browser = browserProfile();
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const original = await openPanel(t, 'cell', { browser });
  await original.connect((await first.value('get_pairing_code')).code);
  original.close();
  await first.client.close();

  const second = await startServer(t, [], profile);
  const next = await openPanel(t, 'word', { browser, path: 'C:\\Work\\Memo.docx' });
  assert.equal(next.controls.pair.hidden, true);
  assert.deepEqual(await documentNames(second), ['Memo.docx']);
  assert.deepEqual(await second.value('read_selection', { id: next.id }), { text: 'Initial', truncated: false });
  await next.controls.disconnect.onclick();
  await waitFor(async () => !(await documentNames(second)).length, 'Stop sharing left the document connected');
  assert.equal(next.controls.pair.hidden, true);
});

test('an open file reconnects to a restarted server without a click or new code', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const panel = await openPanel(t, 'cell');
  await panel.connect((await first.value('get_pairing_code')).code);
  const oldId = panel.id;
  await first.client.close();
  await waitFor(() => panel.controls.connected.hidden, 'Sidebar never disconnected');
  const second = await startServer(t, [], profile);
  await waitFor(() => !panel.controls.connected.hidden, 'Sidebar never reconnected', 10000);
  assert.notEqual(panel.id, oldId);
  assert.deepEqual(await documentNames(second), ['cell.test']);
  assert.equal((await second.value('read_selection', { id: panel.id })).values, 'Initial');
});

test('automatic mode respects exclusions, pause, private mode and stop sharing across panels', async t => {
  const browser = browserProfile();
  const server = await startServer(t);
  const first = await openPanel(t, 'word', { browser, path: 'C:\\Work\\Memo.docx' });
  const second = await openPanel(t, 'cell', { browser, path: 'C:\\Work\\Data.xlsx' });
  await first.connect((await server.value('get_pairing_code')).code);
  const { controls } = first;
  await waitFor(() => !second.controls.connected.hidden, 'Automatic mode did not share an open spreadsheet');
  const third = await openPanel(t, 'pdf', { browser, path: 'C:\\Work\\Form.pdf' });
  await waitFor(() => !third.controls.connected.hidden, 'Automatic mode did not share a new PDF');
  assert.deepEqual(await documentNames(server), ['Data.xlsx', 'Form.pdf', 'Memo.docx']);
  await change(second.controls.exclude, true);
  await waitFor(async () => (await documentNames(server)).length === 2, 'Excluding a file did not disconnect it');
  second.close();
  const reopened = await openPanel(t, 'cell', { browser, path: 'C:\\Work\\Data.xlsx' });
  assert.equal(reopened.controls.exclude.checked, true);
  assert.ok(!JSON.stringify([...browser.values]).toLowerCase().includes('data.xlsx'));
  assert.equal(reopened.controls.connected.hidden, true);
  assert.deepEqual(await documentNames(server), ['Form.pdf', 'Memo.docx']);

  const id = first.id;
  assert.equal((await server.value('list_form_fields', { id })).total, 1);
  await controls.pause.onclick();
  await waitFor(async () => !(await documentNames(server)).length, 'Pause did not disconnect all panels');
  assert.ok((await server.call('list_form_fields', { id })).isError);
  assert.ok((await server.call('write_text', { id, text: 'Blocked' })).isError);
  assert.deepEqual(first.edits, []);
  await controls.pause.onclick();
  await waitFor(async () => (await documentNames(server)).length === 2, 'Resume missed a document');
  assert.deepEqual(await documentNames(server), ['Form.pdf', 'Memo.docx']);
  await third.controls.disconnect.onclick();
  await third.controls.refresh.onclick();
  await waitFor(async () => (await documentNames(server)).length === 1, 'Stopped file was shared again');
  assert.deepEqual(await documentNames(server), ['Memo.docx']);
  await change(controls.mode, 'private');
  await waitFor(async () => !(await documentNames(server)).length, 'Private mode left documents connected');
  const other = await openPanel(t, 'slide', { browser });
  assert.equal(other.controls.mode.value, 'private');
  assert.equal(other.controls.connected.hidden, true);
  assert.deepEqual(await documentNames(server), []);
});

test('untitled documents get unique labels and automatically reconnect unless stopped', async t => {
  const server = await startServer(t);
  const browser = browserProfile();
  const sheet = await openPanel(t, 'cell', { browser });
  await sheet.connect((await server.value('get_pairing_code')).code);
  const unnamed = await openPanel(t, 'word', { browser, path: '' });
  const other = await openPanel(t, 'word', { browser, path: '' });
  const label = unnamed.controls.label.value;
  assert.match(label, /^Untitled Document [0-9a-f]{8}$/);
  assert.notEqual(label, other.controls.label.value);
  assert.equal(unnamed.controls.connected.hidden, false);
  assert.equal(unnamed.controls.exclude.disabled, true);
  await expectFiles([server], [label, other.controls.label.value, 'cell.test']);
  assert.ok((await server.value('write_text', { id: unnamed.id, text: 'Draft' })).applied);
  assert.equal(other.edits.length, 0);
  unnamed.controls.disconnect.onclick();
  await unnamed.controls.refresh.onclick();
  await expectFiles([server], [other.controls.label.value, 'cell.test']);
});

// Each stdio client gets its own document IDs, even for the same open file.
async function expectFiles(servers, labels, timeout = 4000) {
  const expected = [...labels].sort();
  await waitFor(async () => {
    const lists = await Promise.all(servers.map(documentNames));
    return lists.every(list => list.length === expected.length &&
      list.every((label, i) => label === expected[i]));
  }, 'Expected all clients to see ' + JSON.stringify(expected), timeout);
}

test('two clients can edit a shared sheet in turn but an overlapping edit is rejected', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile, 'desktop-assistant');
  const second = await startServer(t, [], profile, 'cli-harness');
  const isolated = await startServer(t);
  const panel = await openPanel(t, 'cell');
  await panel.connect((await first.value('get_pairing_code')).code);
  await expectFiles([first, second], ['cell.test']);
  assert.equal(panel.controls.indicator.textContent, 'Sharing with 2 clients');
  assert.deepEqual(await documentNames(isolated), []);
  assert.deepEqual(await first.value('list_paired_devices'), await second.value('list_paired_devices'));
  assert.equal((await first.value('list_paired_devices')).devices.length, 1);
  const [{ documents: [a] }, { documents: [b] }] = await Promise.all(
    [first, second].map(server => server.value('list_documents'))
  );
  assert.notEqual(a.id, b.id);
  assert.ok((await second.call('read_selection', { id: a.id })).isError);
  panel.selection.text = 'First selection';
  assert.equal((await first.value('read_selection', { id: a.id })).values, 'First selection');
  panel.selection.text = 'Second selection';
  assert.equal((await second.value('read_selection', { id: b.id })).values, 'Second selection');
  panel.selection.holdCommand = true;
  const writing = first.value('write_text', { id: a.id, text: 'First' });
  await waitFor(() => panel.selection.finish, 'No editor command was issued');
  const busy = await second.call('write_text', { id: b.id, text: 'Overlap' });
  panel.selection.holdCommand = false;
  panel.selection.finish();
  assert.equal((await writing).applied, true);
  assert.ok(busy.isError);
  assert.match(busy.content[0].text, /busy/);
  assert.equal((await second.value('read_selection', { id: b.id })).values, 'First');
  assert.equal((await second.value('write_text', { id: b.id, text: 'Second' })).applied, true);
  assert.equal((await first.value('read_selection', { id: a.id })).values, 'Second');
  assert.deepEqual(panel.edits, [{ address: 'B2', value: 'First' }, { address: 'B2', value: 'Second' }]);
});

test('a client started after sharing joins without a click and survives the first client exiting', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const panel = await openPanel(t, 'word');
  await panel.connect((await first.value('get_pairing_code')).code);
  const second = await startServer(t, [], profile);
  await expectFiles([first, second], ['word.test'], 10000);
  const { documents: [{ id }] } = await second.value('list_documents');
  await first.client.close();
  assert.equal((await second.value('read_selection', { id })).text, 'Initial');
  assert.equal(panel.controls.connected.hidden, false);
  await waitFor(() => panel.controls.indicator.textContent === 'Sharing with 1 client',
    'Did not remove the closed client from the indicator');
  const third = await startServer(t, [], profile);
  await expectFiles([second, third], ['word.test'], 10000);
  assert.equal((await second.value('read_selection', { id })).text, 'Initial');
  await panel.controls.disconnect.onclick();
  await expectFiles([second, third], []);
});

test('stop sharing while all clients are offline cancels any future reconnection', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const panel = await openPanel(t, 'cell');
  await panel.connect((await first.value('get_pairing_code')).code);
  await first.client.close();
  await waitFor(() => panel.controls.connected.hidden, 'Client still connected');
  assert.equal(panel.controls.disconnect.hidden, false);
  panel.controls.disconnect.onclick();
  const second = await startServer(t, [], profile);
  await panel.controls.refresh.onclick();
  assert.deepEqual(await documentNames(second), []);
  await share(panel);
  await expectFiles([second], ['cell.test']);
});

test('saved automatic sharing reconnects to multiple new clients after a full restart', async t => {
  const profile = await testProfile();
  const browser = browserProfile();
  const first = await startServer(t, [], profile);
  const sheet = await openPanel(t, 'cell', { browser });
  await sheet.connect((await first.value('get_pairing_code')).code);
  await change(sheet.controls.mode, 'automatic');
  sheet.close();
  await first.client.close();

  const one = await startServer(t, [], profile);
  const two = await startServer(t, [], profile);
  const slide = await openPanel(t, 'slide', { browser });
  assert.equal(slide.controls.mode.value, 'automatic');
  assert.equal(slide.controls.pair.hidden, true);
  await expectFiles([one, two], ['slide.test'], 10000);
});

test('file controls apply to all clients and revocation from either client ends sharing', async t => {
  const profile = await testProfile();
  const browser = browserProfile();
  const first = await startServer(t, [], profile);
  const second = await startServer(t, [], profile);
  const clients = [first, second];
  const sheet = await openPanel(t, 'cell', { browser });
  await sheet.connect((await first.value('get_pairing_code')).code);
  const word = await openPanel(t, 'word', { browser });
  await expectFiles(clients, ['cell.test', 'word.test']);
  const pdf = await openPanel(t, 'pdf', { browser });
  await expectFiles(clients, ['cell.test', 'pdf.test', 'word.test']);
  await change(pdf.controls.exclude, true);
  await expectFiles(clients, ['cell.test', 'word.test']);
  await word.controls.disconnect.onclick();
  await expectFiles(clients, ['cell.test']);
  await sheet.controls.pause.onclick();
  await expectFiles(clients, []);
  await sheet.controls.pause.onclick();
  await expectFiles(clients, ['cell.test']);
  await change(sheet.controls.mode, 'private');
  await expectFiles(clients, []);
  await change(sheet.controls.mode, 'automatic');
  await expectFiles(clients, ['cell.test']);
  const { devices: [device] } = await first.value('list_paired_devices');
  await second.value('forget_device', { id: device.id });
  await expectFiles(clients, []);
  await waitFor(async () => !sheet.controls.pair.hidden && !await browser.savedKey(device.id),
    'Revoked device remained paired');
});

test('an existing direct-edit profile upgrades to automatic with pause and explicit opt-outs intact', async t => {
  const server = await startServer(t);
  const browser = browserProfile();
  const first = await openPanel(t, 'cell', { browser });
  await first.connect((await server.value('get_pairing_code')).code);
  first.close();
  await expectFiles([server], []);
  const key = 'clippendence-day.profile.v2';
  const { device } = JSON.parse(browser.values.get(key));
  const old = { device, mode: 'manual', directEdits: true, paused: true };
  browser.values.set(key, JSON.stringify(old));
  const upgraded = await openPanel(t, 'cell', { browser });
  assert.equal(upgraded.controls.mode.value, 'automatic');
  assert.equal(upgraded.controls.indicator.textContent, 'Paused');
  await expectFiles([server], []);
  await upgraded.controls.pause.onclick();
  await expectFiles([server], ['cell.test']);
  const target = { sheet: 'Data', address: 'C3:D4' };
  const cells = await server.value('read_range', { id: upgraded.id, target });
  assert.deepEqual(cells.values, [['A', 'B'], ['C', 'D']]);
  await change(upgraded.controls.mode, 'manual');
  await expectFiles([server], []);
  upgraded.close();
  const reopened = await openPanel(t, 'cell', { browser });
  assert.equal(reopened.controls.mode.value, 'manual');
  await expectFiles([server], []);
  await share(reopened);
  await expectFiles([server], ['cell.test']);
  reopened.close();
  await expectFiles([server], []);
  browser.values.set(key, JSON.stringify({ ...old, paused: false, mode: 'private' }));
  const privatePanel = await openPanel(t, 'cell', { browser });
  assert.equal(privatePanel.controls.mode.value, 'private');
  await expectFiles([server], []);
});

test('legacy session preferences retain trust without expanding automatic access on upgrade', async t => {
  const profile = await testProfile();
  const browser = browserProfile();
  const first = await startServer(t, [], profile);
  const sheet = await openPanel(t, 'cell', { browser });
  await sheet.connect((await first.value('get_pairing_code')).code);
  sheet.close();
  await expectFiles([first], []);
  const key = 'clippendence-day.profile.v2';
  const { device } = JSON.parse(browser.values.get(key));
  const target = randomUUID();
  const group = randomUUID();
  const second = await startServer(t, [], profile);
  for (const mode of ['private', 'automatic']) {
    browser.values.set(key, JSON.stringify({ device, mode, paused: false, target, group, choose: true }));
    const upgraded = await openPanel(t, 'cell', { browser });
    assert.equal(upgraded.controls.mode.value, mode === 'private' ? 'private' : 'manual');
    assert.equal(upgraded.controls.pair.hidden, true);
    await upgraded.controls.refresh.onclick();
    await expectFiles([first, second], []);
    if (mode === 'automatic') {
      await share(upgraded);
      await expectFiles([first, second], ['cell.test']);
      assert.equal((await first.value('list_paired_devices')).devices.length, 1);
    }
    upgraded.close();
  }
});

test('v0.3 automatic sharing stays manual until the user chooses automatic direct edits', async t => {
  const browser = browserProfile();
  const server = await startServer(t);
  const sheet = await openPanel(t, 'cell', { browser });
  await sheet.connect((await server.value('get_pairing_code')).code);
  sheet.close();
  await expectFiles([server], []);
  const key = 'clippendence-day.profile.v2';
  const { device } = JSON.parse(browser.values.get(key));
  browser.values.set(key, JSON.stringify({ device, mode: 'automatic', paused: true }));
  const upgraded = await openPanel(t, 'word', { browser });
  assert.equal(upgraded.controls.mode.value, 'manual');
  assert.equal(upgraded.controls.indicator.textContent, 'Paused');
  assert.equal(upgraded.controls.pair.hidden, true);
  await upgraded.controls.pause.onclick();
  await upgraded.controls.refresh.onclick();
  await expectFiles([server], []);
  assert.equal(upgraded.controls.mode.value, 'manual');
  await change(upgraded.controls.mode, 'automatic');
  assert.deepEqual(JSON.parse(browser.values.get(key)), { device, mode: 'automatic', paused: false, directEdits: true });
  await expectFiles([server], ['word.test']);
  const slide = await openPanel(t, 'slide', { browser });
  assert.equal(slide.controls.mode.value, 'automatic');
  await expectFiles([server], ['slide.test', 'word.test']);
});

test('device management revokes another profile and forgets the local profile', async t => {
  const server = await startServer(t);
  const browser = browserProfile();
  const first = await openPanel(t, 'word', { browser });
  const second = await openPanel(t, 'slide');
  const { controls } = first;
  controls.deviceName.value = 'Home';
  second.controls.deviceName.value = 'Work';
  await first.connect((await server.value('get_pairing_code')).code);
  await second.connect((await server.value('get_pairing_code')).code);
  await controls.refresh.onclick();
  const { devices } = await server.value('list_paired_devices');
  const target = devices.find(device => device.name === 'Work');
  const local = devices.find(device => device.name === 'Home');
  assert.ok(target);
  assert.ok(local);
  assert.ok(controls.devices.options.some(option => option.value === target.id));
  await change(controls.devices, local.id);
  assert.equal(controls.revoke.disabled, true);
  await change(controls.devices, target.id);
  assert.equal(controls.revoke.disabled, false);
  await controls.revoke.onclick();
  await waitFor(() => second.controls.connected.hidden, 'Remote device kept sharing');
  assert.deepEqual(await documentNames(server), ['word.test']);
  await controls.forget.onclick();
  assert.deepEqual(await server.value('list_paired_devices'), { devices: [] });
  assert.deepEqual(await documentNames(server), []);
  assert.equal(await browser.savedKey(local.id), undefined);
  const fresh = await openPanel(t, 'word', { browser });
  assert.equal(fresh.controls.pair.hidden, false);
});

test('one-file pairing works with unavailable storage and when remembering is turned off', async t => {
  const profile = await testProfile();
  const server = await startServer(t, [], profile);
  const other = await startServer(t, [], profile);
  for (const browser of [null, browserProfile()]) {
    const panel = await openPanel(t, 'cell', { browser });
    const { controls } = panel;
    if (browser) await change(controls.remember, false);
    else {
      assert.equal(controls.remember.disabled, true);
      assert.equal(controls.storageNotice.hidden, false);
    }
    await panel.connect((await server.value('get_pairing_code')).code);
    assert.deepEqual(await server.value('list_paired_devices'), { devices: [] });
    assert.deepEqual(await documentNames(other), []);
    assert.equal((await server.value('read_selection', { id: panel.id })).values, 'Initial');
    panel.close();
  }
});

test('read-only sharing and the activity list work without persisting contents', async t => {
  const {value,call}=await startServer(t);
  const {id,controls,edits}=await pairPanel(t,'word',(await value('get_pairing_code')).code);
  assert.match(controls.clients.textContent,/clippendence-test/);
  await controls.diagnose.onclick();
  assert.match(controls.diagnostics.textContent,/Local clients found/);
  assert.equal(controls.mismatch.hidden,true);
  await change(controls.readOnly,true);
  assert.equal((await call('write_text',{id,text:'Do not record this'})).isError,true);
  assert.equal(edits.length,0);
  assert.equal((await value('read_selection',{id})).text,'Initial');
  await change(controls.readOnly,false);
  await value('write_text',{id,text:'Only the document sees this'});
  assert.equal(edits.length,1);
  assert.equal(controls.events.options.length,3);
  const log=JSON.stringify(controls.events.options);
  assert.match(log,/Unconfirmed/);
  assert.doesNotMatch(log,/Initial|record this|document sees/);
  controls.clearHistory.onclick();
  assert.equal(controls.events.options.length,0);
  const server=await value('get_activity');
  assert.deepEqual(server.activity.map(x=>x.status),['completed','unconfirmed']);
  assert.doesNotMatch(JSON.stringify(server),/Initial|record this|document sees/);
});
