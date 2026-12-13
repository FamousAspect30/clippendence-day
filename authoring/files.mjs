import { verifyBytes, verifyEditableCopy } from './verify.mjs';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { lstat, writeFile, readdir, mkdir } from 'node:fs/promises';
import { z } from 'zod';
import { readDiagramBytes } from '../diagram.mjs';
import { form, verifyForm } from './form.mjs';
import { createPageRenderer } from './render-pages.mjs';
import { isMediaExport, mediaOptions, createMediaExporter, inspectMedia } from './media.mjs';
import { word } from './word.mjs';
import { spreadsheet } from './spreadsheet.mjs';
import { presentation } from './presentation.mjs';
import { diagram } from './diagram.mjs';
import { renderFlat } from './flat.mjs';
import { capabilities, editable, format, officePaths, statePath } from './formats.mjs';
import { createPreview } from './preview.mjs';
import { drain, pooled } from '../workers.mjs';
import { convert, maxBytes } from './converter.mjs';
import { digest, manifestLimit, opt, prepareSnapshot, privateWrite, readRegular, readSnapshot,
  recoverInterrupted, snapshots, startSave } from './recovery.mjs';

const writers = { word, cell: spreadsheet, slide: presentation, diagram, form };
const normalized = ext => extname(ext).slice(1).toLowerCase();
const filename = z.string().min(3).max(150).refine(name => name.isWellFormed() &&
  name === name.normalize('NFC').trim() && !/^[.\-]|[<>:"/\\|?*\x00-\x1F]/u.test(name) &&
  !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*\./i.test(name) &&
  /^[a-z0-9]+$/.test(normalized(name)) && Buffer.byteLength(name) < 230,
'Use a simple local filename with its extension, without a directory.');
const revision = z.string().regex(/^[a-f0-9]{64}$/).describe('Revision returned by read_file or the previous save.');
const data = z.union(Object.values(writers).map(w => w.schema));
const edits = z.discriminatedUnion('op', Object.values(writers).flatMap(w => w.operations));
const extOf = name => normalized(filename.parse(name));
const keyFor = name => digest(name.toLowerCase());
const cap = 1024 * 1024;
function checked(model) {
  if (Buffer.byteLength(JSON.stringify(model)) > cap) throw new Error('A managed file can hold up to 1 MiB of structured content.');
  return model;
}
function author(model) {
  if (model.form) return 'form';
  if (model.paragraphs) return 'word';
  if (model.sheets) return 'cell';
  if (model.slides) return 'slide';
  if (model.pages) return 'diagram';
  throw new Error('Unknown document model.');
}
function renderBase(model) {
  const kind = author(model);
  return writers[kind].render(model, editable[kind]);
}
function writable(ext) {
  const { editor, writer } = format(ext);
  if (writer === 'input') throw new Error('.' + ext + ' is an input format. Use .' + editable[editor] + ' for new editable files.');
  return { editor, writer };
}

async function encode(name, model, original) {
  const ext = extOf(name);
  const { editor, writer } = writable(ext);
  const kind = author(model);
  if (editor !== kind && editor !== 'pdf') throw new Error('This extension requires ' + editor + ' content.');
  checked(model);
  if (kind === 'form') {
    if (ext !== 'pdf') throw new Error('Interactive forms require a .pdf destination.');
    return form.render(model, ext);
  }
  if (writer === 'converter') return convert(original ?? renderBase(model), editable[kind], ext);
  if (/^(?:fod[stp]|od[gstp]|ot[stp])$/.test(ext)) {
    if (model.slides?.some(s => s.images?.length || s.boxes?.some(b => b.cursor || b.kind || b.stroke || b.strokeWidth || b.fontFamily))) {
      throw new Error('Use a PowerPoint output to preserve embedded images and cursors, vector shapes and custom fonts.');
    }
    return renderFlat(model, ext);
  }
  return writers[kind].render(model, ext);
}

function directories() {
  const root = resolve(process.env.CLIPPENDENCE_WORKSPACE ||
    (process.env.CLIPPENDENCE_HOME ? join(statePath(), 'files') : join(homedir(), 'Documents', 'Clippendence Day')));
  const index = join(statePath(), 'authored', digest(root));
  return { root, index };
}

async function directory(dir, privateState = false) {
  let info = await opt(dir);
  if (!info) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    info = await lstat(dir);
  }
  if (!info.isDirectory()) throw new Error('Use a local directory without symlinks.');
  if (privateState && process.platform !== 'win32' && (info.uid !== process.getuid() || (info.mode & 0o077))) {
    throw new Error('Use a private owner-only directory for managed file records.');
  }
}

async function launch(path) {
  const { desktop } = officePaths();
  if (!desktop) throw new Error('Set CLIPPENDENCE_EDITOR to the absolute ONLYOFFICE Desktop Editors executable.');
  // A macOS app receives document-open events through Launch Services, even
  // if an instance is already running. Keep custom command-line launchers direct.
  if (process.platform === 'darwin' && desktop.endsWith('.app/Contents/MacOS/ONLYOFFICE')) {
    const bundle = dirname(dirname(dirname(desktop)));
    const opener = spawn('/usr/bin/open', ['-a', bundle, path], { shell: false, stdio: 'ignore' });
    const [status] = await once(opener, 'exit');
    if (status !== 0) throw Error('macOS could not open the file in ONLYOFFICE.');
  } else {
    const child = spawn(desktop, [path], { shell: false, stdio: 'ignore', detached: true, windowsHide: false });
    await once(child, 'spawn');
    child.unref();
  }
  return { launched: true, path, next: 'Use list_documents after the file is shared. Opening does not auto-grant access.' };
}

// Metadata is private to the MCP profile. Never treat arbitrary files in
// Documents as managed. Recheck both the revision and saved bytes on edits.
export function fileStore(isShared = () => false) {
  const { root, index } = directories();
  const file = name => join(root, filename.parse(name));
  const record = name => join(index, keyFor(name) + '.json');
  const renderedPages = createPageRenderer({nativeBytes, renderBase});
  const preview = createPreview({renderBase, renderedPages});
  const exportMedia = createMediaExporter(renderedPages);
  async function setup() {
    await Promise.all([directory(root), directory(dirname(index), true)]);
    await directory(index, true);
  }
  async function access(name, parseModel = true, saving = false) {
    const path = record(name);
    if (!saving) {
      await setup();
      await recoverInterrupted(file(name), path, name);
    }
    const row = JSON.parse(await readRegular(path, manifestLimit, 'No managed file with that name. Use list_files.'));
    if (row.name !== name) throw new Error('Use the exact managed filename, including letter case.');
    const raw = await readRegular(file(name));
    if (digest(raw) !== row.hash) throw new Error('The file changed outside MCP. Use the live editor or save a new copy. No changes made.');
    if (parseModel && row.model) row.model = data.parse(row.model);
    return { ...row, raw };
  }
  function nativeBytes(row) {
    return extOf(row.name) === editable[author(row.model)] ? row.raw : renderBase(row.model);
  }
  function describe(row) {
    return { name: row.name, path: file(row.name), revision: row.revision, bytes: row.bytes,
      type: row.media ? 'media' : row.model ? author(row.model) : 'import',
      managed: !!(row.model || row.media), ...(row.media && {media:row.media}) };
  }
  async function editorEvidence(name) {
    if (isShared(name)) return 'shared';
    const locks = await Promise.all([opt(join(root, '.~lock.' + name + '#')), opt(join(root, '~$' + name))]);
    if (locks.some(Boolean)) return 'lock';
    return null;
  }
  async function checkClosed(name) {
    if (await editorEvidence(name)) {
      throw new Error('This file is open. Use live editing tools, or save and close it before editing the saved copy.');
    }
  }
  function requireDocument(row) {
    if (row.media) throw Error('Use a local player for this media export. Edit the source slides and export a new file.');
    return row;
  }
  function applyEdits(model, operations) {
    if (!model) throw new Error('Use open_file and the live editing tools for imported copies.');
    const writer = writers[author(model)];
    checked(operations);
    for (const action of operations) {
      if (!writer.operations.some(s => s.shape.op.value === action.op)) throw new Error('Operation does not match this file type.');
    }
    if (writer.applyBatch) {
      model = writer.applyBatch(model, operations);
    } else {
      for (const action of operations) writer.apply(model, action);
      model = writer.schema.parse(model);
    }
    return model;
  }
  async function save(name, model, { expected, operations, importedBytes, original, snapshot, mediaJob } = {}) {
    await setup();
    const target = file(name), manifest = record(name);
    const token = randomUUID();
    const transaction = await startSave(target, manifest, name, token, expected);
    const {temp, meta} = transaction;
    let committed = false, backup;
    try {
      // Recheck the source immediately before publishing. Encoding and
      // snapshot staging can take long enough for an editor to open it.
      const confirm = async parseModel => {
        if (!expected) {
          if ((await Promise.all([opt(target), opt(manifest)])).some(Boolean)) {
            throw new Error('Filename already exists. Choose a new name or use edit_file.');
          }
          return;
        }
        await checkClosed(name);
        const row = await access(name, parseModel, true);
        if (row.revision !== expected) throw new Error('Stale revision. Re-read the file.');
        return row;
      };
      const current = await confirm(true);
      if (current) {
        requireDocument(current);
        if (!current.model) throw new Error('Use live editing tools for imported copies.');
        backup = prepareSnapshot(current);
        if (snapshot) {
          const prior = await readSnapshot(manifest, current, snapshot);
          model = checked(data.parse(prior.model));
          importedBytes = prior.raw;
        } else {
          model = applyEdits(current.model, operations);
        }
      }
      const output = mediaJob && await exportMedia(mediaJob.source, extOf(name), mediaJob.options);
      const bytes = output?.bytes ?? importedBytes ?? await encode(name, model, original);
      if (bytes.length > maxBytes) throw new Error('Output exceeds 32 MiB.');
      const hash = digest(bytes);
      const row = { name, hash, revision: digest(token + hash), bytes: bytes.length, model, media:output?.plan, history:backup?.keep };
      const metadata = JSON.stringify(row);
      const writes = [writeFile(temp, bytes, privateWrite), writeFile(meta, metadata, privateWrite)];
      if (backup) writes.push(transaction.archive(backup));
      await drain(writes);
      await confirm(false);
      await transaction.publish(hash);
      committed = true;
      return { saved: true, ...describe(row) };
    } finally {
      await transaction.finish(committed, backup?.evict ?? []);
    }
  }
  return {
    async list() {
      await setup();
      const files = [];
      const manifests = (await readdir(index)).filter(entry => /^[0-9a-f]{64}\.json$/.test(entry));
      await pooled(manifests, 4, async entry => {
        try {
          const row = JSON.parse(await readRegular(join(index, entry), manifestLimit));
          if (entry !== keyFor(row.name) + '.json' || !await opt(file(row.name))) return;
          files.push({ ...describe(row), editorEvidence: await editorEvidence(row.name) });
        } catch { /* An unreadable record is never an access grant. */ }
      });
      return { directory: root, files: files.sort((a, b) => a.name.localeCompare(b.name)) };
    },
    async create({ name, content, operations }) {
      const { editor } = writable(extOf(name));
      const base = content ?? (writers[editor] ?? word).empty();
      return save(name, operations ? applyEdits(base, operations) : base);
    },
    async read({ name, view = 'full' }) {
      const row = await access(name);
      if (view === 'notes') {
        if (!row.model?.slides) throw new Error('Notes require a slide model.');
        return { ...describe(row), notes: row.model.slides.map(s => s.notes ?? '') };
      }
      if (view === 'fields') {
        if (!row.model?.form) throw Error('Expected a managed fillable PDF.');
        return { ...describe(row), fields: row.model.form.fields };
      }
      const stored = row.model && /^vs[dst][xm]$/.test(extOf(name)) ? readDiagramBytes(row.raw, name) : undefined;
      if (view === 'drawing') {
        if (!stored) throw new Error('Drawing labels require a managed Visio file.');
        return { ...describe(row), drawing: stored };
      }
      return { ...describe(row), content: row.model, drawing: stored };
    },
    async edit({ name, revision, operations }) {
      return save(name, null, { expected: revision, operations });
    },
    async history({name}) {
      const row = await access(name, false);
      requireDocument(row);
      if (!row.model) throw new Error('Imported copies have no managed history.');
      return { name, revision:row.revision, snapshots:snapshots(row).map(({snapshot,savedAt,size}) => ({snapshot,savedAt,size})) };
    },
    async restore({name,revision,snapshot}) {
      return save(name, null, { expected:revision, snapshot });
    },
    async export({ name, as, revision, operations, media }) {
      const row = await access(name);
      if (revision && row.revision !== revision) throw new Error('Stale revision. Re-read the file.');
      requireDocument(row);
      if (!row.model) throw new Error('Open imported copies in ONLYOFFICE to export them.');
      const model = row.model;
      const ext = extOf(as);
      // A PDF or still image may retain the source deck's model. Do not
      // treat it as a deck or include unseen slides in a media export.
      if (isMediaExport(format(extOf(name)).editor, ext, media)) {
        if (operations) throw Error('Edit the source deck before exporting media.');
        return save(as, null, {mediaJob:{source:row, options:media}});
      }
      const { editor } = writable(ext);
      // Build edits in memory, before a new copy exists. The source remains untouched.
      const finished = copy => operations ? applyEdits(copy, operations) : copy;
      if (model.pages && editor === 'slide') return save(as, finished(asSlides(model)));
      if (model.slides && ext === 'txt') return save(as, finished({ paragraphs: model.slides.flatMap(s =>
        [s.title, s.body, ...(s.boxes ?? []).map(b => b.text)].filter(t => t !== undefined)).concat(['']) }));
      const source = !operations && extOf(name) === editable[author(model)] ? row.raw : undefined;
      return save(as, finished(model), { original: source });
    },
    async verify({ name, render = false, includeContent = false }) {
      const row = await access(name);
      if (row.media) {
        if (render) throw Error('Printed pages do not apply to media.');
        return {...describe(row), ...inspectMedia(row.raw, extOf(name), row.media)};
      }
      if (!row.model) throw new Error('Verify imported content in the live editor.');
      const ext = extOf(name);
      const status = { ...describe(row), ...(row.model.form ? await verifyForm(row.raw, row.model) : verifyBytes(row.raw, ext)) };
      if (includeContent) status.content = row.model;
      if (render) {
        status.printedPages = ['pdf','pdfa'].includes(ext) ? status.pages :
          verifyBytes(await convert(nativeBytes(row), editable[author(row.model)], 'pdf'), 'pdf').pages;
      }
      return status;
    },
    async preview(options) {
      const row = await access(options.name);
      requireDocument(row);
      if (!row.model) throw new Error('Preview imported copies in ONLYOFFICE.');
      return preview(row, author(row.model), extOf(row.name),
        row.model.form ? {...options, savedPdf:true} : options);
    },
    async open({ name }) {
      requireDocument(await access(name));
      return launch(file(name));
    },
    // The path is supplied by the person configuring this server. An agent
    // cannot enumerate the local disk or direct the converter at arbitrary files.
    async source({ as }) {
      const path = process.env.CLIPPENDENCE_SOURCE;
      if (!path || !isAbsolute(path) || /^[\\/]{2}/.test(path)) throw new Error('Set CLIPPENDENCE_SOURCE to one trusted local input file at startup.');
      const ext = normalized(path), { editor } = format(ext);
      const input = await readRegular(path);
      if (!as) return launch(path);
      const target = extOf(as);
      if (['gdoc', 'gsheet', 'gslides'].includes(ext)) throw new Error('A Google pointer does not contain the document. Export the original first.');
      if (target !== editable[editor]) throw new Error('Use .' + editable[editor] + ' for this editable copy.');
      const bytes = ext === target ? input : await convert(input, ext, target);
      verifyEditableCopy(bytes, target);
      return save(as, null, { importedBytes: bytes });
    }
  };
}

// Storyboard pages use the same 1280 x 720 coordinate system as slide boxes.
// Never silently flatten or drop unsupported vectors in the editable deck.
function asSlides(model) {
  return presentation.schema.parse({ slides: model.pages.map(page => {
    const sx = 1280 / (page.width ?? 1280), sy = 720 / (page.height ?? 720);
    return { boxes: page.shapes.map(({ id, kind, ...box }) => {
      if (kind === 'cursor') Object.assign(box, { cursor: true, fill: box.fill ?? '#000000' });
      else if (kind !== 'text' && !(kind === 'rect' && box.fill && !box.stroke && !box.strokeWidth)) box.kind = kind;
      if (box.text) Object.assign(box, { valign: 'center', align: box.align ?? 'center', fontSize: box.fontSize ?? 12 });
      return { ...box, x: box.x * sx, y: box.y * sy, width: box.width * sx, height: box.height * sy };
    }) };
  }) });
}

export function registerFiles(tool, reply, fail, isShared) {
  const files = fileStore(isShared);
  const guarded = (fn, raw = false) => async args => {
    try {
      const result = await fn(args);
      return raw ? result : reply(result);
    } catch (e) {
      if (e instanceof z.ZodError) return fail(e.issues.slice(0, 3).map(i => i.path.join('.') + ' ' + i.message).join(' / '));
      if (e.code) return fail('File operation failed (' + e.code + '). Check available space, permissions and open files.');
      return fail(e.message.slice(0, 600));
    }
  };
  const name = filename;
  tool('list_file_formats', 'Discover supported native, local converter and input-only extensions and availability.', {},
    guarded(() => ({ ...capabilities(), configuredSource: process.env.CLIPPENDENCE_SOURCE ? basename(process.env.CLIPPENDENCE_SOURCE) : null })));
  tool('list_files', 'List managed files. editorEvidence reports a matching shared label, a lock marker or null when inconclusive.', {}, guarded(files.list));
  tool('create_file', 'Create and immediately save a new local ONLYOFFICE file. Use only a filename. ' +
    'Content is paragraphs, sheets, slides, pages or form (interactive .pdf with text, checkbox, radio and dropdown fields). Omit for a blank file. Existing files are never overwritten.',
    { name, content: data.optional(), operations: z.array(edits).min(1).max(100).optional().describe('Apply initial edits before the first save.') }, guarded(files.create));
  tool('read_file', 'Check saved bytes and read the editable model of a managed file and its current revision. ' +
    'Returns saved values, including managed form answers even when live sharing is off. Imports and media return metadata.',
    { name, view: z.enum(['full', 'drawing', 'notes', 'fields']).optional().describe('Full saved model, Visio labels, PDF fields or speaker notes.') }, guarded(files.read));
  tool('edit_file', 'Apply operations in order to a closed file created here. Use the latest revision and 1-based indices. ' +
    'The batch saves together. Use live tools instead if the file is open.',
    { name, revision, operations: z.array(edits).min(1).max(100) }, guarded(files.edit));
  tool('list_file_history', 'List private snapshots from prior managed edits in newest-first order, plus the current revision.',
    { name }, guarded(files.history));
  tool('restore_file', 'Restore a previous snapshot of a closed managed file as a new revision. The current version is saved first.',
    { name, revision, snapshot:z.string().regex(/^[a-f0-9]{64}$/).describe('Snapshot ID from list_file_history.') }, guarded(files.restore));
  tool('export_file', 'Save a new copy. A deck to GIF/WebP/MP4/WebM exports all timed slides as silent media using local FFmpeg, up to 32 slides or 5 minutes. Other images use the first page. ' +
    'Transfer editable Visio text, rectangles, ellipses, connectors, outlines and cursors to slides. Optionally finish the copy with operations in the same save.',
    { name, as: name, revision: revision.optional(), media: mediaOptions.optional(), operations: z.array(edits).min(1).max(100).optional() }, guarded(files.export));
  tool('verify_file', 'Check the actual saved package, output signature, PDF form controls, media duration and dimensions, page or sheet counts, slide timings and notes as applicable.',
    { name, includeContent: z.boolean().optional().describe('Return the verified revision’s editable model with the report.'),
      render: z.boolean().optional().describe('Also count printed pages via the local PDF renderer.') }, guarded(files.verify));
  tool('preview_file', 'Preview a form page or the first page of an explicit page-break section, sheet, slide or diagram page (1-based) from its managed model using local ONLYOFFICE.',
    { name, index: z.int().min(1).max(100).optional(),
      savedPdf: z.boolean().optional().describe('Render the actual saved PDF or PDF/A, up to 32 pages.'),
      all: z.boolean().optional().describe('With summary, report up to 32 slides, drawing pages, form pages or saved PDF pages in one request.'),
      summary: z.boolean().optional().describe('Return validated PNG dimensions, size and SHA-256 instead of image data.'),
      prefetch: z.boolean().optional().describe('Batch adjacent slide or diagram previews for this revision.') }, guarded(files.preview, true));
  tool('open_file', 'Launch a saved output visibly in ONLYOFFICE only when requested. File sharing remains under user control.',
    { name }, guarded(files.open));
  tool('open_source', 'Open the single file configured by the user via CLIPPENDENCE_SOURCE. With as, convert to a new editable ' +
    'copy without launching or modifying the original. Use open_file then live tools on the copy.',
    { as: name.optional() }, guarded(files.source));
}
