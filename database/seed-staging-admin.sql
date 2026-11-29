/* Run once, after replacing the email and display name with the first admin's
   Microsoft Entra work-account details. Do not seed a password here. */
DECLARE @AdminEmail nvarchar(320) = N'REPLACE_WITH_ADMIN@YOUR_TENANT_DOMAIN';
DECLARE @DisplayName nvarchar(160) = N'StaffPay Administrator';

IF @AdminEmail LIKE N'%REPLACE_WITH%'
    THROW 50001, 'Replace @AdminEmail with the first administrator Entra email before running this script.', 1;

IF NOT EXISTS (SELECT 1 FROM StaffPay.AppUsers WHERE EmailNormalized = LOWER(@AdminEmail))
BEGIN
    INSERT INTO StaffPay.AppUsers(IdentityProvider, Email, DisplayName, RoleName, IsActive)
    VALUES(N'aad', @AdminEmail, @DisplayName, N'ADMIN', 1);
END
ELSE
BEGIN
    UPDATE StaffPay.AppUsers
      SET RoleName = N'ADMIN', IsActive = 1, UpdatedAtUtc = SYSUTCDATETIME()
      WHERE EmailNormalized = LOWER(@AdminEmail);
END;

SELECT AppUserId, Email, RoleName, IsActive
FROM StaffPay.AppUsers
WHERE EmailNormalized = LOWER(@AdminEmail);
