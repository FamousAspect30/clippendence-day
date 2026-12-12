(() => {
  const plugin = window.Asc.plugin;
  const names = { word: "Document", cell: "Spreadsheet", slide: "Presentation", pdf: "PDF" };
  const byId = id => document.getElementById(id);
  const link = window.clipLink;
  const profileKey = "clippendence-day.profile.v2";
  const policies = {
    manual: "Choose Share this file for each file you want to share.",
    automatic: "All open and newly opened files with detected names share their selections on request. Excluded files stay private.",
    private: "All files stay disconnected until you change this setting."
  };
  let profile;
  let exclusionKey;
  let excluded = false;
  let manual = false;
  let stopped = false;
  let session;
  let sessions = [];
  let poll;
  let refreshing;
  let closed = false;
  let socket;
  let editor;
  let paired = false;
  let busy = false;

  function status(message, error = false) {
    byId("status").textContent = message;
    byId("status").classList.toggle("error", error);
  }

  function dismiss() {
    byId("draft").value = "";
    byId("suggestion").hidden = true;
  }

  function clearPreview() {
    byId("snapshot").hidden = true;
    byId("where").textContent = "";
    byId("sample").textContent = "";
  }

  byId("preview").onclick = async () => {
    if (!editor || socket || busy) return;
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
        : "Selected text";
      const more = selection.truncated || text.length > 600;
      byId("sample").textContent = (text.slice(0, 600) || "(empty)") + (more ? "…" : "");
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
      if (saved?.device?.id && Object.hasOwn(policies, saved.mode)) return saved;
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
    if (!profile) return paired && !closed;
    const p = readProfile();
    return !closed && p?.device.id === profile.device.id && wanted(p) &&
      !isExcluded() && session?.id === p.target;
  }

  function options(id, rows, selected, placeholder) {
    const items = rows.map(row => {
      const option = document.createElement("option");
      option.value = row.id;
      option.textContent = row.name;
      return option;
    });
    if (placeholder) {
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = placeholder;
      items.unshift(empty);
    }
    byId(id).replaceChildren(...items);
    byId(id).value = selected || items[0]?.value || "";
  }

  function render() {
    const waiting = Boolean(socket && !paired);
    const blocked = !enabled(profile) || excluded;
    byId("indicator").textContent = paired ? "Sharing" :
      profile?.paused ? "Paused" : profile?.mode === "private" ? "Private" :
      excluded ? "Excluded" : waiting ? "Connecting…" : "Local only";
    byId("indicator").classList.toggle("live", paired);
    for (const id of ["preferences", "manage", "pause"]) byId(id).hidden = !profile;
    byId("unshared").hidden = paired;
    byId("connected").hidden = !paired;
    byId("pair").hidden = Boolean(profile);
    byId("share").hidden = !profile;
    byId("share").disabled = blocked || waiting || busy || !session;
    byId("connect").disabled = byId("preview").disabled = waiting || busy || !editor;
    byId("label").disabled = waiting;
    if (!profile) return;
    byId("mode").value = profile.mode;
    byId("policy").textContent = policies[profile.mode];
    byId("pause").textContent = profile.paused ? "Resume sharing" : "Pause all sharing";
    byId("exclude").disabled = !exclusionKey;
    byId("exclude").checked = excluded;
    byId("thisDevice").textContent = profile.device.name + " · " + profile.device.id.slice(0, 8);
    if (!exclusionKey) {
      byId("explanation").textContent = "No filename was detected. Enter a name and share manually.";
    }
  }

  function disconnect(message, error = false) {
    const client = socket;
    socket = null;
    paired = false;
    busy = false;
    client?.close();
    dismiss();
    byId("allowFields").checked = false;
    byId("paste").disabled = false;
    status(message, error);
    render();
  }

  plugin.init = async () => {
    if (editor) return;
    const type = plugin.info.editorSubType === "pdf" ? "pdf" : plugin.info.editorType;
    if (!Object.hasOwn(names, type)) return status("Unsupported editor.", true);
    editor = type;
    byId("editor").textContent = names[editor];
    byId("fields").hidden = editor !== "word" && editor !== "pdf";
    const scope = editor === "cell"
      ? "The assistant can read the selected range, including hidden cells, while connected."
      : "The assistant can read the text you select while connected.";
    byId("scope").textContent = byId("access").textContent = scope;

    byId("paste").hidden = Boolean(plugin.info.isViewMode);
    byId("instruction").textContent = plugin.info.isViewMode
      ? "You can copy this suggestion in viewer mode."
      : "Check the current selection before pasting. Pasting may overwrite its contents.";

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
    poll = setInterval(() => sync(!socket && enabled(profile) &&
      !excluded && (wanted(profile) || !sessions.length)), 3500);
    await sync(true);
  };

  function stage(text) {
    if (typeof text !== "string" || !text || text.length > 8000) throw new Error("Invalid suggestion.");
    if (!byId("suggestion").hidden) throw new Error("Review the pending suggestion first.");
    byId("draft").value = text;
    byId("suggestion").hidden = false;
    return { staged: true, applied: false };
  }

  async function handle(client, request) {
    if (client !== socket || !permitted()) return disconnect("Sharing stopped.");
    const response = { type: "result", requestId: request.requestId };
    if (busy) {
      response.error = "Editor is busy. Try again.";
    } else {
      busy = true;
      try {
        switch (request.action) {
          case "read_selection":
            response.result = await window.clipEditor.readSelection();
            status("Shared the current selection.");
            break;
          case "list_form_fields":
            if (byId("fields").hidden || !byId("allowFields").checked) {
              throw new Error("Enable form field sharing in the sidebar first.");
            }
            response.result = await window.clipEditor.listFields();
            if (!byId("allowFields").checked) throw new Error("Field sharing stopped.");
            status("Shared form field names and types.");
            break;
          case "propose_text":
            response.result = stage(request.text);
            status("New suggestion for review.");
            break;
          default:
            throw new Error("Unsupported action.");
        }
      } catch (err) {
        response.error = err.message;
        status(response.error, true);
      } finally {
        if (socket === client) busy = false;
      }
    }
    if (socket !== client) return;
    if (!permitted()) return disconnect("Sharing stopped.");
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(response));
    }
  }

  function saveProfile(next) {
    window.localStorage.setItem(profileKey, JSON.stringify(next));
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
    if (changedDevice) {
      session = null;
      sessions = [];
      options("devices", []);
      options("sessions", [], "", "Looking for sessions…");
    }
    excluded = blocked;
    profile = next;
    if (socket && (changedDevice || (profile && !permitted()))) disconnect("Sharing stopped.");
    render();
    if (!profile) return;
    if (changed) status("");
    if (excluded) status("Excluded from sharing.");
    if (profile.paused) status("Sharing paused in all files.");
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
      sessions = directory.sessions;
      session = sessions.find(item => item.id === profile.target);
      const latest = readProfile();
      if (!session && latest?.device.id === device.id && latest.target === profile.target) {
        // Once we ask for a choice, closing one candidate isn't consent to
        // share with another. Only a fresh, unambiguous restart can reconnect.
        if (sessions.length > 1 && !latest.choose) {
          profile = { ...latest, choose: true };
          saveProfile(profile);
        } else if (sessions.length === 1 && !latest.choose && sessions[0].group !== latest.group) {
          session = sessions[0];
          profile = { ...latest, target: session.id, group: session.group };
          saveProfile(profile);
        }
      }
      options("sessions", sessions, session?.id, !session && "Choose a session");
      const devices = directory.devices.map(item => ({
        id: item.id, name: item.name + " · " + item.id.slice(0, 8) + (item.id === device.id ? " (this computer)" : "")
      }));
      options("devices", devices, devices.find(item => item.id !== device.id)?.id);
      byId("devices").onchange();
      render();
      if (!session) return status("Ask Codex for its session name, then choose it below.");
      if (!socket && wanted(profile) && !excluded) await connect();
    } catch (error) {
      if (!closed && profile?.device.id === device.id && !paired) {
        sessions = [];
        session = null;
        options("sessions", [], "", "Unavailable");
        render();
        status(error.message, true);
      }
    }
  }

  async function connect(pairing) {
    if (socket || closed || busy || !editor) return;
    const label = byId("label").value.trim();
    if (!label) return status("Enter a name for this file.", true);
    if (!pairing && (!session || !permitted())) return;
    clearPreview();
    status("Connecting…");
    let client;
    try {
      client = socket = link.socket(pairing ? pairing.port : session.port);
      render();
      const result = pairing
        ? await link.exchange(client, { type: "pair", code: pairing.code, label, editor,
          ...(pairing.remember ? { remember: true, deviceName: byId("deviceName").value.trim() || "ONLYOFFICE Desktop" } : {}) })
        : await link.resume(client, profile.device, session, editor, label);
      if (client !== socket) return;
      if (result.type !== "paired" || !result.id) throw new Error("Pairing failed. Request a new code.");
      if (pairing?.remember) {
        const device = await link.save(result);
        if (client !== socket) return;
        session = result.session;
        saveProfile({ device, target: session.id, group: session.group, mode: "manual", paused: false });
        profile = readProfile();
        if (!profile) throw new Error("Could not save the pairing.");
        manual = true;
        stopped = false;
      }
      if (profile && !permitted()) return disconnect("Sharing stopped.");
      if (client.readyState !== WebSocket.OPEN) throw new Error("Session disconnected.");
      paired = true;
      client.onclose = event => {
        if (client !== socket) return;
        if (event.code === 4001 && profile) return clearDevice(profile.device, "Pairing revoked.");
        disconnect(profile ? "Waiting for Codex to reconnect…" : "Connection closed.");
      };
      client.onmessage = event => {
        if (client !== socket) return;
        let message;
        try { message = JSON.parse(event.data); }
        catch { return disconnect("Invalid response from Codex.", true); }
        if (message?.type === "request") handle(client, message);
      };
      byId("file").textContent = label;
      render();
      status("Connected. Waiting for a request.");
      if (pairing?.remember) await sync(true);
    } catch (error) {
      if (client === socket || !socket) disconnect(error.message, true);
    }
  }

  byId("remember").onchange = () => {
    byId("deviceNameLabel").hidden = byId("deviceName").hidden = !byId("remember").checked;
  };
  byId("pair").onsubmit = event => {
    event.preventDefault();
    if (profile || socket || busy) return;
    const code = byId("code").value.trim();
    const match = /^(\d{1,5})-[a-f0-9]{24}$/.exec(code);
    if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) {
      return status("Enter a valid pairing code.", true);
    }
    if (isExcluded()) return status("This file is excluded. Pair from another file.", true);
    byId("code").value = "";
    return connect({ port: Number(match[1]), code, remember: byId("remember").checked });
  };
  byId("share").onclick = () => {
    if (!enabled(profile) || excluded || !session) return;
    stopped = false;
    manual = true;
    return connect();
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
  byId("sessions").onchange = () => {
    const target = byId("sessions").value;
    const selected = sessions.find(item => item.id === target);
    if (selected) return update({ target, group: selected.group, choose: false });
  };
  byId("refresh").onclick = () => sync(true);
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
      error = "Could not reach Codex. Use forget_device there to finish revocation.";
    }
    if (self) return clearDevice(device, error || "This computer was forgotten.");
    status(error || "Device revoked.", Boolean(error));
    await sync(true);
  }
  byId("revoke").onclick = () => revoke(byId("devices").value);
  byId("forget").onclick = () => revoke(profile?.device.id);

  byId("paste").onclick = async () => {
    if (!paired || !permitted() || busy || plugin.info.isViewMode || byId("suggestion").hidden) return;
    const client = socket;
    busy = true;
    byId("paste").disabled = true;
    try {
      const result = await window.clipEditor.paste(byId("draft").value);
      if (socket !== client) return;
      if (result === false) throw new Error();
      dismiss();
      status("Paste requested. Check the result in the editor.");
    } catch {
      if (socket === client) status("Check the editor before retrying. You can also copy the text.", true);
    } finally {
      if (socket === client) {
        busy = false;
        byId("paste").disabled = false;
      }
    }
  };
  byId("dismiss").onclick = dismiss;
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
