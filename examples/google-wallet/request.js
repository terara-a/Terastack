// Node only. Load configuration from the RP's trusted server settings, never from a browser.
import {createHash, generateKeyPairSync, randomBytes, sign, X509Certificate} from 'node:crypto';

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const field = value => typeof value === 'string' && value.trim().length > 0 && value.trim() === value;

export function createMyNumberRequest({origin, certificate, signingKey, metadata, profile}) {
  if (!field(origin) || !origin.startsWith('https://') || new URL(origin).origin !== origin)
    throw new Error('invalid_rp_origin');
  if (!field(metadata) || !/^[A-Za-z0-9_-]+$/.test(metadata))
    throw new Error('missing_rp_metadata');
  // Only the approved, non-retained attributes from the disclosed profile.
  if (!field(profile?.doctype) || !Array.isArray(profile.paths) || !profile.paths.length ||
      !profile.paths.every(path => Array.isArray(path) && path.length === 2 && path.every(field)))
    throw new Error('invalid_mynumber_profile');

  const cert = new X509Certificate(certificate);
  if (signingKey?.asymmetricKeyDetails?.namedCurve !== 'prime256v1' || !cert.checkPrivateKey(signingKey))
    throw new Error('invalid_rp_key');
  const now = Date.now();
  if (now < cert.validFromDate.getTime() || now >= cert.validToDate.getTime())
    throw new Error('expired_or_inactive_certificate');

  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve:'prime256v1'});
  const jwk = {...publicKey.export({format:'jwk'}), use:'enc', alg:'ECDH-ES', kid:'1'};
  const nonce = randomBytes(32).toString('base64url');
  const clientId = 'x509_hash:' + createHash('sha256').update(cert.raw).digest('base64url');
  const header = {typ:'oauth-authz-req+jwt', alg:'ES256', kid:'1', x5c:[cert.raw.toString('base64')]};
  const payload = {
    client_id:clientId, aud:'https://self-issued.me/v2', expected_origins:[origin],
    response_type:'vp_token', response_mode:'dc_api.jwt', nonce,
    dcql_query:{credentials:[{
      id:'mynumber', format:'mso_mdoc', meta:{doctype_value:profile.doctype},
      claims:profile.paths.map(path => ({path, intent_to_retain:false}))
    }]},
    client_metadata:{
      gw_rp_metadata_bytes:metadata, jwks:{keys:[jwk]},
      vp_formats_supported:{mso_mdoc:{deviceauth_alg_values:[-7], issuerauth_alg_values:[-7]}}
    }
  };
  const input = encode(header) + '.' + encode(payload);
  const signature = sign('sha256', Buffer.from(input), {key:signingKey, dsaEncoding:'ieee-p1363'});
  const request = input + '.' + signature.toString('base64url');
  // Serialize only the DC API request. Keep the decryption key in the server session.
  return {
    request:{protocol:'openid4vp-v1-signed', data:{request}},
    session:{nonce, origin, clientId, privateKey, jwk, query:payload.dcql_query}
  };
}

// Mount only behind the RP's authentication and CSRF/session middleware.
// sessions.put/take must be bound to the current user, with atomic one-time take.
export function createMyNumberHandler(config, sessions, verify) {
  if (typeof verify !== 'function') throw new Error('verifier_required');
  return async function handle(req) {
    const reply = (status, data = null) => new Response(data && JSON.stringify(data), {
      status, headers:{'Cache-Control':'no-store', 'Content-Type':'application/json'}
    });
    if (req.method !== 'POST' || req.headers.get('origin') !== config.origin ||
        req.headers.get('content-type') !== 'application/json') return reply(403);
    const body = await req.json().catch(() => null);
    if (body?.action === 'prepare') {
      const {request, session} = createMyNumberRequest(config);
      const id = randomBytes(32).toString('base64url');
      await sessions.put(id, session, 120);
      return reply(200, {id, request});
    }
    if (body?.action !== 'submit' || typeof body.id !== 'string' || !/^[\w-]{43}$/.test(body.id) ||
        typeof body.response !== 'string' || !body.response) return reply(400);
    const session = await sessions.take(body.id);
    if (!session) return reply(409);
    if (await verify(body.response, session) !== true) return reply(422);
    return reply(204);
  };
}
