import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { encodeMedia } from '../authoring/encoder.mjs';
import { discoverEncoder } from '../authoring/installation.mjs';
import { verifyMedia } from '../authoring/media-verify.mjs';

// Two one-pixel PNGs. Duplicate dark frames expose encoders that accidentally
// collapse equal slides or confuse identical indexes in different GIF palettes.
const dark = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const light = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4/x8AAwAB//wl3FEAAAAASUVORK5CYII=',
  'base64',
);
const ffmpeg = discoverEncoder();
const requireFfmpeg = { skip: !ffmpeg && 'Configure CLIPPENDENCE_FFMPEG for media integration tests.' };
const job = { ffmpeg, width: 320, frames: [light, dark, dark, light], durationsMs: [500, 1200, 100, 300] };

test('encoder rejects unbounded jobs, malformed frames and unexpected arguments before spawning', async () => {
  const base = { ...job, ffmpeg: resolve('missing-encoder'), format: 'gif' };
  for (const [changes, message] of [
    [{ ffmpeg: 'ffmpeg' }, /absolute path/],
    [{ ffmpeg: '//share/ffmpeg' }, /local FFmpeg/],
    [{ format: 'gif;extra' }, /format/],
    [{ format: '__proto__' }, /format/],
    [{ width: '320' }, /width/],
    [{ width: 336 }, /width/],
    [{ width: 0 }, /width/],
    [{ width: 1440 }, /width/],
    [{ durationsMs: [500] }, /timing/],
    [{ durationsMs: [100, 105, 100, 100] }, /100 ms/],
    [{ durationsMs: [100, 100, 100, 300000] }, /300 seconds/],
    [{ frames: [Buffer.from('fake')], durationsMs: [100] }, /thumbnail/],
    [{ frames: [], durationsMs: [] }, /32 slides/],
    [{ frames: Array(33).fill(light), durationsMs: Array(33).fill(100) }, /32 slides/],
  ]) {
    await assert.rejects(encodeMedia({ ...base, ...changes }), message);
  }
});

test('encoder reports missing binaries without exposing private paths', async () => {
  const missing = resolve('private path', 'no-encoder.exe');
  await assert.rejects(encodeMedia({ ...job, ffmpeg: missing, format: 'webm' }), (error) => {
    assert.match(error.message, /FFmpeg.*libvpx-vp9/);
    assert.doesNotMatch(error.message, /private path/);
    return true;
  });
});

// Decode every pixel frame to a single luminance sample. This checks the
// actual codec payload, slide order and individual holds independently of
// the exported container's summary.
function decode(input, options = []) {
  const pixels = execFileSync(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-xerror',
      '-protocol_whitelist',
      'pipe',
      '-threads',
      '1',
      ...options,
      '-i',
      'pipe:0',
      '-vf',
      'scale=1:1',
      '-pix_fmt',
      'gray',
      '-vsync',
      '0',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { input, windowsHide: true, timeout: 10000, maxBuffer: 64 * 1024 },
  );
  return [...pixels].map((shade) => (shade > 200 ? 1 : shade < 40 ? 0 : -1));
}

// FFmpeg versions that only decode static WebP can still verify every VP8L
// payload. The ANMF order and durations are checked independently below.
function decodeWebp(bytes) {
  const samples = [];
  for (let pos = 44; pos < bytes.length;) {
    const end = pos + 8 + bytes.readUInt32LE(pos + 4);
    const header = Buffer.from('RIFF....WEBP');
    const payload = bytes.subarray(pos + 24, end);
    header.writeUInt32LE(payload.length + 4, 4);
    const frame = Buffer.concat([header, payload]);
    samples.push(...decode(frame, ['-f', 'image2pipe', '-c:v', 'webp', '-frame_size', String(frame.length)]));
    pos = end;
  }
  return samples;
}

for (const format of ['gif', 'webp', 'mp4', 'webm']) {
  test(format + ' preserves colors, repeats and exact endpoint', requireFfmpeg, async () => {
    const bytes = await encodeMedia({ ...job, format });
    const info = verifyMedia(bytes, format);
    assert.deepEqual([info.width, info.height, info.durationMs], [320, 180, 2100]);
    if (format === 'gif' || format === 'webp') {
      assert.deepEqual(info.durationsMs, job.durationsMs);
      assert.deepEqual(format === 'webp' ? decodeWebp(bytes) : decode(bytes), [1, 0, 0, 1]);
    } else {
      assert.equal(info.frames, 21);
      assert.deepEqual(decode(bytes), [...Array(5).fill(1), ...Array(13).fill(0), ...Array(3).fill(1)]);
    }
    const single = await encodeMedia({ ...job, format, frames: [dark], durationsMs: [100] });
    const report = verifyMedia(single, format);
    assert.equal(report.frames, 1);
    assert.equal(report.durationMs, 100);
  });
}
