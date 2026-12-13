import { z } from 'zod';
import { header, rels, types, xml, zip } from './opc.mjs';

const maxRows = 10_000;
const maxCols = 256;
const maxSlots = 50_000;
const maxSheets = 32;
const maxLinks = 1_000;
const clean = s => s.isWellFormed() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(s);
const name = z.string().min(1).max(31).refine(s =>
  clean(s) && s === s.trim() && !/[\x00-\x1f\\/?*:[\]]|^'|'$/.test(s), 'Invalid worksheet name.');
const text = z.string().max(32_767).refine(s => clean(s) && !/^\s*=/.test(s),
  'Use plain cell text without formulas or invalid characters.');
const cellValue = z.union([text, z.number(), z.boolean(), z.null()]);
const rows = z.array(z.array(cellValue).max(maxCols)).max(maxRows);
const widths = z.array(z.number().min(1).max(255).nullable()).max(maxCols)
  .describe('Column widths in character units, starting at A. Leave null entries at default width.');
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const points = z.number().min(1).max(409);
const rowStyles = z.array(z.strictObject({
  row: z.int().min(1).max(maxRows),
  bold: z.boolean().optional(),
  fill: color.optional(),
  color: color.optional(),
  fontSize: points.optional(),
  verticalAlign: z.enum(['top', 'center', 'bottom']).optional(),
  horizontalAlign: z.enum(['left', 'center', 'right']).optional(),
  height: points.optional()
})).max(maxRows).refine(list => new Set(list.map(s => s.row)).size === list.length,
  'Use one style per row.').describe('Explicit XLSX row styles. Row numbers start at 1. Sizes and heights are points. ' +
    'Replace the whole list or pass [] to clear it. Omit to preserve the current layout.');
const layout = { widths: widths.optional(), wrap: z.boolean().optional(), rowStyles: rowStyles.optional() };
const url = z.string().max(2048).refine(value => {
  if (!clean(value) || !/^https?:\/\/[^/\\?#]/i.test(value) || /[\s\\\x00-\x1f]/.test(value)) return false;
  try {
    const target = new URL(value);
    return !!target.hostname && !target.username && !target.password;
  } catch { return false; }
}, 'Use an absolute HTTP or HTTPS link without credentials.');

// Zero-based indices internally. Bound both axes before allocating any padding.
function parseCell(s) {
  const m = /^\$?([a-z]{1,2})\$?([1-9]\d{0,4})$/i.exec(s);
  if (!m) return null;
  let c = 0;
  for (const char of m[1].toUpperCase()) c = 26 * c + char.charCodeAt(0) - 64;
  if (c > maxCols || +m[2] > maxRows) return null;
  return { r: +m[2] - 1, c: c - 1 };
}

function a1(r, c) {
  let letters = '';
  for (let i = c + 1; i > 0; i = Math.floor((i - 1) / 26)) {
    letters = String.fromCharCode(65 + (i - 1) % 26) + letters;
  }
  return letters + (r + 1);
}

const address = z.string().max(10).refine(s => !!parseCell(s), 'Use one cell from A1 to IV10000.');
const links = z.array(z.strictObject({ address, url })).max(maxLinks);
const sheetSchema = z.strictObject({ name, rows, ...layout, links: links.optional() });
const slots = sheet => sheet.rows.reduce((sum, row) => sum + row.length, 0);
const schema = z.strictObject({ sheets: z.array(sheetSchema).min(1).max(maxSheets) }).superRefine(({ sheets }, ctx) => {
  const fail = message => ctx.addIssue({ code: 'custom', message });
  if (new Set(sheets.map(s => s.name.toUpperCase())).size !== sheets.length) fail('Duplicate sheet name.');
  if (sheets.reduce((sum, s) => sum + slots(s), 0) > maxSlots) fail('Workbook exceeds 50,000 cells.');
  for (const sheet of sheets) {
    const cells = new Set();
    for (const link of sheet.links ?? []) {
      const pos = parseCell(link.address);
      if (!pos) continue; // Invalid addresses already have a schema error.
      const key = a1(pos.r, pos.c);
      if (cells.has(key)) fail('Duplicate hyperlink address.');
      if ([null, undefined, ''].includes(sheet.rows[pos.r]?.[pos.c])) fail('Hyperlinks require a cell value.');
      cells.add(key);
    }
  }
});

const operations = [
  z.strictObject({ op: z.literal('add_sheet'), name, rows: rows.optional(), ...layout }),
  z.strictObject({ op: z.literal('rename_sheet'), sheet: name, name }),
  z.strictObject({ op: z.literal('delete_sheet'), sheet: name }),
  z.strictObject({ op: z.literal('set_cells'), sheet: name, address: z.string().max(21), rows: rows.min(1) })
    .describe('Write rectangular rows at an A1 anchor or exact rectangle. Replaces old links. Use null to clear.'),
  z.strictObject({ op: z.literal('insert_columns'), sheet: name, column: z.int().min(1).max(maxCols), count: z.int().min(1).max(maxCols) })
    .describe('Insert before the numbered column, starting at 1. Existing links and widths move right.'),
  z.strictObject({ op: z.literal('set_hyperlink'), sheet: name, address, url: url.nullable(), label: text.min(1).optional() })
    .describe('Link one cell to HTTP or HTTPS. Omit label to keep the cell value. A null URL removes the link.'),
  z.strictObject({ op: z.literal('set_sheet_layout'), sheet: name, ...layout })
];

// Only operations that grow a workbook need to count cells on other sheets.
function checkGrowth(sheets, added) {
  if (added > 0 && added + sheets.reduce((sum, sheet) => sum + slots(sheet), 0) > maxSlots) {
    throw new Error('Workbook exceeds 50,000 cells.');
  }
}

function reserve(sheets, sheet, r, c, bottom, right) {
  let added = 0;
  for (let i = r; i < bottom; i++) added += Math.max(0, right - (sheet.rows[i]?.length ?? 0));
  if (!added) return;
  checkGrowth(sheets, added);
  while (sheet.rows.length < bottom) sheet.rows.push([]);
  for (let i = r; i < bottom; i++) {
    const row = sheet.rows[i];
    while (row.length < c) row.push(null);
  }
}

function writeRows(sheets, sheet, start, data) {
  const width = data[0].length;
  if (!width || data.some(row => row.length !== width)) throw new Error('Supply a rectangular block of cells.');
  const [first, last, ...extra] = start.split(':');
  const pos = parseCell(first);
  const end = last === undefined ? null : parseCell(last);
  if (!pos || extra.length || (last !== undefined && !end)) throw new Error('Use an A1 cell or rectangle.');
  const { r, c } = pos;
  const bottom = r + data.length, right = c + width;
  if (bottom > maxRows || right > maxCols) throw new Error('The block extends past the worksheet.');
  if (end && (end.r + 1 !== bottom || end.c + 1 !== right)) throw new Error('Block must match the rectangle.');
  reserve(sheets, sheet, r, c, bottom, right);
  data.forEach((values, index) => {
    const row = sheet.rows[r + index];
    row.splice(c, width, ...values);
  });
  // Never leave a stale destination attached to new text.
  if (sheet.links) sheet.links = sheet.links.filter(link => {
    const cell = parseCell(link.address);
    return cell.r < r || cell.r >= bottom || cell.c < c || cell.c >= right;
  });
}

function setLayout(sheet, op) {
  if (op.widths) sheet.widths = op.widths.slice();
  if (op.wrap !== undefined) sheet.wrap = op.wrap;
  if (op.rowStyles) sheet.rowStyles = structuredClone(op.rowStyles);
}

function apply({ sheets }, op) {
  const s = sheets.find(item => item.name === op.sheet);
  if (!s && op.op !== 'add_sheet') throw new Error('Sheet not found.');
  if (op.name && sheets.some(item => item !== s && item.name.toUpperCase() === op.name.toUpperCase())) {
    throw new Error('Duplicate sheet name.');
  }
  switch (op.op) {
    case 'add_sheet': {
      if (sheets.length === maxSheets) throw new Error('Workbook already has 32 sheets.');
      const sheet = { name: op.name, rows: structuredClone(op.rows ?? []) };
      setLayout(sheet, op);
      checkGrowth(sheets, slots(sheet));
      sheets.push(sheet);
      break;
    }
    case 'rename_sheet': s.name = op.name; break;
    case 'delete_sheet':
      if (sheets.length === 1) throw new Error('A workbook needs at least one worksheet.');
      sheets.splice(sheets.indexOf(s), 1);
      break;
    case 'set_cells': writeRows(sheets, s, op.address, op.rows); break;
    case 'insert_columns': {
      const c = op.column - 1;
      const affected = s.rows.filter(row => row.length > c);
      checkGrowth(sheets, affected.length * op.count);
      if ((s.widths?.length ?? 0) > c) affected.push(s.widths);
      if (c + op.count > maxCols || affected.some(row => row.length + op.count > maxCols)) {
        throw new Error('Insertion would extend past column IV.');
      }
      const blank = Array(op.count).fill(null);
      for (const row of affected) row.splice(c, 0, ...blank);
      for (const link of s.links ?? []) {
        const p = parseCell(link.address);
        if (p.c >= c) link.address = a1(p.r, p.c + op.count);
      }
      break;
    }
    case 'set_hyperlink': {
      const { r, c } = parseCell(op.address);
      const ref = a1(r, c);
      const index = s.links?.findIndex(item =>
        item.address === ref || item.address.replaceAll('$', '').toUpperCase() === ref) ?? -1;
      if (op.url === null) {
        if (index >= 0) s.links.splice(index, 1);
        break;
      }
      if (index < 0 && s.links?.length === maxLinks) throw new Error('A worksheet supports up to 1,000 links.');
      const current = s.rows[r]?.[c];
      if (current === undefined) reserve(sheets, s, r, c, r + 1, c + 1);
      s.rows[r][c] = op.label ?? (current == null || current === '' ? op.url : current);
      const link = { address: ref, url: op.url };
      if (index < 0) (s.links ??= []).push(link);
      else s.links[index] = link;
      break;
    }
    case 'set_sheet_layout': setLayout(s, op); break;
    default: throw new Error('Unknown spreadsheet operation.');
  }
}

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const ns = 'xmlns="' + main + '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
// Escape OOXML's own text escape prefix, preserving strings such as "_x000A_".
const literal = s => xml(s.replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')).replaceAll('\r', '&#13;');
function cellXml(value, r, c, style) {
  if (value === null && !style) return '';
  const at = 'r="' + a1(r, c) + '"' + (style ? ' s="' + style + '"' : '');
  if (value === null) return '<c ' + at + '/>';
  if (typeof value === 'string') {
    return '<c ' + at + ' t="inlineStr"><is><t xml:space="preserve">' + literal(value) + '</t></is></c>';
  }
  return '<c ' + at + (typeof value === 'boolean' ? ' t="b"' : '') + '><v>' + Number(value) + '</v></c>';
}

function delimited(sheets, separator) {
  const [s] = sheets;
  if (sheets.length !== 1 || s.widths?.length || s.wrap || s.links?.length || s.rowStyles?.length) {
    throw new Error('CSV and TSV require one plain worksheet without hyperlinks or layout.');
  }
  const field = v => {
    if (v === null) return '';
    if (typeof v !== 'string') return String(v);
    // Quoting alone does not disable formulas in spreadsheet importers. Also
    // guard against alternative field separators selected by regional settings.
    if (/(?:^|[,;\t\r\n])[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(v)) {
      throw new Error('CSV and TSV cannot contain formula-like text. Use an XLSX workbook instead.');
    }
    return /[",;\t\r\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
  };
  const lines = s.rows.map(row => row.map(field).join(separator) + '\r\n');
  return new TextEncoder().encode(lines.join(''));
}

const workbookTypes = {
  xlsx: mime + 'sheet.main+xml',
  xltx: mime + 'template.main+xml',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
  xltm: 'application/vnd.ms-excel.template.macroEnabled.main+xml'
};

// Font, fill and cell format indices belong to the workbook. Reuse entries
// across sheets, with the first two fills reserved by SpreadsheetML.
function styleTable() {
  const fonts = new Map([['<font/>', 0]]);
  const fills = new Map([
    ['<fill><patternFill patternType="none"/></fill>', 0],
    ['<fill><patternFill patternType="gray125"/></fill>', 1]
  ]);
  const formats = new Map([['<xf xfId="0"/>', 0]]);
  function index(map, value) {
    if (!map.has(value)) map.set(value, map.size);
    return map.get(value);
  }
  const rgb = hex => 'FF' + hex.slice(1).toUpperCase();
  function style(wrap, row = {}) {
    const attrs = (row.bold === undefined ? '' : '<b val="' + Number(row.bold) + '"/>') +
      (row.color ? '<color rgb="' + rgb(row.color) + '"/>' : '') +
      (row.fontSize ? '<sz val="' + row.fontSize + '"/>' : '');
    const alignment = (wrap ? ' wrapText="1"' : '') +
      (row.verticalAlign ? ' vertical="' + row.verticalAlign + '"' : '') +
      (row.horizontalAlign ? ' horizontal="' + row.horizontalAlign + '"' : '');
    if (!attrs && !row.fill && !alignment) return 0;
    const font = attrs ? index(fonts, '<font>' + attrs + '</font>') : 0;
    const fill = row.fill ? index(fills, '<fill><patternFill patternType="solid"><fgColor rgb="' +
      rgb(row.fill) + '"/><bgColor indexed="64"/></patternFill></fill>') : 0;
    const xf = '<xf xfId="0"' + (font ? ' fontId="' + font + '" applyFont="1"' : '') +
      (fill ? ' fillId="' + fill + '" applyFill="1"' : '') +
      (alignment ? ' applyAlignment="1"><alignment' + alignment + '/></xf>' : '/>');
    if (fonts.size > 512 || formats.size >= 64000) throw new Error('Too many distinct row formats.');
    return index(formats, xf);
  }
  const collection = (name, map) =>
    '<' + name + ' count="' + map.size + '">' + [...map.keys()].join('') + '</' + name + '>';
  const serialize = () => header + '<styleSheet xmlns="' + main + '">' +
    collection('fonts', fonts) + collection('fills', fills) + '<borders count="1"><border/></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    collection('cellXfs', formats) +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return { style, serialize, formats };
}

function render({ sheets }, ext = 'xlsx') {
  if (ext === 'csv' || ext === 'tsv') return delimited(sheets, ext === 'csv' ? ',' : '\t');
  if (!Object.hasOwn(workbookTypes, ext)) throw new Error('Unknown workbook format.');
  const paths = { 'xl/workbook.xml': workbookTypes[ext] };
  const parts = { '_rels/.rels': rels([['officeDocument', 'xl/workbook.xml']]) };
  const targets = [];
  const styles = styleTable();
  const names = sheets.map((s, i) => {
    const file = 'sheet' + (i + 1) + '.xml';
    const columns = (s.widths ?? []).map((w, col) => w == null ? '' :
      '<col min="' + (col + 1) + '" max="' + (col + 1) + '" width="' + w + '" customWidth="1"/>').join('');
    const custom = new Map((s.rowStyles ?? []).map(style => [style.row, style]));
    const normal = styles.style(s.wrap);
    const length = Math.max(s.rows.length, ...custom.keys());
    const data = Array.from({ length }, (_, r) => {
      const row = custom.get(r + 1);
      const style = row ? styles.style(s.wrap, row) : normal;
      const cells = (s.rows[r] ?? []).map((v, c) => cellXml(v, r, c, style)).join('');
      if (!cells && !row) return '';
      // Row-level formatting applies to future cells. Explicit cell styles
      // also keep blanks visible in editors that only render populated cells.
      const attrs = (row?.height ? ' ht="' + row.height + '" customHeight="1"' : '') +
        (row && style ? ' s="' + style + '" customFormat="1"' : '');
      return '<row r="' + (r + 1) + '"' + attrs + '>' + cells + '</row>';
    }).join('');
    const refs = (s.links ?? []).map((link, j) => {
      const { r, c } = parseCell(link.address);
      return '<hyperlink ref="' + a1(r, c) + '" r:id="rId' + (j + 1) + '"/>';
    }).join('');
    if (refs) parts['xl/worksheets/_rels/' + file + '.rels'] = rels(s.links.map(l => ['hyperlink', l.url, true]));
    paths['xl/worksheets/' + file] = mime + 'worksheet+xml';
    targets.push(['worksheet', 'worksheets/' + file]);
    parts['xl/worksheets/' + file] = header + '<worksheet ' + ns + '>' +
      (columns ? '<cols>' + columns + '</cols>' : '') + '<sheetData>' + data + '</sheetData>' +
      (refs ? '<hyperlinks>' + refs + '</hyperlinks>' : '') + '</worksheet>';
    return '<sheet name="' + literal(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
  });
  if (styles.formats.size > 1) {
    paths['xl/styles.xml'] = mime + 'styles+xml';
    targets.push(['styles', 'styles.xml']);
    parts['xl/styles.xml'] = styles.serialize();
  }
  parts['xl/workbook.xml'] = header + '<workbook ' + ns + '><sheets>' + names.join('') + '</sheets></workbook>';
  parts['xl/_rels/workbook.xml.rels'] = rels(targets);
  parts['[Content_Types].xml'] = types(paths);
  return zip(parts);
}

export const spreadsheet = {
  empty: () => ({ sheets: [{ name: 'Sheet1', rows: [] }] }),
  schema, operations, apply, render
};
