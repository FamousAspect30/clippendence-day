(() => {
  const plugin = window.Asc.plugin;
  const { t, init } = window.clipI18n;
  const names = { word: "Document", cell: "Spreadsheet", slide: "Presentation", pdf: "PDF" };
  const byId = id => document.getElementById(id);
  const link = window.clipLink;
  const profileKey = "clippendence-day.profile.v2";
  const policies = {
    manual: "Choose Share this file for each file you want to share.",
    automatic: "Share all open and newly opened files. Excluded files stay private.",
    private: "All files stay disconnected until you change this setting."
  };
  let profile;
  let exclusionKey;
  let autoEligible = false;
  let excluded = false;
  let manual = false;
  let stopped = false;
  // All clients share one editor. Keep only one operation in flight.
  const connections = new Map();
  const view = window.clipPanelView;
  function liveCount() {
    let count = 0;
    for (const peer of connections.values()) if (peer.ready) count++;
    return count;
  }
  let poll;
  let refreshing;
  let closed = false;
  let editor;
  let busy = false;

  function status(message, error = false, values) {
    byId("status").textContent = t(message, values);
    byId("status").classList.toggle("error", error);
  }

  byId("preview").onclick = async () => {
    if (!editor || connections.size || busy) return;
    busy = true;
    view.clearPreview();
    byId("connect").disabled = true;
    byId("preview").disabled = true;
    status("Reading selection…");
    try {
      const selection = await window.clipEditor.readSelection();
      view.preview(editor, selection);
      status("");
    } catch (error) {
      status(error.message, true);
    } finally {
      busy = false;
      render();
    }
  };

  function readProfile() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(profileKey));
      if (!saved?.device?.id || !Object.hasOwn(policies, saved.mode)) return null;
      // Pre-direct-edit profiles paired for review only. Keep that distinction.
      if (saved.directEdits !== true || Object.hasOwn(saved, "target")) {
        const mode = saved.mode === "private" ? "private" : "manual";
        return { device: saved.device, mode, paused: Boolean(saved.paused), directEdits: true };
      }
      // Manual was the default in 0.4–0.11. A new explicit Manual choice
      // survives reloads and other panels changing unrelated preferences.
      if (saved.mode === "manual" && !saved.manualByChoice) saved.mode = "automatic";
      return saved;
    } catch { /* No storage gives one-time pairing only. */ }
    return null;
  }

  function isExcluded() {
    try { return Boolean(exclusionKey && window.localStorage.getItem(exclusionKey)); }
    catch { return true; }
  }

  const enabled = p => p && p.mode !== "private" && !p.paused;
  const wanted = p => enabled(p) && !stopped && (manual || (p.mode === "automatic" && autoEligible));

  // Check the profile at request time even if a hidden panel has not yet
  // received the storage event from another document.
  function permitted() {
    if (closed || isExcluded()) return false;
    const latest = readProfile();
    if (!profile) return !latest && liveCount() > 0;
    return latest?.device.id === profile.device.id && wanted(latest);
  }

  function showDevices(devices) {
    const select = byId("devices");
    const selected = select.value;
    const items = devices.map(device => {
      const option = document.createElement("option");
      option.value = device.id;
      option.textContent = device.name + " · " + device.id.slice(0, 8) +
        (device.id === profile?.device.id ? " " + t("(this computer)") : "");
      return option;
    });
    select.replaceChildren(...items);
    select.value = items.find(item => item.value === selected)?.value ||
      items.find(item => item.value !== profile?.device.id)?.value || items[0]?.value || "";
    select.onchange();
  }

  function render() {
    const clients = [];
    let mismatch = false;
    for (const peer of connections.values()) {
      if (!peer.ready) continue;
      clients.push(peer.name);
      if (peer.version !== window.clipVersion) mismatch = true;
    }
    const paired = clients.length > 0;
    const connecting = connections.size > 0 && !paired;
    const pending = Boolean(wanted(profile) && !excluded && !paired);
    view.connections({ clients, mismatch, connecting, pending, excluded,
      mode: profile?.mode, paused: profile?.paused });
    for (const id of ["preferences", "manage", "pause"]) byId(id).hidden = !profile;
    byId("onboarding").hidden = paired || Boolean(profile);
    byId("unshared").hidden = paired;
    byId("connected").hidden = !paired;
    byId("disconnect").hidden = !paired && !pending;
    byId("pair").hidden = Boolean(profile);
    byId("share").hidden = !profile || pending;
    byId("share").disabled = !enabled(profile) || excluded || connecting || busy;
    byId("connect").disabled = byId("preview").disabled = connecting || busy || !editor;
    byId("label").disabled = connecting;
    if (!profile) return;
    byId("mode").value = profile.mode;
    byId("policy").textContent = t(policies[profile.mode]);
    byId("pause").textContent = t(profile.paused ? "Resume sharing" : "Pause all sharing");
    byId("exclude").disabled = !exclusionKey;
    byId("exclude").checked = excluded;
    byId("thisDevice").textContent = profile.device.name + " · " + profile.device.id.slice(0, 8);
    if (!exclusionKey) {
      byId("explanation").textContent = t("No filename was detected. Use Stop sharing to disconnect this file.");
    }
  }

  function disconnect(message, error = false) {
    for (const { socket } of connections.values()) socket.close();
    connections.clear();
    status(message, error);
    render();
  }

  plugin.init = async () => {
    if (editor) return;
    init();
    byId("version").textContent = window.clipVersion;
    if (/^https?:$/.test(window.location?.protocol)) {
      byId("pair").hidden = true;
      byId("diagnose").disabled = true;
      return status("The desktop app is required.",true);
    }
    const type = plugin.info.editorSubType === "pdf" ? "pdf" : plugin.info.editorType;
    if (!Object.hasOwn(names, type)) return status("Unsupported editor.", true);
    editor = type;
    byId("editor").textContent = t(names[editor]);
    const readOnly = byId("readOnly");
    readOnly.checked = readOnly.disabled = Boolean(plugin.info.isViewMode);
    readOnly.onchange = () => view.describeAccess(editor, readOnly.checked);
    readOnly.onchange();

    const [name, storage] = await Promise.all([window.clipEditor.filename(), link.init()]);
    // Untitled files need distinct labels but have no stable identity for an exclusion.
    byId("label").value = name || t("Untitled {editor} {id}", {
      editor: t(names[editor]),
      id: window.crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, "0")
    });
    let remember = storage;
    try {
      if (storage) {
        window.localStorage.setItem(profileKey + ".check", "1");
        window.localStorage.removeItem(profileKey + ".check");
        if (name) exclusionKey = profileKey + ".exclude." + await link.digest(editor + "/" + name.toLowerCase());
        autoEligible = true;
      }
    } catch { remember = false; }
    byId("remember").disabled = !remember;
    byId("storageNotice").hidden = remember;
    byId("remember").checked = remember;
    byId("remember").onchange();
    status("");
    if (closed) return;
    window.addEventListener("storage", event => {
      if (!event.key || event.key === profileKey || event.key === exclusionKey) sync();
    });
    // Discover late arrivals even while other MCP clients are connected.
    poll = setInterval(() => sync(wanted(profile) && !excluded), 3500);
    await sync(true);
  };

  async function handle(connection, request) {
    if (!active(connection)) return;
    if (!permitted()) return disconnect("Sharing stopped.");
    const response = { type: "result", requestId: request.requestId };
    if (busy) {
      response.error = "Editor is busy. Try again.";
    } else {
      busy = true;
      try {
        const connected = () => active(connection) && connection.socket.readyState === WebSocket.OPEN && permitted();
        const { result, message, values } = await window.clipDispatch(request, connected);
        response.result = result;
        status(message, false, values);
      } catch (err) {
        response.error = err.message;
        status(response.error, true);
      } finally {
        busy = false;
        render();
      }
    }
    view.record(connection.name, request.action, !response.error);
    if (!active(connection)) return;
    if (!permitted()) return disconnect("Sharing stopped.");
    if (connection.socket.readyState === WebSocket.OPEN) {
      connection.socket.send(JSON.stringify(response));
    }
  }

  function saveProfile(next) {
    const saved = { ...next, directEdits: true };
    if (saved.mode === "manual") saved.manualByChoice = true;
    else delete saved.manualByChoice;
    window.localStorage.setItem(profileKey, JSON.stringify(saved));
  }

  function update(change) {
    try {
      const current = readProfile();
      if (current && profile?.device.id === current.device.id) saveProfile({ ...current, ...change });
      return sync(true);
    } catch {
      stopped = true;
      disconnect("Cannot save preferences. Sharing stopped for this file.", true);
    }
  }

  async function sync(force = false) {
    if (closed) return;
    const next = readProfile();
    const blocked = isExcluded();
    const changed = JSON.stringify(next) !== JSON.stringify(profile) || blocked !== excluded;
    if (!force && !changed) return;
    const changedDevice = next?.device.id !== profile?.device.id;
    if (changedDevice || next?.mode === "private" || blocked) manual = false;
    if (changedDevice) stopped = false;
    excluded = blocked;
    profile = next;
    if (changedDevice) showDevices([]);
    if (changedDevice || (connections.size && profile && !permitted())) disconnect("");
    if (changed) status("");
    if (excluded) status("Excluded from sharing.");
    if (profile?.paused) status("Sharing paused in all files.");
    render();
    if (!profile) return;
    if (refreshing) {
      await refreshing;
      if (!closed && changed) return sync(true);
      return;
    }
    refreshing = refresh(profile.device);
    try { await refreshing; } finally { refreshing = null; }
  }

  async function refresh(device) {
    try {
      const directory = await link.discover(device);
      if (closed || profile?.device.id !== device.id) return;
      showDevices(directory.devices);
      if (!permitted()) return;
      // An unavailable peer must not delay or disconnect healthy siblings.
      const missing = directory.sessions.filter(peer => !connections.has(peer.id));
      await Promise.all(missing.map(peer => connect(peer)));
    } catch (error) {
      // The process serving discovery can exit while other clients stay
      // active. Retry discovery on the next tick without dropping their work.
      if (!closed && profile?.device.id === device.id && !liveCount() && permitted()) {
        status(error.message, true);
      }
    }
  }

  function active(connection) {
    return connections.get(connection.id) === connection;
  }

  function lost(connection, message, error = false) {
    if (!active(connection)) return;
    connections.delete(connection.id);
    if (!liveCount()) status(message, error);
    render();
  }

  async function connect(peer, pairing) {
    if (closed || !editor || (pairing && (profile || connections.size || busy))) return;
    if (!pairing && (connections.has(peer.id) || !permitted())) return;
    const label = byId("label").value.trim();
    if (!label) return status("Enter a name for this file.", true);
    view.clearPreview();
    if (!liveCount()) status("Connecting…");
    const connection = { id: peer.id ?? Symbol("pairing"), ready: false };
    try {
      const socket = connection.socket = link.socket(peer.port);
      connections.set(connection.id, connection);
      render();
      const result = pairing
        ? await link.exchange(socket, { type: "pair", code: pairing.code, label, editor,
          ...(pairing.remember ? { remember: true, deviceName: byId("deviceName").value.trim() || "ONLYOFFICE Desktop" } : {}) })
        : await link.resume(socket, profile.device, peer, editor, label,
            () => active(connection) && permitted());
      if (!active(connection)) return;
      if (result.type !== "paired" || !result.id) throw new Error("Pairing failed. Request a new code.");
      if (pairing?.remember) {
        const device = await link.save(result);
        if (!active(connection)) return;
        if (readProfile()) throw new Error("A different file already paired this computer.");
        saveProfile({ device, mode: "automatic", paused: false });
        profile = readProfile();
        if (!profile) throw new Error("Could not save the pairing.");
        connections.delete(connection.id);
        connection.id = result.session.id;
        connections.set(connection.id, connection);
        manual = false;
        stopped = false;
      }
      if (socket.readyState !== WebSocket.OPEN) throw new Error("Client disconnected.");
      connection.name = String(result.client || result.session?.name || "MCP").slice(0,48);
      connection.version = result.version;
      connection.ready = true;
      if (!permitted()) return disconnect("Sharing stopped.");
      socket.onclose = event => {
        if (!active(connection)) return;
        if (event.code === 4001 && profile) return clearDevice(profile.device, "Pairing revoked.");
        lost(connection, profile ? "Waiting for a local MCP client…" : "Connection closed.");
      };
      socket.onmessage = event => {
        if (!active(connection)) return;
        let message;
        try { message = JSON.parse(event.data); }
        catch { return socket.close(); }
        if (message?.type === "request") handle(connection, message);
      };
      byId("file").textContent = label;
      render();
      if (liveCount() === 1) status("Connected. Waiting for a request.");
      if (pairing?.remember) await sync(true);
    } catch (error) {
      connection.socket?.close();
      if (!connection.socket) {
        if (!liveCount()) status(error.message, true);
      } else {
        lost(connection, error.message, true);
      }
    }
  }

  byId("remember").onchange = () => {
    byId("devicePreferences").hidden = byId("deviceNameLabel").hidden = byId("deviceName").hidden = !byId("remember").checked;
  };
  byId("pair").onsubmit = event => {
    event.preventDefault();
    if (profile || connections.size || busy) return;
    const code = byId("code").value.trim();
    const match = /^(\d{1,5})-[a-f0-9]{24}$/.exec(code);
    if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) {
      return status("Enter a valid pairing code.", true);
    }
    if (isExcluded()) return status("This file is excluded. Pair from another file.", true);
    byId("code").value = "";
    return connect({ port: Number(match[1]) }, { code, remember: byId("remember").checked });
  };
  byId("share").onclick = () => {
    if (!enabled(profile) || excluded || busy) return;
    if (!byId("label").value.trim()) return status("Enter a name for this file.", true);
    stopped = false;
    manual = true;
    return sync(true);
  };
  byId("pause").onclick = () => update({ paused: !profile.paused });
  byId("mode").onchange = () => update({ mode: byId("mode").value });
  byId("exclude").onchange = () => {
    if (!exclusionKey) return;
    try {
      if (byId("exclude").checked) window.localStorage.setItem(exclusionKey, "1");
      else window.localStorage.removeItem(exclusionKey);
    } catch {
      stopped = true;
      return disconnect("Could not save the exclusion. Sharing stopped for this file.", true);
    }
    return sync(true);
  };
  byId("refresh").onclick = () => sync(true);
  byId("diagnose").onclick = async () => {
    const button = byId("diagnose");
    const device = readProfile()?.device;
    const check = { ready: Boolean(editor), remembered: Boolean(device) };
    button.disabled = true;
    try {
      if (device) check.found = (await link.discover(device)).sessions.length;
    } catch {
      // Discovery can be temporarily offline while existing clients still work.
      check.failed = true;
    } finally {
      button.disabled = false;
      view.diagnostics({ ...check, live: liveCount() });
    }
  };

  plugin.onTranslate = () => {
    init();
    if (!editor) return;
    byId("editor").textContent = t(names[editor]);
    byId("readOnly").onchange();
    render();
  };
  function theme(value) {
    if (!document.documentElement) return;
    const dark = value?.type ? /dark/i.test(value.type) : window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }
  plugin.onThemeChanged = theme;
  theme(plugin.info?.theme);
  byId("devices").onchange = () => {
    const target = byId("devices").value;
    byId("revoke").disabled = !target || target === profile?.device.id;
  };

  async function clearDevice(device, message) {
    if (readProfile()?.device.id === device.id) window.localStorage.removeItem(profileKey);
    disconnect(message);
    await sync();
    try { await link.erase(device.id); } catch { status("Could not erase the local key.", true); }
  }

  async function revoke(id) {
    if (!profile || !id) return;
    const device = profile.device;
    const self = id === device.id;
    let error;
    try {
      const directory = await link.discover(device);
      await link.forget(device, id, directory.sessions[0].port);
    } catch {
      error = "Could not reach the server. Ask a local MCP client to call forget_device to finish revocation.";
    }
    if (self) return clearDevice(device, error || "This computer was forgotten.");
    status(error || "Device revoked.", Boolean(error));
    await sync(true);
  }
  byId("revoke").onclick = () => revoke(byId("devices").value);
  byId("forget").onclick = () => revoke(profile?.device.id);

  byId("disconnect").onclick = () => {
    manual = false;
    stopped = true;
    disconnect("Stopped sharing this file.");
  };
  function close() {
    closed = true;
    clearInterval(poll);
    disconnect("");
  }
  window.addEventListener("pagehide", close);
  plugin.button = () => {
    close();
    plugin.executeCommand("close", "");
  };
})();
