import pkg from './package.json' with {type: 'json'};
import { registerFiles } from './authoring/files.mjs';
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

const mcp = new McpServer({
  name: 'clippendence-day', version: pkg.version, title: 'Clippendence Day',
  description: 'Create and save local files and edit shared ONLYOFFICE documents directly. Published by FamousAspect, LLC.',
  websiteUrl: 'https://famousaspect.com/'
});
const bridge = localSocketServer(0, 256 * 1024);
await once(bridge, 'listening');
const trust = createTrust(bridge.address().port);
const codes = new Map();
const readOnly = process.env.CLIPPENDENCE_READ_ONLY === '1';
const mutations = new Set(['write_text','insert_columns','set_hyperlink','create_file','edit_file','restore_file','export_file','open_file','open_source']);
const activity = [];
const clientLabel = () => (mcp.server.getClientVersion()?.name || 'MCP')
  .replace(/[^\p{L}\p{N} ._()-]/gu,'').trim().slice(0,48) || 'MCP';
const documents = new Map();

const documentFields = {
  editor: z.enum(['word', 'cell', 'slide', 'pdf']),
  label: z.string().trim().min(1).max(255)
};
const pairing = z.strictObject({
  type: z.literal('pair'),
  code: z.string().regex(/^\d{1,5}-[a-f0-9]{24}$/),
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
    socket.send(JSON.stringify({ type: 'paired', id, client: clientLabel(), version: pkg.version, ...extra }));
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

function request(id, action, text, target) {
  const doc = documents.get(id);
  if (!doc || !authorized(doc)) return fail('Document is not connected.');
  if (action === 'list_form_fields' && !['word', 'pdf'].includes(doc.info.editor)) {
    return fail('Form fields require a word or PDF document.');
  }
  if (target && doc.info.editor !== 'cell') return fail('A target requires a spreadsheet.');
  if (doc.pending.size >= 16) return fail('Too many requests. Wait for the editor.');
  const requestId = randomUUID();
  return new Promise(resolve => {
    const finish = ({ result, error }) => {
      clearTimeout(timer);
      doc.pending.delete(requestId);
      if (typeof error === 'string') return resolve(fail(error));
      if (['write_text', 'insert_columns', 'set_hyperlink'].includes(action) && result?.applied !== true) {
        return resolve(fail('The editor did not confirm the write. Check the document before retrying.'));
      }
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        return resolve(fail('Invalid response from the editor.'));
      }
      resolve(reply(result));
    };
    const timer = setTimeout(() => finish({ error: 'Editor request timed out.' }), 15_000);
    doc.pending.set(requestId, finish);
    doc.socket.send(JSON.stringify({ type: 'request', requestId, action, text, target }), error => {
      if (error) finish({ error: 'Could not reach the editor.' });
    });
  });
}

function tool(name, description, fields, handler) {
  mcp.registerTool(name, { description, inputSchema: z.strictObject(fields) }, async (...args) => {
    if (readOnly && mutations.has(name)) return fail('This server is configured for read-only access.');
    if (!mutations.has(name)) return handler(...args);
    // Keep bounded, process-local metadata. Never retain arguments or tool results.
    const event = { at: new Date().toISOString(), action: name, status: 'pending' };
    activity.unshift(event);
    if (activity.length > 100) activity.pop();
    try {
      const response = await handler(...args);
      event.status = response.isError ? 'unconfirmed' : 'completed';
      return response;
    } catch (error) {
      event.status = 'unconfirmed';
      throw error;
    }
  });
}

tool('get_activity', 'List up to 100 recent changes in this server process, without names, paths or content.', {},
  () => reply({ readOnly, activity }));

tool('get_pairing_code', 'Create a code valid once for five minutes. A remembered pairing connects all local clients using this profile.', {}, () => {
  if (codes.size >= 32) return fail('Too many unused codes. Wait for one to expire.');
  const code = bridge.address().port + '-' + randomBytes(12).toString('hex');
  codes.set(code, Date.now() + 300_000);
  setTimeout(() => codes.delete(code), 300_000).unref();
  return reply({ code });
});
tool('get_session_info', 'Identify this local MCP server for diagnostics. Shared files connect automatically.', {},
  () => reply(trust.session));
tool('list_paired_devices', 'List remembered ONLYOFFICE profiles on this computer.', {},
  () => reply({ devices: trust.list() }));
tool('forget_device', 'Revoke a remembered profile and disconnect its files in all local sessions.',
  { id: z.uuidv4() }, ({ id }) => {
    if (!trust.remove(id)) return fail('Device was not found or could not be removed.');
    prune();
    return reply({ forgotten: true });
  });
tool('list_documents', 'List shared ONLYOFFICE documents and their IDs for this client. Newly shared files may take a few seconds to appear.', {}, () => {
  prune();
  return reply({ documents: Array.from(documents.values(), doc => doc.info) });
});

const id = z.string().min(1);
const sheetTarget = z.strictObject({
  sheet: z.string().max(255).regex(/\S/),
  address: z.string().max(25).refine(validAddress, 'Use one A1 cell or rectangle of at most 1,000 cells.')
});

function validAddress(address) {
  const parts = address.split(':');
  if (parts.length > 2) return false;
  const cells = [];
  for (const part of parts) {
    const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(part);
    if (!match) return false;
    let column = 0;
    for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
    const row = Number(match[2]);
    if (column > 16384 || row > 1048576) return false;
    cells.push({ column, row });
  }
  const [start, end = start] = cells;
  const width = end.column - start.column + 1;
  const height = end.row - start.row + 1;
  return width > 0 && height > 0 && width * height <= 1000;
}

tool('read_selection', 'Read the current selection in a paired document.', { id },
  ({ id }) => request(id, 'read_selection'));
tool('write_text', 'Write plain text immediately in a shared file without review, using destination formatting. ' +
  'Replace selected text with the same paragraph count or insert at the caret. For spreadsheets use tabs between values and newlines between ' +
  'rows (up to 1,000 cells, no values starting with =). Start at the top left of the selection, or use target ' +
  'with the exact sheet name and an A1 address to write without moving the selection. A single cell (B2) ' +
  'anchors the block. A rectangle ($B$2:$C$3) must match its dimensions exactly. ' +
  'On timeout or disconnect, check the document before retrying.',
  { id, text: z.string().min(1).max(8000), target: sheetTarget.optional() },
  ({ id, text, target }) => request(id, 'write_text', text, target));
tool('read_range', 'Read an explicit A1 range (up to 1,000 cells) in a shared workbook that has enabled range access.',
  { id, target: sheetTarget }, ({ id, target }) => request(id, 'read_range', undefined, target));
tool('insert_columns', 'Insert blank columns in a live shared sheet before the 1-based column number.',
  { id, target: z.strictObject({
    sheet: sheetTarget.shape.sheet, column: z.int().min(1).max(16384), count: z.int().min(1).max(100)
  }).refine(t => t.column + t.count <= 16385, 'Columns extend past the sheet.') },
  ({ id, target }) => request(id, 'insert_columns', undefined, target));
tool('set_hyperlink', 'Set a native HTTP(S) hyperlink in one cell of a live shared workbook.',
  { id, target: z.strictObject({
    sheet: sheetTarget.shape.sheet,
    address: sheetTarget.shape.address.refine(address => !address.includes(':')),
    url: z.string().max(2048).refine(value => {
      try {
        const parsed = new URL(value);
        return /^https?:\/\/[^/]/i.test(value) && !/[\s\\\x00-\x1f]/.test(value) &&
          !parsed.username && !parsed.password && !!parsed.hostname;
      } catch { return false; }
    }, 'Use an HTTP or HTTPS URL without credentials.'),
    label: z.string().min(1).max(8000).regex(/^(?!\s*=)[^\r\n\t]+$/).optional()
  }) }, ({ id, target }) => request(id, 'set_hyperlink', undefined, target));
registerFiles(tool, reply, fail, name => {
  prune();
  return [...documents.values()].some(d => d.info.label.toLowerCase() === name.toLowerCase());
});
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
