import { z } from 'zod';
import { header, rels, types, xml, zip } from './opc.mjs';

// Camera and slide coordinates use a top-left origin and 96 pixels per inch.
const dimension = z.number().min(1).max(16384);
const extent = z.number().min(-16384).max(16384)
  .describe('Positive pixels for boxes, signed endpoint offset for lines and arrows.');
const coordinate = z.number().min(0).max(16384);
const color = z.string().regex(/^#[\da-f]{6}$/i);
const id = z.string().trim().min(1).max(100).regex(/^[^\r\n\t]+$/);
// Shared with the slide writer so transfer cannot narrow valid styles.
export const vectorStyle = {
  stroke: color.optional(),
  strokeWidth: z.number().min(0.1).max(128).optional().describe('Outline thickness in pixels.'),
  fontFamily: z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N} _.'()-]+$/u).optional()
    .describe('Installed font family, for example Segoe UI or Arial.')
};
const shape = z.strictObject({
  id, kind: z.enum(['rect', 'ellipse', 'text', 'line', 'arrow', 'cursor']),
  x: coordinate, y: coordinate, width: extent, height: extent,
  text: z.string().max(8000).optional(), fill: color.optional(), ...vectorStyle,
  color: color.optional(), fontSize: z.number().min(1).max(400).optional().describe('Points.'),
  bold: z.boolean().optional(), align: z.enum(['left', 'center', 'right']).optional()
});
const shapeList = z.array(shape).max(1000);
const page = z.strictObject({
  name: z.string().trim().min(1).max(160).regex(/^[^\r\n\t]+$/),
  width: dimension.optional(), height: dimension.optional(),
  shapes: shapeList.default([]).describe('Top-left pixel coordinates, default page size 1280 by 720. Later shapes are on top.')
});
const isLine = s => s.kind === 'line' || s.kind === 'arrow';
// Each edit replaces its page object, so unchanged pages can safely reuse
// their geometry checks and text counts for the duration of one batch.
function checkPages(pages, issue, checked) {
  const names = new Set();
  let count = 0, chars = 0;
  for (const item of pages) {
    const { name, width = 1280, height = 720, shapes } = item;
    if (names.has(name.toLowerCase())) return issue('Duplicate page name.');
    names.add(name.toLowerCase());
    let length = checked?.get(item);
    if (length === undefined) {
      length = 0;
      const ids = new Set();
      for (const s of shapes) {
        const key = s.id.toLowerCase();
        if (ids.has(key)) return issue('Duplicate shape id on page.');
        ids.add(key);
        length += s.text?.length ?? 0;
        if (isLine(s) ? Math.hypot(s.width, s.height) < 1 : s.width < 1 || s.height < 1) {
          return issue('Shapes need positive dimensions and lines need distinct endpoints.');
        }
        if (s.x > width || s.y > height || s.x + s.width > width || s.y + s.height > height ||
            s.x + s.width < 0 || s.y + s.height < 0) return issue('Shape extends outside page bounds.');
      }
      checked?.set(item, length);
    }
    chars += length;
    count += shapes.length;
    if (count > 1000 || chars > 30000) return issue('Limit diagrams to 1,000 shapes and 30,000 text characters.');
  }
}
const schema = z.strictObject({ pages: z.array(page).min(1).max(100) }).superRefine(({ pages }, ctx) => {
  checkPages(pages, message => ctx.addIssue({ code: 'custom', message }));
});

const index = z.int().min(1).max(100).describe('Page number, starting at 1. Each stencil page is a master.');
const operations = [
  z.strictObject({ op: z.literal('add_page'), index: index.optional(), page }),
  // A rename must not inject the empty default from the creation schema.
  z.strictObject({ op: z.literal('update_page'), index, page: page.extend({ shapes: shapeList }).partial() }),
  z.strictObject({ op: z.literal('delete_page'), index }),
  z.strictObject({ op: z.literal('add_shape'), index, shape }),
  z.strictObject({ op: z.literal('update_shape'), index, id, shape: shape.omit({ id: true }).partial() }),
  z.strictObject({ op: z.literal('delete_shape'), index, id })
];

function change(pages, op) {
  const i = op.index === undefined ? pages.length : op.index - 1;
  if (op.op === 'add_page') {
    if (i < 0 || i > pages.length) throw new Error('Invalid page insertion position.');
    pages.splice(i, 0, op.page);
  } else {
    const current = pages[i];
    if (!current) throw new Error('Page not found.');
    if (op.op === 'delete_page') pages.splice(i, 1);
    else if (op.op === 'update_page') pages[i] = { ...current, ...op.page };
    else {
      const shapes = current.shapes.slice();
      if (op.op === 'add_shape') shapes.push(op.shape);
      else {
        const j = shapes.findIndex(s => s.id === op.id);
        if (j < 0) throw new Error('Shape not found on this page.');
        if (op.op === 'delete_shape') shapes.splice(j, 1);
        else if (op.op === 'update_shape') shapes[j] = { ...shapes[j], ...op.shape };
        else throw new Error('Unsupported diagram operation.');
      }
      pages[i] = { ...current, shapes };
    }
  }
}

const batch = z.array(z.discriminatedUnion('op', operations)).min(1).max(100);
function applyBatch(model, edits) {
  const pages = model.pages.slice();
  const checked = new WeakMap();
  // Validate each patch and all intermediate constraints. Only deep-parse
  // the whole drawing once, before publishing any changes to the caller.
  for (const [i, op] of batch.parse(edits).entries()) {
    change(pages, op);
    if (i + 1 < edits.length) {
      if (!pages.length || pages.length > 100) throw new Error('Keep between 1 and 100 diagram pages.');
      checkPages(pages, message => { throw new Error(message); }, checked);
    }
  }
  model.pages = schema.parse({ pages }).pages;
  return model;
}

function apply(model, op) {
  applyBatch(model, [op]);
}

const ns = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve"';
const visioRel = 'http://schemas.microsoft.com/visio/2010/relationships/';
const mime = 'application/vnd.ms-visio.';
const cell = (name, value, formula) => '<Cell N="' + name + '" V="' + xml(value) + '"' +
  (formula ? ' F="' + formula + '"' : '') + '/>';
const row = (type, i, data) => '<Row T="' + type + '" IX="' + i + '">' + data + '</Row>';
const xy = (x, y) => cell('X', x) + cell('Y', y);

// The pointer hotspot is the top-left corner. Both renderers use the same
// normalized polygon, with Visio alone reversing the vertical axis.
export const cursorPoints = [
  [0, 0], [1, 0.61], [0.59, 0.61], [0.81, 0.92],
  [0.56, 1], [0.34, 0.69], [0, 0.94], [0, 0]
];
const polygon = points => points.map(([x, y], i) =>
  row(i ? 'RelLineTo' : 'RelMoveTo', i + 1, xy(x, 1 - y))).join('');
const cursorPath = polygon(cursorPoints);
const rectanglePath = polygon([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]);

function path(s, w, h) {
  if (s.kind === 'ellipse') {
    return row('Ellipse', 1, cell('X', w / 2, 'Width*0.5') + cell('Y', h / 2, 'Height*0.5') +
      cell('A', w, 'Width') + cell('B', h / 2, 'Height*0.5') +
      cell('C', w / 2, 'Width*0.5') + cell('D', h, 'Height'));
  }
  if (isLine(s)) {
    const end = cell('X', w, 'Width') + cell('Y', 0);
    const segment = row('MoveTo', 1, xy(0, 0)) + row('LineTo', 2, end);
    if (s.kind === 'line') return segment;
    // ONLYOFFICE's diagram viewer drops EndArrow. Keep the tip in the editable path.
    const size = Math.min(12 / 96, w / 3);
    const side = cell('X', w - size, 'Width-' + size);
    return segment + row('LineTo', 3, side + cell('Y', size / 2)) +
      row('MoveTo', 4, end) + row('LineTo', 5, side + cell('Y', -size / 2));
  }
  return s.kind === 'cursor' ? cursorPath : rectanglePath;
}

const verticalAlign = cell('VerticalAlign', 1);
const geometryFlags = cell('NoShow', 0) + cell('NoSnap', 0) + cell('NoQuickDrag', 0);
const noRotation = cell('Angle', 0);

function drawShape(s, i, pageHeight) {
  // Visio stores lengths in inches and measures y from the bottom of the page.
  const x = s.x / 96, y = (pageHeight - s.y) / 96;
  const dx = s.width / 96, dy = -s.height / 96;
  const line = isLine(s), w = line ? Math.hypot(dx, dy) : dx, h = line ? 0 : -dy;
  const fill = s.fill ?? (s.kind === 'cursor' ? '#000000' : undefined);
  const filled = !line && Boolean(fill);
  const outlined = Boolean(s.stroke || s.strokeWidth) || (!filled && s.kind !== 'text');
  const endPoints = line ? cell('BeginX', x) + cell('BeginY', y) +
    cell('EndX', x + dx) + cell('EndY', y + dy) : '';
  const textStyle = s.text ? '<Section N="Character"><Row IX="0">' +
    (s.fontFamily ? cell('Font', s.fontFamily) : '') +
    '<Cell N="Size" V="' + (s.fontSize ?? 12) / 72 + '" U="PT"/>' +
    cell('Color', s.color ?? '#000000') + cell('Style', s.bold ? 1 : 0) + '</Row></Section>' +
    '<Section N="Paragraph"><Row IX="0">' +
    cell('HorzAlign', { left: 0, center: 1, right: 2 }[s.align ?? 'center']) + '</Row></Section>' : '';
  const name = xml(s.id);
  return '<Shape ID="' + (i + 1) + '" Type="Shape" Name="' + name + '" NameU="' + name + '">' +
    cell('PinX', x + dx / 2) + cell('PinY', y + dy / 2) + cell('Width', w) + cell('Height', h) +
    cell('LocPinX', w / 2, 'Width*0.5') + cell('LocPinY', h / 2, 'Height*0.5') +
    (line ? cell('Angle', Math.atan2(dy, dx)) : noRotation) + endPoints +
    cell('FillPattern', +filled) + (filled ? cell('FillForegnd', fill) : '') +
    cell('LinePattern', +outlined) + cell('LineColor', s.stroke ?? '#000000') + cell('LineWeight', (s.strokeWidth ?? 1) / 96) +
    verticalAlign + textStyle +
    '<Section N="Geometry" IX="1">' + cell('NoFill', +!filled) + cell('NoLine', +!outlined) +
    geometryFlags +
    path(s, w, h) + '</Section>' +
    (s.text ? '<Text><cp IX="0"/><pp IX="0"/>' + xml(s.text) + '</Text>' : '') + '</Shape>';
}

function render(model, ext = 'vsdx') {
  if (!/^vs[dst][xm]$/.test(ext)) throw new Error('Unsupported diagram format.');
  const { pages } = schema.parse(model);
  const family = { d: 'drawing', t: 'template', s: 'stencil' }[ext[2]];
  // Stencils expose masters instead of pages. Macro-enabled containers never contain executable code.
  const tag = family === 'stencil' ? 'Master' : 'Page';
  const part = tag.toLowerCase(), base = 'visio/' + part + 's/', indexPath = base + part + 's.xml';
  const content = {
    'visio/document.xml': mime + family + (ext.endsWith('m') ? '.macroEnabled' : '') + '.main+xml',
    'visio/windows.xml': mime + 'windows+xml',
    [indexPath]: mime + part + 's+xml'
  };
  // The diagram viewer resolves a named face and consults the default
  // character style for missing or unavailable fonts.
  const fonts = new Set();
  for (const { shapes } of pages) {
    for (const shape of shapes) if (shape.fontFamily) fonts.add(shape.fontFamily);
  }
  const faces = fonts.size ? '<FaceNames>' +
    [...fonts].map(family => '<FaceName NameU="' + xml(family) + '"/>').join('') +
    '</FaceNames><StyleSheets><StyleSheet ID="0" NameU="Normal" Name="Normal"><Section N="Character">' +
    '<Row IX="0"><Cell N="Font" V="Calibri"/></Row></Section></StyleSheet></StyleSheets>' : '';
  const files = {
    '_rels/.rels': rels([[visioRel + 'document', 'visio/document.xml']]),
    'visio/document.xml': header + '<VisioDocument ' + ns + '>' + faces + '</VisioDocument>',
    // Include an explicit window so ONLYOFFICE can initialize the drawing view.
    'visio/windows.xml': header + '<Windows ' + ns + '><Window ID="1" WindowType="' +
      (tag === 'Master' ? 'Stencil"' : 'Drawing" Page="1"') + '/></Windows>',
    'visio/_rels/document.xml.rels': rels([[visioRel + part + 's', indexPath.slice(6)],
      [visioRel + 'windows', 'windows.xml']]),
    [base + '_rels/' + part + 's.xml.rels']: rels(pages.map((_, i) => [visioRel + part, part + (i + 1) + '.xml']))
  };
  const entries = pages.map(({ name, shapes, width = 1280, height = 720 }, i) => {
    const key = base + part + (i + 1) + '.xml';
    content[key] = mime + part + '+xml';
    files[key] = header + '<' + tag + 'Contents ' + ns + '><Shapes>' +
      shapes.map((s, j) => drawShape(s, j, height)).join('') + '</Shapes></' + tag + 'Contents>';
    return '<' + tag + ' ID="' + (i + 1) + '" Name="' + xml(name) + '" NameU="' + xml(name) + '">' +
      '<PageSheet>' + cell('PageWidth', width / 96) + cell('PageHeight', height / 96) +
      cell('PageScale', 1) + cell('DrawingScale', 1) + '</PageSheet><Rel r:id="rId' + (i + 1) + '"/></' + tag + '>';
  });
  files[indexPath] = header + '<' + tag + 's ' + ns + '>' + entries.join('') + '</' + tag + 's>';
  files['[Content_Types].xml'] = types(content);
  return zip(files);
}

export const diagram = {
  empty: () => ({ pages: [{ name: 'Page 1', shapes: [] }] }),
  schema, render, operations, apply, applyBatch
};
