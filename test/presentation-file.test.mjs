import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { posix } from 'node:path';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { z } from 'zod';
import { presentation } from '../authoring/presentation.mjs';

const operation = z.discriminatedUnion('op', presentation.operations);
const apply = (deck, op) => presentation.apply(deck, operation.parse(op));
const unpack = (model, ext) => Object.fromEntries(Object.entries(unzipSync(
  presentation.render(presentation.schema.parse(model), ext))).map(([p, v]) => [p, strFromU8(v)]));

const slide = {
  title: 'The <demo> & the shot',
  body: 'First line\r\nSecond line',
  notes: 'Voiceover only 🎙',
  background: '#203040',
  boxes: [{ x: 60, y: 400, width: 300, height: 100, text: 'Watch F2',
    color: '#abcdef', fontSize: 18.5, fill: '#000000', align: 'center', bold: true }]
};

test('PowerPoint edits use one-based positions, preserve unspecified fields and maintain slide order', () => {
  const deck = presentation.empty();
  apply(deck, { op: 'update_slide', index: 1, slide });
  apply(deck, { op: 'add_slide', slide: { title: 'Last' } });
  apply(deck, { op: 'add_slide', index: 1, slide: { title: 'First' } });
  apply(deck, { op: 'update_slide', index: 2, slide: { body: 'Revised' } });
  assert.deepEqual(deck.slides, [{ title: 'First' }, { ...slide, body: 'Revised' }, { title: 'Last' }]);
  apply(deck, { op: 'delete_slide', index: 1 });
  const parts = unpack(deck);
  assert.match(parts['ppt/slides/slide1.xml'], /Revised/);
  assert.match(parts['ppt/slides/slide2.xml'], /Last/);
  assert.match(parts['ppt/notesSlides/notesSlide1.xml'], /Voiceover only/);
  assert.ok(!parts['ppt/slides/slide3.xml']);
});

test('slides, theme, masters, editable text and notes form a self-contained wide presentation', () => {
  const parts = unpack({ slides: [slide, {}] });
  const parser = new XMLParser({ ignoreAttributes: false });
  for (const [name, source] of Object.entries(parts)) {
    assert.equal(XMLValidator.validate(source), true, name);
    if (!name.endsWith('.rels')) continue;
    const base = posix.dirname(posix.dirname(name));
    const links = [parser.parse(source).Relationships.Relationship].flat();
    for (const link of links) {
      assert.ok(parts[posix.join(base, link['@_Target'])], name + ' resolves ' + link['@_Target']);
    }
  }
  assert.match(parts['ppt/presentation.xml'], /cx="12192000" cy="6858000"/);
  assert.match(parts['ppt/presentation.xml'], /<p:sldId id="256" r:id="rId3"/);
  const page = parts['ppt/slides/slide1.xml'];
  assert.match(page, /The &lt;demo&gt; &amp; the shot/);
  assert.match(page, /First line.*<\/a:p><a:p>.*Second line/);
  assert.match(page, /<a:off x="571500" y="3810000"/);
  assert.match(page, /prst="rect".*algn="ctr".*sz="1850" b="1".*ABCDEF.*<a:t>Watch F2<\/a:t>/);
  assert.doesNotMatch(page, /Voiceover only/);
  assert.match(parts['ppt/notesSlides/notesSlide1.xml'], /Voiceover only 🎙/);
  assert.match(parts['ppt/notesSlides/_rels/notesSlide2.xml.rels'], /slides\/slide2.xml/);
});

test('native slide transitions retain notes and advance automatically only with a duration', () => {
  const deck = { slides: [slide, { transition: 'cut' }, { durationSeconds: 3.125 }] };
  apply(deck, { op: 'update_slide', index: 1, slide: { durationSeconds: 0.1, transition: 'fade' } });
  const parts = unpack(deck);
  assert.match(parts['ppt/slides/slide1.xml'], /<p:transition advTm="100"><p:fade\/>/);
  assert.match(parts['ppt/slides/slide2.xml'], /<p:transition><p:cut\/>/);
  assert.match(parts['ppt/slides/slide3.xml'], /<p:transition advTm="3125"><p:cut\/>/);
  assert.match(parts['ppt/notesSlides/notesSlide1.xml'], /Voiceover only/);
  apply(deck, { op: 'update_slide', index: 1, slide: { durationSeconds: null, transition: null } });
  assert.doesNotMatch(unpack(deck)['ppt/slides/slide1.xml'], /p:transition/);
  for (const durationSeconds of [0, 0.09, 3601]) {
    assert.throws(() => unpack({ slides: [{ durationSeconds }] }));
  }
});

test('vertical alignment only changes the requested positioned boxes', () => {
  const boxes = ['top', 'center', 'bottom'].map((valign, i) =>
    ({ ...slide.boxes[0], valign, y: i * 120 }));
  const xml = unpack({ slides: [{ title: 'Title', body: 'Body', boxes }] })['ppt/slides/slide1.xml'];
  assert.equal(xml.match(/<a:bodyPr>/g).length, 2);
  assert.deepEqual([...xml.matchAll(/<a:bodyPr anchor="(\w+)">/g)].map(m => m[1]), ['t', 'ctr', 'b']);
  assert.throws(() => unpack({ slides: [{ boxes: [{ ...boxes[0], valign: 'middle' }] }] }));
});

test('an editable cursor follows the storyboard polygon and retains the requested fill', () => {
  const cursor = { x: 10, y: 20, width: 42, height: 65, cursor: true, fill: '#112233' };
  const xml = unpack({ slides: [{ boxes: [cursor, slide.boxes[0]] }] })['ppt/slides/slide1.xml'];
  assert.equal(XMLValidator.validate(xml), true);
  assert.equal(xml.match(/<a:custGeom>/g).length, 1);
  assert.equal(xml.match(/<a:prstGeom prst="rect">/g).length, 1);
  assert.match(xml, /<a:path w="100" h="100">.*<a:close\/>/);
  assert.deepEqual([...xml.matchAll(/<a:pt x="(\d+)" y="(\d+)"\/>/g)].map(m => [+m[1], +m[2]]),
    [[0, 0], [100, 61], [59, 61], [81, 92], [56, 100], [34, 69], [0, 94], [0, 0]]);
  assert.match(xml, /<\/a:custGeom>.*112233.*<a:ln w="9525">.*FFFFFF/);
});

const logo = { x: 50, y: 40, width: 56, height: 56, png: 'clippendence-day' };
test('PowerPoint pictures embed the bundled icon and supplied PNGs without external links', async () => {
  const icon = await readFile(new URL('../plugin/clip@2x.png', import.meta.url));
  const custom = await readFile(new URL('../plugin/clip.png', import.meta.url));
  const deck = { slides: [{ ...slide, images: [logo] }, { images: [logo] }] };
  apply(deck, { op: 'update_slide', index: 1, slide: {
    images: [logo, { ...logo, x: 400, png: custom.toString('base64') }]
  } });
  apply(deck, { op: 'update_slide', index: 1, slide: { title: 'Revised' } });
  const parts = unzipSync(presentation.render(presentation.schema.parse(deck)));
  const read = path => strFromU8(parts[path]);
  assert.deepEqual(Object.keys(parts).filter(p => p.endsWith('.png')), ['ppt/media/image1.png', 'ppt/media/image2.png']);
  assert.deepEqual(Buffer.from(parts['ppt/media/image1.png']), icon);
  assert.deepEqual(Buffer.from(parts['ppt/media/image2.png']), custom);
  assert.match(read('[Content_Types].xml'), /image2\.png" ContentType="image\/png"/);
  const s = read('ppt/slides/slide1.xml');
  assert.equal(XMLValidator.validate(s), true);
  assert.match(s, /Revised.*<p:pic>.*r:embed="rId3".*x="476250" y="381000".*cx="533400" cy="533400"/);
  assert.match(s, /<a:blip r:embed="rId4"/);
  const relationships = read('ppt/slides/_rels/slide1.xml.rels');
  assert.match(relationships, /Id="rId4"[^>]+\/image" Target="\.\.\/media\/image2.png"/);
  assert.doesNotMatch(relationships, /External/);
  assert.match(read('ppt/slides/_rels/slide2.xml.rels'), /Target="\.\.\/media\/image1.png"/);
});

test('pictures reject URLs, local paths, broken or oversized data and overflowing placements', async () => {
  const bytes = await readFile(new URL('../plugin/clip.png', import.meta.url));
  const huge = Buffer.from(bytes);
  huge.writeUInt32BE(16384, 16);
  const invalid = [
    'https://example.org/sample.png', 'C:\\Images\\example.png', 'data:image/png;base64,' + bytes.toString('base64'),
    'ABCD', bytes.subarray(0, 33).toString('base64'), huge.toString('base64'),
    Buffer.concat([bytes, Buffer.from('trailing data')]).toString('base64'), 'A'.repeat(700000)
  ];
  const accepts = images => presentation.schema.safeParse({ slides: [{ images }] }).success;
  for (const png of invalid) assert.equal(accepts([{ ...logo, png }]), false);
  assert.equal(accepts([{ ...logo, x: 1260 }]), false);
  assert.equal(accepts(Array(5).fill(logo)), false);
  assert.equal(accepts(Array(4).fill(logo)), true);
});

test('rejects unsupported values, bad placement and out-of-range edits', () => {
  const deck = presentation.empty();
  const b = slide.boxes[0];
  for (const change of [{ color: 'red' }, { width: 0 }, { x: 1000 }, { y: 621 }, { x: -1 }]) {
    assert.equal(presentation.schema.safeParse({ slides: [{ boxes: [{ ...b, ...change }] }] }).success, false);
  }
  for (const op of ['add_slide', 'update_slide', 'delete_slide']) {
    for (const index of [0, 1.5, 3]) {
      assert.throws(() => apply(deck, { op, index, ...(op === 'delete_slide' ? {} : { slide }) }));
    }
  }
  assert.throws(() => apply(deck, { op: 'delete_slide', index: 1 }), /at least one/);
  assert.throws(() => unpack({ slides: [{ body: '\0' }] }));
  assert.deepEqual(deck, { slides: [{}] });
});

test('empty slideshows, templates and presentations use matching main types without embedded macros', () => {
  for (const [stem, kind] of [['ppt', 'presentation'], ['pps', 'slideshow'], ['pot', 'template']]) {
    for (const suffix of ['x', 'm']) {
      const parts = unpack(presentation.empty(), stem + suffix);
      const type = suffix === 'm' ? 'ms-powerpoint.' + kind + '.macroEnabled' :
        'openxmlformats-officedocument.presentationml.' + kind;
      assert.ok(parts['[Content_Types].xml'].includes('application/vnd.' + type + '.main+xml'));
      assert.ok(!Object.keys(parts).some(name => /\.bin$/i.test(name)));
    }
  }
});

test('vector boxes preserve geometry, directions, outline units, typography and default strokes', () => {
  const b = { x:120, y:60, width:36, height:24 };
  const boxes = [
    { ...b, kind:'ellipse', stroke:'#060819', strokeWidth:4, fill:'#ED3198', fontFamily:'Arial', text:'O' },
    { ...b, kind:'rect' },
    { ...b, kind:'arrow', width:-36, height:-24, stroke:'#666666' },
    { ...b, kind:'line', width:0, strokeWidth:2 },
    { ...b, cursor:true, stroke:'#2D3EA0', strokeWidth:8 }
  ];
  const data = unpack({slides:[{boxes}]})['ppt/slides/slide1.xml'];
  assert.equal(XMLValidator.validate(data),true);
  const parts = data.match(/<p:sp>.*?<\/p:sp>/g);
  assert.equal(parts.length,5);
  assert.match(parts[0], /prst="ellipse".*ED3198.*<a:ln w="38100">.*060819.*<a:latin typeface="Arial"\/>/);
  assert.match(parts[1], /prst="rect".*<a:noFill\/><a:ln w="9525">.*000000/);
  assert.match(parts[2], /<a:xfrm flipH="1" flipV="1"><a:off x="800100" y="342900"\/><a:ext cx="342900" cy="228600"\/>/);
  assert.match(parts[2], /prst="line".*666666.*<a:tailEnd type="arrow"\/>/);
  assert.match(parts[3], /<a:ext cx="0" cy="228600"\/>.*prst="line".*<a:ln w="19050">/);
  assert.match(parts[4], /<a:custGeom>.*<a:ln w="76200">.*2D3EA0/);
  const valid = patch => presentation.schema.safeParse({slides:[{boxes:[{...b,...patch}]}]}).success;
  for (const patch of [{kind:'line',width:0,height:0},{kind:'arrow',width:-121},{kind:'arrow',height:-61},
    {kind:'rect',width:-1},{kind:'ellipse',height:0},{kind:'ellipse',cursor:true},
    {strokeWidth:0},{strokeWidth:129},{stroke:'black'},{fontFamily:'A<font>'},{fontFamily:'  '}]) {
    assert.equal(valid(patch),false,JSON.stringify(patch));
  }
  assert.ok(valid({kind:'line',x:1280,y:720,width:-1280,height:-720}));
  assert.ok(presentation.schema.safeParse({slides:[{boxes:Array(500).fill(b)}]}).success);
  assert.equal(presentation.schema.safeParse({slides:[{boxes:Array(501).fill(b)}]}).success,false);
});
