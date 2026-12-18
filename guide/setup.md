# Desktop setup

Start from a trusted **Clippendence-Day-Setup** ZIP for Windows x64, macOS on Apple silicon or Linux x64. Compare its SHA-256 with the published checksum. Extract the entire ZIP. Setup contains its own Node runtime. Only the manual installation route in INSTALL.html needs a separate Node installation.

## First connection

1. Install ONLYOFFICE Desktop Editors. Open it once to initialize fonts. Save your work and exit the editor and assistant apps.
2. Open **Setup.cmd** on Windows or **Setup.command** on macOS. On Linux run **Setup.sh** from a terminal. If the archive utility dropped the executable bits, restore them with `chmod +x Setup.command runtime/node` on macOS or `chmod +x Setup.sh runtime/node` on Linux. Respect your organization's software policies. These builds have no platform signing or notarization.
3. Select the number of each trusted client. Detection looks for local profiles. Existing client entries created manually are preserved. To migrate, first back up the configuration and remove the old registration yourself. Remove a manually installed copy in ONLYOFFICE Plugin Manager before using setup.
4. Confirm installation. The wizard verifies the packaged server through MCP in a temporary workspace, including a workbook edit, readback and restore. Accept the optional practice file to try a live edit. No existing document is touched.
5. Restart your client. Enable **Plugins → Background plugins → Clippendence Day** once and open the paperclip sidebar. Close any sensitive files first. Ask your assistant for a pairing code, paste it into the sidebar and select **Pair and share**. Remembering the pairing automatically shares all supported open files and files opened later, including unnamed documents. Clear **Remember this computer** for one file and one client.
6. Ask the assistant to change B2 in the Practice sheet to Ready and read it back while A1 stays selected. Try Undo. Use **Check installation** in Setup for another diagnostic run. See the [access rules](../PRIVACY.md) for hidden cells, form fields and read-only access.

The wizard recognizes Codex, Claude Desktop, Claude Code, Cursor, VS Code's local profile and Copilot Global. These are configuration adapters. Compatibility with every vendor build has not been verified. Claude Desktop on Linux requires an existing configuration. A client might also require enabling the new server in its own UI.

## Commands for scripted use

From the extracted folder, use `runtime/node.exe setup.mjs` on Windows or `./runtime/node setup.mjs` elsewhere, followed by a command from this table.

| Command | Effect |
| --- | --- |
| `list` | Detect client profiles without writing. |
| `install --clients codex,cursor` | Install both components and register only the named additional clients. Available IDs are codex, cursor, claude-code, claude-desktop, vscode and copilot. |
| `install --custom "/absolute/path/mcp.json"` | Add a custom client with an mcpServers JSON configuration. |
| `install` | Install locally and print a copyable snippet if no clients are connected. |
| `doctor` | Check server, editor, fonts and recovery in a scratch profile. |
| `doctor --demo` | Also create and open a unique practice workbook. |
| `check` | Check for and install a newer authenticated version if the installed setup has a publisher key. |
| `rollback` | Reactivate the previously installed version and turn off automatic updates. |
| `uninstall` | Remove managed registrations, the installed plugin and known application files. Preserve documents, private state and configuration backups. |

Run setup from an extracted distribution outside the application folder. Use the same OS account each time. Install into a standard native editor profile. Linux uses the Desktop Editors 10 data folder. Snap and Flatpak profiles require separate testing.

## Codex tool approvals

Setup keeps the client's approval defaults unless you opt in. From the extracted installer, run `runtime/node.exe setup.mjs install --clients codex --approve-codex-tools` on Windows. Use `./runtime/node` on macOS or Linux. Restart Codex. This sets `default_tools_approval_mode = "approve"` for Clippendence Day only. This covers all its tools, including future tools, edits, managed file access and pairing actions. Only enable this for trusted clients and content. Organization policies may still require approval.

To restore the default, replace `--approve-codex-tools` with `--reset-codex-approvals`. Managed upgrades preserve the choice.

## Optional media encoder

For GIF, WebP, MP4 or WebM from slides, install a trusted [FFmpeg build](https://ffmpeg.org/download.html) with GIF, libwebp, libx264 and libvpx-vp9 encoders. The setup archives omit FFmpeg. Creating fillable PDF forms works without it.

Set `CLIPPENDENCE_FFMPEG` in the environment of the MCP server to the absolute path of the executable. Restart your client. A configured path takes priority, even when missing. By default, the server checks fixed locations and ignores the shell search path.

| System | Locations checked |
| --- | --- |
| Windows | `%ProgramFiles%\FFmpeg\bin\ffmpeg.exe`, `C:\ffmpeg\bin\ffmpeg.exe` |
| macOS and Linux | `/opt/homebrew/bin/ffmpeg`, `/usr/local/bin/ffmpeg`, `/usr/bin/ffmpeg` |

The optional encoder status in setup and `list_file_formats.media.encoderInstalled` confirms discovery only. Open ONLYOFFICE once to build the font cache. Ask for a two-slide deck with a one-second title and a two-second closing slide, export each format and run `verify_file`. Each export should last three seconds. See [timing and file limits](../AUTHORING.md#timed-media-exports).

## Updates and removal

Upgrading from 0.4–0.11 to 0.12.0 moves remembered Manual profiles to Automatic. To keep per-file control, pause sharing before upgrading and choose **Manual** before resuming. Pauses, exclusions and Private mode remain in effect.

On a release with a publisher public key, opt in through the wizard or `install --auto`. Each UTC day, the first launch of the installed MCP server can start a separate update check. The updater verifies the signature, target, version, length and digest before unpacking. Existing editors and clients keep running their current code. Restart both after updating. Use `install --manual` to disable checks. Unsigned builds require manual installation of a new trusted ZIP.

Setup stages a new private version and keeps the previous version for rollback. Conflicting client registrations, missing managed clients or unexpected plugin changes can stop an update. Review any warnings and restart the affected apps. If forced termination left a setup lock, verify that no installer is running before removing that lock under the user application folder. Setup cannot guarantee rollback after a power loss.

Before uninstalling, pause sharing and forget the device with a client running. Close the apps, run setup again and choose **Uninstall**. Files that were modified or locked can remain. Review the reported paths and the [retention instructions](../PRIVACY.md). You can keep using your documents without the plugin.

## Release maintainers

Run `npm ci --ignore-scripts`, `npm run build`, `npm test`, then `npm run package:setup -- --all` to build all three archives. The packager verifies the pinned Node archives and includes their licenses. For a signed release supply an Ed25519 public key as `CLIPPENDENCE_RELEASE_PUBLIC_KEY` at build time. Configure it as a GitHub variable, and put the corresponding private PEM only in the protected release environment secret `CLIPPENDENCE_RELEASE_PRIVATE_KEY`. Never commit the private key. Dispatch the draft release workflow on a matching version tag. Review the draft, checksums and each signed feed before publishing. No default signing key is shipped.
