## Why
A user with two Claude subscriptions (two `claude` CLI logins in separate `CLAUDE_CONFIG_DIR` folders) can use only the account the Pudly server was started with. Pudly allows a single Claude subscription connection per device, and that connection inherits the server's environment. Switching accounts means restarting the server with a different variable.

## What Changes
- A Claude Code connection with `authSource: claude-subscription` may carry an optional **profile directory**: an absolute path inside the user's home directory, such as `~/.claude-cuenta2`, that holds a separate Claude CLI login.
- Every Claude CLI process for that connection (run, verification, session status, model discovery) receives `CLAUDE_CONFIG_DIR=<profile directory>`. Without a profile directory, the connection keeps today's behavior and inherits the server's `CLAUDE_CONFIG_DIR`, if set.
- Uniqueness becomes one subscription connection per profile directory. The default (no directory) counts as one profile.
- Pudly never reads, copies or stores the credentials in that folder. It only passes the path to the CLI, which is the only one that reads it. Login stays with the user: `CLAUDE_CONFIG_DIR=<dir> claude` followed by `/login`.
- The connection form shows a "Claude profile folder (optional)" field when the auth source is the Claude subscription. The connection card shows the folder and, after verification, the account e-mail that `claude auth status` reports.

## Impact
Affects the connection metadata and validation, the connection service, the Claude runtime environment, the Claude adapter factory, the connections UI and the tests. Existing connection files stay valid.

## Superseded decision
`claude-session-catalog/design.md` exposed only the session status, never the e-mail. This change deliberately shows the account e-mail and plan reported by `claude auth status`, because with two subscriptions the user must be able to tell them apart. The data stays local in `provider-connections.json`. The organization, tokens and credential files are still never read or shown.
