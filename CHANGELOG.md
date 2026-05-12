# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - unreleased

### Added
- New `peer-click-action` setting (`copy-ip` / `copy-dns`). The peers
  list shows a *Click peer to copy* row in prefs to switch between
  copying the Tailscale IPv4 or the MagicDNS name. Default is IP.
- New `override-accept-prefs` setting (default **off**). Toggling
  Tailscale on now leaves daemon configuration alone. When the
  override is on, the extension follows up `tailscale up` with
  `tailscale set --accept-routes=… --accept-dns=…`.
- Privileges section in prefs: two `Adw.ExpanderRow`s with
  copy-pasteable instructions for passwordless setups
  (`tailscale set --operator=$USER` and a sudoers `NOPASSWD` recipe
  written via `echo "$USER …" | sudo tee`).
- Green/grey status dots next to every peer, exit-node candidate, and
  the *Self* row, drawn by `St.Widget` and styled in `stylesheet.css`.
- `lib/util.js` of pure helpers, separately unit-tested with Node's
  built-in `node:test` runner (23 tests).
- `Makefile` with `install`, `link`, `uninstall`, `pack`, `lint`,
  `test`, `schema`, `schema-check`, `ci`, `enable`, `prefs`, `log`.
- GitHub Actions: CI (lint + schema + tests) on push/PR, plus a
  release workflow that publishes a `.shell-extension.zip` on tag push.
- Distinct error handling for `BackendState` values (`NeedsLogin`,
  `Stopped`, `Starting`, `Running`, `NoState`); auth URL surfaced when
  login is required; pkexec dismissal classified as a soft cancel; CLI
  missing detected up front. All errors are also `console.error('[tailscale]', …)`.

### Changed
- `tailscale up` is now flag-less. Settings live in the daemon, the
  extension just (re)connects. No more "must mention all" errors and
  no risk of clobbering unrelated config.
- `--exit-node` now receives the peer's IPv4 (with short-name fallback)
  rather than the FQDN, which modern Tailscale rejects.
- Peers list flattened: each peer is a single clickable row showing
  name, OS, IPv4, and tags. Removed the per-peer submenu (chevron
  suggested actions that didn't exist; nested submenus were also flaky
  in GNOME Shell 50). SSH / Ping helpers retired with it.
- `osLabel()` returns plain text (`Linux`, `iOS`, `macOS`, `Windows`,
  `Android`) instead of emoji.
- UUID is `tailscale@Joshwaamein.github.io`.
- `install.sh` defaults to a copy install. `--link` is dev-only and
  prints a loud warning about the source-tree deletion risk.
- `--uninstall` only removes the symlink, never its target, when the
  destination is a symlink.

### Fixed
- **Toggle only worked once.** `setToggleState()` was re-firing the
  user `toggled` signal on every poll, so subsequent flicks raced
  with the in-flight `up`/`down`. Programmatic state updates now
  block the signal handler, and `_setEnabled()` no-ops when already
  in the desired state.

## [0.1.0] - initial private version
- Panel indicator, toggle, peers list, exit-node picker, prefs.
