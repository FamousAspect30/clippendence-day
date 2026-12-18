import pkg from '../package.json' with {type:'json'};
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { basename } from 'node:path';
import test from 'node:test';
import { openSocket, pair, receive, respond, serverPath, startServer, testEnvironment } from './support.mjs';

test('starts with scoped tools and empty document and device lists', async t => {
  const { client, call, value } = await startServer(t);
  assert.equal(client.getServerVersion().name, 'clippendence-day');
  assert.equal(client.getServerVersion().version, pkg.version);
  assert.match(client.getServerVersion().description, /FamousAspect, LLC/);
  assert.equal(client.getServerVersion().websiteUrl, 'https://famousaspect.com/');
  assert.match((await value('get_session_info')).name, /^MCP [A-F0-9]{8}$/);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), [
    'create_file', 'edit_file', 'export_file', 'forget_device', 'get_activity', 'get_pairing_code', 'get_session_info',
    'insert_columns', 'list_documents', 'list_file_formats', 'list_file_history', 'list_files', 'list_form_fields', 'list_paired_devices',
    'open_file', 'open_source', 'preview_file', 'read_file', 'read_range', 'read_selection', 'restore_file', 'set_hyperlink', 'sort_range', 'verify_file', 'write_formula', 'write_text'
  ]);
  for (const tool of tools) assert.equal(tool.inputSchema.additionalProperties, false);
  assert.deepEqual(await value('list_documents'), { documents: [] });
  assert.deepEqual(await value('list_paired_devices'), { devices: [] });
  assert.equal((await call('read_diagram')).isError, true);
  const missing = await call('read_selection', { id: 'missing' });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /not connected/i);
});

test('invalid startup arguments fail before opening a session', async () => {
  const env = { ...process.env, ...await testEnvironment() };
  for (const args of [['--diagram'], ['--unknown', 'diagram.vsdx']]) {
    const result = spawnSync(process.execPath, [serverPath, ...args], {
      env, timeout: 5000, encoding: 'utf8', windowsHide: true
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`Usage: node ${basename(serverPath)} [--diagram filePath]`));
    assert.equal(result.stdout, '');
  }
});

test('rejects malformed handshakes without consuming a valid code or registering a file', async t => {
  const { value } = await startServer(t);
  const { code } = await value('get_pairing_code');
  assert.match(code, /^\d+-[a-f0-9]{24}$/);
  const hello = { type: 'pair', code, editor: 'word', label: 'Letter' };
  const invalid = [
    '{', Buffer.from('binary'), 'x'.repeat(256 * 1024 + 1),
    JSON.stringify({ ...hello, code: 'incorrect' }),
    JSON.stringify({ ...hello, editor: 'diagram' }),
    JSON.stringify({ ...hello, label: '   ' }),
    JSON.stringify({ ...hello, remember: 'yes' }),
    JSON.stringify({ ...hello, remember: true, deviceName: '   ' }),
    JSON.stringify({ ...hello, remember: true, deviceName: 'x'.repeat(81) }),
    JSON.stringify({ ...hello, extra: true })
  ];
  for (const payload of invalid) {
    const socket = await openSocket(code);
    const closed = once(socket, 'close');
    socket.send(payload);
    await closed;
  }
  assert.deepEqual(await value('list_documents'), { documents: [] });
  const { id } = await pair(code, 'word', '  Letter  ');
  assert.deepEqual(await value('list_paired_devices'), { devices: [] });
  const replay = await openSocket(code);
  const closed = once(replay, 'close');
  replay.send(JSON.stringify(hello));
  await closed;
  assert.deepEqual(await value('list_documents'), {
    documents: [{ id, editor: 'word', label: 'Letter' }]
  });
});

test('rejects old proposals, styling and invalid arguments before dispatch and preserves plain text', async t => {
  const { call, value } = await startServer(t);
  const { id, socket } = await pair((await value('get_pairing_code')).code, 'slide', 'Deck');
  const invalid = [
    ['get_pairing_code', { code: 'override' }],
    ['forget_device', {}],
    ['forget_device', { id: '../unknown' }],
    ['get_session_info', { id }],
    ['list_paired_devices', { keys: true }],
    ['read_selection', {}],
    ['read_selection', { id: '' }],
    ['read_selection', { id, range: 'A1' }],
    ['list_form_fields', { id }],
    ['sort_range', { id, column: 'C', direction: 'descending' }],
    ['propose_text', { id, text: 'Review this first' }],
    ['write_text', { id, text: '' }],
    ['write_text', { id, text: 1 }],
    ['write_text', { id, text: 'x'.repeat(8001) }],
    ['write_text', { id, text: 'Deck', style: { bold: true } }],
    ['write_text', { id, text: 'Deck', target: { sheet: 'Budget', address: 'A1' } }]
  ];
  const received = [];
  socket.on('message', data => received.push(JSON.parse(data)));
  for (const [name, args] of invalid) assert.equal((await call(name, args)).isError, true, name);
  const text = 'Résumé\n日付 👋'.padEnd(8000, 'x');
  const write = value('write_text', { id, text });
  const request = await receive(socket);
  assert.equal(received.length, 1);
  assert.deepEqual(request, { type: 'request', requestId: request.requestId, action: 'write_text', text });
  respond(socket, request, { applied: true });
  assert.deepEqual(await write, { applied: true });
});

test('formula writes and formula readback use the spreadsheet bridge', async t => {
  const { call, value } = await startServer(t);
  const { id, socket } = await pair((await value('get_pairing_code')).code, 'cell', 'Costs');
  const target = { sheet:'Adventures',address:'Q2:Q3' };
  const formula = '=SUMIFS(Upgrades!$E:$E,Upgrades!$A:$A,$A2)';
  for (const bad of ['=', 'text', '=1\n=2', '=1\t=2']) {
    assert.ok((await call('write_formula',{id,target,formula:bad})).isError);
  }
  const written = value('write_formula',{id,target,formula});
  const req = await receive(socket);
  assert.equal(req.action,'write_formula');
  assert.equal(req.text,formula);
  assert.deepEqual(req.target,target);
  respond(socket,req,{applied:true});
  assert((await written).applied);
  const read = value('read_range',{id,target,includeFormulas:true});
  const next = await receive(socket);
  assert.equal(next.target.includeFormulas,true);
  respond(socket,next,{formulas:[[formula]]});
  assert.equal((await read).formulas[0][0],formula);
});

test('routes plain TSV to one exact spreadsheet address and rejects invalid targets before dispatch', async t => {
  const { call, value } = await startServer(t);
  const { id, socket } = await pair((await value('get_pairing_code')).code, 'cell', 'Budget');
  const sheet = 'FY 26';
  const text = 'A\tB\r\n0\t42';
  const invalid = [
    null, 'A1', {}, { sheet }, { address: 'A1' }, { sheet: '  ', address: 'A1' },
    { sheet: 'x'.repeat(256), address: 'A1' }, { sheet, address: 'A1', format: 'number' },
    ...['', 'A', 'A0', 'A01', 'XFE1', 'A1048577', 'A1:', 'B2:A1', 'A1:B2:C3', 'A1,B2',
      'Other!A1', 'A1:B501'].map(address => ({ sheet, address }))
  ];
  const received = [];
  socket.on('message', data => received.push(JSON.parse(data)));
  for (const target of invalid) {
    const response = await call('write_text', { id, text, target });
    assert.equal(response.isError, true, JSON.stringify(target));
  }
  const target = { sheet, address: '$B$2:$C$3' };
  const write = value('write_text', { id, text, target });
  const request = await receive(socket);
  assert.equal(received.length, 1);
  assert.deepEqual(request, { type: 'request', requestId: request.requestId, action: 'write_text', text, target });
  const result = { applied: true, ...target, rows: 2, columns: 2 };
  respond(socket, request, result);
  assert.deepEqual(await write, result);
  const lastCell = { sheet, address: 'xfd1048576' };
  const single = value('write_text', { id, text: 'Last', target: lastCell });
  const last = await receive(socket);
  assert.deepEqual(last.target, lastCell);
  respond(socket, last, { applied: true });
  assert.deepEqual(await single, { applied: true });
});

test('sorts only in live spreadsheets, routes selection or an explicit range and requires confirmation', async t => {
  const { call, value } = await startServer(t);
  const { id, socket } = await pair((await value('get_pairing_code')).code, 'cell', 'Sheet');
  const sort = { id, column: 'c', direction: 'descending' };
  const received = [];
  socket.on('message', data => received.push(JSON.parse(data)));
  for (const invalid of [
    { id, column: 'C' }, { id, direction: 'descending' }, { ...sort, direction: 'sideways' },
    { ...sort, hasHeader: 'true' }, { ...sort, target: { address: 'A1:C3' } },
    ...['A1', 'XFE', 'A:C', 'C ', 3].map(column => ({ ...sort, column })),
    ...['A2:C2', 'D2:F3', 'A2:B3', 'A1:C334', 'A1:C1048577', 'B1:C2,D1:D2'].map(address =>
      ({ ...sort, target: { sheet: 'Sheet1', address } })),
    { ...sort, hasHeader: true, target: { sheet: 'Sheet1', address: 'A1:C2' } }
  ]) {
    const r = await call('sort_range', invalid);
    assert.ok(r.isError, JSON.stringify(invalid));
  }
  const pending = call('sort_range', sort);
  const selection = await receive(socket);
  assert.equal(received.length, 1);
  assert.deepEqual(selection, {
    type: 'request', requestId: selection.requestId, action: 'sort_range',
    target: { column: 'C', direction: 'descending', hasHeader: false }
  });
  respond(socket, selection, { applied: false });
  const refused = await pending;
  assert.ok(refused.isError);
  assert.match(refused.content[0].text, /did not confirm/);

  for (const args of [
    { ...sort, target: { sheet: 'Sheet1', address: 'A2:C51' } },
    { id, column: 'xfd', direction: 'ascending', hasHeader: true,
      target: { sheet: 'Totals', address: '$XFC$1048077:$XFD$1048576' } }
  ]) {
    const sent = value('sort_range', args);
    const request = await receive(socket);
    const target = { ...args.target, column: args.column.toUpperCase(), direction: args.direction,
      hasHeader: args.hasHeader ?? false };
    assert.deepEqual(request, { type: 'request', requestId: request.requestId, action: 'sort_range', target });
    const result = { applied: true, ...target };
    respond(socket, request, result);
    assert.deepEqual(await sent, result);
  }
  const { activity } = await value('get_activity');
  assert.deepEqual(activity.slice(0, 3).map(event => event.status), ['completed', 'completed', 'unconfirmed']);
  assert.ok(activity.every(event => event.action === 'sort_range' && !event.target));
});

test('write success requires explicit confirmation from the editor', async t => {
  const { call, value } = await startServer(t);
  const { id, socket } = await pair((await value('get_pairing_code')).code, 'word', 'Letter');
  for (const result of [null, {}, { staged: true, applied: false }, { applied: 'true' }]) {
    const write = call('write_text', { id, text: 'Hi' });
    respond(socket, await receive(socket), result);
    const response = await write;
    assert.equal(response.isError, true);
    assert.match(response.content[0].text, /did not confirm/);
  }
  const write = call('write_text', { id, text: 'Hi' });
  const { requestId } = await receive(socket);
  socket.send(JSON.stringify({ type: 'result', requestId, error: 'Read-only document.' }));
  const denied = await write;
  assert.equal(denied.isError, true);
  assert.deepEqual(JSON.parse(denied.content[0].text), { error: 'Read-only document.' });
});

test('routes overlapping calls by document and request ID, including reversed replies', async t => {
  const { value } = await startServer(t);
  const first = await value('get_pairing_code');
  const second = await value('get_pairing_code');
  assert.notEqual(first.code, second.code);
  const sheet = await pair(first.code, 'cell', 'Draft');
  const word = await pair(second.code, 'word', 'Draft');
  assert.notEqual(sheet.id, word.id);
  const read = value('read_selection', { id: sheet.id });
  const selection = await receive(sheet.socket);
  const nextRead = value('read_selection', { id: sheet.id });
  const nextSelection = await receive(sheet.socket);
  assert.notEqual(selection.requestId, nextSelection.requestId);
  const write = value('write_text', { id: word.id, text: 'Draft' });
  const edit = await receive(word.socket);

  // Even knowing another document's request ID must not let this editor answer it.
  respond(word.socket, selection, { text: 'wrong document' });
  respond(sheet.socket, edit, { applied: true, source: 'wrong document' });
  respond(word.socket, edit, { applied: true });
  assert.deepEqual(await write, { applied: true });
  respond(sheet.socket, nextSelection, { values: 'newer' });
  assert.deepEqual(await nextRead, { values: 'newer' });
  respond(sheet.socket, nextSelection, { values: 'duplicate' });
  respond(sheet.socket, selection, { values: 'first' });
  assert.deepEqual(await read, { values: 'first' });
});

test('reports invalid results and editor errors, then handles a successful retry', async t => {
  const { call, value } = await startServer(t);
  const { id, socket } = await pair((await value('get_pairing_code')).code, 'pdf', 'Invoice');
  for (const result of [null, [], 'text']) {
    const read = call('read_selection', { id });
    respond(socket, await receive(socket), result);
    const response = await read;
    assert.equal(response.isError, true);
    assert.match(response.content[0].text, /Invalid response/);
  }
  const denied = call('list_form_fields', { id });
  const request = await receive(socket);
  socket.send(JSON.stringify({ type: 'result', requestId: request.requestId, error: 'Permission denied' }));
  const error = await denied;
  assert.equal(error.isError, true);
  assert.deepEqual(JSON.parse(error.content[0].text), { error: 'Permission denied' });
  const retry = value('list_form_fields', { id });
  respond(socket, await receive(socket), { fields: [], total: 0 });
  assert.deepEqual(await retry, { fields: [], total: 0 });
});

test('disconnect clears all pending calls and old IDs stay invalid after reconnecting', async t => {
  const { call, value, client } = await startServer(t);
  const { id, socket } = await pair((await value('get_pairing_code')).code, 'cell', 'Budget');
  assert.equal((await call('list_form_fields', { id })).isError, true);
  const read = call('read_selection', { id });
  await receive(socket);
  const edit = call('write_text', { id, text: 'draft' });
  await receive(socket);
  socket.close();
  for (const result of await Promise.all([read, edit])) {
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /disconnect/i);
  }
  assert.deepEqual(await value('list_documents'), { documents: [] });
  const next = await pair((await value('get_pairing_code')).code, 'cell', 'Budget');
  assert.notEqual(next.id, id);
  assert.equal((await call('read_selection', { id })).isError, true);
  const closed = once(next.socket, 'close');
  await client.close();
  await closed;
});
