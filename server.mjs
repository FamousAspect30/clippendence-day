import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { basename } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readDiagram } from './diagram.mjs';
import { createTrust, localSocketServer } from './trust.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--diagram' || !args[1])) {
  throw new Error(`Usage: node ${basename(process.argv[1])} [--diagram filePath]`);
}

const mcp = new McpServer({ name: 'clippendence-day', version: '0.2.0' });
const bridge = localSocketServer(0, 256 * 1024);
await once(bridge, 'listening');
const trust = createTrust(bridge.address().port);
const codes = new Map();
const documents = new Map();

const documentFields = {
  editor: z.enum(['word', 'cell', 'slide', 'pdf']),
  label: z.string().trim().min(1).max(255)
};
const pairing = z.strictObject({
  type: z.literal('pair'),
  code: z.string(),
  ...documentFields,
  remember: z.boolean().optional(),
  deviceName: z.string().trim().min(1).max(80).optional()
});
const resume = z.strictObject({ type: z.literal('resume'), ...documentFields, proof: z.string() });

function authorized(doc) {
  if (!doc.deviceId || trust.has(doc.deviceId)) return true;
  documents.delete(doc.info.id);
  doc.socket.close(4001, 'Device forgotten');
  for (const finish of doc.pending.values()) finish({ error: 'Device forgotten.' });
  return false;
}

// Other local sessions can revoke trust too. Check before every access and
// close idle connections promptly, even if the assistant makes no requests.
function prune() {
  for (const doc of documents.values()) authorized(doc);
}
const watcher = setInterval(prune, 1000).unref();

bridge.on('connection', socket => {
  const id = randomUUID();
  const pending = new Map();
  let challenge;
  let doc;
  const deadline = setTimeout(() => socket.terminate(), 10_000);
  socket.on('error', () => socket.terminate());
  socket.on('close', () => {
    clearTimeout(deadline);
    documents.delete(id);
    for (const finish of pending.values()) finish({ error: 'Document disconnected.' });
  });

  function paired({ editor, label }, deviceId, extra) {
    clearTimeout(deadline);
    doc = { info: { id, editor, label }, socket, pending, deviceId };
    documents.set(id, doc);
    socket.send(JSON.stringify({ type: 'paired', id, ...extra }));
  }

  socket.on('message', (data, binary) => {
    if (binary || socket.readyState !== socket.OPEN) return socket.terminate();
    try {
      const message = JSON.parse(data.toString());
      if (doc) {
        if (message?.type === 'result' && authorized(doc)) pending.get(message.requestId)?.(message);
        return;
      }
      if (challenge) {
        const fields = resume.parse(message);
        if (!challenge.verify(fields)) return socket.terminate();
        return paired(fields, challenge.deviceId, { session: trust.session });
      }
      if (message?.type === 'hello') {
        challenge = trust.challenge(message);
        if (!challenge) return socket.terminate();
        return socket.send(JSON.stringify(challenge.response));
      }
      if (message?.type === 'forget') {
        if (!trust.forget(message)) return socket.terminate();
        prune();
        socket.send(JSON.stringify({ type: 'forgotten', targetId: message.targetId }));
        return socket.close();
      }
      const fields = pairing.parse(message);
      if (!(codes.get(fields.code) > Date.now())) return socket.terminate();
      codes.delete(fields.code);
      if (!fields.remember) return paired(fields);
      const device = trust.remember(fields.deviceName || 'ONLYOFFICE');
      paired(fields, device.id, { device, session: trust.session, discoveryPort: trust.discoveryPort });
    } catch {
      socket.terminate();
    }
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
  if (!doc || !authorized(doc)) return fail('Document is not connected.');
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
tool('get_session_info', 'Show this local session name and ID for the ONLYOFFICE session picker.', {},
  () => reply(trust.session));
tool('list_paired_devices', 'List remembered ONLYOFFICE profiles on this computer.', {},
  () => reply({ devices: trust.list() }));
tool('forget_device', 'Revoke a remembered profile and disconnect its files in all local sessions.',
  { id: z.uuidv4() }, ({ id }) => {
    if (!trust.remove(id)) return fail('Device was not found or could not be removed.');
    prune();
    return reply({ forgotten: true });
  });
tool('list_documents', 'List ONLYOFFICE documents currently shared with this session.', {}, () => {
  prune();
  return reply({ documents: Array.from(documents.values(), doc => doc.info) });
});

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
  clearInterval(watcher);
  trust.close();
  for (const socket of bridge.clients) socket.terminate();
  bridge.close();
};
process.stdin.once('close', () => mcp.close());
await mcp.connect(new StdioServerTransport());
