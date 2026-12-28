import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rustFindings, npmFindings, npmBlocking } from './dependency-security-policy.mjs';
const advisory = { advisory: { id: 'RUSTSEC-2026-0235' }, package: { name: 'rkyv', version: '0.7.46' } };
const scan = list => ({ database: { 'last-commit': 'revision' }, vulnerabilities: { list } });
test('only listed exceptions are waived: otherwise a finding is allowed only as an unreachable unsound notice', () => {
  // RUSTSEC-2026-0235 (rkyv 0.7.46) was waived until rust_decimal 1.43 removed it; it must now block.
  assert.equal(rustFindings(scan([advisory]), 'rust_decimal v1.43.0', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, false);
  assert.equal(rustFindings(scan([advisory]), 'rkyv v0.7.46', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, false);
  const unsound = { advisory: { id: 'RUSTSEC-0000-0000', informational: 'unsound' }, package: { name: 'glib', version: '0.1.0' } };
  assert.equal(rustFindings({ ...scan([]), warnings: { unsound: [unsound] } }, 'rust_decimal v1.43.0', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, true);
  assert.equal(rustFindings({ ...scan([]), warnings: { unsound: [unsound] } }, 'glib v0.1.0', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, false);
});
test('the zbus advisory is waived only for an unreachable 5.19.0 on a release target until 2027-01-27', () => {
  const zbus = { advisory: { id: 'RUSTSEC-2026-0724' }, package: { name: 'zbus', version: '5.19.0' } };
  const windows = 'x86_64-pc-windows-msvc';
  assert.equal(rustFindings(scan([zbus]), 'tauri v2.0.0', windows, '2026-12-28')[0].permitted, true);
  assert.equal(rustFindings(scan([zbus]), 'tauri v2.0.0', windows, '2027-01-27')[0].permitted, true);
  assert.equal(rustFindings(scan([zbus]), 'tauri v2.0.0', windows, '2027-01-28')[0].permitted, false);
  assert.equal(rustFindings(scan([zbus]), 'zbus v5.19.0', windows, '2026-12-28')[0].permitted, false);
  assert.equal(rustFindings(scan([zbus]), 'tauri v2.0.0', 'x86_64-unknown-linux-gnu', '2026-12-28')[0].permitted, false);
  const other = { ...zbus, package: { name: 'zbus', version: '5.20.0' } };
  assert.equal(rustFindings(scan([other]), 'tauri v2.0.0', windows, '2026-12-28')[0].permitted, false);
});
test('scan failures never look like a clean audit', () => {
  assert.throws(() => rustFindings({}, 'tree', 'x86_64-pc-windows-msvc'));
  assert.throws(() => npmFindings({ error: { code: 'NETWORK' } }));
  assert.equal(npmFindings({ auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { total: 0 } } }), 0);
});

// Owner-approved, expiring exception (2026-12-22): domutils and parse5 alerts in development tools only.
const via = (name, id) => ({ name, url: `https://github.com/advisories/${id}` });
const audit = vulnerabilities => ({ auditReportVersion: 2, metadata: { vulnerabilities: { total: Object.keys(vulnerabilities).length } }, vulnerabilities });
const tooling = () => audit({
  domutils: { via: [via('domutils', 'GHSA-42h4-gpjh-8xhf')], nodes: ['node_modules/domutils'] },
  parse5: { via: [via('parse5', 'GHSA-wp8c-jm64-5g84')], nodes: ['node_modules/parse5'] },
  cheerio: { via: ['domutils', 'parse5'], nodes: ['node_modules/cheerio'] },
});
const lock = (changes = {}) => ({ packages: {
  'node_modules/domutils': { version: '3.2.2', dev: true },
  'node_modules/parse5': { version: '7.3.0', dev: true },
  ...changes,
} });
const blocked = (report, packages = lock(), day = '2026-12-22') => npmBlocking(report, packages, 'x86_64-pc-windows-msvc', day);

test('the listed development-tool alerts, and what depends only on them, are allowed until the expiry date', () => {
  assert.deepEqual(blocked(tooling()), []);
  assert.deepEqual(blocked(tooling(), lock(), '2027-01-21'), []);
  assert.deepEqual(blocked(tooling(), lock(), '2027-01-22'), ['domutils', 'parse5', 'cheerio']);
});
test('the exception never covers a shipped package or another version', () => {
  assert.deepEqual(blocked(tooling(), lock({ 'node_modules/domutils': { version: '3.2.2' } })), ['domutils', 'cheerio']);
  assert.deepEqual(blocked(tooling(), lock({ 'node_modules/parse5': { version: '7.2.0', dev: true } })), ['parse5', 'cheerio']);
});
test('a new advisory, another package or an unexplained finding still blocks', () => {
  const report = tooling();
  report.vulnerabilities.domutils.via.push(via('domutils', 'GHSA-0000-0000-0000'));
  report.vulnerabilities.other = { via: [via('other', 'GHSA-wp8c-jm64-5g84')], nodes: ['node_modules/other'] };
  report.vulnerabilities.orphan = { via: ['missing'], nodes: [] };
  assert.deepEqual(blocked(report), ['domutils', 'cheerio', 'other', 'orphan']);
  assert.throws(() => blocked({ error: { code: 'NETWORK' } }));
});
