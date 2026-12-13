import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { XMLValidator } from 'fast-xml-parser';
import { renderFlat } from '../authoring/flat.mjs';
import { word } from '../authoring/word.mjs';
import { spreadsheet } from '../authoring/spreadsheet.mjs';
import { presentation } from '../authoring/presentation.mjs';

function read(model, ext, kind) {
  const bytes = renderFlat(model, ext);
  const mime = 'application/vnd.oasis.opendocument.' + (ext === 'odg' ? 'graphics' : kind) +
    (ext.startsWith('ot') ? '-template' : '');
  let xml;
  if (ext.startsWith('f')) {
    xml = strFromU8(bytes);
    assert.ok(xml.includes('office:mimetype="' + mime + '"'));
    assert.equal(XMLValidator.validate(xml), true);
  } else {
    // The ODF MIME sniffing signature starts at byte 38, even with compression enabled elsewhere.
    assert.equal(strFromU8(bytes.subarray(30, 38 + mime.length)), 'mimetype' + mime);
    const parts = unzipSync(bytes);
    for (const part of ['META-INF/manifest.xml', 'content.xml', 'styles.xml']) {
      assert.equal(XMLValidator.validate(strFromU8(parts[part])), true, part);
    }
    assert.ok(strFromU8(parts['META-INF/manifest.xml']).includes('manifest:media-type="' + mime + '"'));
    xml = strFromU8(parts['content.xml']);
  }
  assert.ok(xml.includes('<office:' + kind + '>'));
  return xml;
}

test('OpenDocument text variants encode titles, breaks, heading levels and explicit emphasis', () => {
  const model = word.schema.parse({ paragraphs: [
    { text: 'Title', style: 'title' },
    { text: 'Cold open', style: 'heading2', pageBreakBefore: true, italic: true },
    'Title & notes\nLine  two\t<end>'
  ] });
  for (const ext of ['fodt', 'odt', 'ott']) {
    const xml = read(model, ext, 'text');
    assert.match(xml, /text:h text:outline-level="2"/);
    assert.match(xml, /fo:break-before="page"/);
    assert.match(xml, /fo:font-style="italic"/);
    assert.match(xml, /Title &amp; notes<text:line-break\/>Line<text:s text:c="2"\/>two<text:tab\/>&lt;end&gt;/);
  }
});

test('OpenDocument sheets retain addresses, types, text, dimensions and escaped URLs', () => {
  const model = spreadsheet.schema.parse({ sheets: [
    { name: 'Cut & print', widths: [12], wrap: true, rows: [['Site', true], [null, 14.5]],
      links: [{ address: '$A$1', url: 'https://example.org/?i=2&n=3' }] },
    { name: 'Empty', rows: [] }
  ] });
  for (const ext of ['fods', 'ods', 'ots']) {
    const xml = read(model, ext, 'spreadsheet');
    assert.match(xml, /Cut &amp; print/);
    assert.match(xml, /office:boolean-value="true"/);
    assert.match(xml, /office:value="14.5"/);
    assert.match(xml, /fo:wrap-option="wrap"/);
    assert.match(xml, /style:column-width=/);
    assert.match(xml, /xlink:href="https:\/\/example.org\/\?i=2&amp;n=3">Site/);
    assert.match(xml, /table:name="Empty"/);
  }
});

test('OpenDocument decks and graphics use native named pages and editable text boxes', () => {
  const model = presentation.schema.parse({ slides: [
    { title: 'Opening', notes: 'Speak', background: '#001122', durationSeconds: 3.5,
      boxes: [{ x: 96, y: 20, width: 300, height: 180, fill: '#AABBCC', text: 'Box' }] },
    { body: 'Closing' }
  ] });
  for (const ext of ['fodp', 'odp', 'otp', 'odg']) {
    const xml = read(model, ext, ext === 'odg' ? 'drawing' : 'presentation');
    assert.equal(xml.match(/<draw:page /g).length, 2);
    assert.match(xml, /draw:fill-color="#AABBCC"/);
    assert.match(xml, /svg:x="1in"/);
    assert.match(xml, /<draw:text-box>.*Box.*<\/draw:text-box>/);
    assert.match(xml, /Opening.*Closing/);
    if (ext !== 'odg') {
      assert.match(xml, /<presentation:notes>.*Speak/);
      assert.match(xml, /presentation:transition-type="automatic" presentation:duration="PT3.5S"/);
    } else assert.doesNotMatch(xml, /presentation:notes|presentation:duration/);
  }
  assert.throws(() => renderFlat(model, 'pptx'));
});
