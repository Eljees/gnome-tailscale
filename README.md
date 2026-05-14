# gnome-tailscale

[![CI](https://github.com/Joshwaamein/gnome-tailscale/actions/workflows/ci.yml/badge.svg)](https://github.com/Joshwaamein/gnome-tailscale/actions/workflows/ci.yml)
[![License: GPL v2+](https://img.shields.io/badge/License-GPLv2%2B-blue.svg)](LICENSE)
[![GNOME Shell 48–50](https://img.shields.io/badge/GNOME%20Shell-48%20%7C%2049%20%7C%2050-4A86CF.svg)](https://release.gnome.org/)

A small panel indicator for [Tailscale](https://tailscale.com), built for
GNOME Shell **48, 49, and 50** (the GJS ESM era — Ubuntu 24.04+, Fedora
40+, and Ubuntu 26.04 "Resolute Raccoon").

> Toggle the daemon, see your tailnet, copy peer IPs/hostnames, pick an
> exit node, and jump to common Tailscale URLs — without leaving the
> panel.

## Why

The official Tailscale CLI is excellent but lives in a terminal. GNOME's
own *VPN* panel doesn't speak the Tailscale control protocol, so day-to-day
operations (toggle, exit-node, peer IP lookup, ping) all live in `tailscale`
subcommands. This extension surfaces the parts you actually click on into
the GNOME panel, **without changing your daemon configuration unless you
explicitly ask it to**.

## Features

- Panel icon that reflects daemon state (connected / disconnected).
- Toggle switch that runs `tailscale up` / `tailscale down`. Uses
  `pkexec` by default; turn that off in prefs once you've configured
  passwordless `tailscale` (instructions are in the prefs window).
- **Non-destructive by default.** Toggling on simply runs `tailscale
  up` and leaves your daemon configuration alone. The
  *Override accept-routes / accept-dns* switch in prefs lets you opt
  into applying those flags via `tailscale set` after `up`.
- **Self** row showing this machine's hostname, MagicDNS short name,
  and OS, with an online/offline dot. Click copies the Tailscale IPv4.
- **Exit Node** sub-menu: every peer reported with
  `--advertise-exit-node` is listed dynamically, with a green/grey dot
  and the OS in plain text. Pick one to apply, or *None* to clear.
- **Peers** sub-menu listing all peers from `tailscale status --json`.
  Each row shows the dot, name, OS, primary IPv4 and any tags
  (`exit`, `active`). Click copies the IPv4 (or the MagicDNS name —
  configurable in prefs).
- Quick links to the admin console, manual refresh, and preferences.
- Distinct, actionable error messages: missing CLI, daemon not running,
  login required (with auth URL), pkexec cancelled, etc. Errors are
  also logged to `journalctl` with a `[tailscale]` prefix.

> Nothing about the peer/exit-node lists is hard-coded. They are
> rebuilt every poll from `tailscale status --json`. Test fixtures
> under `tests/fixtures/` use the RFC-reserved CGNAT range
> (`100.64.0.0/10`) and Tailscale's documented IPv6 prefix; they are
> only consumed by unit tests.

## Requirements

- GNOME Shell **48, 49, or 50**.
- The Tailscale CLI installed and in `$PATH`
  ([install Tailscale](https://tailscale.com/download)).
- `glib-compile-schemas` — provided by `libglib2.0-bin`
  (Debian/Ubuntu), `glib2-devel` (Fedora) or `glib2` (Arch).

## Install

### A. From a release zip (recommended)

1. Download
   `tailscale@Joshwaamein.github.io.shell-extension.zip` from the
   [latest release](https://github.com/Joshwaamein/gnome-tailscale/releases/latest).
2. Install and enable:

   ```bash
   gnome-extensions install --force tailscale@Joshwaamein.github.io.shell-extension.zip
   # Wayland: log out and back in. X11: Alt+F2 then 'r'.
   gnome-extensions enable tailscale@Joshwaamein.github.io
   ```

### B. From source

```bash
git clone https://github.com/Joshwaamein/gnome-tailscale.git
cd gnome-tailscale
make install            # copy install — safe with `gnome-extensions uninstall`
gnome-extensions enable tailscale@Joshwaamein.github.io
```

To remove:

```bash
make uninstall
```

> **Important**: `make link` (symlink install) is for active development
> only. Removing the extension via the GNOME Extensions app while linked
> WILL DELETE YOUR SOURCE TREE. Use `make uninstall` instead, and only
> after committing/pushing.

## Configuration

Open the preferences window from the menu (*Preferences…*) or:

```bash
gnome-extensions prefs tailscale@Joshwaamein.github.io
```

| Setting | Default | Effect |
|---|---|---|
| Poll interval | 5 s | How often the panel polls `tailscale status --json`. |
| Show offline peers | on | Whether offline peers appear in the **Peers** submenu. |
| Click peer to copy | Tailscale IP | Whether clicking a peer row copies its IPv4 or its MagicDNS name. |
| Override accept-routes / accept-dns on connect | **off** | When on, runs `tailscale set --accept-routes=… --accept-dns=…` after `tailscale up`. When off (default), the toggle never changes daemon settings. |
| Accept subnet routes | on | Pushed via `tailscale set` only when the override above is on. |
| Accept MagicDNS | on | Pushed via `tailscale set` only when the override above is on. |
| Allow LAN when using exit node | on | Adds `--exit-node-allow-lan-access=true` when picking an exit node. |
| Use pkexec for up/down | on | Run privileged commands via `pkexec` (a polkit password dialog). To turn this off, first run `sudo tailscale set --operator=$USER` (Option A in the prefs window). The sudoers/alias recipe (Option B) is a terminal-only convenience and does **not** affect the panel toggle. |


## Troubleshooting

The extension surfaces errors as notifications and adds a *Copy error
details* item to the panel menu. For deeper inspection:

```bash
make log     # journalctl --user -f -o cat /usr/bin/gnome-shell | grep tailscale
```

| Symptom | Likely cause | Fix |
|---|---|---|
| "Tailscale CLI not found in PATH" | `tailscale` not installed. | https://tailscale.com/download |
| "Authentication cancelled" | pkexec dialog dismissed. | Click *Tailscale* again and approve. |
| "Permission denied" with pkexec off | No passwordless setup. | `sudo tailscale set --operator=$USER` or turn pkexec back on. |
| "Tailscale is stopped" | Daemon not running. | `sudo systemctl start tailscaled`. |
| "Not logged in — click Log in" | First-run / re-auth needed. | Click *Log in…* in the menu; the auth page will open. |
| Toggle worked once then nothing | Caused by signal-handler re-fire on poll. Fixed by blocking the handler during programmatic state updates. | Update to ≥ 0.2.0. |

## Development

```bash
make help        # list all targets
make test        # run unit tests (Node's built-in test runner)
make lint        # run eslint
make schema      # compile the GSettings schema
make ci          # everything CI runs
make pack        # build a release zip in dist/
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for repo layout and conventions.

Pure logic (formatting, sorting, argv builders, error classification) is
in [`lib/util.js`](lib/util.js) so it can be tested with Node — no GJS
runtime needed.

## Contributing

PRs welcome — please read [CONTRIBUTING.md](CONTRIBUTING.md) first. The
repo is intentionally small: a thin GJS panel indicator in
`extension.js`, an Adwaita preferences window in `prefs.js`, and a
pure-JS helper module in `lib/util.js` that's separately unit-tested
with Node. Anything you add to `lib/util.js` should come with a test
in `tests/`.

If you want to suggest a feature without writing code, open an
[issue](https://github.com/Joshwaamein/gnome-tailscale/issues).

## License

[GPL-2.0-or-later](LICENSE) — same family as GNOME Shell itself.
