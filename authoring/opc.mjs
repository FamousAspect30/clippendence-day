import { strToU8, zipSync } from 'fflate';

export const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

// Only writers supply part paths, content types and relationship kinds.
export function xml(value) {
  const text = String(value);
  if (!text.isWellFormed() || /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/u.test(text)) {
    throw new Error('Text contains invalid XML characters.');
  }
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

export function zip(entries) {
  return zipSync(Object.fromEntries(Object.entries(entries).map(([name, value]) =>
    [name, typeof value === 'string' ? strToU8(value) : value])), { level: 6 });
}

export function rels(entries) {
  const prefix = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  return header + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    entries.map(([kind, target, external], i) => '<Relationship Id="rId' + (i + 1) +
      '" Type="' + xml(kind.includes('://') ? kind : prefix + kind) + '" Target="' +
      xml(target) + '"' + (external ? ' TargetMode="External"' : '') + '/>').join('') +
    '</Relationships>';
}

export function types(overrides) {
  return header + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    Object.entries(overrides).map(([path, type]) =>
      '<Override PartName="/' + xml(path) + '" ContentType="' + xml(type) + '"/>').join('') + '</Types>';
}
