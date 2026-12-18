import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { z } from 'zod';
import { createTrust, localSocketServer } from '../trust.mjs';

export const liveWrites = ['write_formula', 'write_text', 'insert_columns', 'sort_range', 'set_hyperlink'];

const documentFields = {
  editor: z.enum(['word', 'cell', 'slide', 'pdf']),
  label: z.string().trim().min(1).max(255),
};
const pairing = z.strictObject({
  type: z.literal('pair'),
  code: z.string().regex(/^\d{1,5}-[a-f0-9]{24}$/),
  ...documentFields,
  remember: z.boolean().optional(),
  deviceName: z.string().trim().min(1).max(80).optional(),
});
const resume = z.strictObject({ type: z.literal('resume'), ...documentFields, proof: z.string() });

// Own the loopback listener and all documents for one MCP connection.
// Keep socket objects, challenges and pending callbacks private to the bridge.
export async function startBridge({ clientLabel, version, reply, fail }) {
  const bridge = localSocketServer(0, 256 * 1024);
  await once(bridge, 'listening');
  const trust = createTrust(bridge.address().port);
  const codes = new Map();
  const documents = new Map();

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

  bridge.on('connection', (socket) => {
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
      socket.send(JSON.stringify({ type: 'paired', id, client: clientLabel(), version, ...extra }));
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

  function request(id, action, text, target) {
    const doc = documents.get(id);
    if (!doc || !authorized(doc)) return fail('Document is not connected.');
    if (action === 'write_formula' && doc.info.editor !== 'cell') return fail('Formulas require a spreadsheet.');
    if (action === 'list_form_fields' && !['word', 'pdf'].includes(doc.info.editor)) {
      return fail('Form fields require a word or PDF document.');
    }
    if (target && doc.info.editor !== 'cell') return fail('A target requires a spreadsheet.');
    if (doc.pending.size >= 16) return fail('Too many requests. Wait for the editor.');
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const finish = ({ result, error }) => {
        clearTimeout(timer);
        doc.pending.delete(requestId);
        if (typeof error === 'string') return resolve(fail(error));
        if (liveWrites.includes(action) && result?.applied !== true) {
          return resolve(fail('The editor did not confirm the write. Check the document before retrying.'));
        }
        if (!result || typeof result !== 'object' || Array.isArray(result)) {
          return resolve(fail('Invalid response from the editor.'));
        }
        resolve(reply(result));
      };
      const timer = setTimeout(() => finish({ error: 'Editor request timed out.' }), 15_000);
      doc.pending.set(requestId, finish);
      doc.socket.send(JSON.stringify({ type: 'request', requestId, action, text, target }), (error) => {
        if (error) finish({ error: 'Could not reach the editor.' });
      });
    });
  }

  function pairingCode() {
    if (codes.size >= 32) return fail('Too many unused codes. Wait for one to expire.');
    const code = bridge.address().port + '-' + randomBytes(12).toString('hex');
    codes.set(code, Date.now() + 300_000);
    setTimeout(() => codes.delete(code), 300_000).unref();
    return reply({ code });
  }

  function forgetDevice({ id }) {
    if (!trust.remove(id)) return fail('Device was not found or could not be removed.');
    prune();
    return reply({ forgotten: true });
  }

  function listDocuments() {
    prune();
    return Array.from(documents.values(), (doc) => doc.info);
  }

  function isShared(name) {
    prune();
    const label = name.toLowerCase();
    for (const doc of documents.values()) if (doc.info.label.toLowerCase() === label) return true;
    return false;
  }

  function close() {
    clearInterval(watcher);
    trust.close();
    for (const socket of bridge.clients) socket.terminate();
    bridge.close();
  }

  return {
    pairingCode,
    session: trust.session,
    listDevices: () => trust.list(),
    forgetDevice,
    listDocuments,
    isShared,
    request,
    close,
  };
}
