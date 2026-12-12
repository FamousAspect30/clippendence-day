import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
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
  assert.equal(config.version, '0.2.0');
  assert.equal(background.type, 'background');
  assert.deepEqual(background.EditorsSupport.toSorted(), ['cell', 'pdf', 'slide', 'word']);
  assert.equal(background.isViewer, true);
  assert.equal(background.isDisplayedInViewer, true);
  for (const name of [...background.icons, 'panel.css', 'editor.js', 'panel.js', 'link.js']) {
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
  browser = browserProfile(), editorSubType, path = 'C:\\Documents\\' + editorType + '.test'
} = {}) {
  const controls = {};
  for (const [tag, id] of html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    controls[id] = element(tag);
  }
  const selection = { text: 'Initial', rows: 1, columns: 1, areas: 1 };
  const pasted = [];
  const range = {
    GetAreas: () => ({ GetCount: () => selection.areas }),
    GetRowsCount: () => selection.rows, GetColumnsCount: () => selection.columns,
    GetAddress: () => '$B$2', GetText: () => selection.text
  };
  const field = { GetClassType: () => 'text', GetValue: () => 'private' };
  const Api = {
    GetFullName: () => path,
    GetActiveSheet: () => ({ GetSelection: () => range, GetName: () => 'Data' }),
    GetDocument: () => editorType === 'pdf'
      ? { GetAllFields: () => [{ ...field, GetFullName: () => 'Name' }] }
      : { GetAllForms: () => [{ ...field, GetFormKey: () => 'Name' }] }
  };
  const plugin = {
    info: { editorType, editorSubType, isViewMode: editorType === 'pdf' || editorSubType === 'pdf' },
    executeMethod(name, args, done) {
      if (name === 'GetSelectedText') return done(selection.text);
      assert.equal(name, 'PasteText');
      pasted.push(args[0]);
      done(true);
    },
    callCommand(command, close, recalc, done) {
      // ONLYOFFICE executes serialized commands outside the sidebar's scope.
      done(vm.runInNewContext('(' + command.toString() + ')()', { Api }));
    }
  };
  const events = new Map();
  const timers = new Set();
  let id;
  let opened = false;
  const window = {
    Asc: { plugin }, document: { getElementById: id => controls[id], createElement: element },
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
    return { id, controls, selection, pasted };
  }
  return { controls, selection, pasted, connect, close, hasSocket: () => opened, get id() { return id; } };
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

test('a PDF reported as a document subtype pairs as a PDF in viewer mode', async t => {
  const panel = await openPanel(t, 'word', { editorSubType: 'pdf' });
  const { value } = await startServer(t);
  const { controls } = await panel.connect((await value('get_pairing_code')).code);
  assert.equal((await value('list_documents')).documents[0].editor, 'pdf');
  assert.equal(controls.paste.hidden, true);
});

test('packaged sidebar through MCP with simulated ONLYOFFICE hosts', { timeout: 15_000 }, async t => {
  const { call, value } = await startServer(t);
  for (const editor of ['word', 'cell', 'slide', 'pdf']) {
    await t.test(editor, async t => {
      const { code } = await value('get_pairing_code');
      const { id, controls, selection, pasted } = await pairPanel(t, editor, code);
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
        assert.ok((await call('list_form_fields', { id })).isError);
        controls.allowFields.checked = true;
        assert.deepEqual(await value('list_form_fields', { id }), {
          fields: [{ name: 'Name', type: 'text' }], total: 1
        });
        controls.allowFields.checked = false;
        assert.ok((await call('list_form_fields', { id })).isError);
      } else {
        assert.equal(controls.fields.hidden, true);
      }

      assert.deepEqual(await value('propose_text', { id, text: 'Draft' }), {
        staged: true, applied: false
      });
      assert.ok((await call('propose_text', { id, text: 'Override' })).isError);
      assert.deepEqual(pasted, []);
      assert.equal(controls.draft.value, 'Draft');
      assert.equal(controls.paste.hidden, editor === 'pdf');
      await controls.paste.onclick();
      assert.deepEqual(pasted, editor === 'pdf' ? [] : ['Draft']);
    });
  }
});

test('manual sharing lets a sheet feed a slide suggestion with one pairing and no automatic edits', async t => {
  const server = await startServer(t);
  const { value } = server;
  const browser = browserProfile();
  const sheet = await openPanel(t, 'cell', { browser, path: 'C:\\Work\\Budget.xlsx' });
  assert.equal(sheet.controls.label.value, 'Budget.xlsx');
  assert.equal(sheet.controls.remember.checked, true);
  const { code } = await value('get_pairing_code');
  await sheet.connect(code);
  assert.equal(sheet.controls.mode.value, 'manual');
  assert.ok(!JSON.stringify([...browser.values]).includes(code));
  const { devices: [device] } = await value('list_paired_devices');
  const key = await browser.savedKey(device.id);
  assert.equal(key.extractable, false);
  await assert.rejects(webcrypto.subtle.exportKey('raw', key), /not extractable/i);
  const slide = await openPanel(t, 'slide', { browser, path: '/Work/Briefing.pptx' });
  assert.equal(slide.controls.pair.hidden, true);
  assert.equal(slide.controls.connected.hidden, true);
  assert.deepEqual(await documentNames(server), ['Budget.xlsx']);
  await share(slide);
  assert.deepEqual(await documentNames(server), ['Briefing.pptx', 'Budget.xlsx']);
  assert.equal((await value('list_paired_devices')).devices.length, 1);
  sheet.selection.text = '$12,000';
  const data = await value('read_selection', { id: sheet.id });
  assert.deepEqual(data, { sheet: 'Data', address: '$B$2', values: '$12,000' });
  await value('propose_text', { id: slide.id, text: 'Budget: ' + data.values });
  assert.equal(sheet.controls.suggestion.hidden, true);
  assert.equal(slide.controls.draft.value, 'Budget: $12,000');
  slide.controls.dismiss.onclick();
  assert.equal(slide.controls.suggestion.hidden, true);
  assert.equal(slide.controls.draft.value, '');
  assert.deepEqual(slide.pasted, []);
  assert.deepEqual(sheet.pasted, []);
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
  assert.deepEqual(await documentNames(second), []);
  await share(next);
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
  await first.connect((await server.value('get_pairing_code')).code);
  const second = await openPanel(t, 'cell', { browser, path: 'C:\\Work\\Data.xlsx' });
  const { controls } = first;
  await change(controls.mode, 'automatic');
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

  controls.allowFields.checked = true;
  await server.value('propose_text', { id: first.id, text: 'Pending' });
  await controls.pause.onclick();
  await waitFor(async () => !(await documentNames(server)).length, 'Pause did not disconnect all panels');
  assert.equal(controls.allowFields.checked, false);
  assert.equal(controls.draft.value, '');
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

test('automatic mode waits for explicit sharing when ONLYOFFICE cannot identify the file', async t => {
  const server = await startServer(t);
  const browser = browserProfile();
  const sheet = await openPanel(t, 'cell', { browser });
  await sheet.connect((await server.value('get_pairing_code')).code);
  await change(sheet.controls.mode, 'automatic');
  const unnamed = await openPanel(t, 'word', { browser, path: '' });
  assert.equal(unnamed.controls.connected.hidden, true);
  assert.equal(unnamed.controls.exclude.disabled, true);
  unnamed.controls.label.value = 'Untitled draft';
  await unnamed.controls.refresh.onclick();
  assert.deepEqual(await documentNames(server), ['cell.test']);
  await share(unnamed);
  assert.deepEqual(await documentNames(server), ['Untitled draft', 'cell.test']);
});

test('a remembered automatic profile waits for a choice between multiple new sessions', async t => {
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
  const other = await openPanel(t, 'slide', { browser });
  assert.equal(other.controls.mode.value, 'automatic');
  assert.equal(other.controls.sessions.value, '');
  assert.equal(other.controls.share.disabled, true);
  assert.deepEqual(await documentNames(one), []);
  assert.deepEqual(await documentNames(two), []);
  await two.client.close();
  await other.controls.refresh.onclick();
  assert.equal(other.controls.sessions.value, '');
  assert.equal(other.controls.share.disabled, true);
  assert.deepEqual(await documentNames(one), []);
  await change(other.controls.sessions, (await one.value('get_session_info')).id);
  assert.deepEqual(await documentNames(one), ['slide.test']);
});

test('closing the selected session does not silently share with the remaining session', async t => {
  const profile = await testProfile();
  // Keep the directory listener alive so a failed refresh cannot masquerade as a privacy check.
  const other = await startServer(t, [], profile);
  const selected = await startServer(t, [], profile);
  const selectedId = (await selected.value('get_session_info')).id;
  const otherId = (await other.value('get_session_info')).id;
  const panel = await openPanel(t, 'cell');
  await panel.connect((await selected.value('get_pairing_code')).code);
  const { controls } = panel;
  await change(controls.mode, 'automatic');
  assert.equal(controls.sessions.value, selectedId);
  assert.ok(controls.sessions.options.some(option => option.value === otherId));
  assert.deepEqual(await documentNames(selected), ['cell.test']);
  await selected.client.close();
  await waitFor(() => controls.connected.hidden, 'The original connection stayed open');
  await controls.refresh.onclick();
  assert.ok(controls.sessions.options.some(option => option.value === otherId));
  assert.equal(controls.sessions.value, '');
  assert.equal(controls.share.disabled, true);
  assert.deepEqual(await documentNames(other), []);
  await change(controls.sessions, otherId);
  assert.deepEqual(await documentNames(other), ['cell.test']);
});

test('switching the Codex session routes a file only to the selected server', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const second = await startServer(t, [], profile);
  const { id } = await second.value('get_session_info');
  const panel = await openPanel(t, 'word');
  const { controls } = panel;
  await panel.connect((await first.value('get_pairing_code')).code);
  const oldDocument = panel.id;
  await controls.refresh.onclick();
  assert.ok(controls.sessions.options.some(option => option.value === id));
  assert.deepEqual(await documentNames(second), []);
  await change(controls.sessions, id);
  if (controls.connected.hidden) await share(panel);
  await waitFor(async () => !(await documentNames(first)).length, 'Original session retained access');
  assert.deepEqual(await documentNames(second), ['word.test']);
  assert.notEqual(panel.id, oldDocument);
  assert.equal((await first.call('read_selection', { id: oldDocument })).isError, true);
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
  const server = await startServer(t);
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
    assert.equal((await server.value('read_selection', { id: panel.id })).values, 'Initial');
    panel.close();
  }
});
