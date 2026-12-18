# Working alongside an assistant

Use [desktop setup](setup.md) for the installer, diagnostics, update checks and removal. The sidebar connects desktop files to your local MCP clients. Web editing is outside this release.

## Pair once

With **Remember this computer** on, all supported open files connect automatically, including files you open later. Close sensitive files before pairing. With remembering off, only the file you pair connects to the client that issued the code.

Open the paperclip in ONLYOFFICE. Use **Preview selection** to see a local sample. Request a fresh pairing code in your assistant. Use **Limit this open file to reading** if you want analysis without live edits. The code works once for five minutes. Select **Pair and share**.

Ask your assistant to call `list_documents`. Unnamed files get generated labels. Each client assigns its own live document IDs. To choose individual files, select **Manual** in Settings.

**Check connection** checks the editor and local client discovery without sharing the selection. The version in the header belongs to the sidebar. If it differs from the server, update both components and restart. In the setup wizard, the separate **doctor** check tests saved edits, recovery, fonts and the converter.

## Try a real task

| File | Try asking the assistant |
| --- | --- |
| Spreadsheet | Read the selected figures. Put the total in Budget D12 without moving my selection. |
| Document | Shorten this highlighted paragraph to two sentences. Keep it in the same paragraph. |
| Presentation | Replace the highlighted heading with a one-line takeaway from my shared Budget sheet. |
| PDF | Summarize the selected text. A scanned page needs a text layer first. |
| Managed files | Create a three-page Visio storyboard, export it to slides and verify the saved PDF. |

An active client can read changing selections, any spreadsheet range including hidden cells (up to 1,000 cells per call), and field names and types in shared documents and PDFs. Read-only access still allows these reads. Editable spreadsheets support writes outside the selection. Live edits apply directly in the existing style. Use editor Undo for live work, or [restore a snapshot](../AUTHORING.md) for a closed managed file.

## Stay in control

The client names are self-reported. **Recent activity** shows actions and outcomes without storing cell values or text. If the outcome is unconfirmed, inspect the destination before asking for another edit. **Stop sharing** ends access to one live file. **Pause all sharing** covers the open editors. Managed-file access is separate. See [privacy and retention](../PRIVACY.md).

## Accessibility and language

Use Tab and Shift+Tab to move between controls. Space toggles checkboxes and Enter opens expandable sections. The sidebar follows the host theme and the editor language, with English fallback. Spanish, French, German, Portuguese, Japanese and Simplified Chinese are included offline. The setup wizard and developer guides are in English. Preview text, filenames and client identities keep their original spelling.

## Report a problem

Include the editor, installed versions, operating system, client, action and expected result. Use sample data. Skip pairing codes, private logs and real document contents. Follow [security reporting](../SECURITY.md) for sensitive issues.
