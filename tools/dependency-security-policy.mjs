// No Rust advisory is currently waived (npm exceptions are below). A Rust exception needs an exact advisory/package/version/target match,
// an owner, a rationale and an expiry date, and can never permit a dependency that is in the tree.
// RUSTSEC-2026-0235 (rkyv 0.7.46, optional via rust_decimal) was waived until rust_decimal 1.43 removed it.
export const exceptions = [];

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

// Developer-only npm findings (build and test tools, never shipped). cheerio 1.2.0, under webdriverio,
// has no release that works with the fixed css-what, domutils and parse5. Remove once it does.
const cheerioStack = {
  owner: 'OneTrueAsian', expires: '2027-01-21',
  reason: 'Test tooling only. webdriverio loads cheerio only in getHTML, which no spec calls; the fixed versions break cheerio.',
};
export const npmExceptions = [
  ...['GHSA-4x64-245j-54h4', 'GHSA-2xp8-p559-r942', 'GHSA-9j36-46c5-8qff']
    .map(advisory => ({ advisory, package: 'css-what', version: '6.2.2', ...cheerioStack })),
  ...['GHSA-42h4-gpjh-8xhf', 'GHSA-qx47-vpjg-465w', 'GHSA-f3vc-4w2g-4762', 'GHSA-5pwf-qwq7-cwxj', 'GHSA-pvqx-4ghw-x6gp', 'GHSA-67qx-9g9r-35qr']
    .map(advisory => ({ advisory, package: 'domutils', version: '3.2.2', ...cheerioStack })),
  { advisory: 'GHSA-wp8c-jm64-5g84', package: 'parse5', version: '7.3.0', ...cheerioStack },
];

// Names of the reported packages that still fail the gate. The production scan has no exceptions.
export function npmBlocked(report, lock, today = new Date().toISOString().slice(0, 10), allowed = npmExceptions) {
  const entries = Object.entries(report.vulnerabilities ?? {});
  if (npmFindings(report) !== entries.length) throw new Error("npm audit findings do not match its total.");
  return entries.filter(([, entry]) => {
    const installed = (entry.nodes ?? []).map(node => lock.packages[node]);
    if (!installed.length || !installed.every(pkg => pkg?.dev === true)) return true;
    return !entry.via?.length || !entry.via.every(cause => typeof cause === 'string'
      ? Object.hasOwn(report.vulnerabilities, cause)
      : allowed.some(item => item.package === cause.name && cause.url?.endsWith('/' + item.advisory)
        && item.expires >= today && installed.every(pkg => pkg.version === item.version)));
  }).map(([name]) => name);
}
