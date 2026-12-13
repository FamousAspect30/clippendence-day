import { convert, convertPages, isThumbnail, maxBytes } from './converter.mjs';

// Keep only the most recent batch for each of slides, diagrams and PDFs.
// A late PDF preview must not evict slides needed by the next media encoder.
// Callers always verify saved bytes and revision before requesting a batch.
export function createPageRenderer({ nativeBytes, renderBase, batch = convertPages, single = convert }) {
  const inFlight = new Map();
  const cache = new Map();
  let retained = 0;

  function evict(type) {
    const old = cache.get(type);
    if (!old) return;
    retained -= old.bytes;
    cache.delete(type);
  }

  function remember(type, key, pages) {
    const bytes = pages.reduce((total, png) => total + png.length, 0);
    if (bytes > maxBytes) return;
    evict(type);
    while (retained + bytes > maxBytes) evict(cache.keys().next().value);
    cache.set(type, { key, pages, bytes });
    retained += bytes;
  }

  async function render(row, type, count) {
    const input = type === 'pdf' ? row.raw : nativeBytes(row);
    const pages = await batch(input, type, count);
    if (pages || type !== 'pptx') return pages;

    // Older converters may support only one slide per call. Rebuild each
    // frame from the checked model. Keep the normal batch size limit.
    const images = [];
    let size = 0;
    for (const slide of row.model.slides) {
      const png = await single(renderBase({ slides: [slide] }), 'pptx', 'png');
      size += png.length;
      if (size > maxBytes || !isThumbnail(png)) throw Error('Invalid or oversized slide previews.');
      images.push(png);
    }
    return images;
  }

  return function renderedPages(row, type, count) {
    const key = [row.revision, row.hash, type, count].join(':');
    const cached = cache.get(type);
    if (cached?.key === key) return Promise.resolve(cached.pages);
    const active = inFlight.get(key);
    if (active) return active;
    const job = render(row, type, count)
      .then((pages) => {
        if (pages) remember(type, key, pages);
        return pages;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, job);
    return job;
  };
}
