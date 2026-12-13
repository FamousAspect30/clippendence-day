window.clipLink = (() => {
  const database = "clippendence-day-v2";
  const store = "devices";
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const isPort = port => Number.isInteger(port) && port > 0 && port <= 65535;
  const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
  const encode = text => new TextEncoder().encode(text);
  let db;

  // Only the non-exportable CryptoKey is stored here. Other panels can use
  // the device ID to sign requests without copying the key into preferences.
  async function init() {
    try {
      if (db) return true;
      if (!window.crypto?.subtle || !window.indexedDB || typeof TextEncoder !== "function") return false;
      return await new Promise(resolve => {
        const open = window.indexedDB.open(database, 1);
        const timer = setTimeout(() => resolve(false), 5000);
        open.onupgradeneeded = () => open.result.createObjectStore(store);
        open.onerror = open.onblocked = () => {
          clearTimeout(timer);
          resolve(false);
        };
        open.onsuccess = () => {
          clearTimeout(timer);
          db = open.result;
          db.onversionchange = () => {
            db.close();
            db = null;
          };
          resolve(true);
        };
      });
    } catch {
      return false;
    }
  }

  // Wait for the transaction to commit, not just for its first request.
  function access(mode, action) {
    return new Promise((resolve, reject) => {
      if (!db) throw new Error("Local pairing storage is unavailable.");
      const transaction = db.transaction(store, mode);
      const request = action(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(new Error("Could not access the saved pairing."));
    });
  }

  function bytes(value) {
    if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) {
      throw new Error("Invalid pairing proof.");
    }
    return Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
  }

  async function save({ device, discoveryPort }) {
    if (!uuid.test(device?.id) || typeof device.name !== "string" || !isPort(discoveryPort)) {
      throw new Error("The server did not return a remembered pairing.");
    }
    const key = await window.crypto.subtle.importKey(
      "raw", bytes(device.key), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]
    );
    await access("readwrite", devices => devices.put(key, device.id));
    return { id: device.id, name: device.name, discoveryPort };
  }

  async function load(device) {
    const key = await access("readonly", devices => devices.get(device.id));
    if (!key) throw new Error("This computer needs a new pairing code.");
    return key;
  }

  const erase = id => access("readwrite", devices => devices.delete(id));
  const digest = async value => hex(await window.crypto.subtle.digest("SHA-256", encode(value)));
  const nonce = () => hex(window.crypto.getRandomValues(new Uint8Array(16)));
  const sign = async (key, fields) =>
    hex(await window.crypto.subtle.sign("HMAC", key, encode(JSON.stringify(fields))));
  const verify = (key, fields, proof) =>
    window.crypto.subtle.verify("HMAC", key, bytes(proof), encode(JSON.stringify(fields)));

  function socket(port) {
    if (!isPort(port)) throw new Error("Invalid local server port.");
    return new WebSocket("ws://127.0.0.1:" + port);
  }

  // Each handshake step consumes exactly one response. The panel takes over
  // the same open channel for document requests once pairing succeeds.
  function exchange(client, message) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail("Local connection timed out."), 8000);
      function clear() {
        clearTimeout(timer);
        client.removeEventListener("open", send);
        client.removeEventListener("message", receive);
        client.removeEventListener("close", closed);
        client.removeEventListener("error", closed);
      }
      function fail(reason) {
        clear();
        client.close();
        reject(new Error(reason));
      }
      function closed() { fail("Waiting for a local MCP client. Check the server settings or pairing if this continues."); }
      function send() {
        try { client.send(JSON.stringify(message)); } catch { closed(); }
      }
      function receive(event) {
        try {
          const response = JSON.parse(event.data);
          clear();
          resolve(response);
        } catch {
          fail("Invalid reply from the local server.");
        }
      }
      client.addEventListener("message", receive);
      client.addEventListener("close", closed);
      client.addEventListener("error", closed);
      if (client.readyState === WebSocket.OPEN) send();
      else if (client.readyState === WebSocket.CONNECTING) client.addEventListener("open", send);
      else closed();
    });
  }

  async function oneShot(port, message) {
    const client = socket(port);
    try { return await exchange(client, message); } finally { client.close(); }
  }

  async function discover(device) {
    const key = await load(device);
    const token = nonce();
    const response = await oneShot(device.discoveryPort, {
      type: "discover", deviceId: device.id, nonce: token,
      proof: await sign(key, ["discover", device.id, token])
    });
    const { sessions, devices } = response;
    if (response.type !== "sessions" || response.nonce !== token ||
        !Array.isArray(sessions) || !Array.isArray(devices) ||
        !await verify(key, ["sessions", token, sessions, devices], response.proof)) {
      throw new Error("Could not verify the list of local MCP clients.");
    }
    return { sessions, devices };
  }

  async function resume(client, device, session, editor, label, permitted) {
    try {
      const token = nonce();
      const [reply, key] = await Promise.all([
        exchange(client, { type: "hello", deviceId: device.id, nonce: token }), load(device)
      ]);
      const identity = [device.id, session.id, token, reply.challenge];
      // Never reveal the file name until this exact session proves its identity.
      if (reply.type !== "challenge" || reply.sessionId !== session.id || reply.nonce !== token ||
          !/^[a-f0-9]{32}$/.test(reply.challenge) ||
          !await verify(key, ["server", ...identity], reply.proof)) {
        throw new Error("Could not verify the local MCP client.");
      }
      const proof = await sign(key, ["resume", ...identity, editor, label]);
      if (!permitted()) throw new Error("Sharing stopped.");
      const result = await exchange(client, { type: "resume", editor, label, proof });
      if (result.type !== "paired" || !uuid.test(result.id) || result.session?.id !== session.id) {
        throw new Error("Could not reconnect to the local MCP client.");
      }
      return result;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  async function forget(device, targetId, port) {
    const token = nonce();
    const response = await oneShot(port, {
      type: "forget", deviceId: device.id, targetId, nonce: token,
      proof: await sign(await load(device), ["forget", device.id, targetId, token])
    });
    if (response.type !== "forgotten" || response.targetId !== targetId) {
      throw new Error("Could not revoke this pairing.");
    }
  }

  return { init, save, discover, resume, forget, socket, exchange, erase, digest };
})();
