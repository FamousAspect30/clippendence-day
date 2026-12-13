import { execFile } from 'node:child_process';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { pooled } from '../workers.mjs';
import { isThumbnail, maxBytes } from './converter.mjs';

const run = promisify(execFile);
const codecs = { gif: 'gif', webp: 'libwebp', mp4: 'libx264', webm: 'libvpx-vp9' };
const tick = 100; // A decisecond is exact in all four container time bases.
const maxSlides = 32;
const maxDuration = 300_000;
const tooLarge = () => Error('Media output exceeds 32 MiB. Choose a smaller width or fewer slides.');

function validate({ ffmpeg, frames, durationsMs, format, width }) {
  if (typeof ffmpeg !== 'string' || !isAbsolute(ffmpeg) || /^[\\/]{2}/.test(ffmpeg)) {
    throw Error('Set CLIPPENDENCE_FFMPEG to the absolute path of a local FFmpeg executable.');
  }
  if (typeof format !== 'string' || !Object.hasOwn(codecs, format)) throw Error('Unsupported media format.');
  if (!Number.isInteger(width) || width < 320 || width > 1280 || width % 32) {
    throw Error('Use a width from 320 through 1280 in steps of 32.');
  }
  if (
    !Array.isArray(frames) ||
    !frames.length ||
    frames.length > maxSlides ||
    !Array.isArray(durationsMs) ||
    frames.length !== durationsMs.length
  ) {
    throw Error('Supply one timing for each of 1 to 32 slides.');
  }
  let bytes = 0,
    total = 0;
  for (let i = 0; i < frames.length; i++) {
    const png = frames[i],
      ms = durationsMs[i];
    if (!Buffer.isBuffer(png) || (bytes += png.length) > maxBytes || !isThumbnail(png)) {
      throw Error('Expected validated slide thumbnails totaling up to 32 MiB.');
    }
    if (!Number.isSafeInteger(ms) || ms < tick || ms % tick || (total += ms) > maxDuration) {
      throw Error('Use 100 ms timing increments and at most 300 seconds in total.');
    }
  }
  return total / tick;
}

// Read static, lossless WebP images from image2pipe. Writing each frame's exact
// hold time avoids dropping identical slides or guessing the last frame delay.
function animateWebp(stream, width, height, durationsMs) {
  const head = Buffer.alloc(44);
  head.write('RIFF');
  head.write('WEBPVP8X', 8);
  head.writeUInt32LE(10, 16);
  head[20] = 2; // animation
  head.writeUIntLE(width - 1, 24, 3);
  head.writeUIntLE(height - 1, 27, 3);
  head.write('ANIM', 30);
  head.writeUInt32LE(6, 34);
  head.fill(255, 38, 42); // white canvas, infinite loop
  const parts = [head];
  let offset = 0,
    size = head.length;
  for (const duration of durationsMs) {
    const frame = stream.subarray(offset);
    if (
      frame.length < 26 ||
      frame.toString('ascii', 0, 4) !== 'RIFF' ||
      frame.toString('ascii', 8, 16) !== 'WEBPVP8L' ||
      frame[20] !== 0x2f
    ) {
      throw Error('Expected a lossless WebP frame from FFmpeg.');
    }
    const length = frame.readUInt32LE(4) + 8;
    const payload = frame.readUInt32LE(16);
    const dimensions = frame.readUInt32LE(21);
    if (
      length > frame.length ||
      length !== 20 + payload + (payload & 1) ||
      (dimensions & 0x3fff) + 1 !== width ||
      ((dimensions >>> 14) & 0x3fff) + 1 !== height
    ) {
      throw Error('Invalid WebP frame length or size.');
    }
    const header = Buffer.alloc(24);
    header.write('ANMF');
    header.writeUInt32LE(length - 12 + 16, 4);
    header.writeUIntLE(width - 1, 14, 3);
    header.writeUIntLE(height - 1, 17, 3);
    header.writeUIntLE(duration, 20, 3);
    header[23] = 2; // replace the entire previous frame
    size += header.length + length - 12;
    if (size > maxBytes) throw tooLarge();
    parts.push(header, frame.subarray(12, length));
    offset += length;
  }
  if (offset !== stream.length) throw Error('Unexpected number of WebP frames.');
  head.writeUInt32LE(size - 8, 4);
  return Buffer.concat(parts, size);
}

function argumentsFor({ format, width, durationsMs }, ticks) {
  const height = (width * 9) / 16;
  const scale = 'scale=' + width + ':' + height + ':flags=lanczos,setsar=1';
  const input = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-n',
    '-protocol_whitelist',
    'file',
    '-threads',
    '1',
    '-filter_threads',
    '1',
    '-framerate',
    '10',
    '-start_number',
    '0',
    '-f',
    'image2',
    '-c:v',
    'png',
    '-i',
    'slide%d.png',
    '-an',
    '-c:v',
    codecs[format],
    '-threads',
    '2',
  ];

  if (format === 'webp') {
    return [
      ...input,
      '-vf',
      scale + ',format=rgb24,format=bgra',
      '-lossless',
      '1',
      '-compression_level',
      '2',
      '-f',
      'image2pipe',
      'pipe:1',
    ];
  }
  // Each slide starts at the sum of all preceding holds. Only fixed syntax and
  // bounded integers go into this expression. No document text or file paths.
  const starts = durationsMs.map((ms, i) => 'gte(N,' + (i + 1) + ')*' + ms / tick);
  const timing = "setpts='" + starts.join('+') + "'";
  if (format === 'gif') {
    const palette =
      'split[colors][pixels];[colors]palettegen=stats_mode=single[p];' +
      '[pixels][p]paletteuse=new=1:dither=bayer:bayer_scale=4';
    // Equal palette indices can mean different colors on different slides.
    // Disable GIF differencing to avoid dropping solid fills or repeated frames.
    return [
      ...input,
      '-vf',
      [scale, palette, timing].join(','),
      '-vsync',
      '0',
      '-gifflags',
      '0',
      '-loop',
      '0',
      '-final_delay',
      String(durationsMs.at(-1) / 10),
      '-f',
      'gif',
      'pipe:1',
    ];
  }

  // Scale only the distinct input slides. The extra terminal timestamp lets
  // fps hold the last slide to the exact endpoint, including a one-slide deck.
  const filter = [scale, 'format=yuv420p', 'tpad=stop=1:stop_mode=clone', timing, 'fps=10'].join(',');
  const settings =
    format === 'mp4'
      ? ['-preset', 'veryfast', '-crf', '17', '-bf', '0', '-movflags', '+faststart']
      : [
          '-deadline',
          'realtime',
          '-cpu-used',
          '6',
          '-row-mt',
          '1',
          '-lag-in-frames',
          '0',
          '-auto-alt-ref',
          '0',
          '-b:v',
          '0',
          '-crf',
          '24',
        ];
  return [
    ...input,
    '-vf',
    filter,
    '-frames:v',
    String(ticks),
    ...settings,
    '-fs',
    String(maxBytes + 1),
    'output.' + format,
  ];
}

export async function encodeMedia(job) {
  const ticks = validate(job);
  const { ffmpeg, format, width, frames, durationsMs } = job;
  const temp = await mkdtemp(join(tmpdir(), 'clippendence-media-'));
  try {
    await pooled([...frames.keys()], 4, (i) =>
      writeFile(join(temp, 'slide' + i + '.png'), frames[i], { mode: 0o600, flag: 'wx' }),
    );
    let stdout;
    try {
      ({ stdout } = await run(ffmpeg, argumentsFor(job, ticks), {
        cwd: temp,
        windowsHide: true,
        shell: false,
        timeout: 45_000,
        killSignal: 'SIGKILL',
        maxBuffer: maxBytes,
        encoding: 'buffer',
        env: { SystemRoot: process.env.SystemRoot, TEMP: temp, TMP: temp, TMPDIR: temp },
      }));
    } catch (error) {
      if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw tooLarge();
      if (error.killed) throw Error('FFmpeg timed out. Choose a smaller width or shorter deck.');
      throw Error(
        'FFmpeg could not export ' + format + '. Check the executable and ' + codecs[format] + ' codec.',
      );
    }
    if (format === 'webp') return animateWebp(stdout, width, (width * 9) / 16, durationsMs);
    if (format === 'gif') return stdout;
    const output = join(temp, 'output.' + format);
    const stat = await lstat(output);
    if (!stat.isFile() || !stat.size) throw Error('FFmpeg did not produce a video.');
    if (stat.size > maxBytes) throw tooLarge();
    return await readFile(output);
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
