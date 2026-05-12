# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - unreleased

### Added
- Green/grey status dots next to every peer and exit-node row, drawn
  by `St.Widget` and styled in `stylesheet.css` (`tailscale-dot-online`,
  `-offline`).
- `lib/util.js` containing pure helpers, separately unit-tested with
  Node's built-in test runner.
- `Makefile` with `install`, `link`, `uninstall`, `pack`, `lint`,
  `test`, `schema`, `schema-check`, `ci`, `enable`, `prefs`, `log`.
- GitHub Actions: CI (lint + tests + schema validation) and release
  (builds a packable zip on tag push).
- Detection of missing `tailscale` CLI with an in-menu link.
- Distinct handling of `BackendState` values: `NeedsLogin`, `Stopped`,
  `Starting`, `Running`, `NoState`. Auth URL surfaced when login is
  required.
- pkexec cancellation now reports as "Authentication cancelled".
- All errors are logged via `console.error('[tailscale]', ...)` for
  `journalctl` debugging.

### Changed
- UUID renamed from `tailscale@noble.local` to
  `tailscale@Joshwaamein.github.io`.
- `osLabel()` now returns plain text labels (`Linux`, `iOS`, `macOS`,
  `Windows`, `Android`) instead of emoji.
- Peer/exit-node row formatting: name + OS + tags, no emoji decorations.
- `install.sh` defaults to a copy install. `--link` is dev-only and now
  prints a loud warning about the source-tree deletion risk.
- `--uninstall` only removes the symlink (not its target) when the
  destination is a symlink.

### Fixed
- **Toggle only worked once.** `setToggleState()` was re-firing the
  user `toggled` signal on every poll, so subsequent flicks raced
  with the in-flight `up`/`down`. Programmatic state updates now block
  the signal handler, and `_setEnabled()` no-ops when already in the
  desired state.

## [0.1.0] - initial private version
- Panel indicator, toggle, peers list, exit-node picker, prefs.
