# What the app sends, and to whom

The app has no server and no telemetry. This folder lists every request it
makes to another origin: **one file per feature that sends something**. The
rules for all of them are in [AGENTS.md §9](../../AGENTS.md#9-security-and-privacy).

A PR that adds an outbound request adds a file here; a PR that changes what
is sent, where or when changes that feature's file. There is no list of the
files on this page, so that two PRs adding a request never conflict.

Each file says:

- **To:** the hosts.
- **When:** the action by the user that sends it.
- **Sends:** exactly what leaves the browser.
- **Why it is allowed:** the ADR.
