import { verifyBytes } from './verify.mjs';
import { convert, convertPages, isThumbnail } from './converter.mjs';
import { editable } from './formats.mjs';
import { digest } from './recovery.mjs';

// Build the renderer per file store. The caller always checks the on-disk
// revision and parses its model before we inspect or reuse any images.
export function createPreview({ renderBase, nativeBytes }) {
  // Reuse only images from this server and this exact checked revision.
  // The caller opts into rendering ahead. Keep one bounded batch in memory.
  let batch;
  async function renderedPages(row, type, count) {
    const key = [row.revision, row.hash, type].join(':');
    if (batch?.key !== key) {
      const bytes = type === 'pdf' ? row.raw : nativeBytes(row);
      batch = { key, images: convertPages(bytes, type, count) };
    }
    const current = batch;
    try {
      return await current.images;
    } catch (error) {
      if (batch === current) batch = undefined;
      throw error;
    }
  }
  function pageReport(pages) {
    return { content: [{ type: 'text', text: JSON.stringify({ pages }) }] };
  }
  // convertPages already checked every PNG, including each chunk CRC.
  function dimensionsAndHash(png) {
    return {
      width: png.readUInt32BE(16),
      height: png.readUInt32BE(20),
      bytes: png.length,
      sha256: digest(png),
    };
  }
  function imageInfo(png) {
    if (!isThumbnail(png)) throw new Error('Invalid preview image from the local converter.');
    return dimensionsAndHash(png);
  }
  function previewResult(png, summary) {
    return {
      content: [
        summary
          ? { type: 'text', text: JSON.stringify(imageInfo(png)) }
          : { type: 'image', mimeType: 'image/png', data: png.toString('base64') },
      ],
    };
  }

  return async function preview(
    row,
    kind,
    ext,
    { index = 1, prefetch = false, summary = false, all = false, savedPdf = false },
  ) {
    let model = row.model;
    if (savedPdf) {
      if (!['pdf', 'pdfa'].includes(ext)) throw new Error('Choose a saved PDF for this preview.');
      if (all && (index !== 1 || !summary)) throw new Error('Use all with summary, starting at index 1.');
      const count = verifyBytes(row.raw, ext).pages;
      if (count > 32 || index > count)
        throw new Error('PDF preview requires a valid page in a file of up to 32 pages.');
      const images = await renderedPages(row, 'pdf', count);
      if (!images) throw new Error('The local converter could not render the saved PDF pages.');
      return all ? pageReport(images.map(dimensionsAndHash)) : previewResult(images[index - 1], summary);
    }
    if (all && (index !== 1 || !summary || !['slide', 'diagram'].includes(kind))) {
      throw new Error('Use all only for a slide or drawing summary, starting at index 1.');
    }
    if (kind === 'word') {
      const groups = [[]];
      for (const p of model.paragraphs) {
        if (p.pageBreakBefore && groups.at(-1).length) groups.push([]);
        groups.at(-1).push(p.pageBreakBefore ? { ...p, pageBreakBefore: false } : p);
      }
      if (!groups[index - 1])
        throw new Error('Preview index exceeds the number of explicit document sections.');
      model = { paragraphs: groups[index - 1] };
    }
    if (kind !== 'word') {
      const key = { cell: 'sheets', diagram: 'pages', slide: 'slides' }[kind];
      const entry = model[key][index - 1];
      if (!entry) throw new Error('Preview index out of bounds.');
      if (all && model[key].length > 32) throw new Error('Request individual previews above 32 pages.');
      if ((all || prefetch) && kind !== 'cell' && model[key].length > 1 && model[key].length <= 32) {
        const images = await renderedPages(row, editable[kind], model[key].length);
        if (all && images) return pageReport(images.map(dimensionsAndHash));
        const image = images?.[index - 1];
        if (image) return previewResult(image, summary);
      }
      if (all) {
        // Older converters can render only one frame per call.
        const pages = [];
        for (const one of model[key]) {
          pages.push(imageInfo(await convert(renderBase({ [key]: [one] }), editable[kind], 'png')));
        }
        return pageReport(pages);
      }
      model = { [key]: [entry] };
    }
    const png = await convert(renderBase(model), editable[kind], 'png');
    return previewResult(png, summary);
  };
}
