import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createPageRenderer } from '../authoring/render-pages.mjs';
import { isMediaExport } from '../authoring/media.mjs';

const row = {
  revision: 'first',
  hash: 'bytes',
  raw: Buffer.from('slide'),
  model: { slides: [{ title: 'One' }] },
};
const nativeBytes = (source) => source.raw;

test('previews and exports reuse one verified conversion, even with another document in flight', async () => {
  let ran = 0;
  const render = createPageRenderer({
    nativeBytes,
    batch: async (_, type) => {
      ran++;
      await setImmediate();
      return [type];
    },
  });
  const pdf = render(row, 'pdf', 1);
  const deck = render(row, 'pptx', 1);
  assert.equal(deck, render(row, 'pptx', 1));
  assert.deepEqual(await Promise.all([pdf, deck]), [['pdf'], ['pptx']]);
  assert.deepEqual(await render(row, 'pptx', 1), ['pptx']);
  assert.equal(ran, 2);
  // A concurrent media job may queue a fourth encoder after the PDF
  // preview finishes. That encoder must reuse the presentation batch.
  await render({ ...row, revision: 'pdf-late' }, 'pdf', 1);
  assert.deepEqual(await render(row, 'pptx', 1), ['pptx']);
  assert.equal(ran, 3);
  await render({ ...row, revision: 'next' }, 'pptx', 1);
  await render({ ...row, hash: 'updated' }, 'pptx', 1);
  assert.equal(ran, 5);
});

test('failed or missing conversions do not poison the next request', async () => {
  let tries = 0;
  const render = createPageRenderer({
    nativeBytes,
    batch: async () => {
      if (++tries === 1) throw Error('busy');
      if (tries === 2) return null;
      return ['page'];
    },
  });
  await assert.rejects(render(row, 'pdf', 1), /busy/);
  assert.equal(await render(row, 'pdf', 1), null);
  assert.deepEqual(await render(row, 'pdf', 1), ['page']);
});

test('older slide converters fall back to single frames with PNG validation', async () => {
  const render = createPageRenderer({
    nativeBytes,
    renderBase: (model) => model.slides[0].title,
    batch: async () => null,
    single: async (title, from, to) => {
      assert.deepEqual([title, from, to], ['One', 'pptx', 'png']);
      return Buffer.from('invalid');
    },
  });
  await assert.rejects(render(row, 'pptx', 1), /Invalid/);
});

test('a first-page export cannot be used as a deck for creating timed media', () => {
  assert.ok(isMediaExport('slide', 'gif'));
  assert.ok(!isMediaExport('pdf', 'gif'));
  for (const ext of ['webp', 'mp4', 'webm']) assert.throws(() => isMediaExport('pdf', ext), /presentation/);
  assert.throws(() => isMediaExport('word', 'gif', {}), /presentation/);
  assert.throws(() => isMediaExport('slide', 'pdf', {}), /Media options/);
});
