import assert from 'node:assert/strict';
import { mkdtemp, rmdir, truncate, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { readDiagram } from '../diagram.mjs';
import { startServer } from './support.mjs';

async function drawing(t, shapes, ext = 'vsdx') {
  const dir = await mkdtemp(join(tmpdir(), 'clippendence-visio-'));
  const file = join(dir, `Project plan.${ext}`);
  t.after(async () => {
    await unlink(file);
    await rmdir(dir);
  });
  await writeFile(file, archive(shapes, ext));
  return file;
}

function archive(shapes, ext = 'vsdx') {
  const type = ext.startsWith('vss') ? 'Master' : 'Page';
  const part = type.toLowerCase();
  const base = `visio/${part}s/`;
  return zipSync({
    [`${base}${part}s.xml`]: strToU8(
      `<${type}s><${type} Name="Draft"><Rel r:id="a"/></${type}></${type}s>`),
    [`${base}_rels/${part}s.xml.rels`]: strToU8(
      `<Relationships><Relationship Id="a" Target="${part}8.xml"/></Relationships>`),
    [`${base}${part}8.xml`]: strToU8(`<${type}Contents><Shapes>${shapes}</Shapes></${type}Contents>`)
  });
}

test('read_diagram exposes one startup file, reloads changes and safely reports errors', { timeout: 10000 }, async t => {
  const file = await drawing(t, '<Shape><Text>Start</Text></Shape>');
  const other = await drawing(t, '<Shape><Text>Private</Text></Shape>');
  const { client, call, value } = await startServer(t, ['--diagram', file]);
  const { tools } = await client.listTools();
  const tool = tools.find(entry => entry.name === 'read_diagram');
  assert.ok(tool);
  assert.deepEqual(tool.inputSchema.properties, {});
  assert.equal(tool.inputSchema.additionalProperties, false);
  assert.deepEqual(await value('read_diagram'), {
    pages: [{ name: 'Draft', labels: ['Start'] }], truncated: false
  });
  assert.equal((await call('read_diagram', { filePath: other })).isError, true);

  await writeFile(file, 'invalid archive');
  const failure = await call('read_diagram');
  assert.equal(failure.isError, true);
  assert.deepEqual(JSON.parse(failure.content[0].text), { error: 'Unable to read the configured diagram.' });

  await writeFile(file, archive('<Shape><Text>Revised</Text></Shape>'));
  assert.deepEqual((await value('read_diagram')).pages[0].labels, ['Revised']);
});

test('extracts page and stencil labels in order, skipping hidden, deleted and unsupported content', async t => {
  const shapes = `
    <Shape><Text>Ship <cp IX="1"/>&amp; track</Text>
      <Shapes><Shape><Text>001</Text></Shape></Shapes>
    </Shape>
    <Shape><Cell N="HideText" V="1"/><Text>hidden</Text></Shape>
    <Shape Del="1"><Text>deleted</Text></Shape>
    <Shape><ForeignData><Text>embedded</Text></ForeignData></Shape>`;
  for (const ext of ['vsdx', 'vsdm', 'vstx', 'vstm', 'vssx', 'vssm']) {
    const file = await drawing(t, shapes, ext);
    assert.deepEqual(await readDiagram(file), {
      pages: [{ name: 'Draft', labels: ['Ship & track', '001'] }], truncated: false
    });
  }
});

test('caps diagram labels, label characters and source file size', async t => {
  const file = await drawing(t, '<Shape><Text>A</Text></Shape>'.repeat(1001));
  const many = await readDiagram(file);
  assert.equal(many.pages[0].labels.length, 1000);
  assert.equal(many.truncated, true);

  await writeFile(file, archive(`<Shape><Text>${'x'.repeat(30001)}</Text></Shape>`));
  const long = await readDiagram(file);
  assert.equal(long.pages[0].labels[0].length, 30000);
  assert.equal(long.truncated, true);

  await truncate(file, 32 * 1024 * 1024 + 1);
  await assert.rejects(readDiagram(file), /32 MiB/);
});

test('rejects unexpected XML roots, document type declarations and unclosed shapes', async t => {
  const file = await drawing(t, '<Shape><Text>incomplete</Text>');
  await assert.rejects(readDiagram(file));
  await writeFile(file, zipSync({ 'visio/pages/pages.xml': strToU8('<!DOCTYPE Pages><Pages/>') }));
  await assert.rejects(readDiagram(file), /XML declaration/);
  await writeFile(file, zipSync({ 'visio/pages/pages.xml': strToU8('<Other/>') }));
  await assert.rejects(readDiagram(file), /XML structure/);
});

test('rejects non-Visio and remote paths', async () => {
  for (const path of ['salary.xlsx', '//example/share/file.vsdx', 'https://example.org/file.vsdx']) {
    await assert.rejects(readDiagram(path), /local Visio/);
  }
});
