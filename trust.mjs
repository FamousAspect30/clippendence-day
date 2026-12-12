import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { z } from 'zod';

const uuid = z.uuidv4();
const nonce = z.string().regex(/^[a-f0-9]{32}$/);
const proof = z.string().regex(/^[a-f0-9]{64}$/);
const deviceRecord = z.strictObject({ id: uuid, name: z.string().min(1).max(80), key: proof });
const sessionRecord = z.strictObject({
  id: uuid, group: uuid, name: z.string().max(80), port: z.int().min(1).max(65535), pid: z.int().positive()
});
const discover = z.strictObject({ type: z.literal('discover'), deviceId: uuid, nonce, proof });
const hello = z.strictObject({ type: z.literal('hello'), deviceId: uuid, nonce });
const forget = z.strictObject({ type: z.literal('forget'), deviceId: uuid, targetId: uuid, nonce, proof });

export function localSocketServer(port, maxPayload) {
  return new WebSocketServer({
    host: '127.0.0.1', port, maxPayload, closeTimeout: 1000,
    verifyClient({ origin, req }) {
      // The desktop plugin may have an opaque file origin. This is an extra
      // browser check; every client still needs a code or a valid proof.
      return req.headers.host === '127.0.0.1:' + req.socket.localPort &&
        (!origin || origin === 'null' || origin === 'file://' || /^onlyoffice:\/\/[\w.-]*$/.test(origin));
    }
  });
}

function sign(device, fields) {
  return createHmac('sha256', Buffer.from(device.key, 'hex')).update(JSON.stringify(fields)).digest('hex');
}

function verified(device, fields, signature) {
  return device && proof.safeParse(signature).success &&
    timingSafeEqual(Buffer.from(sign(device, fields), 'hex'), Buffer.from(signature, 'hex'));
}

// One file per record avoids read-modify-write races between independent MCP
// processes. IDs are validated before they can become part of a file path.
function records(directory, schema) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const info = lstatSync(directory);
  if (!info.isDirectory() || (process.platform !== 'win32' &&
      (info.uid !== process.getuid() || (info.mode & 0o077)))) {
    throw new Error('Clippendence Day needs a private state directory.');
  }
  const path = id => join(directory, uuid.parse(id) + '.json');
  function read(id) {
    try {
      const file = path(id);
      if (!lstatSync(file).isFile()) return;
      const record = schema.parse(JSON.parse(readFileSync(file, 'utf8')));
      if (record.id === id) return record;
    } catch {
      // A sibling process may have revoked a device or closed a session.
      // Invalid or unreadable records must never grant access.
    }
  }
  return {
    read,
    list() {
      return readdirSync(directory).filter(file => file.endsWith('.json'))
        .map(file => read(file.slice(0, -5))).filter(Boolean);
    },
    add(record) {
      writeFileSync(path(record.id), JSON.stringify(schema.parse(record)), { flag: 'wx', mode: 0o600 });
    },
    remove(id) {
      try {
        unlinkSync(path(id));
        return true;
      } catch {
        return false;
      }
    }
  };
}

// The listening socket acts as a lease. All sessions publish only their own
// temporary endpoint. If the directory owner exits another session takes over.
function serveDirectory(port, respond) {
  let server;
  let retry;
  function listen() {
    server = localSocketServer(port, 2048);
    server.on('error', error => {
      server.close();
      if (error.code !== 'EADDRINUSE') console.error('Discovery unavailable:', error.code);
      retry = setTimeout(listen, 1000).unref();
    });
    server.on('connection', socket => {
      const deadline = setTimeout(() => socket.terminate(), 5000);
      socket.on('error', () => socket.terminate());
      socket.once('close', () => clearTimeout(deadline));
      socket.once('message', (data, binary) => {
        if (binary) return socket.terminate();
        try {
          const result = respond(discover.parse(JSON.parse(data.toString())));
          if (!result) return socket.terminate();
          socket.send(JSON.stringify(result));
          socket.close();
        } catch {
          socket.terminate();
        }
      });
    });
  }
  listen();
  return () => {
    clearTimeout(retry);
    for (const socket of server.clients) socket.terminate();
    server.close();
  };
}

export function createTrust(port) {
  const directory = process.env.CLIPPENDENCE_HOME || (process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Clippendence Day', 'state')
    : join(homedir(), '.clippendence-day'));
  const discoveryPort = z.int().min(1).max(65535).parse(Number(process.env.CLIPPENDENCE_DISCOVERY_PORT || 43218));
  const sessions = records(join(directory, 'sessions'), sessionRecord);
  const devices = records(join(directory, 'devices'), deviceRecord);
  const id = randomUUID();
  function available() {
    return sessions.list().filter(({ pid, id }) => {
      try {
        process.kill(pid, 0); // Test for existence without sending a signal.
        return true;
      } catch (error) {
        if (error.code === 'ESRCH') sessions.remove(id);
        return false;
      }
    }).map(({ id, group, name, port }) => ({ id, group, name, port }));
  }

  // Losing a selected session must not silently redirect its documents
  // to an overlapping session that was never selected.
  const group = available()[0]?.group || randomUUID();
  const session = { id, group, name: 'Codex ' + id.slice(0, 8).toUpperCase(), port };
  sessions.add({ ...session, pid: process.pid });

  const list = () => devices.list().map(({ id, name }) => ({ id, name }));
  const stop = serveDirectory(discoveryPort, ({ deviceId, nonce, proof }) => {
    const device = devices.read(deviceId);
    if (!verified(device, ['discover', deviceId, nonce], proof)) return;
    const sessions = available();
    const names = list();
    return {
      type: 'sessions', nonce, sessions, devices: names,
      proof: sign(device, ['sessions', nonce, sessions, names])
    };
  });

  return {
    session, discoveryPort, list,
    has: deviceId => Boolean(devices.read(deviceId)),
    remove: devices.remove,
    remember(name) {
      const device = { id: randomUUID(), key: randomBytes(32).toString('hex'), name };
      devices.add(device);
      return device;
    },
    challenge(message) {
      const { deviceId, nonce } = hello.parse(message);
      const device = devices.read(deviceId);
      if (!device) return;
      const challenge = randomBytes(16).toString('hex');
      const identity = [deviceId, session.id, nonce, challenge];
      return {
        deviceId,
        response: {
          type: 'challenge', sessionId: session.id, nonce, challenge,
          proof: sign(device, ['server', ...identity])
        },
        verify({ editor, label, proof }) {
          return verified(devices.read(deviceId), ['resume', ...identity, editor, label], proof);
        }
      };
    },
    forget(message) {
      const { deviceId, targetId, nonce, proof } = forget.parse(message);
      return verified(devices.read(deviceId), ['forget', deviceId, targetId, nonce], proof) &&
        devices.remove(targetId);
    },
    close() {
      sessions.remove(id);
      stop();
    }
  };
}
