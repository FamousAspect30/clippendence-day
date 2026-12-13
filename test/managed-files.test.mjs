import { officePaths } from '../authoring/formats.mjs';
import assert from 'node:assert/strict';
import { link, mkdir, readFile, readdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { strFromU8, unzipSync } from 'fflate';
import { connectClient, pair, serverPath, startServer, testEnvironment, testProfile } from './support.mjs';

const replace = paragraph => ({ op: 'update_paragraph', index: 1, paragraph });
const part = async (path, key) => strFromU8(unzipSync(await readFile(path))[key]);
async function denied(client, name, args, reason) {
  const result = await client.call(name, args);
  assert.equal(result.isError, true, name + ' should fail');
  if (reason) assert.match(result.content[0].text, reason);
}

// Never open the desktop or run installed converters during these protocol tests.
async function configured(t, profile, settings = {}) {
  return connectClient(t, new StdioClientTransport({
    command: process.execPath, args: [serverPath],
    env: {
      ...await testEnvironment(profile),
      CLIPPENDENCE_EDITOR: join(profile.home, 'missing-editor'),
      CLIPPENDENCE_X2T: join(profile.home, 'missing-converter'),
      ...settings
    }
  }));
}

test('create, read, list, edit and export persist across MCP restarts and client names', async t => {
  const profile = await testProfile();
  const first = await startServer(t, [], profile, 'first-client');
  const name = 'Narration 🎙.docx';
  const content = { paragraphs: [{ text: 'Draft', style: 'title' }, 'First take'] };
  const initial = await first.value('list_files');
  assert.deepEqual(initial.files, []);
  assert.equal(initial.directory, join(profile.home, 'files'));
  const saved = await first.value('create_file', { name, content });
  assert.equal(saved.saved, true);
  assert.equal(saved.managed, true);
  assert.equal(saved.type, 'word');
  assert.match(saved.revision, /^[0-9a-f]{64}$/);
  assert.equal(saved.path, join(initial.directory, name));
  assert.equal((await readFile(saved.path)).length, saved.bytes);
  assert.match(await part(saved.path, 'word/document.xml'), /First take/);
  await first.client.close();

  const second = await startServer(t, [], profile, 'second-client');
  const result = await second.value('read_file', { name });
  assert.deepEqual(result.content, content);
  assert.equal(result.revision, saved.revision);
  const changed = await second.value('edit_file', { name, revision: result.revision,
    operations: [replace('Zoom into shot five'), { op: 'add_paragraph', paragraph: 'Cut!' }] });
  assert.notEqual(changed.revision, saved.revision);
  assert.equal(changed.path, saved.path);
  assert.match(await part(saved.path, 'word/document.xml'), /Zoom into shot five.*Cut!/);
  const copy = await second.value('export_file', { name, revision: changed.revision, as: 'Readout.txt' });
  assert.equal(await readFile(copy.path, 'utf8'), 'Zoom into shot five\nFirst take\nCut!');
  await second.value('edit_file', { name: copy.name, revision: copy.revision, operations: [replace('Independent')] });
  const readback = await second.value('read_file', { name });
  assert.equal(readback.revision, changed.revision);
  assert.deepEqual(readback.content.paragraphs[0], { text: 'Zoom into shot five', style: 'title' });
  assert.deepEqual((await second.value('list_files')).files.map(f => f.name).sort(), [name, copy.name].sort());
  assert.deepEqual(await second.value('list_documents'), { documents: [] });
});

test('two MCP clients sharing one profile cannot both save the same revision', async t => {
  const profile = await testProfile();
  const left = await startServer(t, [], profile);
  const right = await startServer(t, [], profile);
  const name = 'Take.txt';
  const { revision, path } = await left.value('create_file', { name });
  assert.equal((await right.value('read_file', { name })).revision, revision);
  const outcomes = await Promise.all([left, right].map((client, i) =>
    client.call('edit_file', { name, revision, operations: [replace('Winner ' + i)] })));
  assert.equal(outcomes.filter(r => !r.isError).length, 1);
  const winner = outcomes.findIndex(r => !r.isError);
  const saved = JSON.parse(outcomes[winner].content[0].text);
  assert.equal(await readFile(path, 'utf8'), 'Winner ' + winner);
  for (const client of [left, right]) {
    assert.equal((await client.value('read_file', { name })).revision, saved.revision);
  }
  await denied(left, 'edit_file', { name, revision, operations: [replace('Stale')] }, /stale/i);
  await denied(right, 'export_file', { name, revision, as: 'Stale.docx' }, /stale/i);
  assert.deepEqual(await readdir(join(profile.home, 'files')), [name]);
  await right.value('edit_file', { name, revision: saved.revision, operations: [replace('Fresh')] });
  assert.equal(await readFile(path, 'utf8'), 'Fresh');
});

test('failed batches preserve the workbook, revision and successful edits after retry', async t => {
  const client = await startServer(t);
  const name = 'Shots.xlsx', sheet = 'Sheet1';
  const first = await client.value('create_file', { name });
  const before = await readFile(first.path);
  const edit = operations => ({ name, revision: first.revision, operations });
  const set = { op: 'set_cells', sheet, address: 'A1:B2', rows: [['Shot', 'Move'], [5, 'Zoom']] };
  for (const bad of [
    { ...set, rows: [['Wrong dimensions']] }, { ...set, rows: [['=1+1']] },
    { ...set, sheet: 'Missing' }, replace('Wrong model'), { op: 'delete_sheet', sheet }
  ]) {
    await denied(client, 'edit_file', edit([set, bad]));
    assert.deepEqual(await readFile(first.path), before);
    assert.equal((await client.value('read_file', { name })).revision, first.revision);
  }
  const url = 'https://example.org/watch';
  await client.value('edit_file', edit([set,
    { op: 'insert_columns', sheet, column: 2, count: 2 },
    { op: 'set_hyperlink', sheet, address: 'B2', label: 'Watch', url }
  ]));
  const result = await client.value('read_file', { name });
  assert.deepEqual(result.content.sheets[0].rows[1], [5, 'Watch', null, 'Zoom']);
  assert.match(await part(first.path, 'xl/worksheets/sheet1.xml'), /hyperlink ref="B2"/);
  assert.ok((await part(first.path, 'xl/worksheets/_rels/sheet1.xml.rels')).includes(url));
});

test('a storyboard exports editable slides with scaled shapes, separate notes and native timing', async t => {
  const client = await startServer(t);
  const name = 'Storyboard.vsdx';
  const shape = { id: 'label', kind: 'text', text: 'Draft', x: 40, y: 50, width: 200, height: 40 };
  const source = await client.value('create_file', { name, content: {
    pages: [{ name: 'Opening', width: 640, height: 360, shapes: [shape] }]
  } });
  const updated = await client.value('edit_file', { name, revision: source.revision, operations: [
    { op: 'update_shape', index: 1, id: 'label', shape: { text: 'Watch F2' } },
    { op: 'add_page', page: { name: 'Ending' } }
  ] });
  const board = await client.value('read_file', { name });
  assert.deepEqual(board.drawing.pages[0].labels, ['Watch F2']);
  const deck = await client.value('export_file', { name, as: 'Preview.pptx', revision: updated.revision });
  const { content } = await client.value('read_file', { name: deck.name });
  assert.equal(content.slides.length, 2);
  assert.deepEqual(content.slides[0].boxes[0], { x: 80, y: 100, width: 400, height: 80, text: 'Watch F2', valign: 'center', align: 'center', fontSize: 12 });
  await client.value('edit_file', { name: deck.name, revision: deck.revision, operations: [
    { op: 'update_slide', index: 1, slide: { durationSeconds: 3, notes: 'Read quietly' } }
  ] });
  const summary = await client.value('verify_file', { name: deck.name });
  assert.equal(summary.verified, true);
  assert.deepEqual(summary.durationsMs, [3000, null]);
  assert.equal(summary.notes, 1);
  assert.equal((await client.value('verify_file', { name })).pages, 2);
  assert.match(await part(deck.path, 'ppt/slides/slide1.xml'), /Watch F2.*advTm="3000"/);
  assert.match(await part(deck.path, 'ppt/notesSlides/notesSlide1.xml'), /Read quietly/);
  assert.equal((await client.value('read_file', { name })).revision, board.revision);
});

test('managed paths exclude traversal, reserved names, mismatched types and arbitrary existing files', async t => {
  const profile = await testProfile();
  const client = await startServer(t, [], profile);
  const { directory } = await client.value('list_files');
  const other = 'Personal.txt';
  await writeFile(join(directory, other), 'Private notes', { flag: 'wx' });
  const { name, revision } = await client.value('create_file', { name: 'My own.txt' });
  for (const bad of ['../outside.txt', '..\\outside.txt', '/root.txt', 'C:\\work.txt', 'x.txt:fork.txt',
    '.hidden.txt', '-argument.txt', 'CON.txt', 'lpt1.pdf', 'aux .docx', 'name.txt ', 'x.exe']) {
    await denied(client, 'create_file', { name: bad });
  }
  for (const target of [name, name.toUpperCase(), other]) {
    await denied(client, 'create_file', { name: target });
    await denied(client, 'export_file', { name, revision, as: target });
  }
  await denied(client, 'read_file', { name: other });
  await denied(client, 'read_file', { name: '../outside.txt' });
  await denied(client, 'read_file', { name, path: join(directory, other) });
  await denied(client, 'create_file', { name: 'Wrong.pptx', content: { paragraphs: ['Text'] } });
  await denied(client, 'create_file', { name: 'Legacy.doc' });
  await denied(client, 'export_file', { name, as: '..\\escape.txt' });
  assert.equal(await readFile(join(directory, other), 'utf8'), 'Private notes');
  assert.deepEqual((await client.value('list_files')).files.map(entry => entry.name), [name]);
  assert.deepEqual((await readdir(directory)).sort(), [name, other].sort());
  // A second user pointing at the same output folder gains no access to the first user's model.
  const otherClient = await configured(t, await testProfile(), { CLIPPENDENCE_WORKSPACE: directory });
  assert.deepEqual((await otherClient.value('list_files')).files, []);
  await denied(otherClient, 'read_file', { name });
  await denied(otherClient, 'create_file', { name });
});

test('rejects linked files, external changes and open editors before any managed overwrite', async t => {
  const profile = await testProfile();
  const client = await startServer(t, [], profile);
  const name = 'Story.docx';
  const { path, revision } = await client.value('create_file', { name });
  const edit = { name, revision, operations: [replace('Replacement')] };
  const initial = await readFile(path);
  const alias = join(profile.home, 'Second link.docx');
  await link(path, alias);
  await denied(client, 'read_file', { name });
  await denied(client, 'edit_file', edit);
  assert.deepEqual(await readFile(alias), initial);
  await unlink(alias);
  for (const marker of ['.~lock.' + name + '#', '~$' + name]) {
    const lock = join(profile.home, 'files', marker);
    await writeFile(lock, '', { flag: 'wx' });
    await denied(client, 'edit_file', edit, /open/i);
    await unlink(lock);
  }
  assert.deepEqual(await readFile(path), initial);
  const paired = await pair((await client.value('get_pairing_code')).code, 'word', name);
  await denied(client, 'edit_file', edit, /open/i);
  paired.socket.close();
  await writeFile(path, 'User saved this separately.');
  await denied(client, 'read_file', { name }, /changed/i);
  await denied(client, 'export_file', { name, as: 'No copy.txt' }, /changed/i);
  await denied(client, 'edit_file', edit);
  assert.equal(await readFile(path, 'utf8'), 'User saved this separately.');
});

test('refuses a symlink or Windows junction in place of the managed output directory', async t => {
  const profile = await testProfile();
  const outside = join(profile.home, 'outside');
  await mkdir(outside);
  await symlink(outside, join(profile.home, 'files'), process.platform === 'win32' ? 'junction' : 'dir');
  const client = await startServer(t, [], profile);
  await denied(client, 'create_file', { name: 'Escaped.txt' });
  assert.deepEqual(await readdir(outside), []);
});

test('configured source copies are separate, immutable through edit_file, and never opened implicitly', async t => {
  const profile = await testProfile();
  const first = await configured(t, profile);
  const source = await first.value('create_file', { name: 'Original.docx', content: { paragraphs: ['Original'] } });
  const bytes = await readFile(source.path);
  const client = await configured(t, await testProfile(), { CLIPPENDENCE_SOURCE: source.path });
  const info = await client.value('list_file_formats');
  assert.equal(info.configuredSource, source.name);
  assert.ok(info.catalog.word.native.includes('docx'));
  assert.equal(info.converterInstalled, false);
  assert.equal(info.editorInstalled, false);
  const copy = await client.value('open_source', { as: 'Independent.docx' });
  assert.notEqual(copy.path, source.path);
  assert.equal(copy.managed, false);
  assert.deepEqual(await readFile(copy.path), bytes);
  await denied(client, 'open_source', { as: 'Independent.docx' });
  await denied(client, 'open_source', { as: 'Different.xlsx' });
  await denied(client, 'open_source', { as: 'Another.docx', path: source.path });
  await denied(client, 'edit_file', { name: copy.name, revision: copy.revision, operations: [replace('Lost')] });
  await denied(client, 'open_file', { name: copy.name }, /CLIPPENDENCE_EDITOR/);
  await denied(first, 'preview_file', { name: source.name }, /converter/i);
  assert.deepEqual(await readFile(source.path), bytes);
  assert.deepEqual(await readFile(copy.path), bytes);
});

test('compact replies preserve revisions, reject incompatible views and keep outlines visible', async t => {
  const c = await startServer(t);
  const name = 'Frames.vsdx';
  const box = { kind:'rect', id:'panel', x:10, y:15, width:600, height:300, text:'Keep this' };
  const drawing = await c.value('create_file', { name, content:{pages:[{name:'A',shapes:[box]}]} });
  const labels = await c.value('read_file', { name, view:'drawing' });
  assert.equal(labels.revision,drawing.revision);
  assert.equal(labels.content,undefined);
  assert.deepEqual(labels.drawing.pages[0].labels,['Keep this']);
  await denied(c, 'read_file', { name, view:'notes' });
  const framed = await c.value('export_file', { name, as:'Visible outline.pptx' });
  const page = await part(framed.path, 'ppt/slides/slide1.xml');
  assert.match(page, /prst="rect".*<a:noFill\/><a:ln w="9525">.*val="000000".*Keep this/);
  await denied(c, 'preview_file', { name, savedPdf:true }, /PDF/);
  const deck = await c.value('create_file', { name:'Proof.pptx', content:{slides:[{title:'First',notes:'A'},{title:'Second'}]} });
  const notes = await c.value('read_file', { name:deck.name, view:'notes' });
  assert.deepEqual(notes.notes,['A','']);
  assert.equal(notes.content,undefined);
  const report = await c.value('verify_file',{name:deck.name, includeContent:true});
  assert.equal(report.revision,notes.revision);
  assert.equal(report.content.slides[0].notes,'A');
  await denied(c, 'preview_file', { name:deck.name, all:true, index:2, summary:true });
});

test('native previews handle portrait paper, edited slides, actual PDF pages and external changes', {
  skip: !officePaths().converter && 'ONLYOFFICE unavailable', timeout:60000
}, async t => {
  const profile=await testProfile();
  const c=await connectClient(t,new StdioClientTransport({command:process.execPath,args:[serverPath],
    env:{ ...await testEnvironment(profile), CLIPPENDENCE_X2T:officePaths().converter,
      ...(officePaths().allFonts?{CLIPPENDENCE_ALL_FONTS:officePaths().allFonts}:{}) }}));
  // The Visio viewer needs an explicit default character style to fall
  // back to when it cannot resolve an authored typeface.
  const vector=await c.value('create_file',{name:'Fonts.vsdx',content:{pages:[{
    name:'Type', shapes:[{id:'sample',kind:'text',fontFamily:'Georgia',fontSize:34,
      x:100,y:100,width:400,height:100,text:'Display text'}]
  }]}});
  const sample=await c.value('preview_file',{name:vector.name,summary:true});
  assert.ok(sample.bytes>0 && sample.width>sample.height);
  const doc=await c.value('create_file',{name:'Portrait.docx',content:{paragraphs:['A recording script']}});
  const portrait=await c.value('preview_file',{name:doc.name,summary:true});
  assert.ok(portrait.height>portrait.width);
  const name='Proof.pptx';
  const deck=await c.value('create_file',{name,content:{slides:[{title:'One'},{title:'Two'}]}});
  const summarize=()=>c.value('preview_file',{name,summary:true,all:true});
  const { pages }=await summarize();
  assert.equal(pages.length,2);
  assert.notEqual(pages[0].sha256,pages[1].sha256);
  const second=await c.value('preview_file',{name,index:2,prefetch:true,summary:true});
  assert.deepEqual(second,pages[1]);
  await c.value('edit_file',{name,revision:deck.revision,operations:[{op:'update_slide',index:2,slide:{title:'Three'}}]});
  const updated=await summarize();
  assert.equal(updated.pages[0].sha256,pages[0].sha256);
  assert.notEqual(updated.pages[1].sha256,pages[1].sha256);
  const pdf=await c.value('export_file',{name,as:'Proof.pdf'});
  const proof=await c.value('preview_file',{name:pdf.name,savedPdf:true,summary:true,all:true});
  assert.equal(proof.pages.length,2);
  assert.notEqual(proof.pages[0].sha256,proof.pages[1].sha256);
  await writeFile(deck.path,'External change');
  await denied(c,'preview_file',{name,index:1,prefetch:true},/changed/);
});

test('native ellipses, directional lines and arrows stay editable across MCP transfer', async t => {
  const c = await startServer(t);
  const name = 'Vectors.vsdx';
  const shapes = [
    { id:'saucer', kind:'ellipse', x:10, y:12, width:600, height:250, stroke:'#F1B543', fill:'#CDEEFF',
      strokeWidth:2.5, fontFamily:'Segoe UI', text:'First contact' },
    { id:'beam', kind:'line', x:300, y:110, width:-240, height:0, stroke:'#675211', strokeWidth:7 },
    { id:'route', kind:'arrow', x:1280, y:720, width:0, height:-540 },
    { id:'frame', kind:'rect', x:640, y:250, width:600, height:300, stroke:'#FF0066' }
  ];
  await c.value('create_file', { name, content:{pages:[{name:'A',shapes}]} });
  const deck=await c.value('export_file',{name,as:'Vectors.pptx'});
  const {content}=await c.value('read_file',{name:deck.name});
  assert.deepEqual(content.slides[0].boxes.map(b=>b.kind),['ellipse','line','arrow','rect']);
  const slide = await part(deck.path,'ppt/slides/slide1.xml');
  assert.match(slide,/prst="ellipse".*val="CDEEFF".*val="F1B543".*typeface="Segoe UI".*First contact/);
  assert.match(slide,/flipH="1".*prst="line".*val="675211"/);
  assert.match(slide,/flipV="1".*prst="line".*<a:tailEnd type="arrow"\/>/);
  assert.match(slide,/prst="rect".*val="FF0066"/);
  assert.doesNotMatch(slide,/<p:pic>/);
});

test('inventory remains sorted, shows locks and omits damaged records during concurrent reads', async t => {
  const profile = await testProfile();
  const { value } = await configured(t, profile);
  const names = ['Zulu','Alpha','Bravo','Tango','Delta','Foxtrot','Echo','Hotel'].map(n => n + '.docx');
  const files = await Promise.all(names.map(name => value('create_file', { name })));
  const { directory } = await value('list_files');
  const [workspace] = await readdir(join(profile.home, 'authored'));
  const index = join(profile.home, 'authored', workspace);
  await writeFile(join(index, '0'.repeat(64) + '.json'), '{', { flag: 'wx' });
  await writeFile(join(directory, '~$' + names[1]), 'locked', { flag: 'wx' });
  await unlink(files[3].path);
  const expected = names.filter(name => name !== names[3]).sort((a,b) => a.localeCompare(b));
  for (const { files: rows } of await Promise.all([value('list_files'), value('list_files')])) {
    assert.deepEqual(rows.map(f => f.name), expected);
    assert.deepEqual(rows.filter(f => f.editorEvidence === 'lock').map(f => f.name), [names[1]]);
  }
});
