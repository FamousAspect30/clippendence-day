# Clippendence Day

[![Desktop compatibility](https://github.com/FamousAspect30/clippendence-day/actions/workflows/compatibility.yml/badge.svg)](https://github.com/FamousAspect30/clippendence-day/actions/workflows/compatibility.yml)
[![Windows x64](https://img.shields.io/badge/Windows-x64-1668c2)](#desktop-packages)
[![macOS Apple silicon](https://img.shields.io/badge/macOS-Apple%20silicon-222222)](#desktop-packages)
[![Linux x64](https://img.shields.io/badge/Linux-x64-795600)](#desktop-packages)

Published by **FamousAspect, LLC** · [Website](https://famousaspect.com/) · [X](https://x.com/famousaspect) · [LinkedIn](https://www.linkedin.com/in/famousaspect/)

Clippendence Day 0.10.0 connects ONLYOFFICE Desktop Editors to local assistants that support MCP over stdio. Pair once, then choose which files to share. An assistant can read selected cells in a spreadsheet and write a summary straight into a slide, using the text box’s existing formatting.

**Sharing an editable file allows direct edits without a per-edit prompt in ONLYOFFICE.** A remembered pairing connects every copy of this server under the same user account, state folder and discovery port, including clients started later. Enable the server only in clients you trust. File sharing defaults to **Manual**.

## Fillable PDFs and timed slide exports

Ask your assistant to create a feedback PDF with a dropdown, a decision, a checkbox and space for comments. Or turn a timed slide deck into a looping GIF, animated WebP, H.264 MP4 or VP9 WebM. The [examples and limits](AUTHORING.md#fillable-pdfs) cover field editing, slide timing and saved-file verification.

PDF forms use standard interactive controls. Clients with access to this managed workspace can read saved answers even with live sharing paused. Media exports are silent slideshows and require a separate [local FFmpeg installation](guide/setup.md#optional-media-encoder) and the ONLYOFFICE converter.

## Sidebar and help

[Start with one file](guide/sidebar.md) · [Setup and diagnostics](guide/setup.md) · [Contributing](CONTRIBUTING.md) · [0.10 performance review](guide/performance-0.10.md)

The desktop sidebar follows the editor theme and supports English, Spanish, French, German, Portuguese, Japanese and Simplified Chinese. Expand **Recent activity** to review requests and use **Check connection** to troubleshoot pairing. This build targets Desktop Editors 10 and newer. Web editors are outside this release.

## Privacy and recovery

Use **Limit this open file to reading** for a live editor, or set `CLIPPENDENCE_READ_ONLY=1` for a client that should only inspect files. See **Recent activity** in the sidebar or call `get_activity` for this server. Use ONLYOFFICE Undo for live changes. For closed managed files use `list_file_history` and `restore_file` with the current revision and a selected snapshot. [Privacy and retention](PRIVACY.md) · [Security](SECURITY.md) · [Changes](CHANGELOG.md)

## Setup with an included runtime

Use the **Clippendence-Day-Setup** ZIP for your platform. Extract the archive and launch Setup. The wizard can install both components, configure selected clients, verify an edit and restore, and open a practice workbook. See [installation, diagnostics and rollback](guide/setup.md). The smaller packages below are for manual setup.

## Desktop packages

Install Node.js 22 or newer and [ONLYOFFICE Desktop Editors](https://www.onlyoffice.com/desktop). Choose your ZIP from the **Artifacts** section of a [successful compatibility run](https://github.com/FamousAspect30/clippendence-day/actions/workflows/compatibility.yml) while signed in to GitHub, or [build locally](#build-from-source). CI packages expire after 30 days. Extract the ZIP into a permanent folder, then open its **INSTALL.html** for setup steps and a copyable configuration with the local path.

| System | Archive | Native application tested by CI |
| --- | --- | --- |
| Windows x64 | `Clippendence-Day-Windows.zip` | Windows desktop ZIP |
| macOS on Apple silicon | `Clippendence-Day-macOS.zip` | ARM disk image in Applications |
| Ubuntu x64 | `Clippendence-Day-Linux.zip` | Native DEB package |

The same server and plugin are inside each ZIP. Each guide uses its platform’s paths and shell commands. The badges identify CI targets. See the workflow for the result of each job. Other CPU architectures, Linux distributions and sandboxed packages have separate validation needs.

## Create a file without opening an editor

Ask your MCP assistant to create a workbook, write the script in a document, turn Visio pages into timed slides and export the deck as a PDF. The server saves its own files immediately in **Documents/Clippendence Day**. Use `list_file_formats` for supported extensions, local converter availability and input-only formats. See [file authoring and live editing](AUTHORING.md) for the full tool list, examples and limits.

Every configured client with this profile and workspace can read and edit these managed outputs, even when live sharing is off. Pairing controls access to open editors separately. The server keeps private structured content and revisions. Closed-file updates stop if another application changed the file.

## What you can share

| Open file | What the assistant can read |
| --- | --- |
| Document | Selected text, up to 32,000 characters |
| Spreadsheet | Sheet name, A1 address and displayed values for a single rectangular selection up to 1,000 cells and 32,000 serialized characters, including hidden cells |
| Presentation | Text highlighted inside a slide text box |
| PDF | Selected text on a page with a selectable text layer |
| Document or PDF form | Names and types of up to 100 fields plus the total count, when you enable field sharing |
| Visio drawing, stencil or template | Saved page or master names and text labels from one file selected at startup |

## Write directly in a shared file

Use `list_documents` to get the file’s ID for this client. Call `write_text` with `id` and `text` (1–8,000 characters). The tool accepts plain content only. New text inherits the destination’s formatting. Viewer mode and the optional startup diagram reader are read-only. Use the saved-file tools to author new Visio files.

- **Documents and slides.** Highlight text to replace it. Keep the same paragraph count so ONLYOFFICE can preserve each paragraph’s style. For an insertion, place the cursor where the text should go.
- **Editable PDFs.** Place the cursor in an editable text destination that supports plain text insertion. A selectable text layer alone allows reading.
- **Spreadsheets.** Send a rectangle of up to 1,000 values separated by tabs for columns and newlines for rows. Each cell keeps its own formatting. Send plain numbers to formatted cells, such as `1250` for a currency amount. The plugin rejects values beginning with `=`.

By default, edits use the selection or cursor at the time the request runs. A spreadsheet block starts at the top left of the selection and can overwrite existing values. To keep working elsewhere while the assistant writes, specify a sheet and an A1 address in the optional `target` object. A single cell anchors the block. An explicit range must match its row and column counts exactly.

For example, this call fills four cells in *Budget*. Replace the sample ID with the one returned by `list_documents`.

```json
{
  "id": "document-id",
  "text": "Design\tReady\nTesting\tIn progress",
  "target": { "sheet": "Budget", "address": "A2:B3" }
}
```

The sidebar reports the edit and the tool returns `applied: true` on success. If the connection drops or the request times out, check the destination before retrying. Use **Undo** in ONLYOFFICE to reverse an edit and save the file as usual.

For live workbooks, `insert_columns` inserts whole columns and `set_hyperlink` sets a native web link. Reading beyond the selection via `read_range` requires enabling range sharing for that workbook, including hidden cells. This resets on disconnect.

## Build from source

With Node.js 22 or newer, run the following from the project folder in PowerShell. On macOS and Linux use `npm` in place of `npm.cmd`.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run build
```

One build generates all three ZIPs in `dist/`. The folder also contains the standalone `clippendence-day.mjs` with bundled npm dependencies, `Clippendence-Day.plugin`, `INSTALL.html` (Windows), `INSTALL-macOS.html` and `INSTALL-Linux.html`. Run the full build after changing the plugin or guides.

## Connect on Windows, macOS or Linux

1. Keep the server file in a stable location. The examples below use the build folder. For an existing installation, see [Update or remove](#update-or-remove).
2. In ONLYOFFICE Desktop Editors, open **Plugins → Plugin Manager → Install plugin manually** and select `dist/Clippendence-Day.plugin`. Enable **Plugins → Background plugins → Clippendence Day** once. Open the paperclip on the right side of the editor to see the sidebar. [ONLYOFFICE installation](https://api.onlyoffice.com/docs/desktop-editors/usage-api/adding-plugins) · [Background plugins](https://api.onlyoffice.com/docs/plugins/configuration/types)
3. Add a local **stdio** server to your MCP client. Name it `clippendence-day`. Use `node` as the command and the absolute path to `clippendence-day.mjs` as a single argument, including any spaces. The client launches and stops the server. From the project folder, use the command for your platform. In Windows PowerShell, run the following.

   ```powershell
   (Resolve-Path -LiteralPath .\dist\clippendence-day.mjs).Path
   ```

   In macOS Terminal or a Linux shell, run the following.

   ```sh
   command -v node
   printf '%s\n' "$PWD/dist/clippendence-day.mjs"
   ```

   A desktop client may use a different PATH from your terminal. If needed, use the absolute Node path as the command and the second path as its argument.

4. Save the settings and restart the client. Repeat the server setup in each local app, agent or harness that should have access.

If your client accepts an `mcpServers` JSON object, add the entry below to its existing configuration. Use the full path on your machine. On Windows, double each backslash in JSON. On macOS and Linux, use forward slashes and expand the home directory in full. Other clients use different configuration formats. See the [MCP local server guide](https://modelcontextprotocol.io/docs/develop/connect-local-servers).

```json
{
  "mcpServers": {
    "clippendence-day": {
      "command": "node",
      "args": ["C:\\Tools\\Clippendence Day\\clippendence-day.mjs"]
    }
  }
}
```

### Check your installation

Ask the assistant to call `list_file_formats`. Check `editorInstalled` for launching files, `converterInstalled` for PDF and image exports, and `fontsLocated` for rendered text. These flags report file discovery. Run a real export to verify the installation. Open Desktop Editors once to initialize its font cache.

The server checks system and user application folders on Windows and macOS. Linux discovery includes the standard desktop launcher, the installation under `/opt/onlyoffice/desktopeditors` and exported Snap and Flatpak launchers. A sandboxed app may limit file access or leave the converter unavailable to the host. A native DEB or RPM is recommended for conversion. On Linux, launch the MCP client from your graphical session. If the client filters its environment, forward your session’s existing display variables (such as `DISPLAY` and `XAUTHORITY` for X11, or `WAYLAND_DISPLAY` and `XDG_RUNTIME_DIR` for Wayland) for `open_file`.

If needed, set absolute paths in your MCP client’s server environment. Set `CLIPPENDENCE_EDITOR` to the Desktop Editors executable, `CLIPPENDENCE_X2T` to the converter executable, and `CLIPPENDENCE_ALL_FONTS` to its `AllFonts.js` file. Each override takes precedence over discovery. Remove invalid overrides before retrying and restart the server.

## Pair once and share another file

1. In a sample file, select text or cells. Open the paperclip sidebar and click **Preview selection** to check the selection locally.
2. Ask any configured assistant to call `get_pairing_code`. Use the code within five minutes. It works once.
3. Check the suggested filename in the sidebar. You can edit the label or supply one if the editor has no name available. Leave **Remember this computer** checked, paste the code and choose **Pair and share**.
4. Open a second file, click the paperclip and choose **Share this file**. After a few seconds, ask any configured assistant to call `list_documents`. Both files should appear with separate IDs, even if their labels match. Each client has its own IDs. Ask it to call `read_selection` using the ID from its own list.

**Remember this computer** requires local storage and Web Crypto in the editor. If either is unavailable, or you leave the box unchecked, only the client that issued the code can access that file. Use a new code for each file. The one-time connection ends when that file or its server closes.

## Control sharing

The sharing mode applies across the ONLYOFFICE profile. A remembered pairing lets the plugin reconnect after a restart. Choose which files the assistant can access separately.

| Mode | What happens |
| --- | --- |
| **Manual** (default) | Click **Share this file** in each additional file you want to share. |
| **Automatic** (opt-in) | Share supported files already open and those you open later, provided the editor supplies a filename. Give unnamed files a label and share them manually. |
| **Private** | Keep sharing off across files until you change modes. |

Use **Stop sharing** for one open file. **Exclude this file** matches by editor type and filename, so two files with the same name in different folders can both be excluded. Check the exclusion after renaming a file. Use **Pause all sharing** before working with sensitive content and **Resume sharing** when ready.

### Clients and devices

Start or restart a configured client while a file is shared. The plugin discovers it automatically within a few seconds. Click **Refresh** to check immediately. If a file is missing, check the sharing mode, pause state and exclusions, then ask that client to call `list_documents` again. The optional `get_session_info` tool identifies a server process for diagnostics only.

Open **Manage devices** to review pairings. Choose **Forget this computer** to revoke this pairing, or select another profile and choose **Revoke selected device**. If the server is offline, forgetting removes the local key only. Use `list_paired_devices` and `forget_device` in the MCP client to finish revocation. Connecting a forgotten device again requires a new code.

## Try two files together

Share a spreadsheet as *Budget* and a presentation as *Briefing*. Select a small table with headings in *Budget*. In *Briefing*, highlight placeholder text inside a slide text box. Ask your assistant to try the following.

> Read my selection in Budget. Summarize the figures in one sentence and use write_text to replace the selected text in Briefing.

The summary should appear directly in *Briefing* with the text box’s existing style.

For forms, enable **Share form field names and types** in that file and ask for `list_form_fields`. The field list excludes field values. Any text you select is independently accessible through `read_selection`.

## Read a saved diagram

ONLYOFFICE's Diagram Viewer is outside the [four plugin targets](https://api.onlyoffice.com/docs/plugins/configuration). To enable `read_diagram`, append two separate arguments after `clippendence-day.mjs` in the client configuration and restart the server.

```text
--diagram
C:\Examples\Workflow.vsdx
```

The server reads that local file each time the tool runs. Supported extensions are VSDX, VSDM, VSSX, VSSM, VSTX and VSTM. Extraction covers stored labels, up to 100 pages, 1,000 labels and 30,000 label characters. Layout, connectors, inherited labels and unsaved edits may be missing. The reader limits files to 32 MiB and relevant XML to 16 MiB.

## Access

While a file is shared, every connected client can see its label and editor type. Each can request the **current** selection as you move around the file, including hidden cells inside a selected range. Clients can edit shared files, including spreadsheet cells outside the selection when they specify a target. Your model provider may receive tool results. Collapsing the sidebar leaves the background plugin running. Stop sharing or pause before working with sensitive content.

The bridge uses the loopback interface (`127.0.0.1`). Each MCP server process has its own port. Discovery uses port `43218` by default. If that port conflicts with another service, configure `CLIPPENDENCE_DISCOVERY_PORT` consistently across the clients you want to connect. Restart their servers and pair again so the plugin learns the new port.

Keep the pairing keys private. The plugin stores remembered settings in your local ONLYOFFICE profile. The server stores per-user state under `%LOCALAPPDATA%\Clippendence Day\state` on Windows or `~/.clippendence-day` on other platforms. To keep a second group of clients separate, give that group both a different private directory in `CLIPPENDENCE_HOME` and a different `CLIPPENDENCE_DISCOVERY_PORT`. Each ONLYOFFICE profile remembers one pairing at a time. These settings organize connections within an account. Use separate OS accounts for untrusted software.

## Update or remove

Save your work and stop sharing. To upgrade, stop the server in each client, replace the server file, remove the old plugin in **Plugin Manager → Installed**, then install and enable the new plugin. Restart ONLYOFFICE and your MCP clients to load both halves of the update. Keep their existing settings if the path stays the same. Update older prompts and integrations to use `write_text`. The old `propose_text` tool has been removed.

Pairings from 0.2 and 0.3 retain their keys, pause state and exclusions. **Automatic** returns to **Manual** on upgrade because sharing now permits direct edits. Turn automatic sharing back on only if you want clients to edit all eligible files. **Private** stays private. Version 0.1 requires a new code.

To uninstall, first choose **Forget this computer** while the server is available. Remove the plugin in **Plugin Manager → Installed**, then remove the server registration in each client. After the servers stop, remove the extracted files and any Clippendence Day state you no longer need.

## Run the automated tests

From the project folder, run `npm.cmd test` in Windows PowerShell or `npm test` on macOS and Linux. On a fresh checkout, install dependencies first with `npm ci --ignore-scripts`. A failed check returns a nonzero exit code.

The suite rebuilds `dist/Clippendence-Day.plugin` and launches temporary copies of the real MCP server over stdio. The tests use loopback WebSockets and synthetic documents. They run without installing the plugin, connecting an AI account or opening your files.

The default entry point for tests is `server.mjs` in the project root. To test a specific build, set `CLIPPENDENCE_TEST_SERVER` to its absolute path for the test run.

```powershell
$env:CLIPPENDENCE_TEST_SERVER = (Resolve-Path -LiteralPath .\dist\clippendence-day.mjs).Path
try { npm.cmd test } finally { Remove-Item Env:CLIPPENDENCE_TEST_SERVER }
```

| Test file | Checks |
|---|---|
| `test/server.test.mjs` | Tool discovery, validation, pairing, concurrent requests, document isolation, error handling, disconnects and reconnects |
| `test/trust.test.mjs` | Remembered pairings, restarts, concurrent sessions, discovery, proof verification, replay rejection and device revocation |
| `test/deadlines.test.mjs` | Code expiration, idle sockets, stalled requests and late replies using a virtual clock |
| `test/panel.test.mjs` | Packaged sidebar, automatic connections across clients, all four editors, form permissions, selection limits, direct edits and a sheet-to-slide workflow |
| `test/editor.test.mjs` | Mixed cell formats, block sizes, smart text replacement, slide titles and interrupted edits |
| `test/diagram.test.mjs` | Optional diagram tool, six Visio formats, file changes, malformed input and size limits |

To isolate a failure, run a single file, for example `node --test test/server.test.mjs`. The sidebar tests simulate the ONLYOFFICE host API and controls. For a desktop integration check, use the two-file example above with sample files. Confirm that the text changes immediately, keeps the slide’s formatting and can be undone.

### Desktop checks

After building, run `npm run test:desktop -- --require-converter` to check file creation, a revision-checked edit, PDF export and preview in a private workspace. For the complete Plugin Manager walkthrough, use `npm run test:desktop -- --live` in a disposable desktop account. Read the [desktop test instructions](test/desktop-check.md) first. A fresh account keeps your everyday pairing intact.

The [compatibility workflow](.github/workflows/compatibility.yml) runs the source tests with Node 22 and the packaged server with Node 24. It checks the SHA-256 digest of each [ONLYOFFICE 10.0.0 download](https://github.com/ONLYOFFICE/DesktopEditors/releases/tag/v10.0.0) before installation. An isolated test copy of the plugin starts automatically and a test driver operates the sidebar in two real spreadsheets. It checks pairing, edits, readback, selection and revocation. The distributed plugin keeps its normal background activation. CI uses the plugin folder installation method. The interactive test covers the manual installer and visual formatting check.

### End-to-end production test

See [the acceptance plan](test/production-plan.md). After building, run `npm run test:production` with a local ONLYOFFICE converter and font cache. This exercises the real stdio server from a fresh profile. The driver uses MCP for all document operations. Its own disposable fixture folders are printed for review. The test never opens a desktop window. The ordinary unit suite skips local rendering checks when no converter is available.

After building, run `npm run profile` to measure one complete production run. The profiler records tool counts, elapsed wall time, accumulated per-tool time and the UTF-8 JSON sizes of SDK calls and results. It omits protocol framing and document contents from the log. One temporary profile contains both this run and its nested format sweep. Each profile starts empty. On systems with at least eight available logical CPUs, the isolated campaign and format checks can run concurrently. See [the test protocol](test/production-plan.md) for interpretation and cleanup.

### Paired creative benchmark

[The Work Is Ours](examples/the-work-is-ours/) includes a one-minute film, the eight production documents created through MCP, and the scripts for replaying 20 paired trials. Start with the [storyboard PDF](examples/the-work-is-ours/final/06%20Screening%20copy.pdf) or [download the film](examples/the-work-is-ours/final/The%20Work%20Is%20Ours.mp4).

After building, run `node examples/invasion-profile.mjs 1 20` to exercise 20 evolving cuts of a 48-second spot. A fixed control and a progressively optimized driver build each cut in separate new profiles. Each pair must agree on all 34 rendered images and the saved timings. The log in `dist/invasion-log.ndjson` contains local paths and measurements. Recycle the printed trial profiles after reviewing them. See the [production test](test/production-plan.md) for coverage.

## License and attribution

Copyright © 2026 FamousAspect. Clippendence Day is licensed under the [MIT License](LICENSE). Keep the copyright and permission notices with copies or substantial portions of the software.

The bundled server includes the [third-party notices](THIRD_PARTY_NOTICES.txt) for its dependencies. The plugin loads the SDK provided by [ONLYOFFICE Desktop Editors](https://github.com/ONLYOFFICE/DesktopEditors).
