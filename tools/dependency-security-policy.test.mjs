import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rustFindings, npmFindings, npmBlocked, npmExceptions } from './dependency-security-policy.mjs';
const advisory = { advisory: { id: 'RUSTSEC-2026-0235' }, package: { name: 'rkyv', version: '0.7.46' } };
const scan = list => ({ database: { 'last-commit': 'revision' }, vulnerabilities: { list } });
test('no advisory is waived: a finding is only allowed when it is an unreachable unsound notice', () => {
  // RUSTSEC-2026-0235 (rkyv 0.7.46) was waived until rust_decimal 1.43 removed it; it must now block.
  assert.equal(rustFindings(scan([advisory]), 'rust_decimal v1.43.0', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, false);
  assert.equal(rustFindings(scan([advisory]), 'rkyv v0.7.46', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, false);
  const unsound = { advisory: { id: 'RUSTSEC-0000-0000', informational: 'unsound' }, package: { name: 'glib', version: '0.1.0' } };
  assert.equal(rustFindings({ ...scan([]), warnings: { unsound: [unsound] } }, 'rust_decimal v1.43.0', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, true);
  assert.equal(rustFindings({ ...scan([]), warnings: { unsound: [unsound] } }, 'glib v0.1.0', 'x86_64-pc-windows-msvc', '2026-10-09')[0].permitted, false);
});
test('scan failures never look like a clean audit', () => {
  assert.throws(() => rustFindings({}, 'tree', 'x86_64-pc-windows-msvc'));
  assert.throws(() => npmFindings({ error: { code: 'NETWORK' } }));
  assert.equal(npmFindings({ auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { total: 0 } } }), 0);
});
// A direct advisory on "leaf", and "tool" flagged only because it depends on it.
const npmReport = (ids = ['GHSA-aaaa']) => ({ auditReportVersion: 2, metadata: { vulnerabilities: { total: 2 } }, vulnerabilities: {
  leaf: { nodes: ['node_modules/leaf'], via: ids.map(id => ({ name: 'leaf', url: `https://github.com/advisories/${id}` })) },
  tool: { nodes: ['node_modules/tool'], via: ['leaf'] },
} });
const lock = (overrides = {}) => ({ packages: { 'node_modules/leaf': { version: '1.0.0', dev: true, ...overrides }, 'node_modules/tool': { version: '2.0.0', dev: true } } });
const waiver = [{ advisory: 'GHSA-aaaa', package: 'leaf', version: '1.0.0', owner: 'o', reason: 'r', expires: '2027-01-21' }];
test('a developer-only npm finding is allowed only by an exact, unexpired exception', () => {
  assert.deepEqual(npmBlocked(npmReport(), lock(), '2027-01-21', waiver), []);
  assert.deepEqual(npmBlocked(npmReport(), lock(), '2027-01-22', waiver), ['leaf']);
  assert.deepEqual(npmBlocked(npmReport(), lock({ version: '1.0.1' }), '2026-12-22', waiver), ['leaf']);
  assert.deepEqual(npmBlocked(npmReport(['GHSA-aaaa', 'GHSA-bbbb']), lock(), '2026-12-22', waiver), ['leaf']);
  assert.deepEqual(npmBlocked(npmReport(), lock(), '2026-12-22', []), ['leaf']);
});
test('an npm exception never covers a shipped or unaccounted-for package', () => {
  assert.deepEqual(npmBlocked(npmReport(), lock({ dev: undefined }), '2026-12-22', waiver), ['leaf']);
  assert.deepEqual(npmBlocked(npmReport(), { packages: {} }, '2026-12-22', waiver), ['leaf', 'tool']);
  const orphan = npmReport();
  orphan.vulnerabilities.tool.via = ['missing'];
  assert.deepEqual(npmBlocked(orphan, lock(), '2026-12-22', waiver), ['tool']);
  assert.throws(() => npmBlocked({ ...npmReport(), vulnerabilities: {} }, lock(), '2026-12-22', waiver));
});
test('every npm exception is owned, explained and expires within 31 days of being granted', () => {
  for (const item of npmExceptions) {
    assert.ok(item.owner && item.reason && item.version && item.package);
    assert.ok(item.expires <= '2027-01-22', item.advisory);
  }
});
