# Creating and editing files with Clippendence Day 0.13.0

Use **saved files** to build a new workbook, document, drawing or presentation without opening an editor. Use **live editing** when you want to watch changes in a file you already have open in ONLYOFFICE.

## Live formulas

Call `write_formula` with a live workbook ID and one formula starting with =. Use English function names and commas. Omit target to use the current selection, or specify a cell or rectangle up to 1,000 cells. The formula starts at the top left. Relative references move as ONLYOFFICE fills the target. Use $ to lock a row or column.

```json
{"id":"<workbook id>","target":{"sheet":"Adventures","address":"Q2:Q51"},"formula":"=SUMIFS('Adventure Upgrades'!$E:$E,'Adventure Upgrades'!$A:$A,$A2)"}
```

Call `read_range` with the same target and `includeFormulas: true` to check the expressions and displayed results. Formula storage and error-free calculation are separate checks. Use smaller ranges for long responses. Plain text writes and managed file creation still treat formulas separately. Save live edits in ONLYOFFICE.

## Sort live rows

Use `sort_range` with the document ID from `list_documents`. With no target, it sorts the active selection when the command runs. To pin a range, give the exact name of the active sheet and a bounded A1 rectangle.

```jsonl
{"id":"<workbook id>","column":"C","direction":"descending"}
{"id":"<workbook id>","target":{"sheet":"Sheet1","address":"A1:C51"},"column":"C","direction":"ascending","hasHeader":true}
```

- Use worksheet column letters, including AA and later columns. Include every column that should move with the key. Cells outside the rectangle stay put.
- The first row sorts with the rest unless `hasHeader` is true. For A2:C51 with headers on row 1, leave it false.
- Select one block of up to 1,000 cells with at least two data rows. Unhide any hidden rows and use single-cell hyperlinks. ONLYOFFICE handles sorting, including data types, references and cell styles.
- An editable shared worksheet is required. The result gives the range, column, direction and data row count. It does not send cell values to the assistant. If the result is unconfirmed, check the sheet before retrying. Use Undo in ONLYOFFICE to reverse a sort.

## Try a storyboard

After [connecting your MCP client](README.md), ask your assistant to do the following.

> Use Clippendence Day to create Shots.xlsx with shot numbers, start times and camera moves for a 30-second ad. Write the narration in Voiceover.docx. Create one page per shot in Boards.vsdx using text and rectangles without outlines. Export it to Spot.pptx. Add the narration as speaker notes and set the duration of each slide. Verify the four files and show me the saved paths. Keep the editor closed.

The server saves each file as it works. No mouse, keyboard or active selection is required. To review a result, ask the assistant to open it in ONLYOFFICE. Opening a file follows your sharing preferences.

## Fillable PDFs

Use `create_file` with `content.form` and a `.pdf` name. The server writes standard AcroForm widgets directly. It needs no external renderer to create, edit or verify the form. Ask for a preview to render the saved PDF with ONLYOFFICE.

```json
{
  "name": "Feedback.pdf",
  "content": {
    "form": {
      "title": "Screening feedback",
      "description": "Watch the cut and mark one choice.",
      "fields": [
        {"type": "text", "name": "reviewer", "label": "Name"},
        {"type": "dropdown", "name": "team", "label": "Team", "options": ["Editorial", "Design"]},
        {"type": "radio", "name": "vote", "label": "Decision", "options": ["Approve", "Revise"], "required": true},
        {"type": "checkbox", "name": "checked", "label": "I watched the whole cut.", "value": false},
        {"type": "text", "name": "notes", "label": "Comments", "multiline": true}
      ]
    }
  }
}
```

- `read_file` with `view: "fields"` returns the field definitions, **saved values** and revision. `verify_file` checks the saved widgets against the model. Use `preview_file` with a 1-based page number in `index` or set `all: true` and `summary: true`.
- To keep a blank template, use `export_file` to a new PDF with operations. To change a closed managed form, use `edit_file` with its current revision. Restore previous versions with `list_file_history` and `restore_file`.
- Form and field settings are part of the saved model. Changing the file outside MCP makes the old revision unusable. Collect completed responses separately. The server cannot import arbitrary filled PDFs as managed forms or write into a live PDF field through these tools.

| Operation | Parameters |
| --- | --- |
| `add_field` | Complete `field`, optional 1-based insertion `index` |
| `update_field` | Existing `name` and a complete replacement `field` |
| `delete_field` | Existing `name` |
| `set_field` | Existing `name` and a string, exact choice, boolean checkbox value or `null` to clear |
| `update_form` | New `title`, `description` or both |

Use one to 100 fields per form and up to 32 automatically laid out pages. Use unique names of up to 64 ASCII letters, digits, underscores or hyphens starting with a letter. Supply two to ten distinct options for a radio group or two to 40 for a dropdown. The embedded layout uses the standard Helvetica font with Western European text. Unsupported characters and values that do not fit are rejected. The required flag is a PDF viewer hint. It does not prevent saving a blank template.

**Privacy.** Any MCP client using the same profile and workspace can read saved answers. In an open, shared document or PDF, `list_form_fields` returns field names and types. Selected answers may be visible through `read_selection`. Private recovery copies can retain older answers. See [retention and access](PRIVACY.md).

## Timed media exports

Give `export_file` the name of a managed deck, its current revision and a fresh output name. The deck supplies the artwork and timings. Here is a minimal example without a revision.

```json
{"name":"Spot.pptx","as":"Screening.mp4","media":{"width":960,"defaultSeconds":3}}
```

| Output | Encoding | Playback |
| --- | --- | --- |
| `.gif` | Per-frame indexed palette | Loops |
| `.webp` | Lossless WebP | Loops |
| `.mp4` | H.264 | 10 frames per second |
| `.webm` | VP9 | 10 frames per second |

- Each slide is a still frame held for `durationSeconds`. Untimed slides use `media.defaultSeconds` (three seconds by default). Durations round to 100 ms. Exports are silent and use hard cuts. Audio tracks, slide builds and transition effects are omitted. The PPTX and PPSX remain editable.
- The defaults are 1280 × 720, with optional widths from 320 through 1280 in multiples of 32. Use up to 32 slides and five minutes, with up to 32 MiB of slide previews and a 32 MiB output limit.
- Use `verify_file` for the frame count, resolution, running time, slide holds and encoded payload fingerprint. Open the resulting path in a local player. Edit the deck and choose a fresh name to render a revision. Video and animation files are final exports. `open_file` is for ONLYOFFICE documents.
- `list_file_formats` exposes `forms` and `media` alongside the document catalog. Previewing and exporting slides require a local ONLYOFFICE converter with initialized fonts. These four exports also require a [local FFmpeg executable](guide/setup.md#optional-media-encoder). The server never takes executable paths, URLs or command options from a tool request.

## Saved files

| Goal | MCP tool | What to supply |
| --- | --- | --- |
| Check local support | `list_file_formats` | No arguments. Check the converter, font cache and editor status. |
| Find your work | `list_files` | No arguments. Returns the workspace and registered files. `editorEvidence` indicates a matching shared name or a lock file. A null value is inconclusive. |
| Create and save | `create_file` | A new `name` with an extension. Omit `content` for a blank file. |
| Read saved content | `read_file` | Exact `name`, including case. The result includes the latest `revision`. Pass `view` as `notes` for just speaker notes or `drawing` for native Visio page names and labels. |
| Change a closed file | `edit_file` | `name`, `revision` and an ordered list of 1–100 `operations`. The batch saves together. |
| Inspect previous saves | `list_file_history` | Exact `name`. Returns the current revision and previous snapshot IDs, dates and sizes, newest first. |
| Undo a saved edit | `restore_file` | Exact `name`, current `revision` and previous `snapshot` ID from the same file. |
| Make a separate copy | `export_file` | Source `name`, new filename `as` and optional source `revision`. |
| Check the saved output | `verify_file` | `name`. Set `render` to `true` for a local PDF page count. Use `includeContent` for the corresponding editable model. Checks vary by format and can include counts, slide timings and speaker notes. |
| Preview the layout | `preview_file` | `name` and optional `index` starting at 1. Renders the first page of an explicit document section or a chosen sheet, slide or diagram page from the saved model. Requires the local converter. |
| Open a result visibly | `open_file` | `name`. Requires ONLYOFFICE Desktop Editors. |

### Undo an edit

In an open editor, use ONLYOFFICE’s **Undo** for live changes. To reverse an `edit_file` batch on a closed managed file, ask your assistant to list its history and restore the most recent snapshot. A restore saves the current version first, so another restore can redo the change. Restoring brings back the exact file bytes and editable model with a fresh revision. The server refuses stale revisions, detected open files, externally changed outputs and damaged snapshots.

Each file keeps up to ten earlier versions totaling up to 64 MiB. Snapshots contain the full document. They stay in the local profile under `authored/` alongside the private model records. Clients configured to access the same managed workspace and profile share that history even if live sharing is off. Removing the output alone does not erase these records. To dispose of the entire managed history and index, stop all server instances and remove the profile’s `authored/` directory. This permanently removes managed access to **all** existing outputs in that profile. Keep independent backups.

If a server exits during a save, a subsequent read or edit of the same name checks the abandoned transaction. It finishes publishing matching saved bytes or discards uncommitted staging files. If the evidence conflicts, preserve your files and inspect them before retrying.

### Save a finished file in one call

Both `create_file` and `export_file` accept an optional `operations` array. The server applies these edits to the new model before it saves the destination. For a drawing exported to slides, use slide edits here. For example, `{"name":"Boards.vsdx","as":"Spot.pptx","operations":[{"op":"update_slide","index":1,"slide":{"notes":"Listen for the signal.","durationSeconds":4}}]}` creates a timed, editable copy. An invalid operation leaves the source untouched and creates no draft.

### Review multiple pages

Request `preview_file` with `{"name":"Spot.pptx","index":1,"prefetch":true}` for the first image and use the same option for later slides. The server caches one batch per family for slides, diagrams and PDFs, with up to 32 frames per batch and a combined 32 MiB limit. Unsupported slide or diagram batches fall back to individual renders. The server checks saved hashes before reusing any image.

For an automated check, set `summary` to `true` to receive dimensions, byte length and a SHA-256 digest instead of transferring image data. Set `all` to `true` with `summary` for every slide or drawing page, up to 32. Use `savedPdf` to inspect the actual saved PDF or PDF/A pages, including page breaks. This mode needs a local converter with multi-page PDF thumbnail support. For example, `{"name":"Review.pdf","savedPdf":true,"index":3}` returns a PNG of the third PDF page. Check the images themselves for layout issues. Dimensions and hashes alone cannot establish visual quality.

### Example tool arguments

Pass this object to `create_file` to start a shot list.

```json
{
  "name": "Shots.xlsx",
  "content": {
    "sheets": [{
      "name": "Take",
      "widths": [10, 14, 40],
      "rows": [["Shot", "Start (s)", "Camera move"], [1, 0, "Hold on the cursor"]]
    }]
  }
}
```

To add a shot, pass the next object to `edit_file`. Replace the revision placeholder with the exact value returned by the last save or `read_file`. Use the new revision for the next edit.

```json
{
  "name": "Shots.xlsx",
  "revision": "<latest revision>",
  "operations": [{
    "op": "set_cells",
    "sheet": "Take",
    "address": "A3:C3",
    "rows": [[2, 3, "Pull back to show the sheet"]]
  }]
}
```

### Content and edits

Use one content type per file. Paragraph, slide, page, row and column numbers start at 1. For paragraphs, slides and pages, omit the insertion index to append. Keep at least one item in each file.

| Content | What you can edit |
| --- | --- |
| `paragraphs` | Strings or objects with `text`, optional `style` (`normal`, `title`, `heading1`, `heading2`), `bold`, `italic` and `pageBreakBefore`. Use `add_paragraph`, `update_paragraph` or `delete_paragraph`. |
| `sheets` | Each sheet has a unique `name` and `rows`. Use `add_sheet`, `rename_sheet`, `delete_sheet`, `set_cells`, `insert_columns`, `set_hyperlink` or `set_sheet_layout`. |
| `slides` | Use `add_slide`, `update_slide` or `delete_slide`. A slide can include `title`, `body`, `notes`, `background`, `boxes`, `images`, `durationSeconds` and a `cut` or `fade` transition. Set `durationSeconds` to `null` for manual advance. |
| `pages` | Give each page a unique `name`. Use `add_page`, `update_page`, `delete_page`, `add_shape`, `update_shape` or `delete_shape`. Target a shape by page `index` and its unique `id` on that page. Stencil pages become masters. |

**Workbooks.** Send text, numbers, booleans or `null` for blank cells. Formula input is disabled. A cell write replaces any link in the affected cells. Add the new HTTP or HTTPS link afterward. Use `url: null` to remove a saved link. In XLSX, optional `widths`, `wrap` and `rowStyles` let you prepare a filming sheet with blank cells. For example, `"rowStyles": [{"row": 6, "fill": "#FFE1D6", "bold": true, "height": 30}]` highlights row six. Setting `rowStyles` replaces the list. Omit it to preserve existing styles.

**Storyboards.** Slides and default drawing pages use a 1280 × 720 canvas. Specify `x`, `y`, `width` and `height` in pixels from the top left. For lines and arrows, width and height are signed offsets to the endpoint. Use `#RRGGBB` colors and point sizes. Drawing shapes support `text`, `rect`, `ellipse`, `line`, `arrow` and `cursor`. The Visio-to-slide transfer supports all seven shape types. Use `stroke`, `strokeWidth` in pixels, and `fontFamily` for the desired typeface. A local Visio preview may substitute a default font. Export the drawing with `{"name":"Boards.vsdx","as":"Spot.pptx"}`.

**Frame layout.** Positioned slide boxes accept `valign` set to `top`, `center` or `bottom`. A box with `cursor: true` draws a mouse pointer. In a Word paragraph, use `spacingBeforePt`, `spacingAfterPt`, `fontSize` or `keepNext` to control a recording script. Worksheet row styles also accept `horizontalAlign` and `verticalAlign`.

**Slide images.** Each slide can have up to four images. Give each image the same position fields as a box. Set `png` to `"clippendence-day"` for the plugin icon or supply raw base64 for a static PNG up to 512 KiB, 4096 pixels per side and 9 megapixels.

Use PPTX or PPSX for the timed master. Converting a presentation through another editor may change timing. Use a PowerPoint format for embedded slide images, vector presets, custom outlines and named typefaces.

## File formats

The table lists filename extensions. Native output needs no desktop editor. Converter output and previews require the local ONLYOFFICE converter. Actual import and conversion support varies by installation.

| Family | Native output | Converter output | Input only |
| --- | --- | --- | --- |
| Documents | docx, docm, dotx, dotm, txt, md, htm, html, fb2, fodt, odt, ott | epub, rtf | doc, dot, gdoc, hml, hwp, hwpx, mht, mhtml, pages, stw, sxw, wps, wpt, xml |
| Workbooks | xlsx, xlsm, xltx, xltm, csv, tsv, fods, ods, ots | xls, xlsb | et, ett, gsheet, numbers, sxc, xlt |
| Presentations and OpenDocument graphics | pptx, pptm, ppsx, ppsm, potx, potm, fodp, odg, odp, otp | — | dps, dpt, gslides, key, pps, ppt, pot, sxi |
| Visio drawings, stencils and templates | vsdx, vsdm, vssm, vssx, vstm, vstx | — | — |
| Print and images | — | pdf, pdfa, png, jpg, jpeg, gif, bmp | djvu, oxps, xps, ofd |

Use `.pdfa` for archival PDF. Still images contain the first page only. A deck exported to GIF uses all slides. To keep arrows, lines and ellipses, export the drawing directly with `{"name":"Boards.vsdx","as":"Boards.pdf"}`. Use PPTX for slide timings and speaker notes. A slide export to TXT includes visible text only. New macro-capable files contain no VBA. CSV and TSV accept one plain sheet without links or layout and reject formula-like text.

## Live editing

Remember the pairing to connect supported open files automatically, including files opened later. The plugin generates labels for unnamed files. Ask the assistant to call `list_documents` for the file’s live ID. `read_selection` reads selected text or the current spreadsheet rectangle. `write_text` writes immediately using the destination formatting. For selected text, preserve the paragraph count. **Save live changes in ONLYOFFICE.** Use Undo there to reverse a live edit.

| Live spreadsheet tool | Example `target` alongside the live `id` |
| --- | --- |
| `read_range` | `{"sheet":"Take","address":"A2:C9"}` |
| `write_text` | `{"sheet":"Take","address":"A2"}` plus a separate `text` argument with tabs between cells and newlines between rows |
| `insert_columns` | `{"sheet":"Take","column":2,"count":2}` inserts two whole columns before B |
| `set_hyperlink` | `{"sheet":"Take","address":"B2","url":"https://famousaspect.com/","label":"Website"}` |

In any shared workbook, `read_range` can read up to 1,000 cells per call, including hidden cells and cells outside the selection. Read-only access still allows these reads. Live text writes accept up to 8,000 characters. If a write times out, check the destination before retrying.

## Storage, access and recovery

- **Trust the client before enabling the server.** Clients using the same profile and workspace can access its managed files without pairing or a per-edit prompt. Stopping live sharing leaves this access in place. The profile keeps a separate copy of the structured content and revision metadata.
- **Use a simple filename.** The default folder is `Documents/Clippendence Day` under your home directory. Set `CLIPPENDENCE_WORKSPACE` to choose another local folder. If you set only `CLIPPENDENCE_HOME`, files go in its `files` subfolder. The server refuses existing filenames on creation and export. It limits structured content and edit batches to 1 MiB each and files to 32 MiB.
- **Keep saved and live edits separate.** Use `edit_file` only on a closed file created through this server. If a revision is stale, read it again before editing. If another program changed the saved bytes, the server refuses to overwrite them. Continue in ONLYOFFICE or create a new file. `read_file` cannot see unsaved changes.
- **Bring in an existing file deliberately.** Set `CLIPPENDENCE_SOURCE` to one trusted absolute local path in the server environment. Restart the client. `open_source` opens that file. With `as`, it creates a separate copy in DOCX for documents or PDF, XLSX for spreadsheets, PPTX for slides or VSDX for drawings. Imported copies expose metadata only through `read_file`. Use `open_file` and the live tools where supported. Export Google shortcut files from their original service first.
- **Check local dependencies.** If discovery fails, set `CLIPPENDENCE_EDITOR` to the Desktop Editors executable, `CLIPPENDENCE_X2T` to the converter and `CLIPPENDENCE_ALL_FONTS` to its `AllFonts.js`. Use absolute paths and restart the MCP client.
