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
  const {dispatch, control, info} = fixture({sheetAction: accept, writeText: accept, writeFormula: accept});
  for (const action of ['write_text', 'write_formula', 'insert_columns', 'sort_range', 'set_hyperlink']) {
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

test('sort dispatch forwards the range, confirms the write and keeps targets out of activity', async () => {
  const target = {sheet:'Private', address:'A2:C51', column:'C', direction:'descending', hasHeader:false};
  const {dispatch, view, control} = fixture({
    sheetAction(action, args, permitted) {
      assert.equal(action, 'sort_range');
      assert.deepEqual(args, target);
      assert.ok(permitted());
      return {applied:true};
    }
  });
  const request = {action:'sort_range', target};
  const reply = await dispatch(request, () => true);
  assert.equal(reply.message, 'Sorted the range.');
  assert.equal(reply.result.applied, true);
  view.describeAccess('cell', false);
  assert.match(control('access').textContent, /sort ranges/);
  view.describeAccess('cell', true);
  assert.doesNotMatch(control('access').textContent, /sort ranges/);
  view.record('Client', request.action, true);
  assert.match(control('events').items[0].textContent, /Client · Sort range · Completed$/);
  assert.doesNotMatch(control('events').items[0].textContent, /Private|A2:C51/);
  const blocked = fixture({sheetAction: () => ({applied:false})});
  await assert.rejects(blocked.dispatch(request, () => true), /Check the sheet/);
});

test('shared editors allow range and form reads in read-only mode without extra switches', async () => {
  const target = {sheet:'Data', address:'B2:D2'};
  const result = {...target, values:[['A','B','C']]};
  const fields = {fields:[{name:'First',type:'text'}],total:1};
  const {dispatch, info, control} = fixture({
    sheetAction(action, args, connected) {
      assert.equal(action, 'read_range');
      assert.deepEqual(args, target);
      assert.ok(connected());
      return result;
    },
    listFields: () => fields
  });
  const read = () => dispatch({action:'read_range', target}, () => true);
  const list = () => dispatch({action:'list_form_fields'}, () => true);
  info.isViewMode = true;
  control('readOnly').checked = true;
  info.editorType = 'cell';
  assert.deepEqual((await read()).result, result);
  await assert.rejects(list(), /Form listing/);
  for (const type of ['word','pdf']) {
    info.editorType = type;
    assert.deepEqual((await list()).result, fields);
    await assert.rejects(read(), /spreadsheet/);
  }
  info.editorType = 'slide';
  await assert.rejects(read(), /spreadsheet/);
  await assert.rejects(list(), /Form listing/);
  info.editorType = 'word';
  info.editorSubType = 'pdf';
  assert.deepEqual((await list()).result, fields);
});

test('disconnecting before or during a read suppresses selection, range and field data', async () => {
  for (const action of ['read_selection','read_range','list_form_fields']) {
    const pending = Promise.withResolvers();
    let calls = 0;
    const getData = () => { calls++; return pending.promise; };
    const {dispatch, info} = fixture({sheetAction:getData, listFields:getData, readSelection:getData});
    info.editorType = action === 'read_range' ? 'cell' : 'word';
    let connected = false;
    const run = () => dispatch({action}, () => connected);
    await assert.rejects(run(), /Sharing stopped/);
    assert.equal(calls, 0);
    connected = true;
    const request = run();
    assert.equal(calls, 1);
    connected = false;
    pending.resolve({values: ['Sensitive']});
    await assert.rejects(request, /Sharing stopped/);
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
