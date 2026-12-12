import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { strFromU8, unzipSync } from 'fflate';
import WebSocket from 'ws';
import { startServer } from './support.mjs';
import '../build-plugin.mjs';

const archive = unzipSync(readFileSync(new URL('../dist/Clippendence-Day.plugin', import.meta.url)));
const [panel] = JSON.parse(strFromU8(archive['config.json'])).variations;
const html = strFromU8(archive[panel.url]);
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)]
  .map(match => match[1])
  .filter(file => file !== '../v1/plugins.js')
  .map(file => new vm.Script(strFromU8(archive[file]), { filename: file }));

test('built plugin registers all four hosts and includes its sidebar assets', () => {
  assert.deepEqual(panel.EditorsSupport.toSorted(), ['cell', 'pdf', 'slide', 'word']);
  assert.equal(panel.isViewer, true);
  assert.equal(panel.isDisplayedInViewer, true);
  assert.match(html, /src="\.\.\/v1\/plugins\.js"/);
  for (const name of [...panel.icons, 'panel.css', 'editor.js', 'panel.js']) {
    assert.ok(archive[name]?.length, 'Missing ' + name);
  }
});

function openPanel(t, editorType, editorSubType) {
  const controls = {};
  for (const [tag, id] of html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    controls[id] = { hidden: tag.includes(' hidden'), checked: false, classList: { toggle() {} } };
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
  let socket;
  const context = vm.createContext({
    window: { Asc: { plugin } }, document: { getElementById: id => controls[id] },
    setTimeout, clearTimeout,
    WebSocket: class extends WebSocket {
      constructor(url) {
        super(url);
        socket = this;
      }
    }
  });
  for (const script of scripts) script.runInContext(context);
  plugin.init();
  t.after(() => controls.disconnect.onclick());
  async function connect(code) {
    controls.label.value = editorType;
    controls.code.value = code;
    controls.pair.onsubmit({ preventDefault() {} });
    const [data] = await once(socket, 'message');
    assert.equal(controls.connected.hidden, false);
    return { id: JSON.parse(data).id, controls, selection, pasted };
  }
  return { controls, selection, connect, hasSocket: () => Boolean(socket) };
}

function pairPanel(t, editorType, code) {
  return openPanel(t, editorType).connect(code);
}

test('offline preview displays a range, refuses oversized selections and clears before pairing', async t => {
  const panel = openPanel(t, 'cell');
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
  const panel = openPanel(t, 'word', 'pdf');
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

test('a sheet selection can feed a slide suggestion without editing either file', async t => {
  const { value } = await startServer(t);
  const sheet = await pairPanel(t, 'cell', (await value('get_pairing_code')).code);
  const slide = await pairPanel(t, 'slide', (await value('get_pairing_code')).code);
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
