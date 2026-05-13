# Contributing

Thanks for taking an interest! This is a small GNOME Shell extension; the
codebase is intentionally compact.

## Dev install

```
git clone https://github.com/Joshwaamein/gnome-tailscale.git
cd gnome-tailscale
make link           # symlinks the checkout into ~/.local/share/gnome-shell/extensions/
```

> Caveat: with `make link`, removing the extension through the GNOME
> Extensions app or `gnome-extensions uninstall` follows the symlink and
> **deletes your source tree**. Use `make uninstall` to remove cleanly,
> and commit + push before doing anything risky. If you can live with
> re-running on every change, use `make install` (copy install) instead.

After enabling (`gnome-extensions enable tailscale@Joshwaamein.github.io`),
log out / back in (Wayland) or `Alt+F2` → `r` (X11) so GNOME Shell picks
up the extension.

## Layout

| Path | Purpose |
|---|---|
| `extension.js` | GNOME Shell entry point; panel indicator, menus, and subprocess plumbing. |
| `prefs.js` | Adwaita preferences window. |
| `lib/util.js` | **Pure** helpers (no GJS/Shell imports) — easy to unit test. |
| `schemas/` | GSettings schema. Run `make schema` after editing. |
| `icons/` | Symbolic panel icons. |
| `tests/` | Node-based tests for `lib/util.js`. |

## Tests

```
make test           # node --test, runs all tests/util*.test.js
make lint           # eslint over extension.js, prefs.js, lib/, tests/
make schema         # glib-compile-schemas --strict on schemas/
make schema-check   # validate schema in a tempdir (no compiled output)
make ci             # everything CI runs (lint + schema-check + tests)
```

CI runs all three on every push.

## Adding a feature

1. If it's pure logic (sorting, parsing, argv building), put it in
   `lib/util.js` and write a test in `tests/`.
2. UI plumbing lives in `extension.js`; keep it thin and delegate to util.
3. New user-visible setting? Add it to
   `schemas/org.gnome.shell.extensions.tailscale.gschema.xml`, surface a row
   in `prefs.js`, and run `make schema`.

## Releasing

Tag `vX.Y.Z`. The `release.yml` workflow builds a zip via `make pack`
and attaches it to the GitHub release. Bump `version-name` and
`version` in `metadata.json` before tagging.
