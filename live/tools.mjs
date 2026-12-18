import { z } from 'zod';

const id = z.string().min(1);
const sheetTarget = z.strictObject({
  sheet: z.string().max(255).regex(/\S/),
  address: z.string().max(25).refine((address) => !!rangeBounds(address), 'Use one A1 cell or rectangle of at most 1,000 cells.'),
});

function columnNumber(letters) {
  let column = 0;
  for (const letter of letters.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  return column;
}

function rangeBounds(address) {
  const parts = address.split(':');
  if (parts.length > 2) return false;
  const cells = [];
  for (const part of parts) {
    const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(part);
    if (!match) return false;
    const column = columnNumber(match[1]);
    const row = Number(match[2]);
    if (column > 16384 || row > 1048576) return false;
    cells.push({ column, row });
  }
  const [start, end = start] = cells;
  const width = end.column - start.column + 1;
  const height = end.row - start.row + 1;
  if (width < 1 || height < 1 || width * height > 1000) return false;
  return { first: start.column, last: end.column, height };
}

export function registerLive(tool, reply, bridge) {
  const { request } = bridge;
  tool(
    'get_pairing_code',
    'Create a code valid once for five minutes. A remembered pairing connects all local clients using this profile.',
    {},
    bridge.pairingCode,
  );
  tool(
    'get_session_info',
    'Identify this local MCP server for diagnostics. Shared files connect automatically.',
    {},
    () => reply(bridge.session),
  );
  tool('list_paired_devices', 'List remembered ONLYOFFICE profiles on this computer.', {}, () =>
    reply({ devices: bridge.listDevices() }),
  );
  tool(
    'forget_device',
    'Revoke a remembered profile and disconnect its files in all local sessions.',
    { id: z.uuidv4() },
    bridge.forgetDevice,
  );
  tool(
    'list_documents',
    'List open ONLYOFFICE documents connected to this client and their IDs. After pairing, automatic sharing may take a few seconds.',
    {},
    () => reply({ documents: bridge.listDocuments() }),
  );

  tool('read_selection', 'Read the current selection in a paired document.', { id }, ({ id }) =>
    request(id, 'read_selection'),
  );
  tool(
    'write_text',
    'Write plain text immediately in a shared file without review, using destination formatting. ' +
      'Replace selected text with the same paragraph count or insert at the caret. For spreadsheets use tabs between values and newlines between ' +
      'rows (up to 1,000 cells, use write_formula for formulas). Start at the top left of the selection, or use target ' +
      'with the exact sheet name and an A1 address to write without moving the selection. A single cell (B2) ' +
      'anchors the block. A rectangle ($B$2:$C$3) must match its dimensions exactly. ' +
      'On timeout or disconnect, check the document before retrying.',
    { id, text: z.string().min(1).max(8000), target: sheetTarget.optional() },
    ({ id, text, target }) => request(id, 'write_text', text, target),
  );
  tool(
    'write_formula',
    'Write a live spreadsheet formula beginning with =. Use English function names and commas. ' +
      'Omit target for the selected cell or selection. A rectangle fills from its top left using relative references. ' +
      'Use $ for fixed references. Up to 1,000 cells. Verify results with read_range and includeFormulas.',
    { id, formula: z.string().min(2).max(8000).regex(/^=[^\r\n\t]+$/).refine(s => !!s.slice(1).trim()),
      target: sheetTarget.optional() },
    ({ id, formula, target }) => request(id, 'write_formula', formula, target),
  );
  tool(
    'read_range',
    'Read any A1 range in a connected workbook, including hidden cells, up to 1,000 cells per call. Works in read-only mode.',
    { id, target: sheetTarget, includeFormulas: z.boolean().optional().describe('Also return formulas or literal values for the same cells.') },
    ({ id, target, includeFormulas }) => request(id, 'read_range', undefined, includeFormulas ? { ...target, includeFormulas } : target),
  );
  tool(
    'sort_range',
    'Sort rows in place in the current selection or an explicit range on the active worksheet, up to 1,000 cells. ' +
      'Use absolute worksheet column letters. For example, descending on C sorts A2:C51 highest to lowest. ' +
      'Include every column that should move together. Set hasHeader only when the first row is a header. ' +
      'On timeout or disconnect, check the document before retrying.',
    {
      id,
      column: z.string().regex(/^[A-Z]{1,3}$/i).refine((key) => columnNumber(key) <= 16384, 'Use A through XFD.'),
      direction: z.enum(['ascending', 'descending']),
      hasHeader: z.boolean().optional(),
      target: sheetTarget.optional(),
    },
    ({ id, column, direction, hasHeader = false, target }) => {
      if (target) {
        const { first, last, height } = rangeBounds(target.address);
        const key = columnNumber(column);
        if (key < first || key > last) return reply({ error: 'Sort column must be inside the range.' }, true);
        if (height - Number(hasHeader) < 2) return reply({ error: 'Sort at least two data rows.' }, true);
      }
      return request(id, 'sort_range', undefined, { ...target, column: column.toUpperCase(), direction, hasHeader });
    },
  );
  tool(
    'insert_columns',
    'Insert blank columns in a live shared sheet before the 1-based column number.',
    {
      id,
      target: z
        .strictObject({
          sheet: sheetTarget.shape.sheet,
          column: z.int().min(1).max(16384),
          count: z.int().min(1).max(100),
        })
        .refine((t) => t.column + t.count <= 16385, 'Columns extend past the sheet.'),
    },
    ({ id, target }) => request(id, 'insert_columns', undefined, target),
  );
  tool(
    'set_hyperlink',
    'Set a native HTTP(S) hyperlink in one cell of a live shared workbook.',
    {
      id,
      target: z.strictObject({
        sheet: sheetTarget.shape.sheet,
        address: sheetTarget.shape.address.refine((address) => !address.includes(':')),
        url: z
          .string()
          .max(2048)
          .refine((value) => {
            try {
              const parsed = new URL(value);
              return (
                /^https?:\/\/[^/]/i.test(value) &&
                !/[\s\\\x00-\x1f]/.test(value) &&
                !parsed.username &&
                !parsed.password &&
                !!parsed.hostname
              );
            } catch {
              return false;
            }
          }, 'Use an HTTP or HTTPS URL without credentials.'),
        label: z
          .string()
          .min(1)
          .max(8000)
          .regex(/^(?!\s*=)[^\r\n\t]+$/)
          .optional(),
      }),
    },
    ({ id, target }) => request(id, 'set_hyperlink', undefined, target),
  );
  tool('list_form_fields', 'List up to 100 field names and types and the total field count in a connected word or PDF form.', { id }, ({ id }) =>
    request(id, 'list_form_fields'),
  );
}
