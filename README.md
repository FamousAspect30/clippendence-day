# Clippendence Day

Created by **FamousAspect** · [Website](https://famousaspect.com/) · [X](https://x.com/famousaspect) · [LinkedIn](https://www.linkedin.com/in/famousaspect/)

Use one local MCP server to work with several open files in ONLYOFFICE Desktop Editors. Give each file a short name in the sidebar. Your assistant can then read a selection in one file and suggest text in another. You choose where to paste it.

**Installing on Windows?** Extract `Clippendence-Day-Windows.zip` into a permanent folder, then open `INSTALL.html` in your browser. The guide calculates the server path and includes copyable pairing and test requests.

## What the prototype supports

| Open file | What the assistant can read |
| --- | --- |
| Document | Selected text, up to 32,000 characters |
| Spreadsheet | Sheet name, A1 address and displayed values for a single rectangular selection up to 1,000 cells and 32,000 serialized characters, including hidden cells |
| Presentation | Text highlighted inside a slide text box |
| PDF | Selected text on a page with a selectable text layer |
| Document or PDF form | Names and types of up to 100 fields plus the total count, when you enable field sharing |
| Visio drawing, stencil or template | Saved page or master names and text labels from one file selected at startup |

The first four editor types share a review panel. Suggestions arrive as plain text. In an editable file, **Paste at current selection** uses the editor's native paste operation. Check the destination first, especially in a spreadsheet where pasting can overwrite cells or create formulas. In viewer mode, copy from the preview. Paste support depends on the editor's current mode and the selected object.

## Build from source

With Node.js 22 or newer, run the following from the project folder in PowerShell. On macOS and Linux use `npm` in place of `npm.cmd`.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run build
```

The build creates `dist/Clippendence-Day-Windows.zip` and its contents in `dist`. The portable MCP server, `clippendence-day.mjs`, includes its npm dependencies. The companion `Clippendence-Day.plugin` runs inside ONLYOFFICE. Open `INSTALL.html` alongside them for step-by-step setup. After changing the plugin, run the full build to refresh the ZIP.

## Connect on Windows

1. Keep the server file in a stable location. The examples below use the build folder.
2. In ONLYOFFICE Desktop Editors, open **Plugins → Plugin Manager → Install plugin manually** and select `dist/Clippendence-Day.plugin`. The package uses the plugin SDK that ships with Desktop Editors. [Installation guide](https://api.onlyoffice.com/docs/desktop-editors/usage-api/adding-plugins)
3. Add a local **stdio** server to your MCP client. Name it `clippendence-day`. Use `node` as the command and the absolute path to `clippendence-day.mjs` as a single argument, including any spaces. The client launches and stops the server. To get the path, run this in PowerShell from the project folder.

   ```powershell
   (Resolve-Path -LiteralPath .\dist\clippendence-day.mjs).Path
   ```

4. In the open file, choose **Plugins → Clippendence Day**, select some text or cells and click **Preview selection** to check local access. Ask your assistant to call `get_pairing_code`. Give the file a recognizable name, paste the code and select **Connect this file**. Each code expires after five minutes and works once. Repeat with a new code for each additional file.
5. Highlight a passage or select cells. Ask the assistant to call `list_documents`, then `read_selection` using the matching document ID. Use **Disconnect** to stop sharing.

## Try two files together

Pair a spreadsheet as *Budget* and a presentation as *Briefing*. Select a small table with headings in *Budget*. Ask your assistant:

> Read my selection in Budget. Use the figures to draft three short bullets and send them to Briefing using propose_text.

Review the result in *Briefing*. Click inside a slide text box and choose **Paste at current selection**. The assistant only receives a staging confirmation. It cannot tell whether you pasted the text. Save your work in ONLYOFFICE as usual.

For forms, enable **Share form field names and types** in that file and ask for `list_form_fields`. The field list excludes field values. Any text you select is independently accessible through `read_selection`.

## Read a saved diagram

ONLYOFFICE's Diagram Viewer is outside the [four plugin targets](https://api.onlyoffice.com/docs/plugins/configuration). To enable `read_diagram`, append two separate arguments after `clippendence-day.mjs` in the client configuration and restart the server.

```text
--diagram
C:\Examples\Workflow.vsdx
```

The server reads that local file each time the tool runs. Supported extensions are VSDX, VSDM, VSSX, VSSM, VSTX and VSTM. Extraction covers stored labels, up to 100 pages, 1,000 labels and 30,000 label characters. Layout, connectors, inherited labels and unsaved edits may be missing. The reader limits files to 32 MiB and relevant XML to 16 MiB.

## Access

The bridge binds to 127.0.0.1 on a temporary port. Use a pairing code from your own client. While connected, the client can request the **current** selection even as you move between selections. Its model provider may receive the tool results. Disconnect before selecting sensitive content. Closing a paired file ends its session when the sidebar unloads.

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
| `test/deadlines.test.mjs` | Code expiration, idle sockets, stalled requests and late replies using a virtual clock |
| `test/panel.test.mjs` | Packaged sidebar, all four editor types, form permissions, selection limits, review before pasting and a sheet-to-slide workflow |
| `test/diagram.test.mjs` | Optional diagram tool, six Visio formats, file changes, malformed input and size limits |

To isolate a failure, run a single file, for example `node --test test/server.test.mjs`. The sidebar tests simulate the ONLYOFFICE host API and controls. For a desktop integration check, use the two-file example above with sample files and confirm the suggestion reaches the correct slide and appears only after you choose Paste.

## License and attribution

Copyright © 2026 FamousAspect. Clippendence Day is licensed under the [MIT License](LICENSE). Keep the copyright and permission notices with copies or substantial portions of the software.

The bundled server includes the [third-party notices](THIRD_PARTY_NOTICES.txt) for its dependencies. The plugin loads the SDK provided by [ONLYOFFICE Desktop Editors](https://github.com/ONLYOFFICE/DesktopEditors).
