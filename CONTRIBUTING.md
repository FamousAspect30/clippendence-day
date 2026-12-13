# Contributing

Build with Node 22 or later and `npm ci --ignore-scripts`. Run `npm run build`, `npm test` and `node guide/icons.mjs --check` from the project root. For packaged-server coverage, point `CLIPPENDENCE_TEST_SERVER` at the absolute path to `dist/clippendence-day.mjs`.

- Run `npm run test:sidebar` with Chrome installed or set `CHROME_PATH` to a compatible Chromium executable. The test launches an isolated headless browser, a synthetic editor and a real MCP server. It checks labels, keyboard focus, light and dark themes, language switching, narrow layouts and automated WCAG A/AA rules. It cannot replace manual assistive-technology testing.
- After a build, run `npm run package:setup` and `node examples/setup-check.mjs` for an isolated install and recovery cycle. See the [native checks](test/desktop-check.md) for an interactive desktop pass.
- Test changes to live writes against files with existing formatting. Preserve direct editing, per-file sharing, explicit read scopes, local-only transport and revocation.
- Add the English source and all six translations for any new sidebar message. Keep named parameters unchanged. Review both a narrow layout and high-DPI icons before opening a pull request.
- Use the [production test plan](test/production-plan.md) for performance work. Compare the same inputs and output hashes. Keep private paths, profiles, configuration backups and raw logs out of commits.

## Code map

| Responsibility | Starting points |
| --- | --- |
| MCP registration, read-only policy and activity | `server.mjs` |
| Connection lifecycle, pairing and editor requests | `live/bridge.mjs`, `live/tools.mjs`, `trust.mjs` |
| Saved files and transaction recovery | `authoring/files.mjs`, `authoring/recovery.mjs` |
| Thumbnails, native conversion and package verification | `authoring/preview.mjs`, `authoring/converter.mjs`, `authoring/verify.mjs` |
| Fillable PDF layout and widget checks | `authoring/form.mjs`, `authoring/form-layout.mjs`, `authoring/form-verify.mjs` |
| Shared slide rendering, media encoding and verification | `authoring/render-pages.mjs`, `authoring/media.mjs`, `authoring/encoder.mjs`, `authoring/media-verify.mjs` |
| Desktop sidebar, discovery and native edit commands | `plugin/panel.js`, `plugin/link.js`, `plugin/editor.js` |
| Desktop setup, registration and updates | `setup/install.mjs`, `setup/clients.mjs`, `setup/update.mjs` |

Keep revision and permission checks in the request path. Finish all in-flight writes before releasing a file lock or deleting temporary files. Use [the 0.10 benchmark](guide/performance-0.10.md) or the [previous baseline](guide/performance-0.9.md) to distinguish workflow changes from server changes.

## Review

Describe the change and its tests in the pull request. Include known limitations and sanitized screenshots for visible changes. Use [private reporting](SECURITY.md) for security issues.
