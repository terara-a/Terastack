import 'reflect-metadata';
import {X509CertificateGenerator} from '@peculiar/x509';
import {CompactEncrypt, base64url, importJWK} from 'jose';
import {encode, Tagged} from 'cborg';
import {algorithm, devicePayload, docType, namespace, sha256} from './protocol.js';

const embedded = value => new Tagged(24, encode(value));
const signKey = () => crypto.subtle.generateKey(algorithm, false, ['sign','verify']);

async function sign(key, extra, payload, detached = false) {
  const header = encode(new Map([[1,-7]]));
  const input = encode(['Signature1', header, new Uint8Array(), payload]);
  const signature = await crypto.subtle.sign(algorithm, key, input);
  return [header, extra, detached ? null : payload, new Uint8Array(signature)];
}

// In-memory educational fixture. Only the public request and origin enter the wallet.
export async function demoDocument(request, origin) {
  const issuer = await signKey();
  const device = await signKey();
  const cert = await X509CertificateGenerator.createSelfSigned({
    name:'CN=Terastack Demo Only', keys:issuer, signingAlgorithm:algorithm
  });
  const {x,y} = await crypto.subtle.exportKey('jwk', device.publicKey);
  const deviceKey = new Map([[1,2],[-1,1],[-2,base64url.decode(x)],[-3,base64url.decode(y)]]);
  const values = {age_over_18:true, issuing_country:'JP', family_name:'サンプル'};
  const digests = new Map();
  const items = [];
  for (const {path:[,name]} of request.data.dcql_query.credentials[0].claims) {
    const digestID = items.length;
    const item = embedded({digestID, random:crypto.getRandomValues(new Uint8Array(16)),
      elementIdentifier:name, elementValue:values[name]});
    items.push(item);
    digests.set(digestID, await sha256(encode(item)));
  }
  const date = offset => new Tagged(0,new Date(Date.now()+offset).toISOString());
  const mso = embedded({
    version:'1.0', digestAlgorithm:'SHA-256', docType, valueDigests:{[namespace]:digests},
    deviceKeyInfo:{deviceKey}, validityInfo:{signed:date(0),validFrom:date(0),validUntil:date(3600000)}
  });
  const issuerAuth = await sign(issuer.privateKey, new Map([[33,new Uint8Array(cert.rawData)]]), encode(mso));
  const nameSpaces = embedded({});
  const deviceSignature = await sign(device.privateKey, new Map(), await devicePayload(origin, request, nameSpaces), true);
  return {docType, issuerSigned:{issuerAuth,nameSpaces:{[namespace]:items}},
    deviceSigned:{nameSpaces,deviceAuth:{deviceSignature}}};
}

export async function encryptDemo(request, document) {
  const jwk = request.data.client_metadata.jwks.keys[0];
  const key = await importJWK(jwk, 'ECDH-ES');
  const mdl = base64url.encode(encode({version:'1.0', status:0, documents:[document]}));
  const json = JSON.stringify({vp_token:{mdl:[mdl]}});
  const response = await new CompactEncrypt(new TextEncoder().encode(json))
    .setProtectedHeader({alg:'ECDH-ES',enc:'A128GCM',kid:jwk.kid}).encrypt(key);
  return {type:'digital', protocol:request.protocol, data:{response}};
}
