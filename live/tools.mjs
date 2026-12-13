import { z } from 'zod';

const id = z.string().min(1);
const sheetTarget = z.strictObject({
  sheet: z.string().max(255).regex(/\S/),
  address: z.string().max(25).refine(validAddress, 'Use one A1 cell or rectangle of at most 1,000 cells.'),
});

function validAddress(address) {
  const parts = address.split(':');
  if (parts.length > 2) return false;
  const cells = [];
  for (const part of parts) {
    const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(part);
    if (!match) return false;
    let column = 0;
    for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
    const row = Number(match[2]);
    if (column > 16384 || row > 1048576) return false;
    cells.push({ column, row });
  }
  const [start, end = start] = cells;
  const width = end.column - start.column + 1;
  const height = end.row - start.row + 1;
  return width > 0 && height > 0 && width * height <= 1000;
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
    'List shared ONLYOFFICE documents and their IDs for this client. Newly shared files may take a few seconds to appear.',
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
      'rows (up to 1,000 cells, no values starting with =). Start at the top left of the selection, or use target ' +
      'with the exact sheet name and an A1 address to write without moving the selection. A single cell (B2) ' +
      'anchors the block. A rectangle ($B$2:$C$3) must match its dimensions exactly. ' +
      'On timeout or disconnect, check the document before retrying.',
    { id, text: z.string().min(1).max(8000), target: sheetTarget.optional() },
    ({ id, text, target }) => request(id, 'write_text', text, target),
  );
  tool(
    'read_range',
    'Read an explicit A1 range (up to 1,000 cells) in a shared workbook that has enabled range access.',
    { id, target: sheetTarget },
    ({ id, target }) => request(id, 'read_range', undefined, target),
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
  tool('list_form_fields', 'List fields in a paired word or PDF form.', { id }, ({ id }) =>
    request(id, 'list_form_fields'),
  );
}
