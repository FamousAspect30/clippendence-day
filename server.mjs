import pkg from './package.json' with { type: 'json' };
import { registerFiles } from './authoring/files.mjs';
import { basename } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readDiagram } from './diagram.mjs';
import { startBridge } from './live/bridge.mjs';
import { registerLive } from './live/tools.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--diagram' || !args[1])) {
  throw new Error(`Usage: node ${basename(process.argv[1])} [--diagram filePath]`);
}

const mcp = new McpServer({
  name: 'clippendence-day',
  version: pkg.version,
  title: 'Clippendence Day',
  description:
    'Create and save local files and edit shared ONLYOFFICE documents directly. Published by FamousAspect, LLC.',
  websiteUrl: 'https://famousaspect.com/',
});
const readOnly = process.env.CLIPPENDENCE_READ_ONLY === '1';
const mutations = new Set([
  'write_text',
  'insert_columns',
  'set_hyperlink',
  'create_file',
  'edit_file',
  'restore_file',
  'export_file',
  'open_file',
  'open_source',
]);
const activity = [];
const clientLabel = () =>
  (mcp.server.getClientVersion()?.name || 'MCP')
    .replace(/[^\p{L}\p{N} ._()-]/gu, '')
    .trim()
    .slice(0, 48) || 'MCP';
function reply(value, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], isError };
}

function fail(error) {
  return reply({ error }, true);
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

tool(
  'get_activity',
  'List up to 100 recent changes in this server process, without names, paths or content.',
  {},
  () => reply({ readOnly, activity }),
);

const bridge = await startBridge({ clientLabel, version: pkg.version, reply, fail });
mcp.server.onclose = bridge.close;
registerLive(tool, reply, bridge);
registerFiles(tool, reply, fail, bridge.isShared);

if (args.length) {
  tool('read_diagram', 'Read the diagram file selected at server startup.', {}, async () => {
    try {
      return reply(await readDiagram(args[1]));
    } catch {
      return fail('Unable to read the configured diagram.');
    }
  });
}

process.stdin.once('close', () => mcp.close());
await mcp.connect(new StdioServerTransport());
