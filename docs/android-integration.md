# Android integration

Build with JDK 17, Android SDK 36 and the Gradle wrapper. Run gradlew :app:assembleDebug or gradlew.bat :app:assembleDebug.

Supply public Gradle properties STAFFPAY_API_URL (HTTPS Function App base ending /api/mobile/), STAFFPAY_CLIENT_ID, STAFFPAY_TENANT_ID and STAFFPAY_SCOPE (fully qualified API scope, such as api://<api-app-id>/Attendance.Access). In the Entra **Mobile and desktop applications** platform, register the Android public client redirect com.company.barcodescanner:/oauth2redirect and grant the API delegated scope. Configure v2 API access tokens. AppAuth uses browser authorization code with PKCE. Azure App Service Authentication v2 must retain the linked SWA provider and add the Entra provider for direct API access. Require platform authentication. Verify that direct native requests cannot reach web routes as a browser principal.

Bind the user’s tenant-local Entra object ID to StaffPay.AppUsers.MobileEntraObjectId with an authorized SQL operation. Mobile authorization uses that binding and current SQL role. Tokens are held in process memory. After process death or expiry, sign in again to resume sync.

The camera reuses the existing analyzer. Barcode validation, effective rates and workplace lookup require connectivity when opening a form. Once populated, confirmation can be queued if connectivity drops. The Room v1-to-v2 migration retains the original queue and adds the StaffPay queue. A conflict stays visible in the queue count and requires review. Legacy builds require explicit ENABLE_LEGACY_SCANNER=true for the existing LAN path.
