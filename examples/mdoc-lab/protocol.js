import 'reflect-metadata';
import {X509Certificate} from '@peculiar/x509';
import {encode, decode, Tagged} from 'cborg';
import {base64url, calculateJwkThumbprint, compactDecrypt, exportJWK, generateKeyPair} from 'jose';
import {PROTOCOL} from '../../site/samples/digital-credentials/presentation.js';

export const namespace = 'org.iso.18013.5.1';
export const docType = namespace + '.mDL';
export const fields = ['age_over_18', 'issuing_country', 'family_name'];
export const sha256 = async data => new Uint8Array(await crypto.subtle.digest('SHA-256', data));
export const algorithm = {name:'ECDSA', namedCurve:'P-256', hash:'SHA-256'};
const bytes = value => value instanceof Uint8Array;
function check(ok, reason = 'format') {
  if (!ok) throw new Error(reason);
}

export async function prepare(origin, selected) {
  const names = fields.filter(name => selected.includes(name));
  check(names.length && names.length === selected.length, 'selection');
  const {privateKey, publicKey} = await generateKeyPair('ECDH-ES', {crv:'P-256'});
  const jwk = {...await exportJWK(publicKey), use:'enc', alg:'ECDH-ES', kid:'1'};
  const nonce = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
  const request = {protocol:PROTOCOL, data:{
    response_type:'vp_token', response_mode:'dc_api.jwt', nonce,
    client_metadata:{
      jwks:{keys:[jwk]},
      vp_formats_supported:{mso_mdoc:{issuerauth_alg_values:[-7], deviceauth_alg_values:[-7]}}
    },
    dcql_query:{credentials:[{
      id:'mdl', format:'mso_mdoc', meta:{doctype_value:docType},
      claims:names.map(name => ({path:[namespace,name], intent_to_retain:false}))
    }]}
  }};
  return {origin, request, privateKey, names};
}

// OpenID4VP 1.0 Appendix B.2.6.2. The origin has no "origin:" prefix.
export async function devicePayload(origin, request, deviceNamespaces) {
  const jwk = request.data.client_metadata.jwks.keys[0];
  const thumbprint = base64url.decode(await calculateJwkThumbprint(jwk));
  const hash = await sha256(encode([origin, request.data.nonce, thumbprint]));
  const transcript = [null, null, ['OpenID4VPDCAPIHandover', hash]];
  return encode(new Tagged(24, encode(['DeviceAuthentication', transcript, docType, deviceNamespaces])));
}

export function unpack(data) {
  check(bytes(data));
  return decode(data, {
    useMaps:true, rejectDuplicateMapKeys:true, allowIndefinite:false, rejectInvalidUtf8:true,
    tags:Tagged.preserve(0, 18, 24, 1004)
  });
}
function embedded(value) {
  check(value instanceof Tagged && value.tag === 24);
  return unpack(value.value);
}
function sign1(value) {
  const tuple = value?.tag === 18 ? value.value : value;
  check(Array.isArray(tuple) && tuple.length === 4);
  const [header, extra, payload, signature] = tuple;
  const protectedMap = unpack(header);
  check(protectedMap.get(1) === -7 && !protectedMap.has(2) && extra instanceof Map && !extra.has(1));
  check(bytes(signature) && signature.length === 64);
  return {header, extra, payload, signature};
}
async function verify(key, cose, payload, stage) {
  const input = encode(['Signature1', cose.header, new Uint8Array(), payload]);
  check(await crypto.subtle.verify(algorithm, key, cose.signature, input), stage);
}

async function verifyAttributes(issuer, mso, names) {
  const spaces = issuer.get('nameSpaces');
  const items = spaces.get(namespace);
  check(spaces.size === 1 && Array.isArray(items) && items.length === names.length, 'claims');
  const digests = mso.get('valueDigests').get(namespace);
  const values = new Map();
  for (const tagged of items) {
    const item = embedded(tagged);
    const id = item.get('digestID');
    const expected = digests.get(id);
    // Hash the complete tag 24 wrapper, preserving the original inner CBOR bytes.
    const actual = await sha256(encode(tagged));
    check(Number.isSafeInteger(id) && id >= 0 && bytes(expected) && expected.length === 32 &&
      actual.every((b,i) => b === expected[i]), 'digest');
    const name = item.get('elementIdentifier');
    const value = item.get('elementValue');
    check(names.includes(name) && !values.has(name), 'claims');
    check(name === 'age_over_18' ? typeof value === 'boolean' : typeof value === 'string' && value.length <= 256, 'claims');
    values.set(name, value);
  }
  return Object.fromEntries(values);
}

export async function inspect(session, credential) {
  check(credential?.type === 'digital' && credential.protocol === PROTOCOL, 'protocol');
  const data = credential.data;
  check(data && typeof data === 'object' && !('error' in data), 'wallet');
  check(typeof data.response === 'string' && data.response.length <= 524288, 'encrypted');
  const {plaintext, protectedHeader} = await compactDecrypt(data.response, session.privateKey, {
    keyManagementAlgorithms:['ECDH-ES'], contentEncryptionAlgorithms:['A128GCM']
  }).catch(() => { throw new Error('decrypt'); });
  check(protectedHeader.kid === '1' && protectedHeader.epk?.crv === 'P-256', 'encrypted');
  const token = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(plaintext)).vp_token;
  check(Array.isArray(token?.mdl) && token.mdl.length === 1 && typeof token.mdl[0] === 'string');
  const response = unpack(base64url.decode(token.mdl[0]));
  const docs = response.get('documents');
  check(response.get('status') === 0 && Array.isArray(docs) && docs.length === 1);
  const doc = docs[0];
  check(doc.get('docType') === docType, 'claims');
  const issuer = doc.get('issuerSigned');
  const auth = sign1(issuer.get('issuerAuth'));
  const chain = auth.extra.get(33);
  const leaf = Array.isArray(chain) ? chain[0] : chain;
  check(bytes(leaf) && bytes(auth.payload));
  const cert = new X509Certificate(leaf);
  const key = await crypto.subtle.importKey('spki', cert.publicKey.rawData, algorithm, false, ['verify']);
  await verify(key, auth, auth.payload, 'issuer');
  const mso = embedded(unpack(auth.payload));
  check(mso.get('digestAlgorithm') === 'SHA-256' && mso.get('docType') === docType);
  const attributes = await verifyAttributes(issuer, mso, session.names);

  const coseKey = mso.get('deviceKeyInfo').get('deviceKey');
  check(coseKey.get(1) === 2 && coseKey.get(-1) === 1);
  const deviceKey = await crypto.subtle.importKey('jwk', {
    kty:'EC', crv:'P-256', x:base64url.encode(coseKey.get(-2)), y:base64url.encode(coseKey.get(-3))
  }, algorithm, false, ['verify']);
  const device = doc.get('deviceSigned');
  const spaces = device.get('nameSpaces');
  check(embedded(spaces) instanceof Map);
  const signature = sign1(device.get('deviceAuth').get('deviceSignature'));
  check(signature.payload === null);
  await verify(deviceKey, signature, await devicePayload(session.origin, session.request, spaces), 'device');
  return {attributes, fingerprint:base64url.encode(await sha256(leaf)), header:{
    alg:protectedHeader.alg, enc:protectedHeader.enc, kid:protectedHeader.kid
  }};
}
