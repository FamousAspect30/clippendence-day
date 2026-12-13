(() => {
  const plugin = window.Asc.plugin;
  const { t, init } = window.clipI18n;
  const names = { word: "Document", cell: "Spreadsheet", slide: "Presentation", pdf: "PDF" };
  const byId = id => document.getElementById(id);
  const link = window.clipLink;
  const profileKey = "clippendence-day.profile.v2";
  const policies = {
    manual: "Choose Share this file for each file you want to share.",
    automatic: "Share all open and newly opened files with detected names. Excluded files stay private.",
    private: "All files stay disconnected until you change this setting."
  };
  let profile;
  let exclusionKey;
  let excluded = false;
  let manual = false;
  let stopped = false;
  // All clients share one editor. Keep only one operation in flight.
  const connections = new Map();
  const liveCount = () => [...connections.values()].filter(c => c.ready).length;
  const events = [];
  const actionNames = {
    read_selection: "Read selection", list_form_fields: "Read field names",
    read_range: "Read range", set_hyperlink: "Set hyperlink",
    insert_columns: "Insert columns", write_text: "Write text"
  };
  function record(client, action, ok) {
    if (!Object.hasOwn(actionNames, action)) return;
    const item = document.createElement("li");
    item.textContent = [new Date().toLocaleTimeString(), client, t(actionNames[action]),
      t(ok ? "Completed" : "Unconfirmed")].join(" · ");
    byId("emptyActivity").hidden = true;
    events.unshift(item);
    if (events.length > 30) events.pop();
    byId("events").replaceChildren(...events);
  }
  byId("clearHistory").onclick = () => {
    byId("emptyActivity").hidden = false;
    events.length = 0;
    byId("events").replaceChildren();
  };
  let poll;
  let refreshing;
  let closed = false;
  let editor;
  let busy = false;

  function status(message, error = false) {
    byId("status").textContent = t(message);
    byId("status").classList.toggle("error", error);
  }

  function clearPreview() {
    byId("snapshot").hidden = true;
    byId("where").textContent = "";
    byId("sample").textContent = "";
  }

  byId("preview").onclick = async () => {
    if (!editor || connections.size || busy) return;
    busy = true;
    clearPreview();
    byId("connect").disabled = true;
    byId("preview").disabled = true;
    status("Reading selection…");
    try {
      const selection = await window.clipEditor.readSelection();
      const cells = selection.values;
      let text = selection.text;
      if (editor === "cell") {
        text = Array.isArray(cells)
          ? cells.map(row => Array.isArray(row) ? row.join("\t") : row).join("\n")
          : String(cells ?? "");
      }
      byId("where").textContent = editor === "cell"
        ? selection.sheet + " · " + selection.address
        : t("Selected text");
      const more = selection.truncated || text.length > 600;
      byId("sample").textContent = (text.slice(0, 600) || t("(empty)")) + (more ? "…" : "");
      byId("snapshot").hidden = false;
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
      // Older profiles allowed automatic sharing for review only. Keep the
      // pairing, pause and exclusions, but require a new choice of Automatic.
      if (saved.directEdits !== true || Object.hasOwn(saved, "target")) {
        const mode = saved.mode === "private" ? "private" : "manual";
        return { device: saved.device, mode, paused: Boolean(saved.paused), directEdits: true };
      }
      return saved;
    } catch { /* No storage gives one-time pairing only. */ }
    return null;
  }

  function isExcluded() {
    try { return Boolean(exclusionKey && window.localStorage.getItem(exclusionKey)); }
    catch { return true; }
  }

  const enabled = p => p && p.mode !== "private" && !p.paused;
  const wanted = p => enabled(p) && !stopped && (manual || (p.mode === "automatic" && exclusionKey));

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
    const count = liveCount();
    const paired = count > 0;
    const connecting = connections.size > 0 && !paired;
    const pending = Boolean(wanted(profile) && !excluded && !paired);
    byId("indicator").textContent = paired ? t(count === 1 ? "Sharing with {count} client" : "Sharing with {count} clients",{count}) : t(
      profile?.paused ? "Paused" : profile?.mode === "private" ? "Private" :
      excluded ? "Excluded" : connecting ? "Connecting…" : pending ? "Waiting for a client" : "Local only");
    byId("indicator").classList.toggle("live", paired);
    for (const id of ["preferences", "manage", "pause"]) byId(id).hidden = !profile;
    byId("onboarding").hidden = paired || Boolean(profile);
    if (paired && byId("diagnostics").textContent.includes(t("Pair this computer to check discovery."))) {
      byId("diagnostics").hidden = true;
    }
    byId("mismatch").hidden = ![...connections.values()].some(c => c.ready && c.version !== window.clipVersion);
    byId("unshared").hidden = paired;
    byId("connected").hidden = !paired;
    if (!paired && !pending) byId("diagnostics").hidden = true;
    byId("clients").textContent = [...connections.values()].filter(c => c.ready).map(c => c.name).join(", ");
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
      byId("explanation").textContent = t("No filename was detected. Enter a name and share manually.");
    }
  }

  function disconnect(message, error = false) {
    for (const { socket } of connections.values()) socket.close();
    connections.clear();
    byId("allowFields").checked = false;
    byId("allowRanges").checked = false;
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
    byId("fields").hidden = editor !== "word" && editor !== "pdf";
    byId("ranges").hidden = editor !== "cell";
    byId("allowRanges").checked = false;
    const read = editor === "cell"
      ? "Clients can read the selected range, including hidden cells. Other ranges require the checkbox below."
      : "Clients can read selected text.";
    const write = editor === "cell"
      ? "They can write cells, insert columns and add hyperlinks."
      : "They can replace selected text or insert text at the cursor.";
    const readOnly = byId("readOnly");
    readOnly.checked = readOnly.disabled = Boolean(plugin.info.isViewMode);
    readOnly.onchange = () => {
      byId("scope").textContent = byId("access").textContent = t(read) + " " + (readOnly.checked
        ? t("This file is read-only.")
        : t(write) + " " + t("Edits apply immediately using the existing formatting."));
    };
    readOnly.onchange();

    const [name, storage] = await Promise.all([window.clipEditor.filename(), link.init()]);
    byId("label").value = name;
    let remember = storage;
    try {
      if (storage) {
        window.localStorage.setItem(profileKey + ".check", "1");
        window.localStorage.removeItem(profileKey + ".check");
        if (name) exclusionKey = profileKey + ".exclude." + await link.digest(editor + "/" + name.toLowerCase());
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
        if (byId("readOnly").checked && ["write_text","set_hyperlink","insert_columns"].includes(request.action)) {
          throw new Error("This file is read-only.");
        }
        switch (request.action) {
          case "read_selection":
            response.result = await window.clipEditor.readSelection();
            status("Shared the current selection.");
            break;
          case "read_range":
          case "insert_columns":
          case "set_hyperlink": {
            const write = request.action !== "read_range";
            if (!write && (byId("ranges").hidden || !byId("allowRanges").checked)) {
              throw new Error("Enable “Share any range” in the workbook sidebar first.");
            }
            if (write && plugin.info.isViewMode) throw new Error("This file is read-only in viewer mode.");
            const result = await window.clipEditor.sheetAction(request.action, request.target,
              () => active(connection) && connection.socket.readyState === WebSocket.OPEN && permitted() &&
                (request.action === "read_range" || !byId("readOnly").checked));
            if (!write && !byId("allowRanges").checked) throw new Error("Range sharing stopped.");
            if (write && result?.applied !== true) throw new Error("Check the sheet before retrying the edit.");
            response.result = result;
            if (!write) status(t("Shared {sheet} {address}.", result));
            else status(request.action === "insert_columns" ? "Inserted columns." : "Added a hyperlink.");
            break;
          }
          case "list_form_fields":
            if (byId("fields").hidden || !byId("allowFields").checked) {
              throw new Error("Enable form field sharing in the sidebar first.");
            }
            response.result = await window.clipEditor.listFields();
            if (!byId("allowFields").checked) throw new Error("Field sharing stopped.");
            status("Shared form field names and types.");
            break;
          case "write_text": {
            if (plugin.info.isViewMode) throw new Error("This file is read-only in viewer mode.");
            if (typeof request.text !== "string" || !request.text || request.text.length > 8000) {
              throw new Error("Provide 1 to 8,000 characters of plain text.");
            }
            const result = await window.clipEditor.writeText(request.text, request.target,
              () => active(connection) && connection.socket.readyState === WebSocket.OPEN && permitted() &&
                (request.action === "read_range" || !byId("readOnly").checked));
            if (result?.applied !== true) throw new Error("Check the editor before retrying the edit.");
            response.result = result;
            status("Applied the edit using the existing formatting.");
            break;
          }
          default:
            throw new Error("Unsupported action.");
        }
      } catch (err) {
        response.error = err.message;
        status(response.error, true);
      } finally {
        busy = false;
        render();
      }
    }
    record(connection.name, request.action, !response.error);
    if (!active(connection)) return;
    if (!permitted()) return disconnect("Sharing stopped.");
    if (connection.socket.readyState === WebSocket.OPEN) {
      connection.socket.send(JSON.stringify(response));
    }
  }

  function saveProfile(next) {
    window.localStorage.setItem(profileKey, JSON.stringify({ ...next, directEdits: true }));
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
    if (!liveCount()) {
      byId("allowFields").checked = false;
      byId("allowRanges").checked = false;
      status(message, error);
    }
    render();
  }

  async function connect(peer, pairing) {
    if (closed || !editor || (pairing && (profile || connections.size || busy))) return;
    if (!pairing && (connections.has(peer.id) || !permitted())) return;
    const label = byId("label").value.trim();
    if (!label) return status("Enter a name for this file.", true);
    clearPreview();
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
        saveProfile({ device, mode: "manual", paused: false });
        profile = readProfile();
        if (!profile) throw new Error("Could not save the pairing.");
        connections.delete(connection.id);
        connection.id = result.session.id;
        connections.set(connection.id, connection);
        manual = true;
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
    const report = byId("diagnostics");
    const lines = [t("Connection check"), editor ? t("Editor ready") : t("Waiting for ONLYOFFICE…")];
    const button = byId("diagnose");
    button.disabled = true;
    try {
      const device = readProfile()?.device;
      if (!device) {
        lines.push(t(liveCount() ? "Local clients found" : "Pair this computer to check discovery."));
      } else {
        const { sessions } = await link.discover(device);
        lines.push(sessions.length ? t("Local clients found") + " · " + sessions.length :
          t("No local client found. Start your assistant and check its MCP settings."));
      }
      if (!byId("mismatch").hidden) lines.push(t("Update both the plugin and server, then restart."));
    } catch {
      lines.push(liveCount() ? t(liveCount() === 1 ? "Sharing with {count} client" : "Sharing with {count} clients", {count:liveCount()}) :
        t("No local client found. Start your assistant and check its MCP settings."));
    } finally {
      report.textContent = lines.join("\n");
      report.hidden = false;
      button.disabled = false;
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
