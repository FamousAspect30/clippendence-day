// A shared editor allows reads even in read-only mode. Recheck the connection
// before returning content in case sharing stopped during an editor call.
window.clipDispatch = (() => {
  const byId = id => document.getElementById(id);
  const editor = window.clipEditor;
  const viewing = () => Boolean(window.Asc.plugin.info.isViewMode);
  const readOnly = () => byId("readOnly").checked;

  const sheetMessages = {
    insert_columns: "Inserted columns.",
    sort_range: "Sorted the range.",
    set_hyperlink: "Added a hyperlink."
  };

  async function write({ action, text, target }, connected) {
    if (readOnly()) throw new Error("This file is read-only.");
    if (viewing()) throw new Error("This file is read-only in viewer mode.");
    const canWrite = () => connected() && !readOnly() && !viewing();
    if (action === "write_formula") {
      const result = await editor.writeFormula(text, target, canWrite);
      if (result?.applied !== true) throw new Error("Check the sheet before retrying the edit.");
      return { result, message: "Applied the formula." };
    }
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
    return { result, message: sheetMessages[action] };
  }

  return async function dispatch(request, connected) {
    if (!connected()) throw new Error("Sharing stopped.");
    const { editorType, editorSubType } = window.Asc.plugin.info;
    const type = editorSubType === "pdf" ? "pdf" : editorType;
    let reply;
    switch (request.action) {
      case "read_selection":
        reply = { result: await editor.readSelection(), message: "Shared the current selection." };
        break;
      case "read_range": {
        if (type !== "cell") throw new Error("This action requires a spreadsheet.");
        const result = await editor.sheetAction("read_range", request.target, connected);
        reply = { result, message: "Shared {sheet} {address}.", values: result };
        break;
      }
      case "list_form_fields":
        if (type !== "word" && type !== "pdf") throw new Error("Form listing is unavailable in this editor mode.");
        reply = { result: await editor.listFields(), message: "Shared form field names and types." };
        break;
      case "write_formula":
      case "write_text":
      case "insert_columns":
      case "sort_range":
      case "set_hyperlink":
        return write(request, connected);
      default:
        throw new Error("Unsupported action.");
    }
    if (!connected()) throw new Error("Sharing stopped.");
    return reply;
  };
})();
