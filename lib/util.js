/* Pure helpers used by the extension.
 *
 * IMPORTANT: this module must NOT import anything from `gi://...`,
 * `resource:///...`, or other GJS/Shell-only namespaces. It is loaded both
 * by GNOME Shell at runtime and by Node during `make test`, so keep it
 * dependency-free vanilla ESM.
 */

// ---------------------------------------------------------------------------
// formatting helpers
// ---------------------------------------------------------------------------

/**
 * Map a Tailscale-reported OS string to a short, plain-text label.
 * Emoji-free by design. Empty string when unknown so callers can omit
 * the field entirely.
 */
export function osLabel(os) {
    if (!os)
        return '';
    const o = os.toLowerCase();
    if (o.includes('linux'))   return 'Linux';
    if (o.includes('ios'))     return 'iOS';
    if (o.includes('android')) return 'Android';
    if (o.includes('mac') || o.includes('darwin')) return 'macOS';
    if (o.includes('win'))     return 'Windows';
    return os;
}

/** Return a peer's short name, preferring DNSName's first label. */
export function shortName(dns, hostname) {
    if (dns) {
        const cleaned = stripTrailingDot(dns);
        const idx = cleaned.indexOf('.');
        if (idx > 0) return cleaned.slice(0, idx);
        return cleaned;
    }
    return hostname || '';
}

export function stripTrailingDot(s) {
    return (s || '').replace(/\.$/, '');
}

// ---------------------------------------------------------------------------
// status parsing / classification
// ---------------------------------------------------------------------------

/** Parse `tailscale status --json` output. Returns {ok, status, error}. */
export function parseTailscaleStatus(stdout) {
    if (!stdout || !stdout.trim())
        return {ok: false, error: 'empty status output'};
    try {
        const status = JSON.parse(stdout);
        return {ok: true, status};
    } catch (e) {
        return {ok: false, error: `failed to parse status JSON: ${e.message || e}`};
    }
}

/** Canonical BackendState values from tailscale. */
export const BackendStates = Object.freeze({
    NoState: 'NoState',
    NeedsLogin: 'NeedsLogin',
    NeedsMachineAuth: 'NeedsMachineAuth',
    Stopped: 'Stopped',
    Starting: 'Starting',
    Running: 'Running',
});

/**
 * Reduce a BackendState string to one of:
 *   'running' | 'starting' | 'stopped' | 'needs-login' | 'needs-auth' |
 *   'no-state' | 'unknown'
 */
export function classifyBackendState(state) {
    switch (state) {
        case BackendStates.Running:          return 'running';
        case BackendStates.Starting:         return 'starting';
        case BackendStates.Stopped:          return 'stopped';
        case BackendStates.NeedsLogin:       return 'needs-login';
        case BackendStates.NeedsMachineAuth: return 'needs-auth';
        case BackendStates.NoState:          return 'no-state';
        default:                             return 'unknown';
    }
}

/** Human-readable one-liner for the top status row. */
export function summarizeStatus(status) {
    if (!status)
        return 'Unknown';
    const ips = (status.TailscaleIPs ?? []).join(', ');
    const cls = classifyBackendState(status.BackendState);
    switch (cls) {
        case 'running':
            return ips ? `Connected • ${ips}` : 'Connected';
        case 'starting':
            return 'Starting…';
        case 'stopped':
            return 'Tailscale is stopped';
        case 'needs-login':
            return 'Not logged in — click Log in';
        case 'needs-auth':
            return 'Awaiting machine authorisation';
        case 'no-state':
            return 'Tailscale daemon not ready';
        default:
            return `State: ${status.BackendState ?? 'Unknown'}`;
    }
}

// ---------------------------------------------------------------------------
// peer collections
// ---------------------------------------------------------------------------

export function collectPeers(status) {
    const peerMap = status?.Peer ?? {};
    return Object.values(peerMap);
}

export function collectExitNodeCandidates(status) {
    return collectPeers(status).filter(p => p.ExitNodeOption);
}

export function findCurrentExitNode(status) {
    return collectPeers(status).find(p => p.ExitNode) ?? null;
}

/** Online first, then by short name. */
export function comparePeers(a, b) {
    if (!!a.Online !== !!b.Online)
        return a.Online ? -1 : 1;
    return shortName(a.DNSName, a.HostName)
        .localeCompare(shortName(b.DNSName, b.HostName));
}

export function sortPeers(peers) {
    return peers.slice().sort(comparePeers);
}

export function visiblePeers(peers, {showOffline}) {
    return peers.filter(p => showOffline || p.Online);
}

// ---------------------------------------------------------------------------
// argv builders for `tailscale` CLI
// ---------------------------------------------------------------------------

/**
 * Build argv for `tailscale up`.
 *
 * Deliberately flag-less: `tailscale up <flags>` errors out with
 *   "changing settings via 'tailscale up' requires mentioning all"
 * whenever a previously-set flag (e.g. --exit-node) isn't repeated, and
 * `--reset` would also blow away unrelated user config such as
 * --advertise-routes or --operator. We instead apply our prefs via
 * `tailscale set` (see buildSetAcceptArgs), which can change individual
 * settings without touching others.
 */
export function buildUpArgs() {
    return ['up'];
}

export function buildDownArgs() {
    return ['down'];
}

/**
 * Build argv for applying the user's accept-routes/accept-dns prefs via
 * `tailscale set`. Always passes both keys explicitly so the daemon
 * matches the user's intent (no = false rather than "leave alone").
 * Returns null if there is nothing meaningful to do (caller may skip).
 */
export function buildSetAcceptArgs({acceptRoutes, acceptDns} = {}) {
    const args = ['set'];
    if (typeof acceptRoutes === 'boolean')
        args.push(`--accept-routes=${acceptRoutes}`);
    if (typeof acceptDns === 'boolean')
        args.push(`--accept-dns=${acceptDns}`);
    return args.length > 1 ? args : null;
}

export function buildSetExitNodeArgs(name, {allowLan = false} = {}) {
    const args = ['set'];
    if (name) {
        args.push(`--exit-node=${name}`);
        if (allowLan) args.push('--exit-node-allow-lan-access=true');
    } else {
        args.push('--exit-node=');
    }
    return args;
}

export function withPrivilege(args, {usePkexec = true, tailscaleBin = 'tailscale'} = {}) {
    if (usePkexec)
        return ['pkexec', tailscaleBin, ...args];
    return [tailscaleBin, ...args];
}

// ---------------------------------------------------------------------------
// error classification
// ---------------------------------------------------------------------------

/**
 * Output: 'cancelled' | 'cli-missing' | 'permission-denied' | 'ok' | 'unknown'
 */
export function classifySubprocessResult(res) {
    if (!res) return 'unknown';
    if (res.ok) return 'ok';
    const stderr = (res.stderr || '').toLowerCase();
    if (res.status === 126 || res.status === 127 ||
        stderr.includes('dismissed') ||
        stderr.includes('cancelled') ||
        stderr.includes('canceled') ||
        stderr.includes('authentication failed'))
        return 'cancelled';
    if (stderr.includes('command not found') ||
        stderr.includes('no such file or directory'))
        return 'cli-missing';
    if (stderr.includes('permission denied'))
        return 'permission-denied';
    return 'unknown';
}

export function extractAuthUrl(stderr) {
    if (!stderr) return null;
    const m = stderr.match(/https:\/\/login\.tailscale\.com\/[^\s]+/);
    return m ? m[0] : null;
}

export function firstLine(s, max = 240) {
    if (!s) return '';
    const line = s.split('\n').find(l => l.trim().length > 0) ?? '';
    return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
