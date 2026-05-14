/* Preferences window for the Tailscale extension. */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class TailscalePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'Tailscale',
            icon_name: 'network-vpn-symbolic',
        });
        window.add(page);

        // ---------------------------------------------------------------
        // Status group
        // ---------------------------------------------------------------
        const statusGroup = new Adw.PreferencesGroup({
            title: 'Status',
            description: 'Panel and polling behaviour.',
        });
        page.add(statusGroup);

        const pollRow = new Adw.SpinRow({
            title: 'Poll interval',
            subtitle: 'Seconds between status refreshes',
            adjustment: new Gtk.Adjustment({
                lower: 2, upper: 60, step_increment: 1, page_increment: 5,
            }),
        });
        settings.bind('poll-interval', pollRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        statusGroup.add(pollRow);

        const showOfflineRow = new Adw.SwitchRow({
            title: 'Show offline peers',
            subtitle: 'List peers that are currently offline.',
        });
        settings.bind('show-offline-peers', showOfflineRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        statusGroup.add(showOfflineRow);

        // Peer click action — choose between copying the IP or the DNS name.
        const peerClickRow = new Adw.ComboRow({
            title: 'Click peer to copy',
            subtitle: 'Default action when you click a peer in the menu.',
        });
        const peerClickModel = new Gtk.StringList();
        peerClickModel.append('Tailscale IP');
        peerClickModel.append('MagicDNS name');
        peerClickRow.model = peerClickModel;
        // Keep selected index in sync with the gschema string.
        const setSelected = () => {
            peerClickRow.selected =
                settings.get_string('peer-click-action') === 'copy-dns' ? 1 : 0;
        };
        setSelected();
        peerClickRow.connect('notify::selected', () => {
            settings.set_string('peer-click-action',
                peerClickRow.selected === 1 ? 'copy-dns' : 'copy-ip');
        });
        settings.connect('changed::peer-click-action', setSelected);
        statusGroup.add(peerClickRow);

        // ---------------------------------------------------------------
        // Connection group
        // ---------------------------------------------------------------
        const connGroup = new Adw.PreferencesGroup({
            title: 'Connection',
            description:
                'By default toggling Tailscale on simply runs `tailscale up` ' +
                'with no flags, leaving your daemon configuration alone. ' +
                'Enable the override below to apply the accept-routes / ' +
                'accept-dns prefs every time you connect.',
        });
        page.add(connGroup);

        const overrideRow = new Adw.SwitchRow({
            title: 'Override accept-routes / accept-dns on connect',
            subtitle:
                'When on, runs `tailscale set --accept-routes=… --accept-dns=…` ' +
                'after `up`. When off (default), the rows below are ignored.',
        });
        settings.bind('override-accept-prefs', overrideRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        connGroup.add(overrideRow);

        const acceptRoutes = new Adw.SwitchRow({
            title: 'Accept subnet routes',
            subtitle: '--accept-routes when override is on.',
        });
        settings.bind('accept-routes', acceptRoutes, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        // Desensitise the accept rows when the override is off.
        settings.bind('override-accept-prefs', acceptRoutes, 'sensitive',
            Gio.SettingsBindFlags.GET);
        connGroup.add(acceptRoutes);

        const acceptDns = new Adw.SwitchRow({
            title: 'Accept MagicDNS',
            subtitle: '--accept-dns when override is on.',
        });
        settings.bind('accept-dns', acceptDns, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        settings.bind('override-accept-prefs', acceptDns, 'sensitive',
            Gio.SettingsBindFlags.GET);
        connGroup.add(acceptDns);

        const exitLan = new Adw.SwitchRow({
            title: 'Allow LAN when using exit node',
            subtitle: 'Pass --exit-node-allow-lan-access=true.',
        });
        settings.bind('exit-node-allow-lan', exitLan, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        connGroup.add(exitLan);

        // ---------------------------------------------------------------
        // Privileges group
        // ---------------------------------------------------------------
        const privGroup = new Adw.PreferencesGroup({
            title: 'Privileges',
            description:
                'By default `tailscale up/down/set` need root, so the ' +
                'extension wraps them in pkexec and GNOME shows a polkit ' +
                'password dialog. To skip the prompt, configure Option A ' +
                'below — that is the only setup that lets the extension ' +
                'run the CLI directly as your user. Option B is a ' +
                'terminal-only convenience and does NOT remove the ' +
                'pkexec dialog on its own.',
        });
        page.add(privGroup);

        const pkexec = new Adw.SwitchRow({
            title: 'Use pkexec for privileged commands',
            subtitle:
                'When off, the extension spawns `tailscale` directly (no ' +
                'shell, so sudo aliases do NOT apply). Run Option A first ' +
                'or up/down will fail with “Permission denied”.',
        });

        settings.bind('pkexec-for-toggle', pkexec, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        privGroup.add(pkexec);

        // Read-only "info" rows giving the user copy-pasteable instructions.
        // ExpanderRow is the natural fit for long copy-pasteable text.
        const optA = new Adw.ExpanderRow({
            title: 'Option A — `tailscale set --operator`',
            subtitle: 'Lets your user run `tailscale up`/`down`/`set` without sudo.',
        });
        privGroup.add(optA);
        optA.add_row(infoRow(
            "Run once:\n\n" +
            "    sudo tailscale set --operator=$USER\n\n" +
            "After this, `tailscale up` from your user account no longer needs root."
        ));

        const optB = new Adw.ExpanderRow({
            title: 'Option B — Passwordless sudo for the tailscale CLI (terminal only)',
            subtitle: 'Convenience for your shell. Does NOT affect this extension.',
        });
        privGroup.add(optB);
        optB.add_row(infoRow(
            "This makes `tailscale` passwordless in a terminal. It does NOT\n" +
            "change anything for this extension — the panel toggle spawns the\n" +
            "CLI directly (no shell), so a `sudo` alias never runs. Only\n" +
            "Option A above lets you turn `Use pkexec` off.\n\n" +
            "Write a sudoers drop-in (sudoers does NOT expand $USER, so\n" +
            "let the shell substitute your username before piping):\n\n" +
            "    echo \"$USER ALL=(root) NOPASSWD: /usr/bin/tailscale\" \\\n" +
            "      | sudo tee /etc/sudoers.d/tailscale\n" +
            "    sudo chmod 0440 /etc/sudoers.d/tailscale\n\n" +
            "Then alias it in your shell so existing tailscale commands\n" +
            "keep working without typing sudo:\n\n" +
            "    alias tailscale='sudo tailscale'"
        ));

    }
}

/**
 * Build a non-interactive Adw.ActionRow whose subtitle is multi-line text.
 * Used inside ExpanderRows so the user can read (and copy) instructions.
 */
function infoRow(text) {
    const row = new Adw.ActionRow({
        title: '',
        subtitle: text,
        subtitle_lines: 0,
    });
    // Allow the subtitle to wrap and be selectable for copy/paste.
    const subtitleLabel = findChildLabel(row, text);
    if (subtitleLabel) {
        subtitleLabel.set_selectable(true);
        subtitleLabel.set_use_markup(false);
        subtitleLabel.set_wrap(true);
    }
    return row;
}

/**
 * Walk a Gtk.Widget tree to find the label whose text matches `needle`.
 * Adwaita's internal layout is not stable across versions; this is just
 * a best-effort to flip selectable/wrap on the actual subtitle widget.
 */
function findChildLabel(widget, needle) {
    if (!widget) return null;
    if (widget instanceof Gtk.Label && widget.get_text?.() === needle)
        return widget;
    let child = widget.get_first_child?.();
    while (child) {
        const found = findChildLabel(child, needle);
        if (found) return found;
        child = child.get_next_sibling?.();
    }
    return null;
}
