import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = file => new vm.Script(readFileSync(new URL('../plugin/' + file, import.meta.url), 'utf8'));
const dispatchScript = source('dispatch.js');
const viewScript = source('panel-view.js');

function fixture(editor = {}) {
  const controls = {};
  const getElementById = id => controls[id] ??= {
    checked: false, hidden: false, classList: { toggle() {} },
    replaceChildren(...items) { this.items = items; }
  };
  const info = { isViewMode: false };
  const window = {
    Asc: { plugin: { info } }, clipEditor: editor,
    clipI18n: { t: (text, vars) => text.replace('{count}', vars?.count) }
  };
  const context = vm.createContext({window, document: { getElementById, createElement: () => ({}) }});
  dispatchScript.runInContext(context);
  viewScript.runInContext(context);
  return { control: getElementById, dispatch: window.clipDispatch, view: window.clipPanelView, info };
}

test('each edit uses the current connection, read-only setting and viewer state before writing', async () => {
  let permitted;
  const accept = async (_, __, check) => {
    permitted = check;
    return { applied:true };
  };
  const {dispatch, control, info} = fixture({sheetAction: accept, writeText: accept});
  for (const action of ['write_text', 'insert_columns', 'set_hyperlink']) {
    let online = true;
    const run = () => dispatch({action, text:'Private text'}, () => online);
    assert.equal((await run()).result.applied, true);
    assert.equal(permitted(), true);
    online = false;
    assert.equal(permitted(), false);
    online = true;
    control('readOnly').checked = true;
    assert.equal(permitted(), false);
    await assert.rejects(run(), /read-only/);
    control('readOnly').checked = false;
    info.isViewMode = true;
    assert.equal(permitted(), false);
    await assert.rejects(run(), /viewer mode/);
    info.isViewMode = false;
  }
  await assert.rejects(dispatch({action:'constructor'}, () => true), /Unsupported/);
});

test('withdrawn field and range grants suppress results from an in-flight editor call', async () => {
  for (const [action, checkbox, group] of [
    ['read_range','allowRanges','ranges'], ['list_form_fields','allowFields','fields']
  ]) {
    const pending = Promise.withResolvers();
    const getData = () => pending.promise;
    const {dispatch, control} = fixture({sheetAction:getData, listFields:getData});
    const run = () => dispatch({action}, () => true);
    await assert.rejects(run(), /Enable/);
    control(checkbox).checked = true;
    control(group).hidden = true;
    await assert.rejects(run(), /Enable/);
    control(group).hidden = false;
    const request = run();
    control(checkbox).checked = false;
    pending.resolve({values: ['Sensitive']});
    await assert.rejects(request, /sharing stopped/);
  }
});

test('the panel clears stale pairing hints independently of their translated text and caps history', () => {
  const {view, control} = fixture();
  view.diagnostics({ready:true, remembered:false, live:0});
  const report = control('diagnostics');
  assert.match(report.textContent, /Pair this computer/);
  report.textContent = 'Changement de langue';
  view.connections({clients:['Desktop'], mismatch:false});
  assert.equal(report.hidden, true);
  view.diagnostics({ready:true, remembered:true, failed:true, live:1});
  assert.match(report.textContent, /Sharing with 1 client/);
  view.connections({clients:['Desktop'], mismatch:true});
  assert.equal(report.hidden, false);
  assert.equal(control('mismatch').hidden, false);
  for (let n = 0; n < 31; n++) view.record('client ' + n, 'read_range', true);
  const items = control('events').items;
  assert.equal(items.length, 30);
  assert.match(items[0].textContent, /client 30/);
  assert.match(items.at(-1).textContent, /client 1 ·/);
  control('clearHistory').onclick();
  assert.deepEqual(control('events').items, []);
});
