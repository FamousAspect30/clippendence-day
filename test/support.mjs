import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import WebSocket from 'ws';

export const serverPath = process.env.CLIPPENDENCE_TEST_SERVER ||
  fileURLToPath(new URL('../server.mjs', import.meta.url));

// Clean up only directories created here, after all the child processes have exited.
const testHomes = [];
after(async () => {
  for (const home of testHomes) await rm(home, { recursive: true, force: true, maxRetries: 3 });
});

// Share this object only between MCP clients that should see the same simulated user.
export async function testProfile() {
  const home = await mkdtemp(join(tmpdir(), 'clippendence-test-'));
  testHomes.push(home);
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return { home, port };
}

export async function testEnvironment(profile) {
  const { home, port } = profile ?? await testProfile();
  return { CLIPPENDENCE_HOME: home, CLIPPENDENCE_DISCOVERY_PORT: String(port) };
}

// Launch the same entry point used by a desktop MCP client, with a private profile per test.
export async function startServer(t, args = [], profile, clientName) {
  return connectClient(t, new StdioClientTransport({
    command: process.execPath,
    args: [serverPath, ...args],
    env: await testEnvironment(profile)
  }), clientName);
}

export async function connectClient(t, transport, name = 'clippendence-test') {
  const client = new Client({ name, version: '1' });
  t.after(() => client.close());
  await client.connect(transport);
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  async function value(name, args) {
    const response = await call(name, args);
    const content = response.content[0];
    assert.equal(content.type, 'text');
    assert.ok(!response.isError, content.text);
    return JSON.parse(content.text);
  }
  return { client, call, value };
}

export async function openSocket(code, options) {
  const socket = new WebSocket('ws://127.0.0.1:' + String(code).split('-')[0], options);
  await once(socket, 'open');
  return socket;
}

export async function receive(socket) {
  const [data] = await once(socket, 'message');
  return JSON.parse(data.toString());
}

export async function pair(code, editor, label) {
  const socket = await openSocket(code);
  socket.send(JSON.stringify({ type: 'pair', code, editor, label }));
  const response = await receive(socket);
  assert.equal(response.type, 'paired');
  assert.ok(response.id);
  return { socket, id: response.id };
}

export function respond(socket, request, result) {
  socket.send(JSON.stringify({ type: 'result', requestId: request.requestId, result }));
}
