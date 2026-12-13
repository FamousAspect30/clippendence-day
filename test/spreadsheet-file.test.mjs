import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { XMLValidator } from 'fast-xml-parser';
import { z } from 'zod';
import { spreadsheet } from '../authoring/spreadsheet.mjs';

const { empty, schema, operations, apply, render } = spreadsheet;
const operation = z.discriminatedUnion('op', operations);
const edit = (book, input) => apply(book, operation.parse(input));
function inspect(book, ext) {
  const parts = unzipSync(render(schema.parse(book), ext));
  return Object.fromEntries(Object.entries(parts).map(([file, bytes]) => {
    const value = strFromU8(bytes);
    assert.equal(XMLValidator.validate(value), true, file);
    return [file, value];
  }));
}

test('managed spreadsheet keeps typed values, escapes XML and moves hyperlink references with columns', () => {
  const book = empty();
  edit(book, { op: 'rename_sheet', sheet: 'Sheet1', name: 'A & B' });
  const sheet = 'A & B';
  edit(book, { op: 'add_sheet', name: 'Notes', rows: [['abc']] });
  edit(book, { op: 'set_cells', sheet, address: '$A$2:$B$3', rows: [['0009', 4], [null, false]] });
  edit(book, { op: 'set_sheet_layout', sheet, wrap: true, widths: [14, 24] });
  edit(book, { op: 'set_hyperlink', sheet, address: 'b1', label: ' See <now> _x000A_ ', url: 'https://example.com/?a=1&b=2' });
  edit(book, { op: 'insert_columns', sheet, column: 2, count: 2 });
  assert.deepEqual(book.sheets[0].rows[1], ['0009', null, null, 4]);
  assert.deepEqual(book.sheets[0].widths, [14, null, null, 24]);
  const archive = inspect(book);
  assert.match(archive['xl/workbook.xml'], /name="A &amp; B"/);
  assert.match(archive['xl/worksheets/sheet2.xml'], />abc<\/t>/);
  const data = archive['xl/worksheets/sheet1.xml'];
  assert.match(data, /ref="D1" r:id="rId1"/);
  assert.match(data, / See &lt;now&gt; _x005F_x000A_ /);
  assert.match(data, /r="A2" s="1" t="inlineStr".*?>0009<\/t>/);
  assert.match(data, /r="D2" s="1"><v>4<\/v>/);
  assert.match(data, /r="D3" s="1" t="b"><v>0<\/v>/);
  assert.doesNotMatch(data, /<f>/);
  assert.match(archive['xl/styles.xml'], /wrapText="1"/);
  assert.match(archive['xl/worksheets/_rels/sheet1.xml.rels'], /Target="https:\/\/example.com\/\?a=1&amp;b=2" TargetMode="External"/);
  edit(book, { op: 'set_cells', sheet, address: 'D1', rows: [['Replacement']] });
  edit(book, { op: 'delete_sheet', sheet: 'Notes' });
  assert.equal(inspect(book)['xl/worksheets/_rels/sheet1.xml.rels'], undefined);
  assert.throws(() => edit(book, { op: 'delete_sheet', sheet }), /at least one/);
});

test('managed spreadsheet validates ranges, cell counts, names and hyperlinks', () => {
  const book = empty();
  const sheet = 'Sheet1';
  const set = (address, rows) => edit(book, { op: 'set_cells', sheet, address, rows });
  for (const name of ['sheet1', 'bad/name', 'bad:name', 'bad[name]', "'bad", 'bad?', 'bad*']) {
    assert.throws(() => edit(book, { op: 'add_sheet', name }));
  }
  for (const address of ['IW1', 'IV10001', 'A1:C4', 'A0', '1:1', 'A1:A1:B1', 'A1:', 'A1\n']) {
    assert.throws(() => set(address, [['a']]));
  }
  assert.throws(() => set('A1', [['a'], ['b', 'c']]), /rectangular/);
  assert.throws(() => set('A1', [['  =1+1']]));
  assert.throws(() => set('IV1', Array.from({ length: 200 }, () => ['text'])), /50,000/);
  assert.deepEqual(book, empty());
  for (const url of ['javascript:alert(1)', 'file:///C:/file', 'http://u:p@a', 'https://', 'http:\\\\a', 'https://a/\n']) {
    assert.throws(() => edit(book, { op: 'set_hyperlink', sheet, address: 'A1', url }));
  }
  set('IV10000', [['end']]);
  assert.throws(() => edit(book, { op: 'insert_columns', sheet, column: 1, count: 1 }), /column IV/);
  assert.match(inspect(book)['xl/worksheets/sheet1.xml'], /r="IV10000"/);
  assert.throws(() => schema.parse({ sheets: [{ name: sheet, rows: [], links: [{ address: 'A1', url: 'https://example.com' }] }] }));
});

test('hyperlink edits replace aliases at the link limit, retain typed values and clear only matching cells', () => {
  const sheet = 'Links', url = 'https://example.org';
  const input = {
    name: sheet,
    rows: Array.from({ length: 1000 }, (_, i) => [i === 0 ? false : i]),
    links: Array.from({ length: 1000 }, (_, i) => ({ address: '$a$' + (i + 1), url }))
  };
  const book = schema.parse({ sheets: [input] });
  const current = book.sheets[0];
  const link = (address, url, label) => edit(book, { op: 'set_hyperlink', sheet, address, url, label });
  link('A1', url + '/new');
  assert.deepEqual(current.links[0], { address: 'A1', url: url + '/new' });
  assert.equal(current.links.length, 1000);
  assert.equal(current.rows[0][0], false);
  assert.throws(() => link('C1', url), /1,000 links/);
  assert.equal(current.rows[0].length, 1);
  link('$A1', null);
  assert.equal(current.rows[0][0], false);
  link('c1002', url, 'Click');
  assert.deepEqual(current.rows[1001], [null, null, 'Click']);
  assert.deepEqual(current.rows[1000], []);
  edit(book, { op: 'set_cells', sheet, address: 'A999', rows: [[null], ['Unlinked']] });
  assert.equal(current.links.length, 998);
  assert.equal(current.links.at(-1).address, 'C1002');
  schema.parse(book);
});

test('sheet capacity permits overwrites at the workbook limit and rejects growth before padding', () => {
  const book = empty();
  const sheet = 'Sheet1', url = 'https://example.com';
  book.sheets[0].rows = [[0, null]];
  book.sheets.push({ name: 'Other', rows: Array.from({ length: 199 }, () => Array(250).fill(null))
    .concat([Array(248).fill(null)]) });
  edit(book, { op: 'set_hyperlink', sheet, address: 'A1', url });
  edit(book, { op: 'set_cells', sheet, address: 'B1', rows: [['value']] });
  assert.deepEqual(book.sheets[0].rows, [[0, 'value']]);
  const prior = structuredClone(book);
  for (const patch of [
    { op: 'set_hyperlink', sheet, address: 'B7', url },
    { op: 'set_cells', sheet, address: 'C1', rows: [['overflow']] },
    { op: 'insert_columns', sheet, column: 1, count: 1 },
    { op: 'add_sheet', name: 'Excess', rows: [[null]] }
  ]) {
    assert.throws(() => edit(book, patch), /50,000/);
    assert.deepEqual(book, prior);
  }
});

test('managed spreadsheet template and macro-capable variants contain no VBA', () => {
  for (const [ext, kind] of [['xlsx', 'sheet'], ['xltx', 'template'], ['xlsm', 'sheet'], ['xltm', 'template']]) {
    const archive = inspect(empty(), ext);
    const isMacro = ext.endsWith('m');
    const main = isMacro ? 'ms-excel.' + kind + '.macroEnabled.main+xml' : 'spreadsheetml.' + kind + '.main+xml';
    assert.ok(archive['[Content_Types].xml'].includes(main));
    assert.ok(!Object.keys(archive).some(f => /vba|\.bin$/i.test(f)));
  }
});

test('explicit row styling survives blank cells, targeted edits, wrapping and inserted columns', () => {
  const book = empty();
  assert.equal(inspect(book)['xl/styles.xml'], undefined);
  const sheet = 'Take';
  const rowStyles = [{ row: 2, height: 36, bold: true, fill: '#ffe1d6', color: '#AD3426', fontSize: 16.5 }];
  edit(book, { op: 'add_sheet', name: sheet, rows: [['Name'], [null, null]], rowStyles, wrap: true });
  const archive = inspect(book);
  const blank = archive['xl/worksheets/sheet2.xml'];
  assert.match(blank, /<row r="2" ht="36" customHeight="1" s="2" customFormat="1"><c r="A2" s="2"\/><c r="B2" s="2"\/>/);
  const styles = archive['xl/styles.xml'];
  assert.match(styles, /<b val="1"\/><color rgb="FFAD3426"\/><sz val="16.5"\/>/);
  assert.match(styles, /<fgColor rgb="FFFFE1D6"/);
  assert.match(styles, /fontId="1" applyFont="1" fillId="2" applyFill="1" applyAlignment="1"><alignment wrapText="1"/);
  edit(book, { op: 'insert_columns', sheet, column: 2, count: 1 });
  edit(book, { op: 'set_cells', sheet, address: 'B2', rows: [['Close up']] });
  edit(book, { op: 'set_sheet_layout', sheet, widths: [10, 20, 30] });
  const updated = inspect(book);
  assert.equal(updated['xl/styles.xml'], styles);
  assert.match(updated['xl/worksheets/sheet2.xml'], /<c r="B2" s="2".*Close up.*<c r="C2" s="2"\/>/);
  edit(book, { op: 'set_sheet_layout', sheet, rowStyles: [{ row: 8, height: 44 }] });
  const restyled = inspect(book);
  assert.match(restyled['xl/worksheets/sheet2.xml'], /<row r="8" ht="44" customHeight="1" s="1" customFormat="1">/);
  assert.doesNotMatch(restyled['xl/styles.xml'], /FFFFE1D6/);
  edit(book, { op: 'set_sheet_layout', sheet, rowStyles: [], wrap: false });
  assert.equal(inspect(book)['xl/styles.xml'], undefined);
});

test('row alignments work independently or together and retain sheet wrapping', () => {
  const book = empty();
  const sheet = 'Sheet1';
  const rowStyles = [
    { row: 1, verticalAlign: 'top' },
    { row: 2, horizontalAlign: 'left' },
    { row: 3, verticalAlign: 'center', horizontalAlign: 'center' },
    { row: 4, verticalAlign: 'bottom', horizontalAlign: 'right' }
  ];
  edit(book, { op: 'set_sheet_layout', sheet, rowStyles });
  edit(book, { op: 'set_cells', sheet, address: 'A1', rows: [[1], [null], ['text'], [false]] });
  const styles = inspect(book)['xl/styles.xml'];
  assert.match(styles, /applyAlignment="1"><alignment vertical="top"\/>/);
  assert.match(styles, /applyAlignment="1"><alignment horizontal="left"\/>/);
  assert.match(styles, /<alignment vertical="bottom" horizontal="right"\/>/);
  assert.doesNotMatch(styles, /wrapText/);
  edit(book, { op: 'set_sheet_layout', sheet, wrap: true });
  const wrapped = inspect(book);
  assert.match(wrapped['xl/styles.xml'], /<alignment wrapText="1" vertical="center" horizontal="center"\/>/);
  assert.match(wrapped['xl/worksheets/sheet1.xml'], /<c r="A2" s="3"\/>/);
});

test('row styles reject duplicates, invalid values and lossy plain-text output', () => {
  const book = empty();
  const style = rowStyles => edit(book, { op: 'set_sheet_layout', sheet: 'Sheet1', rowStyles });
  for (const row of [{ row: 0 }, { row: 10001 }, { row: 1, height: 1000 }, { row: 1, fontSize: 0 },
    { row: 1, verticalAlign: 'left' }, { row: 1, horizontalAlign: 'bottom' },
    { row: 1, bold: 'yes' }, { row: 1, fill: '#abc' }, { row: 1, color: '" />' }]) {
    assert.throws(() => style([row]));
  }
  assert.throws(() => style([{ row: 1, bold: true }, { row: 1, height: 15 }]), /one style/);
  style([{ row: 1, fill: '#FB1900' }]);
  assert.throws(() => render(book, 'csv'), /plain worksheet/);
  assert.throws(() => render(book, 'tsv'), /plain worksheet/);
});

test('CSV and TSV quote fields, retain negative numbers and refuse formula-like strings', () => {
  const book = empty();
  const s = book.sheets[0];
  s.rows = [['a,b', 'he said "hey"', false], [null, -2, 'next\nline']];
  assert.equal(strFromU8(render(book, 'csv')), '"a,b","he said ""hey""",false\r\n,-2,"next\nline"\r\n');
  assert.equal(strFromU8(render(book, 'tsv')), '"a,b"\t"he said ""hey"""\tfalse\r\n\t-2\t"next\nline"\r\n');
  for (const v of ['=1', ' \t+1', '＠sum(A1)', 'hey;=1', '\u200B-1', '@sum']) {
    s.rows = [[v]];
    assert.throws(() => render(book, 'csv'), /formula/);
    assert.throws(() => render(book, 'tsv'), /formula/);
  }
  s.wrap = true;
  assert.throws(() => render(book, 'csv'), /plain worksheet/);
});
