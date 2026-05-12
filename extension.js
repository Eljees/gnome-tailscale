/* Tailscale GNOME Shell extension
 *
 * Adds a panel indicator that lets you toggle the Tailscale daemon, see
 * peers in your tailnet, copy their IPs/hostnames, pick an exit node, and
 * jump to common Tailscale URLs.
 *
 * Note on dynamism: every list rendered here (peers, exit nodes, self info)
 * is rebuilt from the live `tailscale status --json` payload on each poll.
 * Nothing about the contents is hard-coded. The only test data lives in
 * `tests/fixtures/*.json` and is never used by this file at runtime.
 */

import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';

import {
    Extension,
    gettext as _,
} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    osLabel,
    shortName,
    stripTrailingDot,
    parseTailscaleStatus,
    classifyBackendState,
    summarizeStatus,
    collectPeers,
    collectExitNodeCandidates,
    findCurrentExitNode,
    sortPeers,
    visiblePeers,
    buildUpArgs,
    buildDownArgs,
    buildSetAcceptArgs,
    buildSetExitNodeArgs,
    withPrivilege,
    classifySubprocessResult,
    extractAuthUrl,
    firstLine,
} from './lib/util.js';

const TAILSCALE_BIN = 'tailscale';
const TAILSCALE_DOWNLOAD_URL = 'https://tailscale.com/download';
const TAILSCALE_ADMIN_URL = 'https://login.tailscale.com/admin/machines';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/**
 * Run a subprocess and resolve with { ok, stdout, stderr, status }.
 * Never rejects: errors are reported via ok=false and stderr.
 */
function runAsync(argv, {input = null} = {}) {
    return new Promise(resolve => {
        try {
            const flags = Gio.SubprocessFlags.STDOUT_PIPE |
                          Gio.SubprocessFlags.STDERR_PIPE |
                          (input !== null ? Gio.SubprocessFlags.STDIN_PIPE : 0);
            const proc = new Gio.Subprocess({argv, flags});
            proc.init(null);
            proc.communicate_utf8_async(input, null, (p, res) => {
                try {
                    const [, stdout, stderr] = p.communicate_utf8_finish(res);
                    resolve({
                        ok: p.get_successful(),
                        status: p.get_exit_status(),
                        stdout: stdout ?? '',
                        stderr: stderr ?? '',
                    });
                } catch (e) {
                    resolve({ok: false, status: -1, stdout: '', stderr: `${e}`});
                }
            });
        } catch (e) {
            resolve({ok: false, status: -1, stdout: '', stderr: `${e}`});
        }
    });
}

function copyToClipboard(text) {
    const clipboard = St.Clipboard.get_default();
    clipboard.set_text(St.ClipboardType.CLIPBOARD, text);
    clipboard.set_text(St.ClipboardType.PRIMARY, text);
}

function notify(title, body) {
    Main.notify(title, body ?? '');
}

function logError(...args) {
    console.error('[tailscale]', ...args);
}

function openUri(uri) {
    try {
        Gio.AppInfo.launch_default_for_uri(uri, null);
    } catch (e) {
        logError(`failed to open ${uri}:`, e);
        notify(_('Tailscale'), `${_('Failed to open URL')}: ${uri}`);
    }
}

function findInPath(bin) {
    return GLib.find_program_in_path(bin);
}

/**
 * Build a small coloured-dot indicator (St.Widget) used to show
 * online (green) / offline (grey) state. Styled by `.tailscale-dot`
 * + `-online` / `-offline` in stylesheet.css.
 */
function makeStatusDot(online) {
    return new St.Widget({
        style_class: `tailscale-dot tailscale-dot-${online ? 'online' : 'offline'}`,
        y_align: Clutter.ActorAlign.CENTER,
        y_expand: false,
    });
}

/** Insert `actor` at the start of a PopupMenuItem so it sits before the label. */
function prependActor(menuItem, actor) {
    if (typeof menuItem.insert_child_at_index === 'function')
        menuItem.insert_child_at_index(actor, 0);
    else
        menuItem.actor.insert_child_at_index(actor, 0);
}

// ---------------------------------------------------------------------------
// indicator
// ---------------------------------------------------------------------------

const TailscaleIndicator = GObject.registerClass(
class TailscaleIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, _('Tailscale'));

        this._extension = extension;
        this._settings = extension.getSettings();
        this._status = null;          // last parsed `tailscale status --json`
        this._lastError = null;       // last classified failure for "Show details"
        this._busy = false;
        this._pollSourceId = 0;
        this._settingsSignals = [];

        // panel icon
        this._icon = new St.Icon({
            style_class: 'system-status-icon tailscale-icon',
            gicon: this._loadIcon('tailscale-disconnected'),
        });
        this.add_child(this._icon);

        // top status item ----------------------------------------------------
        this._statusItem = new PopupMenu.PopupMenuItem(_('Loading…'), {
            reactive: false,
            can_focus: false,
            style_class: 'tailscale-status',
        });
        this._statusItem.label.x_expand = true;
        this.menu.addMenuItem(this._statusItem);

        // toggle switch ------------------------------------------------------
        // Track the signal-handler ID so renders can update the visual state
        // without re-firing 'toggled' (which would re-issue `tailscale up/down`
        // on every poll — the cause of "toggle only works once").
        this._toggleItem = new PopupMenu.PopupSwitchMenuItem(_('Tailscale'), false);
        this._toggleSignalId = this._toggleItem.connect('toggled', (_item, state) => {
            this._setEnabled(state);
        });
        this.menu.addMenuItem(this._toggleItem);

        // contextual action (e.g. "Log in…") --------------------------------
        this._contextSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._contextSection);

        // self info section --------------------------------------------------
        this._selfSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._selfSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // exit-node submenu --------------------------------------------------
        this._exitSubMenu = new PopupMenu.PopupSubMenuMenuItem(_('Exit Node: none'));
        this.menu.addMenuItem(this._exitSubMenu);

        // peers submenu ------------------------------------------------------
        this._peersSubMenu = new PopupMenu.PopupSubMenuMenuItem(_('Peers'));
        this.menu.addMenuItem(this._peersSubMenu);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // actions ------------------------------------------------------------
        const actionsSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(actionsSection);

        const adminItem = new PopupMenu.PopupMenuItem(_('Admin Console…'));
        adminItem.connect('activate', () => openUri(TAILSCALE_ADMIN_URL));
        actionsSection.addMenuItem(adminItem);

        const refreshItem = new PopupMenu.PopupMenuItem(_('Refresh'));
        refreshItem.connect('activate', () => this._refresh());
        actionsSection.addMenuItem(refreshItem);

        const prefsItem = new PopupMenu.PopupMenuItem(_('Preferences…'));
        prefsItem.connect('activate', () => this._extension.openPreferences());
        actionsSection.addMenuItem(prefsItem);

        // settings change watchers -------------------------------------------
        this._settingsSignals.push(
            this._settings.connect('changed::poll-interval', () => this._restartPolling()),
            this._settings.connect('changed::show-offline-peers', () => this._render())
        );

        // initial fetch + polling
        this._refresh();
        this._restartPolling();
    }

    // ------------------------------------------------------------------
    // lifecycle helpers
    // ------------------------------------------------------------------

    _loadIcon(name) {
        const path = `${this._extension.path}/icons/${name}-symbolic.svg`;
        const file = Gio.File.new_for_path(path);
        return new Gio.FileIcon({file});
    }

    _restartPolling() {
        if (this._pollSourceId) {
            GLib.source_remove(this._pollSourceId);
            this._pollSourceId = 0;
        }
        const interval = Math.max(2, this._settings.get_int('poll-interval'));
        this._pollSourceId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            interval,
            () => {
                this._refresh();
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    destroy() {
        if (this._pollSourceId) {
            GLib.source_remove(this._pollSourceId);
            this._pollSourceId = 0;
        }
        for (const id of this._settingsSignals)
            this._settings.disconnect(id);
        this._settingsSignals = [];
        super.destroy();
    }

    // ------------------------------------------------------------------
    // status fetching
    // ------------------------------------------------------------------

    async _refresh() {
        // Detect missing CLI up front for a clearer error than what
        // the subprocess layer would surface.
        if (!findInPath(TAILSCALE_BIN)) {
            this._status = null;
            this._render({error: _('Tailscale CLI not found in PATH')});
            return;
        }

        const res = await runAsync([TAILSCALE_BIN, 'status', '--json']);
        // tailscale prints JSON even when the daemon is stopped, so any
        // non-JSON / failure means CLI or daemon is unreachable.
        if (!res.ok && !res.stdout.trim()) {
            this._status = null;
            this._lastError = res.stderr;
            this._render({
                error: firstLine(res.stderr) || _('tailscale CLI not available'),
            });
            return;
        }
        const parsed = parseTailscaleStatus(res.stdout);
        if (!parsed.ok) {
            this._status = null;
            this._lastError = `${parsed.error}\n\nstderr:\n${res.stderr}`;
            this._render({error: `${_('Failed to parse status')}: ${parsed.error}`});
            return;
        }
        this._status = parsed.status;
        this._render();
    }

    // ------------------------------------------------------------------
    // rendering
    // ------------------------------------------------------------------

    _render({error = null} = {}) {
        const cls = classifyBackendState(this._status?.BackendState);
        const running = cls === 'running';
        this._icon.gicon = this._loadIcon(running ? 'tailscale-connected' : 'tailscale-disconnected');

        if (error) {
            this._statusItem.label.text = error;
        } else {
            this._statusItem.label.text = summarizeStatus(this._status);
        }

        // Update the switch *without* re-firing the user 'toggled' handler.
        if (this._toggleItem.state !== running) {
            this._toggleItem.block_signal_handler(this._toggleSignalId);
            try {
                this._toggleItem.setToggleState(running);
            } finally {
                this._toggleItem.unblock_signal_handler(this._toggleSignalId);
            }
        }
        // Disable the switch while a previous click is still in flight,
        // and when we genuinely can't act (e.g. CLI missing).
        const ableToToggle = !this._busy && cls !== 'unknown';
        this._toggleItem.setSensitive(ableToToggle);

        this._renderContextActions(cls, error);
        this._renderSelf();
        this._renderExitNodes();
        this._renderPeers();
    }

    _renderContextActions(cls, error) {
        this._contextSection.removeAll();

        if (error && this._lastError) {
            const item = new PopupMenu.PopupMenuItem(_('Copy error details'));
            item.connect('activate', () => {
                copyToClipboard(this._lastError);
                notify(_('Tailscale'), _('Error details copied to clipboard'));
            });
            this._contextSection.addMenuItem(item);
            if (!findInPath(TAILSCALE_BIN)) {
                const inst = new PopupMenu.PopupMenuItem(_('How to install Tailscale…'));
                inst.connect('activate', () => openUri(TAILSCALE_DOWNLOAD_URL));
                this._contextSection.addMenuItem(inst);
            }
            return;
        }

        if (cls === 'needs-login') {
            const item = new PopupMenu.PopupMenuItem(_('Log in…'));
            item.connect('activate', () => this._login());
            this._contextSection.addMenuItem(item);
        } else if (cls === 'needs-auth') {
            const item = new PopupMenu.PopupMenuItem(_('Open admin console for approval…'));
            item.connect('activate', () => openUri(TAILSCALE_ADMIN_URL));
            this._contextSection.addMenuItem(item);
        }
    }

    _renderSelf() {
        this._selfSection.removeAll();
        const self = this._status?.Self;
        if (!self) return;
        const dns = stripTrailingDot(self.DNSName);
        const host = self.HostName || '';
        const short = shortName(dns, host);
        const os = osLabel(self.OS);
        const parts = [host || short || dns || '(this machine)'];
        if (short && short !== host) parts.push(`(${short})`);
        if (os) parts.push(`— ${os}`);
        const item = new PopupMenu.PopupMenuItem(parts.join(' '));
        const cls = classifyBackendState(this._status?.BackendState);
        prependActor(item, makeStatusDot(cls === 'running'));
        item.connect('activate', () => {
            if (self.TailscaleIPs?.length) {
                copyToClipboard(self.TailscaleIPs[0]);
                notify(_('Copied'), `${self.TailscaleIPs[0]} (${host || short})`);
            }
        });
        this._selfSection.addMenuItem(item);
    }

    _renderExitNodes() {
        this._exitSubMenu.menu.removeAll();
        const candidates = collectExitNodeCandidates(this._status);
        const current = findCurrentExitNode(this._status);
        const currentLabel = current
            ? shortName(current.DNSName, current.HostName)
            : _('none');
        this._exitSubMenu.label.text = `${_('Exit Node')}: ${currentLabel}`;

        // "None" option
        const noneItem = new PopupMenu.PopupMenuItem(_('None'));
        if (!current)
            noneItem.setOrnament(PopupMenu.Ornament.DOT);
        noneItem.connect('activate', () => this._setExitNode(''));
        this._exitSubMenu.menu.addMenuItem(noneItem);

        if (candidates.length === 0) {
            this._exitSubMenu.menu.addMenuItem(new PopupMenu.PopupMenuItem(
                _('No exit nodes available'), {reactive: false, can_focus: false}));
            return;
        }

        this._exitSubMenu.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        candidates
            .slice()
            .sort((a, b) => shortName(a.DNSName, a.HostName)
                .localeCompare(shortName(b.DNSName, b.HostName)))
            .forEach(p => {
                const name = shortName(p.DNSName, p.HostName);
                const os = osLabel(p.OS);
                const label = `${name}${os ? `  — ${os}` : ''}`;
                const item = new PopupMenu.PopupMenuItem(label);
                prependActor(item, makeStatusDot(p.Online));
                if (p.ExitNode)
                    item.setOrnament(PopupMenu.Ornament.DOT);
                if (!p.Online)
                    item.setSensitive(false);
                // Tailscale's --exit-node accepts an IP or a unique node
                // name; FQDNs are rejected on some versions, so prefer the
                // IPv4 address and fall back to the short name.
                const exitTarget = p.TailscaleIPs?.[0]
                    || shortName(p.DNSName, p.HostName)
                    || stripTrailingDot(p.DNSName);
                item.connect('activate',
                    () => this._setExitNode(exitTarget));
                this._exitSubMenu.menu.addMenuItem(item);
            });
    }

    _renderPeers() {
        this._peersSubMenu.menu.removeAll();
        const peers = collectPeers(this._status);
        const showOffline = this._settings.get_boolean('show-offline-peers');
        const visible = visiblePeers(peers, {showOffline});

        this._peersSubMenu.label.text =
            `${_('Peers')} (${peers.filter(p => p.Online).length}/${peers.length})`;

        if (visible.length === 0) {
            this._peersSubMenu.menu.addMenuItem(new PopupMenu.PopupMenuItem(
                _('No peers'), {reactive: false, can_focus: false}));
            return;
        }

        sortPeers(visible).forEach(p => {
            const name = shortName(p.DNSName, p.HostName);
            const ip = p.TailscaleIPs?.[0] ?? '';
            const os = osLabel(p.OS);
            const tags = [];
            if (p.ExitNode) tags.push(_('exit'));
            if (p.Active)   tags.push(_('active'));
            const tagStr = tags.length ? ` [${tags.join(', ')}]` : '';
            const label = `${name}${os ? `  — ${os}` : ''}${tagStr}`;

            const sub = new PopupMenu.PopupSubMenuMenuItem(label);
            prependActor(sub, makeStatusDot(p.Online));

            if (ip) {
                const ipItem = new PopupMenu.PopupMenuItem(`${_('Copy IP')}: ${ip}`);
                ipItem.connect('activate', () => {
                    copyToClipboard(ip);
                    notify(_('Copied'), `${ip} (${name})`);
                });
                sub.menu.addMenuItem(ipItem);
            }

            if (p.DNSName) {
                const dns = stripTrailingDot(p.DNSName);
                const dnsItem = new PopupMenu.PopupMenuItem(`${_('Copy DNS')}: ${dns}`);
                dnsItem.connect('activate', () => {
                    copyToClipboard(dns);
                    notify(_('Copied'), dns);
                });
                sub.menu.addMenuItem(dnsItem);
            }

            if (p.Online && ip) {
                const sshItem = new PopupMenu.PopupMenuItem(_('SSH in Terminal'));
                sshItem.connect('activate', () => this._sshTo(p));
                sub.menu.addMenuItem(sshItem);
            }

            if (p.Online) {
                const pingItem = new PopupMenu.PopupMenuItem(_('Ping'));
                pingItem.connect('activate', () => this._ping(p));
                sub.menu.addMenuItem(pingItem);
            }

            this._peersSubMenu.menu.addMenuItem(sub);
        });
    }

    // ------------------------------------------------------------------
    // actions
    // ------------------------------------------------------------------

    _privilege() {
        return {
            usePkexec: this._settings.get_boolean('pkexec-for-toggle'),
            tailscaleBin: TAILSCALE_BIN,
        };
    }

    _reportFailure(action, res) {
        const cls = classifySubprocessResult(res);
        let body;
        switch (cls) {
            case 'cancelled':
                body = _('Authentication cancelled');
                break;
            case 'cli-missing':
                body = _('Tailscale CLI not found — install from tailscale.com/download');
                break;
            case 'permission-denied':
                body = _('Permission denied. Try enabling “Use pkexec” in preferences.');
                break;
            default:
                body = firstLine(res.stderr) || `${action} ${_('failed')}`;
        }
        this._lastError = res.stderr || res.stdout || body;
        logError(`${action} failed (${cls}):`, res.status, res.stderr);
        notify(_('Tailscale'), body);
    }

    /**
     * Programmatically set toggle state without re-firing the 'toggled' signal.
     * Used to revert the visual switch when the underlying op was rejected.
     */
    _silentSetToggle(state) {
        this._toggleItem.block_signal_handler(this._toggleSignalId);
        try {
            this._toggleItem.setToggleState(state);
        } finally {
            this._toggleItem.unblock_signal_handler(this._toggleSignalId);
        }
    }

    async _setEnabled(enable) {
        if (this._busy) {
            // Revert the user's flick — we'll catch up after the in-flight op.
            this._silentSetToggle(!enable);
            return;
        }
        // No-op if already in the desired state.
        const currentlyRunning =
            classifyBackendState(this._status?.BackendState) === 'running';
        if (currentlyRunning === enable) {
            this._refresh();
            return;
        }

        this._busy = true;
        // Show the switch as disabled while we work.
        this._toggleItem.setSensitive(false);
        try {
            const action = enable ? 'tailscale up' : 'tailscale down';
            const argv = withPrivilege(
                enable ? buildUpArgs() : buildDownArgs(), this._privilege());
            const res = await runAsync(argv);
            if (!res.ok) {
                // Revert visual state so the switch reflects reality.
                this._silentSetToggle(currentlyRunning);
                this._reportFailure(action, res);
                const url = extractAuthUrl(res.stderr) || extractAuthUrl(res.stdout);
                if (url) {
                    notify(_('Tailscale'), `${_('Login required')}: ${url}`);
                    openUri(url);
                }
                return;
            }

            // After a successful `up`, push the user's accept-routes /
            // accept-dns prefs via `tailscale set`. This avoids
            // `tailscale up`'s "must mention all" error and doesn't clobber
            // unrelated config (operator, advertise-routes, hostname, ...).
            if (enable) {
                const setArgs = buildSetAcceptArgs({
                    acceptRoutes: this._settings.get_boolean('accept-routes'),
                    acceptDns:    this._settings.get_boolean('accept-dns'),
                });
                if (setArgs) {
                    const setRes = await runAsync(
                        withPrivilege(setArgs, this._privilege()));
                    if (!setRes.ok) {
                        // Connection itself succeeded; just log+notify the
                        // softer failure and leave Tailscale up.
                        this._reportFailure('tailscale set (accept-routes/dns)', setRes);
                    }
                }
            }
            notify(_('Tailscale'), enable ? _('Connected') : _('Disconnected'));
        } finally {
            this._busy = false;
            // _refresh() will call _render() which re-enables the switch
            // and snaps it to the actual state.
            this._refresh();
        }
    }

    async _login() {
        const argv = withPrivilege(['up'], this._privilege());
        const res = await runAsync(argv);
        const url = extractAuthUrl(res.stderr) || extractAuthUrl(res.stdout);
        if (url) {
            openUri(url);
            notify(_('Tailscale'), _('Opening login page in your browser…'));
        } else if (!res.ok) {
            this._reportFailure('tailscale login', res);
        }
        this._refresh();
    }

    async _setExitNode(name) {
        const args = buildSetExitNodeArgs(name, {
            allowLan: this._settings.get_boolean('exit-node-allow-lan'),
        });
        const argv = withPrivilege(args, this._privilege());
        const res = await runAsync(argv);
        if (!res.ok) {
            this._reportFailure('set exit-node', res);
        } else {
            notify(_('Tailscale'),
                name ? `${_('Exit node')}: ${name}` : _('Exit node cleared'));
        }
        this._refresh();
    }

    _sshTo(peer) {
        const user = GLib.get_user_name();
        const host = stripTrailingDot(peer.DNSName) ||
                     peer.TailscaleIPs?.[0] || peer.HostName;
        if (!host) {
            notify(_('Tailscale'), _('Peer has no resolvable address'));
            return;
        }
        const cmd = `ssh ${user}@${host}`;
        const candidates = [
            ['gnome-terminal', '--', 'bash', '-c', `${cmd}; exec bash`],
            ['kgx', '--', 'bash', '-c', `${cmd}; exec bash`],
            ['ptyxis', '--', 'bash', '-c', `${cmd}; exec bash`],
            ['xterm', '-e', cmd],
        ];
        const tried = [];
        for (const argv of candidates) {
            tried.push(argv[0]);
            if (!findInPath(argv[0]))
                continue;
            try {
                const proc = new Gio.Subprocess({argv, flags: Gio.SubprocessFlags.NONE});
                proc.init(null);
                return;
            } catch (e) {
                logError(`failed to spawn ${argv[0]}:`, e);
            }
        }
        notify(_('Tailscale'),
            `${_('No supported terminal emulator found. Tried')}: ${tried.join(', ')}`);
    }

    async _ping(peer) {
        const target = peer.TailscaleIPs?.[0] || stripTrailingDot(peer.DNSName);
        if (!target) {
            notify(_('Tailscale'), _('Peer has no resolvable address'));
            return;
        }
        const res = await runAsync([TAILSCALE_BIN, 'ping', '-c', '1', target]);
        const name = shortName(peer.DNSName, peer.HostName);
        if (!res.ok) {
            const detail = firstLine(res.stderr) || firstLine(res.stdout) ||
                _('Peer unreachable');
            notify(`${_('Ping')} ${name}`, detail);
            return;
        }
        const summary = (res.stdout || '').split('\n').slice(0, 4).join('\n').trim()
            || _('OK');
        notify(`${_('Ping')} ${name}`, summary);
    }
});

// ---------------------------------------------------------------------------
// extension entry point
// ---------------------------------------------------------------------------

export default class TailscaleExtension extends Extension {
    enable() {
        try {
            this._indicator = new TailscaleIndicator(this);
            Main.panel.addToStatusArea(this.uuid, this._indicator);
        } catch (e) {
            console.error('[tailscale] failed to enable extension:', e);
            try {
                Main.notify('Tailscale',
                    `Failed to start: ${e.message ?? e}. Did you run \`make schema\`?`);
            } catch (_e) { /* swallow */ }
            throw e;
        }
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
