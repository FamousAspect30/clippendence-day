(() => {
  const plugin = window.Asc.plugin;
  const names = { word: "Document", cell: "Spreadsheet", slide: "Presentation", pdf: "PDF" };
  const byId = id => document.getElementById(id);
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
      byId("connect").disabled = false;
      byId("preview").disabled = false;
    }
  };

  function disconnect(message, error = false) {
    if (socket) socket.close();
    socket = null;
    paired = false;
    busy = false;
    dismiss();
    byId("allowFields").checked = false;
    byId("pair").hidden = false;
    byId("connected").hidden = true;
    byId("connect").disabled = false;
    byId("paste").disabled = false;
    status(message, error);
  }

  plugin.init = () => {
    const type = plugin.info.editorSubType === "pdf" ? "pdf" : plugin.info.editorType;
    if (!Object.hasOwn(names, type)) return status("Unsupported editor.", true);
    editor = type;
    byId("editor").textContent = names[editor];
    byId("fields").hidden = editor !== "word" && editor !== "pdf";
    const scope = editor === "cell"
      ? "The assistant can read the selected range, including hidden cells, while connected."
      : "The assistant can read the text you select while connected.";
    byId("scope").textContent = byId("access").textContent = scope;
    byId("connect").disabled = false;
    byId("preview").disabled = false;
    status("");
    byId("paste").hidden = Boolean(plugin.info.isViewMode);
    byId("instruction").textContent = plugin.info.isViewMode
      ? "You can copy this suggestion in viewer mode."
      : "Check the current selection before pasting. Pasting may overwrite its contents.";
  };

  function stage(text) {
    if (typeof text !== "string" || !text || text.length > 8000) throw new Error("Invalid suggestion.");
    if (!byId("suggestion").hidden) throw new Error("Review the pending suggestion first.");
    byId("draft").value = text;
    byId("suggestion").hidden = false;
    return { staged: true, applied: false };
  }

  async function handle(client, request) {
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
    if (socket === client && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(response));
    }
  }

  byId("pair").onsubmit = event => {
    event.preventDefault();
    if (socket || !editor || busy) return;
    const code = byId("code").value.trim();
    const label = byId("label").value.trim();
    const match = /^(\d{1,5})-[a-f0-9]{24}$/.exec(code);
    if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535 || !label) {
      return status("Enter a file name and a valid pairing code.", true);
    }
    clearPreview();
    byId("code").value = "";
    byId("connect").disabled = true;
    status("Connecting…");
    try {
      socket = new WebSocket("ws://127.0.0.1:" + match[1]);
    } catch {
      return disconnect("Local connections are unavailable in this editor.", true);
    }
    const client = socket;
    const deadline = setTimeout(() => {
      if (socket === client && !paired) disconnect("Pairing timed out. Request a new code.", true);
    }, 10000);
    client.onopen = () => client.send(JSON.stringify({ type: "pair", code, label, editor }));
    client.onclose = () => {
      clearTimeout(deadline);
      if (socket !== client) return;
      disconnect(paired ? "Connection closed." : "Pairing failed. Request a fresh code.", true);
    };
    client.onmessage = event => {
      if (socket !== client) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return disconnect("Invalid response from the local server.", true);
      }
      if (message?.type === "paired" && !paired) {
        clearTimeout(deadline);
        paired = true;
        byId("pair").hidden = true;
        byId("connected").hidden = false;
        byId("file").textContent = label;
        status("Connected. Waiting for a request.");
      } else if (paired && message?.type === "request") {
        handle(client, message);
      }
    };
  };

  byId("paste").onclick = async () => {
    if (!paired || busy || plugin.info.isViewMode || byId("suggestion").hidden) return;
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
  byId("disconnect").onclick = () => disconnect("Disconnected.");
  plugin.button = () => {
    disconnect("Disconnected.");
    plugin.executeCommand("close", "");
  };
})();
