// Presentation only. The panel owns sockets, pairing and access decisions.
// This module receives display values and never persists a selection or request.
window.clipPanelView = (() => {
  const { t } = window.clipI18n;
  const byId = id => document.getElementById(id);
  let needsPairing = false;

  const events = [];
  const actionNames = {
    read_selection: "Read selection", list_form_fields: "Read field names",
    read_range: "Read range", set_hyperlink: "Set hyperlink",
    write_formula: "Write formula", insert_columns: "Insert columns", sort_range: "Sort range", write_text: "Write text"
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

  function clearPreview() {
    byId("snapshot").hidden = true;
    byId("where").textContent = "";
    byId("sample").textContent = "";
  }

  function preview(editor, selection) {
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
  }

  function describeAccess(editor, readOnly) {
    const read = editor === "cell"
      ? "Clients can read any range, including hidden cells."
      : editor === "word" || editor === "pdf"
      ? "Clients can read selected text and list form field names and types."
      : "Clients can read selected text.";
    const write = editor === "cell"
      ? "They can write cells, sort ranges, insert columns and add hyperlinks."
      : "They can replace selected text or insert text at the cursor.";
    const permissions = readOnly
      ? t("This file is read-only.")
      : t(write) + " " + t("Edits apply immediately using the existing formatting.");
    byId("scope").textContent = byId("access").textContent = t(read) + " " + permissions;
  }

  function sharingWith(count) {
    return t(count === 1 ? "Sharing with {count} client" : "Sharing with {count} clients", { count });
  }

  function indicator({ clients, paused, mode, excluded, connecting, pending }) {
    if (clients.length) return sharingWith(clients.length);
    if (paused) return t("Paused");
    if (mode === "private") return t("Private");
    if (excluded) return t("Excluded");
    if (connecting) return t("Connecting…");
    return t(pending ? "Waiting for a client" : "Local only");
  }

  function connections(state) {
    const paired = state.clients.length > 0;
    byId("indicator").textContent = indicator(state);
    byId("indicator").classList.toggle("live", paired);
    byId("clients").textContent = state.clients.join(", ");
    byId("mismatch").hidden = !state.mismatch;
    if (paired ? needsPairing : !state.pending) byId("diagnostics").hidden = true;
  }

  function diagnostics({ ready, remembered, found, live, failed }) {
    const lines = [t("Connection check"), t(ready ? "Editor ready" : "Waiting for ONLYOFFICE…")];
    needsPairing = !remembered && !live;
    if (!remembered) {
      lines.push(t(live ? "Local clients found" : "Pair this computer to check discovery."));
    } else if (found) {
      lines.push(t("Local clients found") + " · " + found);
    } else if (failed && live) {
      lines.push(sharingWith(live));
    } else {
      lines.push(t("No local client found. Start your assistant and check its MCP settings."));
    }
    if (!failed && !byId("mismatch").hidden) lines.push(t("Update both the plugin and server, then restart."));
    byId("diagnostics").textContent = lines.join("\n");
    byId("diagnostics").hidden = false;
  }

  return { record, clearPreview, preview, describeAccess, connections, diagnostics };
})();
