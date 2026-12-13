import { strToU8, zipSync } from 'fflate';
import { header, xml } from './opc.mjs';

// OpenDocument 1.3, parts 2 (packaging) and 3 (document schema). Flat and
// packaged files use the same body and automatic styles, but different roots.
const odf = 'urn:oasis:names:tc:opendocument:xmlns:';
const ns = Object.entries({
  office: 'office', text: 'text', table: 'table', style: 'style', draw: 'drawing',
  presentation: 'presentation', svg: 'svg-compatible', fo: 'xsl-fo-compatible'
}).map(([k, v]) => 'xmlns:' + k + '="' + odf + v + ':1.0"').join(' ') +
  ' xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.3"';
const kinds = {
  fodt: 'text', odt: 'text', ott: 'text',
  fods: 'spreadsheet', ods: 'spreadsheet', ots: 'spreadsheet',
  fodp: 'presentation', odp: 'presentation', otp: 'presentation', odg: 'drawing'
};
const inches = px => Number((px / 96).toFixed(6)) + 'in';
const content = s => xml(s).replace(/\r\n?|\n|\t| {2,}|^ | $/g, str => {
  if (str === '\t') return '<text:tab/>';
  if (str.startsWith(' ')) return '<text:s text:c="' + str.length + '"/>';
  return '<text:line-break/>';
});
function makeStyles() {
  const styles = new Map();
  return {
    use(family, props, prefix) {
      const key = family + props;
      if (!styles.has(key)) {
        const name = 's' + (styles.size + 1);
        styles.set(key, { name, def: '<style:style style:name="' + name + '" style:family="' + family + '">' +
          props + '</style:style>' });
      }
      return ' ' + prefix + ':style-name="' + styles.get(key).name + '"';
    },
    definitions: () => [...styles.values()].map(s => s.def).join('')
  };
}

function paragraphs(model, styles) {
  return model.paragraphs.map(entry => {
    const p = typeof entry === 'string' ? { text: entry } : entry;
    const level = { heading1: 1, heading2: 2 }[p.style];
    const size = { title: 22, heading1: 18, heading2: 15 }[p.style];
    let attrs = size ? ' fo:font-size="' + size + 'pt"' : '';
    if (p.bold ?? size) attrs += ' fo:font-weight="bold"';
    if (p.italic) attrs += ' fo:font-style="italic"';
    const props = (p.pageBreakBefore ? '<style:paragraph-properties fo:break-before="page"/>' : '') +
      (attrs ? '<style:text-properties' + attrs + '/>' : '');
    const style = props ? styles.use('paragraph', props, 'text') : '';
    return (level ? '<text:h text:outline-level="' + level + '"' : '<text:p') + style + '>' +
      content(p.text) + (level ? '</text:h>' : '</text:p>');
  }).join('');
}

function tables(model, styles) {
  return model.sheets.map(sheet => {
    const links = new Map((sheet.links ?? []).map(({ address, url }) => {
      const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(address.replaceAll('$', '').toUpperCase());
      let col = 0;
      for (const c of letters) col = 26 * col + c.charCodeAt(0) - 64;
      return [(+row - 1) + ',' + (col - 1), url];
    }));
    const wrap = sheet.wrap ? styles.use('table-cell', '<style:table-cell-properties fo:wrap-option="wrap"/>', 'table') : '';
    const cols = sheet.rows.reduce((n, r) => Math.max(n, r.length), Math.max(1, sheet.widths?.length ?? 0));
    const columns = Array.from({ length: cols }, (_, i) => {
      const width = sheet.widths?.[i];
      const style = width ? styles.use('table-column', '<style:table-column-properties style:column-width="' +
        inches(7 * width + 5) + '"/>', 'table') : '';
      return '<table:table-column' + style + '/>';
    }).join('');
    const rows = (sheet.rows.length ? sheet.rows : [[null]]).map((row, r) => {
      const cells = row.map((v, c) => {
        if (v === null) return '<table:table-cell/>';
        const type = typeof v === 'number' ? 'float' : typeof v;
        const attr = type === 'float' ? ' office:value="' + v + '"' :
          type === 'boolean' ? ' office:boolean-value="' + v + '"' : '';
        const link = links.get(r + ',' + c);
        const text = link ? '<text:a xlink:type="simple" xlink:href="' + xml(link) + '">' + content(v) + '</text:a>' : content(v);
        return '<table:table-cell' + wrap + ' office:value-type="' + type + '"' + attr + '><text:p>' +
          text + '</text:p></table:table-cell>';
      }).join('');
      return '<table:table-row>' + (cells || '<table:table-cell/>') + '</table:table-row>';
    }).join('');
    return '<table:table table:name="' + xml(sheet.name) + '">' + columns + rows + '</table:table>';
  }).join('');
}

function drawings(model, styles, kind) {
  const fill = color => color ? 'draw:fill="solid" draw:fill-color="' + xml(color) + '"' : 'draw:fill="none"';
  function frame(box) {
    const style = styles.use('graphic', '<style:graphic-properties draw:stroke="none" ' + fill(box.fill) + '/>', 'draw');
    const textStyle = (box.fontSize ? ' fo:font-size="' + box.fontSize + 'pt"' : '') +
      (box.bold ? ' fo:font-weight="bold"' : '') + (box.color ? ' fo:color="' + xml(box.color) + '"' : '');
    const para = styles.use('paragraph', '<style:paragraph-properties fo:text-align="' + (box.align ?? 'left') +
      '"/><style:text-properties' + textStyle + '/>', 'text');
    return '<draw:frame' + style + ' svg:x="' + inches(box.x) + '" svg:y="' + inches(box.y) +
      '" svg:width="' + inches(box.width) + '" svg:height="' + inches(box.height) + '"><draw:text-box>' +
      '<text:p' + para + '>' + content(box.text ?? '') + '</text:p></draw:text-box></draw:frame>';
  }
  return model.slides.map(({ title, body, boxes = [], background, notes, durationSeconds, transition }, i) => {
    let attrs = background ? ' ' + fill(background) : '';
    if (kind === 'presentation' && durationSeconds != null) {
      attrs += ' presentation:transition-type="automatic" presentation:duration="PT' +
        Math.round(durationSeconds * 1000) / 1000 + 'S"';
    }
    if (kind === 'presentation' && transition === 'fade') attrs += ' presentation:transition-style="dissolve"';
    const style = attrs ? styles.use('drawing-page', '<style:drawing-page-properties' + attrs + '/>', 'draw') : '';
    const heading = title ? frame({ x: 56, y: 32, width: 1168, height: 104, text: title, fontSize: 36 }) : '';
    const copy = body ? frame({ x: 56, y: title ? 152 : 48, width: 1168, height: title ? 520 : 624, text: body, fontSize: 20 }) : '';
    const speaker = notes && kind === 'presentation'
      ? '<presentation:notes><draw:frame presentation:class="notes" svg:x="1in" svg:y="5in" svg:width="6in" svg:height="5in">' +
        '<draw:text-box><text:p>' + content(notes) + '</text:p></draw:text-box></draw:frame></presentation:notes>' : '';
    return '<draw:page draw:name="Page ' + (i + 1) + '" draw:master-page-name="Default"' + style + '>' +
      heading + copy + boxes.map(frame).join('') + speaker + '</draw:page>';
  }).join('');
}

export function renderFlat(model, ext) {
  if (!Object.hasOwn(kinds, ext)) throw new Error('Unknown OpenDocument format.');
  const kind = kinds[ext];
  const mime = 'application/vnd.oasis.opendocument.' + (kind === 'drawing' ? 'graphics' : kind) +
    (ext.startsWith('ot') ? '-template' : '');
  const styles = makeStyles();
  const pages = kind === 'presentation' || kind === 'drawing';
  const inner = pages ? drawings(model, styles, kind) : kind === 'text' ? paragraphs(model, styles) : tables(model, styles);
  const body = '<office:body><office:' + kind + '>' + inner + '</office:' + kind + '></office:body>';
  const layout = pages ? '<style:page-layout style:name="wide"><style:page-layout-properties fo:page-width="' +
    inches(1280) + '" fo:page-height="' + inches(720) + '" style:print-orientation="landscape"/></style:page-layout>' : '';
  const master = pages ? '<office:master-styles><style:master-page style:name="Default" style:page-layout-name="wide"/></office:master-styles>' : '';
  const automatic = defs => '<office:automatic-styles>' + defs + '</office:automatic-styles>';
  if (ext.startsWith('f')) {
    return strToU8(header + '<office:document ' + ns + ' office:mimetype="' + mime + '">' +
      '<office:styles/>' + automatic(layout + styles.definitions()) + master + body + '</office:document>');
  }
  // The MIME declaration must be the first entry, with no compression or extra fields.
  const manifest = header + '<manifest:manifest xmlns:manifest="' + odf + 'manifest:1.0" manifest:version="1.3">' +
    '<manifest:file-entry manifest:full-path="/" manifest:media-type="' + mime + '" manifest:version="1.3"/>' +
    '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>' +
    '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>';
  return zipSync({
    mimetype: [strToU8(mime), { level: 0 }],
    'META-INF/manifest.xml': strToU8(manifest),
    'content.xml': strToU8(header + '<office:document-content ' + ns + '>' +
      automatic(styles.definitions()) + body + '</office:document-content>'),
    'styles.xml': strToU8(header + '<office:document-styles ' + ns + '><office:styles/>' +
      automatic(layout) + master + '</office:document-styles>')
  });
}
