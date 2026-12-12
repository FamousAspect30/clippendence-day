// ONLYOFFICE serializes each callCommand function into the editor's own context.
// Keep those functions self-contained and never evaluate text supplied by MCP.
window.clipEditor = (() => {
  const plugin = window.Asc.plugin;

  function call(run) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The editor did not respond.")), 10000);
      run(value => {
        clearTimeout(timer);
        resolve(value);
      });
    });
  }

  function method(name, args) {
    return call(done => plugin.executeMethod(name, args, done));
  }

  async function query(command) {
    const raw = await call(done => plugin.callCommand(command, false, false, done));
    if (typeof raw !== "string") throw new Error("This editor mode does not support that operation.");
    const data = JSON.parse(raw);
    if (data.error) throw new Error(data.error);
    return data;
  }

  async function filename() {
    try {
      const name = await call(done => plugin.callCommand(function () {
        try {
          if (typeof Api.GetFullName === "function") {
            const fullName = Api.GetFullName();
            if (fullName) return fullName;
          }
          if (typeof Api.GetActiveWorkbook === "function") return Api.GetActiveWorkbook().GetName();
        } catch { /* Some editors expose only the selection API. */ }
        return "";
      }, false, false, done));
      if (typeof name === "string") return name.split(/[\\/]/).pop().trim().slice(0, 255);
    } catch { /* A user can still supply a name for manual sharing. */ }
    return "";
  }

  function sheetSelection() {
    const sheet = Api.GetActiveSheet();
    const range = sheet.GetSelection();
    // A whole column can count as one selected object but contain over a million cells.
    const cells = range.GetRowsCount() * range.GetColumnsCount();
    if (range.GetAreas().GetCount() !== 1 || !Number.isSafeInteger(cells) || cells < 1 || cells > 1000) {
      return JSON.stringify({ error: "Select one range of up to 1,000 cells." });
    }
    const result = JSON.stringify({
      sheet: sheet.GetName(),
      address: range.GetAddress(true, true, "xlA1", false),
      values: range.GetText()
    });
    if (result.length > 32000) return JSON.stringify({ error: "Select a smaller range." });
    return result;
  }

  function formFields() {
    const doc = Api.GetDocument();
    let fields;
    if (typeof doc.GetAllForms === "function") fields = doc.GetAllForms();
    else if (typeof doc.GetAllFields === "function") fields = doc.GetAllFields();
    else return JSON.stringify({ error: "Form listing is unavailable in this editor mode." });
    const descriptions = fields.slice(0, 100).map(function (field) {
      const name = field.GetFullName ? field.GetFullName() : field.GetFormKey();
      return { name: String(name || "").slice(0, 160), type: field.GetClassType() };
    });
    return JSON.stringify({ fields: descriptions, total: fields.length });
  }

  async function readSelection() {
    if (plugin.info.editorType === "cell") return query(sheetSelection);
    const text = await method("GetSelectedText", [{
      Numbering: false, Math: false, TableCellSeparator: "\t", ParaSeparator: "\n", TabSymbol: "\t"
    }]);
    if (!text || typeof text !== "string") throw new Error("Highlight text in the editor first.");
    return { text: text.slice(0, 32000), truncated: text.length > 32000 };
  }

  return {
    filename,
    readSelection,
    listFields: () => query(formFields),
    paste: text => method("PasteText", [text])
  };
})();
