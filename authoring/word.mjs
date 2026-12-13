import { createHash } from 'node:crypto';
import { strToU8 } from 'fflate';
import { z } from 'zod';
import { header, rels, types, xml, zip } from './opc.mjs';

const limit = 10000;
const index = z.int().min(1).max(limit).describe('Paragraph number, starting at 1.');
const text = z.string().max(32000).refine(
  value => value.isWellFormed() && !/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/u.test(value),
  'Text contains invalid characters.');
const spacingPt = z.number().min(0).max(72).optional();
const styled = z.strictObject({
  text,
  style: z.enum(['normal', 'title', 'heading1', 'heading2']).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  fontSize: z.number().min(1).max(400).optional().describe('Points, rounded to the nearest half-point in Word.'),
  spacingBeforePt: spacingPt,
  spacingAfterPt: spacingPt,
  keepNext: z.boolean().optional(),
  pageBreakBefore: z.boolean().optional()
});
const paragraph = z.union([text, styled]);
const patch = z.union([text, styled.partial().refine(p => Object.keys(p).length > 0,
  'Supply at least one paragraph field.')]);
const asObject = p => typeof p === 'string' ? { text: p } : p;

export const word = {
  empty: () => ({ paragraphs: [''] }),
  schema: z.strictObject({ paragraphs: z.array(paragraph).min(1).max(limit) }),
  operations: [
    z.strictObject({ op: z.literal('add_paragraph'), index: index.optional(), paragraph })
      .describe('Insert before the specified paragraph, or append when index is omitted.'),
    z.strictObject({ op: z.literal('update_paragraph'), index, paragraph: patch })
      .describe('Replace the text or update style fields. Omitted fields stay unchanged.'),
    z.strictObject({ op: z.literal('delete_paragraph'), index })
  ],
  apply({ paragraphs }, operation) {
    const n = (operation.index ?? paragraphs.length + 1) - 1;
    if (n < 0 || n > paragraphs.length || (n === paragraphs.length && operation.op !== 'add_paragraph')) {
      throw new Error('Paragraph number out of range.');
    }
    switch (operation.op) {
      case 'add_paragraph':
        if (paragraphs.length >= limit) throw new Error('Document exceeds 10,000 paragraphs.');
        paragraphs.splice(n, 0, operation.paragraph);
        break;
      case 'update_paragraph': {
        const old = paragraphs[n];
        paragraphs[n] = typeof old === 'string' && typeof operation.paragraph === 'string'
          ? operation.paragraph : { ...asObject(old), ...asObject(operation.paragraph) };
        break;
      }
      case 'delete_paragraph':
        if (paragraphs.length === 1) throw new Error('Keep at least one paragraph.');
        paragraphs.splice(n, 1);
        break;
      default:
        throw new Error('Unsupported document operation.');
    }
  },
  render
};

const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const wordTypes = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
const mainTypes = {
  docx: wordTypes + 'document.main+xml',
  dotx: wordTypes + 'template.main+xml',
  docm: 'application/vnd.ms-word.document.macroEnabled.main+xml',
  dotm: 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml'
};

const styles = { normal: 'Normal', title: 'Title', heading1: 'Heading1', heading2: 'Heading2' };
function heading(id, name, size, level) {
  const outline = level === undefined ? '' : '<w:outlineLvl w:val="' + level + '"/>';
  return '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' +
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:keepNext/>' + outline + '</w:pPr>' +
    '<w:rPr><w:b/><w:sz w:val="' + size + '"/></w:rPr></w:style>';
}

const stylePart = header + '<w:styles ' + ns + '>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  heading('Title', 'Title', 36) + heading('Heading1', 'heading 1', 30, 0) +
  heading('Heading2', 'heading 2', 26, 1) + '</w:styles>';

function wordParagraph(p) {
  // Word uses twips for paragraph spacing and half-points for font sizes.
  const spacing = (p.spacingBeforePt === undefined ? '' : ' w:before="' + Math.round(p.spacingBeforePt * 20) + '"') +
    (p.spacingAfterPt === undefined ? '' : ' w:after="' + Math.round(p.spacingAfterPt * 20) + '"');
  const properties = (p.style ? '<w:pStyle w:val="' + styles[p.style] + '"/>' : '') +
    (p.keepNext === undefined ? '' : '<w:keepNext w:val="' + Number(p.keepNext) + '"/>') +
    (p.pageBreakBefore ? '<w:pageBreakBefore/>' : '') +
    (spacing ? '<w:spacing' + spacing + '/>' : '');
  const size = p.fontSize === undefined ? '' : Math.round(p.fontSize * 2);
  const run = (p.bold === undefined ? '' : '<w:b w:val="' + Number(p.bold) + '"/>') +
    (p.italic === undefined ? '' : '<w:i w:val="' + Number(p.italic) + '"/>') +
    (size ? '<w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/>' : '');
  // Keep soft line breaks and tabs inside the same editable paragraph.
  const content = p.text.split(/(\r\n?|\n|\t)/).map(part => {
    if (part === '\t') return '<w:tab/>';
    if (/^[\r\n]/.test(part)) return '<w:br/>';
    return part ? '<w:t xml:space="preserve">' + xml(part) + '</w:t>' : '';
  }).join('');
  return '<w:p>' + (properties ? '<w:pPr>' + properties + '</w:pPr>' : '') +
    '<w:r>' + (run ? '<w:rPr>' + run + '</w:rPr>' : '') + content + '</w:r></w:p>';
}

function officeDocument(items, ext) {
  if (!Object.hasOwn(mainTypes, ext)) throw new Error('Unsupported document format.');
  return zip({
    '[Content_Types].xml': types({
      'word/document.xml': mainTypes[ext],
      'word/styles.xml': wordTypes + 'styles+xml'
    }),
    '_rels/.rels': rels([['officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': rels([['styles', 'styles.xml']]),
    'word/document.xml': header + '<w:document ' + ns + '><w:body>' +
      items.map(wordParagraph).join('') + '<w:sectPr/></w:body></w:document>',
    'word/styles.xml': stylePart
  });
}

function markdown(p) {
  const prefix = { title: '# ', heading1: '## ', heading2: '### ' }[p.style] ?? '';
  const stars = (p.bold ? '**' : '') + (p.italic ? '*' : '');
  // Paragraph content is literal text, including any supplied image syntax or raw HTML.
  const value = p.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\\x60*_[\]#|~]/g, '\\$&').replace(/\r\n?|\n/g, '  \n');
  return prefix + (value ? stars + value + stars : '');
}

function marked(text, p, emphasis) {
  if (!text) return '';
  let content = p.italic ? '<' + emphasis + '>' + text + '</' + emphasis + '>' : text;
  if (p.bold) content = '<strong>' + content + '</strong>';
  return content;
}

function html(items, title) {
  const body = items.map(p => {
    const tag = { title: 'h1', heading1: 'h2', heading2: 'h3' }[p.style] ?? 'p';
    const start = p.pageBreakBefore ? ' style="break-before:page"' : '';
    return '<' + tag + start + '>' + (marked(xml(p.text), p, 'em') || '<br>') + '</' + tag + '>';
  }).join('\n');
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + xml(title) + '</title>' +
    '<style>body{white-space:pre-wrap}</style></head><body>' + body + '</body></html>';
}

function fictionBook(items, title) {
  const body = items.map(p => {
    const tag = p.style && p.style !== 'normal' ? 'subtitle' : 'p';
    return p.text.split(/\r\n?|\n/).map(line =>
      line ? '<' + tag + '>' + marked(xml(line), p, 'emphasis') + '</' + tag + '>' : '<empty-line/>').join('');
  }).join('');
  const id = createHash('sha256').update(body).digest('hex');
  return header + '<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">' +
    '<description><title-info><genre>unrecognised</genre><author><nickname>Unknown</nickname></author>' +
    '<book-title>' + xml(title) + '</book-title><lang>und</lang></title-info>' +
    '<document-info><author><nickname>Clippendence Day</nickname></author>' +
    '<date/><id>' + id + '</id><version>1.0</version></document-info></description>' +
    '<body><section>' + body + '</section></body></FictionBook>';
}

function render({ paragraphs }, ext = 'docx') {
  const items = paragraphs.map(asObject);
  const title = items.find(p => p.style === 'title')?.text || 'Untitled';
  switch (ext) {
    case 'txt': return strToU8(items.map(p => p.text).join('\n'));
    case 'md': return strToU8(items.map(markdown).join('\n\n'));
    case 'htm':
    case 'html': return strToU8(html(items, title));
    case 'fb2': return strToU8(fictionBook(items, title));
    default: return officeDocument(items, ext);
  }
}
