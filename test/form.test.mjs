import test from 'node:test';
import assert from 'node:assert/strict';
import { AnnotationFlags, PDFDocument, PDFName } from 'pdf-lib';
import { z } from 'zod';
import { form, verifyForm } from '../authoring/form.mjs';
import { verifyBytes } from '../authoring/verify.mjs';

const operations = z.discriminatedUnion('op', form.operations);
const change = (model, ...actions) =>
  form.applyBatch(
    model,
    actions.map((a) => operations.parse(a)),
  );
const set = (name, value) => ({ op: 'set_field', name, value });
const fixture = () => ({
  form: {
    title: 'Equipment request',
    description: 'Confirm the proposed quantity before ordering.\nAmounts include tax.',
    fields: [
      { type: 'text', name: 'reviewer', label: 'Reviewer', required: true, value: 'Zoë Álvarez' },
      { type: 'dropdown', name: 'location', label: 'Location', options: ['East', 'West'], value: 'East' },
      {
        type: 'radio',
        name: 'vote',
        label: 'Decision',
        options: ['Approve', 'Revise'],
        required: true,
        value: 'Approve',
      },
      { type: 'checkbox', name: 'checked', label: 'I checked the totals.', value: true },
      {
        type: 'text',
        name: 'notes',
        label: 'Comments',
        multiline: true,
        value: 'Order 20 units.\nLimit €400.',
      },
    ],
  },
});
const load = (bytes) => PDFDocument.load(bytes, { updateMetadata: false });
const save = (doc) => doc.save({ useObjectStreams: false, updateFieldAppearances: false });

test('renders a deterministic fillable PDF with labeled, editable widgets and working defaults', async () => {
  const model = form.schema.parse(fixture());
  const bytes = await form.render(model, 'pdf');
  assert.ok(Buffer.isBuffer(bytes));
  assert.deepEqual(await form.render(model, 'pdf'), bytes);
  assert.equal(verifyBytes(bytes, 'pdf').pages, 1);
  assert.deepEqual(await verifyForm(bytes, model), { verified: true, format: 'pdf', pages: 1, fields: 5 });
  const doc = await load(bytes);
  const controls = doc.getForm();
  assert.ok(controls.acroForm.dict.has(PDFName.of('DR')));
  assert.equal(controls.getTextField('reviewer').getText(), 'Zoë Álvarez');
  assert.equal(controls.getTextField('reviewer').isRequired(), true);
  assert.equal(controls.getTextField('notes').getText(), 'Order 20 units.\nLimit €400.');
  assert.equal(controls.getTextField('notes').isMultiline(), true);
  assert.deepEqual(controls.getDropdown('location').getSelected(), ['East']);
  assert.deepEqual(controls.getRadioGroup('vote').getOptions(), ['Approve', 'Revise']);
  assert.equal(controls.getRadioGroup('vote').getSelected(), 'Approve');
  assert.equal(controls.getCheckBox('checked').isChecked(), true);
  assert.equal(doc.getPages()[0].node.Annots().size(), 6);
  assert.ok(!bytes.includes('/JavaScript'));
  assert.ok(!bytes.includes('/OpenAction'));

  // Edit the actual AcroForm as an external reader would. Verify the changed
  // content from the saved bytes without regenerating from our model.
  controls.getTextField('reviewer').setText('Nina');
  controls.getCheckBox('checked').uncheck();
  controls.getDropdown('location').select('West');
  controls.getRadioGroup('vote').select('Revise');
  const saved = await doc.save();
  const expected = change(
    model,
    set('reviewer', 'Nina'),
    set('checked', false),
    set('location', 'West'),
    set('vote', 'Revise'),
  );
  assert.equal((await verifyForm(saved, expected)).fields, 5);
  await assert.rejects(verifyForm(saved, model), /Verification failed/);
});

test('insert, replace, remove, clear, and update metadata without mutating the source', async () => {
  const source = fixture();
  const draft = change(
    source,
    { op: 'update_form', title: 'Final approval', description: '' },
    { op: 'add_field', index: 2, field: { type: 'text', name: 'sub', label: 'Backup' } },
    { op: 'update_field', name: 'sub', field: { type: 'text', name: 'lead', label: 'Team lead' } },
    { op: 'delete_field', name: 'reviewer' },
    set('lead', 'Rae'),
    set('notes', null),
    set('vote', null),
    set('checked', null),
    set('location', null),
  );
  assert.deepEqual(source, fixture());
  assert.equal(draft.form.title, 'Final approval');
  assert.equal(draft.form.description, '');
  assert.equal(draft.form.fields[0].value, 'Rae');
  assert.ok(draft.form.fields.slice(1).every((item) => !Object.hasOwn(item, 'value')));
  const bytes = await form.render(draft, 'pdf');
  assert.equal((await verifyForm(bytes, draft)).fields, 5);
  const controls = (await load(bytes)).getForm();
  assert.deepEqual(controls.getDropdown('location').getSelected(), []);
  assert.equal(controls.getRadioGroup('vote').getSelected(), undefined);
  assert.equal(controls.getCheckBox('checked').isChecked(), false);
  assert.equal(controls.getTextField('notes').getText(), undefined);
});

test('invalid inputs and edits cannot create ambiguous, scripted or invalid fields', async () => {
  const source = fixture();
  const [text, choice, radio] = source.form.fields;
  const invalid = [
    { ...text, name: 'nested.name' },
    { ...text, name: '1st' },
    { ...text, label: '  ' },
    { ...text, value: 'bad\nline' },
    { ...text, value: '\0' },
    { ...text, label: 'x'.repeat(161) },
    { ...text, label: '名前' },
    { ...text, action: 'JavaScript' },
    { ...text, options: ['x', 'y'] },
    { ...choice, value: 'South' },
    { ...choice, options: ['East', 'East'] },
    { ...choice, options: ['East'] },
    { ...radio, options: Array.from({ length: 11 }, (_, i) => String(i)) },
    { ...text, type: 'password' },
  ];
  for (const item of invalid) {
    assert.throws(() => form.schema.parse({ form: { title: 'Demo', fields: [item] } }));
  }
  assert.throws(() => form.schema.parse({ form: { title: 'Demo', fields: [text, text] } }), /unique/);
  assert.throws(() => form.schema.parse({ form: { title: 'Demo', fields: [] } }));
  for (const action of [
    set('missing', null),
    set('location', 'South'),
    set('checked', 'true'),
    set('reviewer', false),
    { op: 'add_field', field: text },
    { op: 'add_field', field: { ...text, name: 'other' }, index: 7 },
    { op: 'update_field', name: 'reviewer', field: radio },
    { op: 'update_form' },
  ]) {
    assert.throws(() => change(source, set('reviewer', 'New name'), action));
  }
  assert.deepEqual(source, fixture());
  assert.throws(() => change(form.empty(), { op: 'delete_field', name: 'name' }), /at least one/);
  await assert.rejects(form.render(source, 'pdfa'), /\.pdf output/);
  await assert.rejects(form.render(change(source, set('reviewer', 'W'.repeat(110)))), /does not fit/);
  await assert.rejects(form.render(change(source, set('notes', '\n'.repeat(25)))), /does not fit/);
});

test('page breaks keep radio groups intact and form sizes are bounded', async () => {
  const many = (count) => ({
    form: {
      title: 'Review',
      fields: Array.from({ length: count }, (_, i) => ({
        type: 'radio',
        name: 'q' + i,
        label: 'Rating ' + i,
        options: Array.from({ length: 10 }, (_, n) => String(n + 1)),
      })),
    },
  });
  const model = form.schema.parse(many(5));
  const bytes = await form.render(model);
  const verified = await verifyForm(bytes, model);
  assert.ok(verified.pages >= 3);
  assert.equal(verifyBytes(bytes, 'pdf').pages, verified.pages);
  for (const control of (await load(bytes)).getForm().getFields()) {
    assert.equal(new Set(control.acroField.getWidgets().map((w) => w.P())).size, 1);
  }
  assert.throws(() => form.schema.parse(many(101)));
  await assert.rejects(form.render(many(100)), /32 pages/);
});

test('verification rejects missing, hidden, detached and mismatched controls', async () => {
  const model = fixture();
  const raw = await form.render(model);
  for (const damage of [
    (doc, field) => field.disableRequired(),
    (doc, field) => field.enableReadOnly(),
    (doc, field) => field.acroField.dict.delete(PDFName.of('TU')),
    (doc, field) => field.acroField.getWidgets()[0].setFlag(AnnotationFlags.Hidden),
    (doc, field) => field.acroField.getWidgets()[0].dict.delete(PDFName.of('AP')),
    (doc, field) => field.acroField.getWidgets()[0].dict.delete(PDFName.of('P')),
    (doc) => doc.getPages()[0].node.Annots().remove(0),
    (doc) =>
      doc.getForm().getRadioGroup('vote').acroField.getWidgets()[0].setAppearanceState(PDFName.of('Off')),
    (doc) => doc.getForm().getDropdown('location').setOptions(['East', 'South']),
  ]) {
    const doc = await load(raw);
    damage(doc, doc.getForm().getTextField('reviewer'));
    await assert.rejects(verifyForm(await save(doc), model), /Verification failed/);
  }
});
