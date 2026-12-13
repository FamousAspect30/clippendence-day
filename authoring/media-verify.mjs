// Structural checks for our own silent, timed slideshow exports. These parsers
// inspect container metadata and lengths, never decompress arbitrary media.
import { createHash } from 'node:crypto';
import { maxBytes } from './converter.mjs';

function check(ok) {
  if (!ok) throw Error('Verification failed: invalid or incomplete media export.');
}

const tag = (data, offset = 0) => data.toString('latin1', offset, offset + 4);
const uint24 = (data, offset) => data.readUIntLE(offset, 3);

function animation(width, height, durationsMs) {
  check(durationsMs.every((ms) => ms > 0 && ms % 100 === 0));
  const durationMs = durationsMs.reduce((total, ms) => total + ms, 0);
  return { width, height, durationMs, frames: durationsMs.length, durationsMs };
}

// GIF89a. Skip palette and LZW payloads by length, not by searching for
// control bytes that can also occur in compressed pixels.
function gif(data, hash) {
  check(data.toString('latin1', 0, 6) === 'GIF89a' && data.at(-1) === 0x3b);
  const width = data.readUInt16LE(6),
    height = data.readUInt16LE(8);
  const palette = (flags) => (flags & 128 ? 6 << (flags & 7) : 0);
  const durations = [];
  let pos = 13 + palette(data[10]),
    delay = 0,
    blocks = 0;
  while (pos < data.length - 1) {
    check(++blocks <= 4096);
    const marker = data[pos++];
    if (marker === 0x21) {
      if (data[pos++] === 0xf9) {
        check(!delay && data[pos] === 4 && data[pos + 5] === 0);
        delay = data.readUInt16LE(pos + 2) * 10;
        pos += 6;
        continue;
      }
    } else {
      check(marker === 0x2c && delay > 0);
      const w = data.readUInt16LE(pos + 4),
        h = data.readUInt16LE(pos + 6);
      check(w && h && data.readUInt16LE(pos) + w <= width && data.readUInt16LE(pos + 2) + h <= height);
      pos += 9 + palette(data[pos + 8]);
      const codeSize = data[pos++];
      check(codeSize >= 2 && codeSize <= 8 && data[pos] > 0);
      durations.push(delay);
      delay = 0;
    }
    while (data[pos]) pos += data[pos] + 1;
    check(data[pos++] === 0);
  }
  check(!delay && pos === data.length - 1);
  hash.update(data);
  return animation(width, height, durations);
}

// Bound the number of sibling chunks and expose only their payloads. MP4
// boxes include the header in their size. RIFF uses little endian and padding.
function* chunks(data, riff = false) {
  for (let pos = 0, count = 0; pos < data.length;) {
    check(++count <= 4096 && pos + 8 <= data.length);
    const size = riff ? data.readUInt32LE(pos + 4) : data.readUInt32BE(pos) - 8;
    const end = pos + 8 + size;
    const next = end + (riff ? size & 1 : 0);
    check(size >= 0 && next <= data.length);
    yield [tag(data, pos + (riff ? 0 : 4)), data.subarray(pos + 8, end)];
    pos = next;
  }
}

function webp(data, hash) {
  check(tag(data) === 'RIFF' && tag(data, 8) === 'WEBP' && data.readUInt32LE(4) === data.length - 8);
  let width,
    height,
    animated = false;
  const durations = [];
  for (const [name, part] of chunks(data.subarray(12), true)) {
    if (name === 'VP8X') {
      check(!width && part.length === 10 && part[0] & 2);
      width = uint24(part, 4) + 1;
      height = uint24(part, 7) + 1;
    } else if (name === 'ANIM') {
      check(width && !animated && part.length === 6);
      animated = true;
    } else if (name === 'ANMF') {
      check(animated && uint24(part, 0) === 0 && uint24(part, 3) === 0);
      check(uint24(part, 6) + 1 === width && uint24(part, 9) + 1 === height);
      const frame = [...chunks(part.subarray(16), true)];
      check(frame.length === 1 && frame[0][0] === 'VP8L');
      const pixels = frame[0][1];
      check(pixels.length > 5 && pixels[0] === 0x2f);
      const dimensions = pixels.readUInt32LE(1);
      check((dimensions & 0x3fff) + 1 === width && ((dimensions >>> 14) & 0x3fff) + 1 === height);
      durations.push(uint24(part, 12));
    }
  }
  hash.update(data);
  return animation(width, height, durations);
}

function video(width, height, durationMs, frames) {
  check(frames * 100 === durationMs);
  return { width, height, durationMs, frames };
}

// One H.264 track, constant frame rate, non-fragmented MP4.
function mp4(data, hash) {
  const boxes = (data) => Object.fromEntries(chunks(data));
  const { ftyp, moov, mdat } = boxes(data);
  check(ftyp?.length >= 8 && moov && mdat?.length);
  const { mdhd, hdlr, minf } = boxes(boxes(boxes(moov).trak).mdia);
  check(tag(hdlr, 8) === 'vide' && mdhd[0] === 0);
  const scale = mdhd.readUInt32BE(12),
    duration = mdhd.readUInt32BE(16);
  const { stsd, stsz, stts } = boxes(boxes(minf).stbl);
  check(tag(stsd, 12) === 'avc1' && stsd.readUInt32BE(4) === 1);
  const width = stsd.readUInt16BE(40),
    height = stsd.readUInt16BE(42);
  const fixed = stsz.readUInt32BE(4),
    frames = stsz.readUInt32BE(8);
  check(frames <= 36000 && stsz.length === 12 + (fixed ? 0 : 4 * frames));
  let payload = fixed * frames;
  if (!fixed) {
    for (let pos = 12; pos < stsz.length; pos += 4) {
      const size = stsz.readUInt32BE(pos);
      check(size > 0);
      payload += size;
    }
  }
  check(payload === mdat.length && stts.readUInt32BE(4) === 1);
  check(stts.readUInt32BE(8) === frames && stts.readUInt32BE(12) * 10 === scale);
  hash.update(mdat);
  return video(width, height, (duration * 1000) / scale, frames);
}

// Matroska uses variable-length integers. Keep the marker bit for element
// identifiers and strip it from sizes. Our seekable files have known sizes.
function* elements(data) {
  for (let pos = 0, count = 0; pos < data.length;) {
    check(++count <= 36000);
    const idBytes = Math.clz32(data[pos]) - 23;
    check(idBytes <= 4);
    const id = data.readUIntBE(pos, idBytes);
    pos += idBytes;
    const sizeBytes = Math.clz32(data[pos]) - 23;
    check(sizeBytes <= 8 && pos + sizeBytes <= data.length);
    let size = data[pos++] & (255 >>> sizeBytes);
    for (let i = 1; i < sizeBytes; i++) size = size * 256 + data[pos++];
    check(pos + size <= data.length);
    yield [id, data.subarray(pos, pos + size)];
    pos += size;
  }
}

const uint = (data) => data.readUIntBE(0, data.length);

function webm(data, hash) {
  const children = (data) => Object.fromEntries(elements(data));
  const root = children(data);
  const docType = children(root[0x1a45dfa3])[0x4282];
  check(docType.length === 4 && tag(docType) === 'webm');
  let scale,
    durationMs,
    width,
    height,
    frames = 0;
  for (const [id, part] of elements(root[0x18538067])) {
    if (id === 0x1549a966) {
      // Segment information
      const info = children(part);
      scale = info[0x2ad7b1] ? uint(info[0x2ad7b1]) / 1e6 : 1;
      const time = info[0x4489];
      check(time.length === 4 || time.length === 8);
      durationMs = scale * (time.length === 4 ? time.readFloatBE() : time.readDoubleBE());
    } else if (id === 0x1654ae6b) {
      // Tracks
      const track = children(children(part)[0xae]);
      check(uint(track[0xd7]) === 1 && uint(track[0x83]) === 1);
      const codec = track[0x86];
      check(codec.length === 5 && ['V_VP8', 'V_VP9'].includes(codec.toString('latin1')));
      const dimensions = children(track[0xe0]);
      width = uint(dimensions[0xb0]);
      height = uint(dimensions[0xba]);
    } else if (id === 0x1f43b675) {
      // Cluster
      let timestamp;
      for (const [key, entry] of elements(part)) {
        if (key === 0xe7) timestamp = uint(entry);
        if (key !== 0xa3 && key !== 0xa0) continue;
        const block = key === 0xa3 ? entry : children(entry)[0xa1];
        check(block.length > 4 && block[0] === 0x81 && !(block[3] & 6));
        check((timestamp + block.readInt16BE(1)) * scale === frames * 100);
        hash.update(block.subarray(4));
        frames++;
      }
    }
  }
  return video(width, height, durationMs, frames);
}

const parsers = { gif, webp, mp4, webm };

export function verifyMedia(bytes, format) {
  check(Buffer.isBuffer(bytes) && bytes.length <= maxBytes);
  check(typeof format === 'string' && Object.hasOwn(parsers, format));
  try {
    // Encoders may change a timestamp or track ID on each run. Compare
    // animation bytes, MP4 sample data or WebM frame payloads instead.
    const hash = createHash('sha256');
    const result = parsers[format](bytes, hash);
    const { width, height, durationMs, frames } = result;
    check(width > 0 && width <= 4096 && height > 0 && height <= 4096);
    check(durationMs > 0 && durationMs <= 3600000 && frames > 0);
    return { verified: true, format, ...result, payloadSha256: hash.digest('hex') };
  } catch {
    throw Error('Verification failed: invalid or incomplete ' + format + ' export.');
  }
}
