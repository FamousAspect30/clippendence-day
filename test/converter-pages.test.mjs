import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync } from 'fflate';
import { convert, convertPages, unpackPages } from '../authoring/converter.mjs';
import { diagram } from '../authoring/diagram.mjs';
import { officePaths } from '../authoring/formats.mjs';
import { presentation } from '../authoring/presentation.mjs';

// Independent one-pixel PNGs let archive tests run on machines without ONLYOFFICE.
const dark = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const light = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4/x8AAwAB//wl3FEAAAAASUVORK5CYII=', 'base64');
const archive = entries => Buffer.from(zipSync(entries));

test('batch thumbnails use numeric page numbers, independent of archive order', () => {
  const entries = Array.from({ length: 11 }, (_, i) =>
    ['image' + (i + 1) + '.png', i % 2 ? light : dark]);
  const expected = entries.map(([, bytes]) => bytes);
  const pages = unpackPages(archive(Object.fromEntries(entries.sort())), 11);
  assert.deepEqual(pages, expected);
  assert.ok(pages.every(Buffer.isBuffer));
});

test('invalid inputs, missing pages, ambiguous names and corrupt or oversized PNGs cannot enter a batch', async () => {
  for (const count of [0, 1.5, 101]) assert.equal(await convertPages(dark, 'pptx', count), null);
  assert.equal(await convertPages(dark, 'docx', 1), null);
  assert.equal(await convertPages(Buffer.alloc(0), 'vsdx', 1), null);
  const single = archive({ 'image1.png': dark });
  assert.equal(unpackPages(single, 2), null);
  assert.equal(unpackPages(dark, 1), null);
  assert.equal(unpackPages(single.subarray(0, single.length - 16), 1), null);
  for (const name of ['../image1.png', '/image1.png', 'image01.png', 'image0.png', 'image2.png', 'thumb.png']) {
    assert.equal(unpackPages(archive({ [name]: dark }), 1), null);
  }
  const huge = Buffer.from(dark);
  huge.writeUInt32BE(99999, 16);
  const missingPixels = Buffer.from(dark);
  missingPixels.write('tEXt', 37);
  for (const bytes of [Buffer.alloc(120), dark.subarray(0, 57), huge, missingPixels]) {
    assert.equal(unpackPages(archive({ 'image1.png': bytes }), 1), null);
  }
  // Simulate a false expanded length without allocating an oversized fixture.
  const directory = single.indexOf(Buffer.from('504b0102', 'hex'));
  assert.ok(directory > 0);
  single.writeUInt32LE(0xffffffff, directory + 24);
  assert.equal(unpackPages(single, 1), null);
  const duplicate = archive({ 'image1.png': dark, 'image2.png': light });
  const second = duplicate.lastIndexOf('image2.png');
  assert.ok(second > 0);
  duplicate.write('image1.png', second);
  assert.equal(unpackPages(duplicate, 2), null);
});

const inputs = {
  pptx: titles => presentation.render({ slides: titles.map(title => ({ title })) }),
  vsdx: titles => diagram.render({ pages: titles.map(name => ({
    name, shapes: [{ id: 'caption', kind: 'text', x: 80, y: 90, width: 900, height: 150, text: name, fontSize: 30 }]
  })) })
};

for (const [type, build] of Object.entries(inputs)) {
  test(type + ' previews match individual renders with the installed ONLYOFFICE converter', {
    skip: !officePaths().converter && 'ONLYOFFICE converter unavailable',
    timeout: 60000
  }, async t => {
    const captions = ['First frame', 'Second frame', 'Third frame'];
    const pages = await convertPages(build(captions), type, captions.length);
    if (!pages) return t.skip('This converter does not support multi-page thumbnails for ' + type);
    assert.equal(pages.length, 3);
    for (const i of [0, 2]) {
      const expected = await convert(build([captions[i]]), type, 'png');
      assert.ok(pages[i].equals(expected), 'Mismatched thumbnail ' + (i + 1));
    }
    assert.ok(!pages[0].equals(pages[1]));
  });
}
