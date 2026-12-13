import { strFromU8, unzipSync } from 'fflate';
import { XMLValidator } from 'fast-xml-parser';
import { maxBytes } from './converter.mjs';
import { editable, format } from './formats.mjs';

function requireCheck(condition, message) {
  if (!condition) throw new Error('Verification failed: ' + message);
}

const primary = {
  docx: 'word/document.xml', xlsx: 'xl/workbook.xml',
  pptx: 'ppt/presentation.xml', vsdx: 'visio/document.xml'
};
const expandedLimit = 64 * 1024 * 1024;
const odf = {
  odt: 'text', ott: 'text-template', ods: 'spreadsheet', ots: 'spreadsheet-template',
  odp: 'presentation', otp: 'presentation-template', odg: 'graphics'
};
const odfType = ext => 'application/vnd.oasis.opendocument.' + odf[ext];

// Source files can contain arbitrary XML and binary assets. Inspect the ZIP
// directory only. Don't inflate entries, parse source XML or extract files.
export function verifyEditableCopy(bytes, ext) {
  requireCheck(Object.hasOwn(primary, ext), 'unsupported editable copy format');
  requireCheck(bytes instanceof Uint8Array && bytes.length >= 100 && bytes.length <= maxBytes &&
    bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4, 'expected an Office ZIP package');
  const required = new Set(['[Content_Types].xml', '_rels/.rels', primary[ext]]);
  const seen = new Set();
  let expanded = 0, packed = 0;
  try {
    unzipSync(bytes, { filter({ name, size, originalSize, compression }) {
      expanded += originalSize;
      packed += size;
      requireCheck(seen.size < 8192 && name.length && name.length <= 1024 && !seen.has(name) &&
        !/^[\\/]|[\\\0]|(?:^|\/)\.\.?(?:\/|$)/.test(name), 'invalid or duplicate package entry');
      requireCheck(Number.isSafeInteger(size) && Number.isSafeInteger(originalSize) &&
        packed <= bytes.length && expanded <= expandedLimit &&
        (compression === 8 || (compression === 0 && size === originalSize)), 'unsupported or oversized package');
      seen.add(name);
      if (required.delete(name)) requireCheck(size > 0 && originalSize >= 32, 'empty package part');
      return false;
    } });
  } catch (error) {
    if (error.message.startsWith('Verification failed:')) throw error;
    throw new Error('Verification failed: malformed Office ZIP package');
  }
  requireCheck(!required.size, 'missing ' + [...required].join(', ') + ' for .' + ext);
}

// Only inspect our own, hash-verified writer outputs. This is a structural
// smoke test, not a complete schema validator or a claim about playback.
export function verifyBytes(bytes, ext) {
  const report = { verified: true, format: ext };
  const n = (s, re) => (s.match(re) || []).length;
  const valid = (text, name) => requireCheck(XMLValidator.validate(text) === true, 'malformed XML in ' + name);
  if (['txt','csv','tsv','md','htm','html','fb2','fodt','fods','fodp'].includes(ext)) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (['fb2','fodt','fods','fodp'].includes(ext)) valid(text, ext);
    if (ext.startsWith('fod')) {
      const mime = /<office:document\s[^>]*\boffice:mimetype="([^"]+)"/.exec(text)?.[1];
      requireCheck(mime === odfType(ext.slice(1)), 'unexpected flat OpenDocument MIME type');
    }
    return { ...report, characters: text.length };
  }
  if (ext === 'pdf' || ext === 'pdfa') {
    const s = bytes.toString('latin1');
    const pages = n(s, /\/Type\s*\/Page\b/g);
    requireCheck(s.startsWith('%PDF-') && s.includes('%%EOF') && pages, 'no PDF pages or missing EOF');
    if (ext === 'pdfa') requireCheck(s.includes('pdfaid:part'), 'missing PDF/A marker');
    return { ...report, pages };
  }
  const magic = { xls: 'd0cf11e0a1b11ae1', rtf: '7b5c727466', png: '89504e470d0a1a0a',
    jpg: 'ffd8ff', jpeg: 'ffd8ff', gif: '47494638', bmp: '424d' };
  if (Object.hasOwn(magic, ext)) {
    requireCheck(bytes.subarray(0, 12).toString('hex').startsWith(magic[ext]), 'wrong signature');
    return { ...report, signature: true };
  }
  let size = 0;
  const parts = unzipSync(bytes, { filter(entry) {
    size += entry.originalSize;
    requireCheck(size <= expandedLimit, 'package exceeds the inspection limit');
    return /\.(xml|rels)$/.test(entry.name) || entry.name === 'mimetype' || entry.name === 'xl/workbook.bin';
  } });
  const keys = Object.keys(parts);
  const get = part => {
    requireCheck(Object.hasOwn(parts, part), 'missing ' + part);
    // Reuse validated text for structural counts. Leave the binary
    // workbook untouched since only its presence and size are checked.
    if (typeof parts[part] !== 'string') parts[part] = strFromU8(parts[part]);
    return parts[part];
  };
  for (const key of keys) if (/\.(xml|rels)$/.test(key)) valid(get(key), key);
  report.partsChecked = keys.length;
  if (ext === 'epub' || Object.hasOwn(odf, ext)) {
    requireCheck(get('mimetype') === (ext === 'epub' ? 'application/epub+zip' : odfType(ext)), 'unexpected MIME type');
    get(ext === 'epub' ? 'META-INF/container.xml' : 'content.xml');
    return report;
  }
  get('[Content_Types].xml');
  get('_rels/.rels');
  const { editor, writer } = format(ext);
  requireCheck(writer === 'native' || ext === 'xlsb', 'unexpected package format');
  const main = ext === 'xlsb' ? 'xl/workbook.bin' : primary[editable[editor]];
  requireCheck(parts[main]?.length, 'missing ' + main);
  if (ext === 'xlsb') {
    return report;
  } else if (editor === 'word') {
    report.paragraphs = n(get('word/document.xml'), /<w:p(?:\s|>)/g);
    requireCheck(report.paragraphs, 'no paragraphs');
  } else if (editor === 'cell') {
    report.sheets = n(get('xl/workbook.xml'), /<sheet\s/g);
    requireCheck(report.sheets, 'no sheets');
    report.links = 0;
    for (let i = 1; i <= report.sheets; i++) {
      report.links += n(get('xl/worksheets/sheet' + i + '.xml'), /<hyperlink\s/g);
    }
  } else if (editor === 'slide') {
    report.slides = n(get('ppt/presentation.xml'), /<p:sldId\s/g);
    requireCheck(report.slides, 'no slides');
    report.durationsMs = [];
    report.notes = 0;
    for (let i = 1; i <= report.slides; i++) {
      const slide = get('ppt/slides/slide' + i + '.xml');
      const notes = get('ppt/notesSlides/notesSlide' + i + '.xml');
      if (/<a:t(?: [^>]*)?>[^<]+/.test(notes)) report.notes++;
      const auto = slide.match(/\badvTm="(\d+)"/);
      report.durationsMs.push(auto ? Number(auto[1]) : null);
    }
  } else if (editor === 'diagram') {
    report.pages = keys.filter(k => /^visio\/(?:pages\/page|masters\/master)\d+\.xml$/.test(k)).length;
    requireCheck(report.pages, 'no drawing pages or masters');
  } else throw new Error('No matching document part.');
  return report;
}
