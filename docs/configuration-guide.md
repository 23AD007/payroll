# Configuration

Configure AZURE_SQL_SERVER, AZURE_SQL_DATABASE and optional AZURE_SQL_PORT on the Function App. Use managed identity with the minimum operational SQL permissions. Use a separate migration identity for DDL.

Use the existing Static Web Apps Entra configuration for the website. The deployed SWA configuration must have the real tenant issuer. Mobile requires STAFFPAY_MOBILE_TENANT_ID, STAFFPAY_MOBILE_API_CLIENT_ID, STAFFPAY_ANDROID_CLIENT_ID and STAFFPAY_MOBILE_SCOPE on Functions. Values are tenant ID, API app ID, public Android client ID and delegated scope name respectively. See [Android integration](android-integration.md).

Set the Function App connection string for Application Insights via Azure configuration. Configure alerts for failed requests, dependency failures, latency and unexpected authorization rejections. Keep credentials and connection strings out of Git.
