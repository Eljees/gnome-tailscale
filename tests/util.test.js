/* Unit tests for lib/util.js — runs under Node's built-in test runner.
 *
 *   make test     # node --test 'tests/**\/*.test.js'
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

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
    comparePeers,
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
} from '../lib/util.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fx = name => JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));

// ---------------------------------------------------------------------------
// formatting
// ---------------------------------------------------------------------------

test('osLabel maps known OS strings to a plain-text label', () => {
    assert.equal(osLabel('linux'), 'Linux');
    assert.equal(osLabel('Linux'), 'Linux');
    assert.equal(osLabel('iOS'), 'iOS');
    assert.equal(osLabel('macOS'), 'macOS');
    assert.equal(osLabel('darwin'), 'macOS');
    assert.equal(osLabel('Windows'), 'Windows');
    assert.equal(osLabel('Android'), 'Android');
    assert.equal(osLabel('plan9'), 'plan9');
    assert.equal(osLabel(''), '');
    assert.equal(osLabel(undefined), '');
});

test('shortName prefers DNSName first label, falls back to hostname', () => {
    assert.equal(shortName('phone.tail-foo.ts.net.', 'PhoneOfDoom'), 'phone');
    assert.equal(shortName('phone.', 'PhoneOfDoom'), 'phone');
    assert.equal(shortName('', 'PhoneOfDoom'), 'PhoneOfDoom');
    assert.equal(shortName(null, null), '');
});

test('stripTrailingDot is null-safe', () => {
    assert.equal(stripTrailingDot('foo.bar.ts.net.'), 'foo.bar.ts.net');
    assert.equal(stripTrailingDot('foo'), 'foo');
    assert.equal(stripTrailingDot(''), '');
    assert.equal(stripTrailingDot(undefined), '');
});

// ---------------------------------------------------------------------------
// parsing / classification
// ---------------------------------------------------------------------------

test('parseTailscaleStatus accepts valid JSON', () => {
    const r = parseTailscaleStatus(JSON.stringify({BackendState: 'Running'}));
    assert.equal(r.ok, true);
    assert.equal(r.status.BackendState, 'Running');
});

test('parseTailscaleStatus rejects empty/invalid input', () => {
    assert.equal(parseTailscaleStatus('').ok, false);
    assert.equal(parseTailscaleStatus('   ').ok, false);
    const bad = parseTailscaleStatus('not-json');
    assert.equal(bad.ok, false);
    assert.match(bad.error, /failed to parse/);
});

test('classifyBackendState covers all canonical states', () => {
    assert.equal(classifyBackendState('Running'), 'running');
    assert.equal(classifyBackendState('Stopped'), 'stopped');
    assert.equal(classifyBackendState('NeedsLogin'), 'needs-login');
    assert.equal(classifyBackendState('NeedsMachineAuth'), 'needs-auth');
    assert.equal(classifyBackendState('NoState'), 'no-state');
    assert.equal(classifyBackendState('Starting'), 'starting');
    assert.equal(classifyBackendState('Bogus'), 'unknown');
    assert.equal(classifyBackendState(undefined), 'unknown');
});

test('summarizeStatus produces sensible labels per state', () => {
    assert.equal(summarizeStatus(fx('running.json')),
        'Connected • 100.64.0.1, fd7a:115c:a1e0::1');
    assert.equal(summarizeStatus(fx('stopped.json')), 'Tailscale is stopped');
    assert.equal(summarizeStatus(fx('needs-login.json')),
        'Not logged in — click Log in');
    assert.equal(summarizeStatus(null), 'Unknown');
});

// ---------------------------------------------------------------------------
// peers — fully dynamic; fixtures only used to drive the assertions
// ---------------------------------------------------------------------------

test('collectPeers returns peers from status.Peer map', () => {
    const peers = collectPeers(fx('running.json'));
    assert.equal(peers.length, 4);
});

test('collectExitNodeCandidates filters by ExitNodeOption', () => {
    const cands = collectExitNodeCandidates(fx('running.json'));
    assert.deepEqual(cands.map(p => p.HostName).sort(),
        ['homelab', 'old-laptop']);
});

test('findCurrentExitNode finds the peer with ExitNode=true', () => {
    const cur = findCurrentExitNode(fx('running.json'));
    assert.equal(cur.HostName, 'homelab');
    assert.equal(findCurrentExitNode(fx('stopped.json')), null);
});

test('comparePeers puts online before offline, then alpha by short name', () => {
    const peers = collectPeers(fx('running.json'));
    const sorted = sortPeers(peers).map(p => p.HostName);
    assert.deepEqual(sorted, ['Aardvark', 'homelab', 'phone', 'old-laptop']);
    assert.equal(comparePeers({Online: true}, {Online: false}) < 0, true);
    assert.equal(comparePeers({Online: false}, {Online: true}) > 0, true);
});

test('visiblePeers honours showOffline', () => {
    const peers = collectPeers(fx('running.json'));
    assert.equal(visiblePeers(peers, {showOffline: true}).length, 4);
    assert.equal(visiblePeers(peers, {showOffline: false}).length, 3);
});

// ---------------------------------------------------------------------------
// argv builders
// ---------------------------------------------------------------------------

test('buildUpArgs is flag-less', () => {
    // Settings are applied via `tailscale set`, not via `up`, to avoid
    // both the "must mention all" error and the destructive --reset path.
    assert.deepEqual(buildUpArgs(), ['up']);
});

test('buildDownArgs is just down', () => {
    assert.deepEqual(buildDownArgs(), ['down']);
});

test('buildSetAcceptArgs emits explicit true/false for each provided pref', () => {
    assert.deepEqual(
        buildSetAcceptArgs({acceptRoutes: true, acceptDns: true}),
        ['set', '--accept-routes=true', '--accept-dns=true']);
    assert.deepEqual(
        buildSetAcceptArgs({acceptRoutes: false, acceptDns: false}),
        ['set', '--accept-routes=false', '--accept-dns=false']);
    assert.deepEqual(
        buildSetAcceptArgs({acceptRoutes: true}),
        ['set', '--accept-routes=true']);
});

test('buildSetAcceptArgs returns null when nothing is requested', () => {
    assert.equal(buildSetAcceptArgs(), null);
    assert.equal(buildSetAcceptArgs({}), null);
});

test('buildSetExitNodeArgs builds set --exit-node=...', () => {
    assert.deepEqual(buildSetExitNodeArgs(''), ['set', '--exit-node=']);
    assert.deepEqual(buildSetExitNodeArgs(null), ['set', '--exit-node=']);
    assert.deepEqual(buildSetExitNodeArgs('vps-eu'),
        ['set', '--exit-node=vps-eu']);
    assert.deepEqual(buildSetExitNodeArgs('vps-eu', {allowLan: true}),
        ['set', '--exit-node=vps-eu', '--exit-node-allow-lan-access=true']);
});

test('withPrivilege adds pkexec only when requested', () => {
    assert.deepEqual(withPrivilege(['up'], {usePkexec: true}),
        ['pkexec', 'tailscale', 'up']);
    assert.deepEqual(withPrivilege(['up'], {usePkexec: false}),
        ['tailscale', 'up']);
    assert.deepEqual(
        withPrivilege(['up'], {usePkexec: true, tailscaleBin: '/usr/bin/tailscale'}),
        ['pkexec', '/usr/bin/tailscale', 'up']);
});

// ---------------------------------------------------------------------------
// error classification
// ---------------------------------------------------------------------------

test('classifySubprocessResult identifies cancellation', () => {
    assert.equal(classifySubprocessResult({ok: false, status: 126, stderr: ''}),
        'cancelled');
    assert.equal(classifySubprocessResult({ok: false, status: 127, stderr: ''}),
        'cancelled');
    assert.equal(classifySubprocessResult(
        {ok: false, status: 1, stderr: 'Authentication failed'}), 'cancelled');
});

test('classifySubprocessResult identifies missing CLI / permissions', () => {
    assert.equal(classifySubprocessResult(
        {ok: false, status: 1, stderr: 'tailscale: command not found'}),
        'cli-missing');
    assert.equal(classifySubprocessResult(
        {ok: false, status: 1, stderr: 'permission denied'}),
        'permission-denied');
});

test('classifySubprocessResult passes through ok', () => {
    assert.equal(classifySubprocessResult({ok: true}), 'ok');
    assert.equal(classifySubprocessResult({ok: false, stderr: 'something else'}),
        'unknown');
    assert.equal(classifySubprocessResult(null), 'unknown');
});

test('extractAuthUrl finds a tailscale login URL in stderr', () => {
    const stderr = `\nTo authenticate, visit:\n\n\thttps://login.tailscale.com/a/abcdef123456\n\n`;
    assert.equal(extractAuthUrl(stderr),
        'https://login.tailscale.com/a/abcdef123456');
    assert.equal(extractAuthUrl('no urls here'), null);
    assert.equal(extractAuthUrl(null), null);
});

test('firstLine returns first non-empty line, truncated', () => {
    assert.equal(firstLine('\n\nhello\nworld'), 'hello');
    assert.equal(firstLine(''), '');
    const long = 'x'.repeat(300);
    const out = firstLine(long, 50);
    assert.equal(out.length, 50);
    assert.ok(out.endsWith('…'));
});
