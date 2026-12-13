import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connectClient, serverPath, testEnvironment, testProfile } from './support.mjs';
import { discoverEncoder } from '../authoring/installation.mjs';
import { officePaths } from '../authoring/formats.mjs';
import { timeline } from '../authoring/media.mjs';

const sample = {
  form: {
    title: 'Town meeting',
    fields: [
      { type: 'text', name: 'reviewer', label: 'Reviewer', required: true },
      { type: 'dropdown', name: 'role', label: 'Role', options: ['Teacher', 'Parent'] },
      { type: 'radio', name: 'vote', label: 'Vote', options: ['Yes', 'No'] },
      { type: 'checkbox', name: 'consent', label: 'I reviewed the proposal.' },
    ],
  },
};
const deck = {
  slides: [
    { title: 'First', durationSeconds: 0.25 },
    { title: 'Last', background: '#004466' },
  ],
};
async function connect(t, profile, extra = {}) {
  const env = await testEnvironment(profile);
  for (const key of [
    'LOCALAPPDATA',
    'ProgramFiles',
    'USERPROFILE',
    'CLIPPENDENCE_FFMPEG',
    'CLIPPENDENCE_X2T',
    'CLIPPENDENCE_ALL_FONTS',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return connectClient(
    t,
    new StdioClientTransport({ command: process.execPath, args: [serverPath], env: { ...env, ...extra } }),
  );
}
async function reject(client, tool, args, regex) {
  const r = await client.call(tool, args);
  assert.ok(r.isError);
  if (regex) assert.match(r.content[0].text, regex);
}

test('interactive PDF edits, readback, revision history and recovery survive restart', async (t) => {
  const profile = await testProfile();
  const first = await connect(t, profile);
  const name = 'Town approval.pdf';
  const info = await first.value('list_file_formats');
  assert.deepEqual(info.forms.fields, ['text', 'checkbox', 'dropdown', 'radio']);
  const made = await first.value('create_file', { name, content: sample });
  const original = await readFile(made.path);
  assert.equal(made.type, 'form');
  assert.ok(original.includes('/AcroForm') && original.includes('/Widget'));
  const operations = ['Reviewer A', 'Teacher', 'Yes', true].map((value, i) => ({
    op: 'set_field',
    name: sample.form.fields[i].name,
    value,
  }));
  const update = await first.value('edit_file', { name, revision: made.revision, operations });
  await reject(first, 'edit_file', { name, revision: made.revision, operations }, /Stale/);
  await first.client.close();
  const second = await connect(t, profile);
  const report = await second.value('verify_file', { name, includeContent: true, render: true });
  assert.equal(report.printedPages, 1);
  assert.equal(report.fields, 4);
  assert.deepEqual(
    report.content.form.fields.map((f) => f.value),
    operations.map((op) => op.value),
  );
  assert.deepEqual(
    (await second.value('read_file', { name, view: 'fields' })).fields,
    report.content.form.fields,
  );
  await reject(second, 'export_file', { name, as: 'Form.docx' }, /requires|require/);
  await reject(second, 'edit_file', {
    name,
    revision: update.revision,
    operations: [operations[0], { op: 'set_field', name: 'vote', value: 'Other' }],
  });
  const { snapshots } = await second.value('list_file_history', { name });
  assert.equal(snapshots.length, 1);
  await second.value('restore_file', { name, snapshot: snapshots[0].snapshot, revision: update.revision });
  assert.deepEqual(await readFile(made.path), original);
  assert.deepEqual((await second.value('read_file', { name })).content, sample);
});

test('media needs a managed deck and configured encoder and honors read-only servers and existing files', async (t) => {
  const profile = await testProfile();
  const client = await connect(t, profile, { CLIPPENDENCE_FFMPEG: 'untrusted.exe' });
  assert.equal((await client.value('list_file_formats')).media.encoderInstalled, false);
  const name = 'Show.pptx',
    as = 'Show.webm';
  const saved = await client.value('create_file', { name, content: deck });
  await reject(client, 'export_file', { name, as, media: { ffmpeg: 'unexpected.exe' } });
  await reject(client, 'export_file', { name, as, media: { width: 321 } });
  await reject(client, 'export_file', { name, as, revision: 'f'.repeat(64) }, /Stale/);
  await reject(client, 'export_file', { name, as: 'bad.pdf', media: {} }, /Media options/);
  await reject(client, 'export_file', { name, as }, /FFmpeg/);
  const doc = await client.value('create_file', { name: 'Test.docx' });
  await reject(client, 'export_file', { name: doc.name, as }, /presentation/);
  const readonly = await connect(t, profile, { CLIPPENDENCE_READ_ONLY: '1' });
  await reject(readonly, 'export_file', { name, as }, /read-only/);
  await reject(readonly, 'create_file', { name: 'Test.pdf', content: sample }, /read-only/);
  const path = join(profile.home, 'files', as);
  await writeFile(path, 'original', { flag: 'wx' });
  await reject(client, 'export_file', { name, as }, /already exists/);
  assert.equal(await readFile(path, 'utf8'), 'original');
  assert.equal((await client.value('read_file', { name })).revision, saved.revision);
  assert.equal((await client.value('list_files')).files.length, 2);
});

test('encoder discovery excludes relative overrides and wrong executable types', () => {
  const probe = () => true;
  assert.equal(discoverEncoder('linux', { CLIPPENDENCE_FFMPEG: './ffmpeg' }, probe), undefined);
  assert.equal(
    discoverEncoder('darwin', { CLIPPENDENCE_FFMPEG: '/opt/test/ffmpeg' }, probe),
    '/opt/test/ffmpeg',
  );
  assert.equal(discoverEncoder('win32', { CLIPPENDENCE_FFMPEG: 'C:/fake.cmd' }, probe), undefined);
  assert.equal(
    discoverEncoder('win32', { CLIPPENDENCE_FFMPEG: 'C:/trusted/ffmpeg.exe' }, probe),
    'C:/trusted/ffmpeg.exe',
  );
  assert.equal(
    discoverEncoder('win32', { CLIPPENDENCE_FFMPEG: '//server/share/file.exe' }, probe),
    undefined,
  );
  assert.deepEqual(timeline(deck.slides).durationsMs, [300, 3000]);
  assert.throws(() => timeline(Array(33).fill({})), /32/);
  assert.throws(() => timeline([{ durationSeconds: 300 }, {}]), /minutes/);
});

test(
  'real MCP media exports reopen with exact durations, distinct frames and intact source',
  {
    skip: !discoverEncoder() || !officePaths().converter,
  },
  async (t) => {
    const profile = await testProfile();
    const first = await connect(t, profile);
    const name = 'Timed.pptx';
    const { revision } = await first.value('create_file', { name, content: deck });
    const media = { width: 320, defaultSeconds: 0.5 };
    const files = await Promise.all(
      ['gif', 'webp', 'webm', 'mp4'].map((ext) =>
        first.value('export_file', { name, as: 'Output.' + ext, revision, media }),
      ),
    );
    await first.client.close();
    const second = await connect(t, profile);
    for (const file of files) {
      const info = await second.value('verify_file', { name: file.name });
      assert.ok(info.verified && info.bytes > 0);
      assert.deepEqual([info.width, info.height, info.durationMs], [320, 180, 800]);
      assert.equal(info.frames, ['gif', 'webp'].includes(info.format) ? 2 : 8);
      assert.deepEqual(info.durationsMs, [300, 500]);
      assert.equal((await second.value('read_file', { name: file.name })).type, 'media');
      await reject(second, 'open_file', { name: file.name }, /player/);
      await reject(
        second,
        'edit_file',
        {
          name: file.name,
          revision: file.revision,
          operations: [{ op: 'add_slide', slide: { title: 'Bad' } }],
        },
        /source slides/,
      );
      await writeFile(file.path, 'tampered');
      await reject(second, 'verify_file', { name: file.name }, /outside MCP/);
    }
    assert.equal((await second.value('read_file', { name })).revision, revision);
    const one = await second.value('create_file', {
      name: 'Single.pptx',
      content: { slides: [{ title: 'One' }] },
    });
    await second.value('export_file', { name: one.name, as: 'one.gif', media });
    assert.equal((await second.value('verify_file', { name: 'one.gif' })).durationMs, 500);
  },
);
