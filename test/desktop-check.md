# Desktop acceptance check

Run this check separately on each OS and CPU architecture you plan to support. Use Node.js 22 or newer and the repository's locked dependencies. From a fresh checkout, run the following in the project folder. In Windows PowerShell you can substitute `npm.cmd` for `npm`.

```sh
npm ci --ignore-scripts
npm run build
node examples/desktop-check.mjs
```

## Automated checks

The driver loads the packaged plugin manifest and starts the built server from `dist` over stdio. It checks the two version numbers, creates a DOCX and an XLSX, edits a cell with a revision check and verifies both files through MCP. With the ONLYOFFICE converter available, it also exports the DOCX to PDF, verifies the saved page count and renders a preview of the saved PDF.

The default command never opens an editor or issues a pairing code. Missing converters produce an explicit skip. To make PDF coverage mandatory on a machine with Desktop Editors installed, run this command.

```sh
node examples/desktop-check.mjs --require-converter
```

Each run gets a new temporary state directory, document folder and loopback discovery port. Existing MCP profiles and workspaces stay separate. The driver honors the host's `CLIPPENDENCE_EDITOR`, `CLIPPENDENCE_X2T` and `CLIPPENDENCE_ALL_FONTS` paths. Check these overrides if discovery fails. Launch Desktop Editors once in the test account to let it initialize fonts.

## Guided desktop check

**Use a disposable OS account with a fresh, unpaired ONLYOFFICE profile.** The plugin remembers one pairing in that desktop profile. A temporary server directory alone does not isolate the plugin. Stop if the sidebar shows existing sharing settings or a remembered device. Close unrelated files before starting.

Install ONLYOFFICE Desktop Editors and run the following in an interactive terminal in that account. This mode requires working desktop detection and PDF conversion.

```sh
node examples/desktop-check.mjs --live
```

The driver runs the automated checks first. Follow the terminal prompts and type each confirmation only after performing its step.

1. Confirm the fresh profile. The driver opens a generated workbook in ONLYOFFICE. In **Plugins → Plugin Manager → Install plugin manually**, choose the printed `dist/Clippendence-Day.plugin` path. Enable Clippendence Day under **Background plugins**. Reopen the sample if needed.
2. Open the paperclip sidebar. Use the workbook name printed by the driver, including the extension. Paste the one-time code within five minutes. Check **Remember this computer** and choose **Pair and share**. Keep sharing **Manual**. Enable **Share any range** only in this sample workbook.
3. Select A1. The driver checks the unique worksheet name, both sample values and the selected cell before sending its single live edit. B1 should change from **Pending** to **Confirmed** in bold while A1 stays selected. MCP checks both values and the selection. Confirm the font weight visually.
4. Keep the workbook open. In the new document, check the printed file label, click **Share this file** and highlight the full sample line. The driver checks the selection and verifies that both files are connected with one remembered device. A second code prompt is a failure.
5. Use **Manage devices → Forget this computer** in the test sidebar. The driver checks revocation and disconnection. Close both samples without saving. Remove the plugin from the disposable profile if desired. Type the final confirmation to remove the temporary files.

If a live check stops after launch, forget the test pairing in the disposable profile and close the samples before discarding the printed temporary folder. Keep codes and private profile files out of issue reports.

## Record the outcome

Record the OS, architecture, ONLYOFFICE version and installation format, Node.js version, commit, converter result, and live check result. Mark each skipped step as untested. The guided check covers Plugin Manager, sidebar activation and visual formatting. The hosted check installs a test copy through the plugin folder, automates its sidebar and checks cell values in two live workbooks. The PDF comes from the saved sample DOCX. Unsaved workbook edits are checked in the live editor.
