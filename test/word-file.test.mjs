import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { XMLValidator } from 'fast-xml-parser';
import { z } from 'zod';
import { word } from '../authoring/word.mjs';

const operations = z.discriminatedUnion('op', word.operations);
const apply = (model, op) => word.apply(model, operations.parse(op));
const render = (model, ext) => word.render(word.schema.parse(model), ext);
const fixture = {
  paragraphs: [
    { text: 'One & two', style: 'title' },
    { text: 'Narrator', style: 'heading1', pageBreakBefore: true },
    { text: '  This\tad\r\nneeded a shot list.  ', bold: false, italic: true },
    { text: 'Zoom into shot five', style: 'heading2' },
    'A cue 🎬'
  ]
};

test('word edits insert, append, update text and individual style fields, and delete', () => {
  const model = word.empty();
  apply(model, { op: 'update_paragraph', index: 1, paragraph: 'Intro' });
  apply(model, { op: 'add_paragraph', paragraph: 'Outro' });
  apply(model, { op: 'add_paragraph', index: 2, paragraph: { text: 'Draft', style: 'heading2', bold: true } });
  apply(model, { op: 'update_paragraph', index: 2, paragraph: 'Final' });
  apply(model, { op: 'update_paragraph', index: 2, paragraph: { italic: true } });
  apply(model, { op: 'delete_paragraph', index: 1 });
  assert.deepEqual(model.paragraphs, [
    { text: 'Final', style: 'heading2', bold: true, italic: true }, 'Outro'
  ]);
});

test('WordprocessingML preserves spaces, tabs, soft breaks, headings and spoken text', () => {
  const parts = unzipSync(render(fixture));
  for (const [name, value] of Object.entries(parts)) {
    assert.equal(XMLValidator.validate(strFromU8(value)), true, name);
  }
  const doc = strFromU8(parts['word/document.xml']);
  assert.equal((doc.match(/<w:p>/g) ?? []).length, fixture.paragraphs.length);
  assert.match(doc, /<w:pStyle w:val="Title"\/>.*One &amp; two/);
  assert.match(doc, /<w:pStyle w:val="Heading1"\/><w:pageBreakBefore\/>/);
  assert.match(doc, /<w:b w:val="0"\/><w:i w:val="1"\/>/);
  assert.match(doc, /preserve">  This<\/w:t><w:tab\/>.*ad<\/w:t><w:br\/>.*shot list\.  <\/w:t>/);
  assert.match(doc, /<w:pStyle w:val="Heading2"\/>.*A cue 🎬/);
  assert.match(strFromU8(parts['word/_rels/document.xml.rels']), /Target="styles.xml"/);
  assert.match(strFromU8(parts['word/styles.xml']), /w:styleId="Heading2"/);
});

test('opt-in Word spacing, keep-with-next and font sizes survive later text edits', () => {
  const model = { paragraphs: ['Speaker', { text: 'Read aloud.', keepNext: false, spacingAfterPt: 72 }] };
  apply(model, { op: 'update_paragraph', index: 1, paragraph: {
    spacingBeforePt: 6.5, spacingAfterPt: 0, fontSize: 14.5, keepNext: true
  } });
  apply(model, { op: 'update_paragraph', index: 1, paragraph: 'Voiceover' });
  const document = m => strFromU8(unzipSync(render(m))['word/document.xml']);
  const xml = document(model);
  assert.match(xml, /<w:keepNext w:val="1"\/><w:spacing w:before="130" w:after="0"\/>/);
  assert.match(xml, /<w:sz w:val="29"\/><w:szCs w:val="29"\/>.*Voiceover/);
  assert.match(xml, /<w:keepNext w:val="0"\/><w:spacing w:after="1440"\/>/);
  assert.doesNotMatch(document({ paragraphs: ['Plain', { text: 'Styled', style: 'normal' }] }),
    /w:spacing|w:keepNext|w:sz/);
  for (const patch of [{ spacingBeforePt: -1 }, { spacingAfterPt: 73 }, { fontSize: 0 }, { keepNext: 'true' }]) {
    assert.throws(() => apply(model, { op: 'update_paragraph', index: 1, paragraph: patch }));
  }
});

test('document and template containers use matching main types and carry no macros', () => {
  const kinds = {
    docx: 'wordprocessingml.document.main+xml',
    dotx: 'wordprocessingml.template.main+xml',
    docm: 'ms-word.document.macroEnabled.main+xml',
    dotm: 'ms-word.template.macroEnabledTemplate.main+xml'
  };
  for (const [ext, type] of Object.entries(kinds)) {
    const parts = unzipSync(render(word.empty(), ext));
    assert.ok(strFromU8(parts['[Content_Types].xml']).includes(type));
    assert.ok(!Object.keys(parts).some(name => name.endsWith('.bin')));
  }
});

test('UTF-8 outputs encode end-user text without activating HTML tags or images', () => {
  const copy = { paragraphs: [...fixture.paragraphs, '<script>alert(0)</script>', '![photo](https://example.org)'] };
  const output = ext => strFromU8(render(copy, ext));
  assert.match(output('txt'), /^One & two\nNarrator\n  This\tad\r\nneeded a shot list\.  \n/);
  assert.match(output('md'), /^# One &amp; two\n\n## Narrator/);
  assert.doesNotMatch(output('md'), /<script>|!\[photo\]/);
  assert.equal(output('html'), output('htm'));
  assert.doesNotMatch(output('html'), /<script>/);
  assert.match(output('html'), /<h1>One &amp; two<\/h1>/);
  assert.match(output('html'), /<em>  This\tad/);
  const fb = output('fb2');
  assert.equal(XMLValidator.validate(fb), true);
  assert.match(fb, /<book-title>One &amp; two<\/book-title>/);
  assert.doesNotMatch(fb, /<script>/);
});

test('invalid operations cannot remove the last paragraph or mutate unrelated content', () => {
  const model = word.empty();
  for (const index of [0, -1, 1.5, 2]) {
    assert.throws(() => apply(model, { op: 'update_paragraph', index, paragraph: 'no' }));
  }
  assert.throws(() => apply(model, { op: 'add_paragraph', index: 3, paragraph: 'no' }));
  assert.throws(() => apply(model, { op: 'delete_paragraph', index: 1 }), /at least one/);
  assert.throws(() => apply(model, { op: 'update_paragraph', index: 1, paragraph: {} }));
  assert.throws(() => render({ paragraphs: ['A\u0001'] }));
  assert.throws(() => render({ paragraphs: [{ text: 'Draft', style: 'custom' }] }));
  assert.deepEqual(model, word.empty());
});
