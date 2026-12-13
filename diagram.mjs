import { open } from 'node:fs/promises';
import { extname, posix } from 'node:path';
import { unzipSync } from 'fflate';
import { XMLParser } from 'fast-xml-parser';

const mib = 1024 * 1024;
const maxPages = 100;
const maxLabels = 1000;
const maxCharacters = 30000;

async function readBytes(filePath) {
  const handle = await open(filePath, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > 32 * mib) throw new Error('Expected a diagram file up to 32 MiB.');
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

function readParts(bytes, item) {
  const base = `visio/${item}s/`;
  const content = new RegExp(`^${base}${item}[0-9]+\\.xml$`);
  const index = `${base}${item}s.xml`;
  const relations = `${base}_rels/${item}s.xml.rels`;
  let expanded = 0;
  let entries = 0;
  const parts = unzipSync(bytes, {
    filter({ name, originalSize, size }) {
      if (++entries > 10000) throw new Error('Too many diagram archive entries.');
      if (!content.test(name) && name !== index && name !== relations) return false;
      expanded += Math.max(originalSize, size);
      if (expanded > 16 * mib) throw new Error('Diagram XML exceeds 16 MiB.');
      return true;
    }
  });
  return { base, parts, indexXml: parts[index], relationsXml: parts[relations] };
}

function xml(bytes, root) {
  if (!bytes) return [];
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(source)) throw new Error('Unsupported diagram XML declaration.');
  // Ordered parsing keeps text split by inline Visio formatting in its original order.
  const parser = new XMLParser({
    preserveOrder: true, removeNSPrefix: true, ignoreAttributes: false,
    attributeNamePrefix: '', parseTagValue: false, trimValues: false
  });
  const document = parser.parse(source, true).find(node => node[root]);
  if (!document) throw new Error('Unexpected Visio XML structure.');
  return document[root];
}

function* shapeLabels(nodes) {
  for (const node of nodes) {
    if (node.Shapes) yield* shapeLabels(node.Shapes);
    if (!node.Shape || ['1', 'true'].includes(node[':@']?.Del)) continue;
    const hidden = node.Shape.some(child => child.Cell && child[':@']?.N === 'HideText' &&
      ['1', 'true'].includes(child[':@'].V));
    const runs = node.Shape.find(child => child.Text)?.Text;
    if (runs && !hidden) {
      const text = runs.map(run => run['#text'] ?? '').join('').trim();
      if (text) yield text;
    }
    yield* shapeLabels(node.Shape);
  }
}

// A stencil stores its items as masters. Other Visio files store sheets as pages.
function diagramType(filePath) {
  const extension = extname(filePath).toLowerCase();
  if (!/^\.vs[dst][xm]$/.test(extension) || /^[\\/]{2}|:\/\//.test(filePath)) {
    throw new Error('Select a local Visio drawing, stencil or template.');
  }
  return extension.startsWith('.vss') ? 'Master' : 'Page';
}

export async function readDiagram(filePath) {
  diagramType(filePath);
  return readDiagramBytes(await readBytes(filePath), filePath);
}

export function readDiagramBytes(bytes, filePath) {
  const type = diagramType(filePath);
  if (!(bytes instanceof Uint8Array) || bytes.length > 32 * mib) throw new Error('Expected a diagram file up to 32 MiB.');
  const { base, parts, indexXml, relationsXml } = readParts(bytes, type.toLowerCase());
  const index = xml(indexXml, type + 's');
  const relations = xml(relationsXml, 'Relationships');
  const paths = new Map();
  for (const relation of relations) {
    const attrs = relation[':@'];
    if (!relation.Relationship || !attrs?.Id || !attrs.Target || attrs.TargetMode === 'External') continue;
    // Resolve only as a key in the already filtered ZIP parts.
    paths.set(attrs.Id, posix.resolve('/', base, attrs.Target).slice(1));
  }
  const pages = [];
  let remaining = maxCharacters;
  let labelsLeft = maxLabels;
  const seen = new Set();
  let truncated = false;
  for (const entry of index) {
    if (!entry[type]) continue;
    const id = entry[type].find(child => child.Rel)?.[':@']?.id;
    const key = paths.get(id);
    if (!key || !Object.hasOwn(parts, key) || seen.has(key)) {
      truncated = true;
      continue;
    }
    if (pages.length === maxPages) return { pages, truncated: true };
    seen.add(key);
    const name = entry[':@']?.Name || entry[':@']?.NameU || `${type} ${pages.length + 1}`;
    if (name.length > 160) truncated = true;
    const labels = [];
    pages.push({ name: name.slice(0, 160), labels });
    for (const text of shapeLabels(xml(parts[key], type + 'Contents'))) {
      if (!labelsLeft || !remaining) return { pages, truncated: true };
      labels.push(text.slice(0, remaining));
      if (text.length > remaining) return { pages, truncated: true };
      remaining -= text.length;
      labelsLeft--;
    }
  }
  if (!pages.length) throw new Error('No readable Visio pages or masters were found.');
  return { pages, truncated };
}
