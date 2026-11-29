# Integration change inventory

Both repositories use the feature/payroll-integration branch.

## Payroll

- .github/workflows/ci.yml
- .github/workflows/deploy-staging-functions.yml
- .github/workflows/deploy-staging-web.yml
- .github/workflows/release-production.yml
- api/package-lock.json
- api/package.json
- api/src/domain/payroll/attendance-rules.ts
- api/src/domain/payroll/money.ts
- api/src/domain/payroll/payment-calculator.ts
- api/src/domain/payroll/payroll-calculator.ts
- api/src/domain/payroll/rate-resolver.ts
- api/src/index.ts
- api/src/middleware/mobile-auth.ts
- database/migrations/002_workplace_and_barcode_integration.sql
- database/migrations/003_payment_tracking.sql
- database/migrations/004_mobile_identity.sql
- docs/android-integration.md
- docs/api-reference.md
- docs/architecture.md
- docs/azure-deployment.md
- docs/business-rules.md
- docs/configuration-guide.md
- docs/database-schema.md
- docs/integration-changes.md
- docs/maintenance-guide.md
- docs/openapi.json
- docs/payroll-calculations.md
- docs/production-readiness.md
- docs/testing-guide.md
- package-lock.json
- package.json
- src/App.tsx
- src/lib/csv.ts
- src/pages/AttendanceCorrection.tsx
- src/pages/AttendanceReport.tsx
- src/pages/EmployeeEditor.tsx
- src/pages/PaymentsPage.tsx
- src/pages/WorkplacesPage.tsx
- tests/azure-migration-contracts.test.mjs
- tests/mobile-auth.test.mjs
- tests/payroll-calculations.test.mjs
- vite.config.ts

## BarcodeScannerApp

- .github/workflows/android-ci.yml
- app/build.gradle.kts
- app/src/main/AndroidManifest.xml
- app/src/main/java/com/company/barcodescanner/network/StaffPayApi.kt
- app/src/main/java/com/company/barcodescanner/offline/AppDatabase.kt
- app/src/main/java/com/company/barcodescanner/offline/AttendanceQueue.kt
- app/src/main/java/com/company/barcodescanner/offline/QueuedAttendance.kt
- app/src/main/java/com/company/barcodescanner/ui/MainActivity.kt
- app/src/main/java/com/company/barcodescanner/ui/StaffPayAttendance.kt
- app/src/main/java/com/company/barcodescanner/util/StaffPaySyncWorker.kt
