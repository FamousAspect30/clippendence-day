# Privacy and control

FamousAspect, LLC publishes Clippendence Day. The bridge runs on your computer. It has no analytics, advertising, account service or document upload service. Your chosen MCP client, model provider, cloud drive or editor may have its own storage and network policies. A local bridge alone does not guarantee local inference.

## What an assistant can access

- **Live editors.** Remembered pairings default to **Automatic**. Every supported open file connects, including files opened later and unnamed files with generated labels. Clients can see the label and editor type, read changing selections and apply edits directly. Use **Manual** to choose files individually, **Private** to disconnect all live files, or **Pause all sharing** before opening sensitive files.
- **Read access.** Clients can read any range in a shared workbook, including hidden cells, up to 1,000 cells per request. They can list field names and types in shared documents and PDFs. **Limit this open file to reading** blocks edits while preserving these reads.
- **Pairing.** Remembering this computer lets other trusted clients using the same local profile and discovery port connect, including future clients. The list shows the names those clients report. A name is not proof of identity. Use one-time pairing for a single client. Closing the sidebar does not stop sharing.
- **PDF answers.** Clients in the same profile and workspace can read answers in server-managed PDFs through `read_file` and `verify_file` with content. Live field lists omit answers, but a client can read highlighted answers via `read_selection`. Prior answers may remain in private snapshots and model provider history. Keep blank templates separate from completed forms.
- **Media.** Slide image data passes through local temporary files to the configured FFmpeg process. Temporary encoding directories are cleaned up on completion or a handled failure. The server stores the output and slide timing information. Share only files you intend the recipient to see.
- **Managed files.** The server can create, read, edit and export its own workspace files even with live sharing paused. Start a server with `CLIPPENDENCE_READ_ONLY=1` to block its editing, restore, export and launch tools. This setting still allows reads, pairing and revocation. A configured source or diagram is separate, explicit access.
- **Activity.** Each panel keeps its last 30 requests in memory until cleared or closed. Each server keeps the last 100 mutation attempts in memory until exit. The logs contain actions, times and outcomes. The panel also shows client names. Neither stores file names, cell values, text, links or keys in this log. A timeout means the outcome may be unknown. Check before retrying.

## What remains on disk

The editor profile holds sharing preferences, hashed filename exclusions and a non-exportable browser key where supported. The server stores device keys and active endpoint records, plus structured document data, revisions and recovery snapshots under the private state directory. These files contain readable data. Protect your OS account, backups and disk. They have no separate application-level encryption.

- Windows uses `%LOCALAPPDATA%\Clippendence Day\state`.
- macOS and Linux use `~/.clippendence-day`.
- An explicit `CLIPPENDENCE_HOME` replaces that directory. The usual output folder is `Documents/Clippendence Day`. A custom home defaults to its own `files` folder. An explicit `CLIPPENDENCE_WORKSPACE` takes precedence.

## Installation and updates

Upgrading a remembered **Manual** pairing from 0.4–0.11 to 0.12.0 enables **Automatic**. To keep file-by-file sharing, pause before upgrading, select **Manual** in the new sidebar and then resume. Private mode, pauses and exclusions are preserved. Review-only pairings from 0.2 and 0.3 remain Manual or Private.

Setup inspects known client profiles locally. Changes create private copies beside existing configuration files with a .clippendence-day.<id>.bak suffix. These can contain credentials. Review and remove obsolete backups after verification. Setup records client IDs, profile paths and versions in the user application directory. No document data is included in update checks. When you enable automatic updates or manually check a signed build, GitHub and its download services receive normal network metadata, including your IP address and the requested platform archive. Without an embedded release key, updates require a manual download.

Per-file read-only access lasts for that open editor instance. Reopening with automatic sharing can grant edit access again. A restriction on one server does not limit any other server.

## Revoke access and remove data

Pause all sharing, then use **Forget this computer** with a client running. If offline, finish with `forget_device` in a connected client. Remove the MCP configuration from each client and close them. Clear the editor's plugin data to remove remaining preferences. Save any wanted outputs before removing private state, especially with a custom home. Deleting the visible file alone leaves recovery data behind. Clearing managed state removes the editable model and recovery history for those files. Keep copies of important originals independently. Review any chat history or synced copies separately.
