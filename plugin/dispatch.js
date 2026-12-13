// The caller authenticates the connection before dispatch and before sending
// any result. Recheck individual grants across asynchronous editor calls.
window.clipDispatch = (() => {
  const byId = id => document.getElementById(id);
  const editor = window.clipEditor;
  const viewing = () => Boolean(window.Asc.plugin.info.isViewMode);
  const readOnly = () => byId("readOnly").checked;
  const rangesAllowed = () => !byId("ranges").hidden && byId("allowRanges").checked;
  const fieldsAllowed = () => !byId("fields").hidden && byId("allowFields").checked;

  async function readRange(target, connected) {
    if (!rangesAllowed()) throw new Error("Enable “Share any range” in the workbook sidebar first.");
    const result = await editor.sheetAction("read_range", target, () => connected() && rangesAllowed());
    if (!rangesAllowed()) throw new Error("Range sharing stopped.");
    return { result, message: "Shared {sheet} {address}.", values: result };
  }

  async function readFields() {
    if (!fieldsAllowed()) throw new Error("Enable form field sharing in the sidebar first.");
    const result = await editor.listFields();
    if (!fieldsAllowed()) throw new Error("Field sharing stopped.");
    return { result, message: "Shared form field names and types." };
  }

  async function write({ action, text, target }, connected) {
    if (readOnly()) throw new Error("This file is read-only.");
    if (viewing()) throw new Error("This file is read-only in viewer mode.");
    const canWrite = () => connected() && !readOnly() && !viewing();
    if (action === "write_text") {
      if (typeof text !== "string" || !text || text.length > 8000) {
        throw new Error("Provide 1 to 8,000 characters of plain text.");
      }
      const result = await editor.writeText(text, target, canWrite);
      if (result?.applied !== true) throw new Error("Check the editor before retrying the edit.");
      return { result, message: "Applied the edit using the existing formatting." };
    }
    const result = await editor.sheetAction(action, target, canWrite);
    if (result?.applied !== true) throw new Error("Check the sheet before retrying the edit.");
    return { result, message: action === "insert_columns" ? "Inserted columns." : "Added a hyperlink." };
  }

  return async function dispatch(request, connected) {
    switch (request.action) {
      case "read_selection":
        return { result: await editor.readSelection(), message: "Shared the current selection." };
      case "read_range":
        return readRange(request.target, connected);
      case "list_form_fields":
        return readFields();
      case "write_text":
      case "insert_columns":
      case "set_hyperlink":
        return write(request, connected);
      default:
        throw new Error("Unsupported action.");
    }
  };
})();
