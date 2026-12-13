import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const script = new vm.Script(await readFile(new URL('../plugin/editor.js', import.meta.url), 'utf8'));

function editor(plugin, Api) {
  const window = { Asc: { plugin, scope: { unrelated: 'keep' } } };
  if (Api) plugin.callCommand = (command, close, recalc, done) => {
    assert.equal(close, false);
    assert.equal(recalc, window.Asc.scope.clipWrite?.action !== 'read_range');
    const Asc = { scope: structuredClone(window.Asc.scope) };
    done(vm.runInNewContext('(' + command.toString() + ')()', { Api, Asc }));
  };
  script.runInNewContext({ window, setTimeout, clearTimeout, URL });
  return async (text, target, permitted = () => true, action) => {
    try {
      if (action) return structuredClone(await window.clipEditor.sheetAction(action, target, permitted));
      return structuredClone(await window.clipEditor.writeText(text, target, permitted));
    } finally {
      assert.deepEqual(window.Asc.scope, { unrelated: 'keep' }, 'never leave content in the shared scope');
    }
  };
}

const target = address => ({ sheet: 'Sales', address });

function liveSheet({ isViewMode = false, permitted = true, rejected = false, edge = 'D9', unsupported = false } = {}) {
  const commands = [];
  let selection = '$Z$9';
  const active = {
    GetName: () => 'Sales',
    GetSelection: () => ({
      GetAreas: () => ({ GetCount: () => 1 }),
      GetAddress: () => selection
    }),
    GetUsedRange: () => ({
      GetAddress: () => '$A$1:' + edge,
      GetRowsCount: () => 9, GetColumnsCount: () => 4
    }),
    GetRange(address) {
      return {
        GetAddress: () => address,
        GetRowsCount: () => address === 'A1:B2' ? 2 : 1,
        GetColumnsCount: () => address === 'A1:B2' ? 2 : 1,
        GetText: () => address === 'A1:B2' ? [['A', 'B'], ['C', 'D']] : 'Title',
        Select: () => { commands.push(['select', address]); selection = address; },
        GetEntireColumn: () => unsupported ? null : ({
          GetRowsCount: () => 1048576,
          GetColumnsCount: () => 2,
          Insert(shift) {
            commands.push(['insert', address, shift]);
            if (!rejected) edge = 'F9';
          }
        })
      };
    },
    SetHyperlink: unsupported ? undefined : (...args) => {
      commands.push(['link', ...args]);
      selection = args[0];
      return !rejected;
    }
  };
  const send = editor({ info: { editorType: 'cell', isViewMode } }, {
    GetSheet: str => str === 'Sales' ? active : null, GetActiveSheet: () => active
  });
  return { commands, run: (action, target) => send(null, target, () => permitted, action) };
}

test('reads named ranges without selection changes and limits the result in viewer mode', async () => {
  const { run, commands } = liveSheet({ isViewMode: true });
  assert.deepEqual(await run('read_range', target('A1:B2')), {
    ...target('A1:B2'), values: [['A', 'B'], ['C', 'D']]
  });
  for (const addr of ['A1:B501', 'A1:', 'A0', 'B2:A1', 'XFE1', 'A1048577', 'A1!A1']) {
    await assert.rejects(run('read_range', target(addr)));
  }
  await assert.rejects(run('insert_columns', { sheet: 'Sales', column: 2, count: 2 }), /editable/);
  await assert.rejects(run('set_hyperlink', { ...target('A1'), url: 'https://example.org' }), /editable/);
  await assert.rejects(liveSheet({ permitted: false }).run('read_range', target('A1')), /shared/);
  assert.deepEqual(commands, []);
});

test('inserts whole columns once and checks the used edge before and after the void method', async () => {
  const params = { sheet: 'Sales', column: 2, count: 2 };
  const { run, commands } = liveSheet();
  for (const column of [0, 1.5, 16384, '2']) {
    await assert.rejects(run('insert_columns', { ...params, column }), /columns/);
  }
  assert.deepEqual(await run('insert_columns', params), { applied: true, ...params });
  assert.deepEqual(commands, [['insert', 'B1:C1', 'right']]);
  const blocked = liveSheet({ edge: 'XFD9' });
  await assert.rejects(blocked.run('insert_columns', params), /last used/);
  assert.deepEqual(blocked.commands, []);
  const denied = liveSheet({ rejected: true });
  await assert.rejects(denied.run('insert_columns', params), /not confirmed/);
  assert.equal(denied.commands.length, 1);
  await assert.rejects(liveSheet({ unsupported: true }).run('insert_columns', params), /cannot insert/);
});

test('uses native hyperlinks, retains labels, restores the selection and rejects invalid targets', async () => {
  const { run, commands } = liveSheet();
  const params = { ...target('$a$1'), url: 'https://example.org/a?b=2' };
  for (const override of [
    { url: 'file:///x' }, { url: 'https://a:b@c' }, { url: 'javascript:alert(1)' },
    { label: ' =1' }, { address: 'A1:B1' }, { address: 'IV0' }, { sheet: 'Unknown' }
  ]) await assert.rejects(run('set_hyperlink', { ...params, ...override }));
  assert.deepEqual(await run('set_hyperlink', params), { applied: true, ...target('A1') });
  assert.deepEqual(commands, [['link', 'A1', params.url, null, null, 'Title'], ['select', '$Z$9']]);
  await assert.rejects(liveSheet({ rejected: true }).run('set_hyperlink', params), /confirm/);
  await assert.rejects(liveSheet({ unsupported: true }).run('set_hyperlink', params), /cannot add/);
});

function spreadsheet({ rows = 1, columns = 1, areas = 1, formats = {}, accepted = true } = {}) {
  const writes = [];
  // Only values can change. No selection, sheet activation or style setters exist.
  const sheet = {
    GetName: () => 'Sales',
    GetSelection: () => ({
      GetAreas: () => ({ GetCount: () => areas }),
      GetAddress: () => '$Z$9:$AB$20'
    }),
    GetRange: address => Object.freeze({
      GetRowsCount: () => rows,
      GetColumnsCount: () => columns,
      GetNumberFormat: () => formats[address] ?? 'General',
      SetValue(value) {
        writes.push({ address, value: structuredClone(value) });
        return accepted;
      }
    })
  };
  const Api = { GetActiveSheet: () => sheet, GetSheet: name => name.toLowerCase() === 'sales' ? sheet : null };
  return { write: editor({ info: { editorType: 'cell' } }, Api), writes };
}

test('a single value-only write respects mixed destination formats across Z and AA', async () => {
  const { write, writes } = spreadsheet({
    rows: 2, columns: 3, formats: { Z9: '@', AA9: 'General', AB9: '$#,##0.00', AA10: '0%', AB10: '@' }
  });
  const result = await write('0012\t0012\t-12.30\r\n1/2\t0.25\t\r\n');
  assert.deepEqual(result, { applied: true, ...target('Z9:AB10'), rows: 2, columns: 3 });
  assert.deepEqual(writes, [{
    address: 'Z9:AB10', value: [['0012', "'0012", '-12.30'], ["'1/2", '0.25', '']]
  }]);
});

test('invalid blocks, unsupported selections and unavailable destinations cause no writes', async () => {
  const { write, writes } = spreadsheet({ areas: 2 });
  await assert.rejects(write('a\tb\nc'), /rectangle/);
  await assert.rejects(write('x\t'.repeat(1000)), /1,000/);
  await assert.rejects(write('A\tB\nC\t  =1+2'), /formulas/);
  await assert.rejects(write('x'), /single range/);
  await assert.rejects(write('x', { sheet: 'Other', address: 'A1' }), /not found/);
  await assert.rejects(write('x', { sheet: 'sales', address: 'A1' }), /not found/);
  await assert.rejects(write('x', target('A1:B1')), /match/);
  await assert.rejects(write('x\ty', target('XFD1')), /past/);
  await assert.rejects(write('x\ny', target('A1048576')), /past/);
  await assert.rejects(write('x\ty', target('A1')), /resolve/);
  assert.deepEqual(writes, []);
});

test('an explicit target ignores a disjoint selection and a rejected write is never retried', async () => {
  const { write, writes } = spreadsheet({ areas: 2, accepted: false });
  await assert.rejects(write('Private', target('$ab$2')), /could not write/);
  assert.deepEqual(writes, [{ address: 'AB2', value: 'Private' }]);
});

function document({ editorType = 'word', type = 'text', before = 'Old', accepted = true, revoke = false } = {}) {
  const edits = [];
  let allowed = true;
  const write = editor({
    info: { editorType },
    executeMethod(name, args, done) {
      if (name === 'GetSelectionType') return done(type);
      if (name === 'GetSelectedText') {
        if (revoke) allowed = false;
        return done(before);
      }
      edits.push([name, structuredClone(args)]);
      done(accepted);
    }
  });
  return { edits, write: text => write(text, undefined, () => allowed) };
}

test('replace styled paragraphs in place and insert plain text only at a caret', async () => {
  const selection = document({ before: 'One\r\nTwo\r\n' });
  await selection.write('First\r\nSecond');
  assert.deepEqual(selection.edits, [['ReplaceTextSmart', [['First', 'Second'], '\t', '\n']]]);
  const caret = document({ type: 'none' });
  await caret.write('<b>Literal</b>\rNext');
  assert.deepEqual(caret.edits, [['PasteText', ['<b>Literal</b>\nNext']]]);
});

test('a highlighted slide title may be reported as a shape by ONLYOFFICE', async () => {
  for (const type of ['drawing', 'slide']) {
    const title = document({ editorType: 'slide', type, before: 'Monday.\n' });
    await title.write('Friday.');
    assert.deepEqual(title.edits, [['ReplaceTextSmart', [['Friday.'], '\t', '\n']]]);
    const shape = document({ editorType: 'slide', type, before: '' });
    await assert.rejects(shape.write('Friday.'), /editable text/);
    assert.deepEqual(shape.edits, []);
  }
});

test('never fall back to paste after unsafe or unsuccessful smart replacement', async () => {
  for (const [options, reason] of [
    [{ before: 'One\nTwo' }, /paragraph count/], [{ type: 'drawing' }, /editable text/],
    [{ revoke: true }, /no longer editable/]
  ]) {
    const { edits, write } = document(options);
    await assert.rejects(write('New'), reason);
    assert.deepEqual(edits, []);
  }
  const { edits, write } = document({ accepted: false });
  await assert.rejects(write('New'), /did not confirm/);
  assert.deepEqual(edits, [['ReplaceTextSmart', [['New'], '\t', '\n']]]);
});
