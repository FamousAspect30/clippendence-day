import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { XMLValidator } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { z } from 'zod';
import { diagram } from '../authoring/diagram.mjs';
import { readDiagram } from '../diagram.mjs';

const edit = z.discriminatedUnion('op', diagram.operations);
const apply = (data, op) => diagram.apply(data, edit.parse(op));
const title = { kind: 'text', id: 'title', text: 'A < B & C', x: 96, y: 96, width: 192, height: 48 };

test('native drawing, template and stencil round trips for both Visio container types', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'clippendence-vsdx-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const model = { pages: [
    { name: 'Title & opener', shapes: [title] },
    { name: 'Action', shapes: [{ ...title, kind: 'rect', text: '再生' }] }
  ] };
  for (const ext of ['vsdx', 'vsdm', 'vstx', 'vstm', 'vssx', 'vssm']) {
    const file = join(dir, 'demo.' + ext);
    const bytes = diagram.render(model, ext);
    await writeFile(file, bytes);
    assert.deepEqual(await readDiagram(file), {
      pages: [{ name: 'Title & opener', labels: [title.text] }, { name: 'Action', labels: ['再生'] }],
      truncated: false
    });
    const files = unzipSync(bytes);
    const type = { d: 'drawing', t: 'template', s: 'stencil' }[ext[2]];
    const item = type === 'stencil' ? 'master' : 'page';
    const macro = ext.endsWith('m') ? '.macroEnabled' : '';
    assert.ok(strFromU8(files['[Content_Types].xml']).includes('application/vnd.ms-visio.' + type + macro + '.main+xml'));
    assert.match(strFromU8(files['_rels/.rels']), /visio\/2010\/relationships\/document" Target="visio\/document.xml"/);
    assert.ok(strFromU8(files['visio/_rels/document.xml.rels']).includes('Target="' + item + 's/' + item + 's.xml"'));
    assert.ok(strFromU8(files['visio/_rels/document.xml.rels']).includes('Target="windows.xml"'));
    assert.ok(strFromU8(files['visio/windows.xml']).includes(item === 'page' ? 'WindowType="Drawing"' : 'WindowType="Stencil"'));
    for (const [name, data] of Object.entries(files)) {
      assert.doesNotMatch(name, /vba|\.bin$/i);
      assert.equal(XMLValidator.validate(strFromU8(data)), true, name);
    }
  }
});

test('ordered page and shape edits retain unspecified fields and accept an empty new page', () => {
  const m = diagram.empty();
  apply(m, { op: 'add_shape', index: 1, shape: { ...title, bold: true, fontSize: 24 } });
  apply(m, { op: 'update_page', index: 1, page: { name: 'New name' } });
  apply(m, { op: 'add_page', index: 1, page: { name: 'Before' } });
  apply(m, { op: 'add_page', page: { name: 'After' } });
  apply(m, { op: 'update_shape', index: 2, id: title.id, shape: { text: 'Updated' } });
  assert.deepEqual(m.pages.map(p => p.name), ['Before', 'New name', 'After']);
  assert.deepEqual(m.pages[1].shapes, [{ ...title, text: 'Updated', bold: true, fontSize: 24 }]);
  apply(m, { op: 'delete_shape', index: 2, id: title.id });
  apply(m, { op: 'delete_page', index: 1 });
  assert.deepEqual(m.pages, [{ name: 'New name', shapes: [] }, { name: 'After', shapes: [] }]);
});

test('diagram batches match ordered edits and leave caller input detached', () => {
  const patches = [
    { op: 'add_page', index: 1, page: { name: 'Intro' } },
    { op: 'add_shape', index: 1, shape: { ...title } },
    { op: 'update_shape', index: 1, id: title.id, shape: { bold: true, text: 'Start' } },
    { op: 'update_page', index: 2, page: { name: 'End', shapes: [{ ...title }] } },
    { op: 'delete_shape', index: 1, id: title.id },
    { op: 'delete_page', index: 1 },
    { op: 'add_shape', index: 1, shape: { ...title, id: 'caption' } }
  ];
  const individual = diagram.empty(), batched = diagram.empty();
  for (const patch of patches) apply(individual, patch);
  assert.equal(diagram.applyBatch(batched, patches), batched);
  patches.at(-1).shape.id = 'other';
  assert.deepEqual(batched, individual);
  assert.equal(batched.pages[0].shapes[1].id, 'caption');
});

test('invalid intermediate diagram states reject the entire batch even if a later edit repairs them', () => {
  const model = { pages: [{ name: 'Start', shapes: [title] }, { name: 'End', shapes: [] }] };
  const prior = structuredClone(model);
  const rename = { op: 'update_page', index: 1, page: { name: 'New opening' } };
  const remove = { op: 'delete_page', index: 2 };
  const long = 'A'.repeat(8000);
  for (const invalid of [
    { op: 'update_page', index: 2, page: { name: 'NEW OPENING' } },
    { op: 'update_page', index: 2, page: { shapes: [title, { ...title, id: 'TITLE' }] } },
    { op: 'update_page', index: 2, page: { shapes: [title], width: 50 } },
    { op: 'add_shape', index: 2, shape: { ...title, fill: 'red' } },
    { op: 'update_page', index: 2, page: { shapes: Array.from({ length: 4 }, (_, i) =>
      ({ ...title, id: String(i), text: long })) } },
    { op: 'update_page', index: 2, page: { shapes: Array.from({ length: 1000 }, (_, i) =>
      ({ ...title, id: String(i) })) } }
  ]) {
    assert.throws(() => diagram.applyBatch(model, [rename, invalid, remove]));
    assert.deepEqual(model, prior);
  }
  assert.throws(() => diagram.applyBatch(model, [rename, remove, { op: 'delete_shape', index: 1, id: 'missing' }]));
  assert.deepEqual(model, prior);
});

test('Visio geometry uses inches and a bottom-left origin, including reversed connectors', () => {
  const shapes = [title,
    { ...title, id: 'Container', kind: 'rect', fill: '#AABBCC' },
    { ...title, id: 'Node', kind: 'ellipse' },
    { kind: 'arrow', id: 'up', x: 288, y: 192, width: 0, height: -96 },
    { kind: 'line', id: 'left', x: 288, y: 192, width: -96, height: 0 }
  ];
  const archive = unzipSync(diagram.render({ pages: [{ name: 'Proof', width: 960, height: 480, shapes }] }));
  const page = strFromU8(archive['visio/pages/page1.xml']);
  assert.match(page, /N="PinX" V="2".*N="PinY" V="3.75"/);
  assert.match(page, /N="FillForegnd" V="#AABBCC"/);
  assert.match(page, /T="Ellipse"/);
  assert.match(page, /N="BeginY" V="3".*N="EndY" V="4".*T="LineTo" IX="5"/);
  assert.match(page, /N="Geometry" IX="1".*N="NoShow" V="0"/);
  assert.match(page, /N="BeginX" V="3".*N="EndX" V="2"/);
});

test('cursor is a resizable closed polygon with its tip in the upper-left corner', () => {
  const model = diagram.empty();
  const cursor = { id: 'F2', kind: 'cursor', x: 432, y: 144, width: 48, height: 64 };
  apply(model, { op: 'add_shape', index: 1, shape: cursor });
  const drawing = () => strFromU8(unzipSync(diagram.render(model))['visio/pages/page1.xml']);
  assert.match(drawing(), /N="FillForegnd" V="#000000"/);
  apply(model, { op: 'update_shape', index: 1, id: 'F2', shape: { fill: '#19416E', stroke: '#FFFFFF' } });
  const page = drawing();
  assert.match(page, /N="FillForegnd" V="#19416E".*N="LineColor" V="#FFFFFF"/);
  assert.equal(page.match(/T="RelLineTo"/g).length, 7);
  const coords = [...page.matchAll(/<Row T="Rel(?:Move|Line)To" IX="\d+"><Cell N="X" V="([^"]+)"\/><Cell N="Y" V="([^"]+)"/g)]
    .map(([, x, y]) => [Number(x), Number(y)]);
  assert.deepEqual(coords[0], [0, 1]);
  assert.deepEqual(coords.at(-1), coords[0]);
  assert.ok(coords.every(p => p.every(v => v >= 0 && v <= 1)));
});

test('invalid diagram edits are rejected without corrupting the source', () => {
  const m = { pages: [{ name: 'Original', shapes: [title] }] };
  const prior = structuredClone(m);
  for (const op of [
    { op: 'delete_page', index: 1 },
    { op: 'add_page', page: { name: 'ORIGINAL' } },
    { op: 'update_page', index: 1, page: { width: 20 } },
    { op: 'add_page', index: 4, page: { name: 'After' } },
    { op: 'add_shape', index: 1, shape: title },
    { op: 'add_shape', index: 3, shape: title },
    { op: 'delete_shape', index: 1, id: 'unknown' },
    { op: 'update_shape', index: 1, id: title.id, shape: { width: -3 } },
    { op: 'update_shape', index: 1, id: title.id, shape: { kind: 'line', width: -100 } },
    { op: 'update_shape', index: 1, id: title.id, shape: { kind: 'arrow', width: 0, height: 0 } },
    { op: 'update_shape', index: 1, id: title.id, shape: { fill: 'black' } }
  ]) {
    assert.throws(() => apply(m, op));
    assert.deepEqual(m, prior);
  }
  assert.throws(() => diagram.render(m, 'docx'));
});

test('Visio stores requested font families and line weights in native cells', () => {
  const shapes = [{...title, kind:'ellipse', stroke:'#227755',strokeWidth:6,fontFamily:'Segoe UI'},
    {...title,id:'caption',fontFamily:'Segoe UI'}];
  const archive = unzipSync(diagram.render({pages:[{name:'Graphic',shapes}]}));
  const doc = strFromU8(archive['visio/document.xml']);
  const page = strFromU8(archive['visio/pages/page1.xml']);
  assert.equal(XMLValidator.validate(doc),true);
  assert.equal(doc.match(/<FaceName NameU="Segoe UI"/g).length,1);
  assert.equal(page.match(/<Cell N="Font" V="Segoe UI"/g).length,2);
  assert.match(page,/N="LineColor" V="#227755".*N="LineWeight" V="0.0625".*T="Ellipse"/);
  for (const patch of [{strokeWidth:0},{strokeWidth:129},{fontFamily:'x\nFont'},{fontFamily:'a'.repeat(65)}]) {
    assert.throws(()=>diagram.render({pages:[{name:'Graphic',shapes:[{...title,...patch}]}]}));
  }
});
