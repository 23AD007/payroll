# Testing

With Node 24, run npm ci, npm ci --prefix api, npx --no-install tsc --noEmit, npm run build and npm run check:azure. Run npm run dev for Vite and npm --prefix api start with Azure Functions Core Tools and a local settings file for the API. Set VITE_API_PROXY_TARGET for Vite if needed. Verify sign-in and linked API requests on staging.

Use JDK 17 and SDK 36 to run gradlew :app:assembleDebug :app:lintDebug. Device checks cover Entra sign-in, expired access, scanner and permission prompts, repeated lookups, loss of connectivity after loading the form, queued replay, conflict reporting and v1 Room upgrade with a populated queue.

Use staging Azure SQL and synthetic users to verify migrations and reruns, unique employee and barcode constraints, attendance concurrency, role restrictions, immutable snapshots after location rename and rate change, payment reversal, and audit failure rollback.
