import { discoverOffice, discoverEncoder } from './installation.mjs';
import { join } from 'node:path';
import { homedir, platform } from 'node:os';

// ONLYOFFICE document families and conversion directions:
// https://github.com/ONLYOFFICE/document-formats/blob/master/onlyoffice-docs-formats.json
// The converter's import list is substantially bigger than its export list.
export const families = {
  word: 'doc docm docx dot dotm dotx epub fb2 fodt gdoc hml htm html hwp hwpx md mht mhtml odt ott pages rtf stw sxw txt wps wpt xml',
  cell: 'csv et ett fods gsheet numbers ods ots tsv sxc xls xlsb xlsm xlsx xlt xltm xltx',
  slide: 'dps dpt fodp gslides key odg odp otp pot potm potx pps ppsm ppsx ppt pptm pptx sxi',
  pdf: 'djvu oxps pdf xps ofd',
  diagram: 'vsdx vsdm vssm vssx vstm vstx'
};
const outputs = {
  word: 'docx docm dotx dotm txt md htm html fb2 fodt odt ott',
  cell: 'xlsx xlsm xltx xltm csv tsv fods ods ots',
  slide: 'pptx pptm ppsx ppsm potx potm fodp odg odp otp',
  diagram: families.diagram
};
const exported = {
  word: 'epub rtf', cell: 'xls xlsb'
};
export const mediaFormats = ['gif', 'webp', 'mp4', 'webm'];
export const mediaLimits = {maxSlides:32, maxSeconds:300, width:1280, fps:10, audio:false};
export const prints = ['pdf', 'pdfa', 'png', 'jpg', 'jpeg', 'gif', 'bmp'];
export const editable = { word: 'docx', cell: 'xlsx', slide: 'pptx', pdf: 'docx', diagram: 'vsdx' };
const formats = new Map();
for (const [editor, types] of Object.entries(families)) {
  for (const ext of types.split(' ')) {
    const writer = outputs[editor]?.split(' ').includes(ext) ? 'native'
      : exported[editor]?.split(' ').includes(ext) ? 'converter' : 'input';
    formats.set(ext, { editor, writer });
  }
}
for (const ext of prints) formats.set(ext, { editor: 'pdf', writer: 'converter' });

export function format(ext) {
  const f = formats.get(ext);
  if (!f) throw new Error('Unknown file extension. See list_file_formats.');
  return f;
}

export function statePath() {
  return process.env.CLIPPENDENCE_HOME || (process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Clippendence Day', 'state')
    : join(homedir(), '.clippendence-day'));
}

export function officePaths() {
  return discoverOffice(platform(), homedir(), process.env);
}

export function capabilities() {
  const { desktop, converter, allFonts } = officePaths();
  const catalog = {};
  for (const [ext, { editor, writer }] of formats) {
    const item = catalog[editor] ??= { native: [], converter: [], input: [], editableCopy: editable[editor] };
    item[writer].push(ext);
  }
  return { catalog,
    forms: { extension:'pdf', fields:['text','checkbox','dropdown','radio'], interactive:true },
    media: { source:'slides', exports:mediaFormats, encoderInstalled:!!discoverEncoder(),
      ...mediaLimits },
    editorInstalled: !!desktop, converterInstalled: !!converter,
    fontsLocated: !!allFonts, models: { form: 'form', word: 'paragraphs', cell: 'sheets', slide: 'slides', diagram: 'pages' },
    guidance: 'native = create/edit directly. converter = create/edit through the local ONLYOFFICE converter. ' +
      'Standard documents and decks support PDF, PDF/A and still images. Interactive forms require PDF. Use .pdfa for PDF/A. ' +
      'For fillable PDFs use create_file with content.form. Use export_file on a managed slide deck for silent timed GIF/WebP/MP4/WebM with local FFmpeg. ' +
      'input = use the shared editor or open a configured source. Request an editable copy in the indicated format. ' +
      'Google shortcut files need their original service. Conversion and fonts vary by installation.' };
}
