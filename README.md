# Clippendence Day

Created by **FamousAspect** · [Website](https://famousaspect.com/) · [X](https://x.com/famousaspect) · [LinkedIn](https://www.linkedin.com/in/famousaspect/)

With Clippendence Day 0.2.0, pair ONLYOFFICE Desktop Editors with a local MCP client once and share each additional file with one click. Ask your assistant to read selected cells in a spreadsheet and send a draft to a presentation. You review each suggestion and choose where to paste it.

**Installing on Windows?** Extract `Clippendence-Day-Windows.zip` into a permanent folder, then open `INSTALL.html` in your browser. The guide calculates the server path and includes copyable pairing and test requests.

## What you can share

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

1. Keep the server file in a stable location. The examples below use the build folder. If upgrading from 0.1, save your work, remove the old plugin in Plugin Manager, replace the server file and restart your MCP client. Leave its configuration in place if the server path stays the same.
2. In ONLYOFFICE Desktop Editors, open **Plugins → Plugin Manager → Install plugin manually** and select `dist/Clippendence-Day.plugin`. Enable **Plugins → Background plugins → Clippendence Day** once. Open the paperclip on the right side of the editor to see the sidebar. [ONLYOFFICE installation](https://api.onlyoffice.com/docs/desktop-editors/usage-api/adding-plugins) · [Background plugins](https://api.onlyoffice.com/docs/plugins/configuration/types)
3. Add a local **stdio** server to your MCP client. Name it `clippendence-day`. Use `node` as the command and the absolute path to `clippendence-day.mjs` as a single argument, including any spaces. The client launches and stops the server. To get the path, run this in PowerShell from the project folder.

   ```powershell
   (Resolve-Path -LiteralPath .\dist\clippendence-day.mjs).Path
   ```

## Pair once and share another file

1. In a sample file, select text or cells. Open the paperclip sidebar and click **Preview selection** to check the selection locally.
2. Ask the assistant in your intended local session to call `get_pairing_code`. Use the code within five minutes. It works once.
3. Check the suggested filename in the sidebar. You can edit the label or supply one if the editor has no name available. Leave **Remember this computer** checked, paste the code and choose **Pair and share**.
4. Open a second file, click the paperclip and choose **Share this file**. Ask the same assistant to call `list_documents`. Both files should appear with separate IDs, even if their labels match. Ask it to call `read_selection` using the ID of the file you want.

**Remember this computer** requires local storage and Web Crypto in the editor. If either is unavailable, or you leave the box unchecked, use a new single-use code for each file. The one-time connection ends when that file or its server closes.

## Control sharing

The sharing mode applies across the ONLYOFFICE profile. A remembered pairing lets the plugin reconnect after a restart. Choose which files the assistant can access separately.

| Mode | What happens |
| --- | --- |
| **Manual** (default) | Click **Share this file** in each additional file you want to share. |
| **Automatic** (opt-in) | Share supported files already open and those you open later, provided the editor supplies a filename. Give unnamed files a label and share them manually. |
| **Private** | Keep sharing off across files until you change modes. |

Use **Stop sharing** for one open file. **Exclude this file** matches by editor type and filename, so two files with the same name in different folders can both be excluded. Check the exclusion after renaming a file. Use **Pause all sharing** before working with sensitive content and **Resume sharing** when ready.

### Sessions and devices

One local session at a time receives the files shared from a profile. Ask the intended assistant to call `get_session_info` and match its **name** in the session picker. After a complete restart, a single new session can reconnect automatically. If several sessions are available or an unselected session stays open when the selected one closes, choose the destination explicitly. Pause sharing before switching clients if you want to check the destination first.

Open **Manage devices** to review pairings. Choose **Forget this computer** to revoke this pairing, or select another profile and choose **Revoke selected device**. If the server is offline, forgetting removes the local key only. Use `list_paired_devices` and `forget_device` in the MCP client to finish revocation. Connecting a forgotten device again requires a new code.

## Try two files together

Share a spreadsheet as *Budget* and a presentation as *Briefing*. Select a small table with headings in *Budget*. Ask your assistant to try the following.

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

While a file is shared, the selected session can see its label and editor type. The assistant can request the **current** selection as you move around the file, including hidden cells inside a selected range. Content is read on request. Your model provider may receive tool results. Collapsing the sidebar leaves the background plugin running. Stop sharing or pause before selecting sensitive content.

The bridge uses the loopback interface (`127.0.0.1`). Each MCP session has its own port. Local session discovery uses port `43218` by default. If the port conflicts with another service, configure `CLIPPENDENCE_DISCOVERY_PORT` consistently across your MCP servers and restart them before pairing. If you change this port, pair again so the plugin learns the new port.

Keep the pairing keys private. The plugin stores remembered settings in your local ONLYOFFICE profile. The server stores per-user state under `%LOCALAPPDATA%\Clippendence Day\state` on Windows or `~/.clippendence-day` on other platforms. To use a different state folder, set `CLIPPENDENCE_HOME` to a private directory for the current user. Only sessions using the same state directory can share pairings.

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
| `test/panel.test.mjs` | Packaged sidebar, all four editor types, form permissions, selection limits, review before pasting and a sheet-to-slide workflow |
| `test/diagram.test.mjs` | Optional diagram tool, six Visio formats, file changes, malformed input and size limits |

To isolate a failure, run a single file, for example `node --test test/server.test.mjs`. The sidebar tests simulate the ONLYOFFICE host API and controls. For a desktop integration check, use the two-file example above with sample files and confirm the suggestion reaches the correct slide and appears only after you choose Paste.

## License and attribution

Copyright © 2026 FamousAspect. Clippendence Day is licensed under the [MIT License](LICENSE). Keep the copyright and permission notices with copies or substantial portions of the software.

The bundled server includes the [third-party notices](THIRD_PARTY_NOTICES.txt) for its dependencies. The plugin loads the SDK provided by [ONLYOFFICE Desktop Editors](https://github.com/ONLYOFFICE/DesktopEditors).
