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

  async function query(command, recalculate = false) {
    const raw = await call(done => plugin.callCommand(command, false, recalculate, done));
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

  // Runs in ONLYOFFICE. Resolve the destination and write it in the same
  // command. Do not activate a sheet or select the target before operating.
  function sheetCommand() {
    const { action, target, values } = Asc.scope.clipWrite;
    const fail = error => JSON.stringify({ error });
    const explicit = target && (action !== "sort_range" || target.sheet !== undefined);
    const sheet = explicit ? Api.GetSheet(target.sheet) : Api.GetActiveSheet();
    if (!sheet || (explicit && sheet.GetName() !== target.sheet)) return fail("Sheet not found.");

    let address;
    if (explicit) {
      address = target.address;
    } else {
      const selection = sheet.GetSelection();
      if (selection.GetAreas().GetCount() !== 1) return fail("Select a single range.");
      address = selection.GetAddress(true, true, "xlA1", false);
    }
    function cell(ref) {
      const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(ref);
      if (!match) return null;
      let col = 0;
      for (const ch of match[1].toUpperCase()) col = col * 26 + ch.charCodeAt(0) - 64;
      return { col, row: Number(match[2]) };
    }
    function a1(row, col) {
      let letters = "";
      while (col > 0) {
        col--;
        letters = String.fromCharCode(65 + col % 26) + letters;
        col = Math.floor(col / 26);
      }
      return letters + row;
    }
    if (action === "insert_columns") {
      const { column, count } = target;
      const firstRow = sheet.GetRange(a1(1, column) + ":" + a1(1, column + count - 1));
      const full = firstRow && typeof firstRow.GetEntireColumn === "function" && firstRow.GetEntireColumn();
      if (!full || typeof full.Insert !== "function" || typeof sheet.GetUsedRange !== "function") {
        return fail("This version of ONLYOFFICE cannot insert whole columns.");
      }
      if (full.GetRowsCount() !== 1048576 || full.GetColumnsCount() !== count) {
        return fail("Cannot resolve the requested whole columns.");
      }
      const usedEdge = () => {
        const used = sheet.GetUsedRange();
        if (!used) return 0;
        const end = cell(used.GetAddress(true, true, "xlA1", false).split(":").pop());
        if (!end) return null;
        if (used.GetRowsCount() === 1 && used.GetColumnsCount() === 1 && used.GetText() === "") return 0;
        return end.col;
      };
      const before = usedEdge();
      if (before === null || before + count > 16384) return fail("Cannot safely shift the last used column.");
      // Insert is a void method. Check that the used edge moved when there
      // were values to shift, and never retry an unconfirmed structural edit.
      if (full.Insert("right") === false || (before >= column && usedEdge() !== before + count)) {
        return fail("Column insertion not confirmed. Check the sheet before retrying.");
      }
      return JSON.stringify({ applied: true, sheet: target.sheet, column, count });
    }
    const refs = String(address).split(":");
    const start = cell(refs[0]);
    if (!start || refs.length > 2) return fail("Use a single A1 cell or rectangle.");
    if (action === "sort_range") {
      if (sheet.GetName() !== Api.GetActiveSheet().GetName()) return fail("Open the worksheet to sort it.");
      const { column, direction, hasHeader } = target;
      const end = refs.length === 2 && cell(refs[1]);
      const first = start.row + Number(hasHeader);
      const rows = end && end.row - first + 1;
      const width = end && end.col - start.col + 1;
      if (!end || end.row > 1048576 || end.col > 16384 || width < 1 || rows < 2 ||
          width * (end.row - start.row + 1) > 1000) {
        return fail("Sort one range of up to 1,000 cells with at least two data rows.");
      }
      const key = cell(column + "1").col;
      if (key < start.col || key > end.col) return fail("The sort column must be inside the range.");

      // Exclude the header from the native operation itself. Never copy displayed
      // text back into cells or ask the editor to guess the table boundaries.
      const last = a1(end.row, end.col);
      const data = sheet.GetRange(a1(first, start.col) + ":" + last);
      const keys = sheet.GetRange(a1(first, key) + ":" + a1(end.row, key));
      if (!data || !keys || data.GetRowsCount() !== rows || data.GetColumnsCount() !== width ||
          keys.GetRowsCount() !== rows || keys.GetColumnsCount() !== 1) return fail("Cannot resolve the target cells.");
      if (typeof data.SetSort !== "function" || typeof data.GetHyperlinks !== "function" ||
          typeof keys.GetValue !== "function" || typeof keys.GetRows !== "function") {
        return fail("This version of ONLYOFFICE cannot sort ranges.");
      }
      // Native sorting skips hidden rows and leaves multi-cell links anchored.
      const links = data.GetHyperlinks();
      const multiple = links.some(link => {
        const ref = link.GetRange();
        return ref.GetRowsCount() !== 1 || ref.GetColumnsCount() !== 1;
      });
      const readKeys = () => keys.GetValue().map(row => row[0]);
      const before = readKeys();
      if (multiple || before.some((_, i) => keys.GetRows(i + 1).GetEntireRow().GetHidden())) {
        return fail("Use visible rows and single-cell hyperlinks for sorting.");
      }

      // A moved web link must still belong to the same key and column. These
      // fingerprints stay inside the editor.
      function linkPairs(items, values) {
        return items.map(link => {
          const ref = cell(link.GetRange().GetAddress(true, true, "xlA1", false));
          return JSON.stringify([ref.col, values[ref.row - first], link.GetAddress(), link.GetSubAddress()]);
        }).sort().join("\n");
      }
      const originals = linkPairs(links, before);

      // SetSort is void and may silently skip a sort. Check the native result
      // locally without sending cell values or formulas through the bridge.
      const descending = direction === "descending";
      const unconfirmed = () => fail("Sort not confirmed. Check the sheet before retrying.");
      try {
        const status = data.SetSort(keys, descending ? "xlDescending" : "xlAscending",
          null, null, null, null, "xlNo", "xlSortColumns");
        if (status === null || status === false) return unconfirmed();
        const after = readKeys();
        const inventory = list => list.map(value => JSON.stringify(value)).sort().join("\n");
        if (before.length !== rows || inventory(before) !== inventory(after)) return unconfirmed();
        if (originals !== linkPairs(data.GetHyperlinks(), after)) return unconfirmed();
        const changed = after.some((value, i) => value !== before[i]);
        // Preserve native collation for mixed or localized values. For a no-op,
        // check text order as well to distinguish an already sorted selection.
        const numeric = x => typeof x === "number" ||
          (typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)));
        for (let i = 1; i < rows; i++) {
          const a = after[i - 1], b = after[i];
          if (b === "" || b === null) continue;
          if (a === "" || a === null) return unconfirmed();
          let order = 0;
          if (numeric(a) && numeric(b)) order = Number(a) - Number(b);
          else if (!changed && typeof a === "string" && typeof b === "string") {
            order = a.toLowerCase().localeCompare(b.toLowerCase());
          }
          if (descending ? order < 0 : order > 0) return unconfirmed();
        }
        return JSON.stringify({ applied: true, sheet: sheet.GetName(), address: a1(start.row, start.col) + ":" + last,
          column, direction, hasHeader, rows });
      } catch {
        return unconfirmed();
      }
    }
    if (action === "read_range" || action === "write_formula") {
      const end = refs.length === 1 ? start : cell(refs[1]);
      if (!end || end.row > 1048576 || end.col > 16384 || end.row < start.row || end.col < start.col) {
        return fail("Use a valid A1 range.");
      }
      const height = end.row - start.row + 1, width = end.col - start.col + 1;
      if (height * width > 1000) return fail("Read up to 1,000 cells.");
      const range = sheet.GetRange(address);
      if (!range || range.GetRowsCount() !== height || range.GetColumnsCount() !== width) {
        return fail("Cannot resolve the target cells.");
      }
      const location = { sheet: sheet.GetName(), address: range.GetAddress(true, true, "xlA1", false) };
      if (action === "write_formula") {
        // A single formula over a rectangle uses the spreadsheet's native relative fill.
        // Desktop exposes SetValue for formulas even when SetFormula is unavailable.
        if (typeof range.GetFormula !== "function" || range.SetValue(values) !== true) {
          return fail("ONLYOFFICE could not write to the target cells. Check sheet protection.");
        }
        const written = range.GetFormula();
        const cells = Array.isArray(written) ? written.flat() : [written];
        if (cells.length !== height * width || !cells.every(f => typeof f === "string" && f.startsWith("="))) {
          return fail("Check the sheet before retrying the edit.");
        }
        return JSON.stringify({ applied: true, ...location, rows: height, columns: width });
      }
      const result = JSON.stringify({
        ...location, values: range.GetText(),
        ...(target.includeFormulas ? { formulas: range.GetFormula() } : {})
      });
      if (result.length > 32000) return fail("Read a smaller range.");
      return result;
    }
    if (action === "set_hyperlink") {
      if (refs.length !== 1 || start.row > 1048576 || start.col > 16384) return fail("Specify one cell.");
      if (typeof sheet.SetHyperlink !== "function") return fail("This version of ONLYOFFICE cannot add hyperlinks.");
      const ref = a1(start.row, start.col);
      const range = sheet.GetRange(ref);
      if (!range || range.GetRowsCount() !== 1 || range.GetColumnsCount() !== 1) return fail("Cannot resolve the cell.");
      const label = target.label || range.GetText() || target.url;
      if (typeof label !== "string" || /^\s*=/.test(label)) return fail("Supply a plain link label.");
      // Some releases internally select the hyperlink destination. Restore
      // the current selection only if it changed, without switching sheets.
      const active = Api.GetActiveSheet().GetName() === target.sheet;
      const selected = active && sheet.GetSelection();
      if (selected && selected.GetAreas().GetCount() !== 1) return fail("Select one range before linking.");
      const before = selected && selected.GetAddress(true, true, "xlA1", false);
      let linked;
      try {
        linked = sheet.SetHyperlink(ref, target.url, null, null, label);
      } finally {
        if (before && sheet.GetSelection().GetAddress(true, true, "xlA1", false) !== before) {
          const previous = sheet.GetRange(before);
          if (previous && typeof previous.Select === "function") previous.Select();
        }
      }
      if (linked !== true) return fail("ONLYOFFICE did not confirm the hyperlink. Check the sheet before retrying.");
      return JSON.stringify({ applied: true, sheet: target.sheet, address: ref });
    }
    const rows = values.length;
    const columns = values[0].length;
    const bottom = start.row + rows - 1;
    const right = start.col + columns - 1;
    if (bottom > 1048576 || right > 16384) return fail("The values would extend past the sheet.");
    if (target && refs.length === 2) {
      const end = cell(refs[1]);
      if (!end || end.row !== bottom || end.col !== right) {
        return fail("The values must match the target rectangle.");
      }
    }
    const first = a1(start.row, start.col);
    const dest = rows * columns === 1 ? first : first + ":" + a1(bottom, right);
    const range = sheet.GetRange(dest);
    if (!range || range.GetRowsCount() !== rows || range.GetColumnsCount() !== columns) {
      return fail("Cannot resolve the target cells.");
    }
    // Keep ordinary decimals numeric so existing amount/percentage masks work.
    // Escape literal IDs, dates, links and other text ONLYOFFICE might autoformat.
    // A Text-formatted cell already treats the apostrophe as a literal character.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const value = values[r][c];
        if (!value || (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value) && value.replace(/\D/g, "").length <= 15)) continue;
        const numeric = /^\s*(?:[\d+.,($£€¥-]|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ .-]*\d)/i;
        const literal = /^['#]|^(?:true|false)$|@|(?:https?|ftp):\/\/|^www\./i;
        if (!literal.test(value) && !(numeric.test(value) && /\d/.test(value))) continue;
        if (sheet.GetRange(a1(start.row + r, start.col + c)).GetNumberFormat() !== "@") {
          values[r][c] = "'" + value;
        }
      }
    }
    if (range.SetValue(rows * columns === 1 ? values[0][0] : values) !== true) {
      return fail("ONLYOFFICE could not write to the target cells. Check sheet protection.");
    }
    return JSON.stringify({ applied: true, sheet: sheet.GetName(), address: dest, rows, columns });
  }

  async function writeFormula(formula, target, permitted) {
    if (plugin.info.editorType !== "cell") throw new Error("This action requires a spreadsheet.");
    if (!permitted() || plugin.info.isViewMode) throw new Error("This file is no longer shared or editable.");
    if (typeof formula !== "string" || formula.length > 8000 || !formula.startsWith("=") ||
        !formula.slice(1).trim() || /[\r\n\t]/.test(formula)) throw new Error("Use one formula starting with =.");
    if (target && (typeof target.sheet !== "string" || !target.sheet.trim() ||
        typeof target.address !== "string" || target.address.length > 25)) throw new Error("Supply a valid cell address.");
    return runSheet("write_formula", target, formula);
  }

  async function writeSheet(text, target) {
    // Ignore one trailing record delimiter, preserving empty cells and rows.
    const values = text.replace(/\n$/, "").split("\n").map(line => line.split("\t"));
    const width = values[0].length;
    if (values.length * width > 1000 || values.some(row => row.length !== width)) {
      throw new Error("Send a rectangle of up to 1,000 tab-separated cells.");
    }
    if (values.some(row => row.some(value => /^\s*=/.test(value)))) {
      throw new Error("Send plain values without spreadsheet formulas.");
    }
    return runSheet("write_text", target, values);
  }

  async function runSheet(action, target, values) {
    const scope = window.Asc.scope ??= {};
    scope.clipWrite = { action, target, values };
    try {
      return await query(sheetCommand, action !== "read_range");
    } finally {
      delete scope.clipWrite;
    }
  }

  async function sheetAction(action, target, permitted) {
    if (plugin.info.editorType !== "cell") throw new Error("This action requires a spreadsheet.");
    if (!permitted() || (action !== "read_range" && plugin.info.isViewMode)) {
      throw new Error("This file is no longer shared or editable.");
    }
    if (action === "sort_range") {
      if (!target || typeof target.column !== "string" || !/^[A-Z]{1,3}$/i.test(target.column) ||
          !["ascending", "descending"].includes(target.direction) || typeof target.hasHeader !== "boolean") {
        throw new Error("Specify a sort column and direction.");
      }
      target = { ...target, column: target.column.toUpperCase() };
      if (target.sheet === undefined && target.address === undefined) return runSheet(action, target);
    }
    if (!target || typeof target.sheet !== "string" || !target.sheet.trim() || target.sheet.length > 255) {
      throw new Error("Specify a worksheet name.");
    }
    if (action === "insert_columns") {
      const { column, count } = target;
      if (!Number.isInteger(column) || !Number.isInteger(count) || column < 1 || count < 1 || count > 100 ||
          column + count - 1 > 16384) throw new Error("Specify 1 to 100 columns within the sheet.");
    } else if (action === "read_range" || action === "set_hyperlink" || action === "sort_range") {
      if (typeof target.address !== "string" || !target.address || target.address.length > 25) {
        throw new Error("Supply a valid cell address.");
      }
      if (action === "set_hyperlink") {
        const { url, label } = target;
        if (typeof url !== "string" || url.length > 2048 || !/^https?:\/\/[^/\\?#]/i.test(url) || /[\s\\\x00-\x1f]/.test(url)) {
          throw new Error("Use an absolute HTTP or HTTPS URL.");
        }
        const parsed = new URL(url);
        if (!parsed.hostname || parsed.username || parsed.password) throw new Error("Use a URL without credentials.");
        if (label !== undefined && (typeof label !== "string" || !label || label.length > 8000 || /^\s*=/.test(label))) {
          throw new Error("Supply a plain link label.");
        }
      }
    } else throw new Error("Unknown spreadsheet action.");
    return runSheet(action, target);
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

  function selectedText() {
    return method("GetSelectedText", [{
      Numbering: false, Math: false, TableCellSeparator: "\t", ParaSeparator: "\n", TabSymbol: "\t"
    }]);
  }

  async function readSelection() {
    if (plugin.info.editorType === "cell") return query(sheetSelection);
    const text = await selectedText();
    if (!text || typeof text !== "string") throw new Error("Highlight text in the editor first.");
    return { text: text.slice(0, 32000), truncated: text.length > 32000 };
  }

  async function writeText(text, target, permitted) {
    const { editorType, editorSubType } = plugin.info;
    const editor = editorSubType === "pdf" ? "pdf" : editorType;
    const started = Date.now();
    const check = () => {
      if (plugin.info.isViewMode || !permitted()) throw new Error("This file is no longer editable.");
      // Do not submit a write after slow selection reads outlive the request.
      if (Date.now() - started >= 10000) throw new Error("Selection check timed out. No edit sent.");
    };
    check();
    text = text.replace(/\r\n?/g, "\n");
    if (editor === "cell") return writeSheet(text, target);
    if (target) throw new Error("A target requires a spreadsheet.");

    // Native plain-text insertion inherits the caret/field style. Use smart
    // replacement for existing text so formatting runs remain in the document.
    let name = "PasteText";
    let args = [text];
    if (editor !== "pdf") {
      const type = await method("GetSelectionType", []);
      // A highlighted placeholder in Presentation Editor can be reported as
      // a drawing or slide even when GetSelectedText returns its highlighted run.
      const before = type === "text" || editor === "slide" ? await selectedText() : "";
      if (typeof before === "string" && before) {
        const paragraphs = text.split("\n");
        const selected = before.replace(/\r\n?/g, "\n").replace(/\n$/, "");
        if (selected.split("\n").length !== paragraphs.length) {
          throw new Error("Match the selected paragraph count to preserve its formatting.");
        }
        name = "ReplaceTextSmart";
        args = [paragraphs, "\t", "\n"];
      } else if (type !== "none") {
        throw new Error("Place the cursor in editable text or select text first.");
      }
    }
    check();
    if (await method(name, args) !== true) {
      throw new Error("ONLYOFFICE did not confirm the edit. Check the destination before retrying.");
    }
    return { applied: true };
  }

  return { filename, readSelection, writeText, writeFormula, sheetAction, listFields: () => query(formFields) };
})();
