import { createRemoteJWKSet, jwtVerify } from 'jose';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
let keySet: ReturnType<typeof createRemoteJWKSet> | undefined;
let keyTenant: string | undefined;

export async function verifyMobileBearer(header: string | null): Promise<string | null> {
  const tenant = process.env.STAFFPAY_MOBILE_TENANT_ID;
  const audience = process.env.STAFFPAY_MOBILE_API_CLIENT_ID;
  const client = process.env.STAFFPAY_ANDROID_CLIENT_ID;
  const scope = process.env.STAFFPAY_MOBILE_SCOPE;
  if (!tenant || !audience || !client || !scope || ![tenant, audience, client].every(value => uuid.test(value))) return null;
  const token = /^Bearer ([A-Za-z0-9_.-]{1,16000})$/i.exec(header ?? '')?.[1];
  if (!token) return null;

  if (!keySet || keyTenant !== tenant) {
    keyTenant = tenant;
    keySet = createRemoteJWKSet(new URL('https://login.microsoftonline.com/' + tenant + '/discovery/v2.0/keys'));
  }

  try {
    const { payload } = await jwtVerify(token, keySet, {
      algorithms: ['RS256'],
      issuer: 'https://login.microsoftonline.com/' + tenant + '/v2.0',
      audience,
      requiredClaims: ['exp', 'nbf', 'oid', 'tid', 'azp', 'scp'],
    });
    if (payload.ver !== '2.0' || payload.tid !== tenant || payload.azp !== client ||
        typeof payload.scp !== 'string' || !payload.scp.split(' ').includes(scope) ||
        typeof payload.oid !== 'string' || !uuid.test(payload.oid)) return null;
    return payload.oid;
  } catch {
    return null;
  }
}
