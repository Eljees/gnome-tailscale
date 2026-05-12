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

        // Status group ------------------------------------------------------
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
        settings.bind('show-offline-peers', showOfflineRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        statusGroup.add(showOfflineRow);

        // Connection group --------------------------------------------------
        const connGroup = new Adw.PreferencesGroup({
            title: 'Connection',
            description: 'Flags applied when running "tailscale up".',
        });
        page.add(connGroup);

        const acceptRoutes = new Adw.SwitchRow({
            title: 'Accept subnet routes',
            subtitle: 'Use --accept-routes when connecting.',
        });
        settings.bind('accept-routes', acceptRoutes, 'active', Gio.SettingsBindFlags.DEFAULT);
        connGroup.add(acceptRoutes);

        const acceptDns = new Adw.SwitchRow({
            title: 'Accept MagicDNS',
            subtitle: 'Use --accept-dns when connecting.',
        });
        settings.bind('accept-dns', acceptDns, 'active', Gio.SettingsBindFlags.DEFAULT);
        connGroup.add(acceptDns);

        const exitLan = new Adw.SwitchRow({
            title: 'Allow LAN when using exit node',
            subtitle: 'Pass --exit-node-allow-lan-access=true.',
        });
        settings.bind('exit-node-allow-lan', exitLan, 'active', Gio.SettingsBindFlags.DEFAULT);
        connGroup.add(exitLan);

        // Privileges --------------------------------------------------------
        const privGroup = new Adw.PreferencesGroup({
            title: 'Privileges',
            description: 'Tailscale up/down/set normally needs root.',
        });
        page.add(privGroup);

        const pkexec = new Adw.SwitchRow({
            title: 'Use pkexec for privileged commands',
            subtitle: 'When off, the extension assumes you have configured passwordless tailscale.',
        });
        settings.bind('pkexec-for-toggle', pkexec, 'active', Gio.SettingsBindFlags.DEFAULT);
        privGroup.add(pkexec);
    }
}
