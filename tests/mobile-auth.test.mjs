import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyMobileBearer } from '../api/dist/src/middleware/mobile-auth.js';

test('mobile auth verifies signature, tenant, audience, lifetime, actor and scope', async t => {
  const tenant = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const audience = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const client = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const oid = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const config = {
    STAFFPAY_MOBILE_TENANT_ID: tenant, STAFFPAY_MOBILE_API_CLIENT_ID: audience,
    STAFFPAY_ANDROID_CLIENT_ID: client, STAFFPAY_MOBILE_SCOPE: 'Attendance.Access',
  };
  const backup = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of Object.entries(backup)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-signing-key', alg: 'RS256', use: 'sig' };
  t.mock.method(globalThis, 'fetch', async input => {
    assert.equal(String(input), 'https://login.microsoftonline.com/' + tenant + '/discovery/v2.0/keys');
    return Response.json({ keys: [jwk] });
  });

  const now = Math.floor(Date.now() / 1000);
  const claims = { ver: '2.0', iss: 'https://login.microsoftonline.com/' + tenant + '/v2.0',
    aud: audience, tid: tenant, azp: client, scp: 'Attendance.Access', exp: now + 600, nbf: now - 60, oid };
  const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
  function token(overrides = {}, corrupt = false) {
    const content = encode({ alg: 'RS256', kid: jwk.kid }) + '.' + encode({ ...claims, ...overrides });
    const signature = sign('RSA-SHA256', Buffer.from(content), privateKey);
    if (corrupt) signature[0] ^= 1;
    return 'Bearer ' + content + '.' + signature.toString('base64url');
  }
  assert.equal(await verifyMobileBearer(token()), oid);
  assert.equal(await verifyMobileBearer(token({}, true)), null);
  for (const claims of [{ exp: now - 1 }, { nbf: now + 300 }, { aud: client }, { azp: audience },
    { tid: client }, { iss: 'https://invalid.example/' }, { scp: 'Other' }, { oid: null }]) {
    assert.equal(await verifyMobileBearer(token(claims)), null);
  }
  assert.equal(await verifyMobileBearer(null), null);
});
