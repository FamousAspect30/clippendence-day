import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { openSocket, receive, respond, startServer, testProfile } from './support.mjs';

// Exercise the public wire protocol independently of the plugin and server helpers.
const nonce = () => randomBytes(16).toString('hex');
function sign(device, fields) {
  return createHmac('sha256', Buffer.from(device.key, 'hex')).update(JSON.stringify(fields)).digest('hex');
}

function exchange(socket, message) {
  return new Promise((resolve, reject) => {
    const closed = () => reject(new Error('Socket closed before reply to ' + message.type));
    socket.once('close', closed);
    socket.once('message', data => {
      socket.off('close', closed);
      resolve(data);
    });
    socket.send(JSON.stringify(message));
  }).then(data => JSON.parse(data.toString()));
}

async function rejectMessage(socket, message) {
  const received = [];
  socket.on('message', data => received.push(data));
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(3000) });
  socket.send(JSON.stringify(message));
  await closed;
  assert.equal(received.length, 0, 'A rejected message must not return data');
}

async function remember(server, name = 'Office') {
  const { code } = await server.value('get_pairing_code');
  const socket = await openSocket(code, { origin: 'null' });
  const message = { type: 'pair', code, editor: 'cell', label: 'Budget', remember: true, deviceName: name };
  const reply = await exchange(socket, message);
  assert.equal(reply.type, 'paired');
  assert.equal(reply.device.name, name);
  assert.match(reply.device.key, /^[a-f0-9]{64}$/);
  assert.deepEqual(reply.session, await server.value('get_session_info'));
  assert.equal(reply.session.port, Number(code.split('-')[0]));
  return { ...reply, socket, message };
}

async function discover(port, device) {
  const token = nonce();
  const socket = await openSocket(port);
  try {
    const reply = await exchange(socket, {
      type: 'discover', deviceId: device.id, nonce: token, proof: sign(device, ['discover', device.id, token])
    });
    const { sessions, devices } = reply;
    assert.deepEqual(reply, {
      type: 'sessions', nonce: token, sessions, devices,
      proof: sign(device, ['sessions', token, sessions, devices])
    });
    return { sessions, devices };
  } finally {
    socket.close();
  }
}

async function handshake(session, device, token = nonce()) {
  const socket = await openSocket(session.port);
  const reply = await exchange(socket, { type: 'hello', deviceId: device.id, nonce: token });
  const { challenge } = reply;
  assert.match(challenge, /^[a-f0-9]{32}$/);
  assert.deepEqual(reply, {
    type: 'challenge', sessionId: session.id, nonce: token, challenge,
    proof: sign(device, ['server', device.id, session.id, token, challenge])
  });
  const editor = 'word';
  const label = 'Résumé 日付';
  const proof = sign(device, ['resume', device.id, session.id, token, challenge, editor, label]);
  return { socket, challenge, message: { type: 'resume', editor, label, proof } };
}

async function resume(session, device) {
  const { socket, message } = await handshake(session, device);
  const reply = await exchange(socket, message);
  assert.ok(reply.id);
  assert.ok(reply.client && reply.version);
  assert.deepEqual(reply, { type: 'paired', id: reply.id, client:reply.client, version:reply.version, session });
  return { socket, id: reply.id };
}

function forgetMessage(device, targetId) {
  const token = nonce();
  return {
    type: 'forget', deviceId: device.id, targetId, nonce: token,
    proof: sign(device, ['forget', device.id, targetId, token])
  };
}

test('one remembered pairing shares a second editor and survives a full MCP restart', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const { device, session, discoveryPort, message, id } = await remember(first);
  assert.equal(discoveryPort, profile.port);
  const devices = [{ id: device.id, name: device.name }];
  await rejectMessage(await openSocket(session.port), message);
  assert.deepEqual(await first.value('list_paired_devices'), { devices });
  assert.deepEqual(await discover(profile.port, device), { sessions: [session], devices });
  const doc = await resume(session, device);
  assert.notEqual(doc.id, id);
  assert.deepEqual(await first.value('list_documents'), { documents: [
    { id, editor: 'cell', label: 'Budget' },
    { id: doc.id, editor: 'word', label: 'Résumé 日付' }
  ] });
  const result = first.value('read_selection', { id: doc.id });
  respond(doc.socket, await receive(doc.socket), { text: 'Current selection' });
  assert.deepEqual(await result, { text: 'Current selection' });
  await first.client.close();

  const next = await startServer(t, [], profile);
  const nextSession = await next.value('get_session_info');
  assert.notEqual(nextSession.id, session.id);
  assert.deepEqual(await discover(profile.port, device), { sessions: [nextSession], devices });
  assert.deepEqual(await next.value('list_documents'), { documents: [] });
  const reopened = await resume(nextSession, device);
  assert.notEqual(reopened.id, doc.id);
  assert.equal((await next.call('read_selection', { id: doc.id })).isError, true);
});

test('web origins, forged signatures, altered metadata and replayed resume proofs are rejected', async t => {
  const server = await startServer(t);
  const { device, session, discoveryPort } = await remember(server);
  for (const port of [session.port, discoveryPort]) {
    await assert.rejects(openSocket(port, { origin: 'https://example.org' }), /Unexpected server response/);
    await assert.rejects(openSocket(port, { headers: { Host: 'example.org' } }), /Unexpected server response/);
  }
  await rejectMessage(await openSocket(discoveryPort), {
    type: 'discover', deviceId: device.id, nonce: nonce(), proof: '0'.repeat(64)
  });
  const token = nonce();
  const first = await handshake(session, device, token);
  const replay = await handshake(session, device, token);
  assert.notEqual(first.challenge, replay.challenge);
  await exchange(first.socket, first.message);
  await rejectMessage(replay.socket, first.message);
  for (const changes of [{ label: 'Altered' }, { editor: 'slide' }, { proof: '0'.repeat(64) }]) {
    const { socket, message } = await handshake(session, device);
    await rejectMessage(socket, { ...message, ...changes });
  }
  const { documents } = await server.value('list_documents');
  assert.equal(documents.length, 2);
});

test('discovery only advertises servers listening in the same discovery scope', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const { device, session } = await remember(first);
  const otherPort = (await testProfile()).port;
  const second = await startServer(t, [], { home: profile.home, port: otherPort });
  assert.deepEqual((await discover(profile.port, device)).sessions, [session]);
  assert.deepEqual((await discover(otherPort, device)).sessions, [await second.value('get_session_info')]);
});

test('each MCP connection uses its own document IDs and discovery survives the first server closing', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const { device, session, id } = await remember(first);
  const second = await startServer(t, [], profile);
  const other = await second.value('get_session_info');
  assert.notEqual(other.id, session.id);
  assert.notEqual(other.name, session.name);
  assert.deepEqual(new Set((await discover(profile.port, device)).sessions), new Set([session, other]));
  assert.deepEqual(await second.value('list_documents'), { documents: [] });
  const doc = await resume(other, device);
  assert.equal((await first.call('read_selection', { id: doc.id })).isError, true);
  assert.equal((await second.call('read_selection', { id })).isError, true);
  await first.client.close();

  // Wait only for the handoff of the directory listener. Authentication failures are fatal.
  const deadline = Date.now() + 4000;
  for (;;) {
    try {
      assert.deepEqual((await discover(profile.port, device)).sessions, [other]);
      break;
    } catch (error) {
      if (error.code !== 'ECONNREFUSED' || Date.now() >= deadline) throw error;
      await delay(100);
    }
  }
  assert.equal((await second.value('list_documents')).documents[0].id, doc.id);
});

test('forgetting a device ends its active sessions, pending reads and future access', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile);
  const { device, socket } = await remember(first);
  const second = await startServer(t, [], profile);
  const other = await second.value('get_session_info');
  const doc = await resume(other, device);
  const pending = await handshake(other, device);
  const read = second.call('read_selection', { id: doc.id });
  await receive(doc.socket);
  const closed = Promise.all([once(socket, 'close'), once(doc.socket, 'close')]);
  assert.deepEqual(await first.value('forget_device', { id: device.id }), { forgotten: true });
  assert.deepEqual(await second.value('list_documents'), { documents: [] });
  await closed;
  assert.equal((await read).isError, true);
  assert.deepEqual(await first.value('list_documents'), { documents: [] });
  assert.deepEqual(await second.value('list_paired_devices'), { devices: [] });
  assert.equal((await second.call('forget_device', { id: device.id })).isError, true);
  await rejectMessage(pending.socket, pending.message);
  await rejectMessage(await openSocket(other.port), { type: 'hello', deviceId: device.id, nonce: nonce() });
});

test('the plugin can revoke one device without revoking another or accepting a changed target', async t => {
  const server = await startServer(t);
  const { device, session, id } = await remember(server, 'Laptop');
  const target = await remember(server, 'Desktop');
  const request = forgetMessage(device, target.device.id);
  await rejectMessage(await openSocket(session.port), { ...request, targetId: device.id });
  assert.equal((await server.value('list_paired_devices')).devices.length, 2);
  const socket = await openSocket(session.port);
  const closed = once(target.socket, 'close');
  assert.deepEqual(await exchange(socket, request), { type: 'forgotten', targetId: target.device.id });
  await closed;
  socket.close();
  assert.deepEqual(await server.value('list_paired_devices'), { devices: [{ id: device.id, name: 'Laptop' }] });
  assert.deepEqual(await server.value('list_documents'), { documents: [{ id, editor: 'cell', label: 'Budget' }] });
  await resume(session, device);
});

test('remembered access stays in one profile and forgetting this computer survives restart', async t => {
  const profile = await testProfile();
  const server = await startServer(t, [], profile);
  const { device, session, socket } = await remember(server);
  const isolated = await startServer(t);
  const separate = await isolated.value('get_session_info');
  assert.deepEqual(await isolated.value('list_paired_devices'), { devices: [] });
  await rejectMessage(await openSocket(separate.port), { type: 'hello', deviceId: device.id, nonce: nonce() });

  const closed = once(socket, 'close');
  const control = await openSocket(session.port);
  const result = await exchange(control, forgetMessage(device, device.id));
  assert.deepEqual(result, { type: 'forgotten', targetId: device.id });
  control.close();
  await closed;
  await server.client.close();
  const restarted = await startServer(t, [], profile);
  assert.deepEqual(await restarted.value('list_paired_devices'), { devices: [] });
});
