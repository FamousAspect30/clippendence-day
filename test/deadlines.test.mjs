import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { connectClient, openSocket, pair, receive, respond, serverPath, testEnvironment } from './support.mjs';

test('pairing, idle connections and stalled requests expire on schedule', async t => {
  const child = fork(serverPath, [], {
    execArgv: ['--import', new URL('./clock.mjs', import.meta.url).href],
    env: { ...process.env, ...await testEnvironment() },
    stdio: ['pipe', 'pipe', 'inherit', 'ipc'], windowsHide: true
  });
  t.after(() => child.kill());
  // Use the SDK's stream transport with both ends of the existing child process.
  const { call, value } = await connectClient(t, new StdioServerTransport(child.stdout, child.stdin));
  async function advance(ms) {
    const advanced = once(child, 'message');
    child.send(ms);
    await advanced;
  }

  const { code } = await value('get_pairing_code');
  const idle = await openSocket(code);
  const idleClosed = once(idle, 'close');
  await advance(10_000);
  await idleClosed;

  const second = await value('get_pairing_code');
  await advance(290_000);
  const expired = await openSocket(code);
  const rejected = once(expired, 'close');
  expired.send(JSON.stringify({ type: 'pair', code, editor: 'slide', label: 'Expired' }));
  await rejected;
  assert.deepEqual(await value('list_documents'), { documents: [] });

  // The second code is ten seconds younger and should still pair.
  const { id, socket } = await pair(second.code, 'slide', 'Live');
  const pending = call('read_selection', { id });
  const first = await receive(socket);
  const write = call('write_text', { id, text: 'One edit' });
  const edit = await receive(socket);
  assert.equal(edit.action, 'write_text');
  await advance(15_000);
  for (const timeout of await Promise.all([pending, write])) {
    assert.equal(timeout.isError, true);
    assert.match(timeout.content[0].text, /timed out/);
  }
  const retry = value('read_selection', { id });
  const next = await receive(socket);
  assert.equal(next.action, 'read_selection');
  respond(socket, edit, { applied: true });
  respond(socket, first, { text: 'stale' });
  respond(socket, next, { text: 'current' });
  assert.deepEqual(await retry, { text: 'current' });
  socket.close();
});
