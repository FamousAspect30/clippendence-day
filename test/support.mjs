import assert from 'node:assert/strict';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import WebSocket from 'ws';

export const serverPath = process.env.CLIPPENDENCE_TEST_SERVER ||
  fileURLToPath(new URL('../server.mjs', import.meta.url));

// Launch the same entry point used by a desktop MCP client, with a private bridge per test.
export async function startServer(t, args = []) {
  return connectClient(t, new StdioClientTransport({
    command: process.execPath,
    args: [serverPath, ...args]
  }));
}

export async function connectClient(t, transport) {
  const client = new Client({ name: 'clippendence-test', version: '1' });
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

export async function openSocket(code) {
  const socket = new WebSocket('ws://127.0.0.1:' + code.split('-')[0]);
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
