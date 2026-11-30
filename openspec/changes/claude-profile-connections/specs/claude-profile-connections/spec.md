## ADDED Requirements

### Requirement: Per-connection Claude profile directory
A Claude subscription connection MAY store `profileDirectory`, which SHALL be an absolute, normalized path inside the user's home directory and not a symbolic link outside it. Every Claude CLI invocation made for that connection SHALL receive `CLAUDE_CONFIG_DIR` set to that directory. Invocations for a connection without a profile directory SHALL keep the server's inherited value.

#### Scenario: Two subscriptions side by side
- **WHEN** the user has one subscription connection without a profile and another with `~/.claude-cuenta2`
- **THEN** a run on the second connection starts `claude` with `CLAUDE_CONFIG_DIR=/Users/<user>/.claude-cuenta2`, and a run on the first does not set it from the connection

#### Scenario: Invalid profile directory
- **WHEN** the user enters a relative path, a path outside the home directory, or a path containing `..`
- **THEN** the connection is rejected with a diagnostic and nothing is saved

#### Scenario: Duplicate profile
- **WHEN** the user creates a second subscription connection with the same profile directory as an existing one, or a second one without a directory
- **THEN** creation is rejected as a duplicate

### Requirement: Account visibility
After verification, the connection SHALL show the account e-mail and plan that `claude auth status` reports for its profile. It SHALL NOT read the credential files itself.

#### Scenario: Verified profile
- **WHEN** the user verifies the `~/.claude-cuenta2` connection
- **THEN** the card shows that profile's e-mail, which differs from the default profile's
