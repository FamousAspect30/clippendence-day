import { drain } from '../workers.mjs';
import { execFile } from 'node:child_process';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { unzipSync } from 'fflate';
import { officePaths } from './formats.mjs';
import { converterEnvironment } from './installation.mjs';
import { header, xml } from './opc.mjs';

// ONLYOFFICE/core Common/OfficeFileFormats.h. The desktop build uses PDF
// output + an archival flag and a separate enum for thumbnail encodings.
const codes = { docx: 65, odt: 67, rtf: 68, epub: 72, ott: 79, pptx: 129, odp: 131, otp: 138,
  xlsx: 257, xls: 258, ods: 259, xlsb: 264, ots: 266, pdf: 513, pdfa: 513,
  jpg: 1025, jpeg: 1025, gif: 1028, png: 1029, bmp: 1032, vsdx: 16385 };
const thumbnail = { bmp: 1, gif: 2, jpg: 3, jpeg: 3, png: 4 };
const signatures = { pdf: '255044462d', pdfa: '255044462d', png: '89504e470d0a1a0a',
  jpg: 'ffd8ff', jpeg: 'ffd8ff', gif: '47494638', bmp: '424d', xls: 'd0cf11e0a1b11ae1', rtf: '7b5c727466' };
export const maxBytes = 32 * 1024 * 1024;
const run = promisify(execFile);

const maxPageBytes = 5 * 1024 * 1024;
const pageHeader = Buffer.from(signatures.png + '0000000d49484452', 'hex');
const pageEnd = Buffer.from('0000000049454e44ae426082', 'hex');

export function isThumbnail(image) {
  if (!image.subarray(0, pageHeader.length).equals(pageHeader) ||
      !image.subarray(-pageEnd.length).equals(pageEnd)) return false;
  const width = image.readUInt32BE(16), height = image.readUInt32BE(20);
  // Word and workbook thumbnails can be portrait, e.g. 794 × 1123.
  if (!width || !height || width > 4096 || height > 4096 || width * height > 9000000) return false;
  let pixels = false;
  for (let i = 8; i + 12 <= image.length;) {
    const size = image.readUInt32BE(i), end = i + 8 + size;
    if (end + 4 > image.length) return false;
    const type = image.toString('latin1', i + 4, i + 8);
    if (zlib.crc32 && zlib.crc32(image.subarray(i + 4, end)) !== image.readUInt32BE(end)) return false;
    if (type === 'IDAT' && size) pixels = true;
    if (type === 'IEND') return pixels && !size && end + 4 === image.length;
    i = end + 4;
  }
  return false;
}

// Parse only the private converter's thumbnail ZIP, never a user-supplied archive.
// Validate before inflating. Image names may be ordered lexically (1, 10, 2).
export function unpackPages(bytes, count) {
  if (!Number.isInteger(count) || count < 1 || count > 100 || !Buffer.isBuffer(bytes) ||
      bytes.length < 22 || bytes.length > maxBytes || bytes.readUInt32LE(0) !== 0x04034b50) return null;
  const sizes = new Map();
  let expanded = 0, compressed = 0;
  try {
    const pages = unzipSync(bytes, { filter({ name, size, originalSize, compression }) {
      const page = /^image([1-9]\d{0,2})\.png$/.exec(name);
      expanded += originalSize;
      compressed += size;
      if (!page || Number(page[1]) > count || sizes.has(name) ||
          ![0, 8].includes(compression) || !Number.isSafeInteger(originalSize) ||
          originalSize < 57 || originalSize > maxPageBytes || expanded > maxBytes ||
          !Number.isSafeInteger(size) || size < 1 || compressed > bytes.length ||
          (compression === 0 && size !== originalSize)) {
        throw new Error('Unexpected thumbnail archive.');
      }
      sizes.set(name, originalSize);
      return true;
    } });
    if (sizes.size !== count) return null;
    const ordered = [];
    for (let i = 1; i <= count; i++) {
      const name = 'image' + i + '.png';
      const page = pages[name];
      if (!page || page.length !== sizes.get(name)) return null;
      const image = Buffer.from(page.buffer, page.byteOffset, page.byteLength);
      if (!isThumbnail(image)) return null;
      ordered.push(image);
    }
    return ordered;
  } catch {
    // A different or malformed converter response must not enter the preview cache.
    return null;
  }
}

export async function convertPages(bytes, from, count) {
  if (!['pptx', 'vsdx', 'pdf'].includes(from) || !Number.isInteger(count) || count < 1 || count > 100 ||
      !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxBytes) return null;
  return convertInternal(bytes, from, 'png', count);
}

export async function convert(bytes, from, to) {
  return convertInternal(bytes, from, to);
}

async function convertInternal(bytes, from, to, pageCount = 0) {
  if (!Object.hasOwn(codes, to) || !/^[a-z0-9]+$/.test(from)) throw new Error('Unsupported conversion.');
  const { converter, allFonts } = officePaths();
  if (pageCount && !converter) return null;
  if (!converter) throw new Error('This format needs the ONLYOFFICE x2t converter. Configure CLIPPENDENCE_X2T or use a native format.');
  const temp = await mkdtemp(join(tmpdir(), 'clippendence-convert-'));
  try {
    const input = join(temp, 'input.' + from);
    const output = join(temp, 'output.' + (to === 'pdfa' ? 'pdf' : to));
    const config = join(temp, 'task.xml');
    const tag = (field, value) => '<m_' + field + '>' + xml(value) + '</m_' + field + '>';
    const job = header + '<TaskQueueDataConvert>' + tag('sFileFrom', input) + tag('sFileTo', output) +
      (Object.hasOwn(codes, from) ? tag('nFormatFrom', codes[from]) : '') + tag('nFormatTo', codes[to]) +
      (allFonts ? tag('sFontDir', dirname(allFonts)) + tag('sAllFontsPath', allFonts) : '') +
      tag('sThemeDir', join(dirname(converter), '../editors/sdkjs/slide/themes')) +
      (to === 'pdfa' ? tag('bIsPDFA', 'true') : '') +
      (thumbnail[to] ? '<m_oThumbnail><first>' + !pageCount + '</first><format>' + thumbnail[to] +
        '</format><width>1280</width><height>720</height></m_oThumbnail>' : '') +
      '</TaskQueueDataConvert>';
    const options = { flag: 'wx', mode: 0o600 };
    await drain([writeFile(input, bytes, options), writeFile(config, job, options)]);
    try {
      await run(converter, [config], { cwd: dirname(converter), windowsHide: true, env: converterEnvironment(converter),
        timeout: 45000, maxBuffer: 256 * 1024 });
    } catch (e) {
      if (pageCount && !e.killed && Number.isInteger(e.code)) return null;
      throw new Error('ONLYOFFICE could not convert .' + from + ' to .' + to +
        ' (' + (e.killed ? 'timeout' : e.code) + '). Check converter support and the local font cache.');
    }
    const info = await lstat(output).catch(() => null);
    if (!info?.isFile() || !info.size || info.size > maxBytes) {
      if (pageCount) return null;
      throw new Error('Missing, empty or oversized converter output.');
    }
    const result = await readFile(output);
    if (pageCount) return unpackPages(result, pageCount);
    if (!result.subarray(0, 10).toString('hex').startsWith(signatures[to] ?? '504b0304')) {
      throw new Error('The converter did not produce the requested format.');
    }
    if (to === 'pdfa' && !result.includes('pdfaid:part')) throw new Error('Archival PDF output was not confirmed.');
    return result;
  } finally {
    // Only the private directory returned by mkdtemp is ever cleaned up.
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
