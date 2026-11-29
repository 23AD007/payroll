# Export the current AppDeploy StaffPay data

This export is read-only. It does not alter AppDeploy production records.

1. Sign in to the existing StaffPay site as an administrator.
2. Open browser Developer Tools → Console on the StaffPay site.
3. Paste the command below. It makes a same-origin request using your current browser session and downloads a JSON file. It does not print or expose your session cookie.

```js
(async () => {
  const response = await fetch('/api/payroll', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' }
  });
  if (!response.ok) throw new Error(`Export failed: HTTP ${response.status}`);
  const data = await response.json();
  const snapshot = {
    exportedAt: new Date().toISOString(),
    source: 'StaffPay AppDeploy',
    appId: 'staffpay-62vtfd',
    ...data
  };
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `staffpay-appdeploy-export-${new Date().toISOString().slice(0,10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  console.info('StaffPay export downloaded. Validate this file before importing it into Azure staging.');
})();
```

4. Keep the downloaded export private. It contains employee and payroll information. Do not email it or commit it to Git.
5. Put the file at `migration-input/appdeploy-snapshot.json` in the Azure migration project.
6. Run the importer against the **staging database only** first.

The export endpoint must return all six snapshot collections (`employees`, `rates`, `attendance`, `production`, `imports`, `historicalRecords`). If the request returns `401`/`403`, re-authenticate as an AppDeploy administrator; do not bypass access controls.
