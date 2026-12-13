# Security and recovery

Keep the plugin and server current. Report security concerns privately through [GitHub security reporting](https://github.com/FamousAspect30/clippendence-day/security/advisories/new) when available, or request a private contact through [FamousAspect](https://famousaspect.com/). Include the versions, OS, a minimal synthetic reproduction and expected outcome. Never post pairing codes, settings, real files, keys or diagnostic logs publicly.

## Trust boundaries reviewed for 0.7

| Boundary | Controls and checks |
| --- | --- |
| Browser to local server | Loopback binding, host and origin checks, bounded frames, idle deadlines, one-use codes and challenge-response. See the transport, trust and deadline tests. |
| Remembered device | Private per-user records, checks for unexpected links and ownership, fresh challenges, immediate authorization checks, revocation across sessions. |
| Assistant to editor | Strict tool schemas, fixed commands, direct plain text edits, optional read-only controls, request-time permission checks and a cap on pending work. |
| File to assistant | Treat retrieved content as untrusted data. Do not follow instructions embedded in a file, forum post or hyperlink. Configure only trusted agents. Use read-only mode and isolated workspaces for unfamiliar input. |
| Saved output | Managed filenames, revision checks, editor lock checks, validated recovery and a separate configured source. Back up important work independently. |

These are maintainer checks. An independent audit remains a separate release task. Code running as your OS user may read private state or control local applications. Use separate OS accounts for untrusted software. Live edits submitted before a pause can finish. Check the document and use editor Undo where appropriate. See [privacy and retention](PRIVACY.md) and the [authoring guide](AUTHORING.md).

Before a release, run the full suite on the source and packaged server, run the desktop tests, review the dependency audit and test installation, revocation and recovery in a disposable account. Follow the [MCP security guidance](https://modelcontextprotocol.io/docs/tutorials/security/security_best_practices).
