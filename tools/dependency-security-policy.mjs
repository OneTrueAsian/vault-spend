// An exception needs an exact advisory/package/version/target match,
// an owner, a rationale and an expiry date, and can never permit a dependency that is in the tree.
// RUSTSEC-2026-0235 (rkyv 0.7.46, optional via rust_decimal) was waived until rust_decimal 1.43 removed it.
// RUSTSEC-2026-0724 (zbus 5.19.0) is waived on the owner's approval of 2026-12-28. zbus is a Linux-only
// transitive dependency of the Tauri stack; it is not in the Windows or macOS dependency tree, and the fix
// (zbus >= 6.9.0) needs a Tauri upgrade. The gate still rejects it if it ever appears in a release target's tree.
export const exceptions = [
  {
    advisory: 'RUSTSEC-2026-0724',
    package: 'zbus',
    version: '5.19.0',
    targets: ['x86_64-pc-windows-msvc', 'aarch64-apple-darwin', 'x86_64-apple-darwin'],
    owner: 'OneTrueAsian',
    reason: 'Linux-only transitive dependency; not in any shipped target. Fixed release needs a Tauri upgrade.',
    expires: '2027-01-27',
  },
];

// npm advisories waived for development tools only, approved by the owner on 2026-12-22. The fixed
// domutils 4 breaks cheerio 1.2.0 (used by webdriverio), and no cheerio release supports it yet.
// parse5 is listed with it so the gate has one date to revisit. Shipped packages are never covered.
const tooling = {
  targets: ['x86_64-pc-windows-msvc', 'aarch64-apple-darwin', 'x86_64-apple-darwin'],
  owner: 'OneTrueAsian',
  reason: 'Desktop and unit test tooling only; not in any build. No compatible cheerio release exists.',
  expires: '2027-01-21',
};
export const npmExceptions = [
  ...['GHSA-42h4-gpjh-8xhf', 'GHSA-qx47-vpjg-465w', 'GHSA-f3vc-4w2g-4762', 'GHSA-5pwf-qwq7-cwxj', 'GHSA-pvqx-4ghw-x6gp', 'GHSA-67qx-9g9r-35qr']
    .map(advisory => ({ ...tooling, advisory, package: 'domutils', versions: ['3.2.2'] })),
  { ...tooling, advisory: 'GHSA-wp8c-jm64-5g84', package: 'parse5', versions: ['7.3.0', '8.0.1'] },
];

export function rustFindings(audit, tree, target, today = new Date().toISOString().slice(0, 10)) {
  if (!audit.database?.['last-commit'] || !audit.vulnerabilities || !Array.isArray(audit.vulnerabilities.list) || typeof tree !== 'string' || !tree.trim()) {
    throw new Error("Rust scan or target dependency inventory did not complete.");
  }
  const findings = [...audit.vulnerabilities.list, ...(audit.warnings?.unsound ?? [])];
  return findings.map(finding => {
    const { advisory, package: pkg } = finding;
    if (!advisory?.id || !pkg?.name || !pkg?.version) throw new Error("Malformed Rust advisory result.");
    const reachable = tree.split(/\r?\n/).some(line => line === `${pkg.name} v${pkg.version}` || line.startsWith(`${pkg.name} v${pkg.version} `));
    const exception = exceptions.find(item => item.advisory === advisory.id && item.package === pkg.name && item.version === pkg.version && item.targets.includes(target) && item.expires >= today);
    // Unsound warnings for other platforms stay visible; actionable vulnerabilities require a
    // specific, expiring exception even when optional resolution is absent from the compiled tree.
    const permitted = !reachable && (advisory.informational === 'unsound' || Boolean(exception));
    return { advisory: advisory.id, package: pkg.name, version: pkg.version, reachable, permitted, exception: permitted ? exception : undefined };
  });
}

export function npmFindings(report) {
  if (report.auditReportVersion !== 2 || !report.metadata?.vulnerabilities || typeof report.metadata.vulnerabilities.total !== 'number' || !report.vulnerabilities) {
    throw new Error("npm audit did not return a complete scan.");
  }
  return report.metadata.vulnerabilities.total;
}

/** Names of the npm findings that block. A finding passes only if everything it comes from is excepted. */
export function npmBlocking(report, lock, target, today = new Date().toISOString().slice(0, 10)) {
  npmFindings(report);
  const found = report.vulnerabilities;
  const excepted = (via, finding) => npmExceptions.some(item =>
    via.name === item.package && via.url?.endsWith(`/${item.advisory}`) && item.targets.includes(target) && item.expires >= today
    && finding.nodes?.length > 0 && finding.nodes.every(node => lock.packages[node]?.dev === true && item.versions.includes(lock.packages[node].version)));
  const permitted = (name, seen) => {
    const finding = found[name];
    if (seen.has(name)) return true;
    seen.add(name);
    return Boolean(finding?.via?.length) && finding.via.every(via => typeof via === 'string' ? permitted(via, seen) : excepted(via, finding));
  };
  return Object.keys(found).filter(name => !permitted(name, new Set()));
}
