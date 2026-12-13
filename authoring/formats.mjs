import { existsSync } from 'node:fs';
import { join, dirname, isAbsolute } from 'node:path';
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

// Only environment configuration from the host, never MCP parameters, can
// select the executable. Do not use the shell or a file association.
function installed(envName, candidates) {
  const choices = process.env[envName] ? [process.env[envName]] : candidates;
  return choices.find(p => p && isAbsolute(p) && existsSync(p));
}
export function officePaths() {
  const windows = platform() === 'win32';
  const roots = windows ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'ONLYOFFICE', 'DesktopEditors'),
    ...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'ONLYOFFICE', 'DesktopEditors')] : [])]
    : ['/opt/onlyoffice/desktopeditors', '/Applications/ONLYOFFICE.app/Contents/Resources'];
  const desktop = installed('CLIPPENDENCE_EDITOR', [...roots.map(root => join(root,
    windows ? 'DesktopEditors.exe' : 'DesktopEditors')), '/Applications/ONLYOFFICE.app/Contents/MacOS/ONLYOFFICE']);
  const converter = installed('CLIPPENDENCE_X2T', roots.map(root =>
    join(root, 'converter', windows ? 'x2t.exe' : 'x2t')));
  const allFonts = installed('CLIPPENDENCE_ALL_FONTS', [
    ...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'ONLYOFFICE/DesktopEditors/data/fonts/AllFonts.js')] : []),
    join(homedir(), 'AppData/Local/ONLYOFFICE/DesktopEditors/data/fonts/AllFonts.js'),
    join(homedir(), '.local/share/onlyoffice/desktopeditors/data/fonts/AllFonts.js'),
    ...(converter ? [join(dirname(converter), '../editors/sdkjs/common/AllFonts.js')] : [])
  ]);
  return { desktop, converter, allFonts };
}

export function capabilities() {
  const { desktop, converter, allFonts } = officePaths();
  const catalog = {};
  for (const [ext, { editor, writer }] of formats) {
    const item = catalog[editor] ??= { native: [], converter: [], input: [], editableCopy: editable[editor] };
    item[writer].push(ext);
  }
  return { catalog, editorInstalled: !!desktop, converterInstalled: !!converter,
    fontsLocated: !!allFonts, models: { word: 'paragraphs', cell: 'sheets', slide: 'slides', diagram: 'pages' },
    guidance: 'native = create/edit directly. converter = create/edit through the local ONLYOFFICE converter. ' +
      'PDF, PDF/A and first-page images take any document model. Use .pdfa for PDF/A. ' +
      'input = use the shared editor or open a configured source. Request an editable copy in the indicated format. ' +
      'Google shortcut files need their original service. Conversion and fonts vary by installation.' };
}
