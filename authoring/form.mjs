import { z } from 'zod';

// Keep the PDF engine out of startup for sessions that only edit office files.
export async function verifyForm(bytes, model) {
  const verifier = await import('./form-verify.mjs');
  return verifier.verifyForm(bytes, model);
}

// Field names are deliberately flat. A dot has hierarchy semantics in AcroForms.
const name = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]{0,63}$/,
    'Start a field name with a letter and use up to 64 letters, digits, underscores or hyphens.',
  );
const maxFields = 100;
// The built-in Helvetica font uses WinAnsi. Reject unsupported text rather
// than dropping characters or substituting empty boxes in a field appearance.
const winAnsi = /^[\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/u;
const plain = (limit) =>
  z
    .string()
    .max(limit)
    .refine((s) => winAnsi.test(s), 'Use a single line of Western European text.');
const label = (limit) =>
  plain(limit).refine(
    (s) => !!s.trim() && s === s.trim(),
    'Use a nonempty label without leading or trailing whitespace.',
  );
const multiline = (limit) =>
  z
    .string()
    .max(limit)
    .refine((s) => winAnsi.test(s.replaceAll('\n', '')), 'Use Western European text and LF line breaks.');
const title = label(100);
const description = multiline(600);
const textValue = multiline(600);
const common = { name, label: label(160), required: z.boolean().optional() };
const options = (limit) =>
  z
    .array(label(64))
    .min(2)
    .max(limit)
    .refine((values) => new Set(values).size === values.length, 'Choice options must be distinct.');
const field = z
  .discriminatedUnion('type', [
    z.strictObject({
      ...common,
      type: z.literal('text'),
      multiline: z.boolean().optional(),
      value: textValue.optional(),
    }),
    z.strictObject({ ...common, type: z.literal('checkbox'), value: z.boolean().optional() }),
    z.strictObject({
      ...common,
      type: z.literal('dropdown'),
      options: options(40),
      value: label(64).optional(),
    }),
    z.strictObject({
      ...common,
      type: z.literal('radio'),
      options: options(10),
      value: label(64).optional(),
    }),
  ])
  .superRefine((item, ctx) => {
    const fail = (message) => ctx.addIssue({ code: 'custom', path: ['value'], message });
    if (item.type === 'text' && !item.multiline && item.value?.includes('\n'))
      fail('Enable multiline for line breaks.');
    if (item.options && item.value !== undefined && !item.options.includes(item.value))
      fail('Choose one listed option.');
  });
const fields = z
  .array(field)
  .min(1)
  .max(maxFields)
  .refine((items) => new Set(items.map((f) => f.name)).size === items.length, 'Use unique field names.');
const schema = z
  .strictObject({ form: z.strictObject({ title, description: description.optional(), fields }) })
  .describe('Fillable PDF. Native text, checkbox, dropdown and radio controls with Western European labels.');

const operations = [
  z
    .strictObject({ op: z.literal('add_field'), field, index: z.int().min(1).max(maxFields).optional() })
    .describe('Insert before a 1-based field number, or append.'),
  z
    .strictObject({ op: z.literal('update_field'), name, field })
    .describe('Replace the named field with its complete new definition, including its value if needed.'),
  z.strictObject({ op: z.literal('delete_field'), name }),
  z
    .strictObject({ op: z.literal('set_field'), name, value: z.union([textValue, z.boolean(), z.null()]) })
    .describe('Set a text value, boolean checkbox or exact choice. Null clears the field.'),
  z
    .strictObject({
      op: z.literal('update_form'),
      title: title.optional(),
      description: description.optional(),
    })
    .refine(
      (patch) => patch.title !== undefined || patch.description !== undefined,
      'Supply title or description.',
    ),
];

// Validate each changed field. A failing operation must not mutate the
// caller's model, and an invalid temporary value must not go unnoticed.
function applyBatch(model, actions) {
  const next = structuredClone(model);
  const { fields } = next.form;
  for (const action of actions) {
    if (action.op === 'update_form') {
      if (action.title !== undefined) next.form.title = action.title;
      if (action.description !== undefined) next.form.description = action.description;
      continue;
    }
    if (action.op === 'add_field') {
      const i = (action.index ?? fields.length + 1) - 1;
      if (i < 0 || i > fields.length) throw Error('Field number out of range.');
      if (fields.length >= maxFields) throw Error('A form can hold up to 100 fields.');
      if (fields.some((f) => f.name === action.field.name)) throw Error('Duplicate field name.');
      fields.splice(i, 0, structuredClone(action.field));
      continue;
    }
    const i = fields.findIndex((f) => f.name === action.name);
    if (i < 0) throw Error('Unknown form field.');
    switch (action.op) {
      case 'update_field':
        if (fields.some((f, j) => j !== i && f.name === action.field.name))
          throw Error('Duplicate field name.');
        fields[i] = structuredClone(action.field);
        break;
      case 'delete_field':
        if (fields.length === 1) throw Error('Keep at least one field.');
        fields.splice(i, 1);
        break;
      case 'set_field':
        if (action.value === null) delete fields[i].value;
        else fields[i] = field.parse({ ...fields[i], value: action.value });
        break;
      default:
        throw Error('Unsupported form operation.');
    }
  }
  return schema.parse(next);
}

export const form = {
  schema,
  operations,
  applyBatch,
  empty: () => ({ form: { title: 'Form', fields: [{ type: 'text', name: 'name', label: 'Name' }] } }),
  async render(model, ext = 'pdf') {
    if (ext !== 'pdf') throw Error('Interactive forms require a .pdf output.');
    const { renderForm } = await import('./form-layout.mjs');
    return renderForm(model.form);
  },
};
