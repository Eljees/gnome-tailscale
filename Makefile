# Makefile for gnome-tailscale
#
# Common targets:
#   make install     # copy into ~/.local/share/gnome-shell/extensions
#   make link        # symlink instead (dev)
#   make uninstall
#   make pack        # build tailscale@<uuid>.shell-extension.zip
#   make schema      # compile gschema (locally + strict)
#   make test        # run node test runner against lib/util.js
#   make lint        # eslint
#   make ci          # everything CI does

UUID        := tailscale@Joshwaamein.github.io
SHELL       := /bin/bash
EXT_DIR     := $(or $(XDG_DATA_HOME),$(HOME)/.local/share)/gnome-shell/extensions
DEST        := $(EXT_DIR)/$(UUID)
DIST_DIR    := dist
ZIP         := $(DIST_DIR)/$(UUID).shell-extension.zip

PACK_FILES  := metadata.json extension.js prefs.js stylesheet.css \
               LICENSE README.md \
               icons schemas lib

.PHONY: help
help:
	@awk '/^[a-zA-Z_-]+:.*##/ { \
	    nb = index($$0, "##"); \
	    name = $$1; sub(":.*", "", name); \
	    desc = substr($$0, nb+3); \
	    printf "  \033[1m%-12s\033[0m %s\n", name, desc \
	}' $(MAKEFILE_LIST)

.PHONY: install
install: schema  ## Copy install into the user's extensions dir
	./install.sh --copy

.PHONY: link
link: schema  ## Symlink install for development
	./install.sh --link

.PHONY: uninstall
uninstall:  ## Remove the installed extension
	./install.sh --uninstall

.PHONY: schema
schema:  ## Compile GSettings schema (strict)
	glib-compile-schemas --strict schemas/

.PHONY: schema-check
schema-check:  ## Validate schema without writing the compiled file
	@TMP=$$(mktemp -d) && \
	  cp schemas/*.gschema.xml $$TMP/ && \
	  glib-compile-schemas --strict --dry-run $$TMP/ && \
	  rm -rf $$TMP

.PHONY: test
test:  ## Run unit tests with node:test
	# `find` is portable; bash without `shopt -s globstar` (the default
	# on most CI runners) won't expand `tests/**/*.test.js` itself.
	node --test $$(find tests -type f -name '*.test.js')

.PHONY: lint
lint:  ## ESLint over JS sources
	npx --yes eslint extension.js prefs.js lib/ tests/

.PHONY: pack
pack: schema  ## Produce a release zip in dist/
	@mkdir -p $(DIST_DIR)
	@rm -f $(ZIP)
	zip -qr $(ZIP) $(PACK_FILES) schemas/gschemas.compiled
	@echo "built $(ZIP)"

.PHONY: clean
clean:  ## Remove build artefacts
	rm -rf $(DIST_DIR) schemas/gschemas.compiled

.PHONY: ci
ci: schema-check lint test  ## Run everything CI runs

.PHONY: enable
enable:  ## gnome-extensions enable
	gnome-extensions enable $(UUID)

.PHONY: prefs
prefs:  ## gnome-extensions prefs
	gnome-extensions prefs $(UUID)

.PHONY: log
log:  ## Tail GNOME Shell log filtered to this extension
	journalctl --user -f -o cat /usr/bin/gnome-shell | grep --line-buffered -i tailscale
