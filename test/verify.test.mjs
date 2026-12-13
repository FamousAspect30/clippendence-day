import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync } from 'fflate';
import { verifyBytes, verifyEditableCopy } from '../authoring/verify.mjs';
import { renderFlat } from '../authoring/flat.mjs';
import { word } from '../authoring/word.mjs';
import { spreadsheet } from '../authoring/spreadsheet.mjs';
import { presentation } from '../authoring/presentation.mjs';
import { diagram } from '../authoring/diagram.mjs';

const writers = { docx: word, xlsx: spreadsheet, pptx: presentation, vsdx: diagram };

test('editable copies and managed files require the correct primary Office part', () => {
  for (const [ext, writer] of Object.entries(writers)) {
    const bytes = writer.render(writer.empty(), ext);
    verifyEditableCopy(bytes, ext);
    assert.equal(verifyBytes(bytes, ext).verified, true);
    for (const other of Object.keys(writers)) {
      if (ext === other) continue;
      assert.throws(() => verifyEditableCopy(bytes, other), /missing/);
      assert.throws(() => verifyBytes(bytes, other), /missing/);
    }
    assert.throws(() => verifyBytes(bytes, 'odt'), /mimetype/);
  }
});

test('copy checks reject invalid, incomplete and excessive packages before any extraction', () => {
  const bytes = word.render(word.empty());
  assert.throws(() => verifyEditableCopy(bytes, 'docm'), /unsupported/);
  assert.throws(() => verifyEditableCopy(Buffer.alloc(256), 'docx'), /Office ZIP/);
  assert.throws(() => verifyEditableCopy(bytes.slice(0, -22), 'docx'), /malformed/);
  const parts = unzipSync(bytes);
  for (const key of ['word/document.xml', '[Content_Types].xml', '_rels/.rels']) {
    const missing = { ...parts };
    delete missing[key];
    assert.throws(() => verifyEditableCopy(zipSync(missing), 'docx'), /missing/);
    assert.throws(() => verifyEditableCopy(zipSync({ ...parts, [key]: new Uint8Array() }), 'docx'), /empty/);
  }
  const oversized = Buffer.from(bytes);
  const directory = oversized.readUInt32LE(oversized.length - 6);
  oversized.writeUInt32LE(65 * 1024 * 1024, directory + 24);
  assert.throws(() => verifyEditableCopy(oversized, 'docx'), /Verification failed/);
});

test('managed OpenDocument packages and flat XML require exact document and template types', () => {
  for (const [writer, exts] of [[word, ['odt','ott','fodt']], [spreadsheet, ['ods','ots','fods']],
    [presentation, ['odp','otp','odg','fodp']]]) {
    for (const ext of exts) {
      const bytes = renderFlat(writer.empty(), ext);
      assert.equal(verifyBytes(bytes, ext).verified, true);
      if (ext.startsWith('f')) {
        assert.throws(() => verifyBytes(bytes, ext === 'fodt' ? 'fods' : 'fodt'), /MIME/);
      } else {
        assert.throws(() => verifyBytes(bytes, ext === 'odt' ? 'ott' : 'odt'), /MIME/);
        assert.throws(() => verifyBytes(bytes, 'docx'), /missing/);
      }
    }
  }
});
