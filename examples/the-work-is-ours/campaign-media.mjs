// Extend the original 60-second campaign without changing the historical
// runner's inputs. All artifact creation, verification and rendering use MCP.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { pooled } from '../production.mjs';

const formats = ['gif', 'webp', 'mp4', 'webm'];
export const formName = '07 Screening feedback.pdf';
export const movies = formats.map((ext, i) => String(i + 8).padStart(2, '0') + ' The Work Is Ours.' + ext);
export const extras = [formName, ...movies];
export const additionalChanges = {
  2: 'Set the cut number in the first PDF save.',
  4: 'Verify the form and read its fields together.',
  6: 'Reuse a single revision check for all four exports.',
  8: 'Schedule the longer video encodes first.',
  10: 'Overlap two independent encodes.',
  12: 'Check the four media files with two workers.',
  14: 'Run the feedback preview alongside the encodes.',
  16: 'Use three encoding workers on larger hosts.',
  18: 'Verify all independent media files concurrently.',
  20: 'Overlap slide inspection and media production.',
};

export function feedback(cut) {
  return {
    form: {
      title: 'The Work Is Ours',
      description:
        'Screening feedback   /   60 seconds\nWatch the final minute in full. What would you change before the town meeting?',
      fields: [
        { type: 'text', name: 'cut', label: 'Screening copy', value: 'Cut ' + String(cut).padStart(2, '0') },
        { type: 'text', name: 'reviewer', label: 'Your name' },
        {
          type: 'dropdown',
          name: 'role',
          label: 'Perspective',
          options: ['Student', 'Family member', 'Teacher', 'Community member'],
        },
        {
          type: 'radio',
          name: 'decision',
          label: 'Is this ready to show?',
          required: true,
          options: ['Ready for the meeting', 'One more edit', 'Please screen it again'],
        },
        {
          type: 'checkbox',
          name: 'amounts',
          label: 'The budget and the cost of the three desks were clear.',
        },
        {
          type: 'text',
          name: 'notes',
          label: 'Which moment stayed with you? Add a time and a suggestion.',
          multiline: true,
        },
      ],
    },
  };
}

export async function createFeedback(call, round, step) {
  const content = feedback(round);
  const [first] = content.form.fields;
  const operations = [{ op: 'set_field', name: 'cut', value: first.value }];
  delete first.value;
  if (step >= 2) return call('create_file', { name: formName, content, operations });
  const draft = await call('create_file', { name: formName, content });
  return call('edit_file', { name: formName, revision: draft.revision, operations });
}

export async function createAndInspectMedia(call, deck, durations, round, step, phases, large) {
  const result = {};
  async function checkForm() {
    const info = await call('verify_file', { name: formName, includeContent: step >= 4, render: true });
    assert.ok(info.verified && info.fields === 6 && info.printedPages === 1);
    const fields =
      info.content?.form.fields ?? (await call('read_file', { name: formName, view: 'fields' })).fields;
    assert.deepEqual(fields, feedback(round).form.fields);
    const image = await call('preview_file', { name: formName, summary: true });
    assert.match(image.sha256, /^[a-f0-9]{64}$/);
    result.form = image.sha256;
  }

  async function media() {
    const start = performance.now();
    const source = async () => (await call('read_file', { name: deck, view: 'notes' })).revision;
    const revision = step >= 6 ? await source() : undefined;
    const order = step >= 8 ? [3, 2, 1, 0] : [0, 1, 2, 3];
    const workers = step >= 16 && large ? 3 : step >= 10 ? 2 : 1;
    await pooled(order, workers, async (i) => {
      const saved = await call('export_file', {
        name: deck,
        revision: revision ?? (await source()),
        as: movies[i],
        media: { width: 640 },
      });
      assert.ok(saved.saved && saved.bytes > 0 && saved.type === 'media');
    });
    phases.encode = Math.round((performance.now() - start) * 10) / 10;
    await pooled(order, step >= 18 ? 4 : step >= 12 ? 2 : 1, async (i) => {
      const v = await call('verify_file', { name: movies[i] });
      assert.ok(v.verified && v.format === formats[i]);
      assert.deepEqual([v.width, v.height, v.frames, v.durationMs], [640, 360, i < 2 ? 10 : 600, 60000]);
      assert.deepEqual(v.durationsMs, durations);
      assert.match(v.payloadSha256, /^[a-f0-9]{64}$/);
      result[formats[i]] = v.payloadSha256;
    });
  }
  await pooled([media, checkForm], step >= 14 ? 2 : 1, (task) => task());
  return result;
}
