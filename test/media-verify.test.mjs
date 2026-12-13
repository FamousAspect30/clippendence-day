import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyMedia } from '../authoring/media-verify.mjs';

// Focus on container structure. The tiny sample payloads stand in for encoded
// pixels. No external tools are needed to check these timing and bounds cases.
const hex = (value) => Buffer.from(value.replaceAll(' ', ''), 'hex');
const concat = (...parts) => Buffer.concat(parts);
function u32(n) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
}

const gif = hex(
  '474946383961 01000100 800000 000000ffffff ' +
    '21f90400 0a00 0000 2c 00000000 01000100 00 02 02440100 ' +
    '21f90400 1e00 0000 2c 00000000 01000100 00 02 024c0100 3b',
);

const webp = hex(
  '52494646 70000000 57454250 ' +
    '56503858 0a000000 02000000 000000 000000 ' +
    '414e494d 06000000 ffffffff0000 ' +
    '414e4d46 1e000000 000000000000 000000000000 64000002 5650384c06000000 2f0000000000 ' +
    '414e4d46 1e000000 000000000000 000000000000 2c010002 5650384c06000000 2f0000000000',
);

function box(id, ...parts) {
  const payload = concat(...parts);
  return concat(u32(payload.length + 8), Buffer.from(id), payload);
}

function mp4() {
  const stbl = box(
    'stbl',
    box('stsd', u32(0), u32(1), box('avc1', Buffer.alloc(24), hex('0140 00b4'))),
    box('stsz', u32(0), u32(0), u32(2), u32(2), u32(2)),
    box('stts', u32(0), u32(1), u32(2), u32(100)),
  );
  const mdia = box(
    'mdia',
    box('mdhd', Buffer.alloc(12), u32(1000), u32(200)),
    box('hdlr', Buffer.alloc(8), Buffer.from('vide')),
    box('minf', stbl),
  );
  return concat(box('ftyp', Buffer.from('isom0000')), box('moov', box('trak', mdia)), box('mdat', u32(42)));
}

function element(id, ...parts) {
  const payload = concat(...parts);
  assert.ok(payload.length < 127);
  return concat(hex(id), Buffer.from([128 + payload.length]), payload);
}

function webm() {
  const header = element('1a45dfa3', element('4282', Buffer.from('webm')));
  const info = element('1549a966', element('4489', hex('43480000'))); // 200 ms
  const video = element('e0', element('b0', hex('0140')), element('ba', hex('b4')));
  const track = element(
    'ae',
    element('d7', hex('01')),
    element('83', hex('01')),
    element('86', Buffer.from('V_VP9')),
    video,
  );
  const cluster = (time) =>
    element('1f43b675', element('e7', Buffer.from([time])), element('a3', hex('81000080ff')));
  return concat(header, element('18538067', info, element('1654ae6b', track), cluster(0), cluster(100)));
}

for (const [format, bytes] of Object.entries({ gif, webp, mp4: mp4(), webm: webm() })) {
  test(format + ' reports stored dimensions, frame count and duration and rejects truncated output', () => {
    const expected =
      format === 'gif' || format === 'webp'
        ? { width: 1, height: 1, durationMs: 400, durationsMs: [100, 300] }
        : { width: 320, height: 180, durationMs: 200 };
    const payload = format === 'webm' ? hex('ffff') : format === 'mp4' ? u32(42) : bytes;
    const payloadSha256 = createHash('sha256').update(payload).digest('hex');
    assert.deepEqual(verifyMedia(bytes, format), {
      verified: true,
      format,
      frames: 2,
      payloadSha256,
      ...expected,
    });
    for (let n = 0; n < bytes.length; n++) {
      assert.throws(() => verifyMedia(bytes.subarray(0, n), format), /Verification failed/);
    }
  });
}

test('empty, oversized or invalid animation frames do not pass validation', () => {
  const outside = Buffer.from(gif);
  outside.writeUInt16LE(65217, outside.indexOf(0x2c) + 5); // legacy encoder underflow on repeated frames
  assert.throws(() => verifyMedia(outside, 'gif'));
  const badDelay = Buffer.from(webp);
  badDelay.fill(0, 64, 67);
  assert.throws(() => verifyMedia(badDelay, 'webp'));
  const badLength = Buffer.from(webp);
  badLength.writeUInt32LE(0xffffffff, 48);
  assert.throws(() => verifyMedia(badLength, 'webp'));
  assert.throws(() => verifyMedia(gif, '__proto__'));
});

test('mismatched video timing and sample sizes fail independently of signatures', () => {
  const mp = mp4();
  mp.writeUInt32BE(5, mp.indexOf('stsz') + 16);
  assert.throws(() => verifyMedia(mp, 'mp4'));
  const ebml = webm();
  ebml[ebml.lastIndexOf(100)] = 99;
  assert.throws(() => verifyMedia(ebml, 'webm'));
});

test('frame fingerprints ignore container metadata and change with video payload bytes', () => {
  const sample = mp4();
  const before = verifyMedia(sample, 'mp4').payloadSha256;
  sample[12] ^= 1; // Minor version in the brand metadata.
  assert.equal(verifyMedia(sample, 'mp4').payloadSha256, before);
  sample[sample.length - 1] ^= 1;
  assert.notEqual(verifyMedia(sample, 'mp4').payloadSha256, before);
});
