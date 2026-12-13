import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFHexString,
  StandardFonts,
  TextAlignment,
  layoutMultilineText,
  rgb,
} from 'pdf-lib';

const width = 612,
  height = 792,
  margin = 50;
const column = width - 2 * margin;
const ink = rgb(0.07, 0.17, 0.25),
  accent = rgb(0.03, 0.38, 0.37);
const input = {
  borderWidth: 1,
  borderColor: rgb(0.44, 0.55, 0.61),
  backgroundColor: rgb(0.98, 0.99, 1),
  textColor: ink,
};
const defaultAppearance = '/Helvetica 11 Tf 0 g';

// Use the widget layout algorithm for prefilled text as well as page copy.
// A single unbreakable word can overflow even when the line count fits.
function wrap(text, font, size, width, maxLines) {
  const { lines } = layoutMultilineText(text, {
    alignment: TextAlignment.Left,
    font,
    fontSize: size,
    bounds: { x: 0, y: 0, width, height },
  });
  if (lines.length > maxLines || lines.some((line) => line.width > width)) {
    throw Error('Form text does not fit. Shorten the value or add spaces between words.');
  }
  return lines.map((line) => line.text);
}

function measure(item, regular, bold) {
  const check = item.type === 'checkbox';
  const lines = wrap(item.label + (item.required ? ' *' : ''), bold, 11, column - (check ? 26 : 0), 5);
  let box = 28;
  if (check) box = 0;
  if (item.type === 'radio') box = item.options.length * 24;
  if (item.options?.some((s) => regular.widthOfTextAtSize(s, 11) > column - 30)) {
    throw Error('A choice is too wide. Shorten the option text.');
  }
  if (item.type === 'text') {
    const value = wrap(item.value ?? '', regular, 11, column - 4, item.multiline ? 16 : 1);
    if (item.multiline) box = Math.max(76, value.length * 15 + 10);
  }
  return { lines, box, space: lines.length * 15 + 7 + box + 17 };
}

function addControl(form, page, item, box, top, font) {
  const small = { ...input, x: margin + 1, width: 14, height: 14 };
  const wide = { ...input, x: margin, y: top - box, width: column, height: box, font };
  let control;
  switch (item.type) {
    case 'checkbox':
      control = form.createCheckBox(item.name);
      control.addToPage(page, { ...small, y: top - 14 });
      if (item.value) control.check();
      break;
    case 'radio':
      control = form.createRadioGroup(item.name);
      for (const option of item.options) {
        control.addOptionToPage(option, page, { ...small, y: top - 14 });
        page.drawText(option, { x: margin + 26, y: top - 11, font, size: 11, color: ink });
        top -= 24;
      }
      if (item.value !== undefined) control.select(item.value);
      break;
    case 'dropdown':
      control = form.createDropdown(item.name);
      control.acroField.setDefaultAppearance(defaultAppearance);
      control.setOptions(item.options);
      if (item.value !== undefined) control.select(item.value);
      control.addToPage(page, wide);
      break;
    case 'text':
      control = form.createTextField(item.name);
      control.acroField.setDefaultAppearance(defaultAppearance);
      if (item.multiline) control.enableMultiline();
      if (item.value) control.setText(item.value);
      control.addToPage(page, wide);
      break;
    default:
      throw Error('Unsupported form control.');
  }
  if (item.required) control.enableRequired();
  // Alternate field names are tooltips and accessible labels for PDF readers.
  control.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(item.label));
}

// Plan pagination before allocating appearance streams or widget references.
// Each field stays on one page, even when it contains a group of radio buttons.
function paginate({ title, description, fields }, regular, bold) {
  const pages = [];
  const required = fields.some((item) => item.required);
  const intro = description ? wrap(description, regular, 11, column, 14) : [];
  function startPage() {
    if (pages.length >= 32) throw Error('A form can hold up to 32 pages.');
    const size = pages.length ? 15 : 22;
    const heading = wrap(title, bold, size, column, 5);
    const lines = pages.length ? [] : intro;
    const top = height - margin - 12;
    const belowTitle = top - heading.length * (size + 5) - 7;
    const belowIntro = belowTitle - (lines.length ? lines.length * 15 + 9 : 0);
    const y = belowIntro - (required ? 15 : 0) - 14;
    const plan = { top, heading, size, belowTitle, lines, belowIntro, required, controls: [], y };
    pages.push(plan);
    return plan;
  }
  let page = startPage();
  for (const item of fields) {
    const measureItem = measure(item, regular, bold);
    if (page.y - measureItem.space < margin) page = startPage();
    page.controls.push({ item, top: page.y, ...measureItem });
    page.y -= measureItem.space;
  }
  return pages;
}

export async function renderForm(definition) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle(definition.title);
  const regular = doc.embedStandardFont(StandardFonts.Helvetica);
  const bold = doc.embedStandardFont(StandardFonts.HelveticaBold);
  const pages = paginate(definition, regular, bold);
  const form = doc.getForm();
  // Readers need a default resource font to draw a later user edit.
  form.acroForm.dict.set(PDFName.of('DR'), doc.context.obj({ Font: { Helvetica: regular.ref } }));
  form.acroForm.dict.set(PDFName.of('DA'), PDFString.of(defaultAppearance));

  for (const [i, plan] of pages.entries()) {
    const page = doc.addPage([width, height]);
    function paragraph(y, lines, font, size, advance, x = margin) {
      for (const text of lines) {
        if (text) page.drawText(text, { x, y: y - size, font, size, color: ink });
        y -= advance;
      }
    }
    page.drawRectangle({ x: margin, y: height - margin, width: 38, height: 4, color: accent });
    paragraph(plan.top, plan.heading, bold, plan.size, plan.size + 5);
    paragraph(plan.belowTitle, plan.lines, regular, 11, 15);
    if (plan.required) {
      page.drawText('* Required', {
        x: margin,
        y: plan.belowIntro - 10,
        font: bold,
        size: 10,
        color: accent,
      });
    }
    for (const { item, top, lines, box } of plan.controls) {
      const check = item.type === 'checkbox';
      paragraph(top, lines, bold, 11, 15, check ? margin + 26 : margin);
      addControl(form, page, item, box, check ? top : top - lines.length * 15 - 7, regular);
    }
    page.drawText(i + 1 + ' / ' + pages.length, { x: margin, y: 28, font: regular, size: 9, color: accent });
  }
  // Each addToPage call already generated an appearance with this document's
  // font. Keep page objects visible to the existing PDF page count check.
  return Buffer.from(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
}
