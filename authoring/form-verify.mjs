import {
  AnnotationFlags,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFRadioGroup,
  PDFStream,
  PDFTextField,
} from 'pdf-lib';

const key = PDFName.of;
const types = { text: PDFTextField, checkbox: PDFCheckBox, dropdown: PDFDropdown, radio: PDFRadioGroup };

function check(condition) {
  if (!condition) throw Error('Verification failed: fillable PDF does not match its form definition.');
}

function hasStream(value) {
  return value instanceof PDFStream && value.getContentsSize() > 0;
}

function checkWidget(control, widget, selected, annotations) {
  const page = annotations.get(widget.dict);
  check(page && widget.P() === page.ref && annotations.delete(widget.dict));
  check(widget.dict.get(key('Subtype')) === key('Widget') && widget.dict.get(key('Parent')) === control.ref);
  check(widget.getFlags() === AnnotationFlags.Print);
  const { x, y, width, height } = widget.getRectangle();
  check(
    width > 0 &&
      height > 0 &&
      x >= 0 &&
      y >= 0 &&
      x + width <= page.getWidth() &&
      y + height <= page.getHeight(),
  );

  const appearance = widget.getAppearances()?.normal;
  if (selected === undefined) return check(hasStream(appearance));
  const on = widget.getOnValue();
  check(
    on &&
      appearance instanceof PDFDict &&
      hasStream(appearance.lookup(on)) &&
      hasStream(appearance.lookup(key('Off'))),
  );
  check(widget.getAppearanceState() === (selected ? on : key('Off')));
}

function checkField(control, item, annotations) {
  check(control instanceof types[item.type] && control.getName() === item.name);
  check(control.acroField.dict.lookup(key('TU'))?.decodeText() === item.label);
  check(control.isRequired() === !!item.required && !control.isReadOnly());
  if (item.options) {
    const options = control.getOptions();
    check(options.length === item.options.length && options.every((value, i) => value === item.options[i]));
  }
  if (item.type === 'text') {
    check((control.getText() ?? '') === (item.value ?? '') && control.isMultiline() === !!item.multiline);
  } else if (item.type === 'checkbox') {
    check(control.isChecked() === !!item.value);
  } else if (item.type === 'dropdown') {
    const values = control.getSelected();
    check(values.length === Number(item.value !== undefined) && values[0] === item.value);
  } else {
    check(control.getSelected() === item.value);
  }

  const widgets = control.acroField.getWidgets();
  check(widgets.length === (item.type === 'radio' ? item.options.length : 1));
  widgets.forEach((widget, i) => {
    let selected;
    if (item.type === 'checkbox') selected = !!item.value;
    if (item.type === 'radio') selected = item.value === item.options[i];
    checkWidget(control, widget, selected, annotations);
  });
}

// Only inspect managed PDFs after the file store has verified their digest.
// The page annotation tree and field widget tree must refer to the same objects.
export async function verifyForm(bytes, { form }) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  const pages = doc.getPages();
  check(pages.length >= 1 && pages.length <= 32 && doc.getTitle() === form.title);
  check(doc.catalog.has(key('AcroForm')) && !doc.catalog.has(key('OpenAction')));
  const controls = doc.getForm().getFields();
  check(controls.length === form.fields.length);
  const annotations = new Map();
  for (const page of pages) {
    for (const ref of page.node.Annots()?.asArray() ?? []) {
      const dict = doc.context.lookup(ref, PDFDict);
      check(!annotations.has(dict));
      annotations.set(dict, page);
    }
  }
  controls.forEach((control, i) => checkField(control, form.fields[i], annotations));
  check(!annotations.size);
  return { verified: true, format: 'pdf', pages: pages.length, fields: controls.length };
}
