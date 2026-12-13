import { z } from 'zod';
import { discoverEncoder } from './installation.mjs';
import { encodeMedia } from './encoder.mjs';
import { verifyMedia } from './media-verify.mjs';
import { convertPages } from './converter.mjs';

export const mediaFormats = ['gif', 'webp', 'mp4', 'webm'];
export const mediaOptions = z.strictObject({
  width: z.int().min(320).max(1280).multipleOf(32).optional()
    .describe('Width in pixels, 320 to 1280 in multiples of 32. Default 1280, aspect ratio 16:9.'),
  defaultSeconds: z.number().min(0.1).max(300).optional()
    .describe('Seconds for each untimed slide. Default 3. Durations round to the nearest 0.1 second.')
});

export function timeline(slides, options = {}) {
  if (!slides.length || slides.length > 32) throw Error('Export between 1 and 32 slides.');
  const durationsMs = slides.map(slide =>
    Math.round((slide.durationSeconds ?? options.defaultSeconds ?? 3) * 10) * 100);
  const durationMs = durationsMs.reduce((total, n) => total + n, 0);
  if (durationMs > 300_000) throw Error('Limit the exported presentation to five minutes.');
  const width = options.width ?? 1280;
  return { width, height: width * 9 / 16, durationsMs, durationMs };
}

export function inspectMedia(bytes, format, plan) {
  const info = verifyMedia(bytes, format);
  const animation = format === 'gif' || format === 'webp';
  if (info.width !== plan.width || info.height !== plan.height ||
      info.durationMs !== plan.durationMs ||
      info.frames !== (animation ? plan.durationsMs.length : plan.durationMs / 100) ||
      (animation && !plan.durationsMs.every((n,i) => n === info.durationsMs?.[i]))) {
    throw Error('The saved media does not match the requested dimensions or timing.');
  }
  return { ...info, slides: plan.durationsMs.length, durationsMs: plan.durationsMs };
}

// Each store keeps at most one rendered deck. Access has already re-checked the
// manifest, model and on-disk hash. Multiple exports can await one conversion.
export function createMediaExporter(nativeBytes) {
  let batch;
  let active = 0;
  return async (source, format, options) => {
    if (!source.model?.slides) throw Error('Media export requires a managed presentation.');
    const plan = timeline(source.model.slides, options);
    const ffmpeg = discoverEncoder();
    if (!ffmpeg) throw Error('Media export requires local FFmpeg. Set CLIPPENDENCE_FFMPEG to its absolute executable path.');
    if (active >= 4) throw Error('Four media exports are already running. Wait for one to finish.');
    active++;
    try {
      const key = source.revision + ':' + source.hash;
      if (batch?.key !== key) {
        const frames = convertPages(nativeBytes(source), 'pptx', plan.durationsMs.length);
        batch = { key, frames };
      }
      const current = batch;
      let frames;
      try {
        frames = await current.frames;
        if (!frames) throw Error('ONLYOFFICE could not render all slides. Check the local x2t converter and fonts.');
      } catch (error) {
        if (batch === current) batch = undefined;
        throw error;
      }
      const bytes = await encodeMedia({ ffmpeg, format, frames, width: plan.width, durationsMs: plan.durationsMs });
      inspectMedia(bytes, format, plan);
      return { bytes, plan };
    } finally {
      active--;
    }
  };
}
