import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { checkSampleForm, openPracticeFile, runDoctor } from '../setup/doctor.mjs';
import { serverPath, startServer, testProfile } from './support.mjs';

const launch = { command: process.execPath, args: [serverPath] };

test('diagnosis checks workbook recovery and a fillable PDF in isolation without an office converter', async () => {
  const { home } = await testProfile();
  const env = {
    CLIPPENDENCE_HOME: join(home, 'state'), CLIPPENDENCE_WORKSPACE: join(home, 'outputs'),
    CLIPPENDENCE_EDITOR: process.execPath, CLIPPENDENCE_X2T: join(home, 'missing'),
    CLIPPENDENCE_FFMPEG: process.execPath, // Discovery checks the executable, never its codecs.
    CLIPPENDENCE_ALL_FONTS: serverPath, CLIPPENDENCE_READ_ONLY: '1', CLIPPENDENCE_DISCOVERY_PORT: 'invalid'
  };
  assert.deepEqual(await runDoctor({ ...launch, env }),
    { editorInstalled: true, converterInstalled: false, fontsLocated: true, formsVerified: true, encoderInstalled: true });
  assert.deepEqual(await readdir(home), []);
});

test('missing office components give a useful status without orphaning a demo', async () => {
  const { home } = await testProfile();
  const missing = join(home, 'missing');
  const env = {
    CLIPPENDENCE_HOME: home, CLIPPENDENCE_EDITOR: missing, CLIPPENDENCE_X2T: missing,
    CLIPPENDENCE_ALL_FONTS: missing, CLIPPENDENCE_FFMPEG: missing
  };
  assert.deepEqual(await runDoctor({ ...launch, demo: true, env }),
    { editorInstalled: false, converterInstalled: false, fontsLocated: false, formsVerified: true, encoderInstalled: false });
  assert.deepEqual(await readdir(home), []);
});

test('diagnosis rejects a missing or unchecked widget even if a PDF was saved', async () => {
  for (const field of [undefined, { type: 'checkbox', name: 'ready', value: false }]) {
    const calls = [];
    await assert.rejects(checkSampleForm(async (tool, args) => {
      calls.push(tool);
      if (tool === 'create_file') return { saved: true, revision: 'sample' };
      assert.equal(args.includeContent, true);
      return {
        verified: true, revision: 'sample', fields: 1, pages: 1, format: 'pdf',
        content: { form: { fields: [field] } }
      };
    }), /fillable PDF check failed/);
    assert.deepEqual(calls, ['create_file', 'verify_file']);
  }
});

test('the first-edit demo creates distinct valid workbooks and asks to launch only its own files', async t => {
  const c = await startServer(t);
  const created = [];
  const opened = [];
  const call = async (tool, args) => {
    if (tool === 'open_file') {
      opened.push(args.name);
      return { launched: true };
    }
    assert.equal(tool, 'create_file');
    created.push(args.name);
    return c.value(tool, args);
  };
  assert.notEqual(await openPracticeFile(call), await openPracticeFile(call));
  assert.deepEqual(opened, created);
  assert.equal(new Set(opened).size, 2);
  for (const name of opened) {
    const check = await c.value('verify_file', { name, includeContent: true });
    assert.equal(check.verified, true);
    const { rows, name: sheet } = check.content.sheets[0];
    assert.equal(sheet, 'Practice');
    assert.equal(rows[1][1], 'Waiting');
    assert.ok(rows[4][1].includes(name));
    assert.match(rows[4][1], /B2 on Practice to Ready/);
    assert.match(rows[6][1], /Stop sharing/);
  }
});

test('a launcher that fails to start the server cannot report success or expose error output', async () => {
  const { home } = await testProfile();
  const path = join(home, 'bad.mjs');
  await writeFile(path, 'console.error("secret-example");process.exit(1)');
  await assert.rejects(runDoctor({ command: process.execPath, args: [path] }), error =>
    !error.message.includes('secret-example'));
});
