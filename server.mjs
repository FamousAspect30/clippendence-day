import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { basename } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { readDiagram } from './diagram.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--diagram' || !args[1])) {
  throw new Error(`Usage: node ${basename(process.argv[1])} [--diagram filePath]`);
}

const mcp = new McpServer({ name: 'clippendence-day', version: '0.1.0' });
const bridge = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 256 * 1024 });
await once(bridge, 'listening');
const codes = new Map();
const documents = new Map();

const pairing = z.strictObject({
  type: z.literal('pair'),
  code: z.string(),
  editor: z.enum(['word', 'cell', 'slide', 'pdf']),
  label: z.string().trim().min(1)
});

bridge.on('connection', socket => {
  const id = randomUUID();
  const pending = new Map();
  const deadline = setTimeout(() => socket.terminate(), 10_000);
  socket.on('error', () => socket.terminate());
  socket.on('close', () => {
    clearTimeout(deadline);
    documents.delete(id);
    for (const finish of pending.values()) finish({ error: 'Document disconnected.' });
  });

  socket.on('message', (data, binary) => {
    if (binary) return socket.terminate();
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return socket.terminate();
    }
    if (!documents.has(id)) {
      const parsed = pairing.safeParse(message);
      if (!parsed.success) return socket.terminate();
      const { code, editor, label } = parsed.data;
      if (!(codes.get(code) > Date.now())) return socket.terminate();
      codes.delete(code);
      clearTimeout(deadline);
      documents.set(id, { info: { id, editor, label }, socket, pending });
      socket.send(JSON.stringify({ type: 'paired', id }));
      return;
    }
    if (message?.type === 'result') pending.get(message.requestId)?.(message);
  });
});

function reply(value, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], isError };
}

function fail(error) {
  return reply({ error }, true);
}

function request(id, action, text) {
  const doc = documents.get(id);
  if (!doc) return fail('Document is not connected.');
  if (action === 'list_form_fields' && !['word', 'pdf'].includes(doc.info.editor)) {
    return fail('Form fields require a word or PDF document.');
  }
  const requestId = randomUUID();
  return new Promise(resolve => {
    const finish = ({ result, error }) => {
      clearTimeout(timer);
      doc.pending.delete(requestId);
      if (typeof error === 'string') return resolve(fail(error));
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        return resolve(fail('Invalid response from the editor.'));
      }
      resolve(reply(result));
    };
    const timer = setTimeout(() => finish({ error: 'Editor request timed out.' }), 15_000);
    doc.pending.set(requestId, finish);
    doc.socket.send(JSON.stringify({ type: 'request', requestId, action, text }), error => {
      if (error) finish({ error: 'Could not reach the editor.' });
    });
  });
}

function tool(name, description, fields, handler) {
  mcp.registerTool(name, { description, inputSchema: z.strictObject(fields) }, handler);
}

tool('get_pairing_code', 'Create a single-use editor pairing code valid for five minutes.', {}, () => {
  const code = bridge.address().port + '-' + randomBytes(12).toString('hex');
  codes.set(code, Date.now() + 300_000);
  setTimeout(() => codes.delete(code), 300_000).unref();
  return reply({ code });
});
tool('list_documents', 'List currently paired ONLYOFFICE documents.', {}, () =>
  reply({ documents: Array.from(documents.values(), doc => doc.info) }));

const id = z.string().min(1);
tool('read_selection', 'Read the current selection in a paired document.', { id },
  ({ id }) => request(id, 'read_selection'));
tool('propose_text', 'Stage text for review in the editor. Only the user can apply it.',
  { id, text: z.string().min(1).max(8000) }, ({ id, text }) => request(id, 'propose_text', text));
tool('list_form_fields', 'List fields in a paired word or PDF form.', { id },
  ({ id }) => request(id, 'list_form_fields'));
if (args.length) {
  tool('read_diagram', 'Read the diagram file selected at server startup.', {}, async () => {
    try {
      return reply(await readDiagram(args[1]));
    } catch {
      return fail('Unable to read the configured diagram.');
    }
  });
}

mcp.server.onclose = () => {
  for (const socket of bridge.clients) socket.terminate();
  bridge.close();
};
process.stdin.once('close', () => mcp.close());
await mcp.connect(new StdioServerTransport());
